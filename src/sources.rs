//! Live readings. None of them needs admin rights, and each one may be missing on a given PC.

use std::ffi::c_void;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{
    CloseHandle, FreeLibrary, HANDLE, HMODULE, INVALID_HANDLE_VALUE,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
};
use windows_sys::Win32::System::Memory::{
    FILE_MAP_READ, MEMORY_BASIC_INFORMATION, MEMORY_MAPPED_VIEW_ADDRESS, MapViewOfFile,
    OpenFileMappingW, UnmapViewOfFile, VirtualQuery,
};

use crate::win::{CounterArray, from_bytes, from_wide, wide};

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
    /// The graphics inside the processor, which are part of `package`. Only Intel reports them.
    pub graphics: Option<f64>,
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

    // Many Intel ones have the channels of the memory and the graphics and never count anything on
    // them: that is a part without a meter, and not a part that uses nothing.
    let counted = |suffix: &str| {
        let used = energy.iter().any(|(n, e)| n.ends_with(suffix) && *e > 0.0);
        let all = watts(suffix).into_iter().map(|(_, w)| w);
        all.reduce(|a, b| a + b).filter(|_| used)
    };
    let mut cores = watts("_CORE");
    // "Core10" must come after "Core9".
    cores.sort_by_key(|(name, _)| (name.len(), *name));
    Some(CpuReading {
        package: package?,
        cores: cores.into_iter().map(|(_, w)| w).collect(),
        dram: counted("_DRAM"),
        graphics: counted("_PP1"),
    })
}

// ---------- NVIDIA ----------

type NvmlDevice = *mut c_void;

/// Board power via NVML, loaded at runtime from the NVIDIA driver (no link-time dependency).
pub struct Nvml {
    cards: Vec<Card>,
    get_power: unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32,
    /// Older drivers do not have them.
    get_energy: Option<unsafe extern "C" fn(NvmlDevice, *mut u64) -> i32>,
    get_limit: Option<unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32>,
    get_brakes: Option<unsafe extern "C" fn(NvmlDevice, *mut u64) -> i32>,
    pub names: Vec<String>,
    /// The last one to go, because all of the above is inside it.
    _library: Library,
}

/// The one of the driver. An update brings another one, which is only loaded after letting go of
/// this one.
struct Library {
    module: HMODULE,
    /// Once it was started.
    shutdown: Option<unsafe extern "C" fn() -> i32>,
}

impl Drop for Library {
    fn drop(&mut self) {
        unsafe {
            if let Some(shutdown) = self.shutdown {
                shutdown();
            }
            FreeLibrary(self.module);
        }
    }
}

struct Card {
    device: NvmlDevice,
    /// Its power is the average of the last second, and not the one of an instant.
    averages: bool,
    /// Millijoules that its counter had in the previous reading.
    last: Option<(u64, Instant)>,
    /// The limit it came with, whatever it was changed to later.
    factory_watts: Option<f64>,
}

/// How far a card can go, and what holds it back right now.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CardLimit {
    pub watts: Option<f64>,
    /// `power` or `heat`; None if it goes as fast as it wants.
    pub brake: Option<&'static str>,
}

impl CardLimit {
    // From nvml.h.
    const POWER: u64 = 0x4 | 0x80;
    const HEAT: u64 = 0x20 | 0x40;

    fn brake_of(reasons: u64) -> Option<&'static str> {
        // The heat matters more: a limit of power is how every card works at full.
        let heat = (reasons & Self::HEAT != 0).then_some("heat");
        heat.or((reasons & Self::POWER != 0).then_some("power"))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CardWatts {
    pub now: f64,
    /// On average since the previous reading.
    pub mean: f64,
}

impl CardWatts {
    /// How long the average of the driver covers, with some slack for a reading that arrives late.
    const COVERED: Duration = Duration::from_millis(1500);

