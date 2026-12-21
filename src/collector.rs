//! Reads every sensor once per second and keeps the latest samples, the history and the settings.
//! Rule of the house: a part without a sensor never gets a figure.

use std::collections::VecDeque;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::config::{Config, PlugKind};
use crate::history::History;
use crate::inventory::{Adapter, Disk, Smbios, cpu_name, dedicated_gpus, disks, smbios};
use crate::model::PSUS;
use crate::plug;
use crate::sources::{CpuEnergyMeter, CpuReading, DiskActivity, Hwinfo, Nvml};

const SAMPLES: usize = 300;
const TICK: Duration = Duration::from_secs(1);
/// Longer gaps mean the PC was suspended: nothing is known about them, so they add no energy.
const MAX_GAP: Duration = Duration::from_secs(10);

// ---------- JSON output ----------

fn json_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn json_opt(s: Option<&str>) -> String {
    s.map_or("null".into(), json_str)
}

fn json_watts(w: Option<f64>) -> String {
    w.map_or("null".into(), |w| format!("{w:.2}"))
}

fn json_list(items: impl Iterator<Item = String>) -> String {
    format!("[{}]", items.collect::<Vec<_>>().join(","))
}

// ---------- readings ----------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Part {
    /// Watts and the sensor they come from.
    Measured(f64, &'static str),
    /// Only for video cards: the percentage Windows reads times the limit the user typed.
    Estimated(f64),
    Unknown,
}

impl Part {
    fn watts(self) -> f64 {
        match self {
            Self::Measured(w, _) | Self::Estimated(w) => w,
            Self::Unknown => 0.0,
        }
    }

    fn json(self) -> String {
        match self {
            Self::Measured(w, source) => format!(r#"[{w:.2},"meas",{}]"#, json_str(source)),
            Self::Estimated(w) => format!(r#"[{w:.2},"est",null]"#),
            Self::Unknown => r#"[null,"none",null]"#.into(),
        }
    }
}

struct Reading {
    cpu: Part,
    cores: Vec<f64>,
    gpus: Vec<Part>,
    ram: Part,
    /// Busy fraction of each disk, in the order of the inventory. Real, but not watts.
    busy: Vec<Option<f64>>,
    fans: Vec<(String, f64)>,
}

impl Reading {
    /// Sum of the parts that do have a figure.
    fn known(&self) -> f64 {
        self.parts().map(Part::watts).sum()
    }

    /// The same without estimates: what the history and the tray show.
    fn measured(&self) -> f64 {
        self.parts()
            .filter(|p| matches!(p, Part::Measured(..)))
            .map(Part::watts)
            .sum()
    }

    fn parts(&self) -> impl Iterator<Item = Part> + '_ {
        [self.cpu, self.ram]
            .into_iter()
            .chain(self.gpus.iter().copied())
    }
}

/// What can be said beyond the sensors.
#[derive(Debug, PartialEq)]
struct Balance {
    /// Heat in the supply, only with a known model and inside its published range.
    loss: Option<f64>,
    /// What the smart plug sees and no sensor explains. Includes the loss when that is unknown.
    rest: Option<f64>,
}

fn balance(known: f64, config: &Config, outlet: Option<f64>) -> Balance {
    let loss = config.psu.and_then(|(psu, rated)| match outlet {
        Some(ac) => psu.loss_from_ac(ac, rated),
        None => psu.loss(known, rated),
    });
    let rest = outlet.map(|ac| (ac - known - loss.unwrap_or(0.0)).max(0.0));
    Balance { loss, rest }
}

/// Raw OS handles inside, so it lives and dies on the sampler thread.
struct Sensors {
    cpu: Option<CpuEnergyMeter>,
    nvml: Option<Nvml>,
    /// Dedicated cards NVML does not cover; they only report a share of their limit.
    other_gpus: Vec<Adapter>,
    disk_activity: Option<DiskActivity>,
    hwinfo: Hwinfo,
    smbios: Smbios,
    disks: Vec<Disk>,
    /// Disk numbers seen by the counters, to notice when one is plugged in or removed.
    disk_numbers: Vec<u32>,
}

impl Sensors {
    fn open() -> Self {
        let nvml = Nvml::open().ok();
        let covered = nvml.as_ref().map_or(&[][..], |n| &n.names);
        Self {
            cpu: CpuEnergyMeter::open().ok(),
            other_gpus: not_covered(dedicated_gpus(), covered, |a| &a.name),
            nvml,
            disk_activity: DiskActivity::open().ok(),
            hwinfo: Hwinfo::new(),
            smbios: smbios(),
            disks: disks(),
            disk_numbers: Vec::new(),
        }
    }

