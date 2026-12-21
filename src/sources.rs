//! Live readings. None of them needs admin rights, and each one may be missing on a given PC.

use std::ffi::c_void;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
};
use windows_sys::Win32::System::Memory::{
    FILE_MAP_READ, MEMORY_MAPPED_VIEW_ADDRESS, MapViewOfFile, OpenFileMappingW, UnmapViewOfFile,
};

use crate::win::{CounterArray, from_bytes, wide};

// ---------- CPU ----------

/// CPU power from the Windows "Energy Meter" counters (RAPL). Each value is the energy used since
/// the previous reading divided by the time elapsed, so no peak is missed between readings.
pub struct CpuEnergyMeter {
    power: CounterArray,
    energy: CounterArray,
}

#[derive(Debug, Default, PartialEq)]
pub struct CpuReading {
    pub package: f64,
    /// Per physical core, on CPUs that report it.
    pub cores: Vec<f64>,
    /// Only some Intel CPUs report the memory they drive.
    pub dram: Option<f64>,
}

impl CpuEnergyMeter {
    pub fn open() -> Result<Self, String> {
        let this = Self {
            power: CounterArray::open(r"\Energy Meter(*)\Power")?,
            energy: CounterArray::open(r"\Energy Meter(*)\Energy")?,
        };
        if !this
            .channels()
            .iter()
            .any(|(name, _)| name.ends_with("_PKG"))
        {
            return Err("Energy Meter exists but has no CPU package channel".into());
        }
        Ok(this)
    }

    /// Every channel with its accumulated energy in picowatt-hours.
    pub fn channels(&self) -> Vec<(String, f64)> {
        self.energy.collect();
        self.energy.raw()
    }

    pub fn read(&self) -> Option<CpuReading> {
        if !self.power.collect() {
            return None;
        }
        cpu_reading(&self.power.formatted(), &self.channels())
    }
}

fn cpu_reading(power_mw: &[(String, f64)], energy: &[(String, f64)]) -> Option<CpuReading> {
    let watts = |suffix: &str| {
        power_mw
            .iter()
            .filter(|(name, _)| name.ends_with(suffix))
            .map(|(name, mw)| (name.as_str(), mw / 1000.0))
            .collect::<Vec<_>>()
    };

    // On some multi-die AMD CPUs every die repeats the counter of the whole socket. Two real
    // sockets never accumulate the same energy, so near-identical totals are the same counter.
    let mut seen: Vec<f64> = Vec::new();
    let mut package = None;
    for (name, w) in watts("_PKG") {
        let total = energy.iter().find(|(n, _)| n == name).map_or(0.0, |e| e.1);
        if total > 0.0 && seen.iter().any(|s| (s - total).abs() / total < 0.001) {
            continue;
        }
        seen.push(total);
        *package.get_or_insert(0.0) += w;
    }

    let mut cores = watts("_CORE");
    // "Core10" must come after "Core9".
    cores.sort_by_key(|(name, _)| (name.len(), *name));
    Some(CpuReading {
        package: package?,
        cores: cores.into_iter().map(|(_, w)| w).collect(),
        dram: watts("_DRAM")
            .into_iter()
            .map(|(_, w)| w)
            .reduce(|a, b| a + b),
    })
}

// ---------- NVIDIA ----------

type NvmlDevice = *mut c_void;

/// Board power via NVML, loaded at runtime from the NVIDIA driver (no link-time dependency).
pub struct Nvml {
    devices: Vec<NvmlDevice>,
    get_power: unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32,
    pub names: Vec<String>,
}

