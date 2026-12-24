//! Tells when the PC ends what it is doing: a render, a compilation, a match that plays by itself.
//! Nobody asks the programs: it is known because the consumption drops and stays down.

/// How long it has to stay down: a render rests between two pictures.
const STILL: u64 = 60;
/// The same when it only came half of the way back, because something else is working too.
const HALFWAY: u64 = 180;
/// What follows is smoothed over this many seconds, so that a peak does not count.
const SMOOTH: f64 = 15.0;
/// Work lasts longer than opening a program, in seconds.
const WORK: f64 = 20.0;
/// Less than this between working and resting is not enough to tell them apart, in watts.
const LEAST: f64 = 12.0;

/// Somebody asked to be told.
#[derive(Default)]
pub struct Finish {
    armed: Option<Armed>,
    pub last: Option<Done>,
    /// The watts, smoothed, and the least that they have been since wattscope was opened.
    watts: f64,
    least: f64,
}

struct Armed {
    since: u64,
    /// Then the PC goes to sleep.
    sleep: bool,
    /// What it used when somebody asked: a video or a game may go on after the work.
    start: Option<f64>,
    high: f64,
    /// For how long it has worked as hard as the last time that it went up, in watts and seconds.
    step: f64,
    busy: f64,
    /// Watt-hours and seconds of work until it last dropped.
    used: f64,
    worked: f64,
    /// Since when it is down, and what it has used since.
    low: Option<(u64, f64)>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Done {
    pub at: u64,
    /// The average while it worked, and what it uses now.
    pub before: f64,
    pub after: f64,
    pub seconds: f64,
    pub wh: f64,
    pub sleep: bool,
}

impl Finish {
    pub fn arm(&mut self, now: u64, sleep: bool) {
        self.last = None;
        self.armed = Some(Armed {
            since: now,
            sleep,
            start: None,
            high: 0.0,
            step: 0.0,
            busy: 0.0,
            used: 0.0,
            worked: 0.0,
            low: None,
        });
    }

    pub fn disarm(&mut self) {
        (self.armed, self.last) = (None, None);
    }

    pub fn is_armed(&self) -> bool {
        self.armed.is_some()
    }

    /// `rest`: what this PC uses with nobody there, if its history knows it.
    pub fn follow(
        &mut self,
        now: u64,
        seconds: f64,
        watts: f64,
        rest: Option<f64>,
    ) -> Option<Done> {
        if self.watts == 0.0 {
            (self.watts, self.least) = (watts, watts);
        }
        self.watts += (watts - self.watts) * (seconds / SMOOTH).min(1.0);
        self.least = self.least.min(self.watts);
        let (level, least) = (self.watts, self.least);
        let a = self.armed.as_mut()?;
        let start = *a.start.get_or_insert(level);
        a.high = a.high.max(level);
        // Down is close to its rest, or to what it used before the work. If it was never seen
        // at rest, half of the most that it used.
        let rose = a.high - start >= LEAST * 2.0;
        let rest = rest.unwrap_or(least).max(if rose { start } else { 0.0 });
        let [near, halfway] = if rose || rest < a.high * 0.8 {
            [0.3, 0.5].map(|share| rest + (a.high - rest) * share)
        } else {
            [a.high * 0.5; 2]
        };
        let wh = watts * seconds / 3600.0;
        if level > a.step * 1.25 {
            (a.step, a.busy) = (level, 0.0);
        }
        if level > halfway || a.high - level < LEAST {
            a.busy += seconds;
            let (_, meanwhile) = a.low.take().unwrap_or((now, 0.0));
            a.used += wh + meanwhile;
            a.worked = now.saturating_sub(a.since) as f64;
            return None;
        }
        let (since, meanwhile) = a.low.get_or_insert((now, 0.0));
        *meanwhile += wh;
        let still = if level <= near { STILL } else { HALFWAY };
        if now.saturating_sub(*since) < still || a.busy < WORK {
            return None;
        }
        let done = Done {
            at: now,
            before: if a.worked > 0.0 {
                a.used / a.worked * 3600.0
            } else {
                a.high
            },
            after: level,
            seconds: a.worked,
            wh: a.used,
            sleep: a.sleep,
        };
        self.armed = None;
        self.last = Some(done);
        Some(done)
    }

