//! Pure estimation rules: what each unmeasured part draws and what the power supply loses.
//! The figures are typical values, not measurements, and everything here is shown as estimated.

use crate::inventory::DiskKind;

/// Efficiency by load fraction.
type Curve = &'static [(f64, f64)];

pub struct PsuModel {
    pub id: &'static str,
    pub name: &'static str,
    /// Set when the model fixes the capacity; generic tiers take it from the user.
    pub rated_w: Option<f64>,
    curve: Curve,
}

/// Tiers use the 80 PLUS minimums for 230 V EU internal supplies. The 2 % and 10 % points are not
/// part of the certification (except Titanium's 10 %): they follow the shape of the measured
/// Straight Power curve, scaled to each tier.
pub const PSUS: [PsuModel; 7] = [
    tier(
        "white",
        "80 Plus",
        &[
            (0.02, 0.56),
            (0.1, 0.78),
            (0.2, 0.82),
            (0.5, 0.85),
            (1.0, 0.82),
        ],
    ),
    tier(
        "bronze",
        "80 Plus Bronze",
        &[
            (0.02, 0.59),
            (0.1, 0.81),
            (0.2, 0.85),
            (0.5, 0.88),
            (1.0, 0.85),
        ],
    ),
    tier(
        "silver",
        "80 Plus Silver",
        &[
            (0.02, 0.60),
            (0.1, 0.83),
            (0.2, 0.87),
            (0.5, 0.90),
            (1.0, 0.87),
        ],
    ),
    tier(
        "gold",
        "80 Plus Gold",
        &[
            (0.02, 0.62),
            (0.1, 0.86),
            (0.2, 0.90),
            (0.5, 0.92),
            (1.0, 0.89),
        ],
    ),
    tier(
        "platinum",
        "80 Plus Platinum",
        &[
            (0.02, 0.64),
            (0.1, 0.88),
            (0.2, 0.92),
            (0.5, 0.94),
            (1.0, 0.90),
        ],
    ),
    tier(
        "titanium",
        "80 Plus Titanium",
        &[
            (0.02, 0.67),
            (0.1, 0.90),
            (0.2, 0.93),
            (0.5, 0.95),
            (1.0, 0.91),
        ],
    ),
    PsuModel {
        id: "bq-sp12-1000",
        name: "be quiet! Straight Power 12 1000 W",
        rated_w: Some(1000.0),
        // Cybenetics at 230 V, still to be confirmed (docs/RESEARCH.md).
        curve: &[
            (0.02, 0.640),
            (0.1, 0.881),
            (0.2, 0.922),
            (0.5, 0.939),
            (1.0, 0.918),
        ],
    },
];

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
    /// Watts lost as heat at a DC load. Losses grow almost linearly between published points while
    /// efficiency does not, so interpolating losses is what keeps the idle figure honest.
    pub fn loss(&self, dc: f64, rated_w: f64) -> f64 {
        let lost = |(load, eff): (f64, f64)| load * (1.0 / eff - 1.0);
        let load = dc / rated_w;
        let (first, last) = (self.curve[0], self.curve[self.curve.len() - 1]);
        let fraction = if load <= first.0 {
            lost(first) // fans and standby electronics never go to zero
        } else if load >= last.0 {
            lost((load, last.1))
        } else {
            let i = self.curve.partition_point(|p| p.0 < load);
            let (a, b) = (self.curve[i - 1], self.curve[i]);
            lost(a) + (lost(b) - lost(a)) * (load - a.0) / (b.0 - a.0)
        };
        fraction * rated_w
    }

    /// DC power behind a known outlet reading: the inverse of `dc + loss(dc)`.
    pub fn dc_from_ac(&self, ac: f64, rated_w: f64) -> f64 {
        let (mut lo, mut hi) = (0.0, ac);
        for _ in 0..40 {
            let mid = (lo + hi) / 2.0;
            if mid + self.loss(mid, rated_w) < ac {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        lo
    }
}

/// Between idle and active according to how busy the disk is (0 to 1).
pub fn disk_watts(kind: DiskKind, max_w: Option<f64>, busy: f64) -> f64 {
    let (idle, active) = match kind {
        DiskKind::Nvme => (0.6, max_w.unwrap_or(5.0)),
        DiskKind::SataSsd => (0.5, 2.5),
        DiskKind::Hdd => (4.5, 7.0),
        DiskKind::Usb => (0.3, 1.0),
    };
    idle + (active - idle).max(0.0) * busy.clamp(0.0, 1.0)
}

/// Light-load power per installed module, used when no sensor reports it.
pub fn ram_module_watts(kind: &str) -> f64 {
    match kind {
        "DDR5" => 1.5,
        "DDR4" => 2.0,
        "DDR3" => 2.5,
        kind if kind.starts_with("LPDDR") => 0.5,
        _ => 2.0,
    }
}

/// Fan sizes the settings ask for: millimetres, full-speed watts and full-speed RPM.
pub const FAN_SIZES: [(u32, f64, f64); 5] = [
    (80, 1.5, 2500.0),
    (92, 1.6, 2200.0),
    (120, 1.8, 1500.0),
    (140, 2.0, 1200.0),
    (200, 2.5, 800.0),
];
pub const PUMP_W: f64 = 3.0;
pub const RGB_W: f64 = 2.0;

/// `counts` follows FAN_SIZES. Without RPM readings, fans are assumed at 60 % speed.
pub fn fans_watts(counts: &[u32; FAN_SIZES.len()], rpm: Option<f64>) -> f64 {
    const ELECTRONICS: f64 = 0.1; // share that does not depend on speed
    FAN_SIZES
        .iter()
        .zip(counts)
        .map(|(&(_, watts, full_rpm), &n)| {
            let speed = rpm.map_or(0.6, |rpm| (rpm / full_rpm).clamp(0.0, 1.0));
            // Fan affinity law: power follows the cube of the speed.
            f64::from(n) * watts * (ELECTRONICS + (1.0 - ELECTRONICS) * speed.powi(3))
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eff(id: &str, dc: f64, rated: f64) -> f64 {
        dc / (dc + psu(id).unwrap().loss(dc, rated))
    }

    #[test]
    fn efficiency_matches_every_published_point() {
        for p in &PSUS {
            for &(load, expected) in p.curve {
                assert!(
                    (eff(p.id, load * 750.0, 750.0) - expected).abs() < 1e-9,
                    "{}",
                    p.id
                );
            }
        }
    }

    #[test]
    fn idle_efficiency_stays_between_its_neighbours() {
        // 60 W on 1000 W, between the 2 % (0.640) and 10 % (0.881) points. Interpolating the
        // efficiency itself would give 0.76.
        let e = eff("bq-sp12-1000", 60.0, 1000.0);
        assert!((0.82..0.84).contains(&e), "{e}");
    }

    #[test]
    fn losses_never_vanish_and_scale_past_full_load() {
        let p = psu("gold").unwrap();
        assert!(p.loss(0.0, 650.0) > 0.0);
        assert!((eff("gold", 1300.0, 650.0) - 0.89).abs() < 1e-9);
    }

    #[test]
    fn dc_from_ac_reverses_the_loss() {
        let p = psu("bronze").unwrap();
        for dc in [5.0, 60.0, 340.0, 700.0] {
            let ac = dc + p.loss(dc, 550.0);
            assert!((p.dc_from_ac(ac, 550.0) - dc).abs() < 1e-6);
        }
        // An outlet reading below the standby losses means the PC draws nothing.
        assert!(p.dc_from_ac(1.0, 550.0) < 1e-6);
    }

    #[test]
    fn disks_go_from_idle_to_the_power_the_drive_declares() {
        assert_eq!(disk_watts(DiskKind::Nvme, Some(6.5), 1.0), 6.5);
        assert!(disk_watts(DiskKind::Nvme, Some(6.5), 0.0) < 1.0);
        assert_eq!(disk_watts(DiskKind::Hdd, None, 7.0), 7.0); // busy is clamped
    }

    #[test]
    fn slower_fans_draw_much_less() {
        let three_120 = [0, 0, 3, 0, 0];
        let full = fans_watts(&three_120, Some(1500.0));
        assert!((full - 5.4).abs() < 1e-9);
        assert!(fans_watts(&three_120, Some(750.0)) < full / 4.0);
        assert_eq!(fans_watts(&[0; 5], None), 0.0);
    }
}
