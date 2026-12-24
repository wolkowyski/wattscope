//! Energy that survives restarts: one short line appended every few minutes, added up per hour in
//! memory. Days and months are grouped by the page, which knows the calendar and the prices.
//!
//! A line is `time,watt-hours,seconds,cpu,gpu,ram,rest,known,least,most,alone,wasted,cpu_c,gpu_c,
//! cpu_top,gpu_top`:
//! - The four parts are average watts. The last four are the average and the highest degrees.
//! - `known`, `least` and `most` are watt-hours: what was measured while there was also an estimate
//!   of the outlet, and that estimate.
//! - `alone` are the seconds that the PC was on with nobody using it, and `wasted` the watt-hours
//!   measured meanwhile.
//!
//! What has no figure is blank, and the blanks at the end are left out. Older versions wrote only
//! the first ones.

use std::collections::BTreeMap;
use std::io::Write;
use std::ops::AddAssign;
use std::path::{Path, PathBuf};

use crate::config::Tariff;
use crate::hardware::estimate::Range;
use crate::json;
use crate::record::trend::{DAY, Heat, Slice, Trend, Watts};
use crate::win::local_hour;

pub const FILE: &str = "history.csv";
/// A crash loses at most this much; more often would only add disk activity.
const FLUSH_SECONDS: u64 = 300;
const HOUR: u64 = 3600;

/// Watt-hours of a while. What is measured and what is estimated never mix.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Energy {
    /// What the smart plug measured, or without one, the sum of the sensors.
    pub measured: f64,
    /// The share of `measured` that has an estimate of the outlet beside it.
    pub known: f64,
    /// The outlet meanwhile. With a smart plug both ends are the measured one.
    pub outlet: Range,
    /// CPU, video cards, RAM and the rest.
    pub groups: [f64; 4],
}

impl AddAssign for Energy {
    fn add_assign(&mut self, other: Self) {
        self.measured += other.measured;
        self.known += other.known;
        self.outlet = self.outlet + other.outlet;
        for (all, more) in self.groups.iter_mut().zip(other.groups) {
            *all += more;
        }
    }
}

impl Energy {
    /// What `watts` used during that time.
    pub fn of(seconds: f64, measured: f64, outlet: Option<Range>, groups: &Watts) -> Self {
        let hours = seconds / HOUR as f64;
        Self {
            measured: measured * hours,
            known: outlet.map_or(0.0, |_| measured * hours),
            outlet: outlet.unwrap_or_default() * hours,
            groups: groups.map(|w| w.unwrap_or(0.0) * hours),
        }
    }

    pub fn since(self, before: Self) -> Self {
        let less = |now: f64, then: f64| (now - then).max(0.0);
        let [now, then] = [self.outlet, before.outlet];
        Self {
            measured: less(self.measured, before.measured),
            known: less(self.known, before.known),
            outlet: Range::new(less(now.lo, then.lo), less(now.hi, then.hi)),
            groups: std::array::from_fn(|i| less(self.groups[i], before.groups[i])),
        }
    }

    /// `measured,known,least,most,cpu,gpu,ram,rest`
    pub fn text(&self, decimals: usize) -> String {
        let Range { lo, hi } = self.outlet;
        let all = [self.measured, self.known, lo, hi];
        let all = all.iter().chain(&self.groups);
        let all: Vec<String> = all.map(|wh| format!("{wh:.decimals$}")).collect();
        all.join(",")
    }

    pub fn parse<'a>(mut fields: impl Iterator<Item = &'a str>) -> Option<Self> {
        let mut next = || positive(fields.next()?);
        Some(Self {
            measured: next()?,
            known: next()?,
            outlet: Range::new(next()?, next()?),
            groups: [next()?, next()?, next()?, next()?],
        })
    }
}

/// How hot a part was.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Warmth {
    /// Degrees by the seconds that they lasted, and those seconds.
    sum: f64,
    seconds: f64,
    highest: f64,
}

impl Warmth {
    fn of(celsius: Option<f64>, seconds: f64) -> Self {
        celsius.map_or(Self::default(), |c| Self {
            sum: c * seconds,
            seconds,
            highest: c,
        })
    }

    fn average(&self) -> Option<f64> {
        (self.seconds > 0.0).then(|| self.sum / self.seconds)
    }

