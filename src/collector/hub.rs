//! What all the threads share: the latest samples, the history and the settings, and what the page and the
//! icon ask for.

use std::collections::VecDeque;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::config::{self, Config};
use crate::desktop::alerts::{self, Alerts, Notice};
use crate::desktop::fault;
use crate::desktop::finish::Finish;
use crate::desktop::github;
use crate::desktop::update::{self, Newest};
use crate::hardware::estimate::Range;
use crate::hardware::inventory::smbios;
use crate::hardware::learned::Learned;
use crate::json;
use crate::lang;
use crate::page::peers::Peer;
use crate::page::phones::{Phones, same_key};
use crate::record::backup;
use crate::record::history::{self, Energy, History};
use crate::record::marks::Marks;
use crate::record::programs::{self, Programs};
use crate::record::session::Sessions;
use crate::record::trial::{Seen, Trials};
use crate::say;
use crate::win::{
    can_sleep, clock_skew, currency_sign, day_name, on_battery, sleeps_after, start_of_month,
    start_of_today, start_of_week, suspend,
};

/// A phone gets a reading this often: it is enough to look at, and a third of the data.
const LIGHT: Duration = Duration::from_secs(3);

/// The summary of a week waits until this hour of Monday: before, it would only be in the way.
const MORNING: u64 = 9 * 3600;

/// What the last words take to leave. Windows gives a program two seconds before it sleeps.
const FAREWELL: Duration = Duration::from_millis(250);

/// State shared between the sampler, the browser connections and the tray icon.
pub struct Hub {
    pub(super) state: Mutex<State>,
    pub(super) updated: Condvar,
    /// The settings changed, so the next reading should not wait.
    pub(super) saved: Condvar,
    pub(super) data_dir: PathBuf,
    /// Pages open right now that want usage and temperatures.
    pub(super) watchers: AtomicUsize,
    /// The ones that are looking through the door of the phones.
    pub(super) visitors: Mutex<Vec<Visitor>>,
    /// The ones that may come in through it. If the state is needed too, that one goes first.
    pub(super) phones: Mutex<Phones>,
}

/// Who is looking from another device.
#[derive(Clone, PartialEq)]
pub struct Visitor {
    /// Which of the phones it is.
    phone: u64,
    ip: IpAddr,
    /// Unix time, in milliseconds: it tells apart two pages of the same phone.
    since: u128,
}

impl Visitor {
    pub fn new(phone: u64, ip: IpAddr) -> Self {
        let since = unix_time().as_millis();
        Self { phone, ip, since }
    }
}

/// Somebody that is looking at the page, while it lives.
pub struct Reader<'a> {
    hub: &'a Hub,
    /// Wants usage and temperatures, and not only the watts.
    pub(super) detail: bool,
    visitor: Option<Visitor>,
    /// The position of the latest news that it got, and when.
    sent: (u64, Option<Instant>),
}

impl Drop for Reader<'_> {
    fn drop(&mut self) {
        let one = usize::from(self.detail);
        self.hub.watchers.fetch_sub(one, Ordering::Relaxed);
        if let Some(visitor) = &self.visitor {
            let mut all = self.hub.visitors.lock().unwrap();
            if let Some(i) = all.iter().position(|v| v == visitor) {
                all.swap_remove(i);
            }
        }
    }
}

