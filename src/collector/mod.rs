//! Reads every sensor every few seconds and keeps the latest samples, the history and the settings.
//! Rule of the house: a figure without a sensor behind it is a range, and the history keeps it apart
//! from what was measured.

mod hub;
mod readings;

use std::collections::VecDeque;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::config::{self, Config, PlugKind};
use crate::desktop::alerts::{self, Alerts, Moment};
use crate::desktop::fault;
use crate::desktop::finish::Finish;
use crate::desktop::update::Newest;
use crate::hardware::detail::{Cards, Detail};
use crate::hardware::estimate::Range;
use crate::hardware::inventory::smbios;
use crate::hardware::learned::Learned;
use crate::hardware::load::Load;
use crate::hardware::plug;
use crate::hardware::running::{Program, Running};
use crate::hardware::sources::HwinfoState;
use crate::json;
use crate::lang;
use crate::page::peers;
use crate::page::phones::Phones;
use crate::record::marks::Marks;
use crate::record::session::Sessions;
use crate::record::trend::Heat;
use crate::record::trial::{Seen, Trials};
use crate::win::{is_alone, is_untouched};

pub use hub::*;
use readings::*;

const SAMPLES: usize = 300;
/// The shortest time between two readings: rates mean nothing over less.
const TICK: Duration = Duration::from_secs(1);
/// Gaps longer than this, or than three readings, mean the PC was suspended: nothing is known
/// about them, so they add no energy.
const MAX_GAP: Duration = Duration::from_secs(10);
/// Without a key or the mouse for this long, and nothing playing or working, nobody uses the PC.
const LEFT_ALONE: Duration = Duration::from_secs(600);
/// How often to ask for a newer version, and when to try again if nobody answered.
const ASK: Duration = Duration::from_secs(24 * 3600);
const ASK_AGAIN: Duration = Duration::from_secs(3600);
/// How often to look at what the programs did. Their counters only grow, so nothing is missed.
const LOOK: Duration = Duration::from_secs(5);
/// How often to ask the other PCs, while somebody looks.
const ASK_PEERS: Duration = Duration::from_secs(4);
/// After the PC ends what it was doing, how long until it goes to sleep, if that was asked for.
const LAST_CALL: Duration = Duration::from_secs(60);

/// Loads what was saved and starts reading. The hub lives as long as the process.
pub fn start(data_dir: PathBuf) -> &'static Hub {
    static HUB: OnceLock<Hub> = OnceLock::new();
    let shared = Config::shared_key(&data_dir);
    let mut config = Config::load(&data_dir);
    let phones = Phones::load(&data_dir);
    if shared.is_some() {
        config.phone = Some(config::new_key()); // it was for everybody, and an invitation is for one
        let _ = config.save(&data_dir);
    }
    lang::choose(config.lang);
    let history = load_history(&data_dir);
    let usual = Usual::of(&history, &config, unix_time().as_secs());
    let hub = HUB.get_or_init(|| Hub {
        state: Mutex::new(State {
            config,
            config_version: 0,
            meta: String::new(),
            phone_meta: String::new(),
            meta_seq: 0,
            samples: VecDeque::new(),
            detail: (0, String::new()),
            seq: 0,
            history,
            learned: Learned::laptop(&data_dir),
            memory: Learned::memory(&data_dir, &smbios().modules),
            history_edition: 0,
            sessions: (1, Sessions::load(&data_dir, unix_time().as_millis())),
            programs: load_programs(&data_dir),
            usual,
            alerts: (0, Alerts::default()),
            notices: VecDeque::new(),
            finish: (1, Finish::default()),
            bedtime: None,
            peers: (0, String::new()),
            trials: (1, Trials::load(&data_dir)),
            marks: (1, Marks::load(&data_dir)),
            farewell: (0, ""),
            seen: Seen::default(),
            has_gpu: false,
            brief: String::new(),
            outlet: None,
            plug_error: None,
            newest: Newest::default(),
        }),
        updated: Condvar::new(),
        saved: Condvar::new(),
        data_dir,
        watchers: AtomicUsize::new(0),
        visitors: Mutex::new(Vec::new()),
        phones: Mutex::new(phones),
    });
    for worker in [sampler, plug_reader, updater, peer_reader] {
        fault::keep(move || worker(hub));
    }
    hub
}

