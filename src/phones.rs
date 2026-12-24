//! The phones and other devices that may look at this PC. Each one has a key of its own, so one of
//! them can be shown the door without a word to the rest. What the screen shows is an invitation:
//! it lets a single device in, and then there is another one.

use std::path::{Path, PathBuf};

use crate::disk;
use crate::json;

/// One line per device: when it came in, its key, when it was seen, what it is and its name,
/// separated by tabs. It is not in the backups: whoever has it can look.
const FILE: &str = "phones.txt";
/// When one more comes in, the one that has been away for the longest leaves.
const MANY: usize = 24;
const MAX_NAME: usize = 40;
/// Unix seconds. That somebody is here is only noted from one hour to the next, so that the list
/// stays still while they look, and the file only says which day it was.
const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
/// The place of the ones that came in when all of them shared a key, up to version 0.13.
pub const SHARED: u64 = 0;

#[derive(Clone, Debug, PartialEq)]
pub struct Phone {
    /// When it came in, in Unix milliseconds. It also tells one from another.
    pub id: u64,
    key: String,
    /// When it was last here, in Unix time.
    seen: u64,
    /// What its browser says it is.
    kind: String,
    /// How the user calls it.
    name: String,
}

impl Phone {
    fn parse(line: &str) -> Option<Self> {
        let mut fields = line.split('\t');
        let id = fields.next()?.parse().ok()?;
        let key: String = fields.next()?.into();
        let seen = fields.next()?.parse().ok()?;
        let (kind, name) = (fields.next()?.into(), fields.next()?.into());
        (key.len() >= 16).then_some(Self {
            id,
            key,
            seen,
            kind,
            name,
        })
    }

    fn line(&self) -> String {
        let Self {
            id,
            key,
            seen,
            kind,
            name,
        } = self;
        format!("{id}\t{key}\t{seen}\t{kind}\t{name}\n")
    }
}

/// Without stopping at the first difference, so the time it takes says nothing about the key.
pub fn same_key(given: &str, key: &str) -> bool {
    let differences = given.bytes().zip(key.bytes()).map(|(a, b)| a ^ b);
    given.len() == key.len() && differences.fold(0, |all, d| all | d) == 0
}

pub struct Phones {
    path: PathBuf,
    all: Vec<Phone>,
}

impl Phones {
    /// `shared`: the key that all of them had in an older version. Who came in with it stays in.
    pub fn load(dir: &Path, shared: Option<&str>) -> Self {
        let path = dir.join(FILE);
        let text = std::fs::read_to_string(&path).ok();
        let first = text.is_none();
        let lines = text.iter().flat_map(|text| text.lines());
        let mut phones = Self {
            all: lines.filter_map(Phone::parse).collect(),
            path,
        };
        if first && let Some(key) = shared {
            phones.all.push(Phone {
                id: SHARED,
                key: key.into(),
                seen: 0,
                kind: String::new(),
                name: String::new(),
            });
            phones.save();
        }
        phones
    }

    /// A failed write only means asking for the code again one day.
    fn save(&self) {
        let lines: String = self.all.iter().map(Phone::line).collect();
        let _ = disk::save(&self.path, &lines);
    }

    /// Whose key it is. All of them are looked at, for the same reason as in `same_key`.
    pub fn find(&self, key: &str) -> Option<u64> {
        let mut found = None;
        for phone in &self.all {
            if same_key(key, &phone.key) {
                found = Some(phone.id);
            }
        }
        found
    }

    /// Lets one in with a key that is only for it. `now` is in Unix milliseconds.
    pub fn admit(&mut self, key: String, kind: &str, now: u64) -> u64 {
        if self.all.len() >= MANY {
            let away = self.all.iter().enumerate().min_by_key(|(_, p)| p.seen);
            if let Some((i, _)) = away {
                self.all.remove(i);
            }
        }
        let last = self.all.iter().map(|p| p.id).max().unwrap_or(0);
        let id = now.max(last + 1);
        self.all.push(Phone {
            id,
            key,
            seen: now / 1000,
            kind: kind.into(),
            name: String::new(),
        });
        self.save();
        id
    }

    /// It is here at this Unix time.
    pub fn see(&mut self, id: u64, now: u64) {
        if let Some(phone) = self.all.iter_mut().find(|p| p.id == id) {
            let before = phone.seen;
            if before / HOUR != now / HOUR {
                phone.seen = now;
            }
            if before / DAY != now / DAY {
                self.save();
            }
        }
    }

