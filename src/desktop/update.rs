//! Whether there is a newer version, and putting it in the place of this one. The first is only asked
//! if the user wants it, and the second only when they press the button.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use crate::desktop::alerts::{Notice, notice};
use crate::desktop::{github, window};
use crate::disk::UNFINISHED;
use crate::json;
use crate::say;

/// How the new version is opened when it takes the place of this one.
pub const RENEWED: &str = "--updated";
/// How the file of the one before is called until it closes.
const FORMER: &str = "old";
/// It closes the one before in a moment. After this, it is not going to.
const TO_OPEN: Duration = Duration::from_secs(20);
/// The version that Windows already told about, so that it does not insist every day.
const FILE: &str = "update.txt";
pub const CURRENT: &str = env!("CARGO_PKG_VERSION");

/// What is known about the latest version.
#[derive(Clone, Default)]
pub struct Newest {
    /// When GitHub answered, in Unix time.
    checked: Option<u64>,
    version: Option<String>,
    error: Option<String>,
}

impl Newest {
    /// Asks, and tells what to say if there is a version that was never told.
    pub fn check(
        &mut self,
        answer: Result<String, String>,
        now: u64,
        dir: &Path,
    ) -> Option<Notice> {
        match answer {
            Err(e) => {
                self.error = Some(e);
                None
            }
            Ok(version) => {
                (self.checked, self.error) = (Some(now), None);
                let told = std::fs::read_to_string(dir.join(FILE)).unwrap_or_default();
                let news = is_older(CURRENT, &version) && told.trim() != version;
                let _ = news.then(|| std::fs::write(dir.join(FILE), &version));
                self.version = Some(version.clone());
                news.then(|| {
                    notice(
                        now,
                        ["Hay una versión nueva", "There is a new version"],
                        format!("Salió wattscope {version} y tenés la {CURRENT}."),
                        format!("wattscope {version} is out and you have {CURRENT}."),
                    )
                })
            }
        }
    }

    /// The latest one, if it is newer than this one.
    pub fn newer(&self) -> Option<&str> {
        self.version.as_deref().filter(|v| is_older(CURRENT, v))
    }

    /// `{"checked", "version", "newer", "error"}`
    pub fn json(&self) -> String {
        let newer = self.newer().is_some();
        format!(
            r#"{{"checked":{},"version":{},"newer":{newer},"error":{}}}"#,
            self.checked.map_or("null".into(), |t| t.to_string()),
            json::text_or_null(self.version.as_deref()),
            json::text_or_null(self.error.as_deref()),
        )
    }
}

pub fn is_older(version: &str, than: &str) -> bool {
    let numbers = |v: &str| {
        v.split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect::<Vec<u32>>()
    };
    numbers(version) < numbers(than)
}

/// Puts that version in the place of this one and opens it. If all goes well this does not come back:
/// the new one closes this one, as when it is opened by hand.
pub fn install(version: &str) -> Result<(), String> {
    let program = github::download(version)?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let failed = |what: String| {
        say!(
            "No se pudo cambiar el programa ({what}). Descargala desde GitHub y abrila.",
            "The program could not be replaced ({what}). Download it from GitHub and open it."
        )
    };
    replace(&exe, &program).map_err(|e| failed(e.to_string()))?;
    let mut again = Command::new(&exe);
    let opened = again.arg(RENEWED).args(window::if_open()).spawn();
    let ended = opened.map(|mut child| {
        let since = Instant::now();
        while since.elapsed() < TO_OPEN {
            if child.try_wait().is_ok_and(|end| end.is_some()) {
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        let _ = child.kill();
        let _ = child.wait(); // its file cannot be moved until then
    });
    // It is still this one: the one that was, back to its place.
    let _ = std::fs::remove_file(&exe);
    let _ = std::fs::rename(exe.with_extension(FORMER), &exe);
    Err(failed(ended.err().map_or_else(
        || say!("la nueva no arrancó", "the new one did not start"),
        |e| e.to_string(),
    )))
}

/// Windows lets a program that is running change its name, but not what it says.
fn replace(exe: &Path, program: &[u8]) -> std::io::Result<()> {
    let [fresh, former] = [UNFINISHED, FORMER].map(|end| exe.with_extension(end));
    let written = File::create(&fresh).and_then(|mut file| {
        file.write_all(program)?;
        file.sync_all()
    });
    let moved = written.and_then(|()| {
        if former.exists() {
            fs::remove_file(&former)?;
        }
        fs::rename(exe, &former)
    });
    let done = moved.and_then(|()| {
        fs::rename(&fresh, exe).inspect_err(|_| {
            let _ = fs::rename(&former, exe);
        })
    });
    done.inspect_err(|_| {
        let _ = fs::remove_file(&fresh);
    })
}

/// Deletes the version that was here before, when it ends closing.
pub fn tidy() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    std::thread::spawn(move || {
        let former = exe.with_extension(FORMER);
        (0..30).any(|_| {
            std::thread::sleep(Duration::from_secs(1));
            !former.exists() || fs::remove_file(&former).is_ok()
        })
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_by_number() {
        assert!(is_older("0.3.0", "0.10.0") && is_older("0.9.9", "1.0.0"));
        assert!(!is_older("0.4.0", "0.4.0") && !is_older("0.4.1", "0.4.0"));
    }

    #[test]
    fn the_new_program_takes_the_place_of_the_other_one() {
        let dir = std::env::temp_dir().join(format!("wattscope-renew-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("wattscope.exe");
        let says = |name: &str| fs::read_to_string(dir.join(name)).ok();
        fs::write(&exe, "one").unwrap();
        fs::write(dir.join("wattscope.old"), "zero").unwrap(); // what an interrupted one left
        replace(&exe, b"two").unwrap();
        assert_eq!(says("wattscope.exe").as_deref(), Some("two"));
        assert_eq!(says("wattscope.old").as_deref(), Some("one"));
        assert_eq!(says("wattscope.new"), None);
        // If it cannot be done, everything stays as it was.
        fs::remove_file(dir.join("wattscope.old")).unwrap();
        fs::create_dir(dir.join("wattscope.old")).unwrap();
        assert!(replace(&exe, b"three").is_err());
        assert_eq!(says("wattscope.exe").as_deref(), Some("two"));
        assert_eq!(says("wattscope.new"), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn each_new_version_is_told_once() {
        let dir = std::env::temp_dir().join(format!("wattscope-update-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut newest = Newest::default();
        assert!(newest.check(Ok(CURRENT.into()), 1, &dir).is_none());
        assert!(newest.check(Ok("99.0.0".into()), 2, &dir).is_some());
        // Neither the next day nor after opening it again.
        assert!(newest.check(Ok("99.0.0".into()), 3, &dir).is_none());
        let mut again = Newest::default();
        assert!(again.check(Ok("99.0.0".into()), 4, &dir).is_none());
        assert!(again.json().contains(r#""newer":true"#));
        // A failure does not forget what was known.
        assert!(again.check(Err("x".into()), 5, &dir).is_none());
        assert!(again.json().contains(r#""version":"99.0.0""#));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
