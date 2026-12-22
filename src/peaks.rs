//! The highest reading of each part since the program started, or since the page asked to begin
//! again: what happened while nobody was looking.

use std::collections::BTreeMap;

use crate::json;

/// A value and when it was read, in Unix milliseconds.
type Peak = (f64, u128);

#[derive(Clone, Default)]
pub struct Peaks {
    since: u128,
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

    /// `{"since", "parts": {"cpu": [watts, when, degrees, when]}}`
    pub fn json(&self) -> String {
        let peak = |peak: Option<Peak>, decimals| match peak {
            Some((value, at)) => format!("{value:.decimals$},{at}"),
            None => "null,null".into(),
        };
        let parts = self.parts.iter().map(|(name, (watts, celsius))| {
            let (watts, celsius) = (peak(*watts, 1), peak(*celsius, 0));
            format!("{}:[{watts},{celsius}]", json::text(name))
        });
        let parts: Vec<String> = parts.collect();
        format!(
            r#"{{"since":{},"parts":{{{}}}}}"#,
            self.since,
            parts.join(",")
        )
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
        assert_eq!(p.json(), r#"{"since":5,"parts":{"cpu":[40.0,10,61,30]}}"#);
    }
}