/// One reading, as the page gets it.
struct Sample<'a> {
    /// Unix time, in milliseconds.
    now: u128,
    reading: &'a Reading,
    total: Option<Range>,
    balance: &'a Balance,
    plug: Option<f64>,
    plug_age: Option<Duration>,
    plug_error: Option<&'a str>,
    /// How many minutes the battery of a laptop has told about its other parts, and HWiNFO about the
    /// memory.
    learned: [u32; 2],
    heat: &'a Heat,
}

impl Sample<'_> {
    fn json(&self, s: &State) -> String {
        let Self {
            now,
            reading,
            total,
            balance,
            plug,
            plug_age,
            plug_error,
            learned,
            heat,
        } = *self;
        let range =
            |r: Option<Range>| r.map_or("null".into(), |r| format!("[{:.2},{:.2}]", r.lo, r.hi));
        let fans = reading.hwinfo.fans.iter();
        format!(
            r#"{{"t":{},"front":{},"cpu":{},"cores":{},"graphics":{},"gpus":{},"naps":{},"ram":{},"disks":{},"fans":{},"board":{},"learned":{},"memory":{},"busy":{},"rpm":{},"heat":{},"hwinfo":{},"hwinfo_ms":{},"hwinfo_age":{},"measured":{:.2},"total":{},"loss":{},"efficiency":{},"outlet":{},"plug":{},"plug_age":{},"rest":{},"used":[{}],"hour":{},"plug_error":{},"monitor":{},"battery":{}}}"#,
            now,
            s.programs.changes(),
            reading.cpu.json(),
            json::list(reading.cores.iter().map(|w| format!("{w:.2}"))),
            json::number(reading.graphics, 2),
            json::list(reading.gpus.iter().map(|g| g.json())),
            json::list(reading.naps.iter().map(|card| json::text(card.id()))),
            reading.ram.json(),
            reading.disks.json(),
            reading.fans.json(),
            reading.board.json(),
            learned[0],
            learned[1],
            json::list(reading.busy.iter().map(|b| json::number(*b, 3))),
            json::list(fans.map(|(n, rpm)| format!("[{},{rpm:.0}]", json::text(n)))),
            json::list(heat.iter().map(|c| json::number(*c, 0))),
            json::text(match reading.hwinfo.state {
                HwinfoState::Closed => "closed",
                HwinfoState::NotSharing => "silent",
                HwinfoState::Sharing => "on",
            }),
            json::number(reading.hwinfo.every.map(milliseconds), 0),
            json::number(reading.hwinfo.age.map(milliseconds), 0),
            reading.measured(),
            range(total),
            range(balance.loss),
            range(balance.efficiency.map(|share| share * 100.0)),
            range(balance.outlet),
            json::number(plug, 2),
            json::number(plug_age.map(milliseconds), 0),
            range(balance.rest),
            s.history.total().text(4),
            s.history.latest_json(),
            json::text_or_null(plug_error),
            range(reading.monitors),
            reading.battery.map_or("null".into(), |b| format!(
                "[{},{:.0},{}]",
                json::number(b.watts, 2),
                b.percent,
                json::number(b.charging, 2)
            )),
        )
    }
}

