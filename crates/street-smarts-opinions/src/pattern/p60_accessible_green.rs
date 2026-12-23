//! P60 Accessible Green — a real, generously-sized green space within a
//! three-minute walk of every building, not a token patch.
//!
//! From Alexander, *A Pattern Language*, Pattern 60, via
//! patternlanguage.cc/Patterns/Accessible-Green-(60):
//! > **Problem:** People need green open places to go to; when they are
//! > close they use them. But if the greens are more than three minutes
//! > away, the distance overwhelms the need.
//! > **Solution:** Build one open public green within three minutes'
//! > walk -- about 750 feet -- of every house and workplace... Make the
//! > greens at least 150 feet across, and at least 60,000 square feet in
//! > area.
//!
//! # What counts as a green
//!
//! The part of an open space that's 150 feet (45.7 m) across, everywhere, has to be
//! 60,000 square feet (5,574 m²) on its own. That part is every place a circle 150
//! feet wide fits. A long thin park isn't a green however big it is, and one that
//! swells to a green in the middle counts for its middle.
//!
//! # The score
//!
//! The share of buildings within 750 feet (229 m, straight line) of the middle of a
//! green. No green, no score.
//!
//! Changed 2026-12-22. It used to be half this and half the share of *all* open
//! spaces big enough to be greens, which marked a place down for every small square it
//! had, though Alexander asks for those too (P61). And width was the bounding box's,
//! which a thin park lying at an angle could pass.

use std::collections::BTreeMap;
use street_smarts_core::geometry::{haversine_m, LngLat};
use street_smarts_core::nir::{Building, Neighborhood, OpenSpaceKind};
use street_smarts_core::opinion::{Opinion, OpinionFamily, OpinionOutput, SourceCitation};
use street_smarts_core::timer::Timer;

pub struct P60AccessibleGreen;

const WALK_THRESHOLD_M: f64 = 229.0; // ~750 feet
const MIN_AREA_M2: f64 = 5_574.0; // 60,000 sq ft
const MIN_WIDTH_M: f64 = 45.7; // 150 feet

/// How much of `ring` is 150 feet across: the ground a circle that wide can cover
/// without leaving it, in square metres. Measured on a grid of about a metre.
fn green_area_m2(ring: &[LngLat]) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }
    let lat0 = ring.iter().map(|p| p.lat).sum::<f64>() / ring.len() as f64;
    let mlat = lat0.to_radians().cos();
    let r: Vec<(f64, f64)> = ring.iter().map(|p| ((p.lng - ring[0].lng) * mlat * 111_320.0, (p.lat - ring[0].lat) * 110_540.0)).collect();
    let edges: Vec<_> = (0..r.len()).map(|i| (r[i], r[(i + 1) % r.len()])).collect();
    let (x0, x1) = r.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p.0), b.max(p.0)));
    let (y0, y1) = r.iter().fold((f64::MAX, f64::MIN), |(a, b), p| (a.min(p.1), b.max(p.1)));
    let half = MIN_WIDTH_M / 2.0;
    let step = (((x1 - x0) * (y1 - y0)).sqrt() / 200.0).max(1.0);
    let (nx, ny) = (((x1 - x0) / step) as usize + 1, ((y1 - y0) / step) as usize + 1);
    let inside = |x: f64, y: f64| edges.iter().filter(|((ax, ay), (bx, by))| (ay > &y) != (by > &y) && x < (bx - ax) * (y - ay) / (by - ay) + ax).count() % 2 == 1;
    let to_edge = |x: f64, y: f64| {
        edges.iter().map(|((ax, ay), (bx, by))| {
            let (dx, dy) = (bx - ax, by - ay);
            let t = (((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy).max(1e-12)).clamp(0.0, 1.0);
            (x - ax - t * dx).hypot(y - ay - t * dy)
        }).fold(f64::MAX, f64::min)
    };
    let at = |i: usize, j: usize| (x0 + (i as f64 + 0.5) * step, y0 + (j as f64 + 0.5) * step);
    let cells: Vec<(f64, f64)> = (0..nx).flat_map(|i| (0..ny).map(move |j| (i, j))).map(|(i, j)| at(i, j)).filter(|(x, y)| inside(*x, *y)).collect();
    // Where the circle's middle can be.
    let middles: Vec<(f64, f64)> = cells.iter().copied().filter(|(x, y)| to_edge(*x, *y) >= half - step / 2.0).collect();
    cells.iter().filter(|(x, y)| middles.iter().any(|(a, b)| (a - x).hypot(b - y) <= half)).count() as f64 * step * step
}

