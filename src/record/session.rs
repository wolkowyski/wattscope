//! The sessions that the user measures: when each one began and ended, its energy and its records.
//! The collector keeps them, so the page of the PC and the one of a phone show the same.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::disk;
use crate::hardware::running::Program;
use crate::json;
use crate::record::history::Energy;
use crate::record::peaks::Peaks;

/// The one that is running, to go on with it if the program is closed meanwhile.
const RUNNING: &str = "session.txt";
/// One line per finished session: when it began, its name and the rest, separated by tabs.
pub const FINISHED: &str = "sessions.txt";
const MAX_NAME: usize = 60;
/// One that a program began and lasts less than this, in milliseconds, was only a false start.
const TOO_SHORT: u128 = 60_000;

/// When, in Unix milliseconds, and the energy accumulated until then.
type Mark = (u128, Energy);

pub struct Sessions {
    dir: PathBuf,
    /// Records since the program started.
    peaks: Peaks,
    running: Option<Running>,
    /// When the program was closed, if it left one running and that is not settled yet.
    left_at: Option<u128>,
    /// The programs whose session the user finished: it does not begin again until they close.
    refused: Vec<String>,
    finished: Vec<Finished>,
    /// Grows with every change of the finished ones, so that a page knows when to ask for them.
    edition: u32,
}

struct Running {
    start: Mark,
    /// Its own records.
    peaks: Peaks,
    /// The file and the name of the program that began it, if it was not the user.
    program: Option<(String, String)>,
}

struct Finished {
    start: u128,
    name: String,
    /// What the page needs, written when it ended and never read here.
    facts: String,
}

impl Finished {
    fn new((start, before): Mark, (end, after): Mark, peaks: &Peaks) -> Self {
        let used = after.since(before).text(2);
        let parts = peaks.parts_json();
        Self {
            start,
            name: String::new(),
            facts: format!(r#""start":{start},"end":{end},"energy":[{used}],"parts":{parts}"#),
        }
    }

    fn line(&self) -> String {
        format!("{}\t{}\t{}\n", self.start, self.name, self.facts)
    }

    fn parse(line: &str) -> Option<Self> {
        let mut fields = line.splitn(3, '\t');
        let (start, name) = (fields.next()?.parse().ok()?, fields.next()?.into());
        let facts = fields.next()?;
        (facts.ends_with('}') && json::is_whole(facts)).then(|| Self {
            start,
            name,
            facts: facts.into(),
        })
    }

    fn json(&self) -> String {
        format!("{{\"name\":{},{}}}", json::text(&self.name), self.facts)
    }
}

/// Whether a line of the file of finished sessions is whole.
pub fn is_line(text: &str) -> bool {
    Finished::parse(text).is_some()
}

impl Sessions {
    /// A session goes on if the program was closed meanwhile.
    pub fn load(dir: &Path, now: u128) -> Self {
        let read = |name| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
        let finished = read(FINISHED).lines().filter_map(Finished::parse).collect();
        let running = Running::parse(&read(RUNNING));
        let (running, left_at) = running.map_or((None, None), |(r, at)| (Some(r), at));
        Self {
            dir: dir.into(),
            peaks: Peaks::starting(now),
            running,
            left_at,
            refused: Vec::new(),
            finished,
            edition: 0,
        }
    }

    /// The ones that a backup brought. The page asks for them again.
    pub fn replace(&mut self, dir: &Path, now: u128) {
        let edition = self.edition + 1;
        *self = Self::load(dir, now);
        self.edition = edition;
    }

    pub fn is_running(&self) -> bool {
        self.running.is_some()
    }

    /// How long the one that is running has lasted at that Unix time.
    pub fn running_for(&self, now: Duration) -> Option<Duration> {
        let start = self.running.as_ref()?.start.0;
        Some(now.saturating_sub(Duration::from_millis(start as u64)))
    }

    pub fn update(
        &mut self,
        part: &str,
        watts: Option<f64>,
        celsius: Option<f64>,
        at: u128,
    ) -> bool {
        // Both have to see it, whether or not the first one has news.
        let news = self.peaks.update(part, watts, celsius, at);
        let own = self.running.as_mut();
        own.is_some_and(|own| own.peaks.update(part, watts, celsius, at)) || news
    }

    pub fn start(&mut self, at: Mark) {
        self.begin(at, None);
    }

    fn begin(&mut self, at: Mark, program: Option<(String, String)>) {
        self.running = Some(Running {
            start: at,
            peaks: Peaks::starting(at.0),
            program,
        });
        self.save_running(at.0);
    }

