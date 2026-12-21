//! Throwaway spike: prove we can read CPU, GPU and (optionally) RAM power from Rust
//! without admin rights and without depending on HWiNFO/LHM for CPU and GPU.
//!
//! Usage: sensor-probe [seconds]   (default 10)

use std::ffi::c_void;
use std::time::{Duration, Instant};

use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows_sys::Win32::System::Memory::{FILE_MAP_READ, MapViewOfFile, OpenFileMappingW};
use windows_sys::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE, PDH_FMT_DOUBLE, PdhAddEnglishCounterW, PdhCollectQueryData,
    PdhGetFormattedCounterValue, PdhOpenQueryW,
};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// CPU package power from the Windows "Energy Meter" performance counter (RAPL, reported in mW).
struct CpuEnergyMeter {
    query: *mut c_void,
    counter: *mut c_void,
}

impl CpuEnergyMeter {
    fn open() -> Result<Self, String> {
        let mut query = std::ptr::null_mut();
        let mut counter = std::ptr::null_mut();
        let path = wide(r"\Energy Meter(RAPL_Package0_PKG)\Power");
        unsafe {
            let rc = PdhOpenQueryW(std::ptr::null(), 0, &mut query);
            if rc != 0 {
                return Err(format!("PdhOpenQueryW failed: {rc:#x}"));
            }
            let rc = PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter);
            if rc != 0 {
                return Err(format!("Energy Meter counter not available: {rc:#x}"));
            }
            PdhCollectQueryData(query); // rate counters need a first sample
        }
        Ok(Self { query, counter })
    }

    fn watts(&self) -> Option<f64> {
        let mut value = PDH_FMT_COUNTERVALUE::default();
        unsafe {
            if PdhCollectQueryData(self.query) != 0 {
                return None;
            }
            let rc = PdhGetFormattedCounterValue(
                self.counter,
                PDH_FMT_DOUBLE,
                std::ptr::null_mut(),
                &mut value,
            );
            (rc == 0 && value.CStatus == 0).then(|| value.Anonymous.doubleValue / 1000.0)
        }
    }
}

/// GPU board power via NVML, loaded at runtime from the NVIDIA driver (no link-time dependency).
struct Nvml {
    device: *mut c_void,
    get_power: unsafe extern "C" fn(*mut c_void, *mut u32) -> i32,
}

impl Nvml {
    fn open() -> Result<Self, String> {
        unsafe {
            let lib = LoadLibraryW(wide("nvml.dll").as_ptr());
            if lib.is_null() {
                return Err("nvml.dll not found (no NVIDIA driver?)".into());
            }
            let sym = |name: &[u8]| {
                GetProcAddress(lib, name.as_ptr())
                    .ok_or_else(|| format!("missing symbol {}", String::from_utf8_lossy(name)))
            };
            let init: unsafe extern "C" fn() -> i32 = std::mem::transmute(sym(b"nvmlInit_v2\0")?);
            let by_index: unsafe extern "C" fn(u32, *mut *mut c_void) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetHandleByIndex_v2\0")?);
            let get_power: unsafe extern "C" fn(*mut c_void, *mut u32) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetPowerUsage\0")?);

            let rc = init();
            if rc != 0 {
                return Err(format!("nvmlInit_v2 failed: {rc}"));
            }
            let mut device = std::ptr::null_mut();
            let rc = by_index(0, &mut device);
            if rc != 0 {
                return Err(format!("no GPU at index 0: {rc}"));
            }
            Ok(Self { device, get_power })
        }
    }

    fn watts(&self) -> Option<f64> {
        let mut mw = 0u32;
        (unsafe { (self.get_power)(self.device, &mut mw) } == 0).then(|| mw as f64 / 1000.0)
    }
}

/// Optional: DDR5 DIMM power from HWiNFO shared memory (only if HWiNFO runs with it enabled).
struct HwinfoDimms {
    base: *const u8,
}

impl HwinfoDimms {
    const READING_POWER: u32 = 5;