    /// `drop` and which one, or `all`; or `name`, which one and how to call it. Tells whether there
    /// was something to do.
    pub fn change(&mut self, order: &str) -> bool {
        let mut lines = order.lines();
        let (what, which) = (lines.next(), lines.next().unwrap_or_default());
        let id: Option<u64> = which.parse().ok();
        let before = self.all.clone();
        match what {
            Some("drop") if which == "all" => self.all.clear(),
            Some("drop") => self.all.retain(|p| Some(p.id) != id),
            Some("name") => {
                let words = lines.next().unwrap_or_default().split_whitespace();
                let name = words.collect::<Vec<_>>().join(" ");
                if let Some(phone) = self.all.iter_mut().find(|p| Some(p.id) == id) {
                    phone.name = name.chars().take(MAX_NAME).collect();
                }
            }
            _ => {}
        }
        let changed = self.all != before;
        if changed {
            self.save();
        }
        changed
    }

    /// `[{"id", "name", "kind", "seen", "ip", "encrypted"}]`, never with their keys. `here` tells the
    /// address of one that is looking now and whether nobody else can read what goes to it.
    pub fn json(&self, here: impl Fn(u64) -> Option<(String, bool)>) -> String {
        json::list(self.all.iter().map(|p| {
            let (ip, encrypted) = here(p.id).unzip();
            format!(
                r#"{{"id":{},"name":{},"kind":{},"seen":{},"ip":{},"encrypted":{}}}"#,
                p.id,
                json::text(&p.name),
                json::text(&p.kind),
                p.seen,
                json::text_or_null(ip.as_deref()),
                encrypted.unwrap_or(false)
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIRST: &str = "abcdefgh23456789";

    fn folder(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("wattscope-{name}-{}", std::process::id()))
    }

    fn key(n: usize) -> String {
        format!("key{n:013}")
    }

    #[test]
    fn a_key_has_to_match_whole() {
        assert!(same_key("abcd", "abcd"));
        assert!(!same_key("abcx", "abcd") && !same_key("abc", "abcd") && !same_key("", "abcd"));
    }

    #[test]
    fn one_goes_away_and_the_others_stay() {
        let dir = folder("phones");
        let mut phones = Phones::load(&dir, None);
        let [ana, tele] = [1, 2].map(|n| phones.admit(key(n), "iPhone", 5_000_000));
        assert!(ana != tele && phones.find(&key(1)) == Some(ana));
        assert!(phones.change(&format!("name\n{ana}\n  iPhone\t de  Ana ")));
        phones.see(ana, 100 * DAY);

        let mut again = Phones::load(&dir, Some(FIRST));
        assert_eq!(
            again.all, phones.all,
            "the old key is only for the first time"
        );
        let shown = again.json(|id| (id == ana).then(|| ("10.0.0.7".into(), true)));
        assert!(shown.contains(r#""name":"iPhone de Ana","kind":"iPhone","seen":8640000,"ip":"10.0.0.7","encrypted":true"#), "{shown}");
        assert!(
            shown.contains(r#""ip":null"#) && !shown.contains("key0"),
            "{shown}"
        );

        assert!(again.change(&format!("drop\n{ana}")));
        assert!(
            !again.change(&format!("drop\n{ana}")) && !again.change("drop\n") && !again.change("x")
        );
        assert_eq!(
            (again.find(&key(1)), again.find(&key(2))),
            (None, Some(tele))
        );
        assert_eq!(Phones::load(&dir, None).all, again.all);
        assert!(again.change("drop\nall") && again.find(&key(2)).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn who_came_in_with_the_shared_key_stays_in() {
        let dir = folder("shared");
        let mut phones = Phones::load(&dir, Some(FIRST));
        assert_eq!(phones.find(FIRST), Some(SHARED));
        assert_eq!(
            Phones::load(&dir, Some("zzzzefgh23456789")).find(FIRST),
            Some(SHARED)
        );
        // Without it, a file that is empty is not the first time.
        phones.change(&format!("drop\n{SHARED}"));
        assert_eq!(Phones::load(&dir, Some(FIRST)).find(FIRST), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn there_is_always_room_for_one_more() {
        let dir = folder("many");
        let mut phones = Phones::load(&dir, None);
        let ids: Vec<u64> = (0..MANY).map(|n| phones.admit(key(n), "", 1000)).collect();
        for id in ids.iter().filter(|id| **id != ids[3]) {
            phones.see(*id, 9 * DAY);
        }
        phones.admit(key(MANY), "", 2000);
        assert_eq!((phones.all.len(), phones.find(&key(3))), (MANY, None));
        assert!(phones.find(&key(0)).is_some());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
