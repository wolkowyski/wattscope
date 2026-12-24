//! How hard each part is working: usage, clocks, memory and temperatures. Nothing here is needed
//! to measure the consumption, so it is only read while a page is open.

use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

use crate::hardware::inventory::{Adapter, Disk, RamModule, Smbios};
use crate::hardware::nap::Card;
use crate::hardware::own;
use crate::hardware::sources::{HwinfoReading, Nvml};
use crate::json;
use crate::win::CounterArray;

const MB: f64 = 1024.0 * 1024.0;

/// The graphics chips of the PC, for `Detail::json`.
pub struct Cards<'a> {
    /// In the order of the cards on the page; None if Windows does not list it.
    pub adapters: &'a [Option<Adapter>],
    /// Which ones can be asked.
    pub naps: &'a [Card],
    /// The one inside the processor.
    pub integrated: Option<&'a Adapter>,
    /// The first cards are its own.
    pub nvml: Option<&'a Nvml>,
}

/// Any of these can be missing on an older Windows; then its figure is just absent.
pub struct Detail {
    threads: Option<CounterArray>,
    clocks: Option<CounterArray>,
    engines: Option<CounterArray>,
    dedicated: Option<CounterArray>,
    shared: Option<CounterArray>,
    disk_read: Option<CounterArray>,
    disk_write: Option<CounterArray>,
    /// Megabytes of each NUMA node, in all and available.
    nodes: [Option<CounterArray>; 2],
    disk_temps: HashMap<u32, f64>,
    disk_temps_at: Option<Instant>,
}

impl Detail {
    pub fn open() -> Self {
        let counter = |path: &str| CounterArray::open(path).ok();
        Self {
            threads: counter(r"\Processor Information(*)\% Processor Utility"),
            clocks: counter(r"\Processor Information(*)\Actual Frequency"),
            engines: counter(r"\GPU Engine(*)\Utilization Percentage"),
            dedicated: counter(r"\GPU Adapter Memory(*)\Dedicated Usage"),
            shared: counter(r"\GPU Adapter Memory(*)\Shared Usage"),
            disk_read: counter(r"\PhysicalDisk(*)\Disk Read Bytes/sec"),
            disk_write: counter(r"\PhysicalDisk(*)\Disk Write Bytes/sec"),
            nodes: [
                counter(r"\NUMA Node Memory(*)\Total MBytes"),
                counter(r"\NUMA Node Memory(*)\Available MBytes"),
            ],
            disk_temps: HashMap::new(),
            disk_temps_at: None,
        }
    }

    pub fn json(
        &mut self,
        cards: &Cards,
        smbios: &Smbios,
        disks: &[Disk],
        hwinfo: &HwinfoReading,
    ) -> String {
        format!(
            r#"{{"cpu":{},"graphics":{},"gpus":{},"ram":{},"disks":{},"board":{},"own":{}}}"#,
            self.cpu(hwinfo),
            cards.integrated.map_or("null".into(), |a| self.graphics(a)),
            self.gpus(cards, hwinfo),
            self.ram(smbios, hwinfo),
            self.disks(disks, hwinfo),
            json::list(
                hwinfo
                    .board_temps(smbios.product.as_deref())
                    .map(|t| format!("[{},{:.0}]", json::text(&t.label), t.celsius))
            ),
            own::json(),
        )
    }

    fn cpu(&self, hwinfo: &HwinfoReading) -> String {
        let usage = threads(&read(&self.threads));
        let clocks = threads(&read(&self.clocks));
        let average = |values: &[f64]| {
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        };
        let cores = hwinfo
            .temps
            .iter()
            .filter(|t| t.sensor.starts_with("CPU [") && is_core_label(&t.label));
        format!(
            r#"{{"use":{},"mhz":{},"temp":{},"threads":{},"core_temps":{}}}"#,
            json::number(average(&usage), 1),
            json::number(average(&clocks), 0),
            json::number(hwinfo.cpu_temp(), 0),
            json::list(
                usage.iter().enumerate().map(|(i, u)| {
                    format!("[{u:.0},{}]", json::number(clocks.get(i).copied(), 0))
                })
            ),
            json::list(cores.map(|t| format!("{:.0}", t.celsius))),
        )
    }

    /// The graphics inside the processor: what each engine does and the RAM that they borrow.
    fn graphics(&self, a: &Adapter) -> String {
        let (engines, shared) = (read(&self.engines), read(&self.shared));
        let own = shared.iter().filter(|(name, _)| a.owns(name));
        format!(
            r#"{{"engines":{},"shared":[{:.0},{:.0}]}}"#,
            engines_json(&engines, a),
            own.map(|(_, bytes)| bytes).sum::<f64>() / MB,
            a.shared_bytes as f64 / MB,
        )
    }