impl Nvml {
    pub fn open() -> Result<Self, String> {
        unsafe {
            // System32 only: a file with this name next to the .exe must never be loaded.
            let lib = LoadLibraryExW(
                wide("nvml.dll").as_ptr(),
                std::ptr::null_mut(),
                LOAD_LIBRARY_SEARCH_SYSTEM32,
            );
            if lib.is_null() {
                return Err("nvml.dll not found (no NVIDIA driver?)".into());
            }
            let sym = |name: &[u8]| {
                GetProcAddress(lib, name.as_ptr())
                    .ok_or_else(|| format!("missing symbol {}", from_bytes(name)))
            };
            let init: unsafe extern "C" fn() -> i32 = std::mem::transmute(sym(b"nvmlInit_v2\0")?);
            let get_count: unsafe extern "C" fn(*mut u32) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetCount_v2\0")?);
            let by_index: unsafe extern "C" fn(u32, *mut NvmlDevice) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetHandleByIndex_v2\0")?);
            let get_power: unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetPowerUsage\0")?);
            let get_name: unsafe extern "C" fn(NvmlDevice, *mut u8, u32) -> i32 =
                std::mem::transmute(sym(b"nvmlDeviceGetName\0")?);

            let rc = init();
            if rc != 0 {
                return Err(format!("nvmlInit_v2 failed: {rc}"));
            }
            let mut count = 0;
            get_count(&mut count);
            let (mut devices, mut names) = (Vec::new(), Vec::new());
            for i in 0..count {
                let mut device = std::ptr::null_mut();
                let mut mw = 0;
                // Some old or laptop cards do not report power: leave them to the fallback.
                if by_index(i, &mut device) != 0 || get_power(device, &mut mw) != 0 {
                    continue;
                }
                let mut buf = [0u8; 96];
                get_name(device, buf.as_mut_ptr(), buf.len() as u32);
                devices.push(device);
                names.push(from_bytes(&buf));
            }
            if devices.is_empty() {
                return Err("no NVIDIA card reports its power".into());
            }
            Ok(Self {
                devices,
                get_power,
                names,
            })
        }
    }

    /// One value per card, in the order of `names`; None if it stopped answering.
    pub fn watts(&self) -> Vec<Option<f64>> {
        self.devices
            .iter()
            .map(|&device| {
                let mut mw = 0u32;
                (unsafe { (self.get_power)(device, &mut mw) } == 0).then(|| f64::from(mw) / 1000.0)
            })
            .collect()
    }
}

// ---------- disks ----------

pub struct DiskActivity(CounterArray);

impl DiskActivity {
    pub fn open() -> Result<Self, String> {
        CounterArray::open(r"\PhysicalDisk(*)\% Idle Time").map(Self)
    }

    /// `(disk number, busy fraction)` for every disk.
    pub fn busy(&self) -> Vec<(u32, f64)> {
        self.0.collect();
        self.0
            .formatted()
            .iter()
            .filter_map(|(instance, idle)| {
                // Instances look like "0 C:" or "1"; "_Total" is not a disk.
                let index = instance.split(' ').next()?.parse().ok()?;
                Some((index, (1.0 - idle / 100.0).clamp(0.0, 1.0)))
            })
            .collect()
    }
}

// ---------- HWiNFO ----------

/// Optional extras from HWiNFO's shared memory: DDR5 module power, fan speeds, and the CPU on PCs
/// without Energy Meter. The free version switches it off every 12 hours, so it can come and go.
pub struct Hwinfo {
    map: Option<Mapping>,
    last_poll: i64,
    last_change: Instant,
    last_attempt: Option<Instant>,
}

#[derive(Default)]
pub struct HwinfoReading {
    pub cpu: Option<f64>,
    pub dimms: Option<f64>,
    /// Name and RPM of every fan that is spinning, except the ones on the video card.
    pub fans: Vec<(String, f64)>,
}

impl Hwinfo {
    const RETRY: Duration = Duration::from_secs(10);
    /// HWiNFO polls every 2 s by default; without news for this long the values are frozen.
    const STALE: Duration = Duration::from_secs(15);

    pub fn new() -> Self {
        Self {
            map: None,
            last_poll: 0,
            last_change: Instant::now(),
            last_attempt: None,
        }
    }

    pub fn read(&mut self) -> HwinfoReading {
        if self.map.is_none() && self.last_attempt.is_none_or(|t| t.elapsed() >= Self::RETRY) {
            self.last_attempt = Some(Instant::now());
            self.last_change = Instant::now();
            self.map = Mapping::open();
        }
        let Some(map) = &self.map else {
            return HwinfoReading::default();
        };
        let poll = map.poll_time();
        if poll != self.last_poll {
            self.last_poll = poll;
            self.last_change = Instant::now();
        }
        if !map.is_active() || self.last_change.elapsed() > Self::STALE {
            self.map = None;
            return HwinfoReading::default();
        }
        map.reading()
    }
}

struct Mapping {
    handle: HANDLE,
    view: MEMORY_MAPPED_VIEW_ADDRESS,
}

