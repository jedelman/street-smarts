//! P61 Small Public Squares — are the generated plazas actually small, or
//! did the generator produce a handful of oversized "squares" that read as
//! parking lots?
//!
//! From Alexander, *A Pattern Language*, Pattern 61, via
//! patternlanguage.cc/Patterns/Small-Public-Squares-(61) (read 2026-12-22):
//! > Make a public square much smaller than you would at first imagine; usually no
//! > more than 45 to 60 feet across, never more than 70 feet across. This applies
//! > only to its width in the short direction. In the long direction it can
//! > certainly be longer.
//!
//! # What this checks
//! Every public square (`OpenSpaceKind::Plaza`, not counting the courts inside
//! blocks, which are P67's and P115's) by its width in the short direction: the
//! narrowest strip it fits in. `value` is the share of all squares' area in ones no
//! more than 70 feet across; `within_usual` is the share no more than 60.
//!
//! Until 2026-12-22 this took the square root of the area for a width and counted
//! courts as squares. A square 60 feet by 130, which the text allows, failed.

use std::collections::BTreeMap;
use crate::courts::is_court;
use street_smarts_core::geometry::LngLat;
use street_smarts_core::nir::{Neighborhood, OpenSpaceKind};
use street_smarts_core::opinion::{Opinion, OpinionFamily, OpinionOutput, SourceCitation};
use street_smarts_core::timer::Timer;

/// "never more than 70 feet across"
const MAX_WIDTH_M: f64 = 21.34;
/// "usually no more than 45 to 60 feet across"
const USUAL_WIDTH_M: f64 = 18.29;

/// The narrowest strip a ring fits in, in metres.
fn short_width_m(ring: &[LngLat]) -> f64 {
    let Some(o) = ring.first() else { return 0.0 };
    let k = 111_320.0 * o.lat.to_radians().cos();
    let pts: Vec<(f64, f64)> = ring.iter().map(|p| ((p.lng - o.lng) * k, (p.lat - o.lat) * 110_540.0)).collect();
    // The narrowest strip runs along an edge of the convex hull, and every hull edge
    // joins two corners with all the others on one side of it.
    let mut best = f64::MAX;
    for (i, a) in pts.iter().enumerate() {
        for b in &pts[i + 1..] {
            let l = (b.0 - a.0).hypot(b.1 - a.1);
            if l < 0.01 {
                continue;
            }
            let off = |p: &(f64, f64)| ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)) / l;
            let (lo, hi) = pts.iter().map(off).fold((f64::MAX, f64::MIN), |m, d| (m.0.min(d), m.1.max(d)));
            if lo > -0.01 || hi < 0.01 {
                best = best.min(hi - lo);
            }
        }
    }
    if best == f64::MAX { 0.0 } else { best }
}

pub struct P61SmallPublicSquares;

