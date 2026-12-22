//! Energy that survives restarts: one short line appended every few minutes, added up per hour in
//! memory. Days and months are grouped by the page, which knows the calendar and the prices.
//!
//! A line is `time,watt-hours,seconds,cpu,gpu,ram,rest,known,least,most,alone,wasted,cpu_c,gpu_c`:
//! - The four parts are average watts and the last two are average degrees.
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
use std::path::PathBuf;

use crate::estimate::Range;
use crate::json;
use crate::trend::{DAY, Heat, Slice, Trend, Watts};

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

/// What an hour adds to its energy, or a while that is still being added up.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Hour {
    energy: Energy,
    /// Seconds that the PC was on.
    on: f64,
    /// Of those, the ones with nobody using it, and the watt-hours measured meanwhile.
    alone: f64,
    wasted: f64,
}

impl AddAssign for Hour {
    fn add_assign(&mut self, other: Self) {
        self.energy += other.energy;
        self.on += other.on;
        self.alone += other.alone;
        self.wasted += other.wasted;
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
    /// The watts and the degrees of what is pending.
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
                let from = line.time - line.hour.on as u64;
                history.trend.fill(from, line.time, &line.watts, &line.heat);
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
        };
        self.count(now, hour);
        self.pending += hour;
        self.slice.add(seconds, watts, heat);
        self.trend.add(now, seconds, watts, heat);
        let due = now.saturating_sub(self.last_flush) >= FLUSH_SECONDS;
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
        if self.pending.energy.measured <= 0.0 {
            return;
        }
        let line = Line {
            time: now,
            hour: self.pending,
            watts: slice.average(),
            heat: slice.heat(),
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

    /// Everything since the first day.
    pub fn total(&self) -> Energy {
        self.total
    }

    /// `[hour, measured, known, least, most, cpu, gpu, ram, rest, on, alone, wasted]`: `on` and
    /// `alone` are seconds, and the others watt-hours.
    fn row(t: u64, hour: &Hour) -> String {
        let Hour { on, alone, .. } = hour;
        let energy = hour.energy.text(2);
        format!("[{t},{energy},{on:.0},{alone:.0},{:.2}]", hour.wasted)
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

struct Line {
    time: u64,
    hour: Hour,
    watts: Watts,
    heat: Heat,
}

impl Line {
    fn text(&self) -> String {
        let Hour { energy, on, .. } = self.hour;
        let number = |value: Option<f64>, decimals: usize| {
            value.map_or(String::new(), |v| format!("{v:.decimals$}"))
        };
        let known = |value: f64| (energy.known > 0.0).then_some(value);
        let alone = |value: f64| (self.hour.alone > 0.0).then_some(value);
        let mut fields = vec![self.time.to_string(), format!("{:.4}", energy.measured)];
        fields.push(format!("{on:.0}"));
        fields.extend(self.watts.map(|w| number(w, 1)));
        let Range { lo, hi } = energy.outlet;
        fields.extend([energy.known, lo, hi].map(|wh| number(known(wh), 2)));
        fields.push(number(alone(self.hour.alone), 0));
        fields.push(number(alone(self.hour.wasted), 2));
        fields.extend(self.heat.map(|c| number(c, 0)));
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
        let hour = Hour {
            energy,
            on,
            alone: alone.min(on),
            wasted: wasted.min(measured),
        };
        Some(Self {
            time,
            hour,
            watts,
            heat: std::array::from_fn(|_| next()),
        })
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
            "1800000000,12.5000,300,48.0,120.0,,24.0,,,,,,61",
            "1800000000,12.5000,300,48.0,120.0,,24.0,12.50,15.00,18.25,300,12.50,61,55",
        ] {
            assert_eq!(Line::parse(text).unwrap().text(), text);
        }
        let hour = Line::parse("1800000000,12.5,300,,,,,,,,900,50")
            .unwrap()
            .hour;
        assert_eq!((hour.alone, hour.wasted), (300.0, 12.5)); // never more than the whole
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
        let latest = format!("[{next},1.25,0.00,0.00,0.00,0.22,0.00,0.01,0.11,20,10,1.00]");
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