    /// `{"since", "sleep", "done"}`, or null if nobody asked for it. Moments are Unix time.
    pub fn json(&self) -> String {
        if let Some(a) = &self.armed {
            return format!(r#"{{"since":{},"sleep":{},"done":null}}"#, a.since, a.sleep);
        }
        self.last.map_or("null".into(), |d| {
            format!(
                r#"{{"since":null,"sleep":{},"done":[{},{:.0},{:.0},{:.0},{:.1}]}}"#,
                d.sleep, d.at, d.before, d.after, d.seconds, d.wh
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Follows some stretches of `(seconds, watts)`, and tells when it was done.
    fn run(finish: &mut Finish, rest: Option<f64>, stretches: &[(u64, f64)]) -> Option<Done> {
        let mut now = 1000;
        finish.arm(now, false);
        for (seconds, watts) in stretches {
            for _ in 0..*seconds {
                now += 1;
                if let Some(done) = finish.follow(now, 1.0, *watts, rest) {
                    return Some(done);
                }
            }
        }
        None
    }

    #[test]
    fn it_is_done_when_the_consumption_stays_down() {
        for rest in [None, Some(70.0)] {
            let mut finish = Finish::default();
            let done = run(&mut finish, rest, &[(600, 300.0), (200, 70.0)]).unwrap();
            assert!((1660..1700).contains(&done.at), "{done:?}");
            assert!((done.before - 295.0).abs() < 8.0 && done.after < 75.0);
            assert!((done.wh - 50.0).abs() < 2.0);
            assert!(!finish.is_armed());
        }
    }

    #[test]
    fn a_pause_or_a_softer_stretch_is_not_the_end() {
        let mut finish = Finish::default();
        let paused = [(300, 300.0), (45, 70.0), (300, 300.0)];
        assert_eq!(run(&mut finish, None, &paused), None);
        // A game loads the processor and then settles: far from its rest, it goes on.
        let mut finish = Finish::default();
        let settled = [(60, 400.0), (900, 250.0)];
        assert_eq!(run(&mut finish, Some(70.0), &settled), None);
        assert!(finish.is_armed());
    }

    #[test]
    fn with_something_else_working_it_takes_longer_to_be_sure() {
        // The development PC, with a video on, while the processor was at full work.
        let mut finish = Finish::default();
        let used = [(45, 205.0), (170, 131.0)];
        assert_eq!(run(&mut finish, Some(67.0), &used), None);
        let used = [(45, 205.0), (260, 131.0)];
        assert!(run(&mut finish, Some(67.0), &used).is_some());
    }

    #[test]
    fn it_ends_when_it_goes_back_to_what_it_used_before() {
        // The development PC, with a game on all the time.
        let mut finish = Finish::default();
        let used = [
            (12, 157.0),
            (2, 262.0),
            (25, 216.0),
            (6, 248.0),
            (10, 211.0),
            (14, 156.0),
            (2, 198.0),
            (3, 162.0),
            (2, 190.0),
            (16, 147.0),
            (2, 202.0),
            (80, 156.0),
        ];
        assert!(run(&mut finish, Some(67.0), &used).is_some());
        // Opening a program is not the work.
        let mut finish = Finish::default();
        let opened = [(20, 70.0), (12, 160.0), (400, 71.0)];
        assert_eq!(run(&mut finish, Some(67.0), &opened), None);
    }

    #[test]
    fn a_pc_that_uses_a_lot_at_rest_also_ends() {
        // Nothing in its history, and at rest it uses more than half of what it does at work.
        let mut finish = Finish::default();
        let work = [(60, 75.0), (300, 135.0), (200, 76.0)];
        assert!(run(&mut finish, None, &work).is_some());
        // Without having seen it at rest, a softer stretch says nothing.
        let mut finish = Finish::default();
        assert_eq!(run(&mut finish, None, &[(300, 135.0), (200, 110.0)]), None);
    }

    #[test]
    fn it_waits_for_work_that_has_not_begun() {
        let mut finish = Finish::default();
        assert_eq!(run(&mut finish, Some(70.0), &[(900, 72.0)]), None);
        assert!(
            run(
                &mut finish,
                Some(70.0),
                &[(900, 72.0), (300, 250.0), (200, 71.0)]
            )
            .is_some()
        );
    }
}
