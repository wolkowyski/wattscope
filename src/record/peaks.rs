//! The highest reading of each part since the program started, or during a session: what happened
//! while nobody was looking.

use std::collections::BTreeMap;

use crate::json;

/// A value and when it was read, in Unix milliseconds.
type Peak = (f64, u128);

#[derive(Clone, Default)]
pub struct Peaks {
    pub since: u128,
    /// By the name of the part on the page: measured watts and degrees.
    parts: BTreeMap<String, (Option<Peak>, Option<Peak>)>,
}

impl Peaks {
    pub fn starting(since: u128) -> Self {
        Self {
            since,
            parts: BTreeMap::new(),
        }
    }

    /// Tells whether there is a new record.
    pub fn update(
        &mut self,
        part: &str,
        watts: Option<f64>,
        celsius: Option<f64>,
        at: u128,
    ) -> bool {
        if watts.is_none() && celsius.is_none() {
            return false;
        }
        let record = self.parts.entry(part.into()).or_default();
        let higher = |peak: &mut Option<Peak>, value: Option<f64>| match value {
            Some(v) if peak.is_none_or(|(old, _)| v > old) => {
                *peak = Some((v, at));
                true
            }
            _ => false,
        };
        let (hotter, stronger) = (higher(&mut record.1, celsius), higher(&mut record.0, watts));
        hotter || stronger
    }

    /// `cpu=40.0,10,61,30;ram=...`: watts, when, degrees and when. Blank without a record.
    pub fn text(&self) -> String {
        let parts = self.parts.iter().map(|(name, (watts, celsius))| {
            let peak = |p: Option<Peak>| p.map_or(",".into(), |(v, at)| format!("{v:.1},{at}"));
            format!("{name}={},{}", peak(*watts), peak(*celsius))
        });
        parts.collect::<Vec<_>>().join(";")
    }

    pub fn parse(since: u128, text: &str) -> Self {
        let parts = text.split(';').filter_map(|part| {
            let (name, values) = part.split_once('=')?;
            let mut fields = values.split(',');
            let mut peak = || {
                let (value, at) = (fields.next()?, fields.next()?);
                Some((value.parse().ok()?, at.parse().ok()?))
            };
            Some((name.into(), (peak(), peak())))
        });
        Self {
            since,
            parts: parts.collect(),
        }
    }

    /// `{"cpu": [watts, when, degrees, when]}`
    pub fn parts_json(&self) -> String {
        let peak = |peak: Option<Peak>, decimals| match peak {
            Some((value, at)) => format!("{value:.decimals$},{at}"),
            None => "null,null".into(),
        };
        let parts = self.parts.iter().map(|(name, (watts, celsius))| {
            let (watts, celsius) = (peak(*watts, 1), peak(*celsius, 0));
            format!("{}:[{watts},{celsius}]", json::text(name))
        });
        format!("{{{}}}", parts.collect::<Vec<_>>().join(","))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_higher_value_is_news() {
        let mut p = Peaks::starting(5);
        assert!(p.update("cpu", Some(40.0), None, 10));
        assert!(!p.update("cpu", Some(39.0), None, 20));
        assert!(p.update("cpu", Some(12.0), Some(61.4), 30));
        assert!(!p.update("board", None, None, 30));
        assert_eq!(p.parts_json(), r#"{"cpu":[40.0,10,61,30]}"#);
        assert!(p.update("ram", Some(3.0), None, 40));
        assert_eq!(p.text(), "cpu=40.0,10,61.4,30;ram=3.0,40,,");
        let again = Peaks::parse(5, &p.text());
        assert_eq!(again.parts_json(), p.parts_json());
    }
}
