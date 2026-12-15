//! The same plan, the same moves and the same seed must give the same plan, byte for byte, every time.
//!
//! Dream of the Earth replays players' moves (one pattern applied to a plan, with a seed) on every phone and
//! expects the same building on each. `HashMap`/`HashSet` get fresh random keys every time one is made (natively
//! per process, and in WebAssembly per map), so anything that iterates one can change the result between two
//! identical runs. This grows square sites of several sizes twice in one process and compares the JSON.

use serde_json::Value;
use street_smarts_core::geometry::{LngLat, Polygon};
use street_smarts_core::nir::{Boundary, BoundaryKind, Neighborhood, NeighborhoodMeta, Parcel};
use street_smarts_patterns::{apply_subdivision, registry::run_operator};

const SEQUENCE: &[(&str, &str)] = &[
    ("p29_density_rings", "SITE"), ("p37_house_cluster", "SITE"), ("path_network", "*"), ("p53_main_gateways", "*"),
    ("p95_building_complex", "BLOCK"), ("p21_four_story_limit", "*"), ("p108_connected_buildings", "*"),
    ("p96_number_of_stories", "*"), ("p107_wings_of_light", "*"), ("p117_sheltering_roof", "*"),
    ("p118_roof_garden", "*"), ("p119_arcades", "*"), ("p127_intimacy_gradient", "*"), ("p197_thick_walls", "*"),
    ("p116_cascade_of_roofs", "*"), ("p129_common_areas_at_the_heart", "*"), ("p130_entrance_room", "*"),
    ("p131_the_flow_through_rooms", "*"), ("p133_staircase_as_a_stage", "*"), ("p221_natural_doors_and_windows", "*"),
    ("p110_main_entrance", "*"), ("p102_family_of_entrances", "*"), ("p160_building_edge", "*"),
    ("p161_sunny_place", "*"), ("p126_something_roughly_in_the_middle", "*"), ("p172_garden_growing_wild", "*"),
    ("p171_tree_places", "*"),
];

fn square_site(side_m: f64) -> Neighborhood {
    let d = side_m / 111_320.0;
    let ring: Vec<LngLat> = [(0.0, 0.0), (d, 0.0), (d, d), (0.0, d), (0.0, 0.0)].iter()
        .map(|&(lng, lat)| LngLat::new(lng, lat)).collect();
    let polygon: Polygon = serde_json::from_value(serde_json::json!({ "outer": ring, "holes": [] })).unwrap();
    Neighborhood {
        id: "site".into(),
        bbox_wgs84: [0.0, 0.0, d, d],
        parcels: vec![Parcel {
            id: "SITE".into(), polygon, area_acres: side_m * side_m / 4046.86, use_category: None, ownership: None,
            is_eda: false, spec: None, density_tier: None, target_stories: None,
        }],
        buildings: vec![], streets: vec![], open_space: vec![],
        boundaries: vec![Boundary { id: "site_perimeter".into(), centerline: ring, kind: BoundaryKind::Jurisdictional }],
        activity_nodes: vec![],
        metadata: NeighborhoodMeta {
            source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
            layer_provenance: Default::default(), label: "determinism".into(),
        },
        pattern_fields: vec![], trees: vec![], ground_cover: vec![], transit: vec![],
    }
}

fn grow(side_m: f64, seed: u64) -> Vec<String> {
    let mut nbhd = square_site(side_m);
    let mut steps = Vec::new();
    for &(op, target) in SEQUENCE {
        let target = if target == "BLOCK" {
            nbhd.parcels.iter().find(|p| p.spec.as_deref().unwrap_or("").starts_with("BLOCK_"))
                .map(|p| p.id.clone()).unwrap_or_else(|| "*".into())
        } else { target.to_string() };
        if let Ok(sub) = run_operator(&nbhd, op, &target, &Value::Null, seed) {
            nbhd = apply_subdivision(&nbhd, &sub);
        }
        steps.push(serde_json::to_string(&nbhd).unwrap());
    }
    steps
}

#[test]
fn the_same_moves_grow_the_same_plan() {
    for side in [80.0, 120.0, 200.0, 300.0] {
        let first = grow(side, 7);
        for _ in 0..3 {
            let again = grow(side, 7);
            for (i, (a, b)) in first.iter().zip(&again).enumerate() {
                assert!(a == b, "{side} m site: step {i} ({}) differs between identical runs", SEQUENCE[i].0);
            }
        }
    }
}
