//! The few things Windows cannot know. Stored as `key=value` lines, the same format the page
//! sends, so there is a single parser and no JSON dependency.

use std::net::Ipv4Addr;
use std::path::Path;
use std::time::Duration;

use crate::desktop::alerts::Limits;
use crate::desktop::browser;
use crate::disk;
use crate::hardware::inventory::Form;
use crate::hardware::psu::Psu;
use crate::lang::{self, Lang};
use crate::page::peers::Peer;
use crate::say;
use crate::win::{random, start_of_day};

pub const FILE: &str = "config.txt";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PlugKind {
    /// Shelly Gen2 or newer (RPC API).
    Shelly2,
    /// First-generation Shelly Plug.
    Shelly1,
    Tasmota,
}

impl PlugKind {
    const ALL: [(&'static str, Self); 3] = [
        ("shelly2", Self::Shelly2),
        ("shelly1", Self::Shelly1),
        ("tasmota", Self::Tasmota),
    ];
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Place {
    Front,
    Rear,
    Top,
    Bottom,
    /// Next to the motherboard, in cases that have the supply behind it.
    Side,
    /// On the heatsink of the processor.
    Cooler,
    /// Not a fan: the pump of a closed loop also reports its RPM.
    Pump,
}

impl Place {
    const ALL: [(&'static str, Self); 7] = [
        ("front", Self::Front),
        ("rear", Self::Rear),
        ("top", Self::Top),
        ("bottom", Self::Bottom),
        ("side", Self::Side),
        ("cooler", Self::Cooler),
        ("pump", Self::Pump),
    ];
}

/// Fans that hang from the same header and turn together.
#[derive(Clone, Debug, PartialEq)]
pub struct FanGroup {
    /// As HWiNFO names it; empty if it does not see them.
    pub header: String,
    pub count: u8,
    pub place: Place,
    pub lights: bool,
    /// Their own colour, like #2fa8ff. Without it, the one of the whole PC. This and the next one
    /// are only for the drawing.
    pub colour: Option<String>,
    /// Whether they blow the air out of the case. Without it, the usual one for that wall.
    pub out: Option<bool>,
    pub label: Label,
}

/// What the label or the specifications of a fan say, as far as the user copied it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Label {
    /// Amperes of the motor, at 12 V.
    pub motor: Option<f64>,
    /// The highest speed.
    pub rpm: Option<f64>,
    /// Amperes of the lights, at 5 V.
    pub lights: Option<f64>,
}

impl Label {
    /// The most that somebody can type in each one, so that a slip does not go far.
    const MOST: [f64; 3] = [5.0, 20_000.0, 5.0];

    fn parse<'a>(mut fields: impl Iterator<Item = &'a str>) -> Option<Self> {
        let mut all = [None; 3];
        for (each, most) in all.iter_mut().zip(Self::MOST) {
            let field = fields.next().unwrap_or_default();
            if !field.is_empty() {
                let value: f64 = field.parse().ok()?;
                *each = Some((value > 0.0 && value <= most).then_some(value)?);
            }
        }
        let [motor, rpm, lights] = all;
        Some(Self { motor, rpm, lights })
    }
}

impl FanGroup {
    const MAX_COUNT: u8 = 12;

