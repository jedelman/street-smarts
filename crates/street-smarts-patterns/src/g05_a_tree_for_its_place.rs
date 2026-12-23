//! G5 A Tree for Its Place: every tree is a kind that belongs in Norfolk, and
//! every street has a kind of its own.
//!
//! A local pattern, not one of Alexander's. The evidence is in
//! `docs/local-patterns.md`.
//!
//! # The problem
//!
//! P171 says plant trees "according to their nature", and gives no species, so
//! its trees had none. A plan with no species can't say what the birds eat, what
//! color November is, or whether a tree will stand in ground as wet as this.
//!
//! # What was measured
//!
//! The city's tree inventory, in the Ghent Neighborhood League's area: 3,199
//! trees. On the 108 blocks with eight or more identified trees, the commonest
//! kind is 40% of the block's trees (median), among six kinds (median).
//!
//! # Therefore
//!
//! Give each street, and each square's ring, a kind of its own for half its
//! trees, and mix the rest. Next street, another kind. Plant only what the city
//! lists as native and suited to Norfolk; along streets and near the water, only
//! what stands wet ground.
//!
//! # Ours, not the evidence's
//!
//! Half rather than 40%, so an avenue still reads as one. Which kinds go in
//! which place. Crape myrtle is left out: it's from Asia, and at 39,728 trees it's
//! already 43% of the city's inventory. Water oak is left out too: the city has
//! 4,687, its most common tree after crape myrtle, and without it oaks stay under a fifth of
//! the plan's trees.
//! Sizes stay P171's: they're what the tree is drawn at, not what the species
//! grows to.

use crate::p172_garden_growing_wild::site_ring;
use crate::parameters::NoParams;
use crate::parameters::Parameters;
use crate::planar::{self, Pt2};
use crate::prng::Prng;
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use std::collections::HashMap;
use street_smarts_core::nir::{Neighborhood, OpenSpaceKind, Tree};
use street_smarts_core::opinion::SourceCitation;

/// Common name, genus. All on Norfolk's own Plant List ("Retain Your Rain"),
/// all marked there as standing wet ground, dry ground and what's between.
pub const STREET: [(&str, &str); 6] = [
    ("Willow Oak", "Quercus"),
    ("Hackberry", "Celtis"),
    ("Blackgum", "Nyssa"),
    ("Swamp White Oak", "Quercus"),
    ("River Birch", "Betula"),
    ("Baldcypress", "Taxodium"),
];
/// Small trees, to ring a square.
pub const SQUARE: [(&str, &str); 6] = [
    ("Eastern Redbud", "Cercis"),
    ("American Holly", "Ilex"),
    ("Flowering Dogwood", "Cornus"),
    ("Sweetbay Magnolia", "Magnolia"),
    ("American Hornbeam", "Carpinus"),
    ("Downy Serviceberry", "Amelanchier"),
];
/// The open ground's groves.
pub const GROVE: [(&str, &str); 6] = [
    ("Loblolly Pine", "Pinus"),
    ("Southern Red Oak", "Quercus"),
    ("American Holly", "Ilex"),
    ("American Persimmon", "Diospyros"),
    ("Eastern Redcedar", "Juniperus"),
    ("Southern Magnolia", "Magnolia"),
];
/// Within `WET_M` of a pond, a marsh or a stream.
pub const WATERSIDE: [(&str, &str); 4] =
    [("River Birch", "Betula"), ("Sweetbay Magnolia", "Magnolia"), ("Blackgum", "Nyssa"), ("Loblolly Pine", "Pinus")];
/// A square's one spreading tree: its crown is wider than it is tall.
pub const SPREADING: (&str, &str) = ("Southern Live Oak", "Quercus");
/// P64's trees in the shallows.
pub const SHALLOWS: (&str, &str) = ("Baldcypress", "Taxodium");

/// The share of a street's trees, or a ring's, or a stand's, that are its own kind.
const OWN_KIND: f64 = 0.5;
/// How near the water is near it.
const WET_M: f64 = 14.0;
/// A grove changes its lead kind about this often.
const STAND_M: f64 = 40.0;

pub struct G5ATreeForItsPlace;

struct Lead {
    pool: &'static [(&'static str, &'static str)],
    used: HashMap<&'static str, usize>,
}

