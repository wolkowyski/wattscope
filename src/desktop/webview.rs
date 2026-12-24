//! WebView2, the piece of Windows that shows a page inside a window of a program. Only the few methods
//! that wattscope needs, by their place in the tables of `WebView2.h`: all of its interfaces are COM.
//!
//! The loader that finds it, `WebView2LoaderStatic.lib`, is the one of Microsoft (its licence is
//! beside it) and goes inside the .exe. WebView2 itself comes with Windows 11.

use std::ffi::c_void;
use std::path::Path;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicU32, Ordering};

use windows_sys::Win32::Foundation::{E_NOINTERFACE, HWND, RECT, S_OK};
use windows_sys::Win32::System::Com::CoTaskMemFree;
use windows_sys::core::{BOOL, GUID, HRESULT};

use crate::win::{from_wide, wide};

// What the loader needs of Windows and does not ask for by itself.
#[link(name = "advapi32")]
unsafe extern "system" {}

#[link(name = "WebView2LoaderStatic", kind = "static")]
unsafe extern "system" {
    fn CreateCoreWebView2EnvironmentWithOptions(
        browser: *const u16,
        folder: *const u16,
        options: *mut c_void,
        done: *mut c_void,
    ) -> HRESULT;
    fn GetAvailableCoreWebView2BrowserVersionString(
        browser: *const u16,
        version: *mut *mut u16,
    ) -> HRESULT;
}

/// Whether this Windows has it. It comes with Windows 11, but somebody can have taken it out.
pub fn is_here() -> bool {
    let mut version = null_mut();
    let found = unsafe { GetAvailableCoreWebView2BrowserVersionString(null(), &mut version) } >= 0;
    found && take(version).is_some_and(|version| !version.is_empty())
}

/// A text that COM hands over, which has to be freed.
fn take(text: *mut u16) -> Option<String> {
    if text.is_null() {
        return None;
    }
    unsafe {
        let long = (0..).take_while(|i| *text.add(*i) != 0).count();
        let own = from_wide(std::slice::from_raw_parts(text, long));
        CoTaskMemFree(text.cast());
        Some(own)
    }
}

// ---------- COM ----------

const UNKNOWN: GUID = GUID::from_u128(0x00000000_0000_0000_c000_000000000046);

/// An object of COM. It counts who holds it, so this one lets go of it at the end.
pub struct Com(*mut c_void);

impl Drop for Com {
    fn drop(&mut self) {
        let release: unsafe extern "system" fn(*mut c_void) -> u32 = unsafe { self.method(2) };
        unsafe { release(self.0) };
    }
}

impl Com {
    /// One that is lent: it is held from here on.
    unsafe fn hold(raw: *mut c_void) -> Option<Self> {
        if raw.is_null() {
            return None;
        }
        let this = Self(raw);
        let add: unsafe extern "system" fn(*mut c_void) -> u32 = unsafe { this.method(1) };
        unsafe { add(raw) };
        Some(this)
    }

    /// The method number `i` of its table, as a function of the type that the caller knows it has.
    unsafe fn method<F: Copy>(&self, i: usize) -> F {
        unsafe {
            let table = *self.0.cast::<*const *const c_void>();
            std::mem::transmute_copy(&*table.add(i))
        }
    }

    /// Calls a method with one argument.
    unsafe fn with<A>(&self, i: usize, a: A) -> bool {
        let f: unsafe extern "system" fn(*mut c_void, A) -> HRESULT = unsafe { self.method(i) };
        unsafe { f(self.0, a) >= 0 }
    }

    /// Calls a method that answers through its only argument.
    unsafe fn get<T: Copy>(&self, i: usize, empty: T) -> Option<T> {
        let mut found = empty;
        unsafe { self.with(i, &raw mut found) }.then_some(found)
    }

    unsafe fn object(&self, i: usize) -> Option<Self> {
        let raw = unsafe { self.get::<*mut c_void>(i, null_mut()) }?;
        (!raw.is_null()).then_some(Self(raw))
    }

    unsafe fn text(&self, i: usize) -> Option<String> {
        take(unsafe { self.get::<*mut u16>(i, null_mut()) }?)
    }

    /// The same object with the methods of a newer version, if this Windows has it.
    unsafe fn newer(&self, id: &GUID) -> Option<Self> {
        let mut found = null_mut();
        let ask: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT =
            unsafe { self.method(0) };
        let done = unsafe { ask(self.0, id, &mut found) } >= 0 && !found.is_null();
        done.then_some(Self(found))
    }

    /// Calls back every time that something happens.
    unsafe fn on(&self, i: usize, id: GUID, run: impl Fn(&Com) + 'static) {
        let handler = Handler::that(id, move |_, what| {
            if let Some(what) = unsafe { Com::hold(what) } {
                run(&what);
            }
        });
        let add: unsafe extern "system" fn(*mut c_void, *mut c_void, *mut i64) -> HRESULT =
            unsafe { self.method(i) };
        let mut token = 0;
        unsafe { add(self.0, handler.0, &mut token) };
    }
}

