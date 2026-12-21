//! What the parts without a sensor use, always as a range and never as a reading. Each figure
//! comes from something published or declared by the part itself; docs/RESEARCH.md has the links.

use std::iter::Sum;
use std::ops::Add;

use crate::inventory::{Disk, DiskKind, RamModule};

/// Watts, from the least to the most it can reasonably be.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Range {
    pub lo: f64,
    pub hi: f64,
}

impl Range {
    pub const fn new(lo: f64, hi: f64) -> Self {
        Self { lo, hi }
    }

    /// A reading, seen as a range without margin.
    pub const fn exact(w: f64) -> Self {
        Self::new(w, w)
    }

    pub fn middle(self) -> f64 {
        (self.lo + self.hi) / 2.0
    }

    /// Never below zero, for differences between two sources.
    pub fn minus(self, other: Self) -> Self {
        Self::new((self.lo - other.hi).max(0.0), (self.hi - other.lo).max(0.0))
    }
}

impl Add for Range {
    type Output = Self;
    fn add(self, other: Self) -> Self {
        Self::new(self.lo + other.lo, self.hi + other.hi)
    }
}

impl Sum for Range {
    fn sum<I: Iterator<Item = Self>>(all: I) -> Self {
        all.fold(Self::default(), Self::add)
    }
}

/// `busy` is the fraction of the time it is working, or None if Windows does not say.
pub fn disk(disk: &Disk, busy: Option<f64>) -> Range {
    // At rest and working.
    let (rest, work) = match disk.kind {
        // What the drive declares. At rest it may be asleep or just waiting, which takes around a
        // third of its maximum.
        DiskKind::Nvme => {
            let max = disk.max_w.unwrap_or(8.0);
            let asleep = disk.sleep_w.unwrap_or(0.05);
            (
                Range::new(asleep, (max * 0.3).max(asleep)),
                Range::new(max * 0.4, max),
            )
        }
        DiskKind::SataSsd => (Range::new(0.05, 1.0), Range::new(1.0, 4.0)),
        // From a parked 2.5" one to a 3.5" one spinning.
        DiskKind::Hdd => (Range::new(0.7, 6.0), Range::new(1.7, 9.0)),
        DiskKind::Usb => (Range::new(0.05, 0.5), Range::new(0.3, 2.5)),
    };
    match busy {
        Some(b) => Range::new(
            rest.lo + (work.lo - rest.lo) * b,
            rest.hi + (work.hi - rest.hi) * b,
        ),
        None => Range::new(rest.lo, work.hi),
    }
}

/// The power of a fan grows with the cube of its speed. The factors cover the published figures
/// of 120 and 140 mm fans, plus up to half a watt for the motor electronics.
pub fn fan(rpm: f64) -> Range {
    let cube = (rpm / 1000.0).powi(3);
    Range::new(0.07 * cube, 0.5 + 0.35 * cube)
}

/// Between one and six fans at an ordinary speed, when nothing reports them.
pub const UNSEEN_FANS: Range = Range::new(0.3, 9.0);

pub fn ram_module(module: &RamModule) -> Range {
    if module.kind.starts_with("LP") {
        return Range::new(0.2, 2.0);
    }
    // At rest, to the 3 W per 8 GB and 5 W per module that memory makers suggest to plan for.
    Range::new(0.7, (f64::from(module.size_gb) * 3.0 / 8.0).clamp(2.0, 5.0))
}

/// Chipset, network, sound and lights, plus what the regulators lose while feeding the CPU, which
/// its own sensor does not see.
pub fn motherboard(cpu_w: f64) -> Range {
    Range::new(8.0 + cpu_w * 0.05, 20.0 + cpu_w * 0.15)
}

/// Windows gives the share of the limit; against an NVIDIA sensor it was within 5 %.
pub fn video_card(watts: f64) -> Range {
    Range::new(watts * 0.9, watts * 1.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nvme() -> Disk {
        Disk {
            index: 0,
            name: String::new(),
            kind: DiskKind::Nvme,
            max_w: Some(5.0),
            sleep_w: Some(0.3),
            serial: String::new(),
        }
    }

    #[test]
    fn a_disk_stays_within_what_it_declares() {
        assert_eq!(disk(&nvme(), Some(0.0)), Range::new(0.3, 1.5));
        assert_eq!(disk(&nvme(), Some(1.0)), Range::new(2.0, 5.0));
        assert_eq!(disk(&nvme(), None), Range::new(0.3, 5.0));
    }

    #[test]
    fn fans_match_their_datasheets() {
        // Arctic P12 Slim, Arctic P12 Max, Noctua NF-P12 redux-1300.
        for (rpm, watts) in [(2100.0, 1.44), (3300.0, 3.48), (1300.0, 0.6)] {
            let range = fan(rpm);
            assert!(range.lo <= watts && watts <= range.hi, "{rpm}: {range:?}");
        }
    }

    #[test]
    fn differences_never_go_below_zero() {
        let rest = Range::exact(50.0).minus(Range::new(45.0, 60.0));
        assert_eq!(rest, Range::new(0.0, 5.0));
    }
}