impl Reader<'_> {
    /// Waits for news and returns them as Server-Sent Events. Empty after a few seconds without any.
    pub fn next(&mut self) -> String {
        let (sent, at) = self.sent;
        let phone = self.visitor.is_some();
        let early = || phone && at.is_some_and(|at| at.elapsed() < LIGHT);
        let s = self.hub.state.lock().unwrap();
        let nothing = |s: &mut State| s.seq == sent || early() && !s.has_news(sent);
        let long = Duration::from_secs(5);
        let wait = self.hub.updated.wait_timeout_while(s, long, nothing);
        let (s, _) = wait.unwrap();
        let mut events = String::new();
        if s.meta_seq > sent {
            let meta = if phone { &s.phone_meta } else { &s.meta };
            events += &format!("event: meta\ndata: {meta}\n\n");
        }
        // A phone gets the latest one, and at the beginning, the ones before at the same pace.
        let last = s.samples.back().map_or(0, |(seq, _)| *seq);
        let each = LIGHT.as_secs().div_ceil(s.config.every().as_secs());
        let wanted = |seq: u64| !phone || seq == last || sent == 0 && seq.is_multiple_of(each);
        for (seq, json) in &s.samples {
            if *seq > sent && wanted(*seq) {
                events += &format!("data: {json}\n\n");
            }
        }
        if s.sessions.0 > sent {
            events += &format!("event: sessions\ndata: {}\n\n", s.sessions.1.json());
        }
        if s.alerts.0 > sent {
            events += &format!("event: alerts\ndata: {}\n\n", s.alerts.1.json());
        }
        if s.finish.0 > sent {
            events += &format!("event: finish\ndata: {}\n\n", s.finish.1.json());
        }
        if s.peers.0 > sent {
            events += &format!("event: peers\ndata: {}\n\n", s.peers.1);
        }
        if s.trials.0 > sent {
            let trials = s.trials.1.json(unix_time().as_secs());
            events += &format!("event: trial\ndata: {trials}\n\n");
        }
        if s.marks.0 > sent {
            events += &format!("event: marks\ndata: {}\n\n", s.marks.1.json());
        }
        if self.detail && s.detail.0 > sent {
            events += &format!("event: detail\ndata: {}\n\n", s.detail.1);
        }
        // Last, and only for who was already here: whoever comes later finds the PC back.
        if sent > 0 && s.farewell.0 > sent {
            events += &format!("event: bye\ndata: {}\n\n", s.farewell.1);
        }
        self.sent = (s.seq, Some(Instant::now()));
        events
    }
}