    /// `counted` is what the energy counter of the card says about the time since the last reading.
    /// It only takes the place of the power where a single reading misses part of that time: over
    /// the same time both agree within 2 % on an RTX 3090.
    fn new(now: f64, averages: bool, counted: Option<(f64, Duration)>) -> Self {
        let mean = match counted {
            Some((watts, time)) if !averages || time > Self::COVERED => watts,
            _ => now,
        };
        Self { now, mean }
    }
}

impl Nvml {
    /// From this architecture on, the power is an average.
    const AMPERE: u32 = 7;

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
            let mut library = Library {
                module: lib,
                shutdown: None,
            };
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
            let get_energy: Option<unsafe extern "C" fn(NvmlDevice, *mut u64) -> i32> =
                sym(b"nvmlDeviceGetTotalEnergyConsumption\0")
                    .ok()
                    .map(|f| std::mem::transmute(f));
            let get_limit: Option<unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32> =
                sym(b"nvmlDeviceGetEnforcedPowerLimit\0")
                    .ok()
                    .map(|f| std::mem::transmute(f));
            let get_factory_limit: Option<unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32> =
                sym(b"nvmlDeviceGetPowerManagementDefaultLimit\0")
                    .ok()
                    .map(|f| std::mem::transmute(f));
            let get_brakes: Option<unsafe extern "C" fn(NvmlDevice, *mut u64) -> i32> =
                sym(b"nvmlDeviceGetCurrentClocksThrottleReasons\0")
                    .ok()
                    .map(|f| std::mem::transmute(f));
            let get_architecture: Option<unsafe extern "C" fn(NvmlDevice, *mut u32) -> i32> =
                sym(b"nvmlDeviceGetArchitecture\0")
                    .ok()
                    .map(|f| std::mem::transmute(f));

