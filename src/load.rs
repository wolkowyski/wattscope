//! Makes the processor and the video cards work, for the guided test. It does not decide when: the
//! collector says at each reading what has to work, and if it stops saying so, everything rests.
//! That way the test never depends on the page, nor goes on without anybody looking at the sensors.

use std::ffi::c_void;
use std::hint::black_box;
use std::ptr::{null, null_mut};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{FARPROC, LUID};
use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
};
use windows_sys::Win32::System::Threading::{
    GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_IDLE,
};
use windows_sys::core::GUID;

use crate::win::wide;

/// Without news from the collector for this long, everything rests.
const PATIENCE: Duration = Duration::from_secs(4);
/// How long a worker takes to see that there is something to do.
const NAP: Duration = Duration::from_millis(40);

struct Orders {
    since: Instant,
    /// Until when they are valid, in milliseconds after `since`.
    until: AtomicU64,
    cpu: AtomicBool,
    gpu: AtomicBool,
    over: AtomicBool,
    /// A video card could not be put to work.
    failed: AtomicBool,
}

impl Orders {
    /// Calls `work`, which is short, while `what` is asked for. It tells whether it could work.
    fn follow(&self, what: &AtomicBool, mut work: impl FnMut() -> bool) {
        while !self.over.load(Relaxed) {
            let valid = (self.since.elapsed().as_millis() as u64) < self.until.load(Relaxed);
            if !what.load(Relaxed) || !valid {
                thread::sleep(NAP);
            } else if !work() {
                return self.failed.store(true, Relaxed);
            }
        }
    }
}

/// While it lives there are workers ready. Dropping it stops them before going on.
pub struct Load {
    orders: Arc<Orders>,
    workers: Vec<JoinHandle<()>>,
}

impl Load {
    /// One worker for each thread of the processor and one for each card.
    pub fn new(cards: &[LUID]) -> Self {
        let orders = Arc::new(Orders {
            since: Instant::now(),
            until: AtomicU64::new(0),
            cpu: AtomicBool::new(false),
            gpu: AtomicBool::new(false),
            over: AtomicBool::new(false),
            failed: AtomicBool::new(false),
        });
        let mut workers = Vec::new();
        for _ in 0..thread::available_parallelism().map_or(1, |n| n.get()) {
            let orders = orders.clone();
            workers.push(thread::spawn(move || {
                // Only with the time that nobody else wants: the PC still answers, and so does the
                // page, which browsers put below the usual when it has no focus.
                unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_IDLE) };
                let mut table = vec![1.0; TABLE];
                orders.follow(&orders.cpu, || {
                    crunch(black_box(&mut table));
                    true
                });
            }));
        }
        for &id in cards {
            let orders = orders.clone();
            workers.push(thread::spawn(move || {
                let mut card = None; // opened when it is needed, on the thread that uses it
                orders.follow(&orders.gpu, || {
                    let card = card.get_or_insert_with(|| unsafe { Card::open(id) });
                    card.as_mut().is_some_and(|card| unsafe { card.work() })
                });
            }));
        }
        Self { orders, workers }
    }

    /// What has to work until the next reading.
    pub fn keep(&self, cpu: bool, gpu: bool) {
        let until = self.orders.since.elapsed() + PATIENCE;
        self.orders.cpu.store(cpu, Relaxed);
        self.orders.gpu.store(gpu, Relaxed);
        self.orders.until.store(until.as_millis() as u64, Relaxed);
    }

    /// Whether some card could not be put to work.
    pub fn failed(&self) -> bool {
        self.orders.failed.load(Relaxed)
    }
}

impl Drop for Load {
    fn drop(&mut self) {
        self.orders.over.store(true, Relaxed);
        for worker in self.workers.drain(..) {
            let _ = worker.join();
        }
    }
}

// ---------- processor ----------

/// Numbers that each thread goes over: 128 KB, which the second level cache of any core holds.
const TABLE: usize = 16 * 1024;

/// A few milliseconds of multiplying, adding and moving numbers. It is a full load like the one of
/// a render, not one of the programs made to heat a processor as much as possible.
fn crunch(table: &mut [f64]) {
    for round in 0..64 {
        let shift = f64::from(round) * 1e-3;
        for x in table.iter_mut() {
            // Around 1 whatever the number of rounds, so it never slows down with tiny numbers.
            let y = *x * 0.75 + 0.25 + shift;
            let z = y * y * 0.5 + 0.5 - y * shift;
            *x = z * 0.5 + 0.5 - shift * 0.5;
        }
        black_box(&mut *table);
    }
}

// ---------- video card ----------