    fn highest(&self) -> Option<f64> {
        (self.seconds > 0.0).then_some(self.highest)
    }
}

impl AddAssign for Warmth {
    fn add_assign(&mut self, other: Self) {
        self.sum += other.sum;
        self.seconds += other.seconds;
        self.highest = self.highest.max(other.highest);
    }
}

/// What an hour adds to its energy, or a while that is still being added up.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Hour {
    energy: Energy,
    /// Seconds that the PC was on.
    on: f64,
    /// Of those, the ones with nobody using it, and the watt-hours measured meanwhile.
    alone: f64,
    wasted: f64,
    /// The processor and the hottest video card.
    warmth: [Warmth; 2],
}

impl AddAssign for Hour {
    fn add_assign(&mut self, other: Self) {
        self.energy += other.energy;
        self.on += other.on;
        self.alone += other.alone;
        self.wasted += other.wasted;
        for (all, more) in self.warmth.iter_mut().zip(other.warmth) {
            *all += more;
        }
    }
}

impl Hour {
    /// The part of a line when nobody was using the PC.
    fn unused(&self) -> Self {
        let time = self.alone / self.on;
        // Nobody using it, it takes less than the rest of those minutes.
        let measured = self.energy.measured;
        let share = if measured > 0.0 {
            self.wasted / measured
        } else {
            time
        };
        let Energy {
            known,
            outlet,
            groups,
            ..
        } = self.energy;
        Self {
            energy: Energy {
                measured: self.wasted,
                known: known * share,
                outlet: outlet * share,
                groups: groups.map(|wh| wh * share),
            },
            on: self.alone,
            alone: self.alone,
            wasted: self.wasted,
            warmth: self.warmth,
        }
    }
}

fn positive(text: &str) -> Option<f64> {
    let number: f64 = text.parse().ok()?;
    (number.is_finite() && number >= 0.0).then_some(number)
}

pub struct History {
    path: PathBuf,
    /// By hour (Unix time of its start), including what is not on disk yet.
    hours: BTreeMap<u64, Hour>,
    total: Energy,
    /// Where the hours of this time zone begin: in some they are half an hour apart from the rest.
    skew: u64,
    pending: Hour,
    /// The watts of what is pending.
    slice: Slice,
    trend: Trend,
    last_flush: u64,
    last_add: u64,
}

impl History {
    /// `skew`: how many seconds the clocks of this time zone are past the ones of a whole hour.
    pub fn load(dir: PathBuf, now: u64, skew: u64) -> Self {
        let mut history = Self {
            path: dir.join(FILE),
            hours: BTreeMap::new(),
            total: Energy::default(),
            skew,
            pending: Hour::default(),
            slice: Slice::default(),
            trend: Trend::default(),
            last_flush: now,
            last_add: now,
        };
        // A line cut short by a power loss is skipped, the rest still counts.
        let text = std::fs::read_to_string(&history.path).unwrap_or_default();
        for line in text.lines().filter_map(Line::parse) {
            history.count(line.time, line.hour);
            if line.time + DAY >= now && line.time <= now {
                let heat = line.hour.warmth.map(|w| w.average());
                history
                    .trend
                    .fill(line.start(), line.time, &line.watts, &heat);
            }
        }
        history
    }

    /// Whether a line of its file can be read.
    pub fn is_line(text: &str) -> bool {
        Line::parse(text).is_some()
    }

    fn hour(&self, t: u64) -> u64 {
        t - (t + self.skew) % HOUR
    }

    fn count(&mut self, t: u64, hour: Hour) {
        *self.hours.entry(self.hour(t)).or_default() += hour;
        self.total += hour.energy;
    }

    /// What was used during the last `seconds`, and the watts and degrees to draw for them. `alone`:
    /// nobody was using the PC. Tells whether it was a moment to save.
    pub fn add(
        &mut self,
        now: u64,
        seconds: f64,
        energy: Energy,
        watts: &Watts,
        heat: &Heat,
        alone: bool,
    ) -> bool {
        if self.hour(now) != self.hour(self.last_add) {
            self.flush(self.last_add); // a saved line never mixes two hours
        }
        self.last_add = now;
        let hour = Hour {
            energy,
            on: seconds,
            alone: if alone { seconds } else { 0.0 },
            wasted: if alone { energy.measured } else { 0.0 },
            warmth: heat.map(|celsius| Warmth::of(celsius, seconds)),
        };
        self.count(now, hour);
        self.pending += hour;
        self.slice.add(seconds, watts, heat);
        self.trend.add(now, seconds, watts, heat);
        // Either way: when the clock is put back, it would wait until then.
        let due = now.abs_diff(self.last_flush) >= FLUSH_SECONDS;
        if due {
            self.flush(now);
        }
        due
    }

