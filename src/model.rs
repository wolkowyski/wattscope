//! What the power supply loses as heat, only where someone published it: the manufacturer's curve
//! for known models, or the minimum its certification requires. Outside those points there is no
//! figure at all.

/// Efficiency by load fraction.
type Curve = &'static [(f64, f64)];

pub struct PsuModel {
    pub id: &'static str,
    pub name: &'static str,
    /// Set when the model fixes the capacity; generic tiers take it from the user.
    pub rated_w: Option<f64>,
    curve: Curve,
}

/// Models come from the be quiet! Straight Power 12 datasheet (230 V; 2, 10, 20, 50 and 100 % load).
/// Tiers are the 80 PLUS minimums for 230 V EU internal supplies, which start at 20 % load.
/// Titanium is missing on purpose: the sources found disagree (docs/RESEARCH.md).
pub const PSUS: [PsuModel; 10] = [
    straight_power(
        "bq-sp12-750",
        "be quiet! Straight Power 12 750 W",
        750.0,
        &[
            (0.02, 0.65),
            (0.1, 0.883),
            (0.2, 0.926),
            (0.5, 0.938),
            (1.0, 0.929),
        ],
    ),
    straight_power(
        "bq-sp12-850",
        "be quiet! Straight Power 12 850 W",
        850.0,
        &[
            (0.02, 0.61),
            (0.1, 0.892),
            (0.2, 0.931),
            (0.5, 0.94),
            (1.0, 0.923),
        ],
    ),
    straight_power(
        "bq-sp12-1000",
        "be quiet! Straight Power 12 1000 W",
        1000.0,
        &[
            (0.02, 0.64),
            (0.1, 0.881),
            (0.2, 0.922),
            (0.5, 0.939),
            (1.0, 0.918),
        ],
    ),
    straight_power(
        "bq-sp12-1200",
        "be quiet! Straight Power 12 1200 W",
        1200.0,
        &[
            (0.02, 0.65),
            (0.1, 0.89),
            (0.2, 0.931),
            (0.5, 0.937),
            (1.0, 0.924),
        ],
    ),
    straight_power(
        "bq-sp12-1500",
        "be quiet! Straight Power 12 1500 W",
        1500.0,
        &[
            (0.02, 0.65),
            (0.1, 0.905),
            (0.2, 0.931),
            (0.5, 0.939),
            (1.0, 0.919),
        ],
    ),
    tier("white", "80 Plus", &[(0.2, 0.82), (0.5, 0.85), (1.0, 0.82)]),
    tier(
        "bronze",
        "80 Plus Bronze",
        &[(0.2, 0.85), (0.5, 0.88), (1.0, 0.85)],
    ),
    tier(
        "silver",
        "80 Plus Silver",
        &[(0.2, 0.87), (0.5, 0.90), (1.0, 0.87)],
    ),
    tier(
        "gold",
        "80 Plus Gold",
        &[(0.2, 0.90), (0.5, 0.92), (1.0, 0.89)],
    ),
    tier(
        "platinum",
        "80 Plus Platinum",
        &[(0.2, 0.92), (0.5, 0.94), (1.0, 0.90)],
    ),
];

const fn straight_power(
    id: &'static str,
    name: &'static str,
    rated_w: f64,
    curve: Curve,
) -> PsuModel {
    PsuModel {
        id,
        name,
        rated_w: Some(rated_w),
        curve,
    }
}

const fn tier(id: &'static str, name: &'static str, curve: Curve) -> PsuModel {
    PsuModel {
        id,
        name,
        rated_w: None,
        curve,
    }
}

pub fn psu(id: &str) -> Option<&'static PsuModel> {
    PSUS.iter().find(|p| p.id == id)
}

impl PsuModel {
    /// Watts lost as heat at a DC load, or None outside the published range. Losses grow almost
    /// linearly between published points while efficiency does not, so losses are interpolated.
    pub fn loss(&self, dc: f64, rated_w: f64) -> Option<f64> {
        let lost = |(load, eff): (f64, f64)| load * (1.0 / eff - 1.0);
        let load = dc / rated_w;
        let pair = self
            .curve
            .windows(2)
            .find(|p| (p[0].0..=p[1].0).contains(&load))?;
        let (a, b) = (pair[0], pair[1]);
        let fraction = lost(a) + (lost(b) - lost(a)) * (load - a.0) / (b.0 - a.0);
        Some(fraction * rated_w)
    }

    /// Loss behind a known outlet reading, where `ac = dc + loss(dc)`.
    pub fn loss_from_ac(&self, ac: f64, rated_w: f64) -> Option<f64> {
        let at = |load: f64| load * rated_w + self.loss(load * rated_w, rated_w).unwrap_or(0.0);
        let (mut lo, mut hi) = (self.curve[0].0, self.curve[self.curve.len() - 1].0);
        if !(at(lo)..=at(hi)).contains(&ac) {
            return None;
        }
        for _ in 0..40 {
            let mid = (lo + hi) / 2.0;
            if at(mid) < ac {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        Some(ac - lo * rated_w)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loss_matches_every_published_point() {
        for p in &PSUS {
            let rated = p.rated_w.unwrap_or(500.0); // exact load fractions in floating point
            for &(load, eff) in p.curve {
                let dc = load * rated;
                let loss = p
                    .loss(dc, rated)
                    .unwrap_or_else(|| panic!("{} at {load}", p.id));
                assert!((dc / (dc + loss) - eff).abs() < 1e-9, "{}", p.id);
            }
        }
    }

    #[test]
    fn nothing_is_made_up_outside_the_published_range() {
        let gold = psu("gold").unwrap();
        assert_eq!(gold.loss(60.0, 650.0), None); // 9 %: the certification starts at 20 %
        assert_eq!(gold.loss(700.0, 650.0), None);
        assert_eq!(gold.loss_from_ac(60.0, 650.0), None);
        assert!(psu("bq-sp12-1000").unwrap().loss(60.0, 1000.0).is_some());
    }

    #[test]
    fn loss_from_ac_reverses_the_loss() {
        let p = psu("bq-sp12-1000").unwrap();
        for dc in [25.0, 60.0, 340.0, 990.0] {
            let loss = p.loss(dc, 1000.0).unwrap();
            assert!((p.loss_from_ac(dc + loss, 1000.0).unwrap() - loss).abs() < 1e-6);
        }
    }
}