fn sampler(hub: &Hub) {
    const OUTLET_FRESH: Duration = Duration::from_secs(8);

    let mut sensors = Sensors::open();
    let mut detail: Option<Detail> = None;
    let mut seen_version = None;
    let mut last_tick: Option<Instant> = None;
    let mut running: Option<(Running, Option<Instant>)> = None;
    let mut load: Option<Load> = None;
    std::thread::sleep(TICK); // the first rate needs one interval
    loop {
        let tick = Instant::now();
        let (config, version, plug, plug_age, plug_error, usual, learned) = {
            let s = hub.state.lock().unwrap();
            let outlet = s.outlet.filter(|(_, at)| at.elapsed() < OUTLET_FRESH);
            (
                s.config.clone(),
                s.config_version,
                outlet.map(|o| o.0),
                outlet.map(|o| o.1.elapsed()),
                s.plug_error.clone(),
                [s.learned.range(), s.memory.range()],
                [s.learned.known(), s.memory.known()],
            )
        };

        let (reading, changed) = sensors.read(&config, usual);
        let measured = reading.measured();
        let total = reading.total();
        let balance = reading.balance(&config, total, plug);
        let whole = reading.whole(plug);
        let best = whole.unwrap_or(measured);
        let watched = hub.watchers.load(Ordering::Relaxed) > 0;
        let details = watched.then(|| {
            detail.get_or_insert_with(Detail::open).json(
                &Cards {
                    adapters: &sensors.adapters,
                    naps: &reading.naps,
                    integrated: sensors.integrated.as_ref(),
                    nvml: sensors.nvml.as_ref(),
                },
                &sensors.smbios,
                &sensors.disks,
                &reading.hwinfo,
            )
        });
        if !watched {
            detail = None;
        }

        let records = sensors.records(&reading, best);
        let warmest = |sign: &str| {
            let same = records.iter().filter(|(part, ..)| part.starts_with(sign));
            same.filter_map(|(.., celsius)| *celsius).reduce(f64::max)
        };
        let heat = [warmest("cpu"), warmest("gpu")];

        // The programs, only while the user wants to know about them.
        if !config.programs {
            running = None;
        } else if running.is_none() {
            running = Some((Running::open(), None));
        }
        let mut open = None;
        let mut front = None;
        if let Some((running, looked)) = &mut running {
            front = running.front();
            if looked.is_none_or(|at| at.elapsed() >= LOOK) {
                *looked = Some(Instant::now());
                open = Some(running.look(&sensors.adapters));
            }
        }

        let elapsed = last_tick.map(|t| tick.duration_since(t));
        last_tick = Some(tick);
        let known = elapsed.filter(|e| *e <= MAX_GAP.max(3 * config.every()));

        let now = unix_time();
        let alone = load.is_none() && is_alone(LEFT_ALONE);
        let mut guard = hub.state.lock().unwrap();
        let s = &mut *guard;
        let used = reading.groups(total, whole);
        s.seen = Seen {
            now: now.as_secs(),
            watts: best,
            total,
            outlet: plug.map(Range::exact).or(balance.outlet),
            parts: [used[0], used[1]],
            heat,
            failed: load.as_ref().is_some_and(Load::failed),
        };
        s.has_gpu = sensors.adapters.iter().any(Option::is_some);
        s.brief = reading.brief(now.as_secs(), best, s.seen.outlet, &heat);
        let testing = s.trials.1.is_running();
        s.trials.1.follow(&s.seen);
        if testing {
            s.trials.0 = s.seq + 1;
        }
        if let Some(seconds) = known.map(|e| e.as_secs_f64()) {
            let energy = reading.energy(seconds, &used, &balance, plug);
            if config.programs {
                let front = front.as_ref().filter(|_| !alone);
                let whole = (&energy, best);
                s.programs
                    .add(now.as_secs(), seconds, whole, front, s.usual.quietest);
            }
            if let Some(rest) = reading.unexplained() {
                s.learned.add(seconds, rest);
            }
            if let Part::Measured(watts, _) = reading.ram {
                s.memory.add(seconds, watts);
            }
            let at = now.as_secs();
            if s.history.add(at, seconds, energy, &used, &heat, alone) {
                s.programs.flush(at);
                s.learned.save();
                s.memory.save();
                s.sessions.1.save_running(now.as_millis());
                s.usual = Usual::of(&s.history, &config, at);
            }
        }
        s.seq += 1;
        let seq = s.seq;
        if let Some(open) = &open {
            s.programs.share(open);
        }
        if open.is_some() || !config.programs {
            let open = open.iter().flatten().map(|(program, _)| program);
            let chosen: Vec<&Program> = open.filter(|p| config.auto.contains(&p.exe)).collect();
            let mark = (now.as_millis(), s.history.total());
            if s.sessions.1.follow(&chosen, mark) {
                s.history.flush(now.as_secs()); // the same as when the user begins it
                s.sessions.0 = seq;
            }
        }
        let moment = Moment {
            now: now.as_secs(),
            heat,
            watts: best,
            alone: alone.then_some(LEFT_ALONE),
            usual: s.usual.alone,
            spent: s.usual.spent,
        };
        let mut news = s.alerts.1.check(&config.limits, &moment);
        let seconds = known.map_or(0.0, |e| e.as_secs_f64());
        let shown = if best > 0.0 {
            best
        } else {
            total.map_or(0.0, Range::middle)
        };
        let [cpu, gpu] = s.usual.quietest;
        let rest = s.usual.alone.or(cpu.map(|cpu| cpu + gpu.unwrap_or(0.0)));
        if let Some(done) = s.finish.1.follow(moment.now, seconds, shown, rest) {
            s.finish.0 = seq;
            s.bedtime = done.sleep.then(|| tick + LAST_CALL);
            news += s.alerts.1.tell(vec![alerts::done(&done)]);
        }
        let week = config.weekly.as_deref();
        if let Some((monday, told)) = week.and_then(|last| s.week(last, moment.now)) {
            news += s.alerts.1.tell(vec![told]);
            s.config.weekly = Some(monday);
            let _ = s.config.save(&hub.data_dir); // otherwise it is told again another day
        }
        if news > 0 {
            s.alerts.0 = seq;
            let latest = &s.alerts.1.latest;
            let from = latest.len().saturating_sub(news); // many at once push the first ones out
            s.notices.extend(latest[from..].iter().cloned());
        }
        for (part, watts, celsius) in records {
            let sessions = &mut s.sessions.1;
            if sessions.update(&part, watts, celsius, now.as_millis()) {
                s.sessions.0 = seq;
            }
        }
        if seen_version != Some(version) || changed {
            seen_version = Some(version);
            let edition = s.history_edition;
            s.meta = sensors.meta(&config, edition, &s.newest);
            s.phone_meta = sensors.meta(&config.for_phones(), edition, &s.newest);
            s.meta_seq = seq;
        }
        if let Some(details) = details {
            s.detail = (seq, details);
        }
        let sample = Sample {
            now: now.as_millis(),
            reading: &reading,
            total,
            balance: &balance,
            plug,
            plug_age,
            plug_error: plug_error.as_deref(),
            learned,
            heat: &heat,
        };
        let sample = sample.json(s);
        s.samples.push_back((seq, sample));
        if s.samples.len() > SAMPLES {
            s.samples.pop_front();
        }
        hub.updated.notify_all();
        let work = s.trials.1.is_running().then(|| s.trials.1.wants());
        let bedtime = s.bedtime.take_if(|at| *at <= tick).is_some();
        drop(guard);
        if bedtime && is_untouched(LAST_CALL) {
            let _ = hub.sleep();
        }

        // During a test, what has to work until the next reading, which does not wait.
        let every = match work {
            Some([cpu, gpu]) => {
                let cards = sensors.adapters.iter().flatten().map(|a| a.id);
                let load = load.get_or_insert_with(|| Load::new(&cards.collect::<Vec<_>>()));
                load.keep(cpu, gpu);
                TICK
            }
            None => {
                load = None;
                config.every()
            }
        };
        // Until the next reading, or until the settings change.
        let wait = every.saturating_sub(tick.elapsed());
        let guard = hub.state.lock().unwrap();
        let same = |s: &mut State| s.config_version == version;
        drop(hub.saved.wait_timeout_while(guard, wait, same).unwrap());
        std::thread::sleep(TICK.saturating_sub(tick.elapsed()));
    }
}

