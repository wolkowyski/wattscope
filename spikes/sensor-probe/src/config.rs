//! What the user tells wattscope because Windows cannot see it. Stored as `key=value` lines, the
//! same format the page sends, so there is a single parser and no JSON dependency.

use std::net::Ipv4Addr;
use std::path::Path;

use crate::model::{FAN_SIZES, PsuModel, psu};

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

#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    /// False until the user saves for the first time: the PSU is then an assumption.
    pub saved: bool,
    pub psu: String,
    pub psu_w: f64,
    pub fans: [u32; FAN_SIZES.len()],
    pub pumps: u32,
    pub rgb: u32,
    pub board_w: f64,
    /// Power limit of a video card that only reports a percentage.
    pub gpu_w: Option<f64>,
    pub plug: Option<(PlugKind, Ipv4Addr)>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            saved: false,
            psu: "gold".into(),
            psu_w: 650.0,
            fans: [0; FAN_SIZES.len()],
            pumps: 0,
            rgb: 0,
            board_w: 15.0,
            gpu_w: None,
            plug: None,
        }
    }
}

impl Config {
    /// Rejects the whole text on the first invalid value; the error is shown to the user.
    pub fn parse(text: &str) -> Result<Self, String> {
        let mut c = Self {
            saved: true,
            ..Self::default()
        };
        let (mut plug_kind, mut plug_ip) = (None, None);
        for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            let (key, value) = line
                .split_once('=')
                .ok_or_else(|| format!("Línea inválida: {line}"))?;
            let number = |min: f64, max: f64| match value.parse::<f64>() {
                Ok(v) if (min..=max).contains(&v) => Ok(v),
                _ => Err(format!(
                    "{}: tiene que ser un número entre {min} y {max}",
                    label(key)
                )),
            };
            let count = || match value.parse::<u32>() {
                Ok(v) if v <= 50 => Ok(v),
                _ => Err(format!(
                    "{}: tiene que ser un número entero entre 0 y 50",
                    label(key)
                )),
            };
            match key {
                "psu" => {
                    psu(value).ok_or("Fuente desconocida")?;
                    c.psu = value.into();
                }
                "psu_w" => c.psu_w = number(100.0, 3000.0)?,
                "pumps" => c.pumps = count()?,
                "rgb" => c.rgb = count()?,
                "board_w" => c.board_w = number(0.0, 100.0)?,
                "gpu_w" if value.is_empty() => c.gpu_w = None,
                "gpu_w" => c.gpu_w = Some(number(10.0, 1000.0)?),
                "plug" if value.is_empty() => plug_kind = None,
                "plug" => {
                    let found = PlugKind::ALL.iter().find(|(id, _)| *id == value);
                    plug_kind = Some(found.ok_or("Enchufe desconocido")?.1);
                }
                "plug_ip" if value.is_empty() => plug_ip = None,
                "plug_ip" => {
                    // Only the local network: the collector must never call the internet.
                    let ip: Option<Ipv4Addr> = value.parse().ok();
                    plug_ip = Some(ip.filter(|ip| ip.is_private()).ok_or(
                        "La IP del enchufe tiene que ser de tu red local, por ejemplo 192.168.0.50",
                    )?);
                }
                _ => {
                    let fan = FAN_SIZES
                        .iter()
                        .position(|(mm, ..)| key == format!("fans_{mm}"))
                        .ok_or_else(|| format!("Opción desconocida: {key}"))?;
                    c.fans[fan] = count()?;
                }
            }
        }
        c.plug = match (plug_kind, plug_ip) {
            (Some(kind), Some(ip)) => Some((kind, ip)),
            (Some(_), None) => return Err("Falta la IP del enchufe".into()),
            (None, _) => None,
        };
        if let Some(rated) = c.psu_model().rated_w {
            c.psu_w = rated;
        }
        Ok(c)
    }

    pub fn entries(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = vec![
            ("psu".into(), self.psu.clone()),
            ("psu_w".into(), self.psu_w.to_string()),
            ("pumps".into(), self.pumps.to_string()),
            ("rgb".into(), self.rgb.to_string()),
            ("board_w".into(), self.board_w.to_string()),
            (
                "gpu_w".into(),
                self.gpu_w.map_or(String::new(), |w| w.to_string()),
            ),
            (
                "plug".into(),
                self.plug.map_or("", |(kind, _)| kind.id()).into(),
            ),
            (
                "plug_ip".into(),
                self.plug.map_or(String::new(), |(_, ip)| ip.to_string()),
            ),
        ];
        out.extend(
            FAN_SIZES
                .iter()
                .zip(self.fans)
                .map(|((mm, ..), n)| (format!("fans_{mm}"), n.to_string())),
        );
        out
    }

    pub fn psu_model(&self) -> &'static PsuModel {
        psu(&self.psu).expect("psu id is validated on parse")
    }

    /// A missing file means first run; a damaged one is reported and ignored.
    pub fn load(dir: &Path) -> Self {
        let Ok(text) = std::fs::read_to_string(dir.join(FILE)) else {
            return Self::default();
        };
        Self::parse(&text).unwrap_or_else(|e| {
            eprintln!("ignoring {FILE}: {e}");
            Self::default()
        })
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        let text: String = self
            .entries()
            .iter()
            .map(|(k, v)| format!("{k}={v}\n"))
            .collect();
        std::fs::create_dir_all(dir)?;
        std::fs::write(dir.join(FILE), text)
    }
}

/// Name of a field as the page shows it, for error messages.
fn label(key: &str) -> String {
    match key {
        "psu_w" => "Potencia de la fuente".into(),
        "pumps" => "Bombas de agua".into(),
        "rgb" => "Tiras o accesorios RGB".into(),
        "board_w" => "Placa madre".into(),
        "gpu_w" => "Límite de la placa de video".into(),
        _ => match key.strip_prefix("fans_") {
            Some(mm) => format!("Ventiladores de {mm} mm"),
            None => key.into(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_saved_reads_back_the_same() {
        let c = Config::parse(
            "psu=platinum\npsu_w=850\nfans_120=3\nfans_140=2\npumps=1\nrgb=2\nboard_w=20\n\
             gpu_w=\nplug=tasmota\nplug_ip=192.168.0.50\n",
        )
        .unwrap();
        assert_eq!(c.fans, [0, 0, 3, 2, 0]);
        let text: String = c
            .entries()
            .iter()
            .map(|(k, v)| format!("{k}={v}\n"))
            .collect();
        assert_eq!(Config::parse(&text).unwrap(), c);
    }

    #[test]
    fn a_known_psu_fixes_its_own_capacity() {
        let c = Config::parse("psu=bq-sp12-1000\npsu_w=650").unwrap();
        assert_eq!(c.psu_w, 1000.0);
    }

    #[test]
    fn invalid_values_are_rejected() {
        for text in [
            "psu=diamond",
            "psu_w=0",
            "psu_w=NaN",
            "fans_120=-1",
            "fans_123=1",
            "plug=shelly2",                  // no address
            "plug=shelly2\nplug_ip=8.8.8.8", // outside the local network
            "nonsense",
        ] {
            assert!(Config::parse(text).is_err(), "{text}");
        }
    }
}