pub(super) struct State {
    pub(super) config: Config,
    /// Bumped on every save so the sampler rebuilds `meta`.
    pub(super) config_version: u64,
    pub(super) meta: String,
    /// The same without what a phone has no use for.
    pub(super) phone_meta: String,
    /// `seq` of the sample published right after the latest `meta`.
    pub(super) meta_seq: u64,
    pub(super) samples: VecDeque<(u64, String)>,
    /// Usage and temperatures with their `seq`: only the latest ones are worth sending.
    pub(super) detail: (u64, String),
    pub(super) seq: u64,
    pub(super) history: History,
    /// Only of a laptop.
    pub(super) learned: Learned,
    /// What HWiNFO measured in the memory, for when it is closed.
    pub(super) memory: Learned,
    /// Grows when the history changes as a whole, so that a page knows when to forget what it has.
    pub(super) history_edition: u32,
    /// The sessions and the records, with the `seq` of their latest news.
    pub(super) sessions: (u64, Sessions),
    pub(super) programs: Programs,
    /// What the history says about how this PC usually is, for the programs and the warnings.
    pub(super) usual: Usual,
    /// The same as in the sessions.
    pub(super) alerts: (u64, Alerts),
    /// Waiting for the tray icon to show them.
    pub(super) notices: VecDeque<Notice>,
    /// Waits until the PC ends what it is doing, with the `seq` of its latest news.
    pub(super) finish: (u64, Finish),
    /// When it goes to sleep, if somebody asked for it.
    pub(super) bedtime: Option<Instant>,
    /// How the other PCs are, as they answered.
    pub(super) peers: (u64, String),
    /// The guided tests, with the `seq` of their latest news.
    pub(super) trials: (u64, Trials),
    /// What the user wrote down in the history, with the `seq` of its latest news.
    pub(super) marks: (u64, Marks),
    /// Why the readings are about to stop, with its `seq`.
    pub(super) farewell: (u64, &'static str),
    /// The latest reading, as the tests need it.
    pub(super) seen: Seen,
    /// There is a video card to test.
    pub(super) has_gpu: bool,
    /// The part of `now_json` that changes with each reading.
    pub(super) brief: String,
    /// Latest smart plug reading and when it arrived.
    pub(super) outlet: Option<(f64, Instant)>,
    pub(super) plug_error: Option<String>,
    pub(super) newest: Newest,
}

impl State {
    /// Something other than one more reading happened after `sent`.
    fn has_news(&self, sent: u64) -> bool {
        let latest = [
            self.meta_seq,
            self.sessions.0,
            self.alerts.0,
            self.trials.0,
            self.marks.0,
            self.finish.0,
            self.peers.0,
            self.farewell.0,
        ];
        latest.iter().any(|seq| *seq > sent)
    }
}

/// What the icon next to the clock can say.
pub struct Summary {
    /// Best measured total, what the PC uses in all if it is known, and what the outlet gives meanwhile.
    pub watts: f64,
    pub total: Option<Range>,
    pub outlet: Option<Range>,
    /// The watt-hours of today at the outlet, and their cost if there is a price.
    pub energy: Range,
    pub cost: Option<Range>,
    /// How long the session that is running has lasted.
    pub session: Option<Duration>,
    pub testing: bool,
    /// Somebody wants to know when it ends what it is doing.
    pub waiting: bool,
}

impl Summary {
    /// What to show in a single figure: what is measured, or the middle of the estimate on a PC
    /// without a single meter.
    pub fn figure(&self) -> f64 {
        let guess = self.total.map_or(0.0, Range::middle);
        if self.watts > 0.0 { self.watts } else { guess }
    }
}

/// Worked out every few minutes: it is a month of hours.
#[derive(Default)]
pub(super) struct Usual {
    pub(super) quietest: [Option<f64>; 2],
    pub(super) alone: Option<f64>,
    /// What this month has cost, if there is a price.
    pub(super) spent: Option<f64>,
}

impl Usual {
    pub(super) fn of(history: &History, config: &Config, now: u64) -> Self {
        let prices = config.prices().zip(start_of_month());
        Self {
            quietest: history.quietest(now),
            alone: history.usual_alone(now),
            spent: prices.map(|(prices, since)| history.spent(since, &prices)[1].middle()),
        }
    }
}

pub(super) fn milliseconds(time: Duration) -> f64 {
    time.as_secs_f64() * 1000.0
}

pub fn unix_time() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

pub(super) fn load_history(dir: &Path) -> History {
    History::load(dir.into(), unix_time().as_secs(), clock_skew())
}

pub(super) fn load_programs(dir: &Path) -> Programs {
    Programs::load(dir, unix_time().as_secs(), clock_skew())
}

impl Hub {
    /// Somebody new is looking. `visitor` if it is from another device.
    pub fn read(&self, visitor: Option<Visitor>, detail: bool) -> Reader<'_> {
        self.watchers
            .fetch_add(usize::from(detail), Ordering::Relaxed);
        self.visitors.lock().unwrap().extend(visitor.clone());
        Reader {
            hub: self,
            detail,
            visitor,
            sent: (0, None),
        }
    }

    pub(super) fn is_visited(&self) -> bool {
        !self.visitors.lock().unwrap().is_empty()
    }

    /// The devices that may look, and from where the ones that are looking now do it.
    pub fn phones_json(&self) -> String {
        let looking = self.visitors.lock().unwrap().clone();
        self.phones.lock().unwrap().json(|id| {
            let here = looking.iter().find(|visitor| visitor.phone == id)?;
            Some(here.ip.to_string())
        })
    }

    /// Whose key it is, of the ones that go in the open, while the user wants phones here. It is a program,
    /// which never opens the page.
    pub fn program_of(&self, key: &str) -> Option<u64> {
        self.phone_key()?;
        let mut phones = self.phones.lock().unwrap();
        let id = phones.find(key)?;
        phones.see(id, unix_time().as_secs());
        Some(id)
    }

    /// The key of a phone, while the user wants phones here and this one among them.
    pub fn key_of_phone(&self, id: u64) -> Option<String> {
        self.phone_key()?;
        self.phones.lock().unwrap().key_of(id).map(String::from)
    }

    /// It showed that it has its key, so it is here right now. `count`: the number of what it asks to do.
    /// False if it had already asked for that.
    pub fn saw_phone(&self, id: u64, count: Option<u64>) -> bool {
        let mut phones = self.phones.lock().unwrap();
        phones.see(id, unix_time().as_secs());
        count.is_none_or(|count| phones.is_new(id, count))
    }

