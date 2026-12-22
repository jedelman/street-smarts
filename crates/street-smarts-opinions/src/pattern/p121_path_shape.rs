//! P121 Path Shape — a path should bulge in the middle and narrow at the
//! ends, forming a real place to linger, not just a straight line to move
//! through.
//!
//! From Alexander, *A Pattern Language*, Pattern 121 (p. 589), via
//! patternlanguage.cc/Patterns/Path-Shape-(121):
//! > **Problem:** Streets should be for staying in, and not just for
//! > moving through, the way they are today.
//! > **Solution:** Make a bulge in the middle of a public path, and make
//! > the ends narrower, so that the path forms an enclosure which is a
//! > place to stay, not just a place to pass through.
//!
//! # A structurally guaranteed gap this opinion found, and closed
//!
//! `path_network.rs`'s original v0.2 design built each `Street` as a bare
//! straight segment between two block centroids -- exactly two centerline
//! points, start and end, nothing between. A straight 2-point line has no
//! midpoint to bulge BY CONSTRUCTION, not by chance: `bulge_fraction`
//! (below) was mathematically guaranteed to read 0.0 on any street that
//! generator produced.
//!
//! v0.3 of `path_network` closed this: every segment it emits now bulges
//! its midpoint perpendicular to the straight line between its endpoints
//! by `row_width_m * 1.5`, clearing this opinion's own "at least the
//! street's own row_width_m" bar by construction. `p61_small_public_squares`'s
//! own connector links are unaffected and still bare 2-point lines -- see
//! that operator's own module doc for why it wasn't in scope here.
//!
//! # One checkable metric
//!
//! `bulge_fraction`: the fraction of streets that open out in the middle, one of two
//! ways. Either the line itself bows aside by at least the street's own `row_width_m`,
//! or (since 2026-12-22) a public square opens off the middle half of the street: the
//! bulge the pattern describes, "an enclosure which is a place to stay", with the
//! narrower ends either side.

use std::collections::BTreeMap;
use street_smarts_core::geometry::LngLat;
use crate::courts::{distance_to, is_court};
use street_smarts_core::nir::{Neighborhood, OpenSpace, OpenSpaceKind};
use street_smarts_core::opinion::{Opinion, OpinionFamily, OpinionOutput, SourceCitation};
use street_smarts_core::timer::Timer;

pub struct P121PathShape;

/// Perpendicular distance in meters from `p` to the line through `a`-`b`,
/// using the same flat local-meter projection `p106_positive_outdoor_space`'s
/// own `hull` module uses.
fn perp_distance_m(p: &LngLat, a: &LngLat, b: &LngLat) -> f64 {
    let lat0 = a.lat;
    let mlat = lat0.to_radians().cos();
    let to_xy = |q: &LngLat| (q.lng * mlat * 111_320.0, q.lat * 110_540.0);
    let (ax, ay) = to_xy(a);
    let (bx, by) = to_xy(b);
    let (px, py) = to_xy(p);
    let dx = bx - ax;
    let dy = by - ay;
    let len2 = dx * dx + dy * dy;
    if len2 <= 0.0 {
        return ((px - ax).powi(2) + (py - ay).powi(2)).sqrt();
    }
    ((dy * (px - ax) - dx * (py - ay)).abs()) / len2.sqrt()
}

/// How far from a street's middle line a square can start and still be part of the
/// street: half of a 10 m walking street, and a step.
const OPENS_WITHIN_M: f64 = 5.5;

