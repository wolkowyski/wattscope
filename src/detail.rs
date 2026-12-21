//! How hard each part is working: usage, clocks, memory and temperatures. Nothing here is needed
//! to measure the consumption, so it is only read while a page is open.

use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

use crate::inventory::{Adapter, Disk, Smbios, dedicated_gpus};
use crate::json;
use crate::sources::HwinfoReading;
use crate::win::CounterArray;

const MB: f64 = 1024.0 * 1024.0;

/// Any of these can be missing on an older Windows; then its figure is just absent.
pub struct Detail {
    threads: Option<CounterArray>,
    clocks: Option<CounterArray>,
    engines: Option<CounterArray>,
    dedicated: Option<CounterArray>,
    shared: Option<CounterArray>,
    disk_read: Option<CounterArray>,
    disk_write: Option<CounterArray>,
    /// In the order of the cards on the page; None if Windows does not list it.
    adapters: Vec<Option<Adapter>>,
    disk_temps: HashMap<u32, f64>,
    disk_temps_at: Option<Instant>,
}

impl Detail {
    pub fn open(gpu_names: &[String]) -> Self {
        let counter = |path: &str| CounterArray::open(path).ok();
        let mut left = dedicated_gpus();
        let adapters = gpu_names.iter().map(|name| {
            let same = |a: &Adapter| a.name.contains(name.as_str()) || name.contains(&a.name);
            left.iter().position(same).map(|i| left.remove(i))
        });
        Self {
            adapters: adapters.collect(),
            threads: counter(r"\Processor Information(*)\% Processor Utility"),
            clocks: counter(r"\Processor Information(*)\Actual Frequency"),
            engines: counter(r"\GPU Engine(*)\Utilization Percentage"),
            dedicated: counter(r"\GPU Adapter Memory(*)\Dedicated Usage"),
            shared: counter(r"\GPU Adapter Memory(*)\Shared Usage"),
            disk_read: counter(r"\PhysicalDisk(*)\Disk Read Bytes/sec"),
            disk_write: counter(r"\PhysicalDisk(*)\Disk Write Bytes/sec"),
            disk_temps: HashMap::new(),
            disk_temps_at: None,
        }
    }

    pub fn json(&mut self, smbios: &Smbios, disks: &[Disk], hwinfo: &HwinfoReading) -> String {
        format!(
            r#"{{"cpu":{},"gpus":{},"ram":{},"disks":{},"board":{}}}"#,
            self.cpu(hwinfo),
            self.gpus(hwinfo),
            ram(smbios, hwinfo),
            self.disks(disks, hwinfo),
            json::list(
                hwinfo
                    .temps
                    .iter()
                    .filter(|t| smbios
                        .product
                        .as_ref()
                        .is_some_and(|p| t.sensor.contains(p)))
                    .filter(|t| t.label != "CPU") // the CPU has its own, better one
                    .map(|t| format!("[{},{:.0}]", json::text(&t.label), t.celsius))
            ),
        )
    }

    fn cpu(&self, hwinfo: &HwinfoReading) -> String {
        let usage = threads(&read(&self.threads));
        let clocks = threads(&read(&self.clocks));
        let average = |values: &[f64]| {
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        };
        let own = |label: &str| {
            let mut all = hwinfo.temps.iter();
            all.find(|t| t.sensor.starts_with("CPU [") && t.label == label)
                .map(|t| t.celsius)
        };
        // AMD, then Intel.
        let temp = ["CPU (Tctl/Tdie)", "CPU Package", "CPU Die (average)"]
            .into_iter()
            .find_map(own);
        let cores = hwinfo
            .temps
            .iter()
            .filter(|t| t.sensor.starts_with("CPU [") && is_core_label(&t.label));
        format!(
            r#"{{"use":{},"mhz":{},"temp":{},"threads":{},"core_temps":{}}}"#,
            json::number(average(&usage), 1),
            json::number(average(&clocks), 0),
            json::number(temp, 0),
            json::list(
                usage.iter().enumerate().map(|(i, u)| {
                    format!("[{u:.0},{}]", json::number(clocks.get(i).copied(), 0))
                })
            ),
            json::list(cores.map(|t| format!("{:.0}", t.celsius))),
        )
    }

