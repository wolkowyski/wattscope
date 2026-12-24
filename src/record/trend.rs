//! Watts and degrees of the last 24 hours, for the chart. One point every few seconds stays in memory; after a
//! restart, what the history file kept fills the gap with less detail.

use std::collections::VecDeque;

use crate::json;

/// Seconds that a point covers.
const STEP: u64 = 10;
pub const DAY: u64 = 24 * 3600;
const POINTS: usize = (DAY / STEP) as usize;
/// More would not fit in the width of the chart.
const DRAWN: u64 = 360;

/// The groups of the chart: CPU, video cards, RAM and the rest. None when there is no figure.
pub type Watts = [Option<f64>; 4];
/// Degrees of the CPU and of the hottest video card.
pub type Heat = [Option<f64>; 2];

/// What was used during a while, which can grow or join another one.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Slice {
    start: u64,
    /// Watt-seconds of each group, and for how long it was known.
    energy: [f32; 4],
    seconds: [f32; 4],
    /// The same for the degrees.
    warmth: [f32; 2],
    felt: [f32; 2],
    /// Lowest and highest total.
    lo: f32,
    hi: f32,
}

impl Slice {
    fn starting(start: u64) -> Self {
        Self {
            start,
            lo: f32::INFINITY,
            ..Self::default()
        }
    }

    pub fn add(&mut self, seconds: f64, watts: &Watts, heat: &Heat) {
        let total: f64 = watts.iter().flatten().sum();
        self.lo = self.lo.min(total as f32);
        self.hi = self.hi.max(total as f32);
        for (i, w) in watts.iter().enumerate() {
            if let Some(w) = w {
                self.energy[i] += (w * seconds) as f32;
                self.seconds[i] += seconds as f32;
            }
        }
        for (i, celsius) in heat.iter().enumerate() {
            if let Some(celsius) = celsius {
                self.warmth[i] += (celsius * seconds) as f32;
                self.felt[i] += seconds as f32;
            }
        }
    }

    fn join(&mut self, other: &Self) {
        self.lo = self.lo.min(other.lo);
        self.hi = self.hi.max(other.hi);
        for i in 0..4 {
            self.energy[i] += other.energy[i];
            self.seconds[i] += other.seconds[i];
        }
        for i in 0..2 {
            self.warmth[i] += other.warmth[i];
            self.felt[i] += other.felt[i];
        }
    }

    pub fn average(&self) -> Watts {
        std::array::from_fn(|i| mean(self.energy[i], self.seconds[i]))
    }

    pub fn heat(&self) -> Heat {
        std::array::from_fn(|i| mean(self.warmth[i], self.felt[i]))
    }
}

fn mean(sum: f32, seconds: f32) -> Option<f64> {
    (seconds > 0.0).then(|| f64::from(sum / seconds))
}

#[derive(Default)]
pub struct Trend(VecDeque<Slice>);

impl Trend {
    /// `now` is when the reading was taken, at the end of `seconds`.
    pub fn add(&mut self, now: u64, seconds: f64, watts: &Watts, heat: &Heat) {
        if watts.iter().all(Option::is_none) {
            return;
        }
        let start = now - now % STEP;
        if self.0.back().is_none_or(|last| last.start != start) {
            self.0.push_back(Slice::starting(start));
            if self.0.len() > POINTS {
                self.0.pop_front();
            }
        }
        if let Some(last) = self.0.back_mut() {
            last.add(seconds, watts, heat);
        }
    }

    /// Spreads an average over the time it covers.
    pub fn fill(&mut self, from: u64, to: u64, watts: &Watts, heat: &Heat) {
        for at in (from..to).step_by(STEP as usize) {
            self.add(at, STEP as f64, watts, heat);
        }
    }

    /// The last `span` seconds: `{"step", "points": [[time, cpu, gpu, ram, rest, lowest, highest,
    /// cpu degrees, gpu degrees]]}`.
    pub fn json(&self, now: u64, span: u64) -> String {
        let step = span.div_ceil(DRAWN).div_ceil(STEP).max(1) * STEP;
        let mut groups: Vec<Slice> = Vec::new();
        for point in self.0.iter().filter(|p| p.start + span >= now) {
            let start = point.start - point.start % step;
            if groups.last().is_none_or(|g| g.start != start) {
                groups.push(Slice::starting(start));
            }
            if let Some(group) = groups.last_mut() {
                group.join(point);
            }
        }
        let points = groups.iter().map(|g| {
            let watts = g.average().map(|w| json::number(w, 1)).join(",");
            let heat = g.heat().map(|c| json::number(c, 0)).join(",");
            format!("[{},{watts},{:.1},{:.1},{heat}]", g.start, g.lo, g.hi)
        });
        format!(r#"{{"step":{step},"points":{}}}"#, json::list(points))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_800_000_000;
    const WATTS: Watts = [Some(30.0), Some(100.0), None, Some(20.0)];

    #[test]
    fn a_long_span_joins_points_and_keeps_the_peaks() {
        let mut trend = Trend::default();
        for i in 0..1200 {
            let gpu = if i == 600 { 300.0 } else { 100.0 };
            let watts = [Some(30.0), Some(gpu), None, Some(20.0)];
            trend.add(START + i, 1.0, &watts, &[None, Some(gpu / 5.0)]);
        }
        let now = START + 1200;
        let short = trend.json(now, 1800);
        assert!(short.starts_with(
            r#"{"step":10,"points":[[1800000000,30.0,100.0,null,20.0,150.0,150.0,null,20],"#
        ));
        assert_eq!(short.matches('[').count(), 1 + 120);
        assert!(short.contains("[1800000600,30.0,120.0,null,20.0,150.0,350.0,null,24]"));
        let day = trend.json(now, DAY);
        assert!(day.starts_with(r#"{"step":240,"#));
        assert_eq!(day.matches('[').count(), 1 + 5);
        assert!(day.contains(",350.0,null,"));
        assert_eq!(trend.json(now + DAY, 1800), r#"{"step":10,"points":[]}"#);
    }

    #[test]
    fn only_a_day_is_kept() {
        let mut trend = Trend::default();
        trend.fill(START, START + 2 * DAY, &WATTS, &[Some(50.0), None]);
        assert_eq!(trend.0.len(), POINTS);
        assert_eq!(trend.0[0].start, START + DAY);
        assert_eq!(trend.0[0].average(), WATTS);
        assert_eq!(trend.0[0].heat(), [Some(50.0), None]);
    }
}
