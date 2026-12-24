//! What is worth interrupting for, only when the user asked to be told: a part that is too hot, the
//! PC left on, more power than usual with nobody using it, and a month that gets expensive.

use std::net::IpAddr;
use std::time::Duration;

use crate::desktop::finish::Done;
use crate::hardware::estimate::Range;
use crate::json;
use crate::lang::{self, Lang, number_in};
use crate::record::trend::Heat;

/// How long a part has to be hot: a peak of a second is normal in any processor.
const HOT_FOR: u64 = 20;
/// The same warning does not come back before this, even if the reason does.
const AGAIN: u64 = 30 * 60;
/// How long with nobody using the PC before judging what it uses. The ten minutes that it takes to
/// know that it is alone are part of it.
const RESTING: u64 = 20 * 60;
/// How far from the usual is too much, as a share and in watts.
const MUCH_MORE: f64 = 1.25;
const MORE_WATTS: f64 = 15.0;
/// Shares of the budget that are told.
const STEPS: [f64; 2] = [0.8, 1.0];
/// The page shows the latest ones.
const KEPT: usize = 4;

/// What the user wants to be told. Blank is nothing.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Limits {
    /// Degrees of the processor and of the video card.
    pub hot: [Option<f64>; 2],
    /// Minutes on with nobody using it.
    pub alone: Option<f64>,
    /// When it uses more than usual with nobody there.
    pub resting: bool,
    /// Money for each month.
    pub budget: Option<f64>,
}

/// The same thing in both languages: the notice of Windows and each page choose theirs.
#[derive(Clone, Debug, PartialEq)]
pub struct Notice {
    at: u64,
    es: [String; 2],
    en: [String; 2],
}

impl Notice {
    /// Its title and what it says.
    pub fn text(&self) -> &[String; 2] {
        match lang::current() {
            Lang::Spanish => &self.es,
            Lang::English => &self.en,
        }
    }
}

/// How things are at a reading.
pub struct Moment {
    /// Unix time.
    pub now: u64,
    pub heat: Heat,
    pub watts: f64,
    /// Nobody has used the PC for a while: this long, at least.
    pub alone: Option<Duration>,
    /// What this PC uses when nobody is there, if there is enough to know it.
    pub usual: Option<f64>,
    /// What the month has cost so far.
    pub spent: Option<f64>,
}

#[derive(Default)]
pub struct Alerts {
    /// Since when each part is over its limit, and when it was told.
    hot: [(Option<u64>, Option<u64>); 2],
    /// Since when nobody uses the PC, and what it has used since it was known.
    alone: Option<Alone>,
    /// The share of the budget in the last reading.
    share: Option<f64>,
    pub latest: Vec<Notice>,
}

struct Alone {
    since: u64,
    readings: f64,
    watts: f64,
    told_alone: bool,
    told_resting: bool,
}

const PARTS: [[&str; 2]; 2] = [
    ["El procesador", "The processor"],
    ["La placa de video", "The video card"],
];

impl Alerts {
    /// Tells how many notices are new. They are the last ones of `latest`.
    pub fn check(&mut self, limits: &Limits, m: &Moment) -> usize {
        let mut news = Vec::new();
        for (i, (since, told)) in self.hot.iter_mut().enumerate() {
            let over = limits.hot[i].zip(m.heat[i]).filter(|(limit, c)| c >= limit);
            let Some((limit, celsius)) = over else {
                *since = None;
                continue;
            };
            // The clock can go back: Windows puts it right now and then.
            let long = m.now.saturating_sub(*since.get_or_insert(m.now)) >= HOT_FOR;
            if long && told.is_none_or(|t| m.now >= t + AGAIN) {
                *told = Some(m.now);
                let [es, en] = PARTS[i];
                news.push(notice(
                    m.now,
                    ["Temperatura alta", "High temperature"],
                    format!(
                        "{es} está a {celsius:.0} °C. Pediste que te avise desde los {limit:.0} °C."
                    ),
                    format!(
                        "{en} is at {celsius:.0} °C. You asked to be told from {limit:.0} °C on."
                    ),
                ));
            }
        }
        news.extend(self.check_alone(limits, m));
        news.extend(self.check_budget(limits, m));

        self.tell(news)
    }

    /// Adds what is worth telling, and says how many of them are still there.
    pub fn tell(&mut self, news: Vec<Notice>) -> usize {
        let count = news.len();
        self.latest.extend(news);
        let extra = self.latest.len().saturating_sub(KEPT);
        self.latest.drain(..extra);
        count.min(KEPT)
    }

