//! The session that the user measures: when it began and ended, its energy and the records of each
//! part. The collector keeps it, so the page of the PC and the one of a phone show the same.

use std::path::{Path, PathBuf};

use crate::peaks::Peaks;

const FILE: &str = "session.txt";

/// When, in Unix milliseconds, and the watt-hours accumulated until then.
type Mark = (u128, f64);

pub struct Session {
    path: PathBuf,
    /// Records since the program or the session started.
    pub peaks: Peaks,
    start: Option<Mark>,
    /// With the records as they were, unless the program was restarted afterwards.
    end: Option<(Mark, Option<Peaks>)>,
}

impl Session {
    /// A session goes on if the program was closed meanwhile.
    pub fn load(dir: &Path, now: u128) -> Self {
        let path = dir.join(FILE);
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let mut fields = text.trim().split(',');
        let mut mark = || Some((fields.next()?.parse().ok()?, fields.next()?.parse().ok()?));
        let start = mark();
        let end = mark().map(|end| (end, None));
        Self {
            path,
            peaks: Peaks::starting(now),
            start,
            end,
        }
    }

    pub fn start(&mut self, at: Mark) {
        self.peaks = Peaks::starting(at.0);
        (self.start, self.end) = (Some(at), None);
        self.save();
    }

    pub fn finish(&mut self, at: Mark) {
        if self.start.is_some() && self.end.is_none() {
            self.end = Some((at, Some(self.peaks.clone())));
            self.save();
        }
    }

    /// Losing it only loses the session, so a disk error is not worth a message.
    fn save(&self) {
        let ends = [self.start, self.end.as_ref().map(|e| e.0)];
        let ends = ends.iter().flatten().map(|(t, wh)| format!("{t},{wh:.4}"));
        let _ = std::fs::write(&self.path, ends.collect::<Vec<_>>().join(","));
    }

    /// `{"peaks", "start": [when, wh], "end": [when, wh], "last": peaks}`
    pub fn json(&self) -> String {
        let mark = |m: Option<Mark>| m.map_or("null".into(), |(t, wh)| format!("[{t},{wh:.4}]"));
        let last = self.end.as_ref().and_then(|(_, peaks)| peaks.as_ref());
        format!(
            r#"{{"peaks":{},"start":{},"end":{},"last":{}}}"#,
            self.peaks.json(),
            mark(self.start),
            mark(self.end.as_ref().map(|e| e.0)),
            last.map_or("null".into(), Peaks::json)
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_survives_a_restart_and_keeps_its_records() {
        let dir = std::env::temp_dir().join(format!("wattscope-session-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut s = Session::load(&dir, 5);
        s.finish((6, 1.0)); // nothing to finish
        assert!(
            s.json()
                .ends_with(r#""start":null,"end":null,"last":null}"#)
        );

        s.start((10, 100.0));
        s.peaks.update("cpu", Some(40.0), None, 11);
        let again = Session::load(&dir, 20);
        assert!(again.json().contains(r#""start":[10,100.0000],"end":null"#));

        s.finish((30, 150.5));
        s.peaks.update("cpu", Some(90.0), None, 31); // after the end
        assert!(s.json().ends_with(
            r#""end":[30,150.5000],"last":{"since":10,"parts":{"cpu":[40.0,11,null,null]}}}"#
        ));
        let again = Session::load(&dir, 40).json();
        assert!(again.ends_with(r#""end":[30,150.5000],"last":null}"#));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
