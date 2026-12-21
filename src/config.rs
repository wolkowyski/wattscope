//! The few things Windows cannot know. Stored as `key=value` lines, the same format the page
//! sends, so there is a single parser and no JSON dependency.

use std::net::Ipv4Addr;
use std::path::Path;

use crate::psu::Psu;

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

    fn id(self) -> &'static str {
        Self::ALL.iter().find(|(_, k)| *k == self).unwrap().0
    }
}

/// Everything is optional: what the user has not told stays unknown.
#[derive(Clone, Default)]
pub struct Config {
    pub psu: Option<Psu>,
    /// Power limit of a video card that only reports a percentage.
    pub gpu_w: Option<f64>,
    pub plug: Option<(PlugKind, Ipv4Addr)>,
}

impl Config {
    /// Rejects the whole text on the first invalid value; the error is shown to the user.
    /// Unknown keys are skipped, so a file from another version still loads.
    pub fn parse(text: &str) -> Result<Self, String> {
        let (mut model, mut psu_w, mut gpu_w) = (None, None, None);
        let (mut plug_kind, mut plug_ip) = (None, None);
        for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            let (key, value) = line
                .split_once('=')
                .ok_or_else(|| format!("Línea inválida: {line}"))?;
            if value.is_empty() {
                continue;
            }
            let watts = |name: &str, min: f64, max: f64| match value.parse::<f64>() {
                Ok(v) if (min..=max).contains(&v) => Ok(Some(v)),
                _ => Err(format!(
                    "{name}: tiene que ser un número entre {min} y {max}"
                )),
            };
            match key {
                "psu" => model = Some(current_psu_id(value)),
                "psu_w" => psu_w = watts("Potencia de la fuente", 100.0, 3000.0)?,
                "gpu_w" => gpu_w = watts("Límite de la placa de video", 10.0, 1000.0)?,
                "plug" => {
                    let found = PlugKind::ALL.iter().find(|(id, _)| *id == value);
                    plug_kind = Some(found.ok_or("Enchufe desconocido")?.1);
                }
                "plug_ip" => {
                    // Only the local network: the collector must never call the internet.
                    let ip: Option<Ipv4Addr> = value.parse().ok();
                    plug_ip = Some(ip.filter(|ip| ip.is_private()).ok_or(
                        "La IP del enchufe tiene que ser de tu red local, por ejemplo 192.168.0.50",
                    )?);
                }
                _ => {}
            }
        }
        Ok(Self {
            psu: model.map(|id| Psu::find(&id, psu_w)).transpose()?,
            gpu_w,
            plug: match (plug_kind, plug_ip) {
                (Some(kind), Some(ip)) => Some((kind, ip)),
                (Some(_), None) => return Err("Falta la IP del enchufe".into()),
                (None, _) => None,
            },
        })
    }

    pub fn entries(&self) -> [(&'static str, String); 5] {
        let watts = |w: Option<f64>| w.map_or(String::new(), |w| w.to_string());
        [
            (
                "psu",
                self.psu.as_ref().map_or(String::new(), |p| p.id.clone()),
            ),
            ("psu_w", watts(self.psu.as_ref().map(|p| p.rated_w))),
            ("gpu_w", watts(self.gpu_w)),
            ("plug", self.plug.map_or("", |(kind, _)| kind.id()).into()),
            (
                "plug_ip",
                self.plug.map_or(String::new(), |(_, ip)| ip.to_string()),
            ),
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
        std::fs::read_to_string(dir.join(FILE))
            .ok()
            .and_then(|text| Self::parse(&text).ok())
            .unwrap_or_default()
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
        let text = "psu=platinum\npsu_w=850\ngpu_w=\nplug=tasmota\nplug_ip=192.168.0.50\n";
        assert_eq!(Config::parse(text).unwrap().text(), text);
        assert_eq!(
            Config::default().text(),
            "psu=\npsu_w=\ngpu_w=\nplug=\nplug_ip=\n"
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
            "nonsense",
        ] {
            assert!(Config::parse(text).is_err(), "{text}");
        }
    }
}
