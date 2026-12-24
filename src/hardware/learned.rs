//! What was measured in this PC and cannot always be. A laptop on its battery measures all of it, so
//! what its parts do not explain is known: its screen, its motherboard and the rest. And the memory
//! has a meter that only HWiNFO reads. Both are kept, and they tell what is usual when the laptop is
//! plugged in or HWiNFO is closed.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::disk;
use crate::hardware::estimate::Range;
use crate::hardware::inventory::RamModule;

pub const LAPTOP: &str = "laptop.txt";
pub const MEMORY: &str = "memory.txt";
/// Minutes before saying anything: less would be a single moment.
const ENOUGH: u32 = 10;
/// The oldest minutes weigh less and less, so that a new habit shows in a few days.
const MOST: u32 = 1200;

pub struct Learned {
    path: PathBuf,
    /// The smallest difference that matters, in watts.
    step: f64,
    /// What it was measured in: with other parts it says nothing.
    of: String,
    /// For how many minutes it used each amount, in steps.
    minutes: BTreeMap<u32, u32>,
    /// The minute that is being added up: watts by seconds, and seconds.
    now: (f64, f64),
    changed: bool,
}

impl Learned {
    pub fn laptop(dir: &Path) -> Self {
        Self::load(dir.join(LAPTOP), 1.0, String::new())
    }

    pub fn memory(dir: &Path, modules: &[RamModule]) -> Self {
        let each = modules.iter().map(|m| format!("{} {}", m.part, m.size_gb));
        Self::load(dir.join(MEMORY), 0.1, each.collect::<Vec<_>>().join("|"))
    }

    fn load(path: PathBuf, step: f64, of: String) -> Self {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        // What it is about goes in a line of its own before the minutes, if it says so.
        let (about, text) = text.split_once('\n').unwrap_or(("", &text));
        let text = if about == of { text } else { "" };
        let pair = |pair: &str| {
            let (watts, minutes) = pair.trim().split_once(':')?;
            Some((watts.parse().ok()?, minutes.parse().ok()?))
        };
        Self {
            path,
            step,
            minutes: text.split(',').filter_map(pair).collect(),
            of,
            now: (0.0, 0.0),
            changed: false,
        }
    }

    /// `watts`: what it used during the last `seconds`.
    pub fn add(&mut self, seconds: f64, watts: f64) {
        self.now.0 += watts.max(0.0) * seconds;
        self.now.1 += seconds;
        let (sum, time) = self.now;
        if time < 60.0 {
            return;
        }
        self.now = (0.0, 0.0);
        *self
            .minutes
            .entry((sum / time / self.step) as u32)
            .or_default() += 1;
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
        Some(Range::new(f64::from(*lo), f64::from(hi + 1)) * self.step)
    }

    /// Only when there is something new.
    pub fn save(&mut self) {
        if !self.changed {
            return;
        }
        let all = self.minutes.iter().map(|(w, m)| format!("{w}:{m}"));
        let mut text = all.collect::<Vec<_>>().join(",");
        if !self.of.is_empty() {
            text = format!("{}\n{text}", self.of);
        }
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
        let mut learned = Learned::laptop(&dir);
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
        let again = Learned::laptop(&dir);
        assert_eq!((again.known(), again.range()), (20, learned.range()));
        for _ in 0..3000 {
            learned.add(60.0, 20.0);
        }
        assert!(learned.known() <= MOST);
        assert_eq!(learned.range(), Some(Range::new(20.0, 21.0)));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_memory_is_remembered_until_its_modules_change() {
        let dir = std::env::temp_dir().join(format!("wattscope-memory-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let modules = |size_gb| {
            [RamModule {
                kind: "DDR5",
                size_gb,
                speed: 6400,
                part: "KF564C32-32".into(),
                slot: "DIMM 1".into(),
            }]
        };
        let mut memory = Learned::memory(&dir, &modules(32));
        for watts in [2.04; 11] {
            memory.add(60.0, watts);
        }
        memory.save();
        let range = Learned::memory(&dir, &modules(32)).range().unwrap();
        assert!((range.lo - 2.0).abs() < 1e-9 && (range.hi - 2.1).abs() < 1e-9);
        assert_eq!(Learned::memory(&dir, &modules(16)).range(), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
