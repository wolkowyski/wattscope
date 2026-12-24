//! The guided test: the PC at rest, then the processor, the video card and both at full work. This
//! decides what comes next and when to stop, only from the readings, so the heat stops the test
//! even if the page is closed. `load` is the one that makes the parts work.

use std::path::{Path, PathBuf};

use crate::disk;
use crate::hardware::estimate::Range;
use crate::json;
use crate::record::trend::Heat;
use crate::say;

/// One line per test: when it began and what it gave, separated by a tab.
pub const FILE: &str = "trials.txt";
/// The oldest ones make room for the new ones.
const KEPT: usize = 20;
/// What a stage may last, in seconds.
const STAGE: std::ops::RangeInclusive<u64> = 30..=300;
/// The start of each stage does not count: the parts are still warming up or calming down.
const SETTLING: u64 = 10;
/// A stage whose part has no thermometer lasts less.
const UNSEEN: u64 = 30;
/// Degrees where the user can place the limit.
const LIMITS: std::ops::RangeInclusive<f64> = 60.0..=100.0;
/// A part that had a thermometer and has not shown it for this long stops the test.
const BLIND: u64 = 10;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Stage {
    Rest,
    Cpu,
    Gpu,
    Both,
}

impl Stage {
    fn id(self) -> &'static str {
        match self {
            Self::Rest => "rest",
            Self::Cpu => "cpu",
            Self::Gpu => "gpu",
            Self::Both => "both",
        }
    }

    /// Whether the processor and the video card work in it.
    fn works(self) -> [bool; 2] {
        [
            matches!(self, Self::Cpu | Self::Both),
            matches!(self, Self::Gpu | Self::Both),
        ]
    }
}

/// Why it ended.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum End {
    Done,
    /// The user said so.
    Stopped,
    /// The processor (0) or the video card (1) got to its limit.
    Hot(usize),
    /// Its temperature is no longer known.
    Blind(usize),
    /// There is no way to make the video card work.
    Failed,
}

impl End {
    fn id(self) -> &'static str {
        match self {
            Self::Done => "done",
            Self::Stopped => "stopped",
            Self::Hot(0) => "hot-cpu",
            Self::Hot(_) => "hot-gpu",
            Self::Blind(0) => "blind-cpu",
            Self::Blind(_) => "blind-gpu",
            Self::Failed => "failed",
        }
    }
}

/// What a reading says.
#[derive(Clone, Copy, Default)]
pub struct Seen {
    /// Unix time.
    pub now: u64,
    /// The whole PC, as measured.
    pub watts: f64,
    /// What the supply gives, and what the outlet does.
    pub total: Option<Range>,
    pub outlet: Option<Range>,
    /// What the processor and the video cards use.
    pub parts: [Option<f64>; 2],
    pub heat: Heat,
    /// The load could not be put on the video card.
    pub failed: bool,
}

/// What a stage gave.
#[derive(Default)]
struct Outcome {
    readings: f64,
    watts: f64,
    top: f64,
    parts: [f64; 2],
    total: Known,
    outlet: Known,
    heat: [Option<f64>; 2],
}

/// The average of a range that some readings may not have.
#[derive(Default)]
struct Known(Range, f64);

impl Known {
    fn add(&mut self, range: Option<Range>) {
        if let Some(range) = range {
            *self = Self(self.0 + range, self.1 + 1.0);
        }
    }

    fn json(&self) -> String {
        let each = self.0 * (1.0 / self.1.max(1.0));
        if self.1 > 0.0 {
            format!("[{:.1},{:.1}]", each.lo, each.hi)
        } else {
            "null".into()
        }
    }
}

impl Outcome {
    fn add(&mut self, seen: &Seen) {
        self.readings += 1.0;
        self.watts += seen.watts;
        self.top = self.top.max(seen.watts);
        for (all, one) in self.parts.iter_mut().zip(seen.parts) {
            *all += one.unwrap_or(0.0);
        }
        self.total.add(seen.total);
        self.outlet.add(seen.outlet);
    }