    fn gpus(&self, hwinfo: &HwinfoReading) -> String {
        let (engines, dedicated, shared) = (
            read(&self.engines),
            read(&self.dedicated),
            read(&self.shared),
        );
        json::list(self.adapters.iter().map(|adapter| {
            let Some(a) = adapter else {
                return "null".into();
            };
            let sum = |items: &[(String, f64)]| {
                let own = items.iter().filter(|(name, _)| a.owns(name));
                own.map(|(_, bytes)| bytes).sum::<f64>()
            };
            let own_temp = |label: &str| {
                let mut all = hwinfo.temps.iter();
                all.find(|t| t.sensor.contains(&a.name) && t.label == label)
                    .map(|t| t.celsius)
            };
            let state = a.state();
            format!(
                r#"{{"engines":{},"vram":[{:.0},{:.0}],"shared":[{:.0},{:.0}],"temp":{},"hot":{},"mem_temp":{},"rpm":{},"mhz":{},"max_mhz":{}}}"#,
                json::list(
                    engine_usage(engines.iter().filter(|(name, _)| a.owns(name)))
                        .iter()
                        .map(|(kind, pct)| format!("[{},{pct:.1}]", json::text(kind)))
                ),
                sum(&dedicated) / MB,
                a.dedicated_bytes as f64 / MB,
                sum(&shared) / MB,
                a.shared_bytes as f64 / MB,
                json::number(state.celsius, 0),
                json::number(own_temp("GPU Hot Spot Temperature"), 0),
                json::number(own_temp("GPU Memory Junction Temperature"), 0),
                json::number(state.fan_rpm, 0),
                json::number(state.mhz, 0),
                json::number(state.max_mhz, 0),
            )
        }))
    }

    fn disks(&mut self, disks: &[Disk], hwinfo: &HwinfoReading) -> String {
        const EVERY: Duration = Duration::from_secs(10); // temperatures move slowly
        if self.disk_temps_at.is_none_or(|t| t.elapsed() >= EVERY) {
            self.disk_temps_at = Some(Instant::now());
            let temps = disks.iter().filter_map(|d| Some((d.index, d.celsius()?)));
            self.disk_temps = temps.collect();
        }
        let (read_rate, write_rate) = (read(&self.disk_read), read(&self.disk_write));
        json::list(disks.iter().map(|d| {
            let own = |items: &[(String, f64)]| {
                let mut all = items.iter();
                // Instances look like "0 C: D:".
                all.find(|(name, _)| name.split(' ').next() == Some(&d.index.to_string()))
                    .cloned()
            };
            let (reading, writing) = (own(&read_rate), own(&write_rate));
            let letters = reading.as_ref().and_then(|(name, _)| name.split_once(' '));
            let temp = self.disk_temps.get(&d.index).copied().or_else(|| {
                let mut all = hwinfo.temps.iter();
                all.find(|t| t.label == "Drive Temperature" && d.is_named_in(&t.sensor))
                    .map(|t| t.celsius)
            });
            format!(
                r#"{{"letters":{},"read":{},"write":{},"temp":{}}}"#,
                json::text(letters.map_or("", |(_, rest)| rest)),
                json::number(reading.as_ref().map(|r| r.1 / MB), 2),
                json::number(writing.map(|w| w.1 / MB), 2),
                json::number(temp, 0),
            )
        }))
    }
}

fn read(counter: &Option<CounterArray>) -> Vec<(String, f64)> {
    let Some(counter) = counter else {
        return Vec::new();
    };
    counter.collect();
    counter.formatted()
}

/// Values of the instances "group,number", in the order Windows numbers the threads.
fn threads(instances: &[(String, f64)]) -> Vec<f64> {
    let mut found: Vec<(u32, u32, f64)> = instances
        .iter()
        .filter_map(|(name, value)| {
            let (group, number) = name.split_once(',')?;
            Some((group.parse().ok()?, number.parse().ok()?, *value))
        })
        .collect();
    found.sort_by_key(|&(group, number, _)| (group, number));
    found.into_iter().map(|(_, _, value)| value).collect()
}

