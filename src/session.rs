//! The sessions that the user measures: when each one began and ended, its energy and its records.
//! The collector keeps them, so the page of the PC and the one of a phone show the same.

use std::path::{Path, PathBuf};

use crate::history::Energy;
use crate::json;
use crate::peaks::Peaks;

/// The one that is running, to go on with it if the program is closed meanwhile.
const RUNNING: &str = "session.txt";
/// One line per finished session: when it began, its name and the rest, separated by tabs.
pub const FINISHED: &str = "sessions.txt";
const MAX_NAME: usize = 60;

/// When, in Unix milliseconds, and the energy accumulated until then.
type Mark = (u128, Energy);

pub struct Sessions {
    dir: PathBuf,
    /// Records since the program started.
    peaks: Peaks,
    /// With its own records.
    running: Option<(Mark, Peaks)>,
    finished: Vec<Finished>,
    /// Grows with every change of the finished ones, so that a page knows when to ask for them.
    edition: u32,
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
        // A line cut short would spoil the whole list for the page.
        let count = |c: char| facts.matches(c).count();
        let whole = facts.ends_with('}') && count('{') == count('}') && count('[') == count(']');
        whole.then(|| Self {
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
        Self {
            dir: dir.into(),
            peaks: Peaks::starting(now),
            running: Self::parse_running(&read(RUNNING)),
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

    /// The mark of the start in the first line and the records in the second one.
    fn parse_running(text: &str) -> Option<(Mark, Peaks)> {
        let mut lines = text.lines();
        let mut fields = lines.next()?.split(',');
        let start = fields.next()?.parse().ok()?;
        let before = Energy::parse(fields)?;
        let peaks = Peaks::parse(start, lines.next().unwrap_or_default());
        Some(((start, before), peaks))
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
        own.is_some_and(|(_, peaks)| peaks.update(part, watts, celsius, at)) || news
    }

    pub fn start(&mut self, at: Mark) {
        self.running = Some((at, Peaks::starting(at.0)));
        self.save_running();
    }

    pub fn finish(&mut self, at: Mark) {
        if let Some((start, peaks)) = self.running.take() {
            self.finished.push(Finished::new(start, at, &peaks));
            self.save_finished();
            let _ = std::fs::remove_file(self.dir.join(RUNNING));
        }
    }

    /// Changes the name of a finished session.
    pub fn rename(&mut self, start: u128, name: &str) {
        let name = name.chars().map(|c| if c.is_control() { ' ' } else { c });
        let name: String = name.take(MAX_NAME).collect();
        if let Some(session) = self.finished.iter_mut().find(|s| s.start == start) {
            session.name = name.trim().into();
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
        let _ = std::fs::write(self.dir.join(FINISHED), lines);
    }

    /// Keeps the records so far too. There is nothing to keep without a session.
    pub fn save_running(&self) {
        if let Some(((start, before), peaks)) = &self.running {
            let text = format!("{start},{}\n{}\n", before.text(4), peaks.text());
            let _ = std::fs::write(self.dir.join(RUNNING), text);
        }
    }

    /// `{"since", "parts", "running": {"start", "before", "parts"}, "edition"}`
    pub fn json(&self) -> String {
        let running = self.running.as_ref().map(|((start, before), peaks)| {
            let (before, parts) = (before.text(4), peaks.parts_json());
            format!(r#"{{"start":{start},"before":[{before}],"parts":{parts}}}"#)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::estimate::Range;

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
        s.save_running();

        let mut s = Sessions::load(&dir, 20);
        let running = r#""running":{"start":10,"before":[100.0000,100.0000,100.0000,100.0000,0.0000,0.0000,0.0000,0.0000],"parts":{"cpu":[40.0,11,61,11],"ram":[3.0,12,null,null]}}"#;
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
    fn a_line_cut_short_does_not_spoil_the_list() {
        let line = Finished::new((1, energy(0.0)), (2, energy(5.0)), &Peaks::starting(1)).line();
        let line = line.trim_end();
        assert!(Finished::parse(line).is_some());
        for end in 1..line.len() {
            assert!(Finished::parse(&line[..end]).is_none(), "{}", &line[..end]);
        }
    }
}
