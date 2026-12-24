//! What the sensors say in one moment, the estimates of the parts without one, and what the whole PC and
//! the outlet add up to.

use std::ops::Add;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use crate::config::Config;
use crate::desktop::browser;
use crate::desktop::update::{self, Newest};
use crate::hardware::estimate::{self, Range};
use crate::hardware::inventory::{
    Adapter, Core, Disk, Form, Smbios, cores, cpu_name, dedicated_gpus, disks, integrated_gpu,
    monitors, smbios,
};
use crate::hardware::nap::{Card, Nap};
use crate::hardware::psu::{Psu, Source, TIERS, loss_of_unknown};
use crate::hardware::radeon::{Radeon, RadeonWatts};
use crate::hardware::sources::{
    CpuEnergyMeter, CpuReading, DiskActivity, Hwinfo, HwinfoReading, Nvml,
};
use crate::hardware::usb::Ports;
use crate::json;
use crate::lang;
use crate::record::history::Energy;
use crate::record::trend::{Heat, Watts};
use crate::win::{Battery, CounterArray, SCREENS_OFF, Work, country};

use super::LOOK;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Part {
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
    pub(super) fn json(self) -> String {
        match self {
            Self::Measured(w, source) => format!(r#"[{w:.2},"meas",{}]"#, json::text(source)),
            Self::Estimated(r) => {
                format!(r#"[{:.2},"est",null,{:.2},{:.2}]"#, r.middle(), r.lo, r.hi)
            }
            Self::Unknown => r#"[null,"none",null]"#.into(),
        }
    }
}

pub(super) struct Reading {
    pub(super) cpu: Part,
    pub(super) cores: Vec<f64>,
    /// What the graphics inside the processor take of its watts, if they are measured.
    pub(super) graphics: Option<f64>,
    pub(super) gpus: Vec<Part>,
    /// Whether each card can be asked. Always, except in laptops.
    pub(super) naps: Vec<Card>,
    /// What the cards used on average since the last reading, less what they use at this instant.
    gpus_missed: f64,
    pub(super) ram: Part,
    pub(super) disks: Part,
    pub(super) fans: Part,
    /// The motherboard, and the screen where it is part of the PC.
    pub(super) board: Part,
    /// What feeds it, to know what it loses.
    pub(super) form: Form,
    /// Busy fraction of each disk, in the order of the inventory.
    pub(super) busy: Vec<Option<f64>>,
    pub(super) hwinfo: HwinfoReading,
    /// The ones that the user told about. They hang from the outlet and not from the supply.
    pub(super) monitors: Option<Range>,
    /// Only of a laptop.
    pub(super) battery: Option<Battery>,
}

impl Reading {
    /// The watts that the battery of a laptop gives and none of its parts explains, without what the
    /// regulators lose. None if some part has no figure, or if its screen is off.
    pub(super) fn unexplained(&self) -> Option<f64> {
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
    pub(super) fn measured(&self) -> f64 {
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
    pub(super) fn whole(&self, plug: Option<f64>) -> Option<f64> {
        plug.or_else(|| self.battery?.watts)
    }

    /// Everything the supply feeds. None if a part that can use a lot has no figure at all.
    pub(super) fn total(&self) -> Option<Range> {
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
    pub(super) fn groups(&self, total: Option<Range>, whole: Option<f64>) -> Watts {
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
    pub(super) fn brief(&self, now: u64, watts: f64, outlet: Option<Range>, heat: &Heat) -> String {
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

    /// `total`: everything the supply feeds, if it is known.
    pub(super) fn balance(
        &self,
        config: &Config,
        total: Option<Range>,
        plug: Option<f64>,
    ) -> Balance {
        let measured = self.measured();
        if let (Some(watts), None) = (self.battery.and_then(|b| b.watts), plug) {
            return Balance {
                rest: Some(Range::exact(watts).minus(Range::exact(measured))),
                ..Balance::default()
            };
        }
        // A supply that was chosen for another kind of PC says nothing about a charger.
        let psu = config.psu.as_ref().filter(|_| self.form == Form::Desktop);
        balance(measured, total, psu, self.form, plug, self.monitors)
    }

    /// What was used since the last reading, `seconds` ago.
    pub(super) fn energy(
        &self,
        seconds: f64,
        groups: &Watts,
        balance: &Balance,
        plug: Option<f64>,
    ) -> Energy {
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
pub(super) struct Balance {
    /// Heat in the supply.
    pub(super) loss: Option<Range>,
    /// How much of what it takes it delivers, from 0 to 1.
    pub(super) efficiency: Option<Range>,
    /// Estimated draw from the outlet, when no smart plug measures it.
    pub(super) outlet: Option<Range>,
    /// What the smart plug sees and no sensor explains, without the supply if its loss is known.
    pub(super) rest: Option<Range>,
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
            efficiency: loss.map(|w| Range::new(1.0 - w.hi / ac, 1.0 - w.lo / ac)),
            outlet: None,
            rest: Some(Range::exact(ac).minus(known)),
        };
    }
    let Some(total) = total else {
        return Balance::default();
    };
    let lost = |dc: Range| match psu {
        Some(psu) => psu.loss(dc),
        None if form == Form::Desktop => loss_of_unknown(dc),
        None => estimate::charger(dc),
    };
    let loss = lost(total);
    Balance {
        loss: Some(loss),
        efficiency: Some(efficiency(total, lost)),
        outlet: Some(total + loss + monitors.unwrap_or_default()),
        rest: None,
    }
}

/// From the worst to the best that it can be doing with a load that is somewhere in `total`. The ends
/// of `total` are not enough: at each one the supply can also be better or worse, and most of them do
/// their best in the middle.
fn efficiency(total: Range, lost: impl Fn(Range) -> Range) -> Range {
    const STEPS: u32 = 8;
    let at = |i: u32| {
        let along = f64::from(i) / f64::from(STEPS);
        let dc = (total.lo + (total.hi - total.lo) * along).max(0.1);
        let lost = lost(Range::exact(dc));
        Range::new(dc / (dc + lost.hi), dc / (dc + lost.lo))
    };
    (1..=STEPS).map(at).fold(at(0), |all, one| {
        Range::new(all.lo.min(one.lo), all.hi.max(one.hi))
    })
}

/// Raw OS handles inside, so it lives and dies on the sampler thread.
pub(super) struct Sensors {
    pub(super) cpu: Option<CpuEnergyMeter>,
    /// How much the processor works, for when nothing measures it, and what its name says.
    work: Work,
    usual_tdp: Option<Range>,
    pub(super) cores: Vec<Core>,
    /// The graphics inside the processor.
    pub(super) integrated: Option<Adapter>,
    pub(super) nvml: Option<Nvml>,
    radeon: Option<Radeon>,
    /// Dedicated cards NVML does not cover. A Radeon tells its watts, if its driver is there; the
    /// rest only report a share of their limit.
    other_gpus: Vec<Adapter>,
    /// Every card in the order of the page, as Windows sees it; None if it does not list it.
    pub(super) adapters: Vec<Option<Adapter>>,
    /// In a laptop, how each card is doing and what it used when it was last asked.
    pub(super) naps: Vec<(Nap, f64)>,
    lost: Lost,
    engines: Option<CounterArray>,
    disk_activity: Option<DiskActivity>,
    pub(super) hwinfo: Hwinfo,
    pub(super) smbios: Smbios,
    pub(super) disks: Vec<Disk>,
    /// Disk numbers seen by the counters, to notice when one is plugged in or removed.
    disk_numbers: Vec<u32>,
    pub(super) monitors: Vec<String>,
    usb: Ports,
    /// When the monitors and the USB ports were last looked at.
    looked_at: Option<Instant>,
}

/// Whether a card that used to answer no longer does.
#[derive(Default)]
pub(super) struct Lost {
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
    pub(super) fn open() -> Self {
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
            usb: Ports::default(),
            looked_at: None,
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

    /// What was learned in this PC: what the battery of a laptop told about its other parts, and what
    /// HWiNFO measured in the memory. The flag tells that the disks, the monitors, what is on the USB
    /// ports or the video cards changed and the page needs a new inventory.
    pub(super) fn read(
        &mut self,
        config: &Config,
        [learned, memory]: [Option<Range>; 2],
    ) -> (Reading, bool) {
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
        if self.looked_at.is_none_or(|at| at.elapsed() >= LOOK) {
            self.looked_at = Some(Instant::now());
            let now = monitors();
            changed |= now != self.monitors;
            self.monitors = now;
            changed |= self.usb.look();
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
        } else if let Some(usual) = memory {
            Part::Estimated(usual)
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
            // And what is on its USB ports. In a laptop it goes with the rest that it learns.
            let usb = (form != Form::Laptop).then(|| estimate::usb(self.usb.there.max_w));
            [strips, usb].into_iter().flatten().fold(own, Range::add)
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
    pub(super) fn records(
        &self,
        reading: &Reading,
        best: f64,
    ) -> Vec<(String, Option<f64>, Option<f64>)> {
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
    pub(super) fn meta(&self, config: &Config, edition: u32, newest: &Newest) -> String {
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
            r#"{{"version":{},"history":{edition},"lang":{},"cpu":{},"cores":{},"graphics":{},"tdp":{},"gpus":{},"cards":{},"gpu_needs_limit":{},"board":{},"form":{},"seems":{},"country":{},"ram":{},"disks":{},"monitors":{},"usb":[{},{:.2}],"tiers":{},"psu":{psu},"window":{window},"update":{},"config":{{{}}}}}"#,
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
            self.usb.there.count,
            self.usb.there.max_w,
            json::list(tiers),
            newest.json(),
            config.join(",")
        )
    }
}

/// Windows lists every card, including the ones NVML already measures. A card NVML does not
/// measure must stay on the list, or it would vanish without a word.
pub(super) fn not_covered<T>(
    mut all: Vec<T>,
    covered: &[String],
    name: impl Fn(&T) -> &str,
) -> Vec<T> {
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
    fn the_efficiency_covers_everything_that_it_can_be_doing() {
        let psu = Psu::find("be quiet!|Straight Power 12 1000W|1000|Pm", None).unwrap();
        // A PC at rest: 88.1 % at 100 W and 92.2 % at 200 W, half a point more or less.
        let of = |total| {
            balance(65.0, Some(total), Some(&psu), Form::Desktop, None, None)
                .efficiency
                .unwrap()
        };
        let rest = of(Range::new(88.0, 153.0));
        assert!((0.86..0.87).contains(&rest.lo) && (0.91..0.92).contains(&rest.hi));
        let exact = of(Range::exact(100.0));
        assert!((exact.lo - 0.876).abs() < 1e-9 && (exact.hi - 0.886).abs() < 1e-9);
        // It does its best at 500 W, which none of the ends is.
        assert!(of(Range::new(200.0, 1000.0)).hi > of(Range::exact(1000.0)).hi + 0.01);
        let plug = balance(65.0, None, Some(&psu), Form::Desktop, Some(113.5), None);
        let (own, loss) = (plug.efficiency.unwrap(), plug.loss.unwrap());
        assert!((own.lo - (113.5 - loss.hi) / 113.5).abs() < 1e-9 && own.lo < own.hi);
        for form in [Form::Desktop, Form::Laptop] {
            let any = balance(0.0, Some(Range::new(0.0, 90.0)), None, form, None, None);
            let any = any.efficiency.unwrap();
            assert!(any.lo >= 0.0 && any.lo < any.hi && any.hi < 1.0, "{any:?}");
        }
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
