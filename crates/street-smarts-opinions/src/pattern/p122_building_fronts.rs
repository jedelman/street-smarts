//! P122 Building Fronts — buildings should come right up to the paths
//! that front them, not sit behind a setback.
//!
//! From Alexander, *A Pattern Language*, Pattern 122, via
//! patternlanguage.cc/Patterns/Building-Fronts-(122):
//! > **Solution:** On no account allow set-backs between streets or paths
//! > or public open land and the buildings which front on them... Build
//! > right up to the paths.
//!
//! # A real, checkable gap or non-gap -- checked, not assumed
//!
//! `p107_wings_of_light`'s own `setback_m` defaults to 3.0m, applied to
//! any pad that didn't already come from a P95 pad (which reserves its
//! own gap via `pad_inset_m` instead -- see `p107_wings_of_light.rs`'s
//! own doc comment on why the two aren't stacked). Whether a REAL
//! pipeline building actually ends up set back from its nearest street
//! depends on which path it took; this opinion measures the real gap
//! rather than assuming either outcome.
//!
//! `value` = fraction of buildings with a wall within `max_setback_m` of a
//! street's edge or a square's (default 1.0m -- "right up to the paths," a
//! small tolerance for real corner rounding, not a real setback allowance).
//!
//! # v0.2: walls, street edges and squares
//!
//! v0.1 estimated the gap as (centroid to street centerline) minus (centroid to
//! the farthest corner). That treats a building as a circle, which flatters a
//! wide one and undersells a narrow one; it measured to the middle of the
//! street; and it left out squares, though the text says "streets or paths or
//! public open land". Once `g01_a_front_of_its_own` cut the blocks into narrow
//! houses the error was most of the score, so this looks straight out from
//! each wall instead. A court shared by houses isn't public land and doesn't
//! count, and neither does a square another building stands on.

use std::collections::BTreeMap;
use street_smarts_core::geometry::{point_to_polyline_m, LngLat};
use street_smarts_core::nir::{Building, Neighborhood, OpenSpaceKind, Street};
use street_smarts_core::opinion::{Opinion, OpinionFamily, OpinionOutput, SourceCitation};
use street_smarts_core::timer::Timer;

pub struct P122BuildingFronts;

const MAX_SETBACK_M: f64 = 1.0;
/// A street with no width of its own is taken as a 4 m path.
const DEFAULT_STREET_WIDTH_M: f64 = 4.0;
/// Where along each wall to look, and how finely to step out to `MAX_SETBACK_M`.
const ALONG: [f64; 5] = [0.1, 0.3, 0.5, 0.7, 0.9];
const STEPS_M: [f64; 7] = [1.0, 2.0, 3.0, 5.0, 8.0, 12.0, 20.0];

fn in_ring(p: (f64, f64), ring: &[(f64, f64)]) -> bool {
    let mut inside = false;
    for (a, b) in ring.iter().zip(ring.iter().skip(1)) {
        if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            inside = !inside;
        }
    }
    inside
}