    /// The flag tells that the disks changed and the page needs a new inventory.
    fn read(&mut self, config: &Config) -> (Reading, bool) {
        let cpu = self.cpu.as_ref().and_then(CpuEnergyMeter::read);
        let hwinfo = self.hwinfo.read();
        let dram = cpu.as_ref().and_then(|c| c.dram);

        let activity = self
            .disk_activity
            .as_ref()
            .map(DiskActivity::busy)
            .unwrap_or_default();
        let mut numbers: Vec<u32> = activity.iter().map(|a| a.0).collect();
        numbers.sort_unstable();
        let changed = numbers != self.disk_numbers;
        if changed {
            self.disk_numbers = numbers;
            self.disks = disks();
        }
        let busy = |d: &Disk| activity.iter().find(|(i, _)| *i == d.index).map(|a| a.1);

        let reading = Reading {
            cpu: match (&cpu, hwinfo.cpu) {
                (Some(c), _) => Part::Measured(c.package, "Windows Energy Meter"),
                (None, Some(w)) => Part::Measured(w, "HWiNFO"),
                (None, None) => Part::Unknown,
            },
            ram: match (hwinfo.dimms, dram) {
                (Some(w), _) => Part::Measured(w, "HWiNFO"),
                (None, Some(w)) => Part::Measured(w, "Windows Energy Meter"),
                (None, None) => Part::Unknown,
            },
            gpus: self.gpus(config),
            busy: self.disks.iter().map(busy).collect(),
            fans: hwinfo.fans,
            cores: cpu
                .map(|CpuReading { cores, .. }| cores)
                .unwrap_or_default(),
        };
        (reading, changed)
    }

    fn gpus(&self, config: &Config) -> Vec<Part> {
        let nvidia = self.nvml.iter().flat_map(Nvml::watts);
        let nvidia =
            nvidia.map(|w| w.map_or(Part::Unknown, |w| Part::Measured(w, "el driver de NVIDIA")));
        // The user types a single limit: with two of these cards it would be a guess.
        let limit = config.gpu_w.filter(|_| self.other_gpus.len() == 1);
        let others = self.other_gpus.iter().map(|a| {
            let watts = limit.and_then(|limit| Some(a.power_fraction()? * limit));
            watts.map_or(Part::Unknown, Part::Estimated)
        });
        nvidia.chain(others).collect()
    }

    fn meta(&self, config: &Config) -> String {
        let gpus = self.nvml.iter().flat_map(|n| n.names.iter());
        let gpus = gpus.chain(self.other_gpus.iter().map(|a| &a.name));
        let ram = self.smbios.modules.iter().map(|m| {
            format!(
                r#"{{"kind":{},"gb":{},"speed":{},"part":{}}}"#,
                json_str(m.kind),
                m.size_gb,
                m.speed,
                json_str(&m.part)
            )
        });
        let disks = self.disks.iter().map(|d| {
            format!(
                r#"{{"name":{},"kind":{},"max_w":{}}}"#,
                json_str(&d.name),
                json_str(d.kind.label()),
                json_watts(d.max_w)
            )
        });
        let psus = PSUS.iter().map(|p| {
            format!(
                r#"{{"id":{},"name":{},"rated_w":{}}}"#,
                json_str(p.id),
                json_str(p.name),
                json_watts(p.rated_w)
            )
        });
        let config = config
            .entries()
            .map(|(k, v)| format!("{}:{}", json_str(k), json_str(&v)));
        format!(
            r#"{{"version":"{}","cpu":{},"gpus":{},"gpu_needs_limit":{},"board":{},"ram":{},"disks":{},"psus":{},"config":{{{}}}}}"#,
            env!("CARGO_PKG_VERSION"),
            json_opt(cpu_name().as_deref()),
            json_list(gpus.map(|n| json_str(n))),
            self.other_gpus.len() == 1,
            json_opt(self.smbios.board.as_deref()),
            json_list(ram),
            json_list(disks),
            json_list(psus),
            config.join(",")
        )
    }
}

/// Windows lists every card, including the ones NVML already measures. A card NVML does not
/// measure must stay on the list, or it would vanish without a word.
fn not_covered<T>(mut all: Vec<T>, covered: &[String], name: impl Fn(&T) -> &str) -> Vec<T> {
    let is_nvidia = |card: &T| name(card).contains("NVIDIA");
    if all.iter().filter(|c| is_nvidia(c)).count() <= covered.len() {
        all.retain(|c| !is_nvidia(c)); // even if both name them differently
    } else {
        for n in covered {
            if let Some(i) = all.iter().position(|c| name(c) == n) {
                all.remove(i);
            }
        }
    }
    all
}

// ---------- shared state ----------

/// State shared between the sampler, the browser connections and the tray icon.
pub struct Hub {
    state: Mutex<State>,
    updated: Condvar,
    data_dir: PathBuf,
}

struct State {
    config: Config,
    /// Bumped on every save so the sampler rebuilds `meta`.
    config_version: u64,
    meta: String,
    /// `seq` of the sample published right after the latest `meta`.
    meta_seq: u64,
    samples: VecDeque<(u64, String)>,
    seq: u64,
    history: History,
    /// Latest smart plug reading and when it arrived.
    outlet: Option<(f64, Instant)>,
    plug_error: Option<String>,
    /// Best measured total of the latest sample.
    watts: f64,
}

pub fn unix_time() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

/// Loads what was saved and starts reading. The hub lives as long as the process.
pub fn start(data_dir: PathBuf) -> &'static Hub {
    static HUB: OnceLock<Hub> = OnceLock::new();
    let hub = HUB.get_or_init(|| Hub {
        state: Mutex::new(State {
            config: Config::load(&data_dir),
            config_version: 0,
            meta: String::new(),
            meta_seq: 0,
            samples: VecDeque::new(),
            seq: 0,
            history: History::load(data_dir.clone(), unix_time().as_secs()),
            outlet: None,
            plug_error: None,
            watts: 0.0,
        }),
        updated: Condvar::new(),
        data_dir,
    });
    for worker in [sampler, plug_reader] {
        std::thread::spawn(move || worker(hub));
    }
    hub
}

