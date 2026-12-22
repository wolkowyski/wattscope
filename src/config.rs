//! The few things Windows cannot know. Stored as `key=value` lines, the same format the page
//! sends, so there is a single parser and no JSON dependency.

use std::net::Ipv4Addr;
use std::path::Path;
use std::time::Duration;

use crate::lang::Lang;
use crate::psu::Psu;
use crate::say;

const FILE: &str = "config.txt";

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
}

impl FanGroup {
    const MAX_COUNT: u8 = 12;

    /// `header|count|place|lights`
    fn parse(text: &str) -> Option<Self> {
        let mut fields = text.split('|');
        let group = Self {
            header: fields.next()?.into(),
            count: fields.next()?.parse().ok()?,
            place: pick(&Place::ALL, fields.next()?)?,
            lights: fields.next()? == "1",
        };
        (1..=Self::MAX_COUNT)
            .contains(&group.count)
            .then_some(group)
    }

    fn text(&self) -> String {
        let place = id_of(&Place::ALL, self.place);
        let lights = u8::from(self.lights);
        format!("{}|{}|{place}|{lights}", self.header, self.count)
    }

    /// The separators of the settings file cannot be part of a name.
    pub fn is_header(&self, name: &str) -> bool {
        !self.header.is_empty() && self.header == name.replace(['|', ';'], " ")
    }

    pub fn fans(&self) -> f64 {
        f64::from(self.count)
    }

    /// `each` is what the lights of one fan use.
    pub fn lights(&self, each: crate::estimate::Range) -> crate::estimate::Range {
        each * if self.lights { self.fans() } else { 0.0 }
    }
}

fn pick<T: Copy>(all: &[(&'static str, T)], id: &str) -> Option<T> {
    all.iter().find(|(known, _)| *known == id).map(|(_, t)| *t)
}

fn id_of<T: Copy + PartialEq>(all: &[(&'static str, T)], value: T) -> &'static str {
    all.iter()
        .find(|(_, t)| *t == value)
        .map_or("", |(id, _)| id)
}

/// Everything is optional: what the user has not told stays unknown.
#[derive(Clone, Default)]
pub struct Config {
    pub psu: Option<Psu>,
    /// Power limit of a video card that only reports a percentage.
    pub gpu_w: Option<f64>,
    pub plug: Option<(PlugKind, Ipv4Addr)>,
    pub fans: Vec<FanGroup>,
    /// The processor has a closed loop instead of a heatsink.
    pub water: bool,
    /// Where its radiator is and whether the case has the supply behind the motherboard. Only the
    /// drawing of the PC uses them.
    radiator: Option<Place>,
    dual_chamber: bool,
    every: Option<u8>,
    pub lang: Option<Lang>,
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
                "gpu_w" => {
                    let name = say!("Límite de la placa de video", "Limit of the video card");
                    config.gpu_w = Some(number(name, 10.0, 1000.0)?);
                }
                "plug" => plug_kind = Some(pick(&PlugKind::ALL, value).ok_or_else(unknown)?),
                "plug_ip" => {
                    // Only the local network: the collector must never call the internet.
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
                "cooler" => config.water = value == "water",
                "radiator" => {
                    config.radiator = Some(pick(&Place::ALL, value).ok_or_else(unknown)?);
                }
                "case" => config.dual_chamber = value == "dual",
                "every" => {
                    let name = say!("Segundos entre lecturas", "Seconds between readings");
                    config.every = Some(number(name, 1.0, 10.0)? as u8);
                }
                "lang" => config.lang = Some(pick(&Lang::ALL, value).ok_or_else(unknown)?),
                _ => {}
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

    /// Time between two readings.
    pub fn every(&self) -> Duration {
        Duration::from_secs(self.every.unwrap_or(1).into())
    }

    pub fn entries(&self) -> [(&'static str, String); 11] {
        let watts = |w: Option<f64>| w.map_or(String::new(), |w| w.to_string());
        let fans: Vec<String> = self.fans.iter().map(FanGroup::text).collect();
        [
            (
                "psu",
                self.psu.as_ref().map_or(String::new(), |p| p.id.clone()),
            ),
            ("psu_w", watts(self.psu.as_ref().map(|p| p.rated_w))),
            ("gpu_w", watts(self.gpu_w)),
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
            (
                "radiator",
                self.radiator
                    .map_or("", |place| id_of(&Place::ALL, place))
                    .into(),
            ),
            ("case", if self.dual_chamber { "dual" } else { "" }.into()),
            ("fans", fans.join(";")),
            ("every", self.every().as_secs().to_string()),
            ("lang", self.lang.map_or("", Lang::id).into()),
        ]
    }

    fn text(&self) -> String {
        self.entries()
            .iter()
            .map(|(k, v)| format!("{k}={v}\n"))
            .collect()
    }

    /// A missing or damaged file means starting without settings.
    pub fn load(dir: &Path) -> Self {
        let text = std::fs::read_to_string(dir.join(FILE)).ok();
        let used = text.is_some() || dir.join(crate::history::FILE).exists();
        let chose = text.as_ref().is_some_and(|t| t.contains("lang="));
        let mut config = text
            .and_then(|text| Self::parse(&text).ok())
            .unwrap_or_default();
        if used && !chose {
            // Up to version 0.3 there was only Spanish: whoever comes from there keeps it.
            config.lang = Some(Lang::Spanish);
        }
        config
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        std::fs::write(dir.join(FILE), self.text())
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
    fn what_is_saved_reads_back_the_same() {
        let text = "psu=platinum\npsu_w=850\ngpu_w=\nplug=tasmota\nplug_ip=192.168.0.50\n\
                    cooler=water\nradiator=side\ncase=dual\n\
                    fans=System 1|3|top|1;|6|side|0\nevery=5\nlang=en\n";
        let config = Config::parse(text).unwrap();
        assert_eq!(config.text(), text);
        assert!(
            config.fans[0].is_header("System;1"),
            "a name with a separator"
        );
        assert_eq!(
            Config::default().text(),
            "psu=\npsu_w=\ngpu_w=\nplug=\nplug_ip=\n\
             cooler=\nradiator=\ncase=\nfans=\nevery=1\nlang=\n"
        );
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
        assert_eq!(Config::load(&dir).lang, None);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(FILE), "gpu_w=300\n").unwrap();
        let old = Config::load(&dir);
        assert_eq!((old.lang, old.gpu_w), (Some(Lang::Spanish), Some(300.0)));
        // Once saved by this version, a blank means that nobody chose yet.
        Config::default().save(&dir).unwrap();
        assert_eq!(Config::load(&dir).lang, None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn invalid_values_are_rejected() {
        for text in [
            "psu=diamond",
            "psu=gold", // no capacity
            "psu_w=0",
            "psu_w=NaN",
            "plug=shelly2",                  // no address
            "plug=shelly2\nplug_ip=8.8.8.8", // outside the local network
            "fans=CPU|0|top|0",
            "fans=CPU|2|attic|0",
            "every=0",
            "nonsense",
        ] {
            assert!(Config::parse(text).is_err(), "{text}");
        }
    }
}