    /// Saves what is pending. Also called when the program is closing.
    pub fn flush(&mut self, now: u64) {
        self.last_flush = now;
        // The chart keeps its own detail while the program runs, so a failed line only loses its
        // averages: the rest is retried on the next flush.
        let slice = std::mem::take(&mut self.slice);
        // A PC without a single meter only has the estimate.
        if self.pending.energy.measured <= 0.0 && self.pending.energy.outlet.hi <= 0.0 {
            return;
        }
        let line = Line {
            time: now,
            hour: self.pending,
            watts: slice.average(),
        };
        let saved = self
            .path
            .parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|()| {
                let mut file = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&self.path)?;
                // The line break goes first so a line cut short never swallows the next one.
                write!(file, "\n{}", line.text())
            });
        if saved.is_ok() {
            self.pending = Hour::default();
        }
    }

    /// What is not on the disk yet.
    pub fn pending(&self) -> Line {
        Line {
            time: self.last_add,
            hour: self.pending,
            watts: Watts::default(),
        }
    }

    /// Everything since the first day.
    pub fn total(&self) -> Energy {
        self.total
    }

    /// `[hour, measured, known, least, most, cpu, gpu, ram, rest, on, alone, wasted]`, and then the
    /// average degrees, for how many seconds they were known and the highest ones, of the CPU and
    /// of the video card. `on` and `alone` are seconds too, and the others watt-hours.
    fn row(t: u64, hour: &Hour) -> String {
        let Hour { on, alone, .. } = hour;
        let energy = hour.energy.text(2);
        let warmth = hour.warmth.map(|w| {
            let (average, highest) = (json::number(w.average(), 1), json::number(w.highest(), 0));
            format!("{average},{:.0},{highest}", w.seconds)
        });
        let [cpu, gpu] = warmth;
        let wasted = hour.wasted;
        format!("[{t},{energy},{on:.0},{alone:.0},{wasted:.2},{cpu},{gpu}]")
    }

    /// The hours of the last month that say something about how this PC usually is.
    fn recent(&self, now: u64) -> impl Iterator<Item = (&u64, &Hour)> {
        self.hours.range(now.saturating_sub(30 * DAY)..)
    }

    /// The least that the processor and the video cards have used, in watts, during an hour of the
    /// last month. An hour that began a while ago is enough on the first day.
    pub fn quietest(&self, now: u64) -> [Option<f64>; 2] {
        const ENOUGH: f64 = 900.0;
        std::array::from_fn(|i| {
            let hours = self.recent(now).filter(|(_, hour)| hour.on >= ENOUGH);
            let watts = hours.map(|(_, hour)| hour.energy.groups[i] / hour.on * HOUR as f64);
            watts.filter(|w| *w > 0.0).reduce(f64::min)
        })
    }

    /// The watts that are normal with nobody using the PC: the middle of the ones of the last month,
    /// when there are a few to compare. The latest hours are the ones to judge, so they do not count.
    pub fn usual_alone(&self, now: u64) -> Option<f64> {
        const ENOUGH: f64 = 600.0;
        const FEW: usize = 5;
        let hours = self.recent(now).filter(|(t, _)| **t + DAY / 2 < now);
        let hours = hours.filter(|(_, hour)| hour.alone >= ENOUGH);
        let watts = hours.map(|(_, hour)| hour.wasted / hour.alone * HOUR as f64);
        let mut watts: Vec<f64> = watts.collect();
        watts.sort_by(f64::total_cmp);
        (watts.len() >= FEW).then(|| watts[watts.len() / 2])
    }

    /// The watt-hours of the outlet since a moment and what they cost, at the price of each time:
    /// `prices` tells until when each one was valid. Without an estimate, what was measured counts.
    pub fn spent(&self, since: u64, prices: &[(u64, Tariff)]) -> [Range; 2] {
        self.spent_between(since, u64::MAX, prices)
    }

    /// The same until another moment, which does not count.
    pub fn spent_between(&self, from: u64, to: u64, prices: &[(u64, Tariff)]) -> [Range; 2] {
        let hours = self.hours.range(from..to);
        let each = hours.map(|(t, Hour { energy, .. })| {
            let used = energy.outlet + Range::exact(energy.measured - energy.known);
            let tariff = prices.iter().find(|(until, _)| t < until);
            let price = tariff.map_or(0.0, |(_, tariff)| match tariff.is_flat() {
                true => tariff.usual,
                false => tariff.at(local_hour(*t)),
            });
            [used, used * (price / 1000.0)]
        });
        each.fold([Range::default(); 2], |[a, b], [c, d]| [a + c, b + d])
    }

    /// The start of the first hour that it knows.
    pub fn first(&self) -> Option<u64> {
        self.hours.first_key_value().map(|(t, _)| *t)
    }

    /// Seconds that the PC was on between two moments, and the ones with nobody using it.
    pub fn time_on(&self, from: u64, to: u64) -> [f64; 2] {
        let hours = self.hours.range(from..to);
        hours.fold([0.0; 2], |[on, alone], (_, hour)| {
            [on + hour.on, alone + hour.alone]
        })
    }

    /// The hours from the one of `since` on.
    pub fn json(&self, since: u64) -> String {
        let hours = self.hours.range(self.hour(since)..);
        json::list(hours.map(|(t, hour)| Self::row(*t, hour)))
    }

    /// The hour that is still being added up.
    pub fn latest_json(&self) -> String {
        let latest = self.hours.last_key_value();
        latest.map_or("null".into(), |(t, hour)| Self::row(*t, hour))
    }

    pub fn trend_json(&self, now: u64, span: u64) -> String {
        self.trend.json(now, span)
    }
}

