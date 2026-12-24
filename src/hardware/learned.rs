//! What a laptop uses besides the parts that have a meter: its screen, its motherboard and the rest.
//! While it runs on its battery all of it is measured, so what the parts do not explain is known.
//! That is kept, and it tells what the same laptop uses when it is plugged in.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::disk;
use crate::hardware::estimate::Range;

pub const FILE: &str = "laptop.txt";
/// Minutes before saying anything: less would be a single moment.
const ENOUGH: u32 = 10;
/// The oldest minutes weigh less and less, so that a new habit shows in a few days.
const MOST: u32 = 1200;

pub struct Learned {
    path: PathBuf,
    /// For how many minutes the rest used each amount, in whole watts.
    minutes: BTreeMap<u32, u32>,
    /// The minute that is being added up: watts by seconds, and seconds.
    now: (f64, f64),
    changed: bool,
}

impl Learned {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join(FILE);
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let pair = |pair: &str| {
            let (watts, minutes) = pair.trim().split_once(':')?;
            Some((watts.parse().ok()?, minutes.parse().ok()?))
        };
        Self {
            path,
            minutes: text.split(',').filter_map(pair).collect(),
            now: (0.0, 0.0),
            changed: false,
        }
    }

    /// `rest`: the watts that no part explained during the last `seconds`.
    pub fn add(&mut self, seconds: f64, rest: f64) {
        self.now.0 += rest.max(0.0) * seconds;
        self.now.1 += seconds;
        let (sum, time) = self.now;
        if time < 60.0 {
            return;
        }
        self.now = (0.0, 0.0);
        *self.minutes.entry((sum / time) as u32).or_default() += 1;
        if self.known() > MOST {
            self.minutes.values_mut().for_each(|m| *m = *m * 3 / 4);
            self.minutes.retain(|_, m| *m > 0);
        }
        self.changed = true;
    }

    /// How many minutes it has learned from.
    pub fn known(&self) -> u32 {
        self.minutes.values().sum()
    }

    /// What is usual, without the tenth with the least and the tenth with the most.
    pub fn range(&self) -> Option<Range> {
        let all = self.known();
        if all < ENOUGH {
            return None;
        }
        let after = |share: f64| {
            let mut left = (f64::from(all) * share) as u32;
            let mut each = self.minutes.iter();
            each.find(|(_, minutes)| {
                let here = left < **minutes;
                left = left.saturating_sub(**minutes);
                here
            })
        };
        let (lo, hi) = (after(0.1)?.0, after(0.9)?.0);
        Some(Range::new(f64::from(*lo), f64::from(hi + 1)))
    }

    /// Only when there is something new.
    pub fn save(&mut self) {
        if !self.changed {
            return;
        }
        let all = self.minutes.iter().map(|(w, m)| format!("{w}:{m}"));
        let text = all.collect::<Vec<_>>().join(",");
        // It is tried again in a few minutes.
        self.changed = disk::save(&self.path, &text).is_err();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_learns_from_whole_minutes_and_remembers() {
        let dir = std::env::temp_dir().join(format!("wattscope-learned-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut learned = Learned::load(&dir);
        let mut minutes = |watts: f64, count: u32| {
            for _ in 0..count * 6 {
                learned.add(10.0, watts);
            }
        };
        minutes(9.4, 8);
        minutes(12.9, 1);
        assert_eq!(learned.range(), None, "a few minutes are not enough");
        let mut minutes = |watts: f64, count: u32| {
            for _ in 0..count * 6 {
                learned.add(10.0, watts);
            }
        };
        minutes(60.0, 1); // a moment that was not like the rest
        minutes(10.0, 10);
        assert_eq!(
            (learned.known(), learned.range()),
            (20, Some(Range::new(9.0, 13.0)))
        );
        learned.save();
        let again = Learned::load(&dir);
        assert_eq!((again.known(), again.range()), (20, learned.range()));
        for _ in 0..3000 {
            learned.add(60.0, 20.0);
        }
        assert!(learned.known() <= MOST);
        assert_eq!(learned.range(), Some(Range::new(20.0, 21.0)));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