/// What COM calls back: an object with a single method besides the ones that all have.
#[repr(C)]
struct Handler {
    table: *const Table,
    count: AtomicU32,
    id: GUID,
    /// The first argument is a result or who sends it, and the second one what it brings.
    run: Box<dyn Fn(usize, *mut c_void)>,
}

#[repr(C)]
struct Table {
    ask: unsafe extern "system" fn(*mut Handler, *const GUID, *mut *mut c_void) -> HRESULT,
    add: unsafe extern "system" fn(*mut Handler) -> u32,
    release: unsafe extern "system" fn(*mut Handler) -> u32,
    invoke: unsafe extern "system" fn(*mut Handler, usize, *mut c_void) -> HRESULT,
}

impl Handler {
    const TABLE: Table = Table {
        ask: Self::ask,
        add: Self::add,
        release: Self::release,
        invoke: Self::invoke,
    };

    fn that(id: GUID, run: impl Fn(usize, *mut c_void) + 'static) -> Com {
        Com(Box::into_raw(Box::new(Self {
            table: &Self::TABLE,
            count: AtomicU32::new(1),
            id,
            run: Box::new(run),
        }))
        .cast())
    }

    unsafe extern "system" fn ask(
        this: *mut Self,
        id: *const GUID,
        found: *mut *mut c_void,
    ) -> HRESULT {
        let same = |a: &GUID, b: &GUID| {
            (a.data1, a.data2, a.data3, a.data4) == (b.data1, b.data2, b.data3, b.data4)
        };
        unsafe {
            if same(&*id, &UNKNOWN) || same(&*id, &(*this).id) {
                Self::add(this);
                *found = this.cast();
                return S_OK;
            }
            *found = null_mut();
        }
        E_NOINTERFACE
    }

    unsafe extern "system" fn add(this: *mut Self) -> u32 {
        unsafe { (*this).count.fetch_add(1, Ordering::Relaxed) + 1 }
    }

    unsafe extern "system" fn release(this: *mut Self) -> u32 {
        unsafe {
            let left = (*this).count.fetch_sub(1, Ordering::AcqRel) - 1;
            if left == 0 {
                drop(Box::from_raw(this));
            }
            left
        }
    }

    unsafe extern "system" fn invoke(this: *mut Self, from: usize, what: *mut c_void) -> HRESULT {
        unsafe { ((*this).run)(from, what) };
        S_OK
    }
}

// ---------- what it shows ----------

/// What the page can ask of the window that holds it.
pub enum Event {
    Title(String),
    /// What the page says with `chrome.webview.postMessage`.
    Message(String),
    /// An address that is not of the page: it is for the browser.
    Outside(String),
    FullScreen(bool),
    /// It stopped working. `true` if all of it went, and not only the page.
    Broken(bool),
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Colour {
    a: u8,
    r: u8,
    g: u8,
    b: u8,
}

/// The page in a window. Everything has to happen on the thread of that window.
pub struct View {
    controller: Com,
    page: Com,
}

const ENVIRONMENT_DONE: GUID = GUID::from_u128(0x4e8a3389_c9d8_4bd2_b6b5_124fee6cc14d);
const CONTROLLER_DONE: GUID = GUID::from_u128(0x6c4819f3_c9b7_4260_8127_c9f5bde7f68c);
const CONTROLLER_2: GUID = GUID::from_u128(0xc979903e_d4ca_4228_92eb_47ee3fa96eab);
const SETTINGS_8: GUID = GUID::from_u128(0x9e6b0e8f_86ad_4e81_8147_a9b5edb68650);

impl View {
    /// Gets it ready inside a window, which takes a moment. `folder`: where it keeps its things.
    /// `done` gets None if it could not.
    pub fn open(window: HWND, folder: &Path, done: impl Fn(Option<View>) + 'static) {
        let done = std::rc::Rc::new(done);
        let failed = done.clone();
        let handler = Handler::that(ENVIRONMENT_DONE, move |_, environment| {
            let Some(environment) = (unsafe { Com::hold(environment) }) else {
                return done(None);
            };
            let ready = done.clone();
            let handler = Handler::that(CONTROLLER_DONE, move |_, controller| {
                let view = unsafe { Com::hold(controller) }.and_then(|controller| {
                    let page = unsafe { controller.object(25) }?;
                    Some(View { controller, page })
                });
                ready(view);
            });
            let create: unsafe extern "system" fn(*mut c_void, HWND, *mut c_void) -> HRESULT =
                unsafe { environment.method(3) };
            if unsafe { create(environment.0, window, handler.0) } < 0 {
                done(None);
            }
        });
        let folder = wide(&folder.to_string_lossy());
        let started = unsafe {
            CreateCoreWebView2EnvironmentWithOptions(null(), folder.as_ptr(), null_mut(), handler.0)
        };
        if started < 0 {
            failed(None);
        }
    }