    fn check_alone(&mut self, limits: &Limits, m: &Moment) -> Vec<Notice> {
        let Some(already) = m.alone else {
            self.alone = None;
            return Vec::new();
        };
        let alone = self.alone.get_or_insert_with(|| Alone {
            since: m.now.saturating_sub(already.as_secs()),
            readings: 0.0,
            watts: 0.0,
            told_alone: false,
            told_resting: false,
        });
        alone.readings += 1.0;
        alone.watts += m.watts;
        let (time, watts) = (
            m.now.saturating_sub(alone.since),
            alone.watts / alone.readings,
        );
        let mut news = Vec::new();

        let usual = m.usual.filter(|_| limits.resting && time >= RESTING);
        let much = usual.filter(|usual| watts > usual * MUCH_MORE && watts > usual + MORE_WATTS);
        if let Some(usual) = much.filter(|_| !alone.told_resting) {
            alone.told_resting = true;
            news.push(notice(
                m.now,
                ["En reposo gasta más de lo habitual", "At rest it uses more than usual"],
                format!("Nadie la está usando y mide {watts:.0} W; lo normal en esta PC son {usual:.0} W. Algo puede haber quedado trabajando."),
                format!("Nobody is using it and it measures {watts:.0} W; the usual for this PC is {usual:.0} W. Something may have been left working."),
            ));
        }
        let minutes = limits.alone.filter(|limit| time as f64 >= limit * 60.0);
        if let Some(minutes) = minutes.filter(|_| !alone.told_alone) {
            alone.told_alone = true;
            let long = if minutes < 60.0 {
                format!("{minutes:.0} min")
            } else {
                format!("{:.0} h", minutes / 60.0)
            };
            news.push(notice(
                m.now,
                ["La PC quedó prendida", "The PC was left on"],
                format!("Hace {long} que nadie la usa, y mide {watts:.0} W."),
                format!("Nobody has used it for {long}, and it measures {watts:.0} W."),
            ));
        }
        news
    }

    /// Only a share that is passed while looking is news: at the start, what happened before is not.
    fn check_budget(&mut self, limits: &Limits, m: &Moment) -> Option<Notice> {
        let share = limits
            .budget
            .zip(m.spent)
            .map(|(budget, spent)| spent / budget);
        let before = std::mem::replace(&mut self.share, share)?;
        let share = share?;
        let passed = |step: &&f64| before < **step && share >= **step;
        let step = STEPS.iter().rev().find(passed)?;
        Some(if *step < 1.0 {
            notice(
                m.now,
                ["Presupuesto del mes", "Budget of the month"],
                format!(
                    "Ya usaste el {:.0} % de lo que te pusiste para este mes.",
                    share * 100.0
                ),
                format!(
                    "You have used {:.0} % of what you set for this month.",
                    share * 100.0
                ),
            )
        } else {
            notice(
                m.now,
                ["Presupuesto del mes", "Budget of the month"],
                "Llegaste a lo que te pusiste para este mes.".into(),
                "You have reached what you set for this month.".into(),
            )
        })
    }

    /// `[[when, title, text]]` with both languages: `[when, [es, en], [es, en]]`.
    pub fn json(&self) -> String {
        json::list(self.latest.iter().map(|n| {
            let both = |i: usize| format!("[{},{}]", json::text(&n.es[i]), json::text(&n.en[i]));
            format!("[{},{},{}]", n.at, both(0), both(1))
        }))
    }
}

pub fn notice(at: u64, title: [&str; 2], es: String, en: String) -> Notice {
    Notice {
        at,
        es: [title[0].into(), es],
        en: [title[1].into(), en],
    }
}

/// Somebody new can look at this PC. It is always told: if it was not the user, they have to know.
pub fn came_in(at: u64, kind: &str, from: IpAddr) -> Notice {
    let [es, en] = match kind {
        "" => ["Un equipo", "A device"],
        "wattscope" => ["Otra PC con wattscope", "Another PC with wattscope"],
        known => [known; 2],
    };
    notice(
        at,
        ["Entró un equipo nuevo", "A new device came in"],
        format!("{es}, desde {from}. Si no fuiste vos, sacalo en Tu PC, «Celular y pantallas»."),
        format!("{en}, from {from}. If it was not you, remove it in Your PC, “Phone and screens”."),
    )
}

/// wattscope failed and opened again.
pub fn back(at: u64) -> Notice {
    notice(
        at,
        ["wattscope volvió después de una falla", "wattscope is back after a failure"],
        "Se cerró por un error y se abrió de nuevo solo. A lo sumo faltan los últimos 5 minutos del historial. Para ayudar a arreglarlo, mandá el informe técnico: está en Tu PC, «Ayuda».".into(),
        "It closed because of a mistake and opened again by itself. At most, the last 5 minutes of the history are missing. To help fix it, send the technical report: it is in Your PC, “Help”.".into(),
    )
}

