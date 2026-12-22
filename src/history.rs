//! Energy that survives restarts: one short line appended every few minutes, added up per hour in
//! memory. Days and months are grouped by the page, which knows the local time zone.
//!
//! A line is `time,watt-hours,seconds,cpu,gpu,ram,rest`: the last four are average watts for the
//! chart, blank without a figure. Lines from version 0.3 and earlier end at the watt-hours.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::PathBuf;

use crate::json;
use crate::trend::{DAY, Slice, Trend, Watts};

pub const FILE: &str = "history.csv";
/// A crash loses at most this much; more often would only add disk activity.
const FLUSH_SECONDS: u64 = 300;

pub struct History {
    path: PathBuf,
    /// Measured watt-hours by hour (Unix time of its start), including what is not on disk yet.
    hours: BTreeMap<u64, f64>,
    pending_wh: f64,
    pending: Slice,
    pending_seconds: f64,
    trend: Trend,
    last_flush: u64,
    last_add: u64,
}

impl History {
    pub fn load(dir: PathBuf, now: u64) -> Self {
        let path = dir.join(FILE);
        let mut hours = BTreeMap::new();
        let mut trend = Trend::default();
        // A line cut short by a power loss is skipped, the rest still counts.
        for line in std::fs::read_to_string(&path).unwrap_or_default().lines() {
            let Some(line) = Line::parse(line) else {
                continue;
            };
            *hours.entry(hour(line.time)).or_insert(0.0) += line.wh;
            if line.time + DAY >= now && line.time <= now {
                trend.fill(line.time - line.seconds, line.time, &line.watts);
            }
        }
        Self {
            path,
            hours,
            pending_wh: 0.0,
            pending: Slice::default(),
            pending_seconds: 0.0,
            trend,
            last_flush: now,
            last_add: now,
        }
    }

    /// Energy that was measured during the last `seconds`, and the watts to draw for them.
    pub fn add(&mut self, now: u64, seconds: f64, wh: f64, watts: &Watts) {
        if hour(now) != hour(self.last_add) {
            self.flush(self.last_add); // a saved line never mixes two hours
        }
        self.last_add = now;
        *self.hours.entry(hour(now)).or_insert(0.0) += wh;
        self.pending_wh += wh;
        self.pending.add(seconds, watts);
        self.pending_seconds += seconds;
        self.trend.add(now, seconds, watts);
        if now.saturating_sub(self.last_flush) >= FLUSH_SECONDS {
            self.flush(now);
        }
    }

    /// Saves what is pending. Also called when the program is closing.
    pub fn flush(&mut self, now: u64) {
        self.last_flush = now;
        let watts = self.pending.average().map(json_or_blank).join(",");
        let seconds = self.pending_seconds.round();
        // The chart keeps its own detail while the program runs, so a failed line only loses its
        // averages: the energy is retried on the next flush.
        (self.pending, self.pending_seconds) = (Slice::default(), 0.0);
        if self.pending_wh <= 0.0 {
            return;
        }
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
                write!(file, "\n{now},{:.4},{seconds},{watts}", self.pending_wh)
            });
        if saved.is_ok() {
            self.pending_wh = 0.0;
        }
    }

    pub fn total_wh(&self) -> f64 {
        self.hours.values().sum()
    }

    /// `[[hour, wh], ...]` from `since` on.
    pub fn json(&self, since: u64) -> String {
        let rows: Vec<String> = self
            .hours
            .range(since..)
            .map(|(t, wh)| format!("[{t},{wh:.2}]"))
            .collect();
        format!("[{}]", rows.join(","))
    }

    pub fn trend_json(&self, now: u64, span: u64) -> String {
        self.trend.json(now, span)
    }
}

fn json_or_blank(watts: Option<f64>) -> String {
    watts.map_or(String::new(), |w| json::number(Some(w), 1))
}

fn hour(t: u64) -> u64 {
    t - t % 3600
}

struct Line {
    time: u64,
    wh: f64,
    seconds: u64,
    watts: Watts,
}

impl Line {
    fn parse(line: &str) -> Option<Self> {
        let positive = |text: &str| {
            let number: f64 = text.parse().ok()?;
            (number.is_finite() && number >= 0.0).then_some(number)
        };
        let mut fields = line.split(',');
        let time: u64 = fields.next()?.parse().ok()?;
        let wh = positive(fields.next()?)?;
        let seconds = fields.next().and_then(positive).unwrap_or(0.0) as u64;
        Some(Self {
            time,
            wh,
            seconds: seconds.min(2 * FLUSH_SECONDS).min(time),
            watts: std::array::from_fn(|_| fields.next().and_then(positive)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOUR: u64 = 1_800_000_000; // exact start of an hour

    #[test]
    fn lines_from_older_versions_still_count() {
        let old = Line::parse("1800000000,12.5000").unwrap();
        assert_eq!((old.time, old.wh, old.seconds), (HOUR, 12.5, 0));
        assert_eq!(old.watts, [None; 4]);
        assert!(Line::parse("18000").is_none() && Line::parse("1,-3").is_none());
    }

    #[test]
    fn energy_survives_a_restart_and_a_damaged_line() {
        let dir = std::env::temp_dir().join(format!("wattscope-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        let mut h = History::load(dir.clone(), HOUR);
        let watts = [Some(40.0), None, Some(2.0), Some(20.0)];
        h.add(HOUR + 10, 10.0, 1.5, &watts);
        assert!(
            !dir.exists(),
            "nothing is written before the flush interval"
        );
        h.add(HOUR + 300, 290.0, 2.0, &watts);
        h.add(HOUR + 310, 10.0, 0.5, &watts);
        h.add(HOUR + 3600, 10.0, 0.25, &watts); // a new hour saves what was left of the previous one
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(dir.join(FILE))
            .unwrap();
        write!(file, "\n18000").unwrap();
        h.add(HOUR + 3950, 10.0, 1.0, &watts);

        let h = History::load(dir.clone(), HOUR + 4000);
        assert_eq!(h.total_wh(), 5.25);
        let next = HOUR + 3600;
        assert_eq!(h.json(0), format!("[[{HOUR},4.00],[{next},1.25]]"));
        assert_eq!(h.json(next), format!("[[{next},1.25]]"));
        // The chart comes back too, with the average of each line.
        let trend = h.trend_json(HOUR + 4000, DAY);
        assert!(
            trend.contains(&format!("[{HOUR},40.0,null,2.0,20.0,62.0,62.0]")),
            "{trend}"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
