//! What the PC uses while each program is in front, and an estimate of the part of each one. Only
//! while the user wants it, and only the names of the programs. It never leaves this PC.
//!
//! The first figure is measured: it is the whole PC while that window was the one being used. The
//! second one is an estimate, always shown as such: what the processor and the video cards use over
//! the quietest hour of this PC, shared out by how much each program made them work.
//!
//! A line has the time, the file of the program, its name and the figures of `Use`, separated by
//! tabs.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::hardware::running::{Program, Share};
use crate::json;
use crate::record::history::Energy;
use crate::record::trend::DAY;

pub const FILE: &str = "programs.csv";
/// Takes the place of the program for what is not of any of them: what the PC uses at rest, and
/// the ones that did too little to be worth a line.
const REST: &str = "";
/// How many of the ones that work right now are told.
const MANY: usize = 12;
/// Watt-hours of its own, in the few minutes between two lines, that make a program worth one.
const LITTLE: f32 = 0.02;
/// The same between two looks, a few seconds apart.
const NOTHING: f64 = 0.0001;

/// Seconds in front; watt-hours that the whole PC used meanwhile, as in `Energy`: measured, known,
/// least and most; the highest watts of that time; the watt-hours of the processor and of the video
/// cards that are estimated as its own; the highest watts of those two together, and the seconds
/// that it worked, in front or behind.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Use([f32; Self::FIGURES]);

impl Use {
    const FIGURES: usize = 10;
    /// The ones that the lines of the first versions had: the last two did not exist.
    const FORMERLY: usize = 8;
    const TOP: usize = 5;
    const OWN: usize = 6;
    const OWN_TOP: usize = 8;
    const WORKED: usize = 9;

    fn join(&mut self, other: &Self) {
        for (i, (all, more)) in self.0.iter_mut().zip(other.0).enumerate() {
            *all = if i == Self::TOP || i == Self::OWN_TOP {
                all.max(more)
            } else {
                *all + more
            };
        }
    }

    fn is_little(&self) -> bool {
        self.0[0] < 1.0 && self.0[Self::OWN..Self::OWN_TOP].iter().sum::<f32>() < LITTLE
    }

    fn text(&self, separator: &str) -> String {
        let decimals = [0, 3, 3, 3, 3, 1, 3, 3, 1, 0];
        let fields = self.0.iter().zip(decimals);
        let fields: Vec<String> = fields.map(|(v, d)| format!("{v:.d$}")).collect();
        fields.join(separator)
    }

    fn parse<'a>(mut fields: impl Iterator<Item = &'a str>) -> Option<Self> {
        let mut all = [0.0; Self::FIGURES];
        for (i, each) in all.iter_mut().enumerate() {
            let Some(field) = fields.next() else {
                return (i == Self::FORMERLY).then_some(Self(all));
            };
            let value: f32 = field.parse().ok()?;
            *each = Some(value).filter(|v| v.is_finite() && *v >= 0.0)?;
        }
        fields.next().is_none().then_some(Self(all))
    }
}

/// While a program was in front, in Unix time.
struct Span {
    from: u64,
    to: u64,
    program: usize,
}

pub struct Programs {
    path: PathBuf,
    /// The file and the name of each one. Everything else calls them by their place here.
    names: Vec<(String, String)>,
    /// What is on disk, by hour (Unix time of its start) and program.
    hours: BTreeMap<u64, BTreeMap<usize, Use>>,
    skew: u64,
    pending: BTreeMap<usize, Use>,
    last_add: u64,
    /// Of the processor and of the video cards, since the last look at the programs: over the
    /// quietest hour, in watt-hours.
    loose: [f64; 2],
    /// The time that `loose` covers.
    loose_seconds: f64,
    /// The estimated watts of the ones that worked between the last two looks: processor and video
    /// cards, the hungriest first.
    working: Vec<(usize, [f64; 2])>,
    /// Who was in front during the last day.
    fronts: VecDeque<Span>,
    /// Grows when another one comes to the front.
    changes: u32,
}

