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
//! # The score
//!
//! The share of streets that open out in the middle, in one of three ways:
//!
//! 1. The buildings stand further apart in the middle than at the ends, by a fifth or
//!    more (since 2026-12-22). This is the pattern as he draws it. Measured from wall
//!    to wall, so it needs walls on both sides.
//! 2. A public square opens off the middle half of the street, with the narrower ends
//!    either side.
//! 3. The street's own line bows aside by at least its width.
//!
//! The fifth is ours. Alexander gives no figure.

use std::collections::BTreeMap;
use street_smarts_core::geometry::LngLat;
use crate::courts::{distance_to, is_court};
use street_smarts_core::nir::{Building, Neighborhood, OpenSpace, OpenSpaceKind};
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
/// How much further apart the walls have to stand in the middle.
const OPENS_BY: f64 = 1.2;
/// The furthest out a wall still belongs to the street.
const WALL_WITHIN_M: f64 = 30.0;

/// How far apart the walls either side of `line` stand in the middle, over how far
/// apart they stand at the ends. None without a wall on both sides at every place
/// it's measured.
fn middle_over_ends(line: &[LngLat], buildings: &[Building]) -> Option<f64> {
    let o = line.first()?;
    let mlat = o.lat.to_radians().cos();
    let xy = |p: &LngLat| ((p.lng - o.lng) * mlat * 111_320.0, (p.lat - o.lat) * 110_540.0);
    let pts: Vec<(f64, f64)> = line.iter().map(xy).collect();
    let len: f64 = pts.windows(2).map(|w| (w[1].0 - w[0].0).hypot(w[1].1 - w[0].1)).sum();
    if len < 20.0 {
        return None;
    }
    let (x0, x1) = pts.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p.0 - WALL_WITHIN_M), b.max(p.0 + WALL_WITHIN_M)));
    let (y0, y1) = pts.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p.1 - WALL_WITHIN_M), b.max(p.1 + WALL_WITHIN_M)));
    let walls: Vec<_> = buildings.iter()
        .map(|b| b.polygon.outer.iter().map(xy).collect::<Vec<_>>())
        .filter(|r| r.iter().any(|p| p.0 > x0 && p.0 < x1 && p.1 > y0 && p.1 < y1))
        .flat_map(|r| (0..r.len()).map(|i| (r[i], r[(i + 1) % r.len()])).collect::<Vec<_>>())
        .collect();
    let width = |t: f64| {
        let mut left = t * len;
        for w in pts.windows(2) {
            let (dx, dy) = (w[1].0 - w[0].0, w[1].1 - w[0].1);
            let l = dx.hypot(dy);
            if left > l || l < 1e-9 {
                left -= l;
                continue;
            }
            let (ux, uy) = (dx / l, dy / l);
            let p = (w[0].0 + ux * left, w[0].1 + uy * left);
            let reach = |side: f64| {
                let (nx, ny) = (-uy * side, ux * side);
                walls.iter().filter_map(|(a, b)| {
                    let (ex, ey) = (b.0 - a.0, b.1 - a.1);
                    let cross = nx * ey - ny * ex;
                    if cross.abs() < 1e-9 { return None; }
                    let (qx, qy) = (a.0 - p.0, a.1 - p.1);
                    let (d, u) = ((qx * ey - qy * ex) / cross, (qx * ny - qy * nx) / cross);
                    (d > 0.0 && d <= WALL_WITHIN_M && (0.0..=1.0).contains(&u)).then_some(d)
                }).min_by(f64::total_cmp)
            };
            return Some(reach(1.0)? + reach(-1.0)?);
        }
        None
    };
    let mean = |at: &[f64]| at.iter().map(|t| width(*t)).sum::<Option<f64>>().map(|s| s / at.len() as f64);
    Some(mean(&[0.44, 0.5, 0.56])? / mean(&[0.12, 0.16, 0.84, 0.88])?)
}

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
        let (mut n_squares, mut n_opening) = (0, 0);
        for s in &n.streets {
            if middle_over_ends(&s.centerline, &n.buildings).is_some_and(|r| r >= OPENS_BY) {
                n_opening += 1;
                bulging.push(true);
                continue;
            }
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
        details.insert("n_wider_between_walls".into(), n_opening.to_string());
        details.insert("n_opening_into_a_square".into(), n_squares.to_string());

        OpinionOutput::Value {
            value,
            method_summary: format!(
                "{} streets; {:.0}% open out in the middle, {} where the buildings step back and {} \
                 into a public square.",
                n.streets.len(), value * 100.0, n_opening, n_squares
            ),
            sub_scores,
            details,
            caveats: vec![
                "Counts every street, including the ones along a park or the site's edge, which have \
                 buildings on one side only and can't open out this way.".into(),
                "A fifth wider in the middle is our threshold. Alexander gives no figure.".into(),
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
    fn walls_that_step_back_in_the_middle_open_a_street() {
        // Two rows of five houses, 10 m apart at the ends, the middle ones set back.
        let row = |back: [f64; 5]| {
            let mut n = nbhd(vec![Street { id: "S".into(), centerline: vec![pt(0.0, 0.0), pt(100.0, 0.0)], row_width_m: Some(10.0), classification: None, surface: None }]);
            for side in [-1.0, 1.0] {
                for (i, b) in back.iter().enumerate() {
                    let (x, y0, y1) = (20.0 * i as f64, side * (5.0 + b), side * (17.0 + b));
                    n.buildings.push(Building {
                        id: format!("{side}{i}"),
                        polygon: street_smarts_core::geometry::Polygon::from_ring(vec![pt(x, y0), pt(x + 20.0, y0), pt(x + 20.0, y1), pt(x, y1)]),
                        height_m: None, typology: None, year_built: None, parcel_id: None, floors: None, openings: vec![], interior_cells: vec![],
                        wall_thickness_m: None, roof: None, canopies: vec![], roof_segments: vec![], wall_niches: vec![], floor_uses: vec![], row: None, finish: None,
                    });
                }
            }
            match P121PathShape.evaluate(&n) {
                OpinionOutput::Value { value, .. } => value,
                other => panic!("expected Value, got {other:?}"),
            }
        };
        assert_eq!(row([0.0, 1.0, 2.0, 1.0, 0.0]), 1.0);
        assert_eq!(row([0.0; 5]), 0.0);
        assert_eq!(row([2.0, 1.0, 0.0, 1.0, 2.0]), 0.0, "narrower in the middle is no bulge");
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
