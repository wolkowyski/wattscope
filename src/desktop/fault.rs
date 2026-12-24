//! What happens when something inside wattscope goes wrong. It is written down, so that it can be
//! fixed, and the program opens again by itself: a meter that stops without a word is of no use.

use std::io::Write;
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::desktop::{tray, window};
use crate::say;
use crate::win::moment_name;

/// How it is started after a failure: the one before still has its port for an instant.
pub const AGAIN: &str = "--again";
pub const LEAVING: Duration = Duration::from_secs(1);
/// A line for each failure: when, which version, where and what.
const FILE: &str = "errors.txt";
/// Bytes. It starts over from there, and nobody reads that many.
const LONGEST: u64 = 32 * 1024;
/// How many of them go in the report.
const LATEST: usize = 5;
/// One that fails before this would only fail again.
const SOON: Duration = Duration::from_secs(60);

static BROKEN: AtomicBool = AtomicBool::new(false);
static OPENED: OnceLock<Instant> = OnceLock::new();

/// From here on, whatever fails is written down in the folder of the data.
pub fn watch(dir: PathBuf) {
    let _ = OPENED.set(Instant::now());
    let usual = take_hook();
    set_hook(Box::new(move |what| {
        let text = what.to_string();
        // The rest find out by not getting what the first one left locked: it is the one to fix.
        if !text.contains("PoisonError") {
            write_down(&dir, &text);
        }
        usual(what);
    }));
}

fn write_down(dir: &Path, what: &str) {
    let path = dir.join(FILE);
    let long = std::fs::metadata(&path).is_ok_and(|about| about.len() > LONGEST);
    let file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(!long)
        .truncate(long)
        .open(path);
    let words: Vec<&str> = what.split_whitespace().collect();
    let (when, version) = (moment_name(), env!("CARGO_PKG_VERSION"));
    let line = format!("{when}, {version}: {}\n", words.join(" "));
    // There is nobody left to tell if this fails too.
    let _ = file.and_then(|mut file| file.write_all(line.as_bytes()));
}

/// The latest ones, for the report.
pub fn latest(dir: &Path) -> Vec<String> {
    let text = std::fs::read_to_string(dir.join(FILE)).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    let from = lines.len().saturating_sub(LATEST);
    lines[from..].iter().map(|line| line.to_string()).collect()
}

/// Runs what has to go on for as long as the program does. If it ends, it is because it failed.
pub fn keep(work: impl FnOnce() + Send + 'static) {
    std::thread::spawn(move || {
        let _ = catch_unwind(AssertUnwindSafe(work));
        BROKEN.store(true, Ordering::Relaxed);
    });
}

/// Some part of the program is no longer there, and the rest makes no sense without it.
pub fn is_broken() -> bool {
    BROKEN.load(Ordering::Relaxed)
}

/// Opens the program again in place of this one, or tells that it is of no use.
pub fn start_over() -> ! {
    let lasted = OPENED.get().is_some_and(|since| since.elapsed() >= SOON);
    let again = || {
        let exe = std::env::current_exe()?;
        Command::new(exe).arg(AGAIN).args(window::if_open()).spawn()
    };
    if !lasted || again().is_err() {
        tray::show_error(&say!(
            "wattscope tuvo una falla y se cerró. Lo que pasó quedó anotado en %LOCALAPPDATA%\\wattscope\\{FILE}.",
            "wattscope failed and closed. What happened is written down in %LOCALAPPDATA%\\wattscope\\{FILE}."
        ));
    }
    std::process::exit(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_failure_is_a_line_and_the_report_has_the_latest() {
        let dir = std::env::temp_dir().join(format!("wattscope-fault-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(latest(&dir).is_empty());
        for n in 0..7 {
            write_down(
                &dir,
                &format!("panicked at src\\some.rs:{n}:5:\nit was not there"),
            );
        }
        let lines = latest(&dir);
        assert_eq!(lines.len(), LATEST);
        assert!(lines[4].ends_with(r"panicked at src\some.rs:6:5: it was not there"));
        // It never grows without an end.
        std::fs::write(dir.join(FILE), "x\n".repeat(LONGEST as usize)).unwrap();
        write_down(&dir, "the last one");
        assert_eq!(latest(&dir).len(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