    fn gpus(&self, cards: &Cards, hwinfo: &HwinfoReading) -> String {
        let (engines, dedicated, shared) = (
            read(&self.engines),
            read(&self.dedicated),
            read(&self.shared),
        );
        json::list(cards.adapters.iter().enumerate().map(|(i, adapter)| {
            let Some(a) = adapter else {
                return "null".into();
            };
            let awake = cards.naps.get(i) == Some(&Card::Awake);
            let limit = cards.nvml.filter(|_| awake).map(|nvml| nvml.limit(i));
            let limit = limit.unwrap_or_default();
            let sum = |items: &[(String, f64)]| {
                let own = items.iter().filter(|(name, _)| a.owns(name));
                own.map(|(_, bytes)| bytes).sum::<f64>()
            };
            let own_temp = |label: &str| {
                let mut all = hwinfo.temps.iter();
                all.find(|t| t.sensor.contains(&a.name) && t.label == label)
                    .map(|t| t.celsius)
            };
            let state = if awake { a.state() } else { Default::default() };
            format!(
                r#"{{"engines":{},"vram":[{:.0},{:.0}],"shared":[{:.0},{:.0}],"temp":{},"hot":{},"mem_temp":{},"rpm":{},"mhz":{},"max_mhz":{},"limit":{},"brake":{}}}"#,
                engines_json(&engines, a),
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
                json::number(limit.watts, 0),
                json::text_or_null(limit.brake),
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

    fn ram(&self, smbios: &Smbios, hwinfo: &HwinfoReading) -> String {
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
        let used = total - status.ullAvailPhys as f64 / MB;
        let mut nodes = nodes(&read(&self.nodes[0]), &read(&self.nodes[1]));
        if nodes.is_empty() {
            nodes.push([used, total]);
        }
        let fill = fill(&smbios.modules, &nodes);
        let fill = fill.iter().map(|(share, node)| {
            let node = node.map_or("null".into(), |n| n.to_string());
            format!("[{share:.3},{node}]")
        });
        format!(
            r#"{{"used":{used:.0},"total":{total:.0},"modules":{},"fill":{},"nodes":{}}}"#,
            json::list(modules),
            json::list(fill),
            json::list(
                nodes
                    .iter()
                    .map(|[used, total]| format!("[{used:.0},{total:.0}]"))
            ),
        )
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

/// `[[kind, percent]]` of the engines of a card.
fn engines_json(engines: &[(String, f64)], a: &Adapter) -> String {
    let usage = engine_usage(engines.iter().filter(|(name, _)| a.owns(name)));
    let each = usage.iter();
    json::list(each.map(|(kind, pct)| format!("[{},{pct:.1}]", json::text(kind))))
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

/// How full each NUMA node is, `[used, total]` in megabytes, in the order Windows numbers them.
fn nodes(totals: &[(String, f64)], available: &[(String, f64)]) -> Vec<[f64; 2]> {
    let number = |name: &str| name.parse::<u32>().ok(); // "_Total" is not one of them
    let mut found: Vec<(u32, [f64; 2])> = totals
        .iter()
        .filter_map(|(name, total)| {
            let node = number(name)?;
            let (_, free) = available.iter().find(|(n, _)| number(n) == Some(node))?;
            (*total > 0.0).then_some((node, [(total - free).max(0.0), *total]))
        })
        .collect();
    found.sort_by_key(|(node, _)| *node);
    found.into_iter().map(|(_, node)| node).collect()
}

/// The channel of a module, from names like "P0 CHANNEL A/DIMM 1" and "ChannelA-DIMM1".
fn channel(slot: &str) -> Option<char> {
    let slot = slot.to_ascii_uppercase();
    let after = slot.split_once("CHANNEL")?.1.trim_start();
    after.chars().next().filter(char::is_ascii_alphabetic)
}

/// How full each module is, from 0 to 1, and in which node it is. Empty when nobody can tell.
///
/// With several channels the processor deals the data out in slices of a few hundred bytes, so
/// equal modules are always equally full. Windows only sees them apart when the firmware makes a
/// node of each channel, and then each one fills up on its own.
fn fill(modules: &[RamModule], nodes: &[[f64; 2]]) -> Vec<(f64, Option<usize>)> {
    let share = |[used, total]: [f64; 2]| (used / total).clamp(0.0, 1.0);
    let (Some(first), Some(node)) = (modules.first(), nodes.first()) else {
        return Vec::new();
    };
    if nodes.len() == 1 {
        let channels: Vec<_> = modules.iter().filter_map(|m| channel(&m.slot)).collect();
        let each = |c: &char| channels.iter().filter(|other| *other == c).count();
        let dealt = channels.len() == modules.len()
            && channels.iter().any(|c| *c != channels[0])
            && channels.iter().all(|c| each(c) == each(&channels[0]))
            && modules.iter().all(|m| m.size_gb == first.size_gb);
        let known = modules.len() == 1 || dealt;
        return vec![(share(*node), None); if known { modules.len() } else { 0 }];
    }
    // Each module on its own or, with two in each channel, each channel: whatever there is a node for.
    let mut groups: Vec<Vec<usize>> = (0..modules.len()).map(|i| vec![i]).collect();
    if groups.len() != nodes.len() {
        let mut channels: BTreeMap<char, Vec<usize>> = BTreeMap::new();
        for (i, m) in modules.iter().enumerate() {
            let Some(channel) = channel(&m.slot) else {
                return Vec::new();
            };
            channels.entry(channel).or_default().push(i);
        }
        groups = channels.into_values().collect();
    }
    if groups.len() != nodes.len() {
        return Vec::new();
    }
    let size = |group: &[usize]| {
        let all = group.iter().map(|&i| f64::from(modules[i].size_gb));
        all.sum::<f64>() * 1024.0
    };
    // By size, because the nodes do not follow the order of the channels. The firmware keeps some for itself.
    groups.sort_by(|a, b| size(a).total_cmp(&size(b)));
    let mut order: Vec<usize> = (0..nodes.len()).collect();
    order.sort_by(|&a, &b| nodes[a][1].total_cmp(&nodes[b][1]));
    let mut found = vec![(0.0, None); modules.len()];
    for (group, node) in groups.iter().zip(order) {
        let [_, total] = nodes[node];
        if total > size(group) * 1.01 || total < size(group) * 0.8 {
            return Vec::new();
        }
        for &i in group {
            found[i] = (share(nodes[node]), Some(node));
        }
    }
    found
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

    fn module(size_gb: u32, slot: &str) -> RamModule {
        RamModule {
            kind: "DDR5",
            size_gb,
            speed: 6000,
            part: String::new(),
            slot: slot.into(),
        }
    }

    #[test]
    fn each_module_is_as_full_as_its_node() {
        // The development PC: 16 and 32 GB, each one a node, and the first node is the big one.
        let list = |values: [f64; 3]| {
            let names = ["1", "_Total", "0"].map(String::from);
            names.into_iter().zip(values).collect::<Vec<_>>()
        };
        let nodes = nodes(
            &list([16_351.0, 48_756.0, 32_405.0]),
            &list([12_263.25, 28_465.75, 16_202.5]),
        );
        assert_eq!(nodes, [[16_202.5, 32_405.0], [4_087.75, 16_351.0]]);
        let mixed = [
            module(16, "P0 CHANNEL A/DIMM 1"),
            module(32, "P0 CHANNEL B/DIMM 1"),
        ];
        assert_eq!(fill(&mixed, &nodes), [(0.25, Some(1)), (0.5, Some(0))]);
        // Two in each channel share its node.
        let four = ["A-DIMM0", "A-DIMM1", "B-DIMM0", "B-DIMM1"]
            .map(|slot| module(8, &format!("Channel{slot}")));
        let halves = [[4_096.0, 16_300.0], [0.0, 16_384.0]];
        let nodes: Vec<_> = fill(&four, &halves).iter().map(|(_, node)| *node).collect();
        assert_eq!(nodes, [Some(0), Some(0), Some(1), Some(1)]);
    }

    #[test]
    fn without_nodes_only_equal_channels_say_how_full_each_module_is() {
        let whole = [[8_192.0, 32_768.0]];
        let pair = [
            module(16, "P0 CHANNEL A/DIMM 1"),
            module(16, "P0 CHANNEL B/DIMM 1"),
        ];
        assert_eq!(fill(&pair, &whole), [(0.25, None); 2]);
        assert_eq!(fill(&[module(32, "")], &whole), [(0.25, None)]);
        let unknown = [
            vec![module(16, "Channel A"), module(32, "Channel B")], // which one fills up first?
            vec![module(16, "Channel A"), module(16, "Channel A")], // one after the other
            vec![module(16, "DIMM 1"), module(16, "DIMM 2")],
        ];
        for modules in unknown {
            assert!(fill(&modules, &whole).is_empty(), "{modules:?}");
        }
        // Nodes of other sizes are not the ones of these modules.
        assert!(fill(&pair, &[[0.0, 24_000.0], [0.0, 8_000.0]]).is_empty());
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
