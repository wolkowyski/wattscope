//! What the power supply loses as heat. The efficiency comes from laboratory measurements: the
//! official 80 PLUS list, a manufacturer datasheet, or what 80 % of the supplies with the same
//! certification do. Every result is a range, because no source is exact.

use crate::hardware::estimate::Range;
use crate::say;

/// One `#brand` line, then `model|watts|rating and source|efficiency` lines. The efficiency is in
/// tenths of a percent at each of `LOADS`, blank if it was not tested. Made by scripts/psu_list.py.
pub const LIST: &str = include_str!("../../assets/psus.txt");

/// Fractions of the rated power where the supplies are measured.
const LOADS: [f64; 6] = [0.02, 0.05, 0.1, 0.2, 0.5, 1.0];
/// Losses without load as a fraction of the rated power: 10th to 90th percentile of the list.
const NO_LOAD: Range = Range::new(0.0033, 0.0145);
/// Lists measure at 115 V. At 230 V the same supply gains up to this much, judging by the ones
/// that were measured at both.
const GAIN_AT_230_V: f64 = 0.015;
/// Between two units of the same model.
const TOLERANCE: f64 = 0.005;

pub struct Tier {
    pub id: &'static str,
    pub name: &'static str,
    /// Its mark in the list.
    letter: char,
    /// 10th to 90th percentile of the supplies in the list, at each of `LOADS`.
    efficiency: [(f64, f64); 6],
}

#[rustfmt::skip]
pub const TIERS: [Tier; 6] = [
    Tier { id: "white", name: "80 Plus", letter: 'W', efficiency:
        [(0.529, 0.666), (0.688, 0.784), (0.759, 0.837), (0.808, 0.864), (0.837, 0.874), (0.803, 0.841)] },
    Tier { id: "bronze", name: "80 Plus Bronze", letter: 'B', efficiency:
        [(0.553, 0.699), (0.698, 0.799), (0.773, 0.848), (0.830, 0.879), (0.857, 0.891), (0.826, 0.861)] },
    Tier { id: "silver", name: "80 Plus Silver", letter: 'S', efficiency:
        [(0.566, 0.734), (0.717, 0.816), (0.796, 0.863), (0.856, 0.895), (0.884, 0.908), (0.853, 0.886)] },
    Tier { id: "gold", name: "80 Plus Gold", letter: 'G', efficiency:
        [(0.602, 0.777), (0.761, 0.849), (0.829, 0.884), (0.881, 0.914), (0.904, 0.919), (0.876, 0.898)] },
    Tier { id: "platinum", name: "80 Plus Platinum", letter: 'P', efficiency:
        [(0.655, 0.778), (0.794, 0.878), (0.859, 0.906), (0.905, 0.929), (0.922, 0.933), (0.893, 0.915)] },
    Tier { id: "titanium", name: "80 Plus Titanium", letter: 'T', efficiency:
        [(0.715, 0.758), (0.839, 0.875), (0.905, 0.927), (0.935, 0.948), (0.941, 0.948), (0.909, 0.929)] },
];

#[derive(Clone, Debug, PartialEq)]
pub struct Psu {
    /// What the settings file keeps: a tier, or `brand|model|watts|rating and source`.
    pub id: String,
    pub name: String,
    pub rated_w: f64,
    /// Where its efficiency comes from, for the page.
    pub source: Source,
    efficiency: [Range; 6],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
    Tier,
    /// 80 PLUS laboratory, at 115 V or at 230 V.
    Lab115,
    Lab230,
    Datasheet,
}

impl Psu {
    /// `rated_w` is only needed for a tier: a listed model has its own.
    pub fn find(id: &str, rated_w: Option<f64>) -> Result<Self, String> {
        if let Some(tier) = TIERS.iter().find(|t| t.id == id) {
            return Ok(Self::of_tier(
                tier,
                rated_w.ok_or_else(|| {
                    say!(
                        "Falta la potencia de la fuente",
                        "The power of the supply is missing"
                    )
                })?,
            ));
        }
        Self::listed(id).ok_or_else(|| say!("Fuente desconocida", "Unknown power supply"))
    }