/// A compute shader of Direct3D 11, which every driver of Windows brings: it draws nothing.
const SHADER: &str = "
cbuffer Work : register(b0) { uint rounds; };
RWStructuredBuffer<float4> table : register(u0);
[numthreads(64, 1, 1)]
void main(uint3 id : SV_DispatchThreadID) {
  uint at = (id.x + id.y * 7919) & 0xFFFFF;
  float4 a = table[at] + 0.5, b = float4(id.xy, id.yx) * 1e-4 + 0.5;
  for (uint i = 0; i < rounds; i++) {
    a = mad(a, b, 0.31); b = mad(b, a.wxyz, -0.17);
    a = frac(a) + 0.5; b = frac(b) + 0.5;
    if ((i & 63) == 63) a += table[(at + i * 4099) & 0xFFFFF] * 1e-3;
  }
  table[at] = frac(a + b);
}";
/// Elements of the table, 16 bytes each. The mask of the shader is one less.
const CELLS: u32 = 1 << 20;
/// Groups of 64 in each batch.
const GROUPS: [u32; 2] = [256, 64];
/// A batch has to be short, or the desktop would feel stuck.
const BATCH: std::ops::Range<Duration> = Duration::from_millis(6)..Duration::from_millis(14);

type Function = unsafe extern "system" fn() -> isize;

/// A function of a library of Windows.
unsafe fn function(library: &str, name: &[u8]) -> Option<Function> {
    unsafe {
        let path = wide(library);
        let library = LoadLibraryExW(path.as_ptr(), null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32);
        let found: FARPROC =
            (!library.is_null()).then(|| GetProcAddress(library, name.as_ptr()))?;
        found
    }
}

/// A COM object. Its methods are called by their place in a table that never changes: the headers
/// of the Windows SDK have them in order.
struct Com(*mut c_void);

impl Com {
    /// Calls `create` with where to leave a new object.
    fn make(create: impl FnOnce(*mut *mut c_void) -> i32) -> Option<Self> {
        let mut object = null_mut();
        let done = create(&mut object) >= 0 && !object.is_null();
        done.then_some(Self(object))
    }

    /// `F` has to be the type of the method in that place.
    unsafe fn method<F: Copy>(&self, place: usize) -> F {
        unsafe {
            let table = *self.0.cast::<*const *const c_void>();
            std::mem::transmute_copy(&*table.add(place))
        }
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        type Release = unsafe extern "system" fn(*mut c_void) -> u32;
        unsafe { self.method::<Release>(2)(self.0) };
    }
}

#[repr(C)]
struct AdapterDescription {
    name: [u16; 128],
    ids: [u32; 4],
    memory: [usize; 3],
    id: LUID,
    flags: u32,
}

#[repr(C)]
struct BufferDescription {
    bytes: u32,
    usage: u32,
    bind: u32,
    cpu_access: u32,
    kind: u32,
    stride: u32,
}

struct Card {
    /// Two batches wait at the same time, so the card never runs out of work between them.
    fences: [Com; 2],
    next: usize,
    /// The first batch goes alone: there is nothing to wait for.
    started: Option<Instant>,
    rounds: u32,
    work: Com,
    context: Com,
}

