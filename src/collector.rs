//! Reads every sensor every few seconds and keeps the latest samples, the history and the settings.
//! Rule of the house: a figure without a sensor behind it is a range, and the history keeps it apart
//! from what was measured.

use std::collections::VecDeque;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::config::{self, Config, PlugKind};
use crate::desktop::alerts::{self, Alerts, Moment, Notice};
use crate::desktop::browser;
use crate::desktop::fault;
use crate::desktop::finish::Finish;
use crate::desktop::github;
use crate::desktop::update::{self, Newest};
use crate::hardware::detail::{Cards, Detail};
use crate::hardware::estimate::{self, Range};
use crate::hardware::inventory::{
    Adapter, Core, Disk, Form, Smbios, cores, cpu_name, dedicated_gpus, disks, integrated_gpu,
    monitors, smbios,
};
use crate::hardware::learned::Learned;
use crate::hardware::load::Load;
use crate::hardware::nap::{Card, Nap};
use crate::hardware::plug;
use crate::hardware::psu::{Psu, Source, TIERS, loss_of_unknown};
use crate::hardware::radeon::{Radeon, RadeonWatts};
use crate::hardware::running::{Program, Running};
use crate::hardware::sources::{
    CpuEnergyMeter, CpuReading, DiskActivity, Hwinfo, HwinfoReading, HwinfoState, Nvml,
};
use crate::json;
use crate::lang;
use crate::page::peers::{self, Peer};
use crate::page::phones::{Phones, SHARED, same_key};
use crate::record::backup;
use crate::record::history::{self, Energy, History};
use crate::record::marks::Marks;
use crate::record::programs::{self, Programs};
use crate::record::session::Sessions;
use crate::record::trend::{Heat, Watts};
use crate::record::trial::{Seen, Trials};
use crate::say;
use crate::win::{
    Battery, CounterArray, SCREENS_OFF, Work, can_sleep, clock_skew, country, currency_sign,
    day_name, is_alone, is_untouched, on_battery, sleeps_after, start_of_month, start_of_today,
    start_of_week, suspend,
};

const SAMPLES: usize = 300;
/// The shortest time between two readings: rates mean nothing over less.
const TICK: Duration = Duration::from_secs(1);
/// Gaps longer than this, or than three readings, mean the PC was suspended: nothing is known
/// about them, so they add no energy.
const MAX_GAP: Duration = Duration::from_secs(10);
/// Without a key or the mouse for this long, and nothing playing or working, nobody uses the PC.
const LEFT_ALONE: Duration = Duration::from_secs(600);
/// How often to ask for a newer version, and when to try again if nobody answered.
const ASK: Duration = Duration::from_secs(24 * 3600);
const ASK_AGAIN: Duration = Duration::from_secs(3600);
/// How often to look at what the programs did. Their counters only grow, so nothing is missed.
const LOOK: Duration = Duration::from_secs(5);
/// A phone gets a reading this often: it is enough to look at, and a third of the data.
const LIGHT: Duration = Duration::from_secs(3);
/// How often to ask the other PCs, while somebody looks.
const ASK_PEERS: Duration = Duration::from_secs(4);
/// After the PC ends what it was doing, how long until it goes to sleep, if that was asked for.
const LAST_CALL: Duration = Duration::from_secs(60);
/// The summary of a week waits until this hour of Monday: before, it would only be in the way.
const MORNING: u64 = 9 * 3600;
/// What the last words take to leave. Windows gives a program two seconds before it sleeps.
const FAREWELL: Duration = Duration::from_millis(250);

// ---------- readings ----------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Part {
    /// Watts and the sensor they come from.
    Measured(f64, &'static str),
    Estimated(Range),
    Unknown,
}

impl Part {
    /// The sum of what each unit uses; without units there is nothing to say.
    fn estimated(units: impl Iterator<Item = Range>) -> Self {
        units
            .reduce(|a, b| a + b)
            .map_or(Self::Unknown, Self::Estimated)
    }

    fn range(self) -> Option<Range> {
        match self {
            Self::Measured(w, _) => Some(Range::exact(w)),
            Self::Estimated(range) => Some(range),
            Self::Unknown => None,
        }
    }