/// The PC ended what it was doing.
pub fn done(d: &Done) -> Notice {
    let minutes = (d.seconds / 60.0).round();
    let long = if minutes < 60.0 {
        format!("{minutes:.0} min")
    } else {
        format!(
            "{:.0} h {:.0} min",
            (minutes / 60.0).floor(),
            minutes % 60.0
        )
    };
    let used = |lang| energy(lang, Range::exact(d.wh));
    let (before, after) = (d.before, d.after);
    let [mut es, mut en] = [
        format!(
            "Bajó de {before:.0} a {after:.0} W. Trabajó {long} y usó {}.",
            used(Lang::Spanish)
        ),
        format!(
            "It went down from {before:.0} to {after:.0} W. It worked for {long} and used {}.",
            used(Lang::English)
        ),
    ];
    if d.sleep {
        es += " Si nadie la toca, en un minuto se suspende.";
        en += " If nobody touches it, it goes to sleep in a minute.";
    }
    notice(d.at, ["La PC ya terminó", "The PC is done"], es, en)
}

/// "820 Wh" or "≈ 7,85 a 9,10 kWh"
fn energy(lang: Lang, wh: Range) -> String {
    let to = if lang == Lang::Spanish { "a" } else { "to" };
    let (unit, scale, decimals) = if wh.hi < 1000.0 {
        ("Wh", 1.0, 0)
    } else {
        ("kWh", 0.001, 2)
    };
    let [lo, hi] = [wh.lo, wh.hi].map(|v| number_in(lang, v * scale, decimals));
    if lo == hi {
        format!("{lo} {unit}")
    } else {
        format!("≈ {lo} {to} {hi} {unit}")
    }
}

/// What a week was like, next to the one before.
pub struct Week {
    /// Watt-hours at the outlet, and what they cost if there is a price, with its sign.
    pub energy: Range,
    pub cost: Option<(Range, String)>,
    /// Seconds on, and of those, with nobody using it.
    pub on: [f64; 2],
    /// Watt-hours of the week before, if it is whole.
    pub before: Option<Range>,
}

pub fn week(at: u64, w: &Week) -> Notice {
    let text = |lang: Lang| {
        let es = lang == Lang::Spanish;
        let mut text = energy(lang, w.energy);
        if let Some((cost, sign)) = &w.cost {
            let decimals = if cost.hi < 10.0 { 2 } else { 0 };
            let middle = number_in(lang, cost.middle(), decimals);
            let about = if cost.lo == cost.hi { "" } else { "≈ " };
            text += &format!(", {about}{sign} {middle}");
        }
        if let Some(before) = w.before.filter(|b| b.middle() > 0.0) {
            let change = (w.energy.middle() / before.middle() - 1.0) * 100.0;
            text += &match (es, change.round()) {
                (true, 0.0) => ": lo mismo que la anterior".into(),
                (false, 0.0) => ": the same as the one before".into(),
                (true, c) if c > 0.0 => format!(": {c:.0} % más que la anterior"),
                (true, c) => format!(": {:.0} % menos que la anterior", -c),
                (false, c) if c > 0.0 => format!(": {c:.0} % more than the one before"),
                (false, c) => format!(": {:.0} % less than the one before", -c),
            };
        }
        let [on, alone] = w.on.map(|seconds| (seconds / 3600.0).round());
        text += &if es {
            format!(". Estuvo prendida {on:.0} h")
        } else {
            format!(". It was on for {on:.0} h")
        };
        if alone >= 1.0 {
            text += &if es {
                format!(", {alone:.0} sin que nadie la usara")
            } else {
                format!(", {alone:.0} with nobody using it")
            };
        }
        text + "."
    };
    notice(
        at,
        ["Tu semana en wattscope", "Your week in wattscope"],
        text(Lang::Spanish),
        text(Lang::English),
    )
}