impl Card {
    unsafe fn open(id: LUID) -> Option<Self> {
        type This = *mut c_void;
        type Out = *mut *mut c_void;
        unsafe {
            // The adapter with that id.
            type CreateFactory = unsafe extern "system" fn(*const GUID, Out) -> i32;
            type EnumAdapters = unsafe extern "system" fn(This, u32, Out) -> i32;
            type GetDescription = unsafe extern "system" fn(This, *mut AdapterDescription) -> i32;
            const FACTORY: GUID = GUID::from_u128(0x770aae78_f26f_4dba_a829_253c83d1b387);
            let create: CreateFactory =
                std::mem::transmute(function("dxgi.dll", b"CreateDXGIFactory1\0")?);
            let factory = Com::make(|out| create(&FACTORY, out))?;
            let adapter = (0..32).find_map(|i| {
                let one = Com::make(|out| factory.method::<EnumAdapters>(12)(factory.0, i, out))?;
                let mut about: AdapterDescription = std::mem::zeroed();
                let known = one.method::<GetDescription>(10)(one.0, &mut about) >= 0;
                let same = (about.id.HighPart, about.id.LowPart) == (id.HighPart, id.LowPart);
                (known && same).then_some(one)
            })?;

            type CreateDevice = unsafe extern "system" fn(
                This,
                u32,
                This,
                u32,
                *const u32,
                u32,
                u32,
                Out,
                *mut u32,
                Out,
            ) -> i32;
            const SDK: u32 = 7;
            const UNKNOWN_DRIVER: u32 = 0; // the one of the adapter
            let create: CreateDevice =
                std::mem::transmute(function("d3d11.dll", b"D3D11CreateDevice\0")?);
            let mut context = null_mut();
            let device = Com::make(|out| {
                create(
                    adapter.0,
                    UNKNOWN_DRIVER,
                    null_mut(),
                    0,
                    null(),
                    0,
                    SDK,
                    out,
                    null_mut(),
                    &mut context,
                )
            })?;
            let context = Com(context);

            // The shader, compiled for this card.
            type Compile = unsafe extern "system" fn(
                *const u8,
                usize,
                *const u8,
                This,
                This,
                *const u8,
                *const u8,
                u32,
                u32,
                Out,
                Out,
            ) -> i32;
            type GetPointer = unsafe extern "system" fn(This) -> *const c_void;
            type GetSize = unsafe extern "system" fn(This) -> usize;
            type CreateShader =
                unsafe extern "system" fn(This, *const c_void, usize, This, Out) -> i32;
            let compile: Compile =
                std::mem::transmute(function("d3dcompiler_47.dll", b"D3DCompile\0")?);
            let (entry, target) = (c"main".as_ptr().cast(), c"cs_5_0".as_ptr().cast());
            let code = Com::make(|out| {
                let (text, length) = (SHADER.as_ptr(), SHADER.len());
                let none = null_mut();
                compile(
                    text,
                    length,
                    null(),
                    none,
                    none,
                    entry,
                    target,
                    0,
                    0,
                    out,
                    null_mut(),
                )
            })?;
            let bytes = code.method::<GetPointer>(3)(code.0);
            let size = code.method::<GetSize>(4)(code.0);
            let shader = Com::make(|out| {
                device.method::<CreateShader>(18)(device.0, bytes, size, null_mut(), out)
            })?;

            // What it reads and writes, and how long it has to work.
            type CreateBuffer =
                unsafe extern "system" fn(This, *const BufferDescription, This, Out) -> i32;
            type CreateView = unsafe extern "system" fn(This, This, This, Out) -> i32;
            type CreateQuery = unsafe extern "system" fn(This, *const [u32; 2], Out) -> i32;
            const CONSTANTS: u32 = 0x4;
            const WRITABLE: u32 = 0x80;
            const STRUCTURED: u32 = 0x40;
            let buffer = |bytes, bind, kind, stride| {
                let about = BufferDescription {
                    bytes,
                    usage: 0,
                    bind,
                    cpu_access: 0,
                    kind,
                    stride,
                };
                Com::make(|out| device.method::<CreateBuffer>(3)(device.0, &about, null_mut(), out))
            };
            let table = buffer(CELLS * 16, WRITABLE, STRUCTURED, 16)?;
            let work = buffer(16, CONSTANTS, 0, 0)?;
            let view = Com::make(|out| {
                device.method::<CreateView>(8)(device.0, table.0, null_mut(), out)
            })?;
            let fence = || {
                const EVENT: [u32; 2] = [0, 0];
                Com::make(|out| device.method::<CreateQuery>(24)(device.0, &EVENT, out))
            };
            let fences = [fence()?, fence()?];

            type SetShader = unsafe extern "system" fn(This, This, *const This, u32);
            type SetViews = unsafe extern "system" fn(This, u32, u32, *const This, *const u32);
            type SetConstants = unsafe extern "system" fn(This, u32, u32, *const This);
            context.method::<SetShader>(69)(context.0, shader.0, null(), 0);
            context.method::<SetViews>(68)(context.0, 0, 1, &view.0, null());
            context.method::<SetConstants>(71)(context.0, 0, 1, &work.0);
            // The context keeps what it uses alive, so the rest can go.
            Some(Self {
                fences,
                next: 0,
                started: None,
                rounds: 64,
                work,
                context,
            })
        }
    }

    /// Sends a batch and waits for the one before it. False if the driver gave up.
    unsafe fn work(&mut self) -> bool {
        type This = *mut c_void;
        type Update = unsafe extern "system" fn(This, This, u32, This, *const [u32; 4], u32, u32);
        type Dispatch = unsafe extern "system" fn(This, u32, u32, u32);
        type End = unsafe extern "system" fn(This, This);
        type GetData = unsafe extern "system" fn(This, This, *mut u32, u32, u32) -> i32;
        const READY: i32 = 0;
        let (context, now) = (&self.context, Instant::now());
        unsafe {
            let work = [self.rounds, 0, 0, 0];
            context.method::<Update>(48)(context.0, self.work.0, 0, null_mut(), &work, 0, 0);
            context.method::<Dispatch>(41)(context.0, GROUPS[0], GROUPS[1], 1);
            context.method::<End>(28)(context.0, self.fences[self.next].0);
            self.next = 1 - self.next;
            let Some(started) = self.started.replace(now) else {
                return true;
            };
            let mut done = 0;
            loop {
                let fence = self.fences[self.next].0;
                match context.method::<GetData>(29)(context.0, fence, &mut done, 4, 0) {
                    READY => break,
                    failed if failed < 0 => return false,
                    _ => thread::sleep(Duration::from_micros(500)),
                }
            }
            // Longer or shorter until each one takes what it should, on any card.
            let took = started.elapsed();
            if took < BATCH.start {
                self.rounds += self.rounds / 4 + 1;
            } else if took > BATCH.end {
                self.rounds -= self.rounds / 4;
            }
        }
        true
    }
}
