//! What the user writes down in the history: when something changed in the PC, like a new video
//! card or some thermal paste, to see later what it did. The page compares before and after.

use std::path::{Path, PathBuf};

use crate::disk;
use crate::json;
use crate::say;

/// One line per mark: its Unix time and what it says, separated by a tab.
pub const FILE: &str = "marks.txt";
/// Letters of a mark.
const LONGEST: usize = 80;
/// Far more than anybody writes, and few enough to go to the page with every change.
const MANY: usize = 300;

pub struct Marks {
    path: PathBuf,
    /// In order of time, which is also what tells one from another.
    all: Vec<(u64, String)>,
}

fn parse(line: &str) -> Option<(u64, String)> {
    let (time, text) = line.split_once('\t')?;
    (!text.trim().is_empty()).then_some((time.parse().ok()?, text.into()))
}

/// Whether a line of its file is whole.
pub fn is_line(text: &str) -> bool {
    parse(text).is_some()
}

impl Marks {
    pub fn load(dir: &Path) -> Self {
        let path = dir.join(FILE);
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let mut all: Vec<_> = text.lines().filter_map(parse).collect();
        all.sort();
        Self { path, all }
    }

    /// `[[time, "text"]]`
    pub fn json(&self) -> String {
        let one = |(time, text): &(u64, String)| format!("[{time},{}]", json::text(text));
        json::list(self.all.iter().map(one))
    }

    /// What the page asks for: `put`, the time of the one that changes or nothing for a new one, its
    /// time and its text; or `delete` and the time.
    pub fn change(&mut self, order: &str, now: u64) -> Result<(), String> {
        let wrong = || say!("Datos inválidos", "Invalid values");
        let mut lines = order.lines();
        let what = lines.next().unwrap_or_default();
        let which: Option<u64> = lines.next().and_then(|time| time.parse().ok());
        let mut all = self.all.clone();
        all.retain(|(time, _)| Some(*time) != which);
        match what {
            "delete" => {}
            "put" => {
                let time = lines.next().and_then(|time| time.parse().ok());
                let time: u64 = time.ok_or_else(wrong)?;
                let words = lines.next().unwrap_or_default().split_whitespace();
                let text = words.collect::<Vec<_>>().join(" ");
                let text: String = text.chars().take(LONGEST).collect();
                if text.is_empty() {
                    return Err(say!("Escribí qué cambió.", "Write what changed."));
                }
                if time > now {
                    return Err(say!(
                        "Esa fecha todavía no llegó.",
                        "That date has not come yet."
                    ));
                }
                if all.len() >= MANY {
                    return Err(say!(
                        "Ya hay {MANY} marcas: borrá alguna.",
                        "There are {MANY} marks already: delete one."
                    ));
                }
                // The time tells one from another, so two of the same go a second apart.
                let free = |time: &u64| !all.iter().any(|(other, _)| other == time);
                let time = (0..=time).rev().find(free).ok_or_else(wrong)?;
                all.push((time, text));
            }
            _ => return Err(wrong()),
        }
        all.sort();
        self.save(&all)?;
        self.all = all;
        Ok(())
    }

    fn save(&self, all: &[(u64, String)]) -> Result<(), String> {
        let lines: String = all
            .iter()
            .map(|(t, text)| format!("{t}\t{text}\n"))
            .collect();
        disk::save(&self.path, &lines)
            .map_err(|e| say!("No se pudo guardar: {e}", "It could not be saved: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_are_kept_in_order_changed_and_deleted() {
        let dir = std::env::temp_dir().join(format!("wattscope-marks-{}", std::process::id()));
        let mut marks = Marks::load(&dir);
        assert_eq!(marks.json(), "[]");
        marks.change("put\n\n500\nPlaca nueva", 900).unwrap();
        marks
            .change("put\n\n100\n  Pasta\t\"térmica\"  ", 900)
            .unwrap();
        marks
            .change("put\n\n500\nOtra a la misma hora", 900)
            .unwrap();
        let all = r#"[[100,"Pasta \"térmica\""],[499,"Otra a la misma hora"],[500,"Placa nueva"]]"#;
        assert_eq!(
            (marks.json().as_str(), Marks::load(&dir).json()),
            (all, all.into())
        );

        // One that moves keeps being one, and its own time is free for it.
        marks.change("put\n499\n500\nLimpieza", 900).unwrap();
        marks.change("put\n500\n500\nPlaca usada", 900).unwrap();
        marks.change("delete\n100", 900).unwrap();
        assert_eq!(marks.json(), r#"[[499,"Limpieza"],[500,"Placa usada"]]"#);

        // Before the first second there is no other one.
        marks.change("put\n\n0\nUna", 900).unwrap();
        assert!(marks.change("put\n\n0\nOtra", 900).is_err());
        marks.change("delete\n0", 900).unwrap();

        // What makes no sense changes nothing.
        for bad in [
            "",
            "put\n\n\nx",
            "put\n499\n300\n \t ",
            "put\n499\n901\nx",
            "other\n499",
        ] {
            assert!(marks.change(bad, 900).is_err(), "{bad}");
        }
        assert_eq!(Marks::load(&dir).json(), marks.json());
        assert!(is_line("5\ta") && !is_line("5\t ") && !is_line("x\ta") && !is_line("5"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