impl Mapping {
    const SIGNATURE: u32 = 0x5369_5748; // set to another value when HWiNFO switches it off
    const TYPE_FAN: u32 = 3;
    const TYPE_POWER: u32 = 5;

    fn open() -> Option<Self> {
        unsafe {
            let handle =
                OpenFileMappingW(FILE_MAP_READ, 0, wide(r"Global\HWiNFO_SENS_SM2").as_ptr());
            if handle.is_null() {
                return None;
            }
            let view = MapViewOfFile(handle, FILE_MAP_READ, 0, 0, 0);
            if view.Value.is_null() {
                CloseHandle(handle);
                return None;
            }
            Some(Self { handle, view })
        }
    }

    fn at<T: Copy>(&self, off: usize) -> T {
        unsafe { std::ptr::read_unaligned(self.view.Value.cast::<u8>().add(off).cast::<T>()) }
    }

    fn usize_at(&self, off: usize) -> usize {
        self.at::<u32>(off) as usize
    }

    fn text_at(&self, off: usize) -> String {
        from_bytes(&self.at::<[u8; 128]>(off))
    }

    fn is_active(&self) -> bool {
        self.at::<u32>(0) == Self::SIGNATURE
    }

    fn poll_time(&self) -> i64 {
        self.at(12)
    }

    fn reading(&self) -> HwinfoReading {
        // Header (packed): sig, ver, rev: u32; poll_time: i64; then 6 x u32 offsets/sizes/counts.
        let (sensors, sensor_size) = (self.usize_at(20), self.usize_at(24));
        let (readings, reading_size) = (self.usize_at(32), self.usize_at(36));
        let mut out = HwinfoReading::default();
        for i in 0..self.usize_at(40) {
            let r = readings + i * reading_size;
            let kind: u32 = self.at(r);
            if kind != Self::TYPE_POWER && kind != Self::TYPE_FAN {
                continue;
            }
            let sensor = self.text_at(sensors + self.usize_at(r + 4) * sensor_size + 8);
            let value: f64 = self.at(r + 284);
            let label = self.text_at(r + 12);
            if kind == Self::TYPE_FAN {
                if value > 0.0 && !sensor.contains("GPU") {
                    out.fans.push((label, value));
                }
            } else if sensor.contains("DIMM") && label == "Total Power" {
                *out.dimms.get_or_insert(0.0) += value;
            } else if sensor.starts_with("CPU [") && label == "CPU Package Power" {
                *out.cpu.get_or_insert(0.0) += value;
            }
        }
        out
    }
}

impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe {
            UnmapViewOfFile(self.view);
            CloseHandle(self.handle);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channels(list: &[(&str, f64)]) -> Vec<(String, f64)> {
        list.iter().map(|(n, v)| (n.to_string(), *v)).collect()
    }

    #[test]
    fn package_cores_and_memory_come_from_their_own_channels() {
        let power = channels(&[
            ("RAPL_Package0_Core10_CORE", 3000.0),
            ("RAPL_Package0_Core2_CORE", 2000.0),
            ("RAPL_Package0_PKG", 35_000.0),
            ("RAPL_Package0_DRAM", 4000.0),
            ("_Total", 44_000.0),
        ]);
        let energy = channels(&[("RAPL_Package0_PKG", 5e12)]);
        assert_eq!(
            cpu_reading(&power, &energy),
            Some(CpuReading {
                package: 35.0,
                cores: vec![2.0, 3.0],
                dram: Some(4.0)
            })
        );
        assert_eq!(cpu_reading(&channels(&[("_Total", 1.0)]), &[]), None);
    }

    #[test]
    fn repeated_die_counters_count_once_and_real_sockets_add_up() {
        let power = channels(&[
            ("RAPL_Package0_PKG", 100_000.0),
            ("RAPL_Package1_PKG", 100_000.0),
        ]);
        let mirrored = channels(&[
            ("RAPL_Package0_PKG", 5.000e12),
            ("RAPL_Package1_PKG", 5.0001e12),
        ]);
        assert_eq!(cpu_reading(&power, &mirrored).unwrap().package, 100.0);
        let sockets = channels(&[("RAPL_Package0_PKG", 5.0e12), ("RAPL_Package1_PKG", 4.2e12)]);
        assert_eq!(cpu_reading(&power, &sockets).unwrap().package, 200.0);
    }
}