    /// Shows the page at `home` and nothing else, and tells what happens in it. `back`: the colour behind it
    /// until it is drawn.
    pub fn show(&self, home: &str, back: [u8; 3], tell: impl Fn(Event) + Clone + 'static) {
        const NEWER: u32 = 1; // for the methods that take a BOOL
        let (yes, no): (BOOL, BOOL) = (NEWER as BOOL, 0);
        unsafe {
            if let Some(newer) = self.controller.newer(&CONTROLLER_2) {
                let [r, g, b] = back;
                newer.with(27, Colour { a: 255, r, g, b });
            }
            if let Some(settings) = self.page.object(3) {
                settings.with(10, no); // the bar that says where a link goes
                settings.with(12, no); // the tools of whoever makes pages
                settings.with(14, no); // the menu of a browser
                settings.with(16, no); // objects of the program: it shares none
                if let Some(newer) = settings.newer(&SETTINGS_8) {
                    newer.with(36, no); // it only shows its own page, so Microsoft does not need to know its address
                }
            }

            let (own, out) = (format!("{home}/"), tell.clone());
            self.page.on(
                7,
                GUID::from_u128(0x9adbe429_f36d_432b_9ddc_f8881fbd76e3),
                move |going| {
                    let to = going.text(3).unwrap_or_default();
                    if to != own && !to.starts_with(&format!("{own}#")) && to != "about:blank" {
                        going.with(8, yes); // not in this window
                        out(Event::Outside(to));
                    }
                },
            );
            let out = tell.clone();
            self.page.on(
                44,
                GUID::from_u128(0xd4c185fe_c81c_4989_97af_2d3fa7ab5651),
                move |asked| {
                    asked.with(6, yes);
                    out(Event::Outside(asked.text(3).unwrap_or_default()));
                },
            );
            let out = tell.clone();
            self.page.on(
                34,
                GUID::from_u128(0x57213f19_00e6_49fa_8e07_898ea01ecbd2),
                move |said| {
                    if let Some(text) = said.text(5) {
                        out(Event::Message(text));
                    }
                },
            );
            let out = tell.clone();
            self.page.on(
                25,
                GUID::from_u128(0x79e0aea4_990b_42d9_aa1d_0fcc2e5bc7f1),
                move |failed| match failed.get(3, 0i32) {
                    Some(0) => out(Event::Broken(true)),
                    Some(1) => out(Event::Broken(false)),
                    _ => {} // the others come back by themselves
                },
            );
            self.watch(
                46,
                GUID::from_u128(0xf5f2b923_953e_4042_9f95_f3a118e1afd4),
                tell.clone(),
                |page| page.text(48).map(Event::Title),
            );
            self.watch(
                52,
                GUID::from_u128(0xe45d98b1_afef_45be_8baf_6c7728867f73),
                tell,
                |page| page.get(54, 0 as BOOL).map(|on| Event::FullScreen(on != 0)),
            );
        }
        self.go(home);
    }

    /// For what the page changed about itself: who sends it is the page, and it is asked what it is now.
    unsafe fn watch(
        &self,
        i: usize,
        id: GUID,
        tell: impl Fn(Event) + 'static,
        what: impl Fn(&Com) -> Option<Event> + 'static,
    ) {
        let handler = Handler::that(id, move |page, _| {
            let page = unsafe { Com::hold(page as *mut c_void) };
            if let Some(event) = page.and_then(|page| what(&page)) {
                tell(event);
            }
        });
        let add: unsafe extern "system" fn(*mut c_void, *mut c_void, *mut i64) -> HRESULT =
            unsafe { self.page.method(i) };
        let mut token = 0;
        unsafe { add(self.page.0, handler.0, &mut token) };
    }

    pub fn go(&self, address: &str) {
        unsafe { self.page.with(5, wide(address).as_ptr()) };
    }

    pub fn fill(&self, area: RECT) {
        unsafe { self.controller.with(6, area) };
    }

    /// Whether somebody can see it: if not, the page stops drawing.
    pub fn see(&self, seen: bool) {
        unsafe { self.controller.with(4, BOOL::from(seen)) };
    }

    /// The keyboard goes to the page.
    pub fn focus(&self) {
        unsafe { self.controller.with(12, 0i32) };
    }

    /// The window moved: what the page opens over itself has to follow.
    pub fn moved(&self) {
        self.call(23);
    }

    pub fn close(&self) {
        self.call(24);
    }

    fn call(&self, i: usize) {
        let f: unsafe extern "system" fn(*mut c_void) -> HRESULT =
            unsafe { self.controller.method(i) };
        unsafe { f(self.controller.0) };
    }
}