    pub fn finish(&mut self, at: Mark) {
        let Some(running) = self.running.take() else {
            return;
        };
        let mut finished = Finished::new(running.start, at, &running.peaks);
        let mut worth = true;
        if let Some((exe, name)) = running.program {
            worth = at.0.saturating_sub(running.start.0) >= TOO_SHORT;
            finished.name = one_line(&name);
            self.refused.push(exe);
        }
        if worth {
            self.finished.push(finished);
            self.save_finished();
        }
        let _ = std::fs::remove_file(self.dir.join(RUNNING));
    }

    /// The programs that begin a session by themselves and are `open` now: it ends when they close.
    /// Tells whether something changed.
    pub fn follow(&mut self, open: &[&Program], now: Mark) -> bool {
        let is_open = |exe: &String| open.iter().any(|p| p.exe == *exe);
        self.refused.retain(is_open);
        let left_at = self.left_at.take();
        match &self.running {
            Some(Running {
                program: Some((exe, _)),
                ..
            }) if !is_open(exe) => {
                // It may have closed with the PC, like in a power cut.
                self.finish((left_at.unwrap_or(now.0), now.1));
                true
            }
            Some(_) => false,
            None => {
                let new = open.iter().find(|p| !self.refused.contains(&p.exe));
                if let Some(p) = new {
                    self.begin(now, Some((p.exe.clone(), p.name())));
                }
                new.is_some()
            }
        }
    }

    /// Changes the name of a finished session.
    pub fn rename(&mut self, start: u128, name: &str) {
        if let Some(session) = self.finished.iter_mut().find(|s| s.start == start) {
            session.name = one_line(name);
            self.save_finished();
        }
    }

    pub fn delete(&mut self, start: u128) {
        self.finished.retain(|s| s.start != start);
        self.save_finished();
    }

    /// Losing them only loses the sessions, so a disk error is not worth a message.
    fn save_finished(&mut self) {
        self.edition += 1;
        let lines: String = self.finished.iter().map(Finished::line).collect();
        let _ = disk::save(&self.dir.join(FINISHED), &lines);
    }

    /// Keeps the records so far too. There is nothing to keep without a session.
    pub fn save_running(&self, now: u128) {
        if let Some(running) = &self.running {
            let _ = disk::save(&self.dir.join(RUNNING), &running.text(now));
        }
    }

    /// `{"since", "parts", "running": {"start", "before", "auto", "parts"}, "edition"}`, where
    /// `auto` is the name of the program that began it.
    pub fn json(&self) -> String {
        let running = self.running.as_ref().map(|running| {
            let ((start, before), parts) = (running.start, running.peaks.parts_json());
            let before = before.text(4);
            let program = running.program.as_ref();
            let auto = json::text_or_null(program.map(|(_, name)| name.as_str()));
            format!(r#"{{"start":{start},"before":[{before}],"auto":{auto},"parts":{parts}}}"#)
        });
        format!(
            r#"{{"since":{},"parts":{},"running":{},"edition":{}}}"#,
            self.peaks.since,
            self.peaks.parts_json(),
            running.unwrap_or("null".into()),
            self.edition
        )
    }

    pub fn finished_json(&self) -> String {
        json::list(self.finished.iter().map(Finished::json))
    }
}

impl Running {
    /// The start in the first line and the records in the second one. One that a program began has
    /// a third line: its file, its name and `now`, when it was still open.
    fn text(&self, now: u128) -> String {
        let (start, before) = self.start;
        let program = self.program.as_ref().map_or(String::new(), |(exe, name)| {
            format!("{exe}\t{}\t{now}\n", one_line(name))
        });
        let (before, peaks) = (before.text(4), self.peaks.text());
        format!("{start},{before}\n{peaks}\n{program}")
    }

