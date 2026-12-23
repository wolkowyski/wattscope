//! What the parts without a sensor use, always as a range and never as a reading. Each figure
//! comes from something published or declared by the part itself; docs/RESEARCH.md has the links.

use std::iter::Sum;
use std::ops::{Add, Mul};

use crate::config::{FanGroup, Label, Monitor, Place};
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

impl Mul<f64> for Range {
    type Output = Self;
    fn mul(self, times: f64) -> Self {
        Self::new(self.lo * times, self.hi * times)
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
        // All of them are flash with a small controller.
        DiskKind::Usb | DiskKind::Emmc | DiskKind::Ufs | DiskKind::Sd => {
            (Range::new(0.05, 0.5), Range::new(0.3, 2.5))
        }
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

/// A fan at an ordinary speed, when nothing reports it.
const UNSEEN_FAN: Range = Range::new(0.3, 1.5);
/// The volts of a motor and of its lights.
const MOTOR_V: f64 = 12.0;
const LIGHTS_V: f64 = 5.0;

/// A fan whose label is known. Its amperes are the ones at full speed, and makers round them up:
/// the same model can declare almost twice as many at most as in ordinary use.
fn labelled_fan(rpm: Option<f64>, label: Label) -> Range {
    let usual = rpm.map_or(UNSEEN_FAN, fan);
    let Some(rated) = label.motor.map(|a| a * MOTOR_V) else {
        return usual;
    };
    match rpm.zip(label.rpm) {
        Some((rpm, most)) => {
            let turning = rated * (rpm / most).min(1.0).powi(3);
            Range::new(turning * 0.5, (turning + 0.5).min(rated))
        }
        // It cannot use more than what it declares, and nothing else is known.
        None => Range::new(usual.lo.min(rated), usual.hi.min(rated)),
    }
}

/// How much of the light of full white a colour has. Each LED has three, and the lights that go
/// through all the colours have on average half of them on.
fn share_of_white(colour: Option<&str>) -> f64 {
    let channel = |i: usize| {
        let digits = colour?.get(1 + 2 * i..3 + 2 * i)?;
        u8::from_str_radix(digits, 16).ok().map(f64::from)
    };
    let sum: Option<f64> = (0..3).map(channel).sum();
    sum.map_or(0.5, |sum| sum / 765.0)
}

/// What the lights of a fan use: from a dim colour to all of its brightness, which nobody reports.
fn lights(label: Label, colour: Option<&str>) -> Range {
    let white = label.lights.map_or(LIGHTS.hi, |a| a * LIGHTS_V);
    let hi = white * share_of_white(colour);
    Range::new(LIGHTS.lo.min(hi), hi)
}
/// Between one and six of them, when nobody said how many there are.
pub const UNKNOWN_FANS: Range = Range::new(0.3, 9.0);
/// From slowed down to the maximum that makers declare for a closed loop's pump.
const PUMP: Range = Range::new(1.0, 4.5);
/// The lights of a fan: from a dim colour to its declared maximum, all in white.
const LIGHTS: Range = Range::new(0.2, 2.5);

/// Two light strips along the glass, 0.8 m in all: from a dim colour to the 12 W per metre that the
/// ones with the most LEDs declare. One with 30 per metre was measured at 4.1 W, all in white.
const STRIPS: Range = Range::new(0.3, 9.6);

pub fn strips(colour: Option<&str>) -> Range {
    Range::new(
        STRIPS.lo,
        (STRIPS.hi * share_of_white(colour)).max(STRIPS.lo),
    )
}

/// Off or asleep, every monitor that is sold today declares less than half a watt.
const MONITOR_ASLEEP: Range = Range::new(0.0, 0.5);

/// Around what its specifications say. With little brightness it uses less than the usual figure:
/// how much less, makers do not say, and half is our own margin. The maximum is 25 to 40 % more in
/// the ones that declare both.
pub fn monitor(monitor: &Monitor, on: bool) -> Range {
    if !on {
        return MONITOR_ASLEEP;
    }
    let most = monitor.max_w.unwrap_or(monitor.normal_w * 1.4);
    Range::new(monitor.normal_w * 0.5, most.max(monitor.normal_w))
}

/// Fans and pump. `seen` has the name and RPM of each header of the motherboard that HWiNFO sees
/// spinning; `groups` is what the user said about them, because several fans can hang from the
/// same header, and `colour` is the one of the lights of the PC. None if nobody knows anything
/// about them.
pub fn cooling(
    groups: &[FanGroup],
    seen: &[(String, f64)],
    water: bool,
    colour: Option<&str>,
) -> Option<Range> {
    let lit = |g: &FanGroup| {
        let each = lights(g.label, g.colour.as_deref().or(colour));
        each * if g.lights { g.fans() } else { 0.0 }
    };
    let nobody_said = groups.is_empty() && seen.is_empty();
    if nobody_said && !water {
        return None;
    }
    let spinning = seen.iter().map(|(name, rpm)| {
        // A chain can go through several walls of the case, and each one is a group.
        let chain = groups.iter().filter(|g| g.is_header(name));
        let all = chain.map(|g| match g.place {
            Place::Pump => PUMP,
            _ => labelled_fan(Some(*rpm), g.label) * g.fans() + lit(g),
        });
        all.reduce(Range::add).unwrap_or(fan(*rpm))
    });
    let unseen = groups
        .iter()
        .filter(|g| !seen.iter().any(|(name, _)| g.is_header(name)))
        .map(|g| match g.place {
            Place::Pump => PUMP,
            // HWiNFO sees the others spin and not this one: it is stopped.
            _ if !seen.is_empty() && !g.header.is_empty() => lit(g),
            _ => labelled_fan(None, g.label) * g.fans() + lit(g),
        });
    let pump = water && !groups.iter().any(|g| g.place == Place::Pump);
    let rest = [nobody_said.then_some(UNKNOWN_FANS), pump.then_some(PUMP)];
    let rest = rest.into_iter().flatten();
    Some(spinning.chain(unseen).chain(rest).sum())
}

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

/// A Radeon that only tells what its chip uses: with the memory and the regulators, the same card
/// was measured at 17 % more.
pub fn around_the_chip(watts: f64) -> Range {
    Range::new(watts * 1.1, watts * 1.3)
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
            bus: 17,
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
    fn several_fans_can_hang_from_a_header() {
        let group = |header: &str, count, place, lights| FanGroup {
            header: header.into(),
            count,
            place,
            lights,
            colour: Some("#ffffff".into()),
            out: None,
            label: Label::default(),
        };
        let seen = [("CPU".to_string(), 1000.0), ("System 1".into(), 1000.0)];
        assert_eq!(cooling(&[], &[], false, None), None);
        assert_eq!(cooling(&[], &seen, false, None), Some(fan(1000.0) * 2.0));
        let groups = [
            group("CPU", 2, Place::Top, false),
            group("CPU", 1, Place::Rear, false),
            group("System 1", 1, Place::Pump, false),
            group("System 9", 2, Place::Rear, true), // stopped, with the lights on
            group("", 4, Place::Side, false),        // hangs from a hub that nobody reads
        ];
        let all = fan(1000.0) * 3.0 + PUMP + LIGHTS * 2.0 + UNSEEN_FAN * 4.0;
        let found = cooling(&groups, &seen, true, None).unwrap();
        assert!((found.lo - all.lo).abs() < 1e-9 && (found.hi - all.hi).abs() < 1e-9);
        // With HWiNFO closed they are still there, at an unknown speed.
        let dark = cooling(&groups[..2], &[], true, None).unwrap();
        assert_eq!(dark, UNSEEN_FAN * 3.0 + PUMP);
    }

    #[test]
    fn a_label_makes_the_margin_smaller() {
        // A Seasonic MagFlow declares 0.10 A in ordinary use and 0.18 A at most, at 12 V.
        let label = Label {
            motor: Some(0.18),
            rpm: Some(2000.0),
            lights: Some(0.4),
        };
        let full = labelled_fan(Some(2000.0), label);
        assert!(full.lo <= 1.2 && (full.hi - 2.16).abs() < 1e-9, "{full:?}");
        let slow = labelled_fan(Some(1000.0), label);
        assert!(
            slow.hi < fan(1000.0).hi && slow.lo > fan(1000.0).lo,
            "{slow:?}"
        );
        // Without its highest speed, it only says what it cannot go over.
        let no_rpm = Label { rpm: None, ..label };
        assert_eq!(labelled_fan(Some(3000.0), no_rpm).hi, 0.18 * 12.0);
        assert_eq!(labelled_fan(None, Label::default()), UNSEEN_FAN);

        let most = |colour| lights(label, colour).hi;
        assert_eq!((most(Some("#ffffff")), most(None)), (2.0, 1.0));
        assert!((most(Some("#ff0000")) - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!(lights(label, Some("#000000")), Range::new(0.0, 0.0));
    }

    #[test]
    fn a_monitor_stays_around_its_specifications() {
        let benq = Monitor {
            name: "BenQ GW2790T".into(),
            normal_w: 25.0,
            max_w: Some(35.0),
        };
        assert_eq!(monitor(&benq, true), Range::new(12.5, 35.0));
        let unknown = Monitor {
            max_w: None,
            ..benq
        };
        assert_eq!(monitor(&unknown, true).hi, 35.0);
        assert!(monitor(&unknown, false).hi <= 0.5);
    }

    #[test]
    fn differences_never_go_below_zero() {
        let rest = Range::exact(50.0).minus(Range::new(45.0, 60.0));
        assert_eq!(rest, Range::new(0.0, 5.0));
    }
}