impl Opinion for P61SmallPublicSquares {
    fn name(&self) -> &'static str {
        "p61_small_public_squares"
    }
    fn family(&self) -> OpinionFamily {
        OpinionFamily::Pattern
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p61".into(),
            display: "Alexander et al., A Pattern Language, Pattern 61 (Small Public Squares)".into(),
            url: Some("https://patternlanguage.com/apl/aplsample/apl61/apl61.htm".into()),
        }
    }
    fn value_range(&self) -> (f64, f64) {
        (0.0, 1.0)
    }

    fn evaluate(&self, n: &Neighborhood) -> OpinionOutput {
        let timer = Timer::start();

        let plazas: Vec<_> = n.open_space.iter().filter(|o| o.kind == OpenSpaceKind::Plaza && !is_court(o)).collect();
        if plazas.is_empty() {
            return OpinionOutput::NoView {
                reason: "No Plaza open-space entities found -- run p61_small_public_squares first."
                    .into(),
                runtime_ms: timer.elapsed_ms(),
            };
        }

        let mut total_area = 0.0;
        let mut small_area = 0.0;
        let mut usual_area = 0.0;
        let mut oversized: Vec<String> = Vec::new();

        for p in &plazas {
            let area = p.polygon.area_m2();
            let width_m = short_width_m(&p.polygon.outer);
            total_area += area;
            if width_m <= USUAL_WIDTH_M + 0.05 {
                usual_area += area;
            }
            if width_m <= MAX_WIDTH_M {
                small_area += area;
            } else {
                oversized.push(p.id.clone());
            }
        }

        let value = if total_area > 0.0 { small_area / total_area } else { 0.0 };
        let count_fraction = (plazas.len() - oversized.len()) as f64 / plazas.len() as f64;

        let mut sub_scores: BTreeMap<String, f64> = BTreeMap::new();
        sub_scores.insert("area_weighted_fraction".into(), value);
        sub_scores.insert("count_fraction".into(), count_fraction);
        sub_scores.insert("within_usual".into(), if total_area > 0.0 { usual_area / total_area } else { 0.0 });

        let mut details: BTreeMap<String, String> = BTreeMap::new();
        details.insert("n_plazas".into(), plazas.len().to_string());
        details.insert("n_oversized".into(), oversized.len().to_string());
        details.insert("total_plaza_area_m2".into(), format!("{:.0}", total_area));
        details.insert("max_width_m".into(), format!("{:.1}", MAX_WIDTH_M));

        OpinionOutput::Value {
            value,
            method_summary: format!(
                "{} of {} public squares are no more than {:.1} m (70 feet) across the short way; {} are wider.",
                plazas.len() - oversized.len(),
                plazas.len(),
                MAX_WIDTH_M,
                oversized.len()
            ),
            sub_scores,
            details,
            caveats: vec![
                "Courts inside blocks aren't counted: they're the block's common land, not public squares.".into(),
                "Doesn't check what's AROUND the plaza (enclosure, activity, seating) -- only \
                 whether the open-space geometry itself stays within Alexander's own explicit \
                 size bound."
                    .into(),
            ],
            contributing_features: oversized,
            runtime_ms: timer.elapsed_ms(),
            model_version: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::geometry::Polygon;
    use street_smarts_core::nir::{NeighborhoodMeta, OpenSpace};

    fn nbhd(open_space: Vec<OpenSpace>) -> Neighborhood {
        Neighborhood {
            id: "test".into(),
            bbox_wgs84: [0.0, 0.0, 0.01, 0.01],
            parcels: vec![],
            buildings: vec![],
            streets: vec![],
            open_space,
            boundaries: vec![],
            activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(),
                fetched_at: "test".into(),
                license: "test".into(),
                layer_provenance: Default::default(),
                label: "P61 opinion fixture".into(),
            },
            pattern_fields: vec![],
            trees: vec![],
            ground_cover: vec![],
            transit: vec![],
        }
    }

    /// A roughly-square plaza `side_m` meters on a side, near the equator
    /// where 1 degree of lng/lat is ~111,320m / ~110,540m.
    fn square_plaza(id: &str, side_m: f64) -> OpenSpace {
        let d_lng = side_m / 111_320.0;
        let d_lat = side_m / 110_540.0;
        OpenSpace {
            id: id.into(),
            polygon: Polygon::from_ring(vec![
                LngLat::new(0.0, 0.0),
                LngLat::new(d_lng, 0.0),
                LngLat::new(d_lng, d_lat),
                LngLat::new(0.0, d_lat),
                LngLat::new(0.0, 0.0),
            ]),
            kind: OpenSpaceKind::Plaza,
        }
    }

    #[test]
    fn no_plazas_is_no_view() {
        assert!(matches!(P61SmallPublicSquares.evaluate(&nbhd(vec![])), OpinionOutput::NoView { .. }));
    }

    #[test]
    fn small_plaza_scores_full() {
        let n = nbhd(vec![square_plaza("sq0", 12.0)]);
        match P61SmallPublicSquares.evaluate(&n) {
            OpinionOutput::Value { value, details, .. } => {
                assert!((value - 1.0).abs() < 1e-6, "got {value}");
                assert_eq!(details["n_oversized"], "0");
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn oversized_plaza_is_flagged_and_scores_zero() {
        let n = nbhd(vec![square_plaza("huge", 40.0)]);
        match P61SmallPublicSquares.evaluate(&n) {
            OpinionOutput::Value { value, contributing_features, .. } => {
                assert!(value.abs() < 1e-6, "got {value}");
                assert_eq!(contributing_features, vec!["huge".to_string()]);
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_long_narrow_square_is_small_and_a_court_is_not_a_square() {
        let mut long = square_plaza("long", 18.0);
        for p in long.polygon.outer.iter_mut() {
            p.lat *= 3.0; // 18 m by 54
        }
        assert!((short_width_m(&long.polygon.outer) - 18.0).abs() < 0.1);
        let n = nbhd(vec![long, square_plaza("pad_P107_courtyard", 40.0)]);
        match P61SmallPublicSquares.evaluate(&n) {
            OpinionOutput::Value { value, details, .. } => {
                assert!((value - 1.0).abs() < 1e-6, "got {value}");
                assert_eq!(details["n_plazas"], "1");
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn mixed_plazas_are_area_weighted() {
        // One small (12m, area ~144m²) and one large (40m, area ~1600m²) --
        // area-weighted fraction should be dominated by the large one, so
        // much lower than the simple 1-of-2 count fraction would suggest.
        let n = nbhd(vec![square_plaza("small", 12.0), square_plaza("huge", 40.0)]);
        match P61SmallPublicSquares.evaluate(&n) {
            OpinionOutput::Value { value, sub_scores, .. } => {
                assert!(value < sub_scores["count_fraction"], "area-weighted ({value}) should be pulled down below count fraction ({})", sub_scores["count_fraction"]);
                assert!((sub_scores["count_fraction"] - 0.5).abs() < 1e-9);
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }
}