    fn open() -> Result<Self, String> {
        unsafe {
            let handle =
                OpenFileMappingW(FILE_MAP_READ, 0, wide(r"Global\HWiNFO_SENS_SM2").as_ptr());
            if handle.is_null() {
                return Err("HWiNFO shared memory not enabled".into());
            }
            let view = MapViewOfFile(handle, FILE_MAP_READ, 0, 0, 0);
            if view.Value.is_null() {
                return Err("MapViewOfFile failed".into());
            }
            Ok(Self {
                base: view.Value as *const u8,
            })
        }
    }

    fn u32_at(&self, off: usize) -> u32 {
        unsafe { std::ptr::read_unaligned(self.base.add(off) as *const u32) }
    }

    fn cstr_at(&self, off: usize, max: usize) -> String {
        let bytes = unsafe { std::slice::from_raw_parts(self.base.add(off), max) };
        let end = bytes.iter().position(|&b| b == 0).unwrap_or(max);
        String::from_utf8_lossy(&bytes[..end]).into_owned()
    }

    /// Sum of "Total Power" over every DDR5 DIMM sensor, or None if no DIMM reports power.
    fn watts(&self) -> Option<f64> {
        // Header layout (packed): sig, ver, rev: u32; poll_time: i64; then 6 x u32 offsets/sizes/counts.
        let (sensor_off, sensor_size) = (self.u32_at(20) as usize, self.u32_at(24) as usize);
        let (reading_off, reading_size, readings) = (
            self.u32_at(32) as usize,
            self.u32_at(36) as usize,
            self.u32_at(40) as usize,
        );
        let mut total = None;
        for i in 0..readings {
            let r = reading_off + i * reading_size;
            if self.u32_at(r) != Self::READING_POWER || self.cstr_at(r + 12, 128) != "Total Power" {
                continue;
            }
            let sensor = self.u32_at(r + 4) as usize;
            if self
                .cstr_at(sensor_off + sensor * sensor_size + 8, 128)
                .contains("DIMM")
            {
                let value =
                    unsafe { std::ptr::read_unaligned(self.base.add(r + 284) as *const f64) };
                *total.get_or_insert(0.0) += value;
            }
        }
        total
    }
}

fn timed<T>(f: impl FnOnce() -> T) -> (T, Duration) {
    let t = Instant::now();
    let v = f();
    (v, t.elapsed())
}

fn fmt(w: Option<f64>) -> String {
    w.map_or("  n/d ".into(), |w| format!("{w:6.1}"))
}

fn main() {
    let seconds: u32 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(10);

    let report = |name: &str, r: &Result<(), String>| match r {
        Ok(()) => println!("[ok]   {name}"),
        Err(e) => println!("[skip] {name}: {e}"),
    };
    let cpu = CpuEnergyMeter::open();
    let gpu = Nvml::open();
    let ram = HwinfoDimms::open();
    report(
        "CPU  (Windows Energy Meter)",
        &cpu.as_ref().map(|_| ()).map_err(Clone::clone),
    );
    report(
        "GPU  (NVML)",
        &gpu.as_ref().map(|_| ()).map_err(Clone::clone),
    );
    report(
        "RAM  (HWiNFO, optional)",
        &ram.as_ref().map(|_| ()).map_err(Clone::clone),
    );

    println!("\n   t |  CPU W |  GPU W |  RAM W | total W | read us (cpu/gpu/ram)");
    std::thread::sleep(Duration::from_secs(1));
    for t in 1..=seconds {
        let (c, tc) = timed(|| cpu.as_ref().ok().and_then(CpuEnergyMeter::watts));
        let (g, tg) = timed(|| gpu.as_ref().ok().and_then(Nvml::watts));
        let (r, tr) = timed(|| ram.as_ref().ok().and_then(HwinfoDimms::watts));
        let total: f64 = [c, g, r].iter().flatten().sum();
        println!(
            "{t:4} | {} | {} | {} | {total:7.1} | {}/{}/{}",
            fmt(c),
            fmt(g),
            fmt(r),
            tc.as_micros(),
            tg.as_micros(),
            tr.as_micros()
        );
        std::thread::sleep(Duration::from_secs(1));
    }
}