            let rc = init();
            if rc != 0 {
                return Err(format!("nvmlInit_v2 failed: {rc}"));
            }
            library.shutdown = sym(b"nvmlShutdown\0").ok().map(|f| std::mem::transmute(f));
            let mut count = 0;
            get_count(&mut count);
            let (mut cards, mut names) = (Vec::new(), Vec::new());
            for i in 0..count {
                let mut device = std::ptr::null_mut();
                let mut mw = 0;
                // Some old or laptop cards do not report power: leave them to the fallback.
                if by_index(i, &mut device) != 0 || get_power(device, &mut mw) != 0 {
                    continue;
                }
                let mut buf = [0u8; 96];
                get_name(device, buf.as_mut_ptr(), buf.len() as u32);
                let mut architecture = 0;
                let known = get_architecture.is_some_and(|f| f(device, &mut architecture) == 0);
                let factory = get_factory_limit.is_some_and(|f| f(device, &mut mw) == 0);
                cards.push(Card {
                    device,
                    averages: known && architecture >= Self::AMPERE,
                    last: None,
                    factory_watts: factory.then(|| f64::from(mw) / 1000.0),
                });
                names.push(from_bytes(&buf));
            }
            if cards.is_empty() {
                return Err("no NVIDIA card reports its power".into());
            }
            Ok(Self {
                cards,
                get_power,
                get_energy,
                get_limit,
                get_brakes,
                names,
                _library: library,
            })
        }
    }

    /// The limit each card came with, in the order of `names`.
    pub fn factory_watts(&self) -> impl Iterator<Item = Option<f64>> {
        self.cards.iter().map(|card| card.factory_watts)
    }

    /// Of the card in that place of `names`.
    pub fn limit(&self, i: usize) -> CardLimit {
        let read = |card: &Card| {
            let mut mw = 0;
            let limit = self.get_limit;
            let limit = limit.filter(|f| unsafe { f(card.device, &mut mw) } == 0);
            let mut reasons = 0;
            let brakes = self.get_brakes;
            let brakes = brakes.filter(|f| unsafe { f(card.device, &mut reasons) } == 0);
            CardLimit {
                watts: limit.map(|_| f64::from(mw) / 1000.0),
                brake: brakes.and_then(|_| CardLimit::brake_of(reasons)),
            }
        };
        self.cards.get(i).map(read).unwrap_or_default()
    }

    /// One value per card, in the order of `names`; None if it stopped answering, or if `ask` says
    /// that it must not be asked.
    pub fn watts(&mut self, ask: impl Fn(usize) -> bool) -> Vec<Option<CardWatts>> {
        let read = |(i, card): (usize, &mut Card)| {
            if !ask(i) {
                card.last = None;
                return None;
            }
            let mut mw = 0u32;
            let power = unsafe { (self.get_power)(card.device, &mut mw) };
            let mut mj = 0u64;
            let energy = self.get_energy;
            let energy = energy.filter(|f| unsafe { f(card.device, &mut mj) } == 0);
            let energy = energy.map(|_| (mj, Instant::now()));
            let before = std::mem::replace(&mut card.last, energy);
            let counted = before.zip(energy).and_then(|((from, start), (to, end))| {
                let time = end.duration_since(start);
                // It starts again with the driver.
                let used = to.checked_sub(from).filter(|_| !time.is_zero())?;
                Some((used as f64 / 1000.0 / time.as_secs_f64(), time))
            });
            let now = f64::from(mw) / 1000.0;
            (power == 0).then(|| CardWatts::new(now, card.averages, counted))
        };
        self.cards.iter_mut().enumerate().map(read).collect()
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
/// without Energy Meter. The user opens and closes it at will, and the free version stops sharing
/// every 12 hours, so it is looked for on every reading: a failed attempt costs microseconds.
pub struct Hwinfo {
    map: Option<Mapping>,
    news: News,
    running: bool,
    last_search: Option<Instant>,
}

#[derive(Default)]
pub struct HwinfoReading {
    pub state: HwinfoState,
    pub cpu: Option<f64>,
    pub dimms: Vec<Dimm>,
    /// Name and RPM of every fan that is spinning, except the ones on the video card.
    pub fans: Vec<(String, f64)>,
    pub temps: Vec<Temperature>,
    /// How often HWiNFO itself reads the sensors.
    pub every: Option<Duration>,
    /// How long ago it brought these values.
    pub age: Option<Duration>,
}

impl HwinfoReading {
    /// The temperature of the processor, under the name it has on AMD or on Intel.
    pub fn cpu_temp(&self) -> Option<f64> {
        ["CPU (Tctl/Tdie)", "CPU Package", "CPU Die (average)"]
            .into_iter()
            .find_map(|label| {
                let mut all = self.temps.iter();
                all.find(|t| t.sensor.starts_with("CPU [") && t.label == label)
            })
            .map(|t| t.celsius)
    }

    /// The ones of the motherboard. The CPU has its own, better one.
    pub fn board_temps(&self, product: Option<&str>) -> impl Iterator<Item = &Temperature> {
        let own = move |t: &&Temperature| product.is_some_and(|p| t.sensor.contains(p));
        self.temps.iter().filter(own).filter(|t| t.label != "CPU")
    }

    /// The hottest module.
    pub fn ram_temp(&self) -> Option<f64> {
        let modules = self.temps.iter().filter(|t| t.sensor.contains("DIMM"));
        modules.map(|t| t.celsius).reduce(f64::max)
    }
}

/// Only DDR5 modules measure their own power.
pub struct Dimm {
    /// How HWiNFO names it, with the slot where it is.
    pub sensor: String,
    pub watts: f64,
}

pub struct Temperature {
    pub sensor: String,
    pub label: String,
    pub celsius: f64,
}

/// Lets the page say what is missing instead of just "no sensor".
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum HwinfoState {
    #[default]
    Closed,
    /// Open, but "Shared Memory Support" is off or it has not finished starting.
    NotSharing,
    Sharing,
}

/// What HWiNFO shares about the power of the parts, for the report: the names that it gives and
/// how much, whether wattscope uses them or not.
pub struct HwinfoReport {
    /// In a few words, what stands in the way or how many readings there are.
    pub state: String,
    pub power: Vec<Power>,
}

pub struct Power {
    pub sensor: String,
    pub label: String,
    pub watts: f64,
}

impl Hwinfo {
    /// Looks at the shared memory by itself, to tell apart all that can be wrong with it.
    pub fn report() -> HwinfoReport {
        let running = find_program(HWINFO).is_some();
        let nothing = |state: String| HwinfoReport {
            state,
            power: Vec::new(),
        };
        let Some(map) = Mapping::open() else {
            let error = std::io::Error::last_os_error().raw_os_error().unwrap_or(0);
            return nothing(match running {
                true => format!("open, but there is no shared memory (error {error})"),
                false => "not open".into(),
            });
        };
        if !map.is_active() {
            return nothing("open, but it switched its shared memory off".into());
        }
        let every = map.every().map_or(0, |e| e.as_millis());
        HwinfoReport {
            state: format!("sharing {} readings every {every} ms", map.usize_at(40)),
            power: map.power(),
        }
    }

    /// Going through the process list is slower than the rest, and only matters without data.
    const SEARCH: Duration = Duration::from_secs(5);

    pub fn new() -> Self {
        Self {
            map: None,
            news: News::default(),
            running: false,
            last_search: None,
        }
    }

    pub fn read(&mut self) -> HwinfoReading {
        let now = Instant::now();
        self.map = self.map.take().or_else(Mapping::open);
        if let Some(map) = &self.map {
            if map.is_active() && self.news.is_fresh(map.poll_time(), map.every(), now) {
                let age = self.news.last.map(|(_, since)| now.duration_since(since));
                return HwinfoReading {
                    age,
                    ..map.reading()
                };
            }
            // Let go of it: while someone holds the old block, a new HWiNFO cannot replace it.
            self.map = None;
        }
        if self
            .last_search
            .is_none_or(|t| now.duration_since(t) >= Self::SEARCH)
        {
            self.last_search = Some(now);
            self.running = find_program(HWINFO).is_some();
        }
        HwinfoReading {
            state: if self.running {
                HwinfoState::NotSharing
            } else {
                HwinfoState::Closed
            },
            ..HwinfoReading::default()
        }
    }
}

/// Tells live values from the ones a closed or frozen HWiNFO left behind.
#[derive(Default)]
struct News {
    last: Option<(i64, Instant)>,
}

impl News {
    /// Without news for this long, or for three rounds of a slow HWiNFO, the values are frozen.
    const STALE: Duration = Duration::from_secs(15);

    fn is_fresh(&mut self, poll_time: i64, every: Option<Duration>, now: Instant) -> bool {
        let stale = every.map_or(Self::STALE, |e| Self::STALE.max(3 * e));
        match self.last {
            Some((time, since)) if time == poll_time => now.duration_since(since) <= stale,
            _ => {
                self.last = Some((poll_time, now));
                true
            }
        }
    }
}

/// How the name of its .exe starts.
pub const HWINFO: &str = "hwinfo";

/// The process of an open program whose .exe name starts like this.
pub fn find_program(prefix: &str) -> Option<u32> {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snapshot, &mut entry);
        let mut found = None;
        while more != 0 && found.is_none() {
            let name = from_wide(&entry.szExeFile).to_ascii_lowercase();
            found = name.starts_with(prefix).then_some(entry.th32ProcessID);
            more = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        found
    }
}