    /// Lets in whoever shows the invitation, which only works once: its number and its own key. `closed`:
    /// it can close what it sends.
    pub fn let_in(
        &self,
        shown: &str,
        kind: &str,
        from: IpAddr,
        closed: bool,
    ) -> Option<(u64, String)> {
        let mut s = self.state.lock().unwrap();
        let invited = s.config.phone.as_ref().is_some_and(|k| same_key(shown, k));
        if !invited {
            return None;
        }
        s.config.phone = Some(config::new_key());
        let _ = s.config.save(&self.data_dir); // the next one is asked for again if this fails
        let mut key = config::new_key();
        if closed {
            key += &config::new_key();
        }
        let now = unix_time();
        let mut phones = self.phones.lock().unwrap();
        let id = phones.admit(key.clone(), kind, now.as_millis() as u64);
        drop(phones);
        let told = alerts::came_in(now.as_secs(), kind, from);
        s.alerts.1.tell(vec![told.clone()]);
        s.alerts.0 = s.seq + 1;
        s.notices.push_back(told);
        s.config_version += 1; // the page gets the next invitation
        drop(s);
        self.saved.notify_all();
        Some((id, key))
    }

    /// Removes a phone or gives it a name.
    pub fn change_phones(&self, order: &str) {
        self.phones.lock().unwrap().change(order);
    }

    /// Adds another PC, `name|address|invitation`, once it lets this one in.
    pub fn add_peer(&self, text: &str) -> Result<(), String> {
        let peer = Peer::parse(text.trim());
        let peer = peer.ok_or_else(|| say!("Datos inválidos", "Invalid values"))?;
        let peer = peer.join()?;
        let others = self.state.lock().unwrap().config.peers.clone();
        let others = others.iter().filter(|p| p.address != peer.address);
        let all: Vec<String> = others.chain([&peer]).map(Peer::text).collect();
        self.save_config(&format!("peers={}", all.join(";")))
    }

    /// Whether a phone can begin, finish and name sessions.
    pub fn phone_controls(&self) -> bool {
        self.state.lock().unwrap().config.phone_control
    }

    pub fn summary(&self) -> Summary {
        let s = self.state.lock().unwrap();
        let prices = s.config.prices();
        let today = start_of_today().unwrap_or(u64::MAX);
        let [energy, cost] = s
            .history
            .spent(today, prices.as_deref().unwrap_or_default());
        Summary {
            watts: s.seen.watts,
            total: s.seen.total,
            outlet: s.seen.outlet,
            energy,
            cost: prices.map(|_| cost),
            session: s.sessions.1.running_for(unix_time()),
            testing: s.trials.1.is_running(),
            waiting: s.finish.1.is_armed(),
        }
    }

    /// Whether a phone can put the PC to sleep.
    pub fn phone_sleeps(&self) -> bool {
        self.state.lock().unwrap().config.phone_sleep
    }

    /// `on`, `sleep` to put it to sleep afterwards, or `off`.
    pub fn wait_for_the_end(&self, order: &str) {
        let mut s = self.state.lock().unwrap();
        s.bedtime = None;
        match order {
            "on" | "sleep" => {
                let now = unix_time().as_secs();
                s.finish.1.arm(now, order == "sleep");
            }
            _ => s.finish.1.disarm(),
        }
        s.finish.0 = s.seq + 1;
        s.config_version += 1; // the next reading brings the news, right away
        drop(s);
        self.saved.notify_all();
    }

    /// Puts the PC to sleep. The pages are told by Windows, when it is really about to happen.
    pub fn sleep(&self) -> Result<(), String> {
        suspend().then_some(()).ok_or_else(|| {
            say!(
                "Windows no dejó suspender la PC.",
                "Windows did not let the PC go to sleep."
            )
        })
    }