/// The lines of the file that end between two moments, in order, and `pending` after them. The file
/// is read again because only the hours stay in memory: it is asked for once in a while.
fn lines(dir: &Path, from: u64, to: u64, pending: Line) -> Vec<Line> {
    let text = std::fs::read_to_string(dir.join(FILE)).unwrap_or_default();
    let within = |line: &Line| line.hour.on > 0.0 && line.time > from && line.time <= to;
    let mut all: Vec<Line> = text
        .lines()
        .filter_map(Line::parse)
        .filter(within)
        .collect();
    all.sort_by_key(|line| line.time); // the clock may have been put back
    // It can have been saved a moment ago, while the file was being read.
    let newer = all.last().is_none_or(|last| last.time < pending.time);
    all.extend(Some(pending).filter(|line| newer && within(line)));
    all
}

/// Every few minutes between two moments: rows like the ones of the hours, each one with the moment
/// when it begins.
pub fn detail(dir: &Path, from: u64, to: u64, pending: Line) -> String {
    let lines = lines(dir, from, to, pending);
    json::list(
        lines
            .iter()
            .map(|line| History::row(line.start(), &line.hour)),
    )
}

/// Each time that the PC was left on with nobody using it, since a moment: its hours, with a row
/// like the others for each one that has only that time.
pub fn unused(dir: &Path, since: u64, skew: u64, pending: Line) -> String {
    let mut times: Vec<BTreeMap<u64, (u64, Hour)>> = Vec::new();
    let mut end = 0; // of the latest one, if it may go on
    for line in lines(dir, since, u64::MAX, pending) {
        if line.hour.alone <= 0.0 {
            end = 0;
            continue;
        }
        let mut start = line.start();
        if end == 0 || start > end + FLUSH_SECONDS {
            times.push(BTreeMap::new());
            start = line.time - line.hour.alone as u64; // somebody was there until then
        }
        end = line.time;
        if let Some(hours) = times.last_mut() {
            let hour = hours.entry(start - (start + skew) % HOUR);
            hour.or_insert((start, Hour::default())).1 += line.hour.unused();
        }
    }
    let rows = |hours: &BTreeMap<_, (u64, Hour)>| {
        json::list(
            hours
                .values()
                .map(|(start, hour)| History::row(*start, hour)),
        )
    };
    json::list(times.iter().map(rows))
}

#[derive(Clone, Copy)]
pub struct Line {
    time: u64,
    hour: Hour,
    watts: Watts,
}

