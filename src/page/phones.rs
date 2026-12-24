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
/// Letters of the key of a device whose messages go closed. The ones of the programs that cannot do it,
/// like Home Assistant, are shorter and only open the reading of now.
const CLOSED: usize = 32;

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
    /// The number of the last thing that it asked to do. Each one is higher than the one before, so
    /// repeating what somebody copied does nothing.
    count: u64,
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
            count: 0,
        })
    }

    fn line(&self) -> String {
        let Self {
            id,
            key,
            seen,
            kind,
            name,
            ..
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
    pub fn load(dir: &Path) -> Self {
        let path = dir.join(FILE);
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        Self {
            all: text.lines().filter_map(Phone::parse).collect(),
            path,
        }
    }

    /// A failed write only means asking for the code again one day.
    fn save(&self) {
        let lines: String = self.all.iter().map(Phone::line).collect();
        let _ = disk::save(&self.path, &lines);
    }

    /// The key of one of them, if its messages go closed.
    pub fn key_of(&self, id: u64) -> Option<&str> {
        let phone = self.all.iter().find(|p| p.id == id)?;
        (phone.key.len() == CLOSED).then_some(&phone.key)
    }

    /// Whether this is the first time that it asks for this.
    pub fn is_new(&mut self, id: u64, count: u64) -> bool {
        let phone = self.all.iter_mut().find(|p| p.id == id);
        phone.is_some_and(|phone| {
            let new = count > phone.count;
            phone.count = phone.count.max(count);
            new
        })
    }

    /// Whose key it is, of the ones that go in the open. All of them are looked at, for the same reason
    /// as in `same_key`.
    pub fn find(&self, key: &str) -> Option<u64> {
        let mut found = None;
        for phone in self.all.iter().filter(|p| p.key.len() != CLOSED) {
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
            count: 0,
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

    /// `[{"id", "name", "kind", "seen", "ip", "closed"}]`, never with their keys. `closed`: nobody else can
    /// read what goes to it. `here` tells the address of one that is looking now.
    pub fn json(&self, here: impl Fn(u64) -> Option<String>) -> String {
        json::list(self.all.iter().map(|p| {
            format!(
                r#"{{"id":{},"name":{},"kind":{},"seen":{},"ip":{},"closed":{}}}"#,
                p.id,
                json::text(&p.name),
                json::text(&p.kind),
                p.seen,
                json::text_or_null(here(p.id).as_deref()),
                p.key.len() == CLOSED
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let mut phones = Phones::load(&dir);
        let [ana, tele] = [1, 2].map(|n| phones.admit(key(n), "iPhone", 5_000_000));
        assert!(ana != tele && phones.find(&key(1)) == Some(ana));
        assert!(phones.change(&format!("name\n{ana}\n  iPhone\t de  Ana ")));
        phones.see(ana, 100 * DAY);

        let mut again = Phones::load(&dir);
        assert_eq!(again.all, phones.all);
        let shown = again.json(|id| (id == ana).then(|| "10.0.0.7".into()));
        assert!(shown.contains(r#""name":"iPhone de Ana","kind":"iPhone","seen":8640000,"ip":"10.0.0.7","closed":false"#), "{shown}");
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
        assert_eq!(Phones::load(&dir).all, again.all);
        assert!(again.change("drop\nall") && again.find(&key(2)).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_ones_that_go_closed_never_show_their_key() {
        let dir = folder("closed");
        let mut phones = Phones::load(&dir);
        let long = key(1) + &key(2);
        let [ana, script] = [long.as_str(), &key(3)].map(|key| phones.admit(key.into(), "", 5_000));
        assert_eq!(
            (phones.find(&long), phones.key_of(ana)),
            (None, Some(&*long))
        );
        assert_eq!(
            (phones.find(&key(3)), phones.key_of(script)),
            (Some(script), None)
        );
        // What was asked once cannot be asked again by whoever copied it.
        let asked = [5, 5, 4, 6, 6].map(|count| phones.is_new(ana, count));
        assert_eq!(asked, [true, false, false, true, false]);
        assert!(!phones.is_new(99, 7));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn there_is_always_room_for_one_more() {
        let dir = folder("many");
        let mut phones = Phones::load(&dir);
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
