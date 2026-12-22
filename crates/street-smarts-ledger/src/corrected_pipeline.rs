//! The real corrected pipeline (see
//! `street_smarts_patterns::pipeline::run_corrected_pipeline_with_p37_traced`),
//! run through a `HistoryStore` instead of direct `.apply()` calls, so
//! every commit is real, cached, and replayable -- not just narrated in a
//! trace string.
//!
//! This is the single source of truth `examples/dump_pipeline.rs` (which
//! only needs the final state) and `examples/dump_lineage_animation.rs`
//! (which needs every intermediate commit) both build on now, instead of
//! each independently computing the same 31-stage pipeline and risking
//! the two silently drifting apart -- exactly the kind of duplicated-
//! source-of-truth bug this codebase has caught and fixed before (see
//! `language_graph.rs`'s own self-verifying test against this same
//! pipeline's real trace, and P29's `from_label`/`from_ring` dual-path
//! property test).
//!
//! Mirrors `run_corrected_pipeline_with_p37_traced` exactly: same 31
//! stages, same targets, same per-block P61 area-budget split, same
//! skip-tolerance (`if let Ok`, not an abort).

use crate::{Commit, HistoryStore, NeighborhoodId};
use street_smarts_core::Scope;
use street_smarts_patterns::p107_wings_of_light::{P107Params, P107WingsOfLight};
use street_smarts_patterns::p108_connected_buildings::{P108ConnectedBuildings, P108Params};
use street_smarts_patterns::p124_activity_pockets::{P124ActivityPockets, P124Params};
use street_smarts_patterns::p21_four_story_limit::P21FourStoryLimit;
use street_smarts_patterns::p117_sheltering_roof::{P117Params, P117ShelteringRoof};
use street_smarts_patterns::p118_roof_garden::{P118Params, P118RoofGarden};
use street_smarts_patterns::p116_cascade_of_roofs::{P116CascadeOfRoofs, P116Params};
use street_smarts_patterns::p119_arcades::{P119Arcades, P119Params};
use street_smarts_patterns::p127_intimacy_gradient::{P127IntimacyGradient, P127Params};
use street_smarts_patterns::p129_common_areas_at_the_heart::{P129CommonAreasAtTheHeart, P129Params};
use street_smarts_patterns::p130_entrance_room::{P130EntranceRoom, P130Params};
use street_smarts_patterns::p131_the_flow_through_rooms::{P131Params, P131TheFlowThroughRooms};
use street_smarts_patterns::p100_pedestrian_street::{P100Params, P100PedestrianStreet};
use street_smarts_patterns::p102_family_of_entrances::{P102FamilyOfEntrances, P102Params};
use street_smarts_patterns::p110_main_entrance::{P110MainEntrance, P110Params};
use street_smarts_patterns::p126_something_roughly_in_the_middle::{P126Params, P126SomethingRoughlyInTheMiddle};
use street_smarts_patterns::p171_tree_places::{P171Params, P171TreePlaces};
use street_smarts_patterns::p172_garden_growing_wild::{P172GardenGrowingWild, P172Params};
use street_smarts_patterns::p133_staircase_as_a_stage::{P133Params, P133StaircaseAsAStage};
use street_smarts_patterns::p160_building_edge::{P160BuildingEdge, P160Params};
use street_smarts_patterns::p87_individually_owned_shops::{P87IndividuallyOwnedShops, P87Params};
use street_smarts_patterns::p9_scattered_work::{P9ScatteredWork, P9Params};
use street_smarts_patterns::p64_pools_and_streams::{P64Params, P64PoolsAndStreams};
use street_smarts_patterns::g01_a_front_of_its_own::G1AFrontOfItsOwn;
use street_smarts_patterns::g02_brick_no_two_alike::G2BrickNoTwoAlike;
use street_smarts_patterns::g03_flat_roof_behind_a_cornice::{G3FlatRoofBehindACornice, G3Params};
use street_smarts_patterns::pipeline::{site_g1_params, site_p21_params, site_p29_params, site_p96_params};
use street_smarts_patterns::p34_interchange::{P34Interchange, P34Params};
use street_smarts_patterns::p161_sunny_place::{P161Params, P161SunnyPlace};
use street_smarts_patterns::p164_street_windows::{P164Params, P164StreetWindows};
use street_smarts_patterns::p165_opening_to_the_street::{P165OpeningToTheStreet, P165Params};
use street_smarts_patterns::p192_windows_overlooking_life::{P192Params, P192WindowsOverlookingLife};
use street_smarts_patterns::p197_thick_walls::{P197Params, P197ThickWalls};
use street_smarts_patterns::p221_natural_doors_and_windows::{P221NaturalDoorsAndWindows, P221Params};
use street_smarts_patterns::p29_density_rings::P29DensityRings;
use street_smarts_patterns::p37_house_cluster::{P37HouseCluster, P37Params};
use street_smarts_patterns::p53_main_gateways::{P53MainGateways, P53Params};
use street_smarts_patterns::p61_small_public_squares::{P61Params, P61SmallPublicSquares};
use street_smarts_patterns::p95_building_complex::{P95BuildingComplex, P95Params};
use street_smarts_patterns::p96_number_of_stories::P96NumberOfStories;
use street_smarts_patterns::path_network::{PathNetwork, PathNetworkParams};
use street_smarts_patterns::pipeline::allocate_squares_by_area;
use street_smarts_patterns::{DynOperator, Parameters};