    fn of_tier(tier: &Tier, rated_w: f64) -> Self {
        Self {
            id: tier.id.into(),
            name: tier.name.into(),
            rated_w,
            source: Source::Tier,
            efficiency: tier
                .efficiency
                .map(|(lo, hi)| Range::new(lo, hi + GAIN_AT_230_V)),
        }
    }

    fn listed(id: &str) -> Option<Self> {
        let (brand, rest) = id.split_once('|')?;
        let mut lines = LIST.lines();
        lines.find(|l| l.strip_prefix('#') == Some(brand))?;
        let line = lines
            .take_while(|l| !l.starts_with('#'))
            .find(|l| l.rsplit_once('|').is_some_and(|(key, _)| key == rest))?;
        let mut fields = line.split('|');
        let (model, watts, kind, values) = (
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
        );
        let source = match kind.get(1..) {
            Some("e") => Source::Lab230,
            Some("m") => Source::Datasheet,
            _ => Source::Lab115,
        };
        let gain = if source == Source::Lab115 {
            GAIN_AT_230_V
        } else {
            TOLERANCE
        };
        // Points without a test take what the supplies with the same rating do.
        let tier = TIERS.iter().find(|t| kind.starts_with(t.letter));
        let mut efficiency = Self::of_tier(tier.unwrap_or(&TIERS[5]), 1.0).efficiency;
        for (point, value) in efficiency.iter_mut().zip(values.split(',')) {
            if let Ok(tenths) = value.parse::<f64>() {
                let measured = tenths / 1000.0;
                *point = Range::new(measured - TOLERANCE, measured + gain);
            }
        }
        Some(Self {
            id: id.into(),
            name: format!("{brand} {model}"),
            rated_w: watts.parse().ok()?,
            source,
            efficiency,
        })
    }

    /// Watts lost at a DC load. Between two points the losses grow almost in a straight line while
    /// the efficiency does not, so the losses are what is interpolated.
    pub fn loss(&self, dc: Range) -> Range {
        Range::new(self.lost(dc.lo).lo, self.lost(dc.hi).hi)
    }

    fn lost(&self, dc: f64) -> Range {
        let load = dc / self.rated_w;
        let mut from = (0.0, NO_LOAD);
        let mut to = from;
        for (at, efficiency) in LOADS.into_iter().zip(self.efficiency) {
            let lost = |efficiency: f64| at * (1.0 / efficiency - 1.0);
            (from, to) = (
                to,
                (at, Range::new(lost(efficiency.hi), lost(efficiency.lo))),
            );
            if load <= at {
                break;
            }
        }
        let along = (load - from.0) / (to.0 - from.0);
        let between = |a: f64, b: f64| (a + (b - a) * along) * self.rated_w;
        Range::new(between(from.1.lo, to.1.lo), between(from.1.hi, to.1.hi))
    }

    /// Efficiency from 2 % to full load, as `(watts delivered, range)`, for the page to draw. The
    /// points get closer towards the low loads, where it changes the most.
    pub fn curve(&self) -> impl Iterator<Item = (f64, Range)> {
        (0..=40).map(|i| {
            let dc = self.rated_w * LOADS[0].powf(1.0 - f64::from(i) / 40.0);
            let lost = self.lost(dc);
            (dc, Range::new(dc / (dc + lost.hi), dc / (dc + lost.lo)))
        })
    }

    /// Losses behind an outlet reading, where `ac = dc + loss(dc)`.
    pub fn loss_from_ac(&self, ac: f64) -> Range {
        let solve = |lost: &dyn Fn(f64) -> f64| {
            let (mut lo, mut hi) = (0.0, ac);
            for _ in 0..40 {
                let mid = (lo + hi) / 2.0;
                if mid + lost(mid) < ac {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            ac - lo
        };
        Range::new(solve(&|dc| self.lost(dc).lo), solve(&|dc| self.lost(dc).hi))
    }
}

/// Losses when nobody said which supply it is: from a good small one to a basic large one.
pub fn loss_of_unknown(dc: Range) -> Range {
    let candidates = |tier: &'static Tier| {
        [450.0, 650.0, 850.0]
            .into_iter()
            .filter(move |rated| dc.hi <= *rated)
            .map(move |rated| Psu::of_tier(tier, rated).loss(dc))
    };
    candidates(&TIERS[0])
        .chain(candidates(&TIERS[4]))
        .reduce(|a, b| Range::new(a.lo.min(b.lo), a.hi.max(b.hi)))
        .unwrap_or_else(|| Psu::of_tier(&TIERS[3], dc.hi).loss(dc)) // 850 W or more: rarely basic
}

#[cfg(test)]
mod tests {
    use super::*;