    const FLOWS: [(&'static str, bool); 2] = [("in", false), ("out", true)];

    /// `header|count|place|lights|flow|motor|rpm|lights`, where the first lights are 0, 1 or a
    /// colour. What follows them may be blank or missing.
    fn parse(text: &str) -> Option<Self> {
        let mut fields = text.split('|');
        let group = Self {
            header: fields.next()?.into(),
            count: fields.next()?.parse().ok()?,
            place: pick(&Place::ALL, fields.next()?)?,
            ..Self::lit(fields.next()?)?
        };
        let out = match fields.next().unwrap_or_default() {
            "" => None,
            flow => Some(pick(&Self::FLOWS, flow)?),
        };
        let label = Label::parse(fields)?;
        let group = Self {
            out,
            label,
            ..group
        };
        (1..=Self::MAX_COUNT)
            .contains(&group.count)
            .then_some(group)
    }

    /// A group that only has its lights.
    fn lit(lights: &str) -> Option<Self> {
        let colour = is_colour(lights).then(|| lights.to_string());
        let known = colour.is_some() || lights == "0" || lights == "1";
        known.then(|| Self {
            header: String::new(),
            count: 0,
            place: Place::Front,
            lights: lights != "0",
            colour,
            out: None,
            label: Label::default(),
        })
    }

    fn text(&self) -> String {
        let place = id_of(&Place::ALL, self.place);
        let plain = if self.lights { "1" } else { "0" };
        let lights = self.colour.as_deref().unwrap_or(plain);
        let out = self.out.map_or("", |out| id_of(&Self::FLOWS, out));
        let Label {
            motor,
            rpm,
            lights: leds,
        } = self.label;
        let [motor, rpm, leds] =
            [motor, rpm, leds].map(|v| v.map_or(String::new(), |v| v.to_string()));
        let (header, count) = (&self.header, self.count);
        let all = format!("{header}|{count}|{place}|{lights}|{out}|{motor}|{rpm}|{leds}");
        all.trim_end_matches('|').into()
    }

    /// The separators of the settings file cannot be part of a name.
    pub fn is_header(&self, name: &str) -> bool {
        !self.header.is_empty() && self.header == name.replace(['|', ';'], " ")
    }

    pub fn fans(&self) -> f64 {
        f64::from(self.count)
    }
}

/// A monitor and what its specifications say that it uses.
#[derive(Clone, Debug, PartialEq)]
pub struct Monitor {
    /// As Windows names it.
    pub name: String,
    pub normal_w: f64,
    pub max_w: Option<f64>,
}

impl Monitor {
    const MAX_W: f64 = 1000.0;

    /// `name|normal|max`, and the last one may be blank.
    fn parse(text: &str) -> Option<Self> {
        let mut fields = text.split('|');
        let name = fields.next().filter(|n| !n.is_empty())?.into();
        let mut watts = || match fields.next().unwrap_or_default() {
            "" => Some(None),
            field => {
                let value: f64 = field.parse().ok()?;
                (value > 0.0 && value <= Self::MAX_W).then_some(Some(value))
            }
        };
        Some(Self {
            name,
            normal_w: watts()??,
            max_w: watts()?,
        })
    }

    fn text(&self) -> String {
        let max = self.max_w.map_or(String::new(), |w| w.to_string());
        format!("{}|{}|{max}", self.name, self.normal_w)
    }
}

/// What a kWh costs, and the hours of the day when it costs something else.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tariff {
    pub usual: f64,
    pub bands: Vec<Band>,
}

/// From an hour until another one, which may be of the next day.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    from: u8,
    to: u8,
    /// Not on Saturdays and Sundays.
    weekdays: bool,
    price: f64,
}

impl Tariff {
    /// The first band where that hour is, or the usual price.
    pub fn at(&self, (hour, weekend): (u8, bool)) -> f64 {
        let inside = |b: &&Band| {
            let hours = if b.from < b.to {
                (b.from..b.to).contains(&hour)
            } else {
                hour >= b.from || hour < b.to
            };
            hours && !(b.weekdays && weekend)
        };
        let band = self.bands.iter().find(inside);
        band.map_or(self.usual, |b| b.price)
    }

    pub fn is_flat(&self) -> bool {
        self.bands.is_empty()
    }
}

impl Band {
    /// `18-23w:150`: from, until, only from Monday to Friday, and its price.
    fn parse(text: &str) -> Option<Self> {
        let (hours, price) = text.split_once(':')?;
        let (hours, weekdays) = match hours.strip_suffix('w') {
            Some(hours) => (hours, true),
            None => (hours, false),
        };
        let (from, to) = hours.split_once('-')?;
        let band = Self {
            from: from.parse().ok()?,
            to: to.parse().ok()?,
            weekdays,
            price: price.parse().ok().filter(|p| (0.0..=1e6).contains(p))?,
        };
        (band.from < 24 && band.to <= 24 && band.from != band.to).then_some(band)
    }

    fn parse_all(text: &str) -> Option<Vec<Self>> {
        let all = text.split(',').filter(|band| !band.is_empty());
        all.map(Self::parse).collect()
    }