    /// `{"stage", "watts", "top", "cpu", "gpu", "total", "outlet", "heat"}`: averages, except the highest
    /// watts and degrees.
    fn json(&self, stage: Stage) -> String {
        let n = self.readings;
        format!(
            r#"{{"stage":"{}","watts":{:.1},"top":{:.1},"cpu":{:.1},"gpu":{:.1},"total":{},"outlet":{},"heat":{}}}"#,
            stage.id(),
            self.watts / n,
            self.top,
            self.parts[0] / n,
            self.parts[1] / n,
            self.total.json(),
            self.outlet.json(),
            json::list(self.heat.iter().map(|c| json::number(*c, 0)))
        )
    }
}

struct Running {
    start: u64,
    stages: Vec<(Stage, u64)>,
    limits: [f64; 2],
    /// The parts whose temperature was known when it began, and when it was last seen.
    thermometers: [Option<u64>; 2],
    /// The stage that goes on, since when, and what it has given.
    at: usize,
    since: u64,
    /// The latest reading.
    last: u64,
    outcome: Outcome,
    finished: Vec<String>,
}

struct Done {
    start: u64,
    facts: String,
}

pub struct Trials {
    dir: PathBuf,
    running: Option<Running>,
    done: Vec<Done>,
}

impl Trials {
    pub fn load(dir: &Path) -> Self {
        let text = std::fs::read_to_string(dir.join(FILE)).unwrap_or_default();
        Self {
            dir: dir.into(),
            running: None,
            done: text.lines().filter_map(Done::parse).collect(),
        }
    }

    pub fn is_running(&self) -> bool {
        self.running.is_some()
    }

    /// `order` has the seconds of each stage and the limits of the processor and the video card.
    /// `seen` is the latest reading.
    pub fn start(&mut self, order: &str, has_gpu: bool, seen: &Seen) -> Result<(), String> {
        let wrong = || say!("Datos inválidos", "Invalid values");
        let mut numbers = order.lines().map(|line| line.trim().parse::<f64>().ok());
        let mut next = || numbers.next().flatten().ok_or_else(wrong);
        let (seconds, limits) = (next()? as u64, [next()?, next()?]);
        if !STAGE.contains(&seconds) || !limits.iter().all(|c| LIMITS.contains(c)) {
            return Err(wrong());
        }
        if self.is_running() {
            return Err(say!(
                "Ya hay una prueba en curso.",
                "A test is already running."
            ));
        }
        for (i, limit) in limits.iter().enumerate() {
            if seen.heat[i].is_some_and(|c| c >= *limit) {
                return Err(say!(
                    "Ya está más caliente que el límite que pusiste. Esperá a que baje.",
                    "It is already hotter than the limit you set. Wait for it to cool down."
                ));
            }
        }
        let mut stages = vec![(Stage::Rest, seconds)];
        let blind = |part: usize| seen.heat[part].is_none();
        let shorter = |blind: bool| if blind { seconds.min(UNSEEN) } else { seconds };
        stages.push((Stage::Cpu, shorter(blind(0))));
        if has_gpu {
            stages.push((Stage::Gpu, shorter(blind(1))));
            stages.push((Stage::Both, shorter(blind(0) || blind(1))));
        }
        self.running = Some(Running {
            start: seen.now,
            stages,
            limits,
            thermometers: seen.heat.map(|c| c.map(|_| seen.now)),
            at: 0,
            since: seen.now,
            last: seen.now,
            outcome: Outcome::default(),
            finished: Vec::new(),
        });
        Ok(())
    }

    /// What has to work now: the processor and the video card.
    pub fn wants(&self) -> [bool; 2] {
        let stage = self.running.as_ref().map(|r| r.stages[r.at].0);
        stage.map_or([false; 2], Stage::works)
    }

    /// Takes a reading and goes on to the next stage, or ends.
    pub fn follow(&mut self, seen: &Seen) {
        if let Some(end) = self.running.as_mut().and_then(|r| r.follow(seen)) {
            self.end(end);
        }
    }

    pub fn stop(&mut self) {
        self.end(End::Stopped);
    }