    /// `[watts, kind, sensor]`, plus both ends when it is an estimate.
    fn json(self) -> String {
        match self {
            Self::Measured(w, source) => format!(r#"[{w:.2},"meas",{}]"#, json::text(source)),
            Self::Estimated(r) => {
                format!(r#"[{:.2},"est",null,{:.2},{:.2}]"#, r.middle(), r.lo, r.hi)
            }
            Self::Unknown => r#"[null,"none",null]"#.into(),
        }
    }
}

struct Reading {
    cpu: Part,
    cores: Vec<f64>,
    /// What the graphics inside the processor take of its watts, if they are measured.
    graphics: Option<f64>,
    gpus: Vec<Part>,
    /// Whether each card can be asked. Always, except in laptops.
    naps: Vec<Card>,
    /// What the cards used on average since the last reading, less what they use at this instant.
    gpus_missed: f64,
    ram: Part,
    disks: Part,
    fans: Part,
    /// The motherboard, and the screen where it is part of the PC.
    board: Part,
    /// What feeds it, to know what it loses.
    form: Form,
    /// Busy fraction of each disk, in the order of the inventory.
    busy: Vec<Option<f64>>,
    hwinfo: HwinfoReading,
    /// The ones that the user told about. They hang from the outlet and not from the supply.
    monitors: Option<Range>,
    /// Only of a laptop.
    battery: Option<Battery>,
}

impl Reading {
    /// The watts that the battery of a laptop gives and none of its parts explains, without what the
    /// regulators lose. None if some part has no figure, or if its screen is off.
    fn unexplained(&self) -> Option<f64> {
        let battery = self.battery?.watts?;
        let Part::Measured(cpu, _) = self.cpu else {
            return None;
        };
        let known = self.gpus.iter().chain([&self.ram, &self.disks]);
        let known = known.map(|p| p.range().map(Range::middle));
        let known: f64 = known.sum::<Option<f64>>()?;
        let rest = battery - cpu - known - estimate::usual_regulators(cpu);
        (!SCREENS_OFF.load(Ordering::Relaxed)).then_some(rest)
    }

    /// What the sensors add up to.
    fn measured(&self) -> f64 {
        let parts = self.gpus.iter().chain([&self.cpu, &self.ram]);
        parts
            .map(|p| match p {
                Part::Measured(w, _) => *w,
                _ => 0.0,
            })
            .sum()
    }

    /// What something that sees the whole PC measures: a smart plug, or the battery of a laptop
    /// while it feeds it.
    fn whole(&self, plug: Option<f64>) -> Option<f64> {
        plug.or_else(|| self.battery?.watts)
    }

    /// Everything the supply feeds. None if a part that can use a lot has no figure at all.
    fn total(&self) -> Option<Range> {
        if let Some(w) = self.battery.and_then(|b| b.watts) {
            return Some(Range::exact(w));
        }
        let decisive = self.gpus.iter().chain([&self.cpu, &self.board]);
        let decisive: Vec<Range> = decisive.map(|p| p.range()).collect::<Option<_>>()?;
        let small = [self.ram, self.disks, self.fans];
        let small = small.iter().filter_map(|p| p.range());
        Some(decisive.into_iter().chain(small).sum())
    }

    /// The groups of the chart. The rest is what the smart plug or the battery see and no sensor
    /// explains, or without them, the middle of the estimates.
    fn groups(&self, total: Option<Range>, whole: Option<f64>) -> Watts {
        let middle = |p: &Part| p.range().map(Range::middle);
        let gpus = self.gpus.iter().filter_map(middle).reduce(|a, b| a + b);
        let gpus = gpus.map(|w| w + self.gpus_missed);
        let small = [self.disks, self.fans, self.board];
        let rest = match whole {
            Some(all) => Some((all - self.measured() - self.gpus_missed).max(0.0)),
            None => total.map(|_| small.iter().filter_map(middle).sum()),
        };
        [middle(&self.cpu), gpus, middle(&self.ram), rest]
    }

    /// The beginning of `Hub::now_json`.
    fn brief(&self, now: u64, watts: f64, outlet: Option<Range>, heat: &Heat) -> String {
        let part = |part: Part, celsius: Option<f64>| {
            let watts = json::number(part.range().map(Range::middle), 1);
            let measured = matches!(part, Part::Measured(..));
            let celsius = json::number(celsius, 0);
            format!(r#"{{"watts":{watts},"measured":{measured},"celsius":{celsius}}}"#)
        };
        let gpus = self.gpus.iter().copied();
        let gpu = gpus.reduce(|a, b| match (a, b) {
            (Part::Measured(a, from), Part::Measured(b, _)) => Part::Measured(a + b, from),
            _ => Part::estimated([a, b].iter().filter_map(|p| p.range())),
        });
        let outlet = outlet.map_or("null".into(), |r| format!("[{:.1},{:.1}]", r.lo, r.hi));
        format!(
            r#""time":{now},"watts":{watts:.1},"outlet":{outlet},"cpu":{},"gpu":{},"ram":{},"#,
            part(self.cpu, heat[0]),
            part(gpu.unwrap_or(Part::Unknown), heat[1]),
            part(self.ram, self.hwinfo.ram_temp()),
        )
    }

    /// What was used since the last reading, `seconds` ago.
    fn energy(&self, seconds: f64, groups: &Watts, balance: &Balance, plug: Option<f64>) -> Energy {
        let missed = Range::exact(self.gpus_missed);
        let whole = self.whole(plug);
        let measured = whole.unwrap_or(self.measured() + self.gpus_missed);
        let outlet = plug.map(Range::exact);
        let outlet = outlet.or_else(|| balance.outlet.map(|o| o + missed));
        Energy::of(seconds, measured, outlet, groups)
    }
}

/// What can be said about the outlet.
#[derive(Debug, Default, PartialEq)]
struct Balance {
    /// Heat in the supply.
    loss: Option<Range>,
    /// Estimated draw from the outlet, when no smart plug measures it.
    outlet: Option<Range>,
    /// What the smart plug sees and no sensor explains, without the supply if its loss is known.
    rest: Option<Range>,
}

/// `monitors` are fed by the outlet too, and a smart plug may or may not see them: with one, it is
/// what the user reads.
fn balance(
    measured: f64,
    total: Option<Range>,
    psu: Option<&Psu>,
    form: Form,
    plug: Option<f64>,
    monitors: Option<Range>,
) -> Balance {
    if let Some(ac) = plug {
        let loss = psu.map(|p| p.loss_from_ac(ac));
        let known = Range::exact(measured) + loss.unwrap_or_default();
        return Balance {
            loss,
            outlet: None,
            rest: Some(Range::exact(ac).minus(known)),
        };
    }
    let Some(total) = total else {
        return Balance::default();
    };
    let loss = match psu {
        Some(psu) => psu.loss(total),
        None if form == Form::Desktop => loss_of_unknown(total),
        None => estimate::charger(total),
    };
    Balance {
        loss: Some(loss),
        outlet: Some(total + loss + monitors.unwrap_or_default()),
        rest: None,
    }
}

/// Raw OS handles inside, so it lives and dies on the sampler thread.
struct Sensors {
    cpu: Option<CpuEnergyMeter>,
    /// How much the processor works, for when nothing measures it, and what its name says.
    work: Work,
    usual_tdp: Option<Range>,
    cores: Vec<Core>,
    /// The graphics inside the processor.
    integrated: Option<Adapter>,
    nvml: Option<Nvml>,
    radeon: Option<Radeon>,
    /// Dedicated cards NVML does not cover. A Radeon tells its watts, if its driver is there; the
    /// rest only report a share of their limit.
    other_gpus: Vec<Adapter>,
    /// Every card in the order of the page, as Windows sees it; None if it does not list it.
    adapters: Vec<Option<Adapter>>,
    /// In a laptop, how each card is doing and what it used when it was last asked.
    naps: Vec<(Nap, f64)>,
    lost: Lost,
    engines: Option<CounterArray>,
    disk_activity: Option<DiskActivity>,
    hwinfo: Hwinfo,
    smbios: Smbios,
    disks: Vec<Disk>,
    /// Disk numbers seen by the counters, to notice when one is plugged in or removed.
    disk_numbers: Vec<u32>,
    monitors: Vec<String>,
    monitors_at: Option<Instant>,
}

/// Whether a card that used to answer no longer does.
#[derive(Default)]
struct Lost {
    /// The most cards of NVIDIA that there have been.
    most: usize,
    /// In the last reading, one that was awake said nothing.
    silent: bool,
    /// Since when, or since they were last looked for, and how many times they were.
    since: Option<Instant>,
    times: u32,
}

impl Lost {
    /// What an update of the driver takes away is back in a minute or two.
    const EVERY: Duration = Duration::from_secs(20);
    const TIMES: u32 = 30;

    /// `there`: how many there are now. Tells whether it is time to look for the ones that are not.
    fn look(&mut self, there: usize, now: Instant) -> bool {
        self.most = self.most.max(there);
        if there == self.most && !self.silent {
            (self.since, self.times) = (None, 0);
            return false;
        }
        let since = *self.since.get_or_insert(now);
        // One that was taken out for good is not looked for forever.
        let due = now.duration_since(since) >= Self::EVERY && self.times < Self::TIMES;
        if due {
            (self.since, self.times) = (Some(now), self.times + 1);
        }
        due
    }
}

impl Sensors {
    fn open() -> Self {
        let smbios = smbios();
        let mut work = Work::default();
        work.read(); // it needs somewhere to begin
        let mut this = Self {
            cpu: CpuEnergyMeter::open().ok(),
            work,
            usual_tdp: cpu_name().as_deref().and_then(estimate::usual_tdp),
            cores: cores(),
            integrated: None,
            naps: Vec::new(),
            lost: Lost::default(),
            engines: None,
            adapters: Vec::new(),
            radeon: None,
            other_gpus: Vec::new(),
            nvml: None,
            disk_activity: DiskActivity::open().ok(),
            hwinfo: Hwinfo::new(),
            smbios,
            disks: disks(),
            disk_numbers: Vec::new(),
            monitors: Vec::new(),
            monitors_at: None,
        };
        this.find_cards();
        this
    }

    /// Every video card, and who can be asked about each one.
    fn find_cards(&mut self) {
        self.nvml = None; // before opening it again: its library may be another one now
        self.nvml = Nvml::open().ok();
        let covered = self.nvml.as_ref().map_or(&[][..], |n| &n.names);
        let other_gpus = not_covered(dedicated_gpus(), covered, |a| &a.name);
        let mut left = dedicated_gpus();
        let names = covered.iter().chain(other_gpus.iter().map(|a| &a.name));
        let adapters = names.map(|name| {
            let same = |a: &Adapter| a.name.contains(name.as_str()) || name.contains(&a.name);
            left.iter().position(same).map(|i| left.remove(i))
        });
        self.adapters = adapters.collect();
        let none = self.adapters.is_empty();
        let counter = || CounterArray::open(r"\GPU Engine(*)\Utilization Percentage").ok();
        self.engines = (!none).then(counter).flatten();
        self.naps = self.adapters.iter().map(|_| Default::default()).collect();
        let radeon = || Radeon::open().ok();
        self.radeon = (!other_gpus.is_empty()).then(radeon).flatten();
        self.other_gpus = other_gpus;
        self.integrated = integrated_gpu();
    }

    /// What kind of PC it is: what the user said, or what it looks like.
    fn form(&self, config: &Config) -> Form {
        config.form.unwrap_or(self.smbios.form)
    }

    /// `learned`: what the battery of a laptop told about its other parts. The flag tells that the
    /// disks, the monitors or the video cards changed and the page needs a new inventory.
    fn read(&mut self, config: &Config, learned: Option<Range>) -> (Reading, bool) {
        let there = self.nvml.as_ref().map_or(0, |nvml| nvml.names.len());
        let looked = self.lost.look(there, Instant::now());
        if looked {
            self.find_cards();
        }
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
        let mut changed = looked;
        if numbers != self.disk_numbers {
            changed = true;
            self.disk_numbers = numbers;
            self.disks = disks();
        }
        if self.monitors_at.is_none_or(|at| at.elapsed() >= LOOK) {
            self.monitors_at = Some(Instant::now());
            let now = monitors();
            changed |= now != self.monitors;
            self.monitors = now;
        }
        let busy = |d: &Disk| activity.iter().find(|(i, _)| *i == d.index).map(|a| a.1);
        let busy: Vec<Option<f64>> = self.disks.iter().map(busy).collect();

        let cpu_part = match (&cpu, hwinfo.cpu) {
            (Some(c), _) => Part::Measured(c.package, "Windows Energy Meter"),
            (None, Some(w)) => Part::Measured(w, "HWiNFO"),
            (None, None) => {
                let tdp = config.cpu_w.map(Range::exact).or(self.usual_tdp);
                let known = self.work.read().zip(tdp);
                known.map_or(Part::Unknown, |(busy, tdp)| {
                    Part::Estimated(estimate::processor(busy, tdp))
                })
            }
        };
        let ram = if !hwinfo.dimms.is_empty() {
            Part::Measured(hwinfo.dimms.iter().map(|d| d.watts).sum(), "HWiNFO")
        } else if let Some(w) = dram {
            Part::Measured(w, "Windows Energy Meter")
        } else {
            Part::estimated(self.smbios.modules.iter().map(estimate::ram_module))
        };
        let form = self.form(config);
        // The figures for fans come from the big ones of desktops: the small ones of the rest turn five
        // times as fast and use less than they do, so there they go with the motherboard.
        let desktop = form == Form::Desktop;
        let fans = if desktop {
            let (own, seen) = (config.lit_fans(), &hwinfo.fans);
            let known = estimate::cooling(&own, seen, config.water, config.colour());
            Part::Estimated(known.unwrap_or(estimate::UNKNOWN_FANS))
        } else {
            Part::Unknown
        };
        let screen = !SCREENS_OFF.load(Ordering::Relaxed);
        let board = cpu_part.range().map(|cpu| {
            let cpu = cpu.middle();
            let own = match learned.filter(|_| form == Form::Laptop && screen) {
                Some(rest) => estimate::learned_surroundings(rest, cpu),
                None => estimate::surroundings(form, cpu, screen),
            };
            // The strips hang from it.
            let strips =
                (desktop && config.has_strips()).then(|| estimate::strips(config.colour()));
            strips.map_or(own, |s| own + s)
        });
        let each_disk = self.disks.iter().zip(&busy);
        let disks = Part::estimated(each_disk.map(|(d, busy)| estimate::disk(d, *busy)));
        let naps = self.look_at_cards(form);
        let (gpus, gpus_missed) = self.gpus(config, &naps);
        let mut reading = Reading {
            cpu: cpu_part,
            graphics: cpu.as_ref().and_then(|c| c.graphics),
            naps,
            form,
            cores: cpu
                .map(|CpuReading { cores, .. }| cores)
                .unwrap_or_default(),
            gpus,
            gpus_missed,
            ram,
            disks,
            fans,
            board: board.map_or(Part::Unknown, Part::Estimated),
            busy,
            hwinfo,
            monitors: self.monitor_watts(config),
            battery: Battery::read().filter(|_| form == Form::Laptop),
        };
        // On its battery, the rest is what the parts do not explain, and not what is usual.
        if let Some(all) = reading.battery.and_then(|b| b.watts) {
            let parts = reading
                .gpus
                .iter()
                .chain([&reading.cpu, &reading.ram, &reading.disks]);
            let parts: Range = parts.filter_map(|p| p.range()).sum();
            reading.board = Part::Estimated(Range::exact(all).minus(parts));
        }
        (reading, changed)
    }

    /// Which cards can be asked without keeping them awake.
    fn look_at_cards(&mut self, form: Form) -> Vec<Card> {
        if form != Form::Laptop {
            return vec![Card::Awake; self.adapters.len()];
        }
        let engines = self.engines.as_ref().map(|engines| {
            engines.collect();
            engines.formatted()
        });
        let engines = engines.unwrap_or_default();
        let now = Instant::now();
        let each = self.adapters.iter().zip(&mut self.naps);
        let look = |(adapter, (nap, _)): (&Option<Adapter>, &mut (Nap, f64))| {
            let Some(adapter) = adapter else {
                return Card::Awake; // Windows does not list it, so it cannot tell
            };
            let own = engines.iter().filter(|(name, _)| adapter.owns(name));
            nap.look(adapter.sleep(), own.map(|(_, use_)| *use_).sum(), now)
        };
        each.map(look).collect()
    }

    /// The connected ones whose figures the user filled in.
    fn monitor_watts(&self, config: &Config) -> Option<Range> {
        let on = !SCREENS_OFF.load(Ordering::Relaxed);
        let connected = config.monitors.iter();
        let connected = connected.filter(|m| self.monitors.contains(&m.name));
        connected
            .map(|m| estimate::monitor(m, on))
            .reduce(|a, b| a + b)
    }

    /// Of the cards that NVML does not cover, the ones that nothing measures.
    fn without_watts(&self) -> usize {
        let told = |name| {
            let mut names = self.radeon.iter().flat_map(Radeon::names);
            names.any(|own| own == name)
        };
        self.other_gpus.iter().filter(|a| !told(&a.name)).count()
    }

    /// Every card, and what a single reading of them missed.
    fn gpus(&mut self, config: &Config, naps: &[Card]) -> (Vec<Part>, f64) {
        let awake = |i: usize| naps.get(i).is_none_or(|card| *card == Card::Awake);
        let nvidia = self.nvml.as_mut().map(|nvml| nvml.watts(awake));
        let nvidia = nvidia.unwrap_or_default();
        let first = nvidia.len(); // the others come after them
        self.lost.silent = (0..first).any(|i| nvidia[i].is_none() && awake(i));
        let missed = nvidia.iter().flatten().map(|w| w.mean - w.now).sum();
        let nvidia = nvidia.into_iter();
        let nvidia = nvidia.map(|w| w.map_or(Part::Unknown, |w| Part::Measured(w.now, "NVIDIA")));
        // The user types a single limit: with two of these cards it would be a guess.
        let limit = config.gpu_w.filter(|_| self.without_watts() == 1);
        let others = self.other_gpus.iter().enumerate().map(|(i, a)| {
            if !awake(first + i) {
                return Part::Unknown;
            }
            let before = self.other_gpus[..i].iter().filter(|b| b.name == a.name);
            let own = self.radeon.as_ref();
            match own.and_then(|r| r.watts(&a.name, before.count())) {
                Some(RadeonWatts::Board(w)) => return Part::Measured(w, "AMD"),
                Some(RadeonWatts::Chip(w)) => return Part::Estimated(estimate::around_the_chip(w)),
                None => {}
            }
            let watts = limit.and_then(|limit| Some(a.state().power_fraction? * limit));
            watts.map_or(Part::Unknown, |w| Part::Estimated(estimate::video_card(w)))
        });
        let mut all: Vec<Part> = nvidia.chain(others).collect();
        for ((part, (_, last)), card) in all.iter_mut().zip(&mut self.naps).zip(naps) {
            match card {
                Card::Awake => *last = part.range().map_or(*last, Range::middle),
                Card::Resting => *part = Part::Estimated(estimate::resting_card(*last)),
                Card::Off => *part = Part::Estimated(estimate::CARD_OFF),
            }
        }
        (all, missed)
    }

    fn gpu_names(&self) -> Vec<String> {
        let nvidia = self.nvml.iter().flat_map(|n| n.names.iter());
        let others = self.other_gpus.iter().map(|a| &a.name);
        nvidia.chain(others).cloned().collect()
    }

    /// Name, measured watts and temperature of the parts that can set a record.
    fn records(&self, reading: &Reading, best: f64) -> Vec<(String, Option<f64>, Option<f64>)> {
        let watts = |p: &Part| match p {
            Part::Measured(w, _) => Some(*w),
            _ => None,
        };
        let hwinfo = &reading.hwinfo;
        let product = self.smbios.product.as_deref();
        let board = hwinfo.board_temps(product).map(|t| t.celsius);
        let mut parts = vec![
            ("total".to_string(), Some(best).filter(|w| *w > 0.0), None),
            ("cpu".into(), watts(&reading.cpu), hwinfo.cpu_temp()),
            ("ram".into(), watts(&reading.ram), hwinfo.ram_temp()),
            ("board".into(), None, board.reduce(f64::max)),
        ];
        for (i, (part, adapter)) in reading.gpus.iter().zip(&self.adapters).enumerate() {
            let awake = reading.naps.get(i) == Some(&Card::Awake);
            let adapter = adapter.as_ref().filter(|_| awake);
            let celsius = adapter.and_then(|a| a.state().celsius);
            parts.push((format!("gpu{i}"), watts(part), celsius));
        }
        parts
    }

    /// `edition` is the one of the history.
    fn meta(&self, config: &Config, edition: u32, newest: &Newest) -> String {
        let ram = self.smbios.modules.iter().map(|m| {
            format!(
                r#"{{"kind":{},"gb":{},"speed":{},"part":{},"slot":{}}}"#,
                json::text(m.kind),
                m.size_gb,
                m.speed,
                json::text(&m.part),
                json::text(&m.slot)
            )
        });
        let disks = self.disks.iter().map(|d| {
            format!(
                r#"{{"name":{},"kind":{},"max_w":{}}}"#,
                json::text(&d.name),
                json::text(d.kind.label()),
                json::number(d.max_w, 2)
            )
        });
        let mut factory = self.nvml.iter().flat_map(Nvml::factory_watts);
        let cards = self.adapters.iter().map(|adapter| {
            let maker = adapter.as_ref().and_then(Adapter::maker);
            // The ones of NVIDIA go first, as in the names.
            let watts = json::number(factory.next().flatten(), 0);
            format!(
                r#"{{"maker":{},"watts":{watts}}}"#,
                json::text_or_null(maker)
            )
        });
        let tiers = TIERS
            .iter()
            .map(|t| format!("[{},{}]", json::text(t.id), json::text(t.name)));
        let psu = config.psu.as_ref().map_or("null".into(), |p| {
            let source = match p.source {
                Source::Tier => "tier",
                Source::Lab115 => "lab115",
                Source::Lab230 => "lab230",
                Source::Datasheet => "datasheet",
            };
            let (name, source) = (json::text(&p.name), json::text(source));
            let curve = json::list(p.curve().map(|(dc, e)| {
                format!(
                    "[{},{},{}]",
                    json::number(Some(dc), 1),
                    json::number(Some(e.lo), 4),
                    json::number(Some(e.hi), 4)
                )
            }));
            let watts = json::number(Some(p.rated_w), 0);
            format!(r#"{{"name":{name},"source":{source},"watts":{watts},"curve":{curve}}}"#)
        });
        let form = self.form(config);
        let (able, own) = (browser::has_own_window(), config.own_window());
        let window = format!(r#"{{"able":{able},"own":{own}}}"#);
        let config = config.entries();
        let config: Vec<String> = config
            .iter()
            .map(|(k, v)| format!("{}:{}", json::text(k), json::text(v)))
            .collect();
        format!(
            r#"{{"version":{},"history":{edition},"lang":{},"cpu":{},"cores":{},"graphics":{},"tdp":{},"gpus":{},"cards":{},"gpu_needs_limit":{},"board":{},"form":{},"seems":{},"country":{},"ram":{},"disks":{},"monitors":{},"tiers":{},"psu":{psu},"window":{window},"update":{},"config":{{{}}}}}"#,
            json::text(update::CURRENT),
            json::text(lang::current().id()),
            json::text_or_null(cpu_name().as_deref()),
            json::list(self.cores.iter().map(|core| {
                let threads = json::list(core.threads.iter().map(usize::to_string));
                format!("[{},{threads}]", core.class)
            })),
            json::text_or_null(self.integrated.as_ref().map(|a| a.name.as_str())),
            self.usual_tdp
                .map_or("null".into(), |r| format!("[{},{}]", r.lo, r.hi)),
            json::list(self.gpu_names().iter().map(|n| json::text(n))),
            json::list(cards),
            self.without_watts() == 1,
            json::text_or_null(self.smbios.board.as_deref()),
            json::text(form.id()),
            json::text(self.smbios.form.id()),
            json::text_or_null(country().as_deref()),
            json::list(ram),
            json::list(disks),
            json::list(self.monitors.iter().map(|m| json::text(m))),
            json::list(tiers),
            newest.json(),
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
    /// The settings changed, so the next reading should not wait.
    saved: Condvar,
    data_dir: PathBuf,
    /// Pages open right now that want usage and temperatures.
    watchers: AtomicUsize,
    /// The ones that are looking through the door of the phones.
    visitors: Mutex<Vec<Visitor>>,
    /// The ones that may come in through it. If the state is needed too, that one goes first.
    phones: Mutex<Phones>,
}

/// Who is looking from another device.
#[derive(Clone, PartialEq)]
pub struct Visitor {
    /// Which of the phones it is.
    phone: u64,
    ip: IpAddr,
    /// It goes through a network that encrypts what it carries.
    encrypted: bool,
    /// Unix time, in milliseconds: it tells apart two pages of the same phone.
    since: u128,
}

impl Visitor {
    pub fn new(phone: u64, ip: IpAddr, encrypted: bool) -> Self {
        let since = unix_time().as_millis();
        Self {
            phone,
            ip,
            encrypted,
            since,
        }
    }
}

/// Somebody that is looking at the page, while it lives.
pub struct Reader<'a> {
    hub: &'a Hub,
    /// Wants usage and temperatures, and not only the watts.
    detail: bool,
    visitor: Option<Visitor>,
    /// The position of the latest news that it got, and when.
    sent: (u64, Option<Instant>),
}

impl Drop for Reader<'_> {
    fn drop(&mut self) {
        let one = usize::from(self.detail);
        self.hub.watchers.fetch_sub(one, Ordering::Relaxed);
        if let Some(visitor) = &self.visitor {
            let mut all = self.hub.visitors.lock().unwrap();
            if let Some(i) = all.iter().position(|v| v == visitor) {
                all.swap_remove(i);
            }
        }
    }
}

impl Reader<'_> {
    /// Waits for news and returns them as Server-Sent Events. Empty after a few seconds without any.
    pub fn next(&mut self) -> String {
        let (sent, at) = self.sent;
        let phone = self.visitor.is_some();
        let early = || phone && at.is_some_and(|at| at.elapsed() < LIGHT);
        let s = self.hub.state.lock().unwrap();
        let nothing = |s: &mut State| s.seq == sent || early() && !s.has_news(sent);
        let long = Duration::from_secs(5);
        let wait = self.hub.updated.wait_timeout_while(s, long, nothing);
        let (s, _) = wait.unwrap();
        let mut events = String::new();
        if s.meta_seq > sent {
            let meta = if phone { &s.phone_meta } else { &s.meta };
            events += &format!("event: meta\ndata: {meta}\n\n");
        }
        // A phone gets the latest one, and at the beginning, the ones before at the same pace.
        let last = s.samples.back().map_or(0, |(seq, _)| *seq);
        let each = LIGHT.as_secs().div_ceil(s.config.every().as_secs());
        let wanted = |seq: u64| !phone || seq == last || sent == 0 && seq.is_multiple_of(each);
        for (seq, json) in &s.samples {
            if *seq > sent && wanted(*seq) {
                events += &format!("data: {json}\n\n");
            }
        }
        if s.sessions.0 > sent {
            events += &format!("event: sessions\ndata: {}\n\n", s.sessions.1.json());
        }
        if s.alerts.0 > sent {
            events += &format!("event: alerts\ndata: {}\n\n", s.alerts.1.json());
        }
        if s.finish.0 > sent {
            events += &format!("event: finish\ndata: {}\n\n", s.finish.1.json());
        }
        if s.peers.0 > sent {
            events += &format!("event: peers\ndata: {}\n\n", s.peers.1);
        }
        if s.trials.0 > sent {
            let trials = s.trials.1.json(unix_time().as_secs());
            events += &format!("event: trial\ndata: {trials}\n\n");
        }
        if s.marks.0 > sent {
            events += &format!("event: marks\ndata: {}\n\n", s.marks.1.json());
        }
        if self.detail && s.detail.0 > sent {
            events += &format!("event: detail\ndata: {}\n\n", s.detail.1);
        }
        // Last, and only for who was already here: whoever comes later finds the PC back.
        if sent > 0 && s.farewell.0 > sent {
            events += &format!("event: bye\ndata: {}\n\n", s.farewell.1);
        }
        self.sent = (s.seq, Some(Instant::now()));
        events
    }
}

struct State {
    config: Config,
    /// Bumped on every save so the sampler rebuilds `meta`.
    config_version: u64,
    meta: String,
    /// The same without what a phone has no use for.
    phone_meta: String,
    /// `seq` of the sample published right after the latest `meta`.
    meta_seq: u64,
    samples: VecDeque<(u64, String)>,
    /// Usage and temperatures with their `seq`: only the latest ones are worth sending.
    detail: (u64, String),
    seq: u64,
    history: History,
    /// Only of a laptop.
    learned: Learned,
    /// Grows when the history changes as a whole, so that a page knows when to forget what it has.
    history_edition: u32,
    /// The sessions and the records, with the `seq` of their latest news.
    sessions: (u64, Sessions),
    programs: Programs,
    /// What the history says about how this PC usually is, for the programs and the warnings.
    usual: Usual,
    /// The same as in the sessions.
    alerts: (u64, Alerts),
    /// Waiting for the tray icon to show them.
    notices: VecDeque<Notice>,
    /// Waits until the PC ends what it is doing, with the `seq` of its latest news.
    finish: (u64, Finish),
    /// When it goes to sleep, if somebody asked for it.
    bedtime: Option<Instant>,
    /// How the other PCs are, as they answered.
    peers: (u64, String),
    /// The guided tests, with the `seq` of their latest news.
    trials: (u64, Trials),
    /// What the user wrote down in the history, with the `seq` of its latest news.
    marks: (u64, Marks),
    /// Why the readings are about to stop, with its `seq`.
    farewell: (u64, &'static str),
    /// The latest reading, as the tests need it.
    seen: Seen,
    /// There is a video card to test.
    has_gpu: bool,
    /// The part of `now_json` that changes with each reading.
    brief: String,
    /// Latest smart plug reading and when it arrived.
    outlet: Option<(f64, Instant)>,
    plug_error: Option<String>,
    newest: Newest,
}

impl State {
    /// Something other than one more reading happened after `sent`.
    fn has_news(&self, sent: u64) -> bool {
        let latest = [
            self.meta_seq,
            self.sessions.0,
            self.alerts.0,
            self.trials.0,
            self.marks.0,
            self.finish.0,
            self.peers.0,
            self.farewell.0,
        ];
        latest.iter().any(|seq| *seq > sent)
    }
}

/// What the icon next to the clock can say.
pub struct Summary {
    /// Best measured total, what the PC uses in all if it is known, and what the outlet gives meanwhile.
    pub watts: f64,
    pub total: Option<Range>,
    pub outlet: Option<Range>,
    /// The watt-hours of today at the outlet, and their cost if there is a price.
    pub energy: Range,
    pub cost: Option<Range>,
    /// How long the session that is running has lasted.
    pub session: Option<Duration>,
    pub testing: bool,
    /// Somebody wants to know when it ends what it is doing.
    pub waiting: bool,
}

impl Summary {
    /// What to show in a single figure: what is measured, or the middle of the estimate on a PC
    /// without a single meter.
    pub fn figure(&self) -> f64 {
        let guess = self.total.map_or(0.0, Range::middle);
        if self.watts > 0.0 { self.watts } else { guess }
    }
}

/// Worked out every few minutes: it is a month of hours.
#[derive(Default)]
struct Usual {
    quietest: [Option<f64>; 2],
    alone: Option<f64>,
    /// What this month has cost, if there is a price.
    spent: Option<f64>,
}

impl Usual {
    fn of(history: &History, config: &Config, now: u64) -> Self {
        let prices = config.prices().zip(start_of_month());
        Self {
            quietest: history.quietest(now),
            alone: history.usual_alone(now),
            spent: prices.map(|(prices, since)| history.spent(since, &prices)[1].middle()),
        }
    }
}

fn milliseconds(time: Duration) -> f64 {
    time.as_secs_f64() * 1000.0
}

pub fn unix_time() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

fn load_history(dir: &Path) -> History {
    History::load(dir.into(), unix_time().as_secs(), clock_skew())
}

fn load_programs(dir: &Path) -> Programs {
    Programs::load(dir, unix_time().as_secs(), clock_skew())
}

/// Loads what was saved and starts reading. The hub lives as long as the process.
pub fn start(data_dir: PathBuf) -> &'static Hub {
    static HUB: OnceLock<Hub> = OnceLock::new();
    let shared = Config::shared_key(&data_dir);
    let mut config = Config::load(&data_dir);
    let phones = Phones::load(&data_dir, shared.as_deref());
    if shared.is_some_and(|key| phones.find(&key).is_some()) {
        config.phone = Some(config::new_key()); // it was for everybody, and an invitation is for one
        let _ = config.save(&data_dir);
    }
    lang::choose(config.lang);
    let history = load_history(&data_dir);
    let usual = Usual::of(&history, &config, unix_time().as_secs());
    let hub = HUB.get_or_init(|| Hub {
        state: Mutex::new(State {
            config,
            config_version: 0,
            meta: String::new(),
            phone_meta: String::new(),
            meta_seq: 0,
            samples: VecDeque::new(),
            detail: (0, String::new()),
            seq: 0,
            history,
            learned: Learned::load(&data_dir),
            history_edition: 0,
            sessions: (1, Sessions::load(&data_dir, unix_time().as_millis())),
            programs: load_programs(&data_dir),
            usual,
            alerts: (0, Alerts::default()),
            notices: VecDeque::new(),
            finish: (1, Finish::default()),
            bedtime: None,
            peers: (0, String::new()),
            trials: (1, Trials::load(&data_dir)),
            marks: (1, Marks::load(&data_dir)),
            farewell: (0, ""),
            seen: Seen::default(),
            has_gpu: false,
            brief: String::new(),
            outlet: None,
            plug_error: None,
            newest: Newest::default(),
        }),
        updated: Condvar::new(),
        saved: Condvar::new(),
        data_dir,
        watchers: AtomicUsize::new(0),
        visitors: Mutex::new(Vec::new()),
        phones: Mutex::new(phones),
    });
    for worker in [sampler, plug_reader, updater, peer_reader] {
        fault::keep(move || worker(hub));
    }
    hub
}

impl Hub {
    /// Somebody new is looking. `visitor` if it is from another device.
    pub fn read(&self, visitor: Option<Visitor>, detail: bool) -> Reader<'_> {
        self.watchers
            .fetch_add(usize::from(detail), Ordering::Relaxed);
        self.visitors.lock().unwrap().extend(visitor.clone());
        Reader {
            hub: self,
            detail,
            visitor,
            sent: (0, None),
        }
    }

    fn is_visited(&self) -> bool {
        !self.visitors.lock().unwrap().is_empty()
    }

    /// The devices that may look, and from where the ones that are looking now do it.
    pub fn phones_json(&self) -> String {
        let looking = self.visitors.lock().unwrap().clone();
        self.phones.lock().unwrap().json(|id| {
            let here = looking.iter().find(|visitor| visitor.phone == id)?;
            Some((here.ip.to_string(), here.encrypted))
        })
    }

    /// Whose key it is, while the user wants phones here. Whoever shows one is here right now: a
    /// phone, but also another PC or a script, which never open the page.
    pub fn phone_of(&self, key: &str) -> Option<u64> {
        self.phone_key()?;
        let mut phones = self.phones.lock().unwrap();
        let id = phones.find(key)?;
        phones.see(id, unix_time().as_secs());
        Some(id)
    }

    /// The key for one that shows an invitation, which only works once, or its own key again: a
    /// phone keeps it in the icon of its home screen.
    pub fn let_in(&self, shown: &str, kind: &str, from: IpAddr) -> Option<String> {
        if self.phone_of(shown).is_some() {
            return Some(shown.into());
        }
        let mut s = self.state.lock().unwrap();
        let invited = s.config.phone.as_ref().is_some_and(|k| same_key(shown, k));
        if !invited {
            return None;
        }
        s.config.phone = Some(config::new_key());
        let _ = s.config.save(&self.data_dir); // the next one is asked for again if this fails
        let (now, key) = (unix_time(), config::new_key());
        let mut phones = self.phones.lock().unwrap();
        phones.admit(key.clone(), kind, now.as_millis() as u64);
        drop(phones);
        let told = alerts::came_in(now.as_secs(), kind, from);
        s.alerts.1.tell(vec![told.clone()]);
        s.alerts.0 = s.seq + 1;
        s.notices.push_back(told);
        s.config_version += 1; // the page gets the next invitation
        drop(s);
        self.saved.notify_all();
        Some(key)
    }

    /// It opened the page. The ones that share the key of an older version get their own, which is
    /// what it returns.
    pub fn greet(&self, phone: u64, kind: &str) -> Option<String> {
        (phone == SHARED).then(|| {
            let (key, now) = (config::new_key(), unix_time().as_millis() as u64);
            self.phones.lock().unwrap().admit(key.clone(), kind, now);
            key
        })
    }

    /// Removes a phone or gives it a name.
    pub fn change_phones(&self, order: &str) {
        self.phones.lock().unwrap().change(order);
    }

    /// Adds another PC, `name|address|invitation`, once it lets this one in.
    pub fn add_peer(&self, text: &str) -> Result<(), String> {
        let peer = Peer::parse(text.trim());
        let peer = peer.ok_or_else(|| say!("Datos inválidos", "Invalid values"))?;
        let peer = peer.join()?;
        let others = self.state.lock().unwrap().config.peers.clone();
        let others = others.iter().filter(|p| p.address != peer.address);
        let all: Vec<String> = others.chain([&peer]).map(Peer::text).collect();
        self.save_config(&format!("peers={}", all.join(";")))
    }

    /// Whether a phone can begin, finish and name sessions.
    pub fn phone_controls(&self) -> bool {
        self.state.lock().unwrap().config.phone_control
    }

    pub fn summary(&self) -> Summary {
        let s = self.state.lock().unwrap();
        let prices = s.config.prices();
        let today = start_of_today().unwrap_or(u64::MAX);
        let [energy, cost] = s
            .history
            .spent(today, prices.as_deref().unwrap_or_default());
        Summary {
            watts: s.seen.watts,
            total: s.seen.total,
            outlet: s.seen.outlet,
            energy,
            cost: prices.map(|_| cost),
            session: s.sessions.1.running_for(unix_time()),
            testing: s.trials.1.is_running(),
            waiting: s.finish.1.is_armed(),
        }
    }

    /// Whether a phone can put the PC to sleep.
    pub fn phone_sleeps(&self) -> bool {
        self.state.lock().unwrap().config.phone_sleep
    }

    /// `on`, `sleep` to put it to sleep afterwards, or `off`.
    pub fn wait_for_the_end(&self, order: &str) {
        let mut s = self.state.lock().unwrap();
        s.bedtime = None;
        match order {
            "on" | "sleep" => {
                let now = unix_time().as_secs();
                s.finish.1.arm(now, order == "sleep");
            }
            _ => s.finish.1.disarm(),
        }
        s.finish.0 = s.seq + 1;
        s.config_version += 1; // the next reading brings the news, right away
        drop(s);
        self.saved.notify_all();
    }

    /// Puts the PC to sleep. The pages are told by Windows, when it is really about to happen.
    pub fn sleep(&self) -> Result<(), String> {
        suspend().then_some(()).ok_or_else(|| {
            say!(
                "Windows no dejó suspender la PC.",
                "Windows did not let the PC go to sleep."
            )
        })
    }

    /// What other programs of this PC, or of the house with the key, can read:
    /// `{"time", "watts", "outlet", "cpu", "gpu", "ram", "today", "month", "currency"}`.
    pub fn now_json(&self) -> String {
        let s = self.state.lock().unwrap();
        let prices = s.config.prices();
        let since = |start: Option<u64>| {
            let (start, prices) = (start?, prices.as_deref().unwrap_or_default());
            let [energy, cost] = s.history.spent(start, prices);
            let ends = |r: Range, digits| format!("[{:.digits$},{:.digits$}]", r.lo, r.hi);
            let cost = if prices.is_empty() {
                "null".into()
            } else {
                ends(cost, 2)
            };
            Some(format!(r#"{{"wh":{},"cost":{cost}}}"#, ends(energy, 1)))
        };
        let [today, month] =
            [start_of_today(), start_of_month()].map(|start| since(start).unwrap_or("null".into()));
        format!(
            r#"{{{}"today":{today},"month":{month},"currency":{}}}"#,
            s.brief,
            json::text(s.config.currency())
        )
    }

    /// Opens the page as the user prefers.
    pub fn open(&self, url: &str) {
        let config = self.state.lock().unwrap().config.clone();
        browser::open(url, config.own_window());
    }

    /// Changes something from outside the page.
    pub fn change_config(&self, change: impl FnOnce(&mut Config)) {
        let mut config = self.state.lock().unwrap().config.clone();
        change(&mut config);
        let _ = self.save_config(&config.text()); // it was valid, and the disk can wait
    }

    pub fn currency(&self) -> String {
        self.state.lock().unwrap().config.currency().into()
    }

    pub fn plain_icon(&self) -> bool {
        self.state.lock().unwrap().config.plain_icon
    }

    /// Saves the last minutes before the program closes.
    pub fn flush(&self) {
        let mut s = self.state.lock().unwrap();
        let now = unix_time();
        s.history.flush(now.as_secs());
        s.learned.save();
        s.programs.flush(now.as_secs());
        s.sessions.1.save_running(now.as_millis());
    }

    /// Saves, and tells the open pages why the readings stop. Without it, a PC that turns off leaves
    /// a phone waiting: nobody hangs up. `why`: `off`, `session`, `asleep` or `closed`.
    pub fn say_goodbye(&self, why: &'static str) {
        self.flush();
        let mut s = self.state.lock().unwrap();
        s.seq += 1;
        s.farewell = (s.seq, why);
        drop(s);
        self.updated.notify_all();
        std::thread::sleep(FAREWELL);
    }

    /// The next notice that Windows has not shown yet.
    pub fn next_notice(&self) -> Option<Notice> {
        self.state.lock().unwrap().notices.pop_front()
    }

    /// Tells that it failed and that it is back.
    pub fn say_it_failed(&self) {
        let told = alerts::back(unix_time().as_secs());
        let mut s = self.state.lock().unwrap();
        s.alerts.1.tell(vec![told.clone()]);
        s.alerts.0 = s.seq + 1;
        s.notices.push_back(told);
    }

    /// Whether something that it cannot do without has failed.
    pub fn is_broken(&self) -> bool {
        fault::is_broken() || self.state.is_poisoned() || self.phones.is_poisoned()
    }

    /// Shows one only to see how it looks.
    pub fn try_notice(&self) {
        let mut s = self.state.lock().unwrap();
        s.notices.push_back(alerts::sample());
    }

    /// Asks GitHub for the latest version, now. The page gets the answer with its settings.
    pub fn look_for_update(&self) -> Result<(), String> {
        let answer = github::latest();
        let mut s = self.state.lock().unwrap();
        let s = &mut *s;
        let news = s
            .newest
            .check(answer.clone(), unix_time().as_secs(), &self.data_dir);
        s.notices.extend(news);
        s.config_version += 1;
        self.saved.notify_all();
        answer.map(|_| ())
    }

    /// Puts the latest version in the place of this one. It only comes back if it could not.
    pub fn install_update(&self) -> Result<(), String> {
        static BUSY: AtomicBool = AtomicBool::new(false);
        let version = {
            let s = self.state.lock().unwrap();
            if s.trials.1.is_running() {
                return Err(say!(
                    "Hay una prueba en curso: esperá a que termine.",
                    "A test is running: wait until it is over."
                ));
            }
            s.newest.newer().map(String::from)
        };
        let Some(version) = version else {
            return Err(say!(
                "Ya tenés la última.",
                "You already have the latest one."
            ));
        };
        if BUSY.swap(true, Ordering::Relaxed) {
            return Err(say!(
                "Ya se está actualizando.",
                "It is already being updated."
            ));
        }
        let done = update::install(&version);
        BUSY.store(false, Ordering::Relaxed);
        done
    }

    /// `start` with its values in the next lines, or `stop`.
    pub fn trial(&self, order: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        let s = &mut *s;
        if let Some(values) = order.strip_prefix("start\n") {
            if on_battery() {
                return Err(say!(
                    "Enchufá la notebook: con batería usa menos y la prueba no serviría.",
                    "Plug the laptop in: on battery it uses less and the test would be of no use."
                ));
            }
            s.trials.1.start(values, s.has_gpu, &s.seen)?;
        } else {
            s.trials.1.stop();
        }
        // The next reading brings the news, right away.
        s.trials.0 = s.seq + 1;
        s.config_version += 1;
        self.saved.notify_all();
        Ok(())
    }

    pub fn programs_json(&self, from: u64, to: u64) -> String {
        let s = self.state.lock().unwrap();
        s.programs.json(from, to, s.usual.quietest)
    }

    pub fn working_programs_json(&self) -> String {
        self.state.lock().unwrap().programs.working_json()
    }

    pub fn used_programs_json(&self) -> String {
        self.state.lock().unwrap().programs.used_json()
    }

    pub fn fronts_json(&self, span: u64) -> String {
        let s = self.state.lock().unwrap();
        s.programs.fronts_json(unix_time().as_secs(), span)
    }

    /// Deletes what is known of the programs and nothing else.
    pub fn forget_programs(&self) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        backup::delete(&self.data_dir, programs::FILE)?;
        s.programs = load_programs(&self.data_dir);
        Ok(())
    }

    pub fn history_json(&self, since: u64) -> String {
        self.state.lock().unwrap().history.json(since)
    }

    /// Every few minutes between two moments.
    pub fn detail_json(&self, from: u64, to: u64) -> String {
        let pending = self.state.lock().unwrap().history.pending();
        history::detail(&self.data_dir, from, to, pending)
    }

    /// `{"can", "after", "times"}`: whether this PC knows how to sleep, after how many seconds
    /// Windows puts it to sleep, with 0 for never, and each time that it was left on since a moment.
    pub fn unused_json(&self, since: u64) -> String {
        let pending = self.state.lock().unwrap().history.pending();
        format!(
            r#"{{"can":{},"after":{},"times":{}}}"#,
            can_sleep(),
            json::number(sleeps_after().map(f64::from), 0),
            history::unused(&self.data_dir, since, clock_skew(), pending)
        )
    }

    pub fn trend_json(&self, span: u64) -> String {
        let s = self.state.lock().unwrap();
        s.history.trend_json(unix_time().as_secs(), span)
    }

    pub fn sessions_json(&self) -> String {
        self.state.lock().unwrap().sessions.1.finished_json()
    }

    /// `change` also gets this moment and the energy accumulated until now.
    pub fn change_sessions(&self, change: impl FnOnce(&mut Sessions, (u128, Energy))) {
        let mut s = self.state.lock().unwrap();
        let now = unix_time();
        // What is not on disk would be missing from the session after a power cut.
        s.history.flush(now.as_secs());
        let now = (now.as_millis(), s.history.total());
        change(&mut s.sessions.1, now);
        // It counts as news of the next reading, which comes right away.
        s.sessions.0 = s.seq + 1;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
    }

    /// Writes down, changes or deletes a mark of the history.
    pub fn change_marks(&self, order: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        s.marks.1.change(order, unix_time().as_secs())?;
        s.marks.0 = s.seq + 1; // with the next reading, which comes right away
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        Ok(())
    }

    pub fn backup(&self) -> String {
        let mut s = self.state.lock().unwrap();
        let now = unix_time().as_secs();
        s.history.flush(now);
        s.programs.flush(now);
        backup::make(&self.data_dir, &s.config)
    }

    /// Everything as a backup says, except the key of the phones.
    pub fn restore(&self, text: &str) -> Result<(), String> {
        self.replace_history(|config| {
            let mut restored = backup::restore(&self.data_dir, text)?;
            restored.phone = config.phone.clone();
            Ok(restored)
        })
    }

    /// Deletes everything measured so far.
    pub fn forget(&self) -> Result<(), String> {
        self.replace_history(|config| backup::forget(&self.data_dir).map(|()| config.clone()))
    }

    /// `change` replaces the files and tells the settings from then on.
    fn replace_history(
        &self,
        change: impl FnOnce(&Config) -> Result<Config, String>,
    ) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        if s.sessions.1.is_running() {
            return Err(say!(
                "Hay una sesión en curso: terminala primero.",
                "A session is running: finish it first."
            ));
        }
        s.history.flush(unix_time().as_secs());
        s.programs.flush(unix_time().as_secs());
        let config = change(&s.config);
        // Even if it failed, the files are what counts from now on.
        s.history = load_history(&self.data_dir);
        s.learned = Learned::load(&self.data_dir);
        s.programs = load_programs(&self.data_dir);
        s.trials = (s.seq + 1, Trials::load(&self.data_dir));
        s.marks = (s.seq + 1, Marks::load(&self.data_dir));
        s.history_edition += 1;
        s.sessions
            .1
            .replace(&self.data_dir, unix_time().as_millis());
        s.sessions.0 = s.seq + 1;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        self.save_config(&config?.text())
    }

    pub fn phone_key(&self) -> Option<String> {
        self.state.lock().unwrap().config.phone.clone()
    }

    /// Waits until the user lets the phones in (`true`) or stops doing it.
    pub fn wait_for_phones(&self, wanted: bool) {
        let s = self.state.lock().unwrap();
        let other = |s: &mut State| s.config.phone.is_some() != wanted;
        drop(self.saved.wait_while(s, other).unwrap());
    }

    /// `changes` has only the settings that are other now.
    pub fn save_config(&self, changes: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        let config = s.config.with(changes)?;
        config.save(&self.data_dir).map_err(|e| {
            say!(
                "No se pudo guardar: {e}",
                "The settings could not be saved: {e}"
            )
        })?;
        lang::choose(config.lang);
        if s.config.plug != config.plug {
            (s.outlet, s.plug_error) = (None, None);
        }
        if s.config.peers != config.peers {
            s.peers = (s.seq + 1, "[]".into()); // the new ones answer in a moment
        }
        s.usual = Usual::of(&s.history, &config, unix_time().as_secs());
        s.config = config;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        Ok(())
    }
}

fn sampler(hub: &Hub) {
    const OUTLET_FRESH: Duration = Duration::from_secs(8);

    let mut sensors = Sensors::open();
    let mut detail: Option<Detail> = None;
    let mut seen_version = None;
    let mut last_tick: Option<Instant> = None;
    let mut running: Option<(Running, Option<Instant>)> = None;
    let mut load: Option<Load> = None;
    std::thread::sleep(TICK); // the first rate needs one interval
    loop {
        let tick = Instant::now();
        let (config, version, plug, plug_age, plug_error, learned) = {
            let s = hub.state.lock().unwrap();
            let outlet = s.outlet.filter(|(_, at)| at.elapsed() < OUTLET_FRESH);
            (
                s.config.clone(),
                s.config_version,
                outlet.map(|o| o.0),
                outlet.map(|o| o.1.elapsed()),
                s.plug_error.clone(),
                (s.learned.range(), s.learned.known()),
            )
        };

        let (reading, changed) = sensors.read(&config, learned.0);
        let measured = reading.measured();
        let total = reading.total();
        let balance = match reading.battery.and_then(|b| b.watts) {
            Some(w) if plug.is_none() => Balance {
                rest: Some(Range::exact(w).minus(Range::exact(measured))),
                ..Balance::default()
            },
            _ => {
                // A supply that was chosen for another kind of PC says nothing about a charger.
                let psu = config
                    .psu
                    .as_ref()
                    .filter(|_| reading.form == Form::Desktop);
                balance(measured, total, psu, reading.form, plug, reading.monitors)
            }
        };
        let whole = reading.whole(plug);
        let best = whole.unwrap_or(measured);
        let watched = hub.watchers.load(Ordering::Relaxed) > 0;
        let details = watched.then(|| {
            detail.get_or_insert_with(Detail::open).json(
                &Cards {
                    adapters: &sensors.adapters,
                    naps: &reading.naps,
                    integrated: sensors.integrated.as_ref(),
                    nvml: sensors.nvml.as_ref(),
                },
                &sensors.smbios,
                &sensors.disks,
                &reading.hwinfo,
            )
        });
        if !watched {
            detail = None;
        }

        let records = sensors.records(&reading, best);
        let warmest = |sign: &str| {
            let same = records.iter().filter(|(part, ..)| part.starts_with(sign));
            same.filter_map(|(.., celsius)| *celsius).reduce(f64::max)
        };
        let heat = [warmest("cpu"), warmest("gpu")];

        // The programs, only while the user wants to know about them.
        if !config.programs {
            running = None;
        } else if running.is_none() {
            running = Some((Running::open(), None));
        }
        let mut open = None;
        let mut front = None;
        if let Some((running, looked)) = &mut running {
            front = running.front();
            if looked.is_none_or(|at| at.elapsed() >= LOOK) {
                *looked = Some(Instant::now());
                open = Some(running.look(&sensors.adapters));
            }
        }

        let elapsed = last_tick.map(|t| tick.duration_since(t));
        last_tick = Some(tick);
        let known = elapsed.filter(|e| *e <= MAX_GAP.max(3 * config.every()));

        let now = unix_time();
        let alone = load.is_none() && is_alone(LEFT_ALONE);
        let mut guard = hub.state.lock().unwrap();
        let s = &mut *guard;
        let used = reading.groups(total, whole);
        s.seen = Seen {
            now: now.as_secs(),
            watts: best,
            total,
            outlet: plug.map(Range::exact).or(balance.outlet),
            parts: [used[0], used[1]],
            heat,
            failed: load.as_ref().is_some_and(Load::failed),
        };
        s.has_gpu = sensors.adapters.iter().any(Option::is_some);
        s.brief = reading.brief(now.as_secs(), best, s.seen.outlet, &heat);
        let testing = s.trials.1.is_running();
        s.trials.1.follow(&s.seen);
        if testing {
            s.trials.0 = s.seq + 1;
        }
        if let Some(seconds) = known.map(|e| e.as_secs_f64()) {
            let energy = reading.energy(seconds, &used, &balance, plug);
            if config.programs {
                let front = front.as_ref().filter(|_| !alone);
                let whole = (&energy, best);
                s.programs
                    .add(now.as_secs(), seconds, whole, front, s.usual.quietest);
            }
            if let Some(rest) = reading.unexplained() {
                s.learned.add(seconds, rest);
            }
            let at = now.as_secs();
            if s.history.add(at, seconds, energy, &used, &heat, alone) {
                s.programs.flush(at);
                s.learned.save();
                s.sessions.1.save_running(now.as_millis());
                s.usual = Usual::of(&s.history, &config, at);
            }
        }
        s.seq += 1;
        let seq = s.seq;
        if let Some(open) = &open {
            s.programs.share(open);
        }
        if open.is_some() || !config.programs {
            let open = open.iter().flatten().map(|(program, _)| program);
            let chosen: Vec<&Program> = open.filter(|p| config.auto.contains(&p.exe)).collect();
            let mark = (now.as_millis(), s.history.total());
            if s.sessions.1.follow(&chosen, mark) {
                s.history.flush(now.as_secs()); // the same as when the user begins it
                s.sessions.0 = seq;
            }
        }
        let moment = Moment {
            now: now.as_secs(),
            heat,
            watts: best,
            alone: alone.then_some(LEFT_ALONE),
            usual: s.usual.alone,
            spent: s.usual.spent,
        };
        let mut news = s.alerts.1.check(&config.limits, &moment);
        let seconds = known.map_or(0.0, |e| e.as_secs_f64());
        let shown = if best > 0.0 {
            best
        } else {
            total.map_or(0.0, Range::middle)
        };
        let [cpu, gpu] = s.usual.quietest;
        let rest = s.usual.alone.or(cpu.map(|cpu| cpu + gpu.unwrap_or(0.0)));
        if let Some(done) = s.finish.1.follow(moment.now, seconds, shown, rest) {
            s.finish.0 = seq;
            s.bedtime = done.sleep.then(|| tick + LAST_CALL);
            news += s.alerts.1.tell(vec![alerts::done(&done)]);
        }
        let week = config.weekly.as_deref();
        if let Some((monday, told)) = week.and_then(|last| s.week(last, moment.now)) {
            news += s.alerts.1.tell(vec![told]);
            s.config.weekly = Some(monday);
            let _ = s.config.save(&hub.data_dir); // otherwise it is told again another day
        }
        if news > 0 {
            s.alerts.0 = seq;
            let latest = &s.alerts.1.latest;
            let from = latest.len().saturating_sub(news); // many at once push the first ones out
            s.notices.extend(latest[from..].iter().cloned());
        }
        for (part, watts, celsius) in records {
            let sessions = &mut s.sessions.1;
            if sessions.update(&part, watts, celsius, now.as_millis()) {
                s.sessions.0 = seq;
            }
        }
        if seen_version != Some(version) || changed {
            seen_version = Some(version);
            let edition = s.history_edition;
            s.meta = sensors.meta(&config, edition, &s.newest);
            s.phone_meta = sensors.meta(&config.for_phones(), edition, &s.newest);
            s.meta_seq = seq;
        }
        if let Some(details) = details {
            s.detail = (seq, details);
        }
        let range =
            |r: Option<Range>| r.map_or("null".into(), |r| format!("[{:.2},{:.2}]", r.lo, r.hi));
        let fans = reading.hwinfo.fans.iter();
        let sample = format!(
            r#"{{"t":{},"front":{},"cpu":{},"cores":{},"graphics":{},"gpus":{},"naps":{},"ram":{},"disks":{},"fans":{},"board":{},"learned":{},"busy":{},"rpm":{},"heat":{},"hwinfo":{},"hwinfo_ms":{},"hwinfo_age":{},"measured":{measured:.2},"total":{},"loss":{},"outlet":{},"plug":{},"plug_age":{},"rest":{},"used":[{}],"hour":{},"plug_error":{},"monitor":{},"battery":{}}}"#,
            now.as_millis(),
            s.programs.changes(),
            reading.cpu.json(),
            json::list(reading.cores.iter().map(|w| format!("{w:.2}"))),
            json::number(reading.graphics, 2),
            json::list(reading.gpus.iter().map(|g| g.json())),
            json::list(reading.naps.iter().map(|card| json::text(card.id()))),
            reading.ram.json(),
            reading.disks.json(),
            reading.fans.json(),
            reading.board.json(),
            learned.1,
            json::list(reading.busy.iter().map(|b| json::number(*b, 3))),
            json::list(fans.map(|(n, rpm)| format!("[{},{rpm:.0}]", json::text(n)))),
            json::list(heat.iter().map(|c| json::number(*c, 0))),
            json::text(match reading.hwinfo.state {
                HwinfoState::Closed => "closed",
                HwinfoState::NotSharing => "silent",
                HwinfoState::Sharing => "on",
            }),
            json::number(reading.hwinfo.every.map(milliseconds), 0),
            json::number(reading.hwinfo.age.map(milliseconds), 0),
            range(total),
            range(balance.loss),
            range(balance.outlet),
            json::number(plug, 2),
            json::number(plug_age.map(milliseconds), 0),
            range(balance.rest),
            s.history.total().text(4),
            s.history.latest_json(),
            json::text_or_null(plug_error.as_deref()),
            range(reading.monitors),
            reading.battery.map_or("null".into(), |b| format!(
                "[{},{:.0},{}]",
                json::number(b.watts, 2),
                b.percent,
                json::number(b.charging, 2)
            )),
        );
        s.samples.push_back((seq, sample));
        if s.samples.len() > SAMPLES {
            s.samples.pop_front();
        }
        hub.updated.notify_all();
        let work = s.trials.1.is_running().then(|| s.trials.1.wants());
        let bedtime = s.bedtime.take_if(|at| *at <= tick).is_some();
        drop(guard);
        if bedtime && is_untouched(LAST_CALL) {
            let _ = hub.sleep();
        }

        // During a test, what has to work until the next reading, which does not wait.
        let every = match work {
            Some([cpu, gpu]) => {
                let cards = sensors.adapters.iter().flatten().map(|a| a.id);
                let load = load.get_or_insert_with(|| Load::new(&cards.collect::<Vec<_>>()));
                load.keep(cpu, gpu);
                TICK
            }
            None => {
                load = None;
                config.every()
            }
        };
        // Until the next reading, or until the settings change.
        let wait = every.saturating_sub(tick.elapsed());
        let guard = hub.state.lock().unwrap();
        let same = |s: &mut State| s.config_version == version;
        drop(hub.saved.wait_timeout_while(guard, wait, same).unwrap());
        std::thread::sleep(TICK.saturating_sub(tick.elapsed()));
    }
}

impl State {
    /// The summary of the last whole week and its Monday, if it is time to tell it. `last`: the
    /// Monday of the one that was told before, or anything else.
    fn week(&self, last: &str, now: u64) -> Option<(String, Notice)> {
        let [this, monday, before] = [0, 1, 2].map(start_of_week);
        let (this, monday) = (this?, monday?);
        let name = day_name(this);
        if now < this + MORNING || last == name {
            return None;
        }
        let prices = self.config.prices();
        let spent = |from, to| {
            let prices = prices.as_deref().unwrap_or_default();
            self.history.spent_between(from, to, prices)
        };
        let [energy, cost] = spent(monday, this);
        let currency = self.config.currency();
        let sign = || currency_sign(currency).unwrap_or_else(|| currency.into());
        // Half a week against a whole one would say nothing.
        let whole = before.filter(|t| self.history.first().is_some_and(|first| first <= *t));
        let week = alerts::Week {
            energy,
            cost: prices.is_some().then(|| (cost, sign())),
            on: self.history.time_on(monday, this),
            before: whole.map(|t| spent(t, monday)[0]),
        };
        // Without anything from that week there is nothing to tell.
        (energy.hi > 0.0).then(|| (name, alerts::week(now, &week)))
    }
}

/// Once a day, only while the user wants it.
fn updater(hub: &Hub) {
    let wait = |long: Duration, wanted: bool| {
        let s = hub.state.lock().unwrap();
        let same = |s: &mut State| s.config.updates == wanted;
        drop(hub.saved.wait_timeout_while(s, long, same).unwrap());
    };
    loop {
        if !hub.state.lock().unwrap().config.updates {
            wait(ASK, false);
            continue;
        }
        let pause = match hub.look_for_update() {
            Ok(()) => ASK,
            Err(_) => ASK_AGAIN,
        };
        wait(pause, true);
    }
}

/// Asks the other PCs while somebody looks at this one.
fn peer_reader(hub: &Hub) {
    loop {
        let looking = hub.watchers.load(Ordering::Relaxed) > 0 || hub.is_visited();
        let peers = hub.state.lock().unwrap().config.peers.clone();
        if looking && !peers.is_empty() {
            let answer = peers::ask(&peers);
            let mut s = hub.state.lock().unwrap();
            // It travels with the next reading.
            s.peers = (s.seq + 1, answer);
        }
        std::thread::sleep(ASK_PEERS);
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

    fn reading(cpu: Part, gpus: Vec<Part>) -> Reading {
        Reading {
            cpu,
            cores: vec![],
            graphics: None,
            naps: vec![],
            form: Form::Desktop,
            gpus,
            gpus_missed: 0.0,
            ram: Part::Measured(2.0, "x"),
            disks: Part::Estimated(Range::new(1.0, 3.0)),
            fans: Part::Unknown,
            board: Part::Estimated(Range::new(10.0, 20.0)),
            busy: vec![],
            hwinfo: HwinfoReading::default(),
            monitors: None,
            battery: None,
        }
    }

    #[test]
    fn estimates_never_count_as_measured() {
        let card = Part::Estimated(Range::new(50.0, 60.0));
        let r = reading(Part::Measured(35.0, "x"), vec![card]);
        assert_eq!(r.measured(), 37.0);
        assert_eq!(r.total(), Some(Range::new(98.0, 120.0)));
        assert_eq!(card.json(), r#"[55.00,"est",null,50.00,60.00]"#);
    }

    #[test]
    fn the_chart_groups_add_up_to_the_total() {
        let r = reading(Part::Measured(35.0, "x"), vec![Part::Measured(50.0, "x")]);
        let sum = |watts: Watts| watts.iter().flatten().sum::<f64>();
        let total = r.total();
        assert_eq!(sum(r.groups(total, None)), total.unwrap().middle());
        assert_eq!(sum(r.groups(total, Some(150.0))), 150.0);
        assert_eq!(r.groups(None, None)[3], None);
    }

    #[test]
    fn the_history_keeps_what_is_estimated_apart() {
        let mut r = reading(Part::Measured(35.0, "x"), vec![Part::Measured(50.0, "x")]);
        r.gpus_missed = 6.0; // the card used more between two readings than at the second one
        let used = |plug| {
            let (total, measured) = (r.total(), r.measured());
            let (groups, balance) = (
                r.groups(total, plug),
                balance(measured, total, None, Form::Desktop, plug, None),
            );
            (r.energy(3600.0, &groups, &balance, plug), balance)
        };
        let (energy, balance) = used(None);
        assert_eq!((energy.measured, energy.known), (93.0, 93.0));
        assert_eq!(energy.outlet.lo, balance.outlet.unwrap().lo + 6.0);
        assert_eq!(energy.groups[..3], [35.0, 56.0, 2.0]);
        let (energy, _) = used(Some(150.0));
        assert_eq!(
            (energy.measured, energy.outlet),
            (150.0, Range::exact(150.0))
        );
        assert_eq!(energy.groups.iter().sum::<f64>(), 150.0);
    }

    #[test]
    fn without_the_cpu_or_a_video_card_there_is_no_total() {
        let cpu = Part::Measured(35.0, "x");
        assert_eq!(reading(Part::Unknown, vec![]).total(), None);
        assert_eq!(reading(cpu, vec![Part::Unknown]).total(), None);
        assert_eq!(
            balance(35.0, None, None, Form::Desktop, None, None),
            Balance::default()
        );
    }

    #[test]
    fn the_outlet_is_estimated_only_without_a_plug() {
        let total = Some(Range::new(80.0, 100.0));
        let b = balance(65.0, total, None, Form::Desktop, None, None);
        let (loss, outlet) = (b.loss.unwrap(), b.outlet.unwrap());
        assert_eq!((outlet.lo, outlet.hi), (80.0 + loss.lo, 100.0 + loss.hi));
        assert_eq!(b.rest, None);

        let b = balance(100.0, total, None, Form::Desktop, Some(150.0), None);
        assert_eq!((b.outlet, b.loss), (None, None));
        assert_eq!(b.rest, Some(Range::exact(50.0)));
        let psu = Psu::find("gold", Some(650.0)).unwrap();
        let b = balance(100.0, total, Some(&psu), Form::Desktop, Some(150.0), None);
        let (loss, rest) = (b.loss.unwrap(), b.rest.unwrap());
        assert!(loss.lo > 5.0 && (rest.lo + loss.hi - 50.0).abs() < 1e-9);
        // A plug that reads less than the sensors never produces a negative rest.
        let b = balance(100.0, total, None, Form::Desktop, Some(80.0), None);
        assert_eq!(b.rest, Some(Range::default()));
    }

    #[test]
    fn a_monitor_hangs_from_the_outlet_and_not_from_the_supply() {
        let total = Some(Range::new(80.0, 100.0));
        let screen = Range::new(10.0, 35.0);
        let (alone, both) = (
            balance(65.0, total, None, Form::Desktop, None, None),
            balance(65.0, total, None, Form::Desktop, None, Some(screen)),
        );
        assert_eq!(both.loss, alone.loss);
        assert_eq!(both.outlet, Some(alone.outlet.unwrap() + screen));
        // A plug measures what is connected to it, whatever that is.
        let plug = balance(65.0, total, None, Form::Desktop, Some(150.0), Some(screen));
        assert_eq!((plug.outlet, plug.rest), (None, Some(Range::exact(85.0))));
    }

    #[test]
    fn a_battery_measures_the_whole_laptop() {
        let mut r = reading(Part::Measured(12.0, "x"), vec![]);
        r.board = Part::Unknown; // laptops have no estimate for it
        assert_eq!((r.total(), r.whole(None)), (None, None));
        let battery = |watts| {
            Some(Battery {
                watts,
                charging: None,
                percent: 80.0,
            })
        };
        r.battery = battery(None);
        assert_eq!((r.total(), r.whole(None)), (None, None)); // plugged in
        r.battery = battery(Some(20.0));
        assert_eq!(
            (r.total(), r.whole(None)),
            (Some(Range::exact(20.0)), Some(20.0))
        );
        let groups = r.groups(r.total(), r.whole(None));
        assert_eq!(groups[3], Some(6.0));
        let energy = r.energy(3600.0, &groups, &Balance::default(), None);
        assert_eq!((energy.measured, energy.known), (20.0, 0.0)); // nothing came from the outlet
        // 20 W less the processor and its regulators, the memory and the middle of the disks.
        let rest = r.unexplained().unwrap();
        assert!((rest - (20.0 - 12.0 - 1.2 - 2.0 - 2.0)).abs() < 1e-9);
        r.gpus = vec![Part::Unknown];
        assert_eq!(r.unexplained(), None);
    }

    #[test]
    fn a_plugged_laptop_has_a_total_and_loses_what_its_charger_does() {
        let mut r = reading(Part::Measured(12.0, "x"), vec![]);
        r.board = Part::Estimated(estimate::learned_surroundings(Range::new(8.0, 10.0), 12.0));
        let total = r.total().unwrap();
        assert!(total.lo > 22.0 && total.hi < 30.0, "{total:?}");
        let b = balance(14.0, Some(total), None, Form::Laptop, None, None);
        let desktop = balance(14.0, Some(total), None, Form::Desktop, None, None);
        assert_eq!(b.loss, Some(estimate::charger(total)));
        assert!(b.loss.unwrap().hi < desktop.loss.unwrap().hi);
    }

    #[test]
    fn a_card_that_stops_answering_is_looked_for_until_it_is_back() {
        let (mut lost, start) = (Lost::default(), Instant::now());
        let at = |seconds| start + Duration::from_secs(seconds);
        assert!(!lost.look(1, at(0)) && !lost.look(1, at(100)));
        lost.silent = true;
        assert!(!lost.look(1, at(101)) && !lost.look(1, at(120)));
        assert!(lost.look(1, at(121)), "its driver was updated");
        lost.silent = false;
        assert!(!lost.look(0, at(122)) && lost.look(0, at(141)), "not yet");
        assert!(
            !lost.look(1, at(142)) && !lost.look(1, at(500)),
            "there it is"
        );
        // One that was taken out is given up on, and a PC without any is never looked at.
        let times = (0..2000).filter(|i| lost.look(0, at(600 + i))).count();
        assert_eq!(times, Lost::TIMES as usize);
        assert!(!Lost::default().look(0, at(9000)));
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
