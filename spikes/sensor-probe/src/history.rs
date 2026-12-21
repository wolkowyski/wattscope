//! Energy that survives restarts: one short line appended every few minutes, added up per hour in
//! memory. Days and months are grouped by the page, which knows the local time zone.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::PathBuf;

const FILE: &str = "energy.csv";
/// A crash loses at most this much; more often would only add disk activity.
const FLUSH_SECONDS: u64 = 300;

pub struct History {
    path: PathBuf,
    /// Watt-hours at the outlet by hour (Unix time of its start), including what is not on disk yet.
    hours: BTreeMap<u64, f64>,
    pending_wh: f64,
    last_flush: u64,
    last_add: u64,
}

impl History {
    pub fn load(dir: PathBuf, now: u64) -> Self {
        let path = dir.join(FILE);
        let mut hours = BTreeMap::new();
        // A line cut short by a power loss is skipped, the rest still counts.
        for line in std::fs::read_to_string(&path).unwrap_or_default().lines() {
            if let Some((t, wh)) = parse_line(line) {
                *hours.entry(hour(t)).or_insert(0.0) += wh;
            }
        }
        Self {
            path,
            hours,
            pending_wh: 0.0,
            last_flush: now,
            last_add: now,
        }
    }

    pub fn add(&mut self, now: u64, wh: f64) {
        if hour(now) != hour(self.last_add) {
            self.flush(self.last_add); // a saved line never mixes two hours
        }
        self.last_add = now;
        *self.hours.entry(hour(now)).or_insert(0.0) += wh;
        self.pending_wh += wh;
        if now.saturating_sub(self.last_flush) >= FLUSH_SECONDS {
            self.flush(now);
        }
    }

    /// Saves what is pending. Also called when the program is closing.
    pub fn flush(&mut self, now: u64) {
        self.last_flush = now;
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
                write!(file, "\n{now},{:.4}", self.pending_wh)
            });
        match saved {
            Ok(()) => self.pending_wh = 0.0,
            Err(e) => eprintln!("cannot save history, will retry: {e}"),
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
}

fn hour(t: u64) -> u64 {
    t - t % 3600
}

fn parse_line(line: &str) -> Option<(u64, f64)> {
    let (t, wh) = line.split_once(',')?;
    let wh: f64 = wh.parse().ok()?;
    (wh.is_finite() && wh >= 0.0).then_some((t.parse().ok()?, wh))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOUR: u64 = 1_800_000_000; // exact start of an hour

    #[test]
    fn energy_survives_a_restart_and_a_damaged_line() {
        let dir = std::env::temp_dir().join(format!("wattscope-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        let mut h = History::load(dir.clone(), HOUR);
        h.add(HOUR + 10, 1.5);
        assert!(
            !dir.exists(),
            "nothing is written before the flush interval"
        );
        h.add(HOUR + 300, 2.0);
        h.add(HOUR + 310, 0.5);
        h.add(HOUR + 3600, 0.25); // a new hour saves what was left of the previous one
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(dir.join(FILE))
            .unwrap();
        write!(file, "\n18000").unwrap();
        h.add(HOUR + 3950, 1.0);

        let h = History::load(dir.clone(), HOUR + 4000);
        assert_eq!(h.total_wh(), 5.25);
        let next = HOUR + 3600;
        assert_eq!(h.json(0), format!("[[{HOUR},4.00],[{next},1.25]]"));
        assert_eq!(h.json(next), format!("[[{next},1.25]]"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
