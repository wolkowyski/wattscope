//! Everything that wattscope keeps, as one text file that the user can put away or take to another
//! PC. The key of the phones stays out: whoever has the file must not get in with it.

use std::path::Path;

use crate::config::{self, Config};
use crate::disk;
use crate::hardware::learned;
use crate::record::history::{self, History};
use crate::record::marks;
use crate::record::programs::{self, Programs};
use crate::record::session;
use crate::record::trial;
use crate::say;

const TITLE: &str = "wattscope backup 1";
/// Before each file goes its name, on a line that none of them could have.
const MARK: &str = "## ";
/// How the files that a backup replaces are called from then on.
const REPLACED: &str = "bak";

type IsWhole = fn(&str) -> bool;
/// The history, the finished sessions, the programs, the tests and the marks, and what tells whether
/// one of their lines is whole.
const MEASURED: [(&str, IsWhole); 5] = [
    (history::FILE, History::is_line),
    (session::FINISHED, session::is_line),
    (programs::FILE, Programs::is_line),
    (trial::FILE, trial::is_line),
    (marks::FILE, marks::is_line),
];

pub fn make(dir: &Path, config: &Config) -> String {
    let mut text = format!("{TITLE}\n");
    for (name, is_whole) in MEASURED {
        text += &format!("{MARK}{name}\n");
        let content = std::fs::read_to_string(dir.join(name)).unwrap_or_default();
        for line in content.lines().filter(|line| is_whole(line)) {
            text += line;
            text.push('\n');
        }
    }
    text += &format!("{MARK}{}\n{}", config::FILE, config.without_key().text());
    text
}

/// The settings and the files of a backup, if it is one.
type Parts<'a> = (Config, Vec<(&'static str, &'a str)>);

fn read(text: &str) -> Option<Parts<'_>> {
    let text = text.trim_start_matches('\u{feff}').strip_prefix(TITLE)?;
    let part = |name: &str| {
        let (_, rest) = text.split_once(&format!("\n{MARK}{name}"))?;
        // From the end of the line, which goes too: it is also the start of the next name.
        let rest = &rest[rest.find('\n')?..];
        Some(rest.split(&format!("\n{MARK}")).next()?.trim())
    };
    let config = Config::parse(part(config::FILE)?).ok()?;
    let files = MEASURED.into_iter().map(|(name, is_whole)| {
        // One made before there were tests or marks does not have them.
        let newer = [trial::FILE, marks::FILE].contains(&name);
        let content = part(name).or(newer.then_some(""))?;
        content.lines().all(is_whole).then_some((name, content))
    });
    Some((config, files.collect::<Option<_>>()?))
}

/// Puts the files of a backup in their place. What was there stays beside them, in case it was a
/// mistake. Returns the settings, that the caller has to save.
pub fn restore(dir: &Path, text: &str) -> Result<Config, String> {
    let Some((config, files)) = read(text) else {
        return Err(say!(
            "Ese archivo no es un respaldo de wattscope, o está incompleto.",
            "That file is not a backup of wattscope, or it is not complete."
        ));
    };
    let failed = |e: std::io::Error| {
        say!(
            "No se pudo restaurar: {e}",
            "The backup could not be restored: {e}"
        )
    };
    std::fs::create_dir_all(dir).map_err(failed)?;
    for (name, content) in files {
        let path = dir.join(name);
        if path.exists() {
            std::fs::rename(&path, path.with_extension(REPLACED)).map_err(failed)?;
        }
        disk::save(&path, &format!("{content}\n")).map_err(failed)?;
    }
    Ok(config)
}

/// Deletes what was measured, and what a backup had replaced. The settings stay.
pub fn forget(dir: &Path) -> Result<(), String> {
    let names = MEASURED.iter().map(|(name, _)| *name);
    names
        .chain([learned::LAPTOP, learned::MEMORY])
        .try_for_each(|name| delete(dir, name))
}

/// Deletes one of the files, and the one that a backup had replaced.
pub fn delete(dir: &Path, name: &str) -> Result<(), String> {
    let path = dir.join(name);
    let beside = [REPLACED, disk::UNFINISHED].map(|name| path.with_extension(name));
    for path in beside.into_iter().chain([path]) {
        match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return Err(say!(
                    "No se pudo borrar: {e}",
                    "It could not be deleted: {e}"
                ));
            }
            _ => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_backup_brings_everything_back_except_the_key() {
        let dir = std::env::temp_dir().join(format!("wattscope-backup-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let old = "\n1800000000,12.5000\n1800000300,3.2500,300,40.0,,,\n18000"; // the last one cut short
        let line = "5\tUna ## partida\t\"start\":5,\"end\":9,\"energy\":[1.00],\"parts\":{}";
        std::fs::write(dir.join(history::FILE), old).unwrap();
        std::fs::write(dir.join(session::FINISHED), format!("{line}\n")).unwrap();
        let program = "1800000300\tcs2.exe\tCounter-Strike 2\t300\t3\t3\t3\t4\t60\t0\t2";
        std::fs::write(dir.join(programs::FILE), format!("\n{program}")).unwrap();
        std::fs::write(dir.join(marks::FILE), "1800000300\tPasta térmica\n").unwrap();
        let config = Config::parse("tariff=297\nphone=abcdefgh23456789").unwrap();
        let text = make(&dir, &config);
        assert!(!text.contains("abcdefgh23456789") && text.contains(program));
        assert!(text.contains("\tPasta térmica\n"));

        forget(&dir).unwrap();
        assert!(!dir.join(history::FILE).exists());
        // Some editors and mails change the line breaks.
        let config = restore(&dir, &text.replace('\n', "\r\n")).unwrap();
        assert_eq!(
            (config.phone.is_none(), config.text()),
            (true, {
                let same = Config::parse("tariff=297").unwrap();
                same.text()
            })
        );
        assert_eq!(make(&dir, &config).replace('\r', ""), text);

        // Something else, or a backup cut short, changes nothing.
        let (cut, _) = text.split_once("\n## config.txt").unwrap();
        for bad in ["", "hola", cut, &text.replace("12.5", "x")] {
            assert!(restore(&dir, bad).is_err(), "{bad}");
        }
        assert_eq!(make(&dir, &config).replace('\r', ""), text);
        restore(&dir, &text).unwrap();
        assert!(dir.join("history.bak").exists());

        // Somebody who never used the programs, the sessions nor the tests has only the history.
        forget(&dir).unwrap();
        std::fs::write(dir.join(history::FILE), old).unwrap();
        let text = make(&dir, &config);
        restore(&dir, &text).unwrap();
        assert_eq!(make(&dir, &config), text);
        let older = text.replace("## trials.txt\n", ""); // from a version without tests nor marks
        let older = older.replace("## marks.txt\n", "");
        restore(&dir, &older).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