    const SP12: &str = "be quiet!|Straight Power 12 1000W|1000|Pm";

    #[test]
    fn a_listed_model_brings_its_own_power_and_measurements() {
        let p = Psu::find(SP12, Some(650.0)).unwrap();
        assert_eq!((p.rated_w, p.source), (1000.0, Source::Datasheet));
        let lost = p.lost(200.0); // 92.2 % at 20 % load
        assert!(lost.lo < 200.0 / 0.922 - 200.0 && lost.hi > 200.0 / 0.922 - 200.0);
        assert!(lost.hi - lost.lo < 3.0, "{lost:?}");
        for unknown in ["diamond", "be quiet!|Nope|1|G", "Nobody|x|1|G", "be quiet!"] {
            assert!(Psu::find(unknown, Some(650.0)).is_err(), "{unknown}");
        }
        assert!(Psu::find("gold", None).is_err());
    }

    #[test]
    fn the_curve_goes_through_the_measurements() {
        let curve: Vec<_> = Psu::find(SP12, None).unwrap().curve().collect();
        let (first, last) = (curve[0], curve[curve.len() - 1]);
        assert!((first.0 - 20.0).abs() < 1e-6 && (last.0 - 1000.0).abs() < 1e-6);
        let (_, half) = curve
            .iter()
            .min_by_key(|(dc, _)| (dc - 500.0).abs() as u32)
            .unwrap();
        assert!(first.1.hi < last.1.lo && last.1.hi < half.hi, "{curve:?}");
        assert!(
            curve
                .iter()
                .all(|(_, e)| 0.5 < e.lo && e.lo <= e.hi && e.hi < 1.0)
        );
    }

    #[test]
    fn every_line_of_the_list_can_be_chosen() {
        let mut brand = "";
        for line in LIST.lines() {
            if let Some(name) = line.strip_prefix('#') {
                brand = name;
                continue;
            }
            let (key, values) = line.rsplit_once('|').unwrap();
            assert_eq!(
                (key.split('|').count(), values.split(',').count()),
                (3, 6),
                "{line}"
            );
            assert!(
                key.split('|').nth(1).unwrap().parse::<f64>().is_ok(),
                "{line}"
            );
            assert!(!brand.is_empty() && !brand.contains('|'));
        }
        assert!(Psu::find("Corsair|RPS0148 (CP-9020238) (CS650)|650|G", None).is_ok());
    }

    #[test]
    fn a_wider_guess_contains_the_narrower_one() {
        let dc = Range::new(80.0, 105.0);
        let model = Psu::find(SP12, None).unwrap().loss(dc);
        let tier = Psu::find("platinum", Some(1000.0)).unwrap().loss(dc);
        let unknown = loss_of_unknown(dc);
        assert!(
            tier.lo <= model.lo && model.hi <= tier.hi,
            "{tier:?} {model:?}"
        );
        assert!(unknown.lo < unknown.hi && unknown.lo > 4.0, "{unknown:?}");
        for dc in [Range::new(5.0, 9.0), Range::new(900.0, 1300.0)] {
            let lost = loss_of_unknown(dc);
            assert!(lost.lo > 0.0 && lost.lo < lost.hi, "{lost:?}");
        }
    }

    #[test]
    fn the_outlet_reading_gives_the_same_losses_as_the_load() {
        let p = Psu::find(SP12, None).unwrap();
        for dc in [10.0, 60.0, 340.0, 990.0, 1100.0] {
            let lost = p.lost(dc);
            assert!((p.loss_from_ac(dc + lost.lo).lo - lost.lo).abs() < 1e-6);
            assert!((p.loss_from_ac(dc + lost.hi).hi - lost.hi).abs() < 1e-6);
        }
    }
}