impl Hub {
    pub fn watts(&self) -> f64 {
        self.state.lock().unwrap().watts
    }

    /// Saves the last minutes of energy before the program closes.
    pub fn flush(&self) {
        self.state
            .lock()
            .unwrap()
            .history
            .flush(unix_time().as_secs());
    }

    pub fn history_json(&self, since: u64) -> String {
        self.state.lock().unwrap().history.json(since)
    }

    pub fn save_config(&self, body: &str) -> Result<(), String> {
        let config = Config::parse(body)?;
        config
            .save(&self.data_dir)
            .map_err(|e| format!("No se pudo guardar: {e}"))?;
        let mut s = self.state.lock().unwrap();
        if s.config.plug != config.plug {
            (s.outlet, s.plug_error) = (None, None);
        }
        s.config = config;
        s.config_version += 1;
        Ok(())
    }

    /// Waits for news after `sent` and returns them as Server-Sent Events, with the new position.
    /// Empty after a few seconds without any.
    pub fn events_after(&self, sent: u64) -> (String, u64) {
        let s = self.state.lock().unwrap();
        let (s, _) = self
            .updated
            .wait_timeout_while(s, Duration::from_secs(5), |s| s.seq == sent)
            .unwrap();
        let mut events = String::new();
        if s.meta_seq > sent {
            events += &format!("event: meta\ndata: {}\n\n", s.meta);
        }
        for (_, json) in s.samples.iter().filter(|(seq, _)| *seq > sent) {
            events += &format!("data: {json}\n\n");
        }
        (events, s.seq)
    }
}