/// A line of its file.
struct Line {
    time: u64,
    exe: String,
    name: String,
    used: Use,
}

impl Line {
    fn parse(line: &str) -> Option<Self> {
        let mut fields = line.split('\t');
        Some(Self {
            time: fields.next()?.parse().ok()?,
            exe: fields.next()?.into(),
            name: fields.next()?.into(),
            used: Use::parse(fields)?,
        })
    }
}

impl Programs {
    /// `skew` is the one of the history: both have the same hours.
    pub fn load(dir: &Path, now: u64, skew: u64) -> Self {
        let mut programs = Self {
            path: dir.join(FILE),
            names: Vec::new(),
            hours: BTreeMap::new(),
            skew,
            pending: BTreeMap::new(),
            last_add: now,
            loose: [0.0; 2],
            loose_seconds: 0.0,
            working: Vec::new(),
            fronts: VecDeque::new(),
            changes: 0,
        };
        let text = std::fs::read_to_string(&programs.path).unwrap_or_default();
        for Line {
            time,
            exe,
            name,
            used,
        } in text.lines().filter_map(Line::parse)
        {
            let program = programs.place(&exe, || name);
            programs.count(time, program, &used);
            // The order inside a line is not known, so the ones of the same time go one after another.
            let seconds = used.0[0].round() as u64;
            if seconds > 0 && time + DAY >= now && time <= now {
                let from = time.saturating_sub(300);
                let from = programs
                    .fronts
                    .back()
                    .map_or(from, |last| last.to.max(from));
                programs.fronts.push_back(Span {
                    from,
                    to: (from + seconds).min(time),
                    program,
                });
            }
        }
        programs
    }

    /// Whether a line of its file can be read.
    pub fn is_line(text: &str) -> bool {
        Line::parse(text).is_some()
    }

    fn hour(&self, t: u64) -> u64 {
        t - (t + self.skew) % 3600
    }

    /// The place of a program among the names. `name` is only asked for the first time.
    fn place(&mut self, exe: &str, name: impl FnOnce() -> String) -> usize {
        let known = self.names.iter().position(|(other, _)| other == exe);
        known.unwrap_or_else(|| {
            let one_line = |c: char| if c.is_control() { ' ' } else { c };
            let name: String = name().chars().map(one_line).collect();
            self.names.push((exe.into(), name.trim().into()));
            self.names.len() - 1
        })
    }

    fn count(&mut self, t: u64, program: usize, used: &Use) {
        let hour = self.hours.entry(self.hour(t)).or_default();
        hour.entry(program).or_default().join(used);
    }

    /// What the whole PC used during the last `seconds`, its power, and the program in front.
    /// `quietest` are the watts of the processor and of the video cards in the quietest hour.
    pub fn add(
        &mut self,
        now: u64,
        seconds: f64,
        (energy, watts): (&Energy, f64),
        front: Option<&Program>,
        quietest: [Option<f64>; 2],
    ) {
        if self.hour(now) != self.hour(self.last_add) {
            self.flush(self.last_add); // a saved line never mixes two hours
        }
        self.last_add = now;
        self.loose_seconds += seconds;

        let mut rest = Use::default();
        for (i, quiet) in quietest.into_iter().enumerate() {
            let all = energy.groups[i];
            // Until there is an hour to compare with, nothing can be told apart.
            let quiet = quiet.map_or(all, |w| all.min(w * seconds / 3600.0));
            rest.0[Use::OWN + i] = quiet as f32;
            self.loose[i] += all - quiet;
        }
        let place = self.place(REST, String::new);
        self.pending.entry(place).or_default().join(&rest);

        let Some(front) = front else {
            return;
        };
        let program = self.place(&front.exe, || front.name());
        let whole = [
            energy.measured,
            energy.known,
            energy.outlet.lo,
            energy.outlet.hi,
        ];
        let [measured, known, least, most] = whole.map(|wh| wh as f32);
        let used = [seconds as f32, measured, known, least, most, watts as f32];
        let mut whole = Use::default();
        whole.0[..used.len()].copy_from_slice(&used);
        self.pending.entry(program).or_default().join(&whole);

        let from = now.saturating_sub(seconds.round() as u64);
        match self.fronts.back_mut() {
            // Without a break since the last time.
            Some(last) if last.program == program && last.to + 2 >= from => last.to = now,
            _ => {
                self.fronts.push_back(Span {
                    from,
                    to: now,
                    program,
                });
                self.changes += 1;
                while self.fronts.front().is_some_and(|f| f.to + DAY < now) {
                    self.fronts.pop_front();
                }
            }
        }
    }