/// To see what they look like.
pub fn sample() -> Notice {
    notice(
        0,
        ["Así se ven los avisos", "This is what a warning looks like"],
        "Los que elijas aparecen acá aunque la página esté cerrada.".into(),
        "The ones you choose show up here even with the page closed.".into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_800_000_000;

    fn calm(now: u64) -> Moment {
        Moment {
            now: START + now,
            heat: [Some(50.0), Some(45.0)],
            watts: 90.0,
            alone: None,
            usual: Some(60.0),
            spent: Some(10.0),
        }
    }

    fn said(alerts: &Alerts) -> &str {
        &alerts.latest.last().unwrap().es[1]
    }

    #[test]
    fn nothing_is_said_unless_it_was_asked_for() {
        let mut alerts = Alerts::default();
        for now in (0..8000).step_by(10) {
            let bad = Moment {
                heat: [Some(105.0); 2],
                watts: 900.0,
                alone: Some(Duration::from_secs(600)),
                spent: Some(1e6),
                ..calm(now)
            };
            assert_eq!(alerts.check(&Limits::default(), &bad), 0);
        }
    }

    #[test]
    fn a_hot_part_is_told_when_it_lasts_and_not_every_time() {
        let limits = Limits {
            hot: [Some(90.0), None],
            ..Limits::default()
        };
        let mut alerts = Alerts::default();
        let mut count = |now: u64, celsius: f64| {
            let heat = [Some(celsius), Some(99.0)];
            alerts.check(&limits, &Moment { heat, ..calm(now) })
        };
        assert_eq!([count(0, 95.0), count(10, 70.0), count(20, 95.0)], [0; 3]);
        assert_eq!(
            [count(39, 95.0), count(40, 96.0), count(41, 96.0)],
            [0, 1, 0]
        );
        // It cools down and warms up again: only half an hour later it is news.
        assert_eq!([count(60, 60.0), count(70, 95.0), count(100, 95.0)], [0; 3]);
        assert_eq!(count(40 + AGAIN, 95.0), 1);
        assert!(said(&alerts).starts_with("El procesador está a 95 °C"));
    }

    #[test]
    fn a_pc_left_on_is_told_once_for_each_time() {
        let limits = Limits {
            alone: Some(60.0),
            resting: true,
            ..Limits::default()
        };
        let mut alerts = Alerts::default();
        let mut run = |from: u64, watts: f64| -> usize {
            let left = |now| Moment {
                alone: Some(Duration::from_secs(600)), // when it is known, it has already been a while
                watts,
                ..calm(now)
            };
            let told = (from..from + 7200).step_by(10);
            told.map(|now| alerts.check(&limits, &left(now))).sum()
        };
        assert_eq!(run(0, 90.0), 2);
        assert_eq!(run(7200, 90.0), 0); // the same time goes on
        assert_eq!(alerts.check(&limits, &calm(14_400)), 0);
        assert!(said(&alerts).contains("Hace 1 h que nadie la usa, y mide 90 W"));
        let mut alerts = Alerts::default();
        let usual = Moment {
            alone: Some(Duration::from_secs(3000)),
            watts: 65.0,
            ..calm(0)
        };
        assert_eq!(alerts.check(&limits, &usual), 0);
    }

    #[test]
    fn what_a_week_was_like_fits_in_a_few_words() {
        let w = Week {
            energy: Range::new(7850.0, 9100.0),
            cost: Some((Range::new(1000.0, 1300.0), "$".into())),
            on: [52.0 * 3600.0, 6.4 * 3600.0],
            before: Some(Range::new(7000.0, 8000.0)),
        };
        let told = week(START, &w);
        assert_eq!(
            told.es[1],
            "≈ 7,85 a 9,10 kWh, ≈ $ 1.150: 13 % más que la anterior. Estuvo prendida 52 h, 6 sin que nadie la usara."
        );
        let first = Week {
            energy: Range::exact(820.0),
            cost: None,
            on: [7200.0, 0.0],
            before: None,
        };
        assert_eq!(week(START, &first).en[1], "820 Wh. It was on for 2 h.");
    }

    #[test]
    fn the_end_of_a_work_says_what_it_took() {
        let d = Done {
            at: START,
            before: 312.4,
            after: 84.0,
            seconds: 8100.0,
            wh: 703.0,
            sleep: true,
        };
        let told = done(&d);
        assert!(told.es[1].starts_with("Bajó de 312 a 84 W. Trabajó 2 h 15 min y usó 703 Wh."));
        assert!(told.en[1].ends_with("in a minute."));
    }

    #[test]
    fn the_budget_is_told_when_it_is_passed() {
        let limits = Limits {
            budget: Some(100.0),
            ..Limits::default()
        };
        let mut alerts = Alerts::default();
        let mut count = |spent: f64| {
            let spent = Some(spent);
            alerts.check(&limits, &Moment { spent, ..calm(0) })
        };
        assert_eq!([count(85.0), count(90.0)], [0, 0]); // passed before it was opened
        assert_eq!([count(100.5), count(101.0)], [1, 0]);
        assert_eq!([count(0.0), count(80.0), count(81.0)], [0, 1, 0]); // the next month
        assert!(said(&alerts).contains("80 %"));
    }
}
