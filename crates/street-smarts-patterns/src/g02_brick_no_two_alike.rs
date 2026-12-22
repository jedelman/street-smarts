//! G2 Brick, No Two Alike: every house has a wall of its own, and most are brick.
//!
//! A local pattern, measured in Ghent (Norfolk), not one of Alexander's. The evidence
//! is in `docs/local-patterns.md`.
//!
//! # The problem
//!
//! A row of houses cut from one block can still read as one building if every
//! wall is the same. In Ghent the walls are what keep a street from doing that:
//! of 367 pairs of homes standing within 3 m of each other, 6% have walls of the
//! same color to the eye (a difference under 3 in CIELAB).
//!
//! # Therefore
//!
//! Build in brick, four houses in five. Paint about one in eight. Never give a
//! house the wall its neighbor has.
//!
//! The mix is that of Ghent's homes of three stories or more: 123 fronts read from
//! the assessor's photos, 99 brick, 16 painted brick, 7 stone or plain, 1 siding
//! (left out here). The 99 brick fronts have 98 different colors; `WALLS` holds
//! eight that stand for them, each with the number of fronts it stands for.
//! Which house gets which is random, not surveyed.

use crate::parameters::NoParams;
use crate::parameters::Parameters;
use crate::prng::Prng;
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use street_smarts_core::nir::{Building, Finish, Neighborhood};
use street_smarts_core::opinion::SourceCitation;

/// Material, color, and how many of Ghent's 122 tall fronts it stands for.
pub const WALLS: [(&str, &str, f64); 14] = [
    ("brick", "#91493d", 21.0),
    ("brick", "#7c4338", 18.0),
    ("brick", "#704c42", 15.0),
    ("brick", "#8d6c5a", 12.0),
    ("brick", "#a5533c", 9.0),
    ("brick", "#8f5a48", 9.0),
    ("brick", "#ac6748", 8.0),
    ("brick", "#c09e79", 7.0),
    ("painted brick", "#e4e2da", 9.0),
    ("painted brick", "#77797d", 4.0),
    ("painted brick", "#b3b5aa", 2.0),
    ("painted brick", "#908172", 1.0),
    ("stone", "#b3b1ab", 4.0),
    ("stone", "#cdc1aa", 3.0),
];
/// Front doors on the same fronts, the four commonest.
pub const DOORS: [(&str, f64); 4] = [("#2f4436", 17.0), ("#23303a", 12.0), ("#3b2c22", 10.0), ("#6d2a24", 9.0)];
/// Trim is near white on almost all of them.
pub const TRIM: &str = "#efeee8";

fn draw(prng: &mut Prng, weights: impl Iterator<Item = f64> + Clone) -> usize {
    let mut x = prng.next_f64() * weights.clone().sum::<f64>();
    let mut last = 0;
    for (i, w) in weights.enumerate() {
        last = i;
        x -= w;
        if x < 0.0 {
            break;
        }
    }
    last
}

pub struct G2BrickNoTwoAlike;

impl PatternOperator for G2BrickNoTwoAlike {
    type Params = NoParams;

    fn name(&self) -> &'static str {
        "g02_brick_no_two_alike"
    }
    fn description(&self) -> &'static str {
        "Give each house in a row a wall of its own, in the mix Ghent (Norfolk) has: mostly brick, some painted, never its neighbor's."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "ghent_survey_2026".into(),
            display: "Ghent, Norfolk, Virginia: a survey of its buildings (2026), Local pattern G2".into(),
            url: Some("https://jason-edelman.org/ghent-streets/".into()),
        }
    }

    fn apply(&self, nbhd: &Neighborhood, parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        if parcel_id != "*" {
            return Err("g02_brick_no_two_alike only supports parcel_id \"*\".".into());
        }
        let mut prng = Prng::new(seed ^ 0x6702);
        let mut new_buildings: Vec<Building> = Vec::new();
        // Houses come in order round their block, so the one before is the neighbor;
        // the last of a ring also has the first.
        let houses: Vec<&Building> = nbhd.buildings.iter().filter(|b| b.row.is_some()).collect();
        let block = |i: usize| houses.get(i).and_then(|b| b.row.as_ref()).map(|r| r.block.as_str());
        let (mut first, mut before) = (None, None);
        for (i, b) in houses.iter().enumerate() {
            if i == 0 || block(i) != block(i - 1) {
                (first, before) = (None, None);
            }
            let last_of_ring = block(i + 1) != block(i);
            let wall = loop {
                let w = draw(&mut prng, WALLS.iter().map(|w| w.2));
                if Some(w) != before && !(last_of_ring && Some(w) == first) {
                    break w;
                }
            };
            let door = draw(&mut prng, DOORS.iter().map(|d| d.1));
            first = first.or(Some(wall));
            before = Some(wall);
            new_buildings.push(Building {
                finish: Some(Finish {
                    material: WALLS[wall].0.into(),
                    wall: WALLS[wall].1.into(),
                    trim: TRIM.into(),
                    door: DOORS[door].0.into(),
                }),
                ..(*b).clone()
            });
        }
        if new_buildings.is_empty() {
            return Err("g02_brick_no_two_alike: no houses in a row; run g01_a_front_of_its_own first.".into());
        }
        let brick = new_buildings.iter().filter(|b| b.finish.as_ref().is_some_and(|f| f.material == "brick")).count();
        let replaced_building_ids: Vec<String> = new_buildings.iter().map(|b| b.id.clone()).collect();
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!("{brick} of {} houses in brick, none with its neighbor's wall.", new_buildings.len()),
            steps: vec![],
            caveats: vec![
                "The mix is Ghent's; which house gets which wall is random.".into(),
                "Colors were read from photographs, so they carry the photograph's light.".into(),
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

    fn run(n: usize) -> Vec<Building> {
        let mut all = Vec::new();
        for block in ["A", "B"] {
            all.extend((0..n).map(|i| house(&format!("{block}_h{i:03}"), block, 5)));
        }
        G2BrickNoTwoAlike.apply(&nbhd(all), "*", &NoParams, 42).unwrap().new_buildings
    }

    #[test]
    fn no_house_has_its_neighbors_wall_even_where_the_ring_closes() {
        for ring in run(200).chunks(200) {
            for i in 0..ring.len() {
                let (a, b) = (ring[i].finish.as_ref().unwrap(), ring[(i + 1) % ring.len()].finish.as_ref().unwrap());
                assert_ne!(a.wall, b.wall, "{} and its neighbor", ring[i].id);
            }
        }
    }

    #[test]
    fn about_four_in_five_are_brick() {
        let all = run(600);
        let share = all.iter().filter(|b| b.finish.as_ref().unwrap().material == "brick").count() as f64 / all.len() as f64;
        assert!((0.75..0.86).contains(&share), "{share}");
    }

    #[test]
    fn a_building_that_is_not_in_a_row_is_left_alone() {
        let mut b = house("x", "X", 5);
        b.row = None;
        assert!(G2BrickNoTwoAlike.apply(&nbhd(vec![b]), "*", &NoParams, 1).is_err());
    }
}