fn sampler(hub: &Hub) {
    const OUTLET_FRESH: Duration = Duration::from_secs(8);

    let mut sensors = Sensors::open();
    let mut seen_version = None;
    let mut last_tick: Option<Instant> = None;
    std::thread::sleep(TICK); // the first rate needs one interval
    loop {
        let tick = Instant::now();
        let (config, version, outlet, plug_error) = {
            let s = hub.state.lock().unwrap();
            let outlet = s.outlet.filter(|(_, at)| at.elapsed() < OUTLET_FRESH);
            (
                s.config.clone(),
                s.config_version,
                outlet.map(|o| o.0),
                s.plug_error.clone(),
            )
        };

        let (reading, disks_changed) = sensors.read(&config);
        let known = reading.known();
        let Balance { loss, rest } = balance(known, &config, outlet);
        let best = outlet.unwrap_or(reading.measured());

        let elapsed = last_tick.map(|t| tick.duration_since(t));
        last_tick = Some(tick);
        let wh = elapsed
            .filter(|e| *e <= MAX_GAP)
            .map_or(0.0, |e| best * e.as_secs_f64() / 3600.0);

        let now = unix_time();
        let mut s = hub.state.lock().unwrap();
        s.history.add(now.as_secs(), wh);
        s.watts = best;
        s.seq += 1;
        let seq = s.seq;
        if seen_version != Some(version) || disks_changed {
            seen_version = Some(version);
            s.meta = sensors.meta(&config);
            s.meta_seq = seq;
        }
        let sample = format!(
            r#"{{"t":{},"cpu":{},"cores":{},"gpus":{},"ram":{},"busy":{},"fans":{},"known":{known:.2},"outlet":{},"loss":{},"rest":{},"total_wh":{:.4},"plug_error":{}}}"#,
            now.as_millis(),
            reading.cpu.json(),
            json_list(reading.cores.iter().map(|w| format!("{w:.2}"))),
            json_list(reading.gpus.iter().map(|g| g.json())),
            reading.ram.json(),
            json_list(
                reading
                    .busy
                    .iter()
                    .map(|b| b.map_or("null".into(), |b| format!("{b:.3}")))
            ),
            json_list(
                reading
                    .fans
                    .iter()
                    .map(|(n, rpm)| format!("[{},{rpm:.0}]", json_str(n)))
            ),
            json_watts(outlet),
            json_watts(loss),
            json_watts(rest),
            s.history.total_wh(),
            json_opt(plug_error.as_deref()),
        );
        s.samples.push_back((seq, sample));
        if s.samples.len() > SAMPLES {
            s.samples.pop_front();
        }
        drop(s);
        hub.updated.notify_all();

        std::thread::sleep(TICK.saturating_sub(tick.elapsed()));
    }
}

/// Runs apart from the sampler so a slow or unplugged device never delays the other readings.
fn plug_reader(hub: &Hub) {
    loop {
        let plug: Option<(PlugKind, _)> = hub.state.lock().unwrap().config.plug;
        let result = plug.map(|(kind, ip)| plug::read_watts(kind, SocketAddr::from((ip, 80))));
        {
            let mut s = hub.state.lock().unwrap();
            // The settings may have changed while the device was answering.
            if s.config.plug == plug {
                match result {
                    Some(Ok(w)) => {
                        s.outlet = Some((w, Instant::now()));
                        s.plug_error = None;
                    }
                    Some(Err(e)) => s.plug_error = Some(e),
                    None => {}
                }
            }
        }
        std::thread::sleep(2 * TICK);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_parts_with_a_figure_add_up() {
        let reading = Reading {
            cpu: Part::Measured(35.0, "x"),
            cores: vec![],
            gpus: vec![Part::Estimated(60.0), Part::Unknown],
            ram: Part::Unknown,
            busy: vec![Some(1.0)],
            fans: vec![("CPU".into(), 900.0)],
        };
        assert_eq!(reading.known(), 95.0);
        assert_eq!(reading.measured(), 35.0);
        assert_eq!(Part::Unknown.json(), r#"[null,"none",null]"#);
    }

    #[test]
    fn without_a_plug_or_a_supply_nothing_else_is_claimed() {
        let nothing = Balance {
            loss: None,
            rest: None,
        };
        assert_eq!(balance(100.0, &Config::default(), None), nothing);
    }

    #[test]
    fn a_plug_reveals_what_no_sensor_explains() {
        let unknown_psu = Config::default();
        let b = balance(100.0, &unknown_psu, Some(150.0));
        assert_eq!(
            b,
            Balance {
                loss: None,
                rest: Some(50.0)
            }
        );

        let psu = Config::parse("psu=bq-sp12-1000").unwrap();
        let b = balance(100.0, &psu, Some(150.0));
        let loss = b.loss.unwrap();
        assert!(loss > 10.0 && (b.rest.unwrap() + loss - 50.0).abs() < 1e-9);
        // A plug that reads less than the sensors never produces a negative rest.
        assert_eq!(balance(100.0, &unknown_psu, Some(80.0)).rest, Some(0.0));
    }

    #[test]
    fn a_card_without_a_sensor_stays_on_the_list() {
        let cards = |names: &[&str]| names.iter().map(|n| n.to_string()).collect::<Vec<_>>();
        let left = |all: &[&str], covered: &[&str]| {
            not_covered(cards(all), &cards(covered), |n| n.as_str())
        };
        assert!(left(&["NVIDIA RTX 3090"], &["RTX 3090"]).is_empty());
        assert_eq!(left(&["NVIDIA A", "AMD B"], &["NVIDIA A"]), ["AMD B"]);
        assert_eq!(
            left(&["NVIDIA A", "NVIDIA Old"], &["NVIDIA A"]),
            ["NVIDIA Old"]
        );
        assert_eq!(left(&["NVIDIA Old"], &[]), ["NVIDIA Old"]);
    }
}