struct Mapping {
    handle: HANDLE,
    view: MEMORY_MAPPED_VIEW_ADDRESS,
    /// Bytes that can be read. What HWiNFO writes there says where each thing is.
    size: usize,
}

impl Mapping {
    const SIGNATURE: u32 = 0x5369_5748; // set to another value when HWiNFO switches it off
    const TYPE_TEMPERATURE: u32 = 1;
    const TYPE_FAN: u32 = 3;
    const TYPE_POWER: u32 = 5;
    /// Bytes of a name, and of what is read of each reading.
    const TEXT: usize = 128;
    const READING: usize = 292;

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
            let mut about = MEMORY_BASIC_INFORMATION::default();
            VirtualQuery(view.Value, &mut about, size_of_val(&about));
            Some(Self {
                handle,
                view,
                size: about.RegionSize,
            })
        }
    }

    fn at<T: Copy>(&self, off: usize) -> T {
        unsafe { std::ptr::read_unaligned(self.view.Value.cast::<u8>().add(off).cast::<T>()) }
    }

    fn usize_at(&self, off: usize) -> usize {
        self.at::<u32>(off) as usize
    }

    fn text_at(&self, off: usize) -> String {
        from_bytes(&self.at::<[u8; Self::TEXT]>(off))
    }

    fn is_active(&self) -> bool {
        self.at::<u32>(0) == Self::SIGNATURE
    }

    fn poll_time(&self) -> i64 {
        self.at(12)
    }

    /// Only the versions that share it write something sensible there.
    fn every(&self) -> Option<Duration> {
        let ms: u32 = self.at(44);
        (100..=3_600_000)
            .contains(&ms)
            .then(|| Duration::from_millis(ms.into()))
    }

    /// Every reading of power, with its sensor. Not the ones of the drives, whose names carry their
    /// serial numbers.
    fn power(&self) -> Vec<Power> {
        let mut all = Vec::new();
        self.each(|kind, sensor, label, watts| {
            if kind == Self::TYPE_POWER
                && !["S.M.A.R.T", "Drive"].iter().any(|d| sensor.starts_with(d))
            {
                all.push(Power {
                    sensor,
                    label,
                    watts,
                });
            }
        });
        all
    }

    /// Goes through the readings that matter here: its type, its sensor, its name and its value.
    fn each(&self, mut take: impl FnMut(u32, String, String, f64)) {
        // Header (packed): sig, ver, rev: u32; poll_time: i64; then 6 x u32 offsets/sizes/counts.
        let (sensors, sensor_size) = (self.usize_at(20), self.usize_at(24));
        let (readings, reading_size) = (self.usize_at(32), self.usize_at(36));
        for i in 0..self.usize_at(40) {
            let r = readings + i * reading_size;
            if r + Self::READING > self.size {
                return; // it is writing it again right now
            }
            let kind: u32 = self.at(r);
            if [Self::TYPE_TEMPERATURE, Self::TYPE_FAN, Self::TYPE_POWER].contains(&kind) {
                let sensor = sensors + self.usize_at(r + 4) * sensor_size + 8;
                let value: f64 = self.at(r + 284);
                if sensor + Self::TEXT <= self.size && value.is_finite() {
                    take(kind, self.text_at(sensor), self.text_at(r + 12), value);
                }
            }
        }
    }

    fn reading(&self) -> HwinfoReading {
        let mut out = HwinfoReading {
            state: HwinfoState::Sharing,
            every: self.every(),
            ..HwinfoReading::default()
        };
        self.each(|kind, sensor, label, value| {
            if kind == Self::TYPE_TEMPERATURE {
                out.temps.push(Temperature {
                    sensor,
                    label,
                    celsius: value,
                });
            } else if kind == Self::TYPE_FAN {
                if value > 0.0 && !sensor.contains("GPU") {
                    out.fans.push((label, value));
                }
            } else if sensor.contains("DIMM") && label == "Total Power" {
                out.dimms.push(Dimm {
                    sensor,
                    watts: value,
                });
            } else if sensor.starts_with("CPU [") && label == "CPU Package Power" {
                *out.cpu.get_or_insert(0.0) += value;
            }
        });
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
    fn heat_holds_a_card_back_before_its_limit() {
        let brake = CardLimit::brake_of;
        assert_eq!([brake(0), brake(0x1), brake(0x100)], [None; 3]); // at rest, nothing holds it
        assert_eq!((brake(0x4), brake(0x80)), (Some("power"), Some("power")));
        assert_eq!(
            (brake(0x20 | 0x4), brake(0x40)),
            (Some("heat"), Some("heat"))
        );
    }

    #[test]
    fn package_cores_and_memory_come_from_their_own_channels() {
        let power = channels(&[
            ("RAPL_Package0_Core10_CORE", 3000.0),
            ("RAPL_Package0_Core2_CORE", 2000.0),
            ("RAPL_Package0_PKG", 35_000.0),
            ("RAPL_Package0_DRAM", 4000.0),
            ("RAPL_Package0_PP1", 1500.0),
            ("_Total", 44_000.0),
        ]);
        let mut energy = channels(&[
            ("RAPL_Package0_PKG", 5e12),
            ("RAPL_Package0_DRAM", 1e12),
            ("RAPL_Package0_PP1", 1e9),
        ]);
        assert_eq!(
            cpu_reading(&power, &energy),
            Some(CpuReading {
                package: 35.0,
                cores: vec![2.0, 3.0],
                dram: Some(4.0),
                graphics: Some(1.5),
            })
        );
        // An i9-13980HX has the channel of the memory, and it is always at zero.
        energy[1].1 = 0.0;
        assert_eq!(cpu_reading(&power, &energy).unwrap().dram, None);
        assert_eq!(cpu_reading(&channels(&[("_Total", 1.0)]), &[]), None);
    }

    #[test]
    fn the_energy_counter_covers_what_a_reading_misses() {
        let mean = |averages, ms| {
            let counted = Some((90.0, Duration::from_millis(ms)));
            CardWatts::new(100.0, averages, counted).mean
        };
        assert_eq!(mean(true, 1000), 100.0, "the driver already averaged it");
        assert_eq!((mean(true, 5000), mean(false, 1000)), (90.0, 90.0));
        assert_eq!(CardWatts::new(100.0, false, None).mean, 100.0);
    }

    #[test]
    fn values_hwinfo_left_behind_expire_until_it_reports_again() {
        let mut news = News::default();
        let start = Instant::now();
        let after = |secs| start + Duration::from_secs(secs);
        assert!(news.is_fresh(100, None, start));
        assert!(news.is_fresh(100, None, after(10)));
        assert!(!news.is_fresh(100, None, after(16)));
        assert!(
            !news.is_fresh(100, None, after(60)),
            "reopening the old block"
        );
        assert!(news.is_fresh(161, None, after(61)));
        let slow = Some(Duration::from_secs(20));
        assert!(news.is_fresh(161, slow, after(61 + 50)));
        assert!(!news.is_fresh(161, slow, after(61 + 70)));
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