    fn text_all(bands: &[Self]) -> String {
        let each = bands.iter().map(|b| {
            let days = if b.weekdays { "w" } else { "" };
            format!("{}-{}{days}:{}", b.from, b.to, b.price)
        });
        each.collect::<Vec<_>>().join(",")
    }
}

/// What only the drawing of the PC uses, with the answers there are. Blank is the usual one: a mid
/// tower, the motherboard that its name suggests, a black case, lights of every colour only in the
/// fans, and a video card lying down, with the fans and the slots that are usual for its power.
const LOOKS: [(&str, &[&str]); 10] = [
    ("radiator", &["top", "side", "front", "bottom", "rear"]),
    ("case", &["full", "dual", "mini"]),
    ("board", &["atx", "matx", "itx"]),
    ("skin", &["white"]),
    ("lights", &[LIGHTS_OFF]),   // or a colour, like #2fa8ff
    ("slots", &["2", "3", "4"]), // that the video card takes
    ("card", &["upright"]),
    ("card_fans", &["1", "2", "3"]),
    ("card_lights", &[LIGHTS_OFF, "fans"]), // blank, only along its edge
    ("strips", &[ON]),
];
const LIGHTS_OFF: &str = "off";

fn is_colour(text: &str) -> bool {
    let digits = text.strip_prefix('#').unwrap_or_default();
    digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Like 2026-12-31. The page writes it from the calendar, and only the page reads it.
fn is_day(text: &str) -> bool {
    text.len() == 10
        && text.bytes().enumerate().all(|(i, b)| match i {
            4 | 7 => b == b'-',
            _ => b.is_ascii_digit(),
        })
}

/// Of the settings that are only a yes.
const ON: &str = "on";

const WINDOWS: [(&str, bool); 2] = [("own", true), ("tab", false)];
const PLAIN_ICON: &str = "icon";
const WELCOMED: &str = "done";

/// Letters in the name of the case.
const MAX_NAME: usize = 60;
/// Enough for a house, and few enough to ask all of them at once.
const MAX_PEERS: usize = 8;

/// What the page asks for instead of a key, to get a new one.
const NEW_KEY: &str = "new";
const KEY_LENGTH: usize = 16;
/// 32 letters that are not mistaken for one another, in case the key has to be typed.
const KEY_LETTERS: &[u8; 32] = b"abcdefghijkmnpqrstuvwxyz23456789";

pub fn new_key() -> String {
    let letter = |byte: u8| char::from(KEY_LETTERS[usize::from(byte % 32)]);
    random::<KEY_LENGTH>().map(letter).iter().collect()
}

fn pick<T: Copy>(all: &[(&'static str, T)], id: &str) -> Option<T> {
    all.iter().find(|(known, _)| *known == id).map(|(_, t)| *t)
}

fn id_of<T: Copy + PartialEq>(all: &[(&'static str, T)], value: T) -> &'static str {
    all.iter()
        .find(|(_, t)| *t == value)
        .map_or("", |(id, _)| id)
}

/// `first day|last day|kWh|total`, where the total can be blank.
fn bill_of(text: &str) -> Result<String, String> {
    let fields: Vec<&str> = text.split('|').collect();
    let [from, to, kwh, total] = fields[..] else {
        return Err(say!("Boleta inválida", "Invalid bill"));
    };
    if !is_day(from) || !is_day(to) || from > to {
        return Err(say!(
            "Revisá las fechas de la boleta: la primera va antes que la última",
            "Check the dates of the bill: the first one goes before the last one"
        ));
    }
    let amount = |text: &str| text.parse().is_ok_and(|n: f64| n > 0.0 && n <= 1e9);
    if !amount(kwh) || !(total.is_empty() || amount(total)) {
        return Err(say!(
            "Los kWh y el total de la boleta tienen que ser números mayores que cero",
            "The kWh and the total of the bill have to be numbers above zero"
        ));
    }
    Ok(text.into())
}

/// Everything is optional: what the user has not told stays unknown.
#[derive(Clone, Default)]
pub struct Config {
    /// What kind of PC it is, when what the firmware says is wrong.
    pub form: Option<Form>,
    /// The TDP of a processor that nothing measures.
    pub cpu_w: Option<f64>,
    pub psu: Option<Psu>,
    /// Power limit of a video card that only reports a percentage.
    pub gpu_w: Option<f64>,
    pub plug: Option<(PlugKind, Ipv4Addr)>,
    pub fans: Vec<FanGroup>,
    pub monitors: Vec<Monitor>,
    /// The processor has a closed loop instead of a heatsink.
    pub water: bool,
    /// The model of the case: the page knows what some of them measure.
    case_name: Option<String>,
    /// How long the video card is, in millimetres: only for the drawing.
    card_long: Option<f64>,
    /// In the order of `LOOKS`.
    looks: [String; LOOKS.len()],
    every: Option<u8>,
    pub lang: Option<Lang>,
    /// What one kWh costs, and in which currency: both only for the page.
    tariff: Option<f64>,
    bands: Vec<Band>,
    /// The latest bill of the house: its first and last day, its kWh and, if it is known, its total.
    bill: Option<String>,
    /// The former prices, each one with the first day when it was no longer valid.
    old_tariffs: Vec<(String, Tariff)>,
    currency: Option<String>,
    /// The user wants to know what each program uses.
    pub programs: bool,
    /// The files of the ones that begin a session by themselves, in lower case.
    pub auto: Vec<String>,
    pub limits: Limits,
    /// The page opens in a window of its own, or in a tab. Without an answer, it depends on the browser.
    pub window: Option<bool>,
    /// The icon next to the clock is the one of the program, and not the watts.
    pub plain_icon: bool,
    /// Asks GitHub once a day whether there is a newer version.
    pub updates: bool,
    /// The page already took the user through the first settings.
    welcomed: bool,
    /// The invitation for the next phone. Without it, nothing outside this PC can connect.
    pub phone: Option<String>,
    /// From a phone, sessions can be begun, finished and named. Otherwise it only looks.
    pub phone_control: bool,
    /// From a phone, the PC can be put to sleep.
    pub phone_sleep: bool,
    /// Other PCs of the house, to see them here.
    pub peers: Vec<Peer>,
    /// A summary of each week. It is the Monday of the last one that was told, or `on`.
    pub weekly: Option<String>,
}

impl Config {
    /// Rejects the whole text on the first invalid value; the error is shown to the user.
    /// Unknown keys are skipped, so a file from another version still loads.
    pub fn parse(text: &str) -> Result<Self, String> {
        let (mut model, mut psu_w) = (None, None);
        let (mut plug_kind, mut plug_ip) = (None, None);
        let mut config = Self::default();
        for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            let (key, value) = line
                .split_once('=')
                .ok_or_else(|| say!("Línea inválida: {line}", "Invalid line: {line}"))?;
            if value.is_empty() {
                continue;
            }
            let number = |name: String, min: f64, max: f64| match value.parse::<f64>() {
                Ok(v) if (min..=max).contains(&v) => Ok(v),
                _ => Err(say!(
                    "{name}: tiene que ser un número entre {min} y {max}",
                    "{name}: it has to be a number between {min} and {max}"
                )),
            };
            let unknown = || say!("Opción desconocida: {line}", "Unknown option: {line}");
            match key {
                "psu" => model = Some(current_psu_id(value)),
                "psu_w" => {
                    let name = say!("Potencia de la fuente", "Power of the supply");
                    psu_w = Some(number(name, 100.0, 3000.0)?);
                }
                "form" => config.form = Some(pick(&Form::ALL, value).ok_or_else(unknown)?),
                "cpu_w" => {
                    let name = say!("Consumo del procesador", "Power of the processor");
                    config.cpu_w = Some(number(name, 1.0, 500.0)?);
                }
                "gpu_w" => {
                    let name = say!("Límite de la placa de video", "Limit of the video card");
                    config.gpu_w = Some(number(name, 10.0, 1000.0)?);
                }
                "plug" => plug_kind = Some(pick(&PlugKind::ALL, value).ok_or_else(unknown)?),
                "plug_ip" => {
                    // Only the local network: nothing here calls the internet but `update`.
                    let ip: Option<Ipv4Addr> = value.parse().ok();
                    plug_ip = Some(ip.filter(|ip| ip.is_private()).ok_or_else(|| {
                        say!(
                            "La IP del enchufe tiene que ser de tu red local, por ejemplo 192.168.0.50",
                            "The IP of the plug has to be in your local network, like 192.168.0.50"
                        )
                    })?);
                }
                "fans" => {
                    let groups = value.split(';').map(FanGroup::parse).collect();
                    config.fans = Option::ok_or_else(groups, unknown)?;
                }
                "monitors" => {
                    let all = value.split(';').map(Monitor::parse).collect();
                    config.monitors = Option::ok_or_else(all, unknown)?;
                }
                "cooler" => config.water = value == "water",
                "case_name" => config.case_name = Some(value.chars().take(MAX_NAME).collect()),
                "card_long" => {
                    let name = say!("Largo de la placa de video", "Length of the video card");
                    config.card_long = Some(number(name, 150.0, 400.0)?);
                }
                "every" => {
                    let name = say!("Segundos entre lecturas", "Seconds between readings");
                    config.every = Some(number(name, 1.0, 10.0)? as u8);
                }
                "lang" => config.lang = Some(pick(&Lang::ALL, value).ok_or_else(unknown)?),
                "tariff" => {
                    let name = say!("Tarifa", "Rate");
                    config.tariff = Some(number(name, 0.0, 1e6)?).filter(|t| *t > 0.0);
                }
                "old_tariffs" => {
                    let price = |text: &str| text.parse().ok().filter(|p| (0.0..=1e6).contains(p));
                    let each = |text: &str| {
                        let mut fields = text.split('|');
                        let day = fields.next().filter(|day| is_day(day))?;
                        let tariff = Tariff {
                            usual: price(fields.next()?)?,
                            bands: Band::parse_all(fields.next().unwrap_or_default())?,
                        };
                        Some((day.into(), tariff))
                    };
                    let all = value.split(';').map(each).collect();
                    config.old_tariffs = Option::ok_or_else(all, unknown)?;
                }
                "bands" => {
                    config.bands = Option::ok_or_else(Band::parse_all(value), unknown)?;
                }
                "bill" => config.bill = Some(bill_of(value)?),
                "weekly" if value == ON || is_day(value) => config.weekly = Some(value.into()),
                "peers" => {
                    let all: Option<Vec<Peer>> = value.split(';').map(Peer::parse).collect();
                    config.peers = all.filter(|all| all.len() <= MAX_PEERS).ok_or_else(|| {
                        say!(
                            "Revisá el nombre, la dirección y la clave de la otra PC",
                            "Check the name, the address and the key of the other PC"
                        )
                    })?;
                }
                "currency" => {
                    let valid = value.len() == 3 && value.bytes().all(|b| b.is_ascii_uppercase());
                    config.currency = Some(valid.then(|| value.into()).ok_or_else(unknown)?);
                }
                "programs" => config.programs = value == ON,
                "auto" => config.auto = value.split('|').map(str::to_lowercase).collect(),
                "hot_cpu" | "hot_gpu" => {
                    let name = say!("Temperatura para avisar", "Temperature of the warning");
                    let limit = Some(number(name, 40.0, 120.0)?);
                    config.limits.hot[usize::from(key == "hot_gpu")] = limit;
                }
                "warn_alone" => {
                    let name = say!("Minutos sin usar", "Minutes not in use");
                    config.limits.alone = Some(number(name, 10.0, 1440.0)?);
                }
                "warn_resting" => config.limits.resting = value == ON,
                "budget" => {
                    let name = say!("Presupuesto del mes", "Budget of the month");
                    let budget = Some(number(name, 0.0, 1e9)?);
                    config.limits.budget = budget.filter(|b| *b > 0.0);
                }
                "window" => config.window = Some(pick(&WINDOWS, value).ok_or_else(unknown)?),
                "tray" => config.plain_icon = value == PLAIN_ICON,
                "updates" => config.updates = value == ON,
                "welcome" => config.welcomed = value == WELCOMED,
                "phone_control" => config.phone_control = value == ON,
                "phone_sleep" => config.phone_sleep = value == ON,
                "phone" if value == NEW_KEY => config.phone = Some(new_key()),
                "phone" => {
                    let valid = value.len() == KEY_LENGTH
                        && value.bytes().all(|b| KEY_LETTERS.contains(&b));
                    config.phone = Some(valid.then(|| value.into()).ok_or_else(unknown)?);
                }
                _ => {
                    if let Some(i) = LOOKS.iter().position(|(name, _)| *name == key) {
                        let valid =
                            LOOKS[i].1.contains(&value) || key == "lights" && is_colour(value);
                        config.looks[i] = valid.then(|| value.into()).ok_or_else(unknown)?;
                    }
                }
            }
        }
        config.psu = model.map(|id| Psu::find(&id, psu_w)).transpose()?;
        config.plug = match (plug_kind, plug_ip) {
            (Some(kind), Some(ip)) => Some((kind, ip)),
            (Some(_), None) => {
                return Err(say!(
                    "Falta la IP del enchufe",
                    "The IP of the plug is missing"
                ));
            }
            (None, _) => None,
        };
        Ok(config)
    }

    /// The same with some settings changed, given like in the file. The rest stay as they are, so
    /// two pages that save at the same time do not undo what the other one did.
    pub fn with(&self, changes: &str) -> Result<Self, String> {
        let keys: Vec<&str> = changes
            .lines()
            .filter_map(|line| Some(line.split_once('=')?.0.trim()))
            .collect();
        let kept = self.entries().into_iter();
        let kept = kept.filter(|(key, _)| !keys.contains(key));
        let kept: String = kept.map(|(k, v)| format!("{k}={v}\n")).collect();
        Self::parse(&(kept + changes))
    }

    /// The fans as they are now: with the lights of the PC off, none of them has any.
    pub fn lit_fans(&self) -> Vec<FanGroup> {
        let mut fans = self.fans.clone();
        fans.iter_mut().for_each(|g| g.lights &= !self.is_dark());
        fans
    }

    /// The colour of the lights of the PC; without one, they go through all of them.
    pub fn colour(&self) -> Option<&str> {
        Some(self.look("lights")).filter(|c| is_colour(c))
    }

    /// There are light strips along the edges of the case, and they are on.
    pub fn has_strips(&self) -> bool {
        self.look("strips") == ON && !self.is_dark()
    }

    fn is_dark(&self) -> bool {
        self.look("lights") == LIGHTS_OFF
    }

    fn look(&self, name: &str) -> &str {
        let i = LOOKS.iter().position(|(known, _)| *known == name);
        i.map_or("", |i| &self.looks[i])
    }

    /// Time between two readings.
    pub fn every(&self) -> Duration {
        Duration::from_secs(self.every.unwrap_or(1).into())
    }

    /// What a kWh costs until each moment, in Unix time, from the oldest price to the current one.
    pub fn prices(&self) -> Option<Vec<(u64, Tariff)>> {
        let current = Tariff {
            usual: self.tariff?,
            bands: self.bands.clone(),
        };
        let mut old: Vec<&(String, Tariff)> = self.old_tariffs.iter().collect();
        old.sort_by_key(|(day, _)| day);
        let number = |text: &str| text.parse().ok();
        let until = old.into_iter().filter_map(|(day, price)| {
            let day = [&day[..4], &day[5..7], &day[8..]].map(number);
            let [Some(y), Some(m), Some(d)] = day else {
                return None;
            };
            Some((start_of_day([y, m, d])?, price.clone()))
        });
        Some(until.chain([(u64::MAX, current)]).collect())
    }

    /// Which money the prices are in.
    pub fn currency(&self) -> &str {
        let usual = match lang::current() {
            Lang::Spanish => "ARS",
            Lang::English => "USD",
        };
        self.currency.as_deref().unwrap_or(usual)
    }

    pub fn own_window(&self) -> bool {
        self.window.unwrap_or_else(browser::prefers_own_window)
    }

    /// Without the keys: the one that lets phones in, and the ones of the other PCs.
    pub fn without_key(&self) -> Self {
        Self {
            phone: None,
            peers: Vec::new(),
            ..self.clone()
        }
    }

    /// Without what a phone has no use for: the key, the devices of the network and the programs.
    pub fn for_phones(&self) -> Self {
        Self {
            plug: None,
            auto: Vec::new(),
            ..self.without_key()
        }
    }

    pub fn entries(&self) -> Vec<(&'static str, String)> {
        let number = |v: Option<f64>| v.map_or(String::new(), |v| v.to_string());
        let fans: Vec<String> = self.fans.iter().map(FanGroup::text).collect();
        let monitors: Vec<String> = self.monitors.iter().map(Monitor::text).collect();
        let looks = LOOKS.iter().map(|(name, _)| *name).zip(self.looks.clone());
        let on = |yes: bool| if yes { ON } else { "" }.to_string();
        let old_tariffs = self.old_tariffs.iter().map(|(day, t)| {
            let all = format!("{day}|{}|{}", t.usual, Band::text_all(&t.bands));
            all.trim_end_matches('|').to_string()
        });
        let peers: Vec<String> = self.peers.iter().map(Peer::text).collect();
        let rest = [
            ("form", self.form.map_or("", Form::id).into()),
            ("cpu_w", number(self.cpu_w)),
            (
                "psu",
                self.psu.as_ref().map_or(String::new(), |p| p.id.clone()),
            ),
            ("psu_w", number(self.psu.as_ref().map(|p| p.rated_w))),
            ("gpu_w", number(self.gpu_w)),
            (
                "plug",
                self.plug
                    .map_or("", |(kind, _)| id_of(&PlugKind::ALL, kind))
                    .into(),
            ),
            (
                "plug_ip",
                self.plug.map_or(String::new(), |(_, ip)| ip.to_string()),
            ),
            ("cooler", if self.water { "water" } else { "" }.into()),
            ("case_name", self.case_name.clone().unwrap_or_default()),
            ("card_long", number(self.card_long)),
            ("fans", fans.join(";")),
            ("monitors", monitors.join(";")),
            ("every", self.every().as_secs().to_string()),
            ("lang", self.lang.map_or("", Lang::id).into()),
            ("tariff", number(self.tariff)),
            ("bands", Band::text_all(&self.bands)),
            ("old_tariffs", old_tariffs.collect::<Vec<_>>().join(";")),
            ("currency", self.currency.clone().unwrap_or_default()),
            ("bill", self.bill.clone().unwrap_or_default()),
            ("programs", on(self.programs)),
            ("auto", self.auto.join("|")),
            ("hot_cpu", number(self.limits.hot[0])),
            ("hot_gpu", number(self.limits.hot[1])),
            ("warn_alone", number(self.limits.alone)),
            ("warn_resting", on(self.limits.resting)),
            ("budget", number(self.limits.budget)),
            (
                "window",
                self.window.map_or("", |own| id_of(&WINDOWS, own)).into(),
            ),
            ("tray", if self.plain_icon { PLAIN_ICON } else { "" }.into()),
            ("updates", on(self.updates)),
            ("welcome", if self.welcomed { WELCOMED } else { "" }.into()),
            ("weekly", self.weekly.clone().unwrap_or_default()),
            ("peers", peers.join(";")),
            ("phone_control", on(self.phone_control)),
            ("phone_sleep", on(self.phone_sleep)),
            ("phone", self.phone.clone().unwrap_or_default()),
        ];
        rest.into_iter().chain(looks).collect()
    }

    pub fn text(&self) -> String {
        self.entries()
            .iter()
            .map(|(k, v)| format!("{k}={v}\n"))
            .collect()
    }

    /// Without a file there are no settings, and in a damaged one the rest still count.
    pub fn load(dir: &Path) -> Self {
        let text = std::fs::read_to_string(dir.join(FILE)).ok();
        let used = text.is_some() || dir.join(crate::record::history::FILE).exists();
        let chose = text.as_ref().is_some_and(|t| t.contains("lang="));
        let greeted = text.as_ref().is_some_and(|t| t.contains("welcome="));
        let mut config = text
            .map(|text| Self::parse(&text).unwrap_or_else(|_| Self::salvage(&text)))
            .unwrap_or_default();
        if used && !chose {
            // Up to version 0.3 there was only Spanish: whoever comes from there keeps it.
            config.lang = Some(Lang::Spanish);
        }
        // Whoever comes from a version without the welcome knows the program already.
        config.welcomed |= used && !greeted;
        config
    }

    /// What can be read of a file that has something wrong, or something of a newer version.
    fn salvage(text: &str) -> Self {
        let whole = |lines: &[&str]| Self::parse(&lines.join("\n"));
        let (mut good, rest): (Vec<&str>, Vec<&str>) =
            text.lines().partition(|line| Self::parse(line).is_ok());
        // Some need another one beside them, like a plug and its address.
        for line in rest {
            good.push(line);
            if whole(&good).is_err() {
                good.pop();
            }
        }
        whole(&good).unwrap_or_default()
    }

    /// The key that all the phones shared, if the last version that saved the settings was 0.13 or
    /// an older one. From then on, the key that is there is an invitation.
    pub fn shared_key(dir: &Path) -> Option<String> {
        let text = std::fs::read_to_string(dir.join(FILE)).ok()?;
        if text.contains("card_long=") {
            return None; // the first setting that came after
        }
        let key = text.lines().find_map(|line| line.strip_prefix("phone="))?;
        (!key.is_empty()).then(|| key.into())
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        disk::save(&dir.join(FILE), &self.text())
    }
}

/// Version 0.1 had a short name for the five models it knew.
fn current_psu_id(id: &str) -> String {
    match id.strip_prefix("bq-sp12-") {
        Some(w) => format!("be quiet!|Straight Power 12 {w}W|{w}|Pm"),
        None => id.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_change_leaves_the_rest_as_it_was() {
        let before = Config::parse("every=2\nhot_cpu=90\nplug=tasmota\nplug_ip=192.168.0.50\n");
        let before = before.unwrap();
        let after = before.with("hot_cpu=\nevery=5").unwrap();
        assert_eq!((after.every().as_secs(), after.limits.hot[0]), (5, None));
        assert!(after.plug.is_some());
        assert!(before.with("plug_ip=").is_err(), "the plug needs its IP");
        assert!(before.with("plug=\nplug_ip=").unwrap().plug.is_none());
    }

    #[test]
    fn what_is_saved_reads_back_the_same() {
        let text = "form=mini\ncpu_w=28\npsu=platinum\npsu_w=850\ngpu_w=\nplug=tasmota\nplug_ip=192.168.0.50\n\
                    cooler=water\ncase_name=Lian Li O11 Vision Compact\ncard_long=336\nfans=System 1|3|top|1;System 1|2|rear|#2fa8ff|in;|6|side|0|out|0.18|2000|0.4;Hub|1|top|1||0.2\n\
                    monitors=LG ULTRAGEAR|32.5|48;Dell|20|\nevery=5\nlang=en\ntariff=112.5\nbands=18-23w:150,23-6:80.5\nold_tariffs=2026-10-01|80;2026-12-01|98.5|0-6:50\ncurrency=ARS\nbill=2026-10-15|2026-12-14|412.5|98500\n\
                    programs=on\nauto=cs2.exe|game two.exe\nhot_cpu=90\nhot_gpu=84.5\nwarn_alone=60\nwarn_resting=on\nbudget=12000\n\
                    window=own\ntray=icon\nupdates=on\nwelcome=done\nweekly=2026-12-21\npeers=Living|192.168.0.20:8797|abcdefgh23456789;PC de Ana|100.80.1.2:8797|zzzzefgh23456789\nphone_control=on\nphone_sleep=on\nphone=abcdefgh23456789\n\
                    radiator=side\ncase=dual\nboard=matx\nskin=white\nlights=#2fa8ff\nslots=4\ncard=upright\ncard_fans=2\ncard_lights=fans\nstrips=on\n";
        let config = Config::parse(text).unwrap();
        assert_eq!(config.text(), text);
        assert!(
            config.fans[0].is_header("System;1"),
            "a name with a separator"
        );
        assert_eq!(
            Config::default().text(),
            "form=\ncpu_w=\npsu=\npsu_w=\ngpu_w=\nplug=\nplug_ip=\n\
             cooler=\ncase_name=\ncard_long=\nfans=\nmonitors=\nevery=1\nlang=\ntariff=\nbands=\nold_tariffs=\ncurrency=\nbill=\n\
             programs=\nauto=\nhot_cpu=\nhot_gpu=\nwarn_alone=\nwarn_resting=\nbudget=\nwindow=\ntray=\nupdates=\nwelcome=\nweekly=\npeers=\nphone_control=\nphone_sleep=\nphone=\n\
             radiator=\ncase=\nboard=\nskin=\nlights=\nslots=\ncard=\ncard_fans=\ncard_lights=\nstrips=\n"
        );
    }

    #[test]
    fn a_bill_has_its_days_and_its_energy() {
        let valid = |text: &str| Config::parse(&format!("bill={text}")).is_ok();
        assert!(valid("2026-10-15|2026-12-14|412.5|") && valid("2026-10-15|2026-10-15|3|900"));
        for wrong in [
            "2026-10-15|2026-12-14|412.5",
            "2026-12-14|2026-10-15|412|",
            "15/10/26|2026-12-14|412|",
            "2026-10-15|2026-12-14|0|",
            "2026-10-15|2026-12-14||900",
            "2026-10-15|2026-12-14|412|-3",
            "2026-10-15|2026-12-14|NaN|",
        ] {
            assert!(!valid(wrong), "{wrong}");
        }
    }

    #[test]
    fn with_the_lights_off_no_fan_has_them() {
        let lit = |text: &str| Config::parse(text).unwrap().lit_fans()[0].lights;
        assert!(lit("fans=CPU|2|top|1") && lit("fans=CPU|2|top|1\nlights=#2fa8ff"));
        assert!(!lit("fans=CPU|2|top|1\nlights=off"));
        let strips = |text: &str| Config::parse(text).unwrap().has_strips();
        assert!(strips("strips=on") && !strips("strips=on\nlights=off") && !strips(""));
    }

    #[test]
    fn a_known_psu_fixes_its_own_capacity() {
        let c = Config::parse("psu=bq-sp12-1000\npsu_w=650").unwrap();
        let psu = c.psu.clone().unwrap();
        assert_eq!(psu.rated_w, 1000.0);
        // Saved under its new name, which has to load too.
        let again = Config::parse(&c.text()).unwrap();
        assert_eq!(again.psu, Some(psu));
    }

    #[test]
    fn a_file_from_another_version_still_loads() {
        let c = Config::parse("fans_120=3\nboard_w=15\ngpu_w=300").unwrap();
        assert_eq!(c.gpu_w, Some(300.0));

        let dir = std::env::temp_dir().join(format!("wattscope-config-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let new = Config::load(&dir);
        assert_eq!((new.lang, new.welcomed), (None, false));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(FILE), "gpu_w=300\n").unwrap();
        let old = Config::load(&dir);
        assert_eq!((old.lang, old.gpu_w), (Some(Lang::Spanish), Some(300.0)));
        assert!(old.welcomed, "it is not somebody new");
        // Once saved by this version, a blank means that nobody chose yet.
        Config::default().save(&dir).unwrap();
        let saved = Config::load(&dir);
        assert_eq!((saved.lang, saved.welcomed), (None, false));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn something_wrong_in_the_file_does_not_take_the_rest_with_it() {
        let dir = std::env::temp_dir().join(format!("wattscope-salvage-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let load = |text: &str| {
            std::fs::write(dir.join(FILE), text).unwrap();
            Config::load(&dir)
        };
        let good = "psu=gold\npsu_w=650\nplug=tasmota\nplug_ip=192.168.0.50\ntariff=297\n";
        let config = load(&format!("case=from_the_future\n{good}half a li"));
        assert_eq!(
            (config.tariff, config.psu.unwrap().rated_w),
            (Some(297.0), 650.0)
        );
        assert!(config.plug.is_some());
        assert_eq!(load("psu=gold\nevery=5").every().as_secs(), 5); // a supply without its power
        assert_eq!(load(&"\0".repeat(400)).tariff, None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_an_older_version_left_a_shared_key() {
        let dir = std::env::temp_dir().join(format!("wattscope-key-{}", std::process::id()));
        assert_eq!(Config::shared_key(&dir), None);
        std::fs::create_dir_all(&dir).unwrap();
        let key = "abcdefgh23456789";
        std::fs::write(dir.join(FILE), format!("every=2\nphone={key}\ncase=\n")).unwrap();
        assert_eq!(Config::shared_key(&dir).as_deref(), Some(key));
        // Once this version saves it, it is an invitation that nobody may have used.
        Config::load(&dir).save(&dir).unwrap();
        assert_eq!(Config::shared_key(&dir), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn each_price_lasts_until_its_day() {
        let config = Config::parse("tariff=120\nold_tariffs=2026-12-01|100;2026-10-01|80");
        let prices = config.unwrap().prices().unwrap();
        let days = [[2026, 10, 1], [2026, 12, 1]].map(|day| start_of_day(day).unwrap());
        let until: Vec<_> = prices.iter().map(|(until, t)| (*until, t.usual)).collect();
        assert_eq!(
            until,
            [(days[0], 80.0), (days[1], 100.0), (u64::MAX, 120.0)]
        );
        assert_eq!(Config::default().prices(), None);
    }

    #[test]
    fn a_price_can_change_with_the_hour() {
        let config = Config::parse("tariff=100\nbands=18-23w:150,23-6:80").unwrap();
        let tariff = config.prices().unwrap().pop().unwrap().1;
        let at = |hour, weekend| tariff.at((hour, weekend));
        assert_eq!(
            [at(12, false), at(18, false), at(22, false)],
            [100.0, 150.0, 150.0]
        );
        assert_eq!([at(23, false), at(0, false), at(5, true)], [80.0; 3]); // over midnight
        assert_eq!([at(6, false), at(20, true)], [100.0; 2]);
    }

    #[test]
    fn each_key_is_new_and_phones_do_not_get_it() {
        let key = || Config::parse("phone=new").unwrap().phone.unwrap();
        let (a, b) = (key(), key());
        assert!(a != b && a.len() == KEY_LENGTH);
        let text = format!(
            "phone={a}
plug=tasmota
plug_ip=192.168.0.50
cooler=water"
        );
        let config = Config::parse(&text).unwrap();
        assert_eq!(config.phone, Some(a));
        let with = config.with("peers=Living|192.168.0.20:8797|zzzzefgh23456789");
        assert!(!with.unwrap().for_phones().text().contains("zzzzefgh"));
        let shown = config.for_phones().text();
        assert!(
            shown.contains(
                "phone=
"
            ) && shown.contains(
                "plug_ip=
"
            )
        );
        assert!(shown.contains(
            "cooler=water
"
        ));
    }

    #[test]
    fn invalid_values_are_rejected() {
        for text in [
            "form=tower",
            "cpu_w=0",
            "psu=diamond",
            "psu=gold", // no capacity
            "psu_w=0",
            "psu_w=NaN",
            "plug=shelly2",                  // no address
            "plug=shelly2\nplug_ip=8.8.8.8", // outside the local network
            "fans=CPU|0|top|0",
            "fans=CPU|2|attic|0",
            "fans=CPU|2|top|blue",
            "fans=CPU|2|top|1|up",
            "fans=CPU|2|top|1||-1",
            "fans=CPU|2|top|1|in|9",
            "monitors=Dell",
            "monitors=|20|",
            "monitors=Dell|20|2000",
            "every=0",
            "case=attic",
            "slots=9",
            "card_fans=4",
            "card_long=40",
            "lights=blue",
            "lights=#12345",
            "tariff=-1",
            "old_tariffs=2026-12-1|80",
            "old_tariffs=2026-12-01|-80",
            "old_tariffs=2026-12-01|80|25-3:10",
            "bands=18-18:100",
            "bands=18-23:x",
            "peers=Living|192.168.0.20:8797",
            "currency=pesos",
            "hot_cpu=900",
            "warn_alone=1",
            "budget=-5",
            "window=door",
            "phone=short",
            "phone=ABCDEFGH23456789",
            "nonsense",
        ] {
            assert!(Config::parse(text).is_err(), "{text}");
        }
    }
}