    /// And when it was saved, if a program began it.
    fn parse(text: &str) -> Option<(Self, Option<u128>)> {
        let mut lines = text.lines();
        let mut fields = lines.next()?.split(',');
        let start = fields.next()?.parse().ok()?;
        let before = Energy::parse(fields)?;
        let peaks = Peaks::parse(start, lines.next().unwrap_or_default());
        let program = lines.next().and_then(|line| {
            let mut fields = line.split('\t').map(String::from);
            let program = (fields.next()?, fields.next()?);
            Some((program, fields.next()?.parse().ok()?))
        });
        let (program, saved_at) = program.unzip();
        let running = Self {
            start: (start, before),
            peaks,
            program,
        };
        Some((running, saved_at))
    }
}

/// A name as it is kept: short, and without what separates the fields.
fn one_line(name: &str) -> String {
    let name = name.chars().map(|c| if c.is_control() { ' ' } else { c });
    let name: String = name.take(MAX_NAME).collect();
    name.trim().into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardware::estimate::Range;

    fn energy(measured: f64) -> Energy {
        Energy::of(3600.0, measured, Some(Range::exact(measured)), &[None; 4])
    }

    #[test]
    fn a_session_survives_a_restart_with_its_records() {
        let dir = std::env::temp_dir().join(format!("wattscope-session-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut s = Sessions::load(&dir, 5);
        s.finish((6, energy(1.0))); // nothing to finish
        assert_eq!(s.finished_json(), "[]");

        s.update("cpu", Some(95.0), None, 9); // before it began
        s.start((10, energy(100.0)));
        s.update("cpu", Some(40.0), Some(61.0), 11);
        s.update("ram", Some(3.0), None, 12);
        s.save_running(13);

        let mut s = Sessions::load(&dir, 20);
        let running = r#""running":{"start":10,"before":[100.0000,100.0000,100.0000,100.0000,0.0000,0.0000,0.0000,0.0000],"auto":null,"parts":{"cpu":[40.0,11,61,11],"ram":[3.0,12,null,null]}}"#;
        assert!(s.json().contains(running), "{}", s.json());
        assert!(s.json().starts_with(r#"{"since":20,"parts":{}"#));
        s.finish((30, energy(150.5)));
        s.update("cpu", Some(90.0), None, 31); // after the end
        s.rename(10, " Una \"partida\"\tlarga ");

        let mut s = Sessions::load(&dir, 40);
        let finished = r#"[{"name":"Una \"partida\" larga","start":10,"end":30,"energy":[50.50,50.50,50.50,50.50,0.00,0.00,0.00,0.00],"parts":{"cpu":[40.0,11,61,11],"ram":[3.0,12,null,null]}}]"#;
        assert_eq!(s.finished_json(), finished);
        assert!(s.json().ends_with(r#""running":null,"edition":0}"#));
        s.delete(10);
        assert!(s.json().ends_with(r#""edition":1}"#));
        assert_eq!(Sessions::load(&dir, 50).finished_json(), "[]");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_chosen_program_begins_and_ends_its_session() {
        let dir = std::env::temp_dir().join(format!("wattscope-auto-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (game, other) = (Program::named("Game.exe"), Program::named("other.exe"));
        let at = |minutes: u128| (minutes * 60_000, energy(minutes as f64));
        let mut s = Sessions::load(&dir, 0);
        assert!(!s.follow(&[], at(1)));
        assert!(s.follow(&[&game], at(2)) && s.is_running());
        assert!(s.json().contains(r#""auto":"Game""#));
        assert!(!s.follow(&[&game, &other], at(3))); // one at a time
        assert!(s.follow(&[&other], at(10)) && !s.is_running());
        assert!(
            s.finished_json()
                .contains(r#""name":"Game","start":120000,"end":600000"#)
        );

        // The user finishes it, and it does not come back until the program opens again.
        assert!(s.follow(&[&other], at(11)));
        s.finish(at(20));
        assert!(!s.follow(&[&other], at(21)) && !s.follow(&[], at(22)));
        assert!(s.follow(&[&other], at(23)));
        assert!(s.follow(&[], (at(23).0 + 9000, energy(23.0)))); // a false start
        assert_eq!(s.finished.len(), 2);

        // One of the user goes on whatever opens or closes.
        s.start(at(30));
        assert!(!s.follow(&[&game], at(31)) && !s.follow(&[], at(32)));
        s.finish(at(33));

        // With a power cut in the middle, it ends when it was last seen.
        assert!(s.follow(&[&game], at(40)));
        s.save_running(at(55).0);
        let mut s = Sessions::load(&dir, at(90).0);
        assert!(s.follow(&[], at(91)));
        assert!(
            s.finished_json()
                .contains(r#""start":2400000,"end":3300000"#)
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_line_cut_short_does_not_spoil_the_list() {
        let line = Finished::new((1, energy(0.0)), (2, energy(5.0)), &Peaks::starting(1)).line();
        let line = line.trim_end();
        assert!(Finished::parse(line).is_some());
        for end in 1..line.len() {
            assert!(Finished::parse(&line[..end]).is_none(), "{}", &line[..end]);
        }
    }
}