/// Try `op` at `target`/`params`/`seed` against `*cur`; on success, record
/// the real `Commit` and advance `*cur`. On failure (a real, expected skip
/// -- a block too small, an operator with nothing left to do), leaves
/// everything untouched, matching `pipeline.rs`'s own `if let Ok(...)`
/// tolerance.
#[allow(clippy::too_many_arguments)]
fn try_run(
    store: &mut dyn HistoryStore,
    op: &dyn DynOperator,
    target: &str,
    params: &serde_json::Value,
    seed: u64,
    cur: &mut NeighborhoodId,
    commits: &mut Vec<Commit>,
) {
    if let Ok(next) = store.get_or_compute(*cur, op, target, params, seed, "v1") {
        if let Some(c) = store.commit(&next) {
            commits.push(c);
        }
        *cur = next;
    }
}

/// Runs the real 31-stage corrected pipeline against `root` via
/// `store.get_or_compute`, returning the final commit id plus every real
/// commit that succeeded, in order (empty list entries are never
/// inserted -- a skipped stage just doesn't appear).
pub fn run_corrected_pipeline_via_ledger(
    store: &mut dyn HistoryStore,
    root: NeighborhoodId,
    parcel_id: &str,
    seed: u64,
) -> (NeighborhoodId, Vec<Commit>) {
    let mut cur = root;
    let mut commits: Vec<Commit> = Vec::new();

    // P29 now runs at its own true canonical position (29 < 37) -- see
    // p29_density_rings's own module doc and PATTERN_ORDERING_AUDIT.md.
    // Needs the same raw parcel_id P37 is about to carve, not "*"; only
    // attaches a real DensityField, doesn't touch any parcel. P37 samples
    // it (if present) as it individuates each new block.
    try_run(store, &P29DensityRings, parcel_id, &site_p29_params().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P37HouseCluster, parcel_id, &P37Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &PathNetwork, "*", &PathNetworkParams::defaults().as_map(), seed, &mut cur, &mut commits);
    // Marks the site's own real perimeter boundary (just populated above)
    // with a real Gateway node at its nearest crossing street endpoint.
    // See pipeline.rs's own step 4 doc.
    try_run(store, &P53MainGateways, "*", &P53Params::defaults().as_map(), seed, &mut cur, &mut commits);

    // Site-scale square budget split across blocks by area -- same
    // computation `pipeline.rs` itself uses, via its own real `pub fn`
    // rather than a second, independently-maintained copy.
    let after_blocks = store.materialize(&cur).unwrap_or_else(|e| panic!("commit {cur:?} must materialize: {e}"));
    let block_ids: Vec<String> = after_blocks.select_ids(&Scope::Block);
    let block_areas: Vec<f64> = block_ids.iter()
        .map(|id| after_blocks.parcels.iter().find(|p| &p.id == id).map(|p| p.polygon.area_m2()).unwrap_or(0.0))
        .collect();
    let total_squares = P61Params::defaults().max_squares.round().max(1.0) as usize;
    let square_counts = allocate_squares_by_area(&block_areas, total_squares);

    for (i, block_id) in block_ids.iter().enumerate() {
        let block_seed = seed + i as u64 + 1;
        let n_squares = square_counts[i];
        if n_squares > 0 {
            // `P61SmallPublicSquares::apply` with no existing Plaza on
            // this block falls through to the same `place_new_squares_n`
            // logic `pipeline.rs` calls directly, given the SAME target
            // square count via `max_squares` -- see
            // `p61_small_public_squares.rs`'s own `place_new_squares`
            // thin wrapper.
            let p61_params = P61Params { max_squares: n_squares as f64, ..P61Params::defaults() };
            try_run(store, &P61SmallPublicSquares, block_id, &p61_params.as_map(), block_seed, &mut cur, &mut commits);
        }
        try_run(store, &P95BuildingComplex, block_id, &P95Params::defaults().as_map(), block_seed, &mut cur, &mut commits);
    }

    // P21's ordinary-cap half of what used to be a single P96 pass runs
    // here -- a pure per-pad field read that needs nothing from P108's
    // merge (PATTERN_ORDERING_AUDIT.md §4.2), so it runs at its own real
    // earliest position, before P108.
    try_run(store, &P21FourStoryLimit, "*", &site_p21_params().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P108ConnectedBuildings, "*", &P108Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // P96 now picks only the very few real exceptions to P21's cap, which
    // genuinely needs P108's final merged footprint to rank and space them.
    try_run(store, &P96NumberOfStories, "*", &site_p96_params().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P107WingsOfLight, "*", &P107Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Local pattern G1: each block into houses with their own fronts. See pipeline.rs.
    try_run(store, &G1AFrontOfItsOwn, "*", &site_g1_params().as_map(), seed, &mut cur, &mut commits);
    // Local pattern G2: a wall of its own for each.
    try_run(store, &G2BrickNoTwoAlike, "*", &Default::default(), seed, &mut cur, &mut commits);
    // No real dependency on P124/P127/P197 either direction (PATTERN_
    // ORDERING_AUDIT.md §4.3/§4.4: a free reorder) -- ordered here to
    // match Alexander's own ascending numbering. See pipeline.rs's own
    // step 9 doc.
    try_run(store, &P117ShelteringRoof, "*", &P117Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Local pattern G3: three stories and up, a flat roof behind a cornice.
    try_run(store, &G3FlatRoofBehindACornice, "*", &G3Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Building.floors no longer waits for P221 (P107 derives it itself now
    // -- PATTERN_ORDERING_AUDIT.md §4.7), so P118/P119/P133 all moved to
    // their own real earliest valid positions. See pipeline.rs's own
    // step 10 doc.
    try_run(store, &P118RoofGarden, "*", &P118Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Right after P107/P117/P118, strictly before P127/P197/P119/P221 --
    // all of which need the FINAL building footprint. See pipeline.rs's
    // own step 11 doc.
    try_run(store, &P124ActivityPockets, "*", &P124Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Needs P124's FINAL footprint (real, Class C) plus floors (no longer
    // needs P221). See pipeline.rs's own step 12 doc.
    try_run(store, &P119Arcades, "*", &P119Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P127IntimacyGradient, "*", &P127Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Right after P107/P124/P117 -- every downstream stage clones-and-
    // mutates the buildings those produced, so wall_thickness_m survives
    // untouched. See pipeline.rs's own step 14 doc.
    try_run(store, &P197ThickWalls, "*", &P197Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P116CascadeOfRoofs, "*", &P116Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // No real dependency on P130 either direction (PATTERN_ORDERING_
    // AUDIT.md §4.6) -- ordered here to match Alexander's own ascending
    // numbering AND his own cited textual sequence. See pipeline.rs's own
    // step 16 doc.
    try_run(store, &P129CommonAreasAtTheHeart, "*", &P129Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P130EntranceRoom, "*", &P130Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P131TheFlowThroughRooms, "*", &P131Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Needs P131's connects_to, P129's is_common, and floors -- all real
    // by now, restoring Alexander's own exact canonical position
    // (131 < 133). See pipeline.rs's own step 19 doc.
    try_run(store, &P133StaircaseAsAStage, "*", &P133Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P221NaturalDoorsAndWindows, "*", &P221Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Relocates a real window P221 just placed if it fails a real
    // proximity check. See pipeline.rs's own step 23 doc.
    try_run(store, &P192WindowsOverlookingLife, "*", &P192Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Adds a real window to a street-adjacent building P221/P192 left
    // blind. See pipeline.rs's own step 24 doc.
    try_run(store, &P164StreetWindows, "*", &P164Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Adds real windows along a building's own door wall until opening
    // coverage meets target. See pipeline.rs's own step 25 doc.
    try_run(store, &P165OpeningToTheStreet, "*", &P165Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Adds a real door to a doorless building near a Pedestrian street
    // until entrance density meets target. See pipeline.rs's own step 26
    // doc (including the real P110 Main Entrance tension this creates).
    try_run(store, &P100PedestrianStreet, "*", &P100Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Relocates a building's first qualifying door to whichever outer-ring
    // edge sits closest to a real street. Runs after P100 so a building
    // P100 just gave its first door to is already final. See pipeline.rs's
    // own step 27 doc.
    try_run(store, &P110MainEntrance, "*", &P110Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Nudges outlier door widths into a tolerance band around the
    // neighborhood mean. Runs right after P110 so the mean reflects final
    // entrance positions. See pipeline.rs's own step 28 doc.
    try_run(store, &P102FamilyOfEntrances, "*", &P102Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P160BuildingEdge, "*", &P160Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // A light rail station as a center. See pipeline.rs's own step 29a.
    try_run(store, &P34Interchange, "*", &P34Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Many very small shop fronts, each with its own ShopDoor. See pipeline.rs's own step 29b.
    try_run(store, &P87IndividuallyOwnedShops, "*", &P87Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Every floor gets a use, work scattered through the homes. See pipeline.rs's own step 29c.
    try_run(store, &P9ScatteredWork, "*", &P9Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Adds a small real south-facing open space next to a building that
    // lacks one. Runs after every other stage except P126 -- see
    // pipeline.rs's own step 30 doc for why (and the real P60 Accessible
    // Green cross-pattern regression this creates).
    try_run(store, &P161SunnyPlace, "*", &P161Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // Places a generic Civic activity marker near any real Plaza that
    // doesn't already have one nearby. Last of the stages that read squares
    // and markers. See pipeline.rs's own
    // step 31 doc.
    try_run(store, &P126SomethingRoughlyInTheMiddle, "*", &P126Params::defaults().as_map(), seed, &mut cur, &mut commits);
    // The site's ground grows as meadow, then trees are planted on it. See
    // pipeline.rs's own steps 32-33.
    try_run(store, &P172GardenGrowingWild, "*", &P172Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P64PoolsAndStreams, "*", &P64Params::defaults().as_map(), seed, &mut cur, &mut commits);
    try_run(store, &P171TreePlaces, "*", &P171Params::defaults().as_map(), seed, &mut cur, &mut commits);

    (cur, commits)
}