    /// What other programs of this PC, or of the house with the key, can read:
    /// `{"time", "watts", "outlet", "cpu", "gpu", "ram", "today", "month", "currency"}`.
    pub fn now_json(&self) -> String {
        let s = self.state.lock().unwrap();
        let prices = s.config.prices();
        let since = |start: Option<u64>| {
            let (start, prices) = (start?, prices.as_deref().unwrap_or_default());
            let [energy, cost] = s.history.spent(start, prices);
            let ends = |r: Range, digits| format!("[{:.digits$},{:.digits$}]", r.lo, r.hi);
            let cost = if prices.is_empty() {
                "null".into()
            } else {
                ends(cost, 2)
            };
            Some(format!(r#"{{"wh":{},"cost":{cost}}}"#, ends(energy, 1)))
        };
        let [today, month] =
            [start_of_today(), start_of_month()].map(|start| since(start).unwrap_or("null".into()));
        format!(
            r#"{{{}"today":{today},"month":{month},"currency":{}}}"#,
            s.brief,
            json::text(s.config.currency())
        )
    }

    /// Whether the user prefers the page in a window of its own.
    pub fn own_window(&self) -> bool {
        let config = self.state.lock().unwrap().config.clone();
        config.own_window()
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// Changes something from outside the page.
    pub fn change_config(&self, change: impl FnOnce(&mut Config)) {
        let mut config = self.state.lock().unwrap().config.clone();
        change(&mut config);
        let _ = self.save_config(&config.text()); // it was valid, and the disk can wait
    }

    pub fn currency(&self) -> String {
        self.state.lock().unwrap().config.currency().into()
    }

    pub fn plain_icon(&self) -> bool {
        self.state.lock().unwrap().config.plain_icon
    }

    /// Saves the last minutes before the program closes.
    pub fn flush(&self) {
        let mut s = self.state.lock().unwrap();
        let now = unix_time();
        s.history.flush(now.as_secs());
        s.learned.save();
        s.memory.save();
        s.programs.flush(now.as_secs());
        s.sessions.1.save_running(now.as_millis());
    }

    /// Saves, and tells the open pages why the readings stop. Without it, a PC that turns off leaves
    /// a phone waiting: nobody hangs up. `why`: `off`, `session`, `asleep` or `closed`.
    pub fn say_goodbye(&self, why: &'static str) {
        self.flush();
        let mut s = self.state.lock().unwrap();
        s.seq += 1;
        s.farewell = (s.seq, why);
        drop(s);
        self.updated.notify_all();
        std::thread::sleep(FAREWELL);
    }

    /// The next notice that Windows has not shown yet.
    pub fn next_notice(&self) -> Option<Notice> {
        self.state.lock().unwrap().notices.pop_front()
    }

    /// Tells that it failed and that it is back.
    pub fn say_it_failed(&self) {
        let told = alerts::back(unix_time().as_secs());
        let mut s = self.state.lock().unwrap();
        s.alerts.1.tell(vec![told.clone()]);
        s.alerts.0 = s.seq + 1;
        s.notices.push_back(told);
    }

    /// Whether something that it cannot do without has failed.
    pub fn is_broken(&self) -> bool {
        fault::is_broken() || self.state.is_poisoned() || self.phones.is_poisoned()
    }

    /// Shows one only to see how it looks.
    pub fn try_notice(&self) {
        let mut s = self.state.lock().unwrap();
        s.notices.push_back(alerts::sample());
    }

    /// Asks GitHub for the latest version, now. The page gets the answer with its settings.
    pub fn look_for_update(&self) -> Result<(), String> {
        let answer = github::latest();
        let mut s = self.state.lock().unwrap();
        let s = &mut *s;
        let news = s
            .newest
            .check(answer.clone(), unix_time().as_secs(), &self.data_dir);
        s.notices.extend(news);
        s.config_version += 1;
        self.saved.notify_all();
        answer.map(|_| ())
    }

    /// Puts the latest version in the place of this one. It only comes back if it could not.
    pub fn install_update(&self) -> Result<(), String> {
        static BUSY: AtomicBool = AtomicBool::new(false);
        let version = {
            let s = self.state.lock().unwrap();
            if s.trials.1.is_running() {
                return Err(say!(
                    "Hay una prueba en curso: esperá a que termine.",
                    "A test is running: wait until it is over."
                ));
            }
            s.newest.newer().map(String::from)
        };
        let Some(version) = version else {
            return Err(say!(
                "Ya tenés la última.",
                "You already have the latest one."
            ));
        };
        if BUSY.swap(true, Ordering::Relaxed) {
            return Err(say!(
                "Ya se está actualizando.",
                "It is already being updated."
            ));
        }
        let done = update::install(&version);
        BUSY.store(false, Ordering::Relaxed);
        done
    }

    /// `start` with its values in the next lines, or `stop`.
    pub fn trial(&self, order: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        let s = &mut *s;
        if let Some(values) = order.strip_prefix("start\n") {
            if on_battery() {
                return Err(say!(
                    "Enchufá la notebook: con batería usa menos y la prueba no serviría.",
                    "Plug the laptop in: on battery it uses less and the test would be of no use."
                ));
            }
            s.trials.1.start(values, s.has_gpu, &s.seen)?;
        } else {
            s.trials.1.stop();
        }
        // The next reading brings the news, right away.
        s.trials.0 = s.seq + 1;
        s.config_version += 1;
        self.saved.notify_all();
        Ok(())
    }

    pub fn programs_json(&self, from: u64, to: u64) -> String {
        let s = self.state.lock().unwrap();
        s.programs.json(from, to, s.usual.quietest)
    }

    pub fn working_programs_json(&self) -> String {
        self.state.lock().unwrap().programs.working_json()
    }

    pub fn used_programs_json(&self) -> String {
        self.state.lock().unwrap().programs.used_json()
    }

    pub fn fronts_json(&self, span: u64) -> String {
        let s = self.state.lock().unwrap();
        s.programs.fronts_json(unix_time().as_secs(), span)
    }

    /// Deletes what is known of the programs and nothing else.
    pub fn forget_programs(&self) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        backup::delete(&self.data_dir, programs::FILE)?;
        s.programs = load_programs(&self.data_dir);
        Ok(())
    }

    pub fn history_json(&self, since: u64) -> String {
        self.state.lock().unwrap().history.json(since)
    }

    /// Every few minutes between two moments.
    pub fn detail_json(&self, from: u64, to: u64) -> String {
        let pending = self.state.lock().unwrap().history.pending();
        history::detail(&self.data_dir, from, to, pending)
    }

    /// `{"can", "after", "times"}`: whether this PC knows how to sleep, after how many seconds
    /// Windows puts it to sleep, with 0 for never, and each time that it was left on since a moment.
    pub fn unused_json(&self, since: u64) -> String {
        let pending = self.state.lock().unwrap().history.pending();
        format!(
            r#"{{"can":{},"after":{},"times":{}}}"#,
            can_sleep(),
            json::number(sleeps_after().map(f64::from), 0),
            history::unused(&self.data_dir, since, clock_skew(), pending)
        )
    }

    pub fn trend_json(&self, span: u64) -> String {
        let s = self.state.lock().unwrap();
        s.history.trend_json(unix_time().as_secs(), span)
    }

    pub fn sessions_json(&self) -> String {
        self.state.lock().unwrap().sessions.1.finished_json()
    }

    /// `change` also gets this moment and the energy accumulated until now.
    pub fn change_sessions(&self, change: impl FnOnce(&mut Sessions, (u128, Energy))) {
        let mut s = self.state.lock().unwrap();
        let now = unix_time();
        // What is not on disk would be missing from the session after a power cut.
        s.history.flush(now.as_secs());
        let now = (now.as_millis(), s.history.total());
        change(&mut s.sessions.1, now);
        // It counts as news of the next reading, which comes right away.
        s.sessions.0 = s.seq + 1;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
    }

    /// Writes down, changes or deletes a mark of the history.
    pub fn change_marks(&self, order: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        s.marks.1.change(order, unix_time().as_secs())?;
        s.marks.0 = s.seq + 1; // with the next reading, which comes right away
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        Ok(())
    }

    pub fn backup(&self) -> String {
        let mut s = self.state.lock().unwrap();
        let now = unix_time().as_secs();
        s.history.flush(now);
        s.programs.flush(now);
        backup::make(&self.data_dir, &s.config)
    }

    /// Everything as a backup says, except the key of the phones.
    pub fn restore(&self, text: &str) -> Result<(), String> {
        self.replace_history(|config| {
            let mut restored = backup::restore(&self.data_dir, text)?;
            restored.phone = config.phone.clone();
            Ok(restored)
        })
    }

    /// Deletes everything measured so far.
    pub fn forget(&self) -> Result<(), String> {
        self.replace_history(|config| backup::forget(&self.data_dir).map(|()| config.clone()))
    }

    /// `change` replaces the files and tells the settings from then on.
    fn replace_history(
        &self,
        change: impl FnOnce(&Config) -> Result<Config, String>,
    ) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        if s.sessions.1.is_running() {
            return Err(say!(
                "Hay una sesión en curso: terminala primero.",
                "A session is running: finish it first."
            ));
        }
        s.history.flush(unix_time().as_secs());
        s.programs.flush(unix_time().as_secs());
        let config = change(&s.config);
        // Even if it failed, the files are what counts from now on.
        s.history = load_history(&self.data_dir);
        s.learned = Learned::laptop(&self.data_dir);
        s.memory = Learned::memory(&self.data_dir, &smbios().modules);
        s.programs = load_programs(&self.data_dir);
        s.trials = (s.seq + 1, Trials::load(&self.data_dir));
        s.marks = (s.seq + 1, Marks::load(&self.data_dir));
        s.history_edition += 1;
        s.sessions
            .1
            .replace(&self.data_dir, unix_time().as_millis());
        s.sessions.0 = s.seq + 1;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        self.save_config(&config?.text())
    }

    pub fn phone_key(&self) -> Option<String> {
        self.state.lock().unwrap().config.phone.clone()
    }

    /// Waits until the user lets the phones in (`true`) or stops doing it.
    pub fn wait_for_phones(&self, wanted: bool) {
        let s = self.state.lock().unwrap();
        let other = |s: &mut State| s.config.phone.is_some() != wanted;
        drop(self.saved.wait_while(s, other).unwrap());
    }

    /// `changes` has only the settings that are other now.
    pub fn save_config(&self, changes: &str) -> Result<(), String> {
        let mut s = self.state.lock().unwrap();
        let config = s.config.with(changes)?;
        config.save(&self.data_dir).map_err(|e| {
            say!(
                "No se pudo guardar: {e}",
                "The settings could not be saved: {e}"
            )
        })?;
        lang::choose(config.lang);
        if s.config.plug != config.plug {
            (s.outlet, s.plug_error) = (None, None);
        }
        if s.config.peers != config.peers {
            s.peers = (s.seq + 1, "[]".into()); // the new ones answer in a moment
        }
        s.usual = Usual::of(&s.history, &config, unix_time().as_secs());
        s.config = config;
        s.config_version += 1;
        drop(s);
        self.saved.notify_all();
        Ok(())
    }
}

impl State {
    /// The summary of the last whole week and its Monday, if it is time to tell it. `last`: the
    /// Monday of the one that was told before, or anything else.
    pub(super) fn week(&self, last: &str, now: u64) -> Option<(String, Notice)> {
        let [this, monday, before] = [0, 1, 2].map(start_of_week);
        let (this, monday) = (this?, monday?);
        let name = day_name(this);
        if now < this + MORNING || last == name {
            return None;
        }
        let prices = self.config.prices();
        let spent = |from, to| {
            let prices = prices.as_deref().unwrap_or_default();
            self.history.spent_between(from, to, prices)
        };
        let [energy, cost] = spent(monday, this);
        let currency = self.config.currency();
        let sign = || currency_sign(currency).unwrap_or_else(|| currency.into());
        // Half a week against a whole one would say nothing.
        let whole = before.filter(|t| self.history.first().is_some_and(|first| first <= *t));
        let week = alerts::Week {
            energy,
            cost: prices.is_some().then(|| (cost, sign())),
            on: self.history.time_on(monday, this),
            before: whole.map(|t| spent(t, monday)[0]),
        };
        // Without anything from that week there is nothing to tell.
        (energy.hi > 0.0).then(|| (name, alerts::week(now, &week)))
    }
}
