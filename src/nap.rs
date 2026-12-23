//! Lets the video card of a laptop fall asleep. Windows turns it off when nobody uses it, and asking
//! it for its watts every second would keep it on: that would use more than what is being measured.

use std::time::{Duration, Instant};

/// Without work for this long, it is left alone.
const QUIET: Duration = Duration::from_secs(20);
/// And then it is asked this often. Windows itself waits up to two minutes before turning one off.
const LEAVE: Duration = Duration::from_secs(150);
/// Of its busiest engine, in percent: less than this is the noise of a counter.
const WORK: f64 = 1.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Card {
    /// It can be asked.
    Awake,
    /// It has nothing to do. Asking it would keep it from falling asleep.
    Resting,
    /// Windows turned it off.
    Off,
}

impl Card {
    pub fn id(self) -> &'static str {
        match self {
            Self::Awake => "awake",
            Self::Resting => "resting",
            Self::Off => "off",
        }
    }
}

#[derive(Default)]
pub struct Nap {
    quiet: Option<Instant>,
    asked: Option<Instant>,
}

impl Nap {
    /// `sleep`: how awake Windows says that it is, where 3 is off. `work`: of its busiest engine.
    pub fn look(&mut self, sleep: Option<u32>, work: f64, now: Instant) -> Card {
        if sleep == Some(3) {
            *self = Self::default();
            return Card::Off;
        }
        if work >= WORK {
            self.quiet = None;
        } else {
            let quiet = *self.quiet.get_or_insert(now);
            let lately = |at: Instant| now.duration_since(at) < LEAVE;
            if now.duration_since(quiet) >= QUIET && self.asked.is_some_and(lately) {
                return Card::Resting;
            }
        }
        self.asked = Some(now);
        Card::Awake
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_card_without_work_is_left_alone_until_it_works_again() {
        let (mut nap, start) = (Nap::default(), Instant::now());
        let mut look =
            |secs, sleep, work| nap.look(Some(sleep), work, start + Duration::from_secs(secs));
        assert_eq!([look(0, 0, 30.0), look(1, 0, 0.0)], [Card::Awake; 2]);
        assert_eq!(
            [look(20, 0, 0.2), look(21, 0, 0.0)],
            [Card::Awake, Card::Resting]
        );
        assert_eq!(look(100, 0, 0.0), Card::Resting);
        // Once in a while it is asked, and then it is left alone again.
        assert_eq!(
            [look(170, 0, 0.0), look(171, 0, 0.0)],
            [Card::Awake, Card::Resting]
        );
        assert_eq!([look(200, 3, 0.0), look(900, 3, 0.0)], [Card::Off; 2]);
        // A game wakes it up.
        assert_eq!([look(901, 0, 0.0), look(902, 0, 80.0)], [Card::Awake; 2]);
        assert_eq!(nap.look(None, 50.0, start + QUIET), Card::Awake);
    }
}