impl Opinion for P60AccessibleGreen {
    fn name(&self) -> &'static str {
        "p60_accessible_green"
    }
    fn family(&self) -> OpinionFamily {
        OpinionFamily::Pattern
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p60".into(),
            display: "Alexander et al., A Pattern Language, Pattern 60 (Accessible Green)".into(),
            url: Some("https://patternlanguage.cc/Patterns/Accessible-Green-(60)".into()),
        }
    }
    fn value_range(&self) -> (f64, f64) {
        (0.0, 1.0)
    }

    fn evaluate(&self, n: &Neighborhood) -> OpinionOutput {
        let timer = Timer::start();

        let candidates: Vec<_> = n.open_space.iter().filter(|o| o.kind != OpenSpaceKind::Undecided).collect();
        if candidates.is_empty() {
            return OpinionOutput::NoView {
                reason: "No resolved (non-Undecided) open space in this neighborhood.".into(),
                runtime_ms: timer.elapsed_ms(),
            };
        }

        let greens: Vec<LngLat> = candidates.iter()
            .filter(|o| o.polygon.area_m2() >= MIN_AREA_M2 && green_area_m2(&o.polygon.outer) >= MIN_AREA_M2)
            .map(|o| o.polygon.centroid())
            .collect();
        let near = |b: &Building| { let c = b.polygon.centroid(); greens.iter().any(|g| haversine_m(&c, g) <= WALK_THRESHOLD_M) };
        let far: Vec<String> = n.buildings.iter().filter(|b| !near(b)).map(|b| b.id.clone()).collect();
        let value = if greens.is_empty() {
            0.0
        } else if n.buildings.is_empty() {
            1.0
        } else {
            1.0 - far.len() as f64 / n.buildings.len() as f64
        };

        let sub_scores = BTreeMap::from([("walking_distance".to_string(), value)]);
        let details = BTreeMap::from([
            ("n_open_space_candidates".to_string(), candidates.len().to_string()),
            ("n_qualifying_greens".to_string(), greens.len().to_string()),
            ("min_area_m2".to_string(), format!("{MIN_AREA_M2:.0}")),
            ("min_width_m".to_string(), format!("{MIN_WIDTH_M:.1}")),
        ]);

        OpinionOutput::Value {
            value,
            method_summary: if greens.is_empty() {
                format!("{} open spaces, and none is a green: 60,000 square feet of it at least 150 feet across.", candidates.len())
            } else {
                format!(
                    "{} open spaces, {} of them greens (60,000 square feet of it at least 150 feet across). {:.0}% of buildings are within 750 feet of the middle of one.",
                    candidates.len(), greens.len(), value * 100.0,
                )
            },
            sub_scores,
            details,
            caveats: vec![
                "Distance is a straight line, not the walk. Alexander's 750 feet is already an estimate \
                 of three minutes' walk.".into(),
                "Measured to the middle of each green, so a house on the edge of a big one can count as \
                 far from it.".into(),
                "Doesn't check his 1,500 foot spacing on its own: greens that far apart are what puts every \
                 house within 750 feet.".into(),
            ],
            contributing_features: far,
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

    fn nbhd(open_space: Vec<OpenSpace>, buildings: Vec<Building>) -> Neighborhood {
        Neighborhood {
            id: "test".into(), bbox_wgs84: [0.0, 0.0, 0.02, 0.02],
            parcels: vec![], buildings, streets: vec![], open_space,
            boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "P60 unit fixture".into(),
            },
            pattern_fields: vec![],
            trees: vec![],
            ground_cover: vec![],
            transit: vec![],
        }
    }

    fn square_open_space(id: &str, cx_m: f64, cy_m: f64, side_m: f64, kind: OpenSpaceKind) -> OpenSpace {
        let m = 1.0 / 111_320.0;
        let half = side_m / 2.0;
        OpenSpace {
            id: id.into(),
            polygon: Polygon::from_ring(vec![
                LngLat::new((cx_m - half) * m, (cy_m - half) * m), LngLat::new((cx_m + half) * m, (cy_m - half) * m),
                LngLat::new((cx_m + half) * m, (cy_m + half) * m), LngLat::new((cx_m - half) * m, (cy_m + half) * m),
                LngLat::new((cx_m - half) * m, (cy_m - half) * m),
            ]),
            kind,
        }
    }

    fn building_at(id: &str, x_m: f64, y_m: f64) -> Building {
        let m = 1.0 / 111_320.0;
        Building {
            id: id.into(),
            polygon: Polygon::from_ring(vec![
                LngLat::new(x_m * m, y_m * m), LngLat::new((x_m + 10.0) * m, y_m * m),
                LngLat::new((x_m + 10.0) * m, (y_m + 10.0) * m), LngLat::new(x_m * m, (y_m + 10.0) * m),
                LngLat::new(x_m * m, y_m * m),
            ]),
            height_m: Some(9.0), typology: Some("p107_solid_v01".into()),
            year_built: None, parcel_id: None, floors: Some(3), openings: vec![],
            interior_cells: vec![],
            wall_thickness_m: None,
            roof: None,
        canopies: vec![], roof_segments: vec![], wall_niches: vec![], floor_uses: vec![], row: None, finish: None, }
    }

    #[test]
    fn no_resolved_open_space_is_no_view() {
        assert!(matches!(P60AccessibleGreen.evaluate(&nbhd(vec![], vec![])), OpinionOutput::NoView { .. }));
    }

    fn n_greens(open_space: Vec<OpenSpace>) -> String {
        match P60AccessibleGreen.evaluate(&nbhd(open_space, vec![])) {
            OpinionOutput::Value { details, .. } => details["n_qualifying_greens"].clone(),
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_small_square_is_no_green_and_a_75m_park_is_one() {
        assert_eq!(n_greens(vec![square_open_space("SQ1", 0.0, 0.0, 18.0, OpenSpaceKind::Plaza)]), "0");
        // 75 m x 75 m = 5,625 m². Its corners are too tight for the circle, so it takes 78.
        assert_eq!(n_greens(vec![square_open_space("PARK1", 0.0, 0.0, 78.0, OpenSpaceKind::Park)]), "1");
    }

    #[test]
    fn a_long_thin_park_is_no_green_even_at_an_angle_but_its_swelling_is() {
        let m = 1.0 / 111_320.0;
        let turned = |pts: &[(f64, f64)]| OpenSpace {
            id: "P".into(),
            polygon: Polygon::from_ring(pts.iter().map(|(x, y)| { let (s, c) = 0.7_f64.sin_cos(); LngLat::new((x * c - y * s) * m, (x * s + y * c) * m) }).collect()),
            kind: OpenSpaceKind::Park,
        };
        // 300 m by 30 m: 9,000 m², and its bounding box is far wider than 150 feet.
        assert_eq!(n_greens(vec![turned(&[(0.0, 0.0), (300.0, 0.0), (300.0, 30.0), (0.0, 30.0)])]), "0");
        // The same park, 50 m across for 125 m of its length.
        let swelled = [(0.0, 10.0), (60.0, 10.0), (85.0, 0.0), (215.0, 0.0), (240.0, 10.0), (300.0, 10.0), (300.0, 40.0), (240.0, 40.0), (215.0, 50.0), (85.0, 50.0), (60.0, 40.0), (0.0, 40.0)];
        assert_eq!(n_greens(vec![turned(&swelled)]), "1");
    }

    #[test]
    fn buildings_within_walking_distance_of_a_qualifying_green_score_high() {
        let park = square_open_space("PARK1", 0.0, 0.0, 78.0, OpenSpaceKind::Park);
        let close_building = building_at("B_CLOSE", 100.0, 0.0);
        let far_building = building_at("B_FAR", 5000.0, 0.0);
        let n = nbhd(vec![park], vec![close_building, far_building]);
        let out = P60AccessibleGreen.evaluate(&n);
        match out {
            OpinionOutput::Value { sub_scores, .. } => {
                assert!((sub_scores["walking_distance"] - 0.5).abs() < 1e-6, "exactly one of two buildings should be within range, got {}", sub_scores["walking_distance"]);
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }
}
