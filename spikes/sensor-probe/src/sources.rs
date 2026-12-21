//! Power sources validated in the spike. None of them needs admin rights.

use std::ffi::c_void;

use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows_sys::Win32::System::Memory::{FILE_MAP_READ, MapViewOfFile, OpenFileMappingW};
use windows_sys::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE, PDH_FMT_DOUBLE, PdhAddEnglishCounterW, PdhCollectQueryData,
    PdhGetFormattedCounterValue, PdhOpenQueryW,
};
use windows_sys::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// CPU model as Windows reports it, e.g. "AMD Ryzen 5 7600 6-Core Processor".
pub fn cpu_name() -> Option<String> {
    let key = wide(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
    let value = wide("ProcessorNameString");
    let mut buf = [0u16; 256];
    let mut size = std::mem::size_of_val(&buf) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    (rc == 0).then(|| {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len]).trim().to_owned()
    })
}

/// CPU package power from the Windows "Energy Meter" performance counter (RAPL, reported in mW).
pub struct CpuEnergyMeter {
    query: *mut c_void,
    counter: *mut c_void,
}

impl CpuEnergyMeter {
    pub fn open() -> Result<Self, String> {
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

    pub fn watts(&self) -> Option<f64> {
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
pub struct Nvml {
    device: *mut c_void,
    get_power: unsafe extern "C" fn(*mut c_void, *mut u32) -> i32,
    name: Option<String>,
}

impl Nvml {
    pub fn open() -> Result<Self, String> {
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
            let get_name: unsafe extern "C" fn(*mut c_void, *mut u8, u32) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetName\0")?);

            let rc = init();
            if rc != 0 {
                return Err(format!("nvmlInit_v2 failed: {rc}"));
            }
            let mut device = std::ptr::null_mut();
            let rc = by_index(0, &mut device);
            if rc != 0 {
                return Err(format!("no GPU at index 0: {rc}"));
            }
            let mut buf = [0u8; 96];
            let name = (get_name(device, buf.as_mut_ptr(), buf.len() as u32) == 0).then(|| {
                let len = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
                String::from_utf8_lossy(&buf[..len]).into_owned()
            });
            Ok(Self {
                device,
                get_power,
                name,
            })
        }
    }

    pub fn name(&self) -> Option<&str> {
        self.name.as_deref()
    }

    pub fn watts(&self) -> Option<f64> {
        let mut mw = 0u32;
        (unsafe { (self.get_power)(self.device, &mut mw) } == 0).then(|| mw as f64 / 1000.0)
    }
}

/// Optional: DDR5 DIMM power from HWiNFO shared memory (only if HWiNFO runs with it enabled).
pub struct HwinfoDimms {
    base: *const u8,
}

impl HwinfoDimms {
    const READING_POWER: u32 = 5;

    pub fn open() -> Result<Self, String> {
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
    pub fn watts(&self) -> Option<f64> {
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