    /// One that ends before its first stage leaves nothing.
    fn end(&mut self, end: End) {
        let Some(running) = self.running.take() else {
            return;
        };
        if running.finished.is_empty() && !matches!(end, End::Hot(_) | End::Blind(_) | End::Failed)
        {
            return;
        }
        let limits = running.limits.map(|c| format!("{c:.0}")).join(",");
        let stages = running.finished.join(",");
        self.done.push(Done {
            start: running.start,
            facts: format!(
                r#""end":"{}","limits":[{limits}],"stages":[{stages}]"#,
                end.id()
            ),
        });
        let extra = self.done.len().saturating_sub(KEPT);
        self.done.drain(..extra);
        // Losing it only loses this test, so a disk error is not worth a message.
        let lines: String = self.done.iter().map(Done::line).collect();
        let _ = disk::save(&self.dir.join(FILE), &lines);
    }

    /// `{"running": {"plan": [[stage, seconds]], "at", "left", "limits", "stages"}, "done": [...]}`.
    pub fn json(&self, now: u64) -> String {
        let running = self.running.as_ref().map(|r| {
            let plan = r.stages.iter();
            let plan = json::list(plan.map(|(s, seconds)| format!(r#"["{}",{seconds}]"#, s.id())));
            let left = r.stages[r.at].1.saturating_sub(now.saturating_sub(r.since));
            format!(
                r#"{{"plan":{plan},"at":{},"left":{left},"limits":[{:.0},{:.0}],"stages":[{}]}}"#,
                r.at,
                r.limits[0],
                r.limits[1],
                r.finished.join(",")
            )
        });
        let done = json::list(self.done.iter().map(Done::json));
        format!(
            r#"{{"running":{},"done":{done}}}"#,
            running.unwrap_or("null".into())
        )
    }
}

impl Running {
    /// Tells when it is over, and why.
    fn follow(&mut self, seen: &Seen) -> Option<End> {
        let (stage, seconds) = self.stages[self.at];
        let gap = seen
            .now
            .saturating_sub(std::mem::replace(&mut self.last, seen.now));
        if gap >= BLIND {
            return Some(End::Stopped); // the PC went to sleep in the middle
        }
        for (part, works) in stage.works().into_iter().enumerate() {
            match seen.heat[part] {
                Some(celsius) => {
                    // One that rests may still be warm from the stage before.
                    if works || seen.now.saturating_sub(self.since) > SETTLING {
                        let highest = &mut self.outcome.heat[part];
                        *highest = Some(highest.map_or(celsius, |c| c.max(celsius)));
                    }
                    self.thermometers[part] = self.thermometers[part].map(|_| seen.now);
                    if celsius >= self.limits[part] {
                        return Some(End::Hot(part));
                    }
                }
                None => {
                    let last = self.thermometers[part].filter(|_| works);
                    if last.is_some_and(|last| seen.now.saturating_sub(last) >= BLIND) {
                        return Some(End::Blind(part));
                    }
                }
            }
        }
        if seen.failed && stage.works()[1] {
            return Some(End::Failed);
        }
        let passed = seen.now.saturating_sub(self.since);
        if passed > SETTLING {
            self.outcome.add(seen);
        }
        if passed < seconds {
            return None;
        }
        let outcome = std::mem::take(&mut self.outcome);
        self.finished.push(outcome.json(stage));
        self.at += 1;
        self.since = seen.now;
        if self.at < self.stages.len() {
            return None;
        }
        self.at -= 1; // nothing asks for a stage that is not there
        Some(End::Done)
    }
}

impl Done {
    fn line(&self) -> String {
        format!("{}\t{}\n", self.start, self.facts)
    }

    fn parse(line: &str) -> Option<Self> {
        let (start, facts) = line.split_once('\t')?;
        let done = Self {
            start: start.parse().ok()?,
            facts: facts.into(),
        };
        (facts.ends_with(']') && json::is_whole(facts)).then_some(done)
    }

    fn json(&self) -> String {
        format!(r#"{{"start":{},{}}}"#, self.start, self.facts)
    }
}

/// Whether a line of the file is whole.
pub fn is_line(text: &str) -> bool {
    Done::parse(text).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_800_000_000;

    fn seen(now: u64, cpu: f64, gpu: f64) -> Seen {
        Seen {
            now: START + now,
            watts: 100.0,
            total: Some(Range::new(110.0, 130.0)),
            outlet: Some(Range::new(120.0, 140.0)),
            parts: [Some(60.0), Some(30.0)],
            heat: [Some(cpu), Some(gpu)],
            failed: false,
        }
    }

    fn trials(name: &str) -> Trials {
        let dir = std::env::temp_dir().join(format!("wattscope-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Trials::load(&dir)
    }

    #[test]
    fn it_goes_through_every_stage_and_keeps_what_they_gave() {
        let mut t = trials("trial");
        t.start("60\n90\n85", true, &seen(0, 50.0, 40.0)).unwrap();
        let mut asked = Vec::new();
        for now in 0..=240 {
            t.follow(&seen(now, 70.0, 60.0));
            if asked.last() != Some(&t.wants()) {
                asked.push(t.wants());
            }
        }
        let [none, cpu, gpu, both] = [[false; 2], [true, false], [false, true], [true; 2]];
        assert_eq!(asked, [none, cpu, gpu, both, none]);
        assert!(!t.is_running());
        let stage = r#"{"stage":"both","watts":100.0,"top":100.0,"cpu":60.0,"gpu":30.0,"total":[110.0,130.0],"outlet":[120.0,140.0],"heat":[70,60]}"#;
        let again = Trials::load(&t.dir).json(START);
        assert!(again.contains(stage) && again.contains(r#""end":"done""#));
        assert_eq!(again, t.json(START));
        std::fs::remove_dir_all(&t.dir).unwrap();
    }

    #[test]
    fn heat_stops_it_at_once() {
        let mut t = trials("trial-hot");
        t.start("60\n90\n85", true, &seen(0, 50.0, 40.0)).unwrap();
        for now in 0..80 {
            t.follow(&seen(now, 89.0, 40.0));
        }
        assert_eq!(t.wants(), [true, false]);
        t.follow(&seen(80, 90.0, 40.0));
        assert_eq!((t.wants(), t.is_running()), ([false; 2], false));
        assert!(t.json(START).contains(r#""end":"hot-cpu""#));
        // Nor does it begin while something is that hot.
        let hot = seen(90, 91.0, 40.0);
        assert!(t.start("60\n90\n85", true, &hot).is_err());
        std::fs::remove_dir_all(&t.dir).unwrap();
    }

    #[test]
    fn a_part_without_a_thermometer_works_less_and_losing_it_stops_the_test() {
        let mut t = trials("trial-blind");
        let blind = |now| Seen {
            heat: [None, Some(40.0)],
            ..seen(now, 0.0, 0.0)
        };
        t.start("60\n90\n85", true, &blind(0)).unwrap();
        assert!(
            t.json(START)
                .contains(r#""plan":[["rest",60],["cpu",30],["gpu",60],["both",30]]"#)
        );
        t.stop();
        assert!(t.json(START).contains(r#""done":[]"#)); // nothing had finished yet

        t.start("30\n90\n85", false, &seen(0, 50.0, 40.0)).unwrap();
        (0..=40).for_each(|now| t.follow(&seen(now, 50.0, 40.0)));
        (41..50).for_each(|now| t.follow(&blind(now)));
        assert_eq!(t.wants(), [true, false]);
        t.follow(&blind(50));
        assert!(t.json(START).contains(r#""end":"blind-cpu""#));

        // Nor does it go on after the PC wakes up.
        t.start("30\n90\n85", false, &seen(100, 50.0, 40.0))
            .unwrap();
        t.follow(&seen(3700, 50.0, 40.0));
        assert!(!t.is_running());
        std::fs::remove_dir_all(&t.dir).unwrap();
    }

    #[test]
    fn nonsense_does_not_start_it() {
        let mut t = trials("trial-wrong");
        for order in [
            "",
            "60",
            "60\n90",
            "5\n90\n85",
            "60\n150\n85",
            "60\n90\nNaN",
        ] {
            assert!(
                t.start(order, true, &seen(0, 50.0, 40.0)).is_err(),
                "{order}"
            );
        }
        std::fs::remove_dir_all(&t.dir).unwrap();
    }
}
