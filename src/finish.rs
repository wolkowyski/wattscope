//! Tells when the PC ends what it is doing: a render, a compilation, a match that plays by itself.
//! Nobody asks the programs: it is known because the consumption drops and stays down.

/// How long it has to stay down: a render rests between two pictures.
pub const STILL: u64 = 60;
/// What follows is smoothed over this many seconds, so that a peak does not count.
const SMOOTH: f64 = 15.0;
/// Less than this between working and resting is not enough to tell them apart, in watts.
const LEAST: f64 = 12.0;

/// Somebody asked to be told.
#[derive(Default)]
pub struct Finish {
    armed: Option<Armed>,
    pub last: Option<Done>,
}

struct Armed {
    since: u64,
    /// Then the PC goes to sleep.
    sleep: bool,
    watts: f64,
    high: f64,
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
            watts: 0.0,
            high: 0.0,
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

    /// `rest`: what this PC uses with nobody there, if it is known.
    pub fn follow(
        &mut self,
        now: u64,
        seconds: f64,
        watts: f64,
        rest: Option<f64>,
    ) -> Option<Done> {
        let a = self.armed.as_mut()?;
        if a.watts == 0.0 {
            a.watts = watts;
        }
        a.watts += (watts - a.watts) * (seconds / SMOOTH).min(1.0);
        a.high = a.high.max(a.watts);
        // Down is close to its rest, or without knowing it, half of the most that it used.
        let rest = rest.unwrap_or(0.0).min(a.high);
        let limit = if rest > 0.0 {
            rest + (a.high - rest) * 0.3
        } else {
            a.high * 0.5
        };
        let wh = watts * seconds / 3600.0;
        if a.watts > limit || a.high - a.watts < LEAST {
            let (_, meanwhile) = a.low.take().unwrap_or((now, 0.0));
            a.used += wh + meanwhile;
            a.worked = now.saturating_sub(a.since) as f64;
            return None;
        }
        let (since, meanwhile) = a.low.get_or_insert((now, 0.0));
        *meanwhile += wh;
        if now.saturating_sub(*since) < STILL {
            return None;
        }
        let done = Done {
            at: now,
            before: if a.worked > 0.0 {
                a.used / a.worked * 3600.0
            } else {
                a.high
            },
            after: a.watts,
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
        let settled = [(60, 400.0), (900, 190.0)];
        assert_eq!(run(&mut finish, Some(70.0), &settled), None);
        assert!(finish.is_armed());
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