impl Opinion for P122BuildingFronts {
    fn name(&self) -> &'static str {
        "p122_building_fronts"
    }
    fn family(&self) -> OpinionFamily {
        OpinionFamily::Pattern
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p122".into(),
            display: "Alexander et al., A Pattern Language, Pattern 122 (Building Fronts)".into(),
            url: Some("https://patternlanguage.cc/Patterns/Building-Fronts-(122)".into()),
        }
    }
    fn value_range(&self) -> (f64, f64) {
        (0.0, 1.0)
    }

    fn evaluate(&self, n: &Neighborhood) -> OpinionOutput {
        let timer = Timer::start();

        if n.buildings.is_empty() || n.streets.is_empty() {
            return OpinionOutput::NoView {
                reason: "Needs both real buildings and real streets to measure setback.".into(),
                runtime_ms: timer.elapsed_ms(),
            };
        }

        let streets_with_geometry: Vec<_> = n.streets.iter().filter(|s| s.centerline.len() >= 2).collect();
        if streets_with_geometry.is_empty() {
            return OpinionOutput::NoView {
                reason: "No street has real centerline geometry to measure against.".into(),
                runtime_ms: timer.elapsed_ms(),
            };
        }

        let squares: Vec<_> = n
            .open_space
            .iter()
            .filter(|o| o.kind == OpenSpaceKind::Plaza && !o.id.ends_with("_P107_courtyard") && o.polygon.outer.len() >= 3)
            .collect();
        let origin = n.buildings[0].polygon.centroid();
        let east = 111_320.0 * origin.lat.to_radians().cos();
        let xy = |p: &LngLat| ((p.lng - origin.lng) * east, (p.lat - origin.lat) * 111_320.0);
        let ring = |r: &[LngLat]| r.iter().map(xy).collect::<Vec<_>>();
        let square_rings: Vec<_> = squares.iter().map(|o| ring(&o.polygon.outer)).collect();
        // A walking street that opens out is paved to the walls all the way (P121), and
        // that's more than its one width says.
        let paved: Vec<_> = n.ground_cover.iter().filter(|g| g.kind == "paving").map(|g| ring(&g.polygon.outer)).collect();
        let built: Vec<_> = n.buildings.iter().map(|b| ring(&b.polygon.outer)).collect();
        // Straight out from a wall, the first open ground that's a street or a square.
        // Ground another building stands on isn't open, whatever the plan calls it.
        let gap = |b: &Building| -> f64 {
            let r = ring(&b.polygon.outer);
            let turn: f64 = r.iter().zip(r.iter().skip(1)).map(|(a, c)| a.0 * c.1 - c.0 * a.1).sum::<f64>().signum();
            let mut best = f64::MAX;
            for (i, (a, c)) in r.iter().zip(r.iter().skip(1)).enumerate() {
                let len = (c.0 - a.0).hypot(c.1 - a.1);
                if len < 0.5 || !b.is_street_wall(i) {
                    continue;
                }
                let out = ((c.1 - a.1) / len * turn, -(c.0 - a.0) / len * turn);
                for t in ALONG {
                    for step in STEPS_M {
                        if step >= best {
                            break;
                        }
                        let q = (a.0 + (c.0 - a.0) * t + out.0 * step, a.1 + (c.1 - a.1) * t + out.1 * step);
                        if built.iter().any(|r| in_ring(q, r)) {
                            break;
                        }
                        let here = LngLat::new(origin.lng + q.0 / east, origin.lat + q.1 / 111_320.0);
                        let on_street = |s: &&Street| point_to_polyline_m(&here, &s.centerline) <= s.row_width_m.unwrap_or(DEFAULT_STREET_WIDTH_M) / 2.0;
                        if square_rings.iter().chain(&paved).any(|r| in_ring(q, r)) || streets_with_geometry.iter().any(on_street) {
                            best = step;
                        }
                    }
                }
            }
            best
        };
        let mut setbacks: Vec<f64> = Vec::new();
        let mut set_back: Vec<String> = Vec::new();
        let mut details: BTreeMap<String, String> = BTreeMap::new();

        for b in &n.buildings {
            let setback = gap(b);
            setbacks.push(setback);
            details.insert(format!("{}.setback_m", b.id), if setback < f64::MAX { format!("{setback:.0}") } else { "none in reach".into() });
            if setback > MAX_SETBACK_M {
                set_back.push(b.id.clone());
            }
        }

        let value = setbacks.iter().filter(|s| **s <= MAX_SETBACK_M).count() as f64 / setbacks.len() as f64;
        // A wall that finds neither within the last step counts as that far.
        let mean_setback = setbacks.iter().map(|s| s.min(STEPS_M[STEPS_M.len() - 1])).sum::<f64>() / setbacks.len() as f64;

        let mut sub_scores: BTreeMap<String, f64> = BTreeMap::new();
        sub_scores.insert("no_setback_fraction".into(), value);
        sub_scores.insert("mean_setback_m".into(), mean_setback);
        details.insert("n_buildings".into(), setbacks.len().to_string());
        details.insert("max_setback_threshold_m".into(), format!("{MAX_SETBACK_M:.1}"));

        OpinionOutput::Value {
            value,
            method_summary: format!(
                "{} building(s); mean gap to the nearest street edge or square {:.2}m; {:.0}% build \
                 right up to it (<= {:.1}m).",
                setbacks.len(), mean_setback, value * 100.0, MAX_SETBACK_M
            ),
            sub_scores,
            details,
            caveats: vec![
                "One wall reaching the street is enough: a house that touches it with its end wall and \
                 has its front door on a gap between blocks still counts.".into(),
            ],
            contributing_features: set_back,
            runtime_ms: timer.elapsed_ms(),
            model_version: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::geometry::{LngLat, Polygon};
    use street_smarts_core::nir::{Building, NeighborhoodMeta, Street};

    fn nbhd(buildings: Vec<Building>, streets: Vec<Street>) -> Neighborhood {
        Neighborhood {
            id: "test".into(), bbox_wgs84: [0.0, 0.0, 0.01, 0.01],
            parcels: vec![], buildings, streets, open_space: vec![],
            boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "P122 unit fixture".into(),
            },
            pattern_fields: vec![],
            trees: vec![],
            ground_cover: vec![],
            transit: vec![],
        }
    }

    fn square_building(id: &str, half: f64) -> Building {
        let m = 1.0 / 111_320.0;
        Building {
            id: id.into(),
            polygon: Polygon::from_ring(vec![LngLat::new(-half * m, -half * m), LngLat::new(half * m, -half * m), LngLat::new(half * m, half * m), LngLat::new(-half * m, half * m), LngLat::new(-half * m, -half * m)]),
            height_m: Some(6.0), typology: Some("p107_solid_v01".into()), year_built: None, parcel_id: None, floors: Some(2), openings: vec![], interior_cells: vec![],
            wall_thickness_m: None,
            roof: None,
        canopies: vec![], roof_segments: vec![], wall_niches: vec![], floor_uses: vec![], row: None, finish: None, }
    }

    fn street_at(dist_m: f64) -> Street {
        let m = 1.0 / 111_320.0;
        Street { id: "S1".into(), centerline: vec![LngLat::new(-50.0 * m, dist_m * m), LngLat::new(50.0 * m, dist_m * m)], classification: Some("local".into()), row_width_m: Some(4.0), surface: None }
    }

    #[test]
    fn no_buildings_or_streets_is_no_view() {
        assert!(matches!(P122BuildingFronts.evaluate(&nbhd(vec![], vec![])), OpinionOutput::NoView { .. }));
    }

    #[test]
    fn a_building_right_up_to_the_street_scores_full_credit() {
        // 10m half-width building, a 4m street centered 12m away -> its edge is at the wall.
        let n = nbhd(vec![square_building("B1", 10.0)], vec![street_at(12.0)]);
        let out = P122BuildingFronts.evaluate(&n);
        match out {
            OpinionOutput::Value { value, .. } => assert!((value - 1.0).abs() < 1e-6, "got {value}"),
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_building_set_back_from_the_street_is_flagged() {
        // 10m half-width building, a 4m street centered 30m away -> 18m gap.
        let n = nbhd(vec![square_building("B1", 10.0)], vec![street_at(30.0)]);
        let out = P122BuildingFronts.evaluate(&n);
        match out {
            OpinionOutput::Value { value, contributing_features, .. } => {
                assert!((value - 0.0).abs() < 1e-6);
                assert!(contributing_features.contains(&"B1".to_string()));
            }
            other => panic!("expected Value, got {other:?}"),
        }
    }

    #[test]
    fn a_building_on_a_square_counts_and_one_on_a_shared_court_does_not() {
        let m = 1.0 / 111_320.0;
        let square = |id: &str| street_smarts_core::nir::OpenSpace {
            id: id.into(),
            kind: OpenSpaceKind::Plaza,
            polygon: Polygon::from_ring(vec![
                LngLat::new(10.5 * m, -5.0 * m), LngLat::new(30.0 * m, -5.0 * m), LngLat::new(30.0 * m, 5.0 * m),
                LngLat::new(10.5 * m, 5.0 * m), LngLat::new(10.5 * m, -5.0 * m),
            ]),
        };
        for (id, want) in [("SQ_1", 1.0), ("pad_P107_courtyard", 0.0)] {
            let mut n = nbhd(vec![square_building("B1", 10.0)], vec![street_at(60.0)]);
            n.open_space.push(square(id));
            match P122BuildingFronts.evaluate(&n) {
                OpinionOutput::Value { value, .. } => assert_eq!(value, want, "{id}"),
                other => panic!("expected Value, got {other:?}"),
            }
        }
    }
}