    /// Shares out what was used since the last look.
    pub fn share(&mut self, open: &[Share]) {
        let loose = std::mem::take(&mut self.loose);
        let seconds = std::mem::take(&mut self.loose_seconds);
        self.working.clear();
        if seconds <= 0.0 {
            return;
        }
        let mut left = loose;
        for (program, share) in open {
            let own: [f64; 2] = std::array::from_fn(|i| loose[i] * share[i]);
            // Dozens of helpers open and do next to nothing: they are not even asked their name.
            if own.iter().sum::<f64>() < NOTHING {
                continue;
            }
            let mut used = Use::default();
            for i in 0..2 {
                left[i] -= own[i];
                used.0[Use::OWN + i] = own[i] as f32;
            }
            let watts = own.map(|wh| wh * 3600.0 / seconds);
            used.0[Use::OWN_TOP] = watts.iter().sum::<f64>() as f32;
            used.0[Use::WORKED] = seconds as f32;
            let place = self.place(&program.exe, || program.name());
            self.pending.entry(place).or_default().join(&used);
            self.working.push((place, watts));
        }
        let hungriest = |watts: &[f64; 2]| watts.iter().sum::<f64>();
        self.working
            .sort_by(|(_, a), (_, b)| hungriest(b).total_cmp(&hungriest(a)));
        // What nobody asked for, like a program that opened and closed between two looks.
        let place = self.place(REST, String::new);
        let rest = self.pending.entry(place).or_default();
        for (i, left) in left.into_iter().enumerate() {
            rest.0[Use::OWN + i] += left.max(0.0) as f32;
        }
    }