/// "Core0 (CCD1)" on AMD; "Core 0", "P-core 0" and "E-core 8" on Intel, which also lists the
/// distance to the limit as if it were a temperature.
fn is_core_label(label: &str) -> bool {
    let label = label.to_ascii_lowercase();
    let name = label.trim_start_matches("p-").trim_start_matches("e-");
    let number = name.strip_prefix("core").map(str::trim_start);
    number.is_some_and(|n| n.starts_with(|c: char| c.is_ascii_digit())) && !label.contains("dist")
}

/// Busiest engine of each kind, adding up every program that uses it, like the Task Manager.
fn engine_usage<'a>(
    instances: impl Iterator<Item = &'a (String, f64)>,
) -> BTreeMap<&'static str, f64> {
    let mut engines: HashMap<&str, f64> = HashMap::new();
    for (name, pct) in instances {
        // "pid_18_luid_0x0_0x1_phys_0_eng_3_engtype_VideoDecode"
        if let Some(engine) = name.find("_eng_") {
            *engines.entry(&name[engine..]).or_default() += pct;
        }
    }
    let mut kinds = BTreeMap::new();
    for (engine, pct) in engines {
        let name = engine.to_ascii_lowercase();
        let known = ["decode", "encode", "codec", "compute", "cuda", "copy", "3d"];
        let Some(kind) = known.into_iter().find(|k| name.contains(k)) else {
            continue;
        };
        let kind = if kind == "cuda" { "compute" } else { kind };
        let busiest: &mut f64 = kinds.entry(kind).or_default();
        *busiest = busiest.max(pct.min(100.0));
    }
    kinds
}

fn ram(smbios: &Smbios, hwinfo: &HwinfoReading) -> String {
    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    unsafe { GlobalMemoryStatusEx(&mut status) };
    let total = status.ullTotalPhys as f64 / MB;
    let modules = smbios.modules.iter().enumerate().map(|(i, m)| {
        let named = hwinfo.dimms.iter().find(|d| d.sensor.contains(&m.slot));
        let dimm = named.or_else(|| {
            let same = hwinfo.dimms.len() == smbios.modules.len();
            hwinfo.dimms.get(i).filter(|_| same)
        });
        let temp = dimm.and_then(|d| {
            let mut all = hwinfo.temps.iter();
            all.find(|t| t.sensor == d.sensor).map(|t| t.celsius)
        });
        format!(
            "[{},{}]",
            json::number(dimm.map(|d| d.watts), 2),
            json::number(temp, 0)
        )
    });
    format!(
        r#"{{"used":{:.0},"total":{total:.0},"modules":{}}}"#,
        total - status.ullAvailPhys as f64 / MB,
        json::list(modules)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn instances(list: &[(&str, f64)]) -> Vec<(String, f64)> {
        list.iter().map(|(n, v)| (n.to_string(), *v)).collect()
    }

    #[test]
    fn threads_follow_their_number_and_skip_the_totals() {
        let list = instances(&[
            ("0,10", 5.0),
            ("0,2", 3.0),
            ("0,_Total", 99.0),
            ("_Total", 99.0),
            ("1,0", 7.0),
            ("0,0", 1.0),
        ]);
        assert_eq!(threads(&list), [1.0, 3.0, 5.0, 7.0]);
    }

    #[test]
    fn engine_usage_adds_programs_and_keeps_the_busiest_engine() {
        let list = instances(&[
            ("pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 20.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 15.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_9_engtype_3D", 5.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_4_engtype_VideoDecode", 8.0),
            (
                "pid_2_luid_0x0_0x1_phys_0_eng_5_engtype_High Priority Compute",
                2.0,
            ),
            ("pid_2_luid_0x0_0x1_phys_0_eng_7_engtype_Security", 50.0),
        ]);
        let usage: Vec<_> = engine_usage(list.iter()).into_iter().collect();
        assert_eq!(usage, [("3d", 35.0), ("compute", 2.0), ("decode", 8.0)]);
    }

    #[test]
    fn core_temperatures_are_told_apart_from_the_rest() {
        for core in ["Core0 (CCD1)", "Core 3", "P-core 0", "E-core 11"] {
            assert!(is_core_label(core), "{core}");
        }
        for other in ["Core 0 Distance to TjMAX", "Core Max", "L3 Cache (CCD1)"] {
            assert!(!is_core_label(other), "{other}");
        }
    }
}