impl Line {
    /// It says when it ends.
    fn start(&self) -> u64 {
        self.time.saturating_sub(self.hour.on as u64)
    }

    fn text(&self) -> String {
        let Hour { energy, on, .. } = self.hour;
        let number = |value: Option<f64>, decimals: usize| {
            value.map_or(String::new(), |v| format!("{v:.decimals$}"))
        };
        let known = |value: f64| (energy.outlet.hi > 0.0).then_some(value);
        let alone = |value: f64| (self.hour.alone > 0.0).then_some(value);
        let mut fields = vec![self.time.to_string(), format!("{:.4}", energy.measured)];
        fields.push(format!("{on:.0}"));
        fields.extend(self.watts.map(|w| number(w, 1)));
        let Range { lo, hi } = energy.outlet;
        fields.extend([energy.known, lo, hi].map(|wh| number(known(wh), 2)));
        fields.push(number(alone(self.hour.alone), 0));
        fields.push(number(alone(self.hour.wasted), 2));
        fields.extend(self.hour.warmth.map(|w| number(w.average(), 0)));
        fields.extend(self.hour.warmth.map(|w| number(w.highest(), 0)));
        fields.join(",").trim_end_matches(',').into()
    }

    fn parse(line: &str) -> Option<Self> {
        let mut fields = line.split(',');
        let time: u64 = fields.next()?.parse().ok()?;
        let measured = positive(fields.next()?)?;
        let mut next = || fields.next().and_then(positive);
        let on = next().unwrap_or(0.0);
        let on = on.min((2 * FLUSH_SECONDS).min(time) as f64);
        let watts = std::array::from_fn(|_| next());
        let mut energy = Energy::of(on, 0.0, None, &watts);
        energy.measured = measured;
        if let [Some(known), Some(lo), Some(hi)] = std::array::from_fn(|_| next()) {
            (energy.known, energy.outlet) = (known.min(measured), Range::new(lo, hi));
        }
        let [alone, wasted] = std::array::from_fn(|_| next().unwrap_or(0.0));
        let average: Heat = std::array::from_fn(|_| next());
        let mut warmth = average.map(|celsius| Warmth::of(celsius, on));
        for each in &mut warmth {
            each.highest = next().unwrap_or(0.0).max(each.highest);
        }
        let hour = Hour {
            energy,
            on,
            alone: alone.min(on),
            wasted: wasted.min(measured),
            warmth,
        };
        Some(Self { time, hour, watts })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_800_000_000; // exact start of an hour
    const WATTS: Watts = [Some(40.0), None, Some(2.0), Some(20.0)];
    const HEAT: Heat = [Some(60.0), None];

    fn used(measured: f64, outlet: Option<Range>) -> Energy {
        Energy::of(3600.0, measured, outlet, &[None; 4])
    }

    #[test]
    fn lines_from_older_versions_still_count() {
        let old = Line::parse("1800000000,12.5000").unwrap();
        assert_eq!((old.time, old.hour.on), (START, 0.0));
        assert_eq!((old.hour.energy, old.watts), (used(12.5, None), [None; 4]));
        let line = Line::parse("1800000000,12.5,300,48.0,120.0,,24.0").unwrap();
        assert_eq!(line.hour.energy.known, 0.0);
        assert_eq!(line.hour.energy.groups, [4.0, 10.0, 0.0, 2.0]);
        assert!(Line::parse("18000").is_none() && Line::parse("1,-3").is_none());
    }

    #[test]
    fn a_line_says_the_same_after_reading_it() {
        for text in [
            "1800000000,12.5000,300,48.0,120.0,,24.0",
            "1800000000,12.5000,300,48.0,120.0,,24.0,12.50,15.00,18.25",
            "1800000000,12.5000,300,48.0,120.0,,24.0,,,,120,5.00",
            "1800000000,12.5000,300,48.0,120.0,,24.0,,,,,,61,,70",
            "1800000000,12.5000,300,48.0,120.0,,24.0,12.50,15.00,18.25,300,12.50,61,55,70,58",
        ] {
            assert_eq!(Line::parse(text).unwrap().text(), text);
        }
        let hour = Line::parse("1800000000,12.5,300,,,,,,,,900,50")
            .unwrap()
            .hour;
        assert_eq!((hour.alone, hour.wasted), (300.0, 12.5)); // never more than the whole
        // The first days only the average was kept.
        let hour = Line::parse("1800000000,12.5,300,,,,,,,,,,61,55")
            .unwrap()
            .hour;
        assert_eq!(hour.warmth.map(|w| w.highest()), [Some(61.0), Some(55.0)]);
    }

    #[test]
    fn a_pc_without_meters_keeps_its_estimate() {
        let dir = std::env::temp_dir().join(format!("wattscope-blind-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut h = History::load(dir.clone(), START, 0);
        h.add(
            START + 300,
            300.0,
            used(0.0, Some(Range::new(3.0, 9.0))),
            &WATTS,
            &HEAT,
            false,
        );
        let total = History::load(dir.clone(), START + 400, 0).total();
        assert_eq!((total.measured, total.outlet), (0.0, Range::new(3.0, 9.0)));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn energy_survives_a_restart_and_a_damaged_line() {
        let dir = std::env::temp_dir().join(format!("wattscope-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        let mut h = History::load(dir.clone(), START, 0);
        let add = |h: &mut History, after, seconds, wh, outlet| {
            let (energy, alone) = (used(wh, outlet), after == 3950);
            h.add(START + after, seconds, energy, &WATTS, &HEAT, alone);
        };
        add(&mut h, 10, 10.0, 1.5, None);
        assert!(
            !dir.exists(),
            "nothing is written before the flush interval"
        );
        add(&mut h, 300, 290.0, 2.0, Some(Range::new(3.0, 4.0)));
        add(&mut h, 310, 10.0, 0.5, None);
        add(&mut h, 3600, 10.0, 0.25, None); // a new hour saves what was left of the previous one
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(dir.join(FILE))
            .unwrap();
        write!(file, "\n18000").unwrap();
        add(&mut h, 3950, 10.0, 1.0, None);

        let h = History::load(dir.clone(), START + 4000, 0);
        let total = h.total();
        assert_eq!((total.measured, total.known), (5.25, 2.0));
        assert_eq!(total.outlet, Range::new(3.0, 4.0));
        let next = START + 3600;
        let latest = format!(
            "[{next},1.25,0.00,0.00,0.00,0.22,0.00,0.01,0.11,20,10,1.00,60.0,20,60,null,0,null]"
        );
        assert_eq!(h.latest_json(), latest);
        assert_eq!(h.json(next + 60), format!("[{latest}]"));
        assert!(
            h.json(0)
                .starts_with(&format!("[[{START},4.00,2.00,3.00,4.00,"))
        );
        // The chart comes back too, with the average of each line.
        let trend = h.trend_json(START + 4000, DAY);
        assert!(
            trend.contains(&format!("[{START},40.0,null,2.0,20.0,62.0,62.0,60,null]")),
            "{trend}"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_day_is_told_every_few_minutes_with_what_is_not_saved_yet() {
        let dir = std::env::temp_dir().join(format!("wattscope-day-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let line =
            |after: u64, more: &str| format!("{},10,300,,60,,20,10,15,20{more}\n", START + after);
        // Yesterday, a moment without its time, two in a row, and one that the clock put back.
        let text = line(0, "") + "1800000100,3\n" + &line(600, ",,,50") + &line(300, "");
        std::fs::write(dir.join(FILE), text).unwrap();
        let pending = |after: u64| Line {
            time: START + after,
            ..Line::parse("1800000000,2,60").unwrap()
        };
        let starts = |json: String| -> Vec<u64> {
            let rows = json.trim_matches(['[', ']']).split("],[");
            rows.filter_map(|row| row.split(',').next()?.parse().ok())
                .collect()
        };
        let day = |to: u64, after: u64| starts(detail(&dir, START, START + to, pending(after)));
        assert_eq!(day(3600, 660), [START, START + 300, START + 600]);
        assert_eq!(day(3600, 600), [START, START + 300]); // saved while it was read
        assert_eq!(day(300, 660), [START]);
        let json = detail(&dir, START + 300, START + 600, pending(600));
        assert!(
            json.starts_with(&format!(
                "[[{},10.00,10.00,15.00,20.00,0.00,5.00,0.00,1.67,300,",
                START + 300
            )),
            "{json}"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn each_time_that_it_was_left_on_is_told_apart() {
        let dir = std::env::temp_dir().join(format!("wattscope-left-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let line =
            |i: u64, alone: &str| format!("{},10,300,,60,,20,10,15,20{alone}\n", START + 300 * i);
        let all = [
            line(1, ""),
            line(2, ",60,1"), // somebody left four minutes before its end
            line(3, ",300,10"),
            line(4, ""),
            line(13, ",300,10"), // in the next hour
            line(24, ",300,10"),
            line(25, ",300,10"), // and this one goes on in another one
        ];
        std::fs::write(dir.join(FILE), all.concat()).unwrap();
        let none = Line::parse("1,2").unwrap();
        let json = unused(&dir, START, 0, none);
        let row = |i: u64, wh: [&str; 6], on: u64| {
            let [measured, least, most, gpu, rest, wasted] = wh;
            let start = START + 300 * i - on;
            format!(
                "[{start},{measured},{measured},{least},{most},0.00,{gpu},0.00,{rest},{on},{on},{wasted},null,0,null,null,0,null]"
            )
        };
        let whole = ["10.00", "15.00", "20.00", "5.00", "1.67", "10.00"];
        let first = format!(
            "[{},11.00,11.00,16.50,22.00,0.00,5.50,0.00,1.83,360,360,11.00,",
            START + 540
        );
        assert!(json.starts_with(&format!("[[{first}")), "{json}");
        assert!(
            json.contains(&format!(
                "[{},{}]",
                row(24, whole, 300),
                row(25, whole, 300)
            )),
            "{json}"
        );
        assert_eq!(json.matches("]],").count() + 1, 3, "{json}");
        assert_eq!(unused(&dir, START + 9000, 0, none), "[]");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_month_tells_what_is_usual() {
        let mut h = History::load(PathBuf::new(), START, 0);
        let now = START + 40 * HOUR;
        assert_eq!((h.quietest(now), h.usual_alone(now)), ([None; 2], None));
        for i in 0..20u64 {
            let cpu = 40.0 + i as f64;
            let groups = [Some(cpu), None, None, Some(20.0)];
            let hour = Hour {
                energy: Energy::of(
                    3600.0,
                    cpu,
                    Some(Range::new(cpu + 20.0, cpu + 40.0)),
                    &groups,
                ),
                on: 3600.0,
                alone: if i % 2 == 0 { 1800.0 } else { 0.0 },
                wasted: if i % 2 == 0 { cpu / 2.0 } else { 0.0 },
                ..Hour::default()
            };
            h.count(START + i * HOUR, hour);
        }
        // A moment that was on is not an hour.
        let moment = Hour {
            energy: Energy::of(60.0, 1.0, None, &[Some(1.0); 4]),
            on: 60.0,
            ..Hour::default()
        };
        h.count(START + 21 * HOUR, moment);
        assert_eq!(h.quietest(now), [Some(40.0), None]);
        assert_eq!(h.usual_alone(now), Some(50.0)); // 40, 42... 58
        assert_eq!(h.usual_alone(START + 20 * HOUR), None); // only four of them are far enough
        // The two first hours, 70 and 71 Wh, at another price.
        let flat = |usual| Tariff {
            usual,
            ..Tariff::default()
        };
        let prices = [(START + 2 * HOUR, flat(100.0)), (u64::MAX, flat(1000.0))];
        let mut some = History::load(PathBuf::new(), START, 0);
        for (t, hour) in h.hours.range(..START + 3 * HOUR) {
            some.count(*t, *hour);
        }
        assert!((some.spent(START, &prices)[1].middle() - (7.0 + 7.1 + 72.0)).abs() < 1e-9);
        assert!((some.spent(START + HOUR, &prices)[1].middle() - (7.1 + 72.0)).abs() < 1e-9);
    }

    #[test]
    fn hours_follow_the_clocks_of_the_time_zone() {
        // In India it is half past when a whole hour begins in Greenwich.
        let mut h = History::load(PathBuf::new(), START, 1800);
        for after in [0, 1799, 1800] {
            let hour = Hour {
                energy: used(1.0, None),
                ..Hour::default()
            };
            h.count(START + after, hour);
        }
        let hours = h.hours.iter().map(|(t, h)| (*t, h.energy.measured));
        let hours: Vec<_> = hours.collect();
        assert_eq!(hours, [(START - 1800, 2.0), (START + 1800, 1.0)]);
    }
}