    /// Saves what is pending. The history says when, so that the disk is only used once.
    pub fn flush(&mut self, now: u64) {
        let mut pending = std::mem::take(&mut self.pending);
        let rest = self.place(REST, String::new);
        let little: Vec<Use> = pending
            .extract_if(.., |place, used| *place != rest && used.is_little())
            .map(|(_, used)| used)
            .collect();
        for used in &little {
            pending.entry(rest).or_default().join(used);
        }
        pending.retain(|_, used| used.0.iter().any(|v| *v > 0.0));
        if pending.is_empty() {
            return;
        }
        let lines = pending.iter().map(|(place, used)| {
            let (exe, name) = &self.names[*place];
            // The line break goes first so a line cut short never swallows the next one.
            format!("\n{now}\t{exe}\t{name}\t{}", used.text("\t"))
        });
        let lines: String = lines.collect();
        let file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path);
        if file
            .and_then(|mut f| f.write_all(lines.as_bytes()))
            .is_err()
        {
            self.pending = pending; // it is tried again the next time
            return;
        }
        for (place, used) in &pending {
            self.count(now, *place, used);
        }
    }

    /// `{"names": [[file, name]], "quietest", "rows": [[hour, place among the names, ...]]}` between
    /// two moments, with the figures of `Use`. A program can have two rows in the hour that goes on,
    /// and the one without a name is what is not of any of them.
    pub fn json(&self, from: u64, to: u64, quietest: [Option<f64>; 2]) -> String {
        let row =
            |hour: u64, place: usize, used: &Use| format!("[{hour},{place},{}]", used.text(","));
        let saved = self.hours.range(from..to.max(from));
        let saved =
            saved.flat_map(|(hour, all)| all.iter().map(move |(p, used)| (*hour, *p, used)));
        let hour = self.hour(self.last_add);
        let pending = self.pending.iter().map(|(p, used)| (hour, *p, used));
        let pending = pending.filter(|(hour, ..)| (from..to).contains(hour));
        let rows = saved
            .chain(pending)
            .map(|(hour, p, used)| row(hour, p, used));
        let quietest = json::list(quietest.iter().map(|w| json::number(*w, 0)));
        format!(
            r#"{{"names":{},"quietest":{quietest},"rows":{}}}"#,
            self.names_json(),
            json::list(rows)
        )
    }

    fn names_json(&self) -> String {
        self.names_of(0..self.names.len())
    }

    fn names_of(&self, places: impl Iterator<Item = usize>) -> String {
        json::list(places.map(|place| {
            let (exe, name) = &self.names[place];
            format!("[{},{}]", json::text(exe), json::text(name))
        }))
    }

    /// The ones that were in front some time, as `[[file, name]]`.
    pub fn used_json(&self) -> String {
        let saved = self.hours.values().flatten().chain(&self.pending);
        let places: BTreeSet<usize> = saved
            .filter(|(_, used)| used.0[0] > 0.0)
            .map(|(place, _)| *place)
            .collect();
        self.names_of(places.into_iter())
    }

    /// Who was in front during the last `span` seconds: `{"names", "spans": [[from, to, place]]}`.
    pub fn fronts_json(&self, now: u64, span: u64) -> String {
        let recent = self.fronts.iter().filter(|f| f.to + span >= now);
        let spans = recent.map(|f| format!("[{},{},{}]", f.from, f.to, f.program));
        format!(
            r#"{{"names":{},"spans":{}}}"#,
            self.names_json(),
            json::list(spans)
        )
    }

    /// Who makes the PC work right now, estimated: `[[file, name, processor, video cards]]`, in watts.
    pub fn working_json(&self) -> String {
        json::list(self.working.iter().take(MANY).map(|(place, [cpu, gpu])| {
            let (exe, name) = &self.names[*place];
            format!(
                "[{},{},{cpu:.1},{gpu:.1}]",
                json::text(exe),
                json::text(name)
            )
        }))
    }

    pub fn changes(&self) -> u32 {
        self.changes
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardware::estimate::Range;

    const START: u64 = 1_800_000_000; // exact start of an hour

    fn program(exe: &str) -> Program {
        Program::named(exe)
    }

    /// Ten seconds of 60 W of processor and 180 W of video card.
    fn busy() -> Energy {
        let watts = [Some(60.0), Some(180.0), Some(5.0), Some(40.0)];
        Energy::of(10.0, 245.0, Some(Range::new(300.0, 330.0)), &watts)
    }

    #[test]
    fn what_is_shared_out_adds_up_to_what_was_measured() {
        let mut p = Programs::load(Path::new(""), START, 0);
        let (game, music) = (program("game.exe"), program("music.exe"));
        let quietest = [Some(30.0), Some(20.0)];
        p.add(START + 10, 10.0, (&busy(), 245.0), Some(&game), quietest);
        p.share(&[(game, [0.7, 1.0]), (music, [0.2, 0.0])]);
        let own = |exe: &str| {
            let place = p.names.iter().position(|(e, _)| e == exe).unwrap();
            let used = p.pending[&place].0;
            [used[6], used[7]].map(|wh| (f64::from(wh) * 360.0).round()) // in watts
        };
        assert_eq!(own("game.exe"), [21.0, 160.0]);
        assert_eq!(own("music.exe"), [6.0, 0.0]);
        // At rest, and what nobody asked for.
        assert_eq!(own(REST), [33.0, 20.0]);
        // The highest of its own is not the one of the whole PC, and who worked behind has one too.
        let place = |exe: &str| p.names.iter().position(|(e, _)| e == exe).unwrap();
        let used = p.pending[&place("game.exe")].0;
        assert_eq!([used[Use::TOP], used[Use::OWN_TOP]], [245.0, 181.0]);
        assert_eq!(p.pending[&place("music.exe")].0[Use::WORKED], 10.0);
        assert_eq!(
            p.working_json(),
            r#"[["game.exe","game",21.0,160.0],["music.exe","music",6.0,0.0]]"#
        );

        // Without an hour to compare with, all of it is of the PC.
        let mut p = Programs::load(Path::new(""), START, 0);
        p.add(
            START + 10,
            10.0,
            (&busy(), 245.0),
            None,
            [None, Some(500.0)],
        );
        assert_eq!(p.loose, [0.0; 2]);
        assert!(p.fronts.is_empty());
    }

    #[test]
    fn the_programs_survive_a_restart() {
        let dir = std::env::temp_dir().join(format!("wattscope-programs-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut p = Programs::load(&dir, START, 0);
        let quietest = [Some(30.0), Some(20.0)];
        let mut at = START;
        for exe in ["game.exe", "game.exe", "mail.exe", "game.exe"] {
            at += 10;
            p.add(at, 10.0, (&busy(), 245.0), Some(&program(exe)), quietest);
        }
        assert_eq!(p.changes(), 3);
        p.share(&[
            (program("game.exe"), [1.0, 1.0]),
            (program("tiny.exe"), [1e-6, 0.0]),
        ]);
        p.flush(at);
        assert!(
            !std::fs::read_to_string(dir.join(FILE))
                .unwrap()
                .contains("tiny")
        );

        // Half of a line, as after a power cut.
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(dir.join(FILE))
            .unwrap();
        write!(file, "\n1800000100\tgame.exe\tGa").unwrap();
        let again = Programs::load(&dir, at, 0);
        assert_eq!(again.names.len(), 3);
        let place = again
            .names
            .iter()
            .position(|(exe, _)| exe == "game.exe")
            .unwrap();
        let used = again.hours[&START][&place].0;
        assert_eq!((used[0], used[Use::TOP]), (30.0, 245.0));
        assert_eq!(
            again
                .json(START, START + 1, [None; 2])
                .matches("[1800000000,")
                .count(),
            3
        );
        assert_eq!(
            again
                .json(START + 1, START + 9999, [None; 2])
                .matches("[1800000000,")
                .count(),
            0
        );
        let front: u64 = again.fronts.iter().map(|f| f.to - f.from).sum();
        assert_eq!(front, 40);
        assert_eq!(
            again.used_json(),
            r#"[["game.exe","game"],["mail.exe","mail"]]"#
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_lines_of_the_first_versions_are_still_read() {
        let old = "1800000000\tgame.exe\tGame\t300\t20\t20\t23\t25\t480.5\t5\t12";
        let used = Line::parse(old).unwrap().used.0;
        assert_eq!(used[Use::OWN..], [5.0, 12.0, 0.0, 0.0]);
        assert!(Programs::is_line(&format!("{old}\t181.5\t300")));
        for broken in ["\t181.5", "\t181.5\t300\t1", "\t-1\t300"] {
            assert!(!Programs::is_line(&format!("{old}{broken}")), "{broken:?}");
        }
    }

    #[test]
    fn a_break_ends_the_time_in_front() {
        let mut p = Programs::load(Path::new(""), START, 0);
        for at in [10, 20, 500] {
            let front = program("game.exe");
            p.add(START + at, 10.0, (&busy(), 1.0), Some(&front), [None; 2]);
        }
        let json = p.fronts_json(START + 500, 60);
        assert!(
            json.ends_with(r#""spans":[[1800000490,1800000500,1]]}"#),
            "{json}"
        );
        assert_eq!(p.fronts.len(), 2);
    }
}