impl Lead {
    fn new(pool: &'static [(&'static str, &'static str)]) -> Self {
        Self { pool, used: HashMap::new() }
    }
    /// The kind used least so far that isn't one of `not`, for `n` trees.
    fn take(&mut self, not: &[&str], n: usize) -> &'static str {
        let free = |s: &&(&'static str, &'static str)| !not.contains(&s.0);
        let least = self.pool.iter().filter(free).min_by_key(|s| self.used.get(s.0).copied().unwrap_or(0));
        let name = least.unwrap_or(&self.pool[0]).0;
        *self.used.entry(name).or_default() += n;
        name
    }
}

fn one_of(pool: &'static [(&'static str, &'static str)], prng: &mut Prng) -> &'static str {
    pool[((prng.next_f64() * pool.len() as f64) as usize).min(pool.len() - 1)].0
}

fn to_line(p: Pt2, line: &[Pt2]) -> f64 {
    line.windows(2).map(|w| planar::point_segment_distance(p, w[0], w[1])).fold(f64::INFINITY, f64::min)
}

/// The index of what's nearest, by `d`, or `None` of nothing.
fn nearest(n: usize, d: impl Fn(usize) -> f64) -> Option<usize> {
    (0..n).map(|i| (i, d(i))).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i)
}

impl PatternOperator for G5ATreeForItsPlace {
    type Params = NoParams;

