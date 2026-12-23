//! G3 A Flat Roof Behind a Cornice: a tall house ends in a line, not a slope.
//!
//! A local pattern, measured in Ghent (Norfolk), not one of Alexander's. The evidence
//! is in `docs/local-patterns.md`.
//!
//! # The problem
//!
//! P117 Sheltering Roof slopes every roof. On a house of five or six stories
//! nobody on the street can see the slope, and in Ghent hardly anybody built one.
//! Of the homes whose stories were read off photos, the roof is mostly flat on 1 of
//! 61 with one story, 97 of 622 with two, 87 of 105 with three, and all 16 with four.
//!
//! # Therefore
//!
//! From three stories up, make the roof flat, and finish the front with a cornice
//! that says where the building stops and the sky starts. Lower houses keep
//! P117's slope.
//!
//! # Where this disagrees with Alexander
//!
//! P117 asks for a roof you can see and feel sheltered by, and its opinion scores
//! this plan down for flat ones, as P162's does (a roof low to the north). That's a
//! real disagreement, and it's left standing: neither score is adjusted. Switch this
//! operator off to have P117's roofs back.
//!
//! What it buys is P118 Roof Garden. Flat roofs at different heights are what that
//! pattern asks for, and P118 now plants every one that a taller neighbor's floor
//! can open onto.

use crate::parameters::{ParamSpec, Parameters};
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::nir::{Building, Neighborhood, RoofForm, RoofShape};
use street_smarts_core::opinion::SourceCitation;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct G3Params {
    pub min_stories: f64,
}

impl Parameters for G3Params {
    fn schema() -> Vec<ParamSpec> {
        vec![ParamSpec::float("min_stories", "Stories from which a house's roof is flat. Ghent's turn at three.", 1.0, 12.0, 3.0).with_unit("stories")]
    }
    fn defaults() -> Self {
        Self { min_stories: 3.0 }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![self.min_stories]
    }
    fn from_vector(v: &[f64]) -> Self {
        let mut p = Self::defaults();
        if let (Some(s), Some(x)) = (Self::schema().first(), v.first()) {
            p.min_stories = s.clamp(*x);
        }
        p
    }
}

pub struct G3FlatRoofBehindACornice;

impl PatternOperator for G3FlatRoofBehindACornice {
    type Params = G3Params;

    fn name(&self) -> &'static str {
        "g03_flat_roof_behind_a_cornice"
    }
    fn description(&self) -> &'static str {
        "Give each house in a row of three stories or more a flat roof behind a cornice, as Ghent's (Norfolk) have."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "ghent_survey_2026".into(),
            display: "Ghent, Norfolk, Virginia: a survey of its buildings (2026), Local pattern G3".into(),
            url: Some("https://jason-edelman.org/ghent-streets/".into()),
        }
    }

    fn apply(&self, nbhd: &Neighborhood, parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        if parcel_id != "*" {
            return Err("g03_flat_roof_behind_a_cornice only supports parcel_id \"*\".".into());
        }
        let new_buildings: Vec<Building> = nbhd
            .buildings
            .iter()
            .filter(|b| b.row.is_some() && b.floors.is_some_and(|f| f as f64 >= params.min_stories))
            .filter_map(|b| {
                let h = b.height_m?;
                Some(Building {
                    roof: Some(RoofForm { shape: RoofShape::Flat, ridge_height_m: h, eave_height_m: h, slope_azimuth_deg: 0.0, occupiable: false }),
                    ..b.clone()
                })
            })
            .collect();
        if new_buildings.is_empty() {
            return Err("g03_flat_roof_behind_a_cornice: no house in a row is that tall.".into());
        }
        let houses = nbhd.buildings.iter().filter(|b| b.row.is_some()).count();
        let replaced_building_ids: Vec<String> = new_buildings.iter().map(|b| b.id.clone()).collect();
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!("{} of {houses} houses have a flat roof behind a cornice.", new_buildings.len()),
            steps: vec![],
            caveats: vec![
                "Overrides P117's slope on these houses, and P117's opinion counts that against the plan.".into(),
                "The cornice itself is drawn by the renderer; its size is ours.".into(),
            ],
            seed,
            params: params.as_map(),
        };
        Ok(Subdivision {
            new_parcels: vec![], new_open_space: vec![], new_buildings, new_streets: vec![], new_activity_nodes: vec![],
            new_boundaries: vec![], replaced_parcel_ids: vec![], replaced_open_space_ids: vec![], replaced_building_ids,
            entity_provenance: Default::default(), trace, new_fields: vec![], new_trees: vec![], new_ground_cover: vec![],
            new_transit: vec![],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::geometry::{LngLat, Polygon};
    use street_smarts_core::nir::{NeighborhoodMeta, RowHouse};

    fn house(id: &str, block: &str, floors: u32) -> Building {
        let s = 0.0001;
        Building {
            id: id.into(),
            polygon: Polygon::from_ring(vec![LngLat::new(0.0, 0.0), LngLat::new(s, 0.0), LngLat::new(s, s), LngLat::new(0.0, s), LngLat::new(0.0, 0.0)]),
            height_m: Some(floors as f64 * 3.5), typology: Some("g01_house_v01".into()), year_built: None, parcel_id: None,
            floors: Some(floors), openings: vec![], interior_cells: vec![], wall_thickness_m: None, roof: None,
            roof_segments: vec![], canopies: vec![], wall_niches: vec![], floor_uses: vec![],
            row: Some(RowHouse { block: block.into(), party_walls: vec![1, 3], court_walls: vec![2], front: 0 }), finish: None,
        }
    }

    fn nbhd(buildings: Vec<Building>) -> Neighborhood {
        Neighborhood {
            id: "test".into(), bbox_wgs84: [0.0, 0.0, 0.001, 0.001], parcels: vec![], buildings, streets: vec![],
            open_space: vec![], boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "unit fixture".into(),
            },
            pattern_fields: vec![], trees: vec![], ground_cover: vec![], transit: vec![],
        }
    }

    #[test]
    fn three_stories_and_up_go_flat_and_the_rest_are_left_alone() {
        let n = nbhd(vec![house("low", "A", 2), house("three", "A", 3), house("six", "A", 6)]);
        let s = G3FlatRoofBehindACornice.apply(&n, "*", &G3Params::defaults(), 1).unwrap();
        assert_eq!(s.replaced_building_ids, ["three", "six"]);
        for b in &s.new_buildings {
            let r = b.roof.as_ref().unwrap();
            assert_eq!(r.shape, RoofShape::Flat);
            assert_eq!((r.ridge_height_m, r.occupiable), (b.height_m.unwrap(), false));
        }
    }

    #[test]
    fn a_building_that_is_not_in_a_row_keeps_its_roof() {
        let mut b = house("x", "X", 6);
        b.row = None;
        assert!(G3FlatRoofBehindACornice.apply(&nbhd(vec![b]), "*", &G3Params::defaults(), 1).is_err());
    }
}