impl Opinion for P121PathShape {
    fn name(&self) -> &'static str {
        "p121_path_shape"
    }
    fn family(&self) -> OpinionFamily {
        OpinionFamily::Pattern
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p121".into(),
            display: "Alexander et al., A Pattern Language, Pattern 121 (Path Shape)".into(),
            url: Some("https://patternlanguage.cc/Patterns/Path-Shape-(121)".into()),
        }
    }
    fn value_range(&self) -> (f64, f64) {
        (0.0, 1.0)
    }

    fn evaluate(&self, n: &Neighborhood) -> OpinionOutput {
        let timer = Timer::start();

        if n.streets.is_empty() {
            return OpinionOutput::NoView {
                reason: "No streets in this neighborhood.".into(),
                runtime_ms: timer.elapsed_ms(),
            };
        }

        let mut bulging: Vec<bool> = Vec::new();
        let mut straight: Vec<String> = Vec::new();
        let mut details: BTreeMap<String, String> = BTreeMap::new();
        let mut n_two_point = 0;

        let squares: Vec<_> = n.open_space.iter().filter(|o| o.kind == OpenSpaceKind::Plaza && !is_court(o)).collect();
        let mut n_squares = 0;
        for s in &n.streets {
            if let (Some(a), Some(b)) = (s.centerline.first(), s.centerline.last()) {
                let at = |t: f64| LngLat::new(a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t);
                let opens = |q: &&OpenSpace| (0..=20).any(|i| distance_to(q, &at(0.25 + 0.025 * i as f64)) <= OPENS_WITHIN_M);
                if squares.iter().any(opens) {
                    n_squares += 1;
                    bulging.push(true);
                    continue;
                }
            }
            if s.centerline.len() < 3 {
                n_two_point += 1;
                bulging.push(false);
                straight.push(s.id.clone());
                continue;
            }
            let a = s.centerline.first().unwrap();
            let b = s.centerline.last().unwrap();
            let max_dev = s.centerline[1..s.centerline.len() - 1].iter()
                .map(|p| perp_distance_m(p, a, b))
                .fold(0.0_f64, f64::max);
            let width = s.row_width_m.unwrap_or(4.0).max(0.1);
            let has_bulge = max_dev >= width;
            bulging.push(has_bulge);
            details.insert(format!("{}.max_deviation_m", s.id), format!("{max_dev:.2}"));
            if !has_bulge {
                straight.push(s.id.clone());
            }
        }

        let value = bulging.iter().filter(|b| **b).count() as f64 / bulging.len() as f64;

        let mut sub_scores: BTreeMap<String, f64> = BTreeMap::new();
        sub_scores.insert("bulge_fraction".into(), value);

        details.insert("n_streets".into(), n.streets.len().to_string());
        details.insert("n_two_point_straight_lines".into(), n_two_point.to_string());
        details.insert("n_opening_into_a_square".into(), n_squares.to_string());

        OpinionOutput::Value {
            value,
            method_summary: format!(
                "{} street(s); {:.0}% open out in the middle, {} of them into a public square. {} \
                 run dead straight.",
                n.streets.len(), value * 100.0, n_squares, n_two_point
            ),
            sub_scores,
            details,
            caveats: vec![
                "p61_small_public_squares's own connector links are still bare 2-point straight \
                 lines -- only path_network's segments bulge as of v0.3. See this module's own \
                 doc comment.".into(),
                "Doesn't check 'narrower at the ends' at all -- centerline geometry alone can't \
                 express varying path WIDTH along its length; row_width_m is one flat value per \
                 street.".into(),
            ],
            contributing_features: straight,
            runtime_ms: timer.elapsed_ms(),
            model_version: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::nir::{NeighborhoodMeta, Street};

    fn nbhd(streets: Vec<Street>) -> Neighborhood {
        Neighborhood {
            id: "test".into(), bbox_wgs84: [0.0, 0.0, 0.01, 0.01],
            parcels: vec![], buildings: vec![], streets, open_space: vec![],
            boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "P121 unit fixture".into(),
            },
            pattern_fields: vec![],
            trees: vec![],
            ground_cover: vec![],
            transit: vec![],
        }
    }

    fn pt(x_m: f64, y_m: f64) -> LngLat {
        let m = 1.0 / 111_320.0;
        LngLat::new(x_m * m, y_m * m)
    }

    #[test]
    fn a_square_off_the_middle_is_a_bulge_and_one_at_the_end_is_not() {
        let mut n = nbhd(vec![Street {
            id: "S".into(), centerline: vec![pt(0.0, 0.0), pt(100.0, 0.0)],
            row_width_m: Some(10.0), classification: None, surface: None,
        }]);
        let square = |x: f64| OpenSpace {
            id: "SQ".into(),
            polygon: street_smarts_core::geometry::Polygon::from_ring(vec![pt(x, 5.0), pt(x + 20.0, 5.0), pt(x + 20.0, 20.0), pt(x, 20.0)]),
            kind: OpenSpaceKind::Plaza,
        };
        for (x, want) in [(40.0, 1.0), (95.0, 0.0)] {
            n.open_space = vec![square(x)];
            match P121PathShape.evaluate(&n) {
                OpinionOutput::Value { value, .. } => assert!((value - want).abs() < 1e-9, "square at {x}: {value}"),
                other => panic!("expected Value, got {other:?}"),
            }
        }
    }

    #[test]
    fn no_streets_is_no_view() {
        assert!(matches!(P121PathShape.evaluate(&nbhd(vec![])), OpinionOutput::NoView { .. }));
    }

    #[test]
    fn a_bare_two_point_street_has_no_bulge() {
        // Matches p61_small_public_squares's own connector links, which
        // are still bare 2-point straight lines -- see this module's own
        // doc comment.
        let s = Street { id: "S1".into(), centerline: vec![pt(0.0, 0.0), pt(100.0, 0.0)], classification: Some("local".into()), row_width_m: Some(4.0), surface: None };
        let out = P121PathShape.evaluate(&nbhd(vec![s]));
        match out {
            OpinionOutput::Value { sub_scores, contributing_features, .. } => {
                assert!((sub_scores["bulge_fraction"] - 0.0).abs() < 1e-6);
                assert!(contributing_features.contains(&"S1".to_string()));
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn the_generators_own_1_5x_bulge_clears_the_check() {
        // Matches path_network's real v0.3 output shape: midpoint offset
        // row_width_m * 1.5 perpendicular to the straight line -- see
        // path_network.rs's own BULGE_MULTIPLIER constant.
        let row_width = 5.5;
        let bulge = row_width * 1.5;
        let s = Street { id: "S1".into(), centerline: vec![pt(0.0, 0.0), pt(50.0, bulge), pt(100.0, 0.0)], classification: Some("local".into()), row_width_m: Some(row_width), surface: None };
        let out = P121PathShape.evaluate(&nbhd(vec![s]));
        match out {
            OpinionOutput::Value { sub_scores, contributing_features, .. } => {
                assert!((sub_scores["bulge_fraction"] - 1.0).abs() < 1e-6);
                assert!(contributing_features.is_empty());
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_dead_straight_three_point_street_has_no_bulge() {
        let s = Street { id: "S1".into(), centerline: vec![pt(0.0, 0.0), pt(50.0, 0.0), pt(100.0, 0.0)], classification: Some("local".into()), row_width_m: Some(4.0), surface: None };
        let out = P121PathShape.evaluate(&nbhd(vec![s]));
        match out {
            OpinionOutput::Value { sub_scores, .. } => {
                assert!((sub_scores["bulge_fraction"] - 0.0).abs() < 1e-6);
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_real_wide_bulge_scores_full_credit() {
        // Midpoint offset 6m perpendicular on a 4m-wide path -- a real,
        // noticeable bulge exceeding the path's own width.
        let s = Street { id: "S1".into(), centerline: vec![pt(0.0, 0.0), pt(50.0, 6.0), pt(100.0, 0.0)], classification: Some("local".into()), row_width_m: Some(4.0), surface: None };
        let out = P121PathShape.evaluate(&nbhd(vec![s]));
        match out {
            OpinionOutput::Value { sub_scores, contributing_features, .. } => {
                assert!((sub_scores["bulge_fraction"] - 1.0).abs() < 1e-6);
                assert!(contributing_features.is_empty());
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }
}