    fn name(&self) -> &'static str {
        "g05_a_tree_for_its_place"
    }
    fn description(&self) -> &'static str {
        "Give every tree a species native to Norfolk: a kind of its own for each street and square, live oaks to spread, and by the water only what stands wet ground."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "norfolk_tree_inventory".into(),
            display: "City of Norfolk tree inventory, in Ghent; species from Norfolk's Plant List. Local pattern G5".into(),
            url: Some("https://data.norfolk.gov/d/cmvv-agyb".into()),
        }
    }

    fn apply(&self, nbhd: &Neighborhood, parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        if parcel_id != "*" {
            return Err("g05_a_tree_for_its_place only supports parcel_id \"*\".".into());
        }
        if nbhd.trees.is_empty() {
            return Err("g05_a_tree_for_its_place: no trees; run p171_tree_places first.".into());
        }
        let origin = match site_ring(nbhd) {
            Some(ring) => planar::average_centroid(&ring),
            None => nbhd.trees[0].location,
        };
        let line = |l: &[street_smarts_core::geometry::LngLat]| -> Vec<Pt2> { l.iter().map(|p| planar::lnglat_to_local(p, &origin)).collect() };
        let streets: Vec<Vec<Pt2>> = nbhd.streets.iter().map(|s| line(&s.centerline)).collect();
        let squares: Vec<Vec<Pt2>> = nbhd
            .open_space
            .iter()
            .filter(|o| matches!(o.kind, OpenSpaceKind::Plaza | OpenSpaceKind::Pocket))
            .map(|o| line(&o.polygon.outer))
            .collect();
        let water: Vec<Vec<Pt2>> = nbhd
            .ground_cover
            .iter()
            .filter(|g| matches!(g.kind.as_str(), "pond" | "marsh" | "stream"))
            .map(|g| line(&g.polygon.outer))
            .collect();
        let at: Vec<Pt2> = nbhd.trees.iter().map(|t| planar::lnglat_to_local(&t.location, &origin)).collect();
        let wet = |p: Pt2| water.iter().any(|w| planar::point_in_polygon(p, w) || to_line(p, w) < WET_M);

        // Whose tree is it: which street's avenue, which square's ring, which stand of the grove.
        let mut prng = Prng::new(seed ^ 0x6705);
        let (sx, sy) = (prng.range(0.0, STAND_M), prng.range(0.0, STAND_M));
        let stand = |p: Pt2| (((p.x + sx) / STAND_M).floor() as i64, ((p.y + sy) / STAND_M).floor() as i64);
        let owner: Vec<Option<usize>> = nbhd
            .trees
            .iter()
            .zip(&at)
            .map(|(t, &p)| match t.form.as_str() {
                "avenue" => nearest(streets.len(), |i| to_line(p, &streets[i])),
                "square" => nearest(squares.len(), |i| if planar::point_in_polygon(p, &squares[i]) { 0.0 } else { to_line(p, &squares[i]) }),
                _ => None,
            })
            .collect();
        let count = |form: &str, i: usize| nbhd.trees.iter().zip(&owner).filter(|(t, o)| t.form == form && **o == Some(i)).count();

        // Each street's own kind, never that of a street it meets; then each square's.
        let mut street_kind: Vec<Option<&'static str>> = vec![None; streets.len()];
        let mut lead = Lead::new(&STREET);
        for i in 0..streets.len() {
            let n = count("avenue", i);
            if n == 0 {
                continue;
            }
            let meets: Vec<&str> = (0..i)
                .filter(|&j| street_kind[j].is_some() && streets[i].iter().any(|&p| to_line(p, &streets[j]) < 9.0))
                .filter_map(|j| street_kind[j])
                .collect();
            street_kind[i] = Some(lead.take(&meets, n));
        }
        let mut square_kind: Vec<Option<&'static str>> = vec![None; squares.len()];
        let mut ring = Lead::new(&SQUARE);
        for (i, kind) in square_kind.iter_mut().enumerate() {
            let n = count("square", i);
            if n > 0 {
                *kind = Some(ring.take(&[], n));
            }
        }
        let mut stands: HashMap<(i64, i64), &'static str> = HashMap::new();
        let mut grove = Lead::new(&GROVE);

        let mut new_trees: Vec<Tree> = Vec::with_capacity(nbhd.trees.len());
        for (i, t) in nbhd.trees.iter().enumerate() {
            let own = prng.next_f64() < OWN_KIND;
            let species = match t.form.as_str() {
                "cypress" => SHALLOWS.0,
                "umbrella" => SPREADING.0,
                "avenue" => match owner[i].and_then(|s| street_kind[s]) {
                    Some(kind) if own => kind,
                    _ => one_of(&STREET, &mut prng),
                },
                "square" => match owner[i].and_then(|s| square_kind[s]) {
                    Some(kind) if own => kind,
                    _ => one_of(&SQUARE, &mut prng),
                },
                _ if wet(at[i]) => one_of(&WATERSIDE, &mut prng),
                _ => {
                    let kind = *stands.entry(stand(at[i])).or_insert_with(|| grove.take(&[], 1));
                    if own { kind } else { one_of(&GROVE, &mut prng) }
                }
            };
            new_trees.push(Tree { species: Some(species.into()), ..t.clone() });
        }

        let mut tally: Vec<(String, usize)> = Vec::new();
        for t in &new_trees {
            let s = t.species.clone().unwrap_or_default();
            match tally.iter_mut().find(|x| x.0 == s) {
                Some(x) => x.1 += 1,
                None => tally.push((s, 1)),
            }
        }
        tally.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let n = new_trees.len();
        let top = tally[0].1 as f64 / n as f64;
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!("{n} trees of {} kinds; the commonest, {}, is {:.0}% of them.", tally.len(), tally[0].0, top * 100.0),
            steps: tally.iter().map(|(s, k)| format!("{s}: {k}.")).collect(),
            caveats: vec![
                "The kinds are from Norfolk's own list of natives; which goes where is our choice, not a planting plan.".into(),
                "The inventory was first counted decades ago, so some of its trees are gone and new ones aren't in it.".into(),
                "Sizes are P171's, not each species' own. No soil test, roots or utilities.".into(),
            ],
            seed,
            params: params.as_map(),
        };
        Ok(Subdivision {
            new_parcels: vec![], new_open_space: vec![], new_buildings: vec![], new_streets: vec![], new_activity_nodes: vec![],
            new_boundaries: vec![], replaced_parcel_ids: vec![], replaced_open_space_ids: vec![], replaced_building_ids: vec![],
            entity_provenance: Default::default(), trace, new_fields: vec![], new_trees, new_ground_cover: vec![], new_transit: vec![],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::geometry::{LngLat, Polygon};
    use street_smarts_core::nir::{GroundCover, NeighborhoodMeta, Street};

    const M: f64 = 1.0 / 111_320.0;

    fn tree(id: String, x: f64, y: f64, form: &str) -> Tree {
        Tree { id, location: LngLat::new(x * M, y * M), height_m: 10.0, crown_radius_m: 3.0, form: form.into(), species: None }
    }

    /// Eight parallel streets 60 m apart with 30 trees each, a pond with a grove round it, and one of each other form.
    fn nbhd() -> Neighborhood {
        let mut trees = vec![tree("c0".into(), 905.0, 5.0, "cypress"), tree("u0".into(), 700.0, 700.0, "umbrella")];
        let mut streets = vec![];
        for s in 0..8 {
            let y = s as f64 * 60.0;
            streets.push(Street {
                id: format!("s{s}"), centerline: vec![LngLat::new(0.0, y * M), LngLat::new(240.0 * M, y * M)],
                classification: Some("local".into()), row_width_m: Some(6.0), surface: None,
            });
            trees.extend((0..30).map(|i| tree(format!("a{s}_{i}"), i as f64 * 8.0, y + 4.5, "avenue")));
        }
        trees.extend((0..40).map(|i| tree(format!("w{i}"), 900.0 + (i % 10) as f64 * 2.0, (i / 10) as f64 * 5.0 - 5.0, "grove")));
        trees.extend((0..200).map(|i| tree(format!("g{i}"), 1500.0 + (i % 20) as f64 * 9.0, (i / 20) as f64 * 9.0, "grove")));
        let pond: Vec<LngLat> = [(900.0, 0.0), (920.0, 0.0), (920.0, 12.0), (900.0, 12.0), (900.0, 0.0)].iter().map(|&(x, y)| LngLat::new(x * M, y * M)).collect();
        Neighborhood {
            id: "test".into(), bbox_wgs84: [0.0, 0.0, 0.02, 0.01], parcels: vec![], buildings: vec![], streets,
            open_space: vec![], boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "unit fixture".into(),
            },
            pattern_fields: vec![], trees,
            ground_cover: vec![GroundCover { id: "pond".into(), polygon: Polygon::from_ring(pond), kind: "pond".into() }],
            transit: vec![],
        }
    }

    fn run() -> Vec<Tree> {
        G5ATreeForItsPlace.apply(&nbhd(), "*", &NoParams, 42).unwrap().new_trees
    }
    fn commonest(trees: &[&Tree]) -> (String, f64) {
        let mut n: HashMap<&str, usize> = HashMap::new();
        for t in trees {
            *n.entry(t.species.as_deref().unwrap()).or_default() += 1;
        }
        let (s, k) = n.into_iter().max_by_key(|x| x.1).unwrap();
        (s.to_string(), k as f64 / trees.len() as f64)
    }

    #[test]
    fn every_tree_is_the_same_tree_with_a_species() {
        let before = nbhd();
        let sub = G5ATreeForItsPlace.apply(&before, "*", &NoParams, 42).unwrap();
        let after = crate::subdivision::apply_subdivision(&before, &sub);
        assert_eq!(after.trees.len(), before.trees.len(), "named, not planted again");
        for (a, b) in after.trees.iter().zip(&before.trees) {
            assert_eq!((&a.id, a.location, a.height_m), (&b.id, b.location, b.height_m));
            assert!(a.species.is_some(), "{} has no species", a.id);
        }
    }

    #[test]
    fn each_street_has_a_kind_of_its_own() {
        let all = run();
        let mut kinds = std::collections::HashSet::new();
        for s in 0..8 {
            let on: Vec<&Tree> = all.iter().filter(|t| t.id.starts_with(&format!("a{s}_"))).collect();
            let (kind, share) = commonest(&on);
            assert!((0.3..0.85).contains(&share), "street {s}: {share} {kind}");
            kinds.insert(kind);
        }
        assert!(kinds.len() >= 5, "neighboring streets differ: {kinds:?}");
    }

    #[test]
    fn what_stands_by_the_water_can_stand_in_it() {
        for t in run().iter().filter(|t| t.id.starts_with('w')) {
            let s = t.species.as_deref().unwrap();
            assert!(WATERSIDE.iter().any(|w| w.0 == s), "{s} by the pond");
        }
    }

    #[test]
    fn one_spreading_tree_is_a_live_oak_and_the_shallows_are_cypress() {
        let all = run();
        let of = |id: &str| all.iter().find(|t| t.id == id).unwrap().species.clone().unwrap();
        assert_eq!((of("u0").as_str(), of("c0").as_str()), (SPREADING.0, SHALLOWS.0));
    }
}