/// Once a day, only while the user wants it.
fn updater(hub: &Hub) {
    let wait = |long: Duration, wanted: bool| {
        let s = hub.state.lock().unwrap();
        let same = |s: &mut State| s.config.updates == wanted;
        drop(hub.saved.wait_timeout_while(s, long, same).unwrap());
    };
    loop {
        if !hub.state.lock().unwrap().config.updates {
            wait(ASK, false);
            continue;
        }
        let pause = match hub.look_for_update() {
            Ok(()) => ASK,
            Err(_) => ASK_AGAIN,
        };
        wait(pause, true);
    }
}

/// Asks the other PCs while somebody looks at this one.
fn peer_reader(hub: &Hub) {
    loop {
        let looking = hub.watchers.load(Ordering::Relaxed) > 0 || hub.is_visited();
        let peers = hub.state.lock().unwrap().config.peers.clone();
        if looking && !peers.is_empty() {
            let answer = peers::ask(&peers);
            let mut s = hub.state.lock().unwrap();
            // It travels with the next reading.
            s.peers = (s.seq + 1, answer);
        }
        std::thread::sleep(ASK_PEERS);
    }
}

/// Runs apart from the sampler so a slow or unplugged device never delays the other readings.
fn plug_reader(hub: &Hub) {
    loop {
        let plug: Option<(PlugKind, _)> = hub.state.lock().unwrap().config.plug;
        let result = plug.map(|(kind, ip)| plug::read_watts(kind, SocketAddr::from((ip, 80))));
        {
            let mut s = hub.state.lock().unwrap();
            // The settings may have changed while the device was answering.
            if s.config.plug == plug {
                match result {
                    Some(Ok(w)) => {
                        s.outlet = Some((w, Instant::now()));
                        s.plug_error = None;
                    }
                    Some(Err(e)) => s.plug_error = Some(e),
                    None => {}
                }
            }
        }
        std::thread::sleep(2 * TICK);
    }
}
