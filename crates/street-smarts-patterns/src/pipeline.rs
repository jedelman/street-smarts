//! The corrected pipeline, end to end: Alexander's own pattern numbering
//! (29 < 37 < 52 < 61 < 95 < 107) run in that order, with four local
//! patterns from Ghent among them (G1 to G5, `docs/local-patterns.md`),
//! instead of the old pipeline's
//! P95 -> BlockGrouping -> PathNetwork -> P107 -> P61.
//!
//! Sequence:
//!   1. P29 Density Rings (once, site-scale): computes a real density
//!      FIELD over the raw site parcel's own polygon -- Alexander's own
//!      true canonical position (29 < 37), now possible because
//!      `Neighborhood.pattern_fields` gives a larger, prior pattern
//!      somewhere to attach its own output without waiting for a smaller
//!      one (a block) to already exist. See p29's own module doc and
//!      `PATTERN_ORDERING_AUDIT.md` (repo root) for the real bug this
//!      closes. Not fatal if it fails (a degenerate site polygon) --
//!      P37 below tolerates a missing field exactly like a pipeline that
//!      never ran P29 at all.
//!   1a. G4 A Long Park with Houses on Both Sides (once, site-scale): reserves
//!      Ghent-shaped panels (about 30 m wide, in runs, each with a street
//!      down both sides) as `OpenSpaceKind::Park` before any block is cut, so
//!      the parks come first and the blocks face them. Not fatal if the site
//!      has no room for one. See g04's own module doc for the measurements.
//!   2. P37 (once, site-scale): carve what's left of the raw parcel into
//!      BLOCK_n blocks that fill it, a walking street's width apart
//!      (`convex_fill`). Samples P29's real field (if step 1 produced one) at
//!      each new block's own centroid as it's created, setting
//!      `density_tier`/`target_stories` directly. The cluster's shared land is
//!      the court P107 leaves in the middle of each block, not a patch of its
//!      own. See p37's module doc.
//!   3. PathNetwork/P52 (once, site-scale): lays a street down every gap
//!      between blocks and beside every park (`walking_streets`): stone walking
//!      streets inside, a few lanes wheels can use, and the street along the
//!      site's edge. Also populates the site's own real perimeter `Boundary`
//!      (its own "v0.5" module doc), which step 4 depends on.
//!   4. P53 Main Gateways (once, site-scale): marks each real site
//!      `Boundary` with a real Gateway-kind `ActivityNode` at its nearest
//!      crossing street endpoint, when one exists within
//!      `gateway_threshold_m` -- the exact same real proxy definition
//!      `p53_main_gateways.rs`'s own opinion already scores against, so
//!      the generator and the opinion can't silently disagree about what
//!      counts as a marked gateway. Runs right after step 3 since it only
//!      needs `Neighborhood.boundaries`/`.streets`, both of which
//!      PathNetwork just populated -- doesn't touch parcels/blocks, so its
//!      position relative to steps 5+ doesn't matter. Not fatal if it
//!      fails (no boundary sits close enough to any real street endpoint).
//!   5. P61 Small Public Squares (once, site-scale): opens a chain of small
//!      squares along the walking streets, each about as big as El Born's in
//!      Barcelona and none more than 70 ft across its short side (P61's own
//!      limit), so a walk goes square, street, square. Trims the blocks'
//!      corners to make room. See p61_chain's own module doc.
//!   6. Per block: P95 makes the whole block one pad, less whatever the
//!      squares took, and it inherits the block's P29 density tier/target.
//!   7. P21 Four-Story Limit (once, site-scale): caps every pad's
//!      field-inherited target at the ordinary ceiling -- a pure per-pad
//!      read of whatever P29/P37 already sampled onto it, needing nothing
//!      P108 (next) produces. Split out of P96 (PATTERN_ORDERING_AUDIT.md
//!      §4.2 -- a "mixed" deviation, half of which really was a free-
//!      standing field read forced to wait on P108 for no real reason), so
//!      it now runs at its own true earliest position, right after P95.
//!   8. (P108 Connected Buildings used to run here, merging pads that touched.
//!      Each block is one pad now, so there's nothing left to merge, and G1
//!      below records the shared walls between its houses.)
//!   9. P96 Number of Stories (once, site-scale): picks the very few pads
//!      that get to exceed P21's ordinary cap, "placed with great care...
//!      widely spaced", largest first. Resamples P29's own field at each pad's
//!      real centroid rather than trusting the inherited `density_tier`.
//!   10. P107 (once, site-scale): shape every P95 pad for daylight depth,
//!      usually a ring of building round a court, reading P96's
//!      `target_stories` for real height -- unless P21/P96 didn't run, when
//!      the flat `assumed_height_m` fallback applies. Filters by
//!      `use_category == "p95_building_pad"` across the whole neighborhood
//!      regardless of which block a pad came from.
//!   10a. G1 A Front of Its Own (once, site-scale): cuts each block's ring
//!      into connected houses, each with its own front, door and height, with
//!      the walls they share recorded as party walls.
//!   10b. P121 Path Shape (once, site-scale): moves the ground under those
//!      houses, so walking streets open out in the middle and the whole plan
//!      bends as El Born's does. Records each walking street's floor from wall
//!      to wall.
//!   10c. G2 Brick, No Two Alike (once, site-scale): gives every house a wall
//!      that isn't its neighbor's.
//!   11. P117 Sheltering Roof (once, site-scale): assigns every real
//!      building with a real `height_m` a real shed roof (eave = its own
//!      real height_m, ridge = that plus a real, modest roof_rise_m),
//!      sloping down to true north -- also closes P162 North Face's own
//!      specifically-north claim by the same real geometry. Only needs
//!      real height (already real by this point via P96/P107's own
//!      fallback), not footprint or wall thickness -- no real dependency
//!      on P124/P127/P197 either direction (PATTERN_ORDERING_AUDIT.md
//!      §4.3/§4.4: a free reorder), so placed here, ahead of P124, to
//!      match Alexander's own ascending numbering (117 < 124) at zero
//!      cost. See p117_sheltering_roof's own module doc for why one shed
//!      roof honestly satisfies both patterns at once, and what it
//!      deliberately doesn't claim (P116's per-wing cascade, P118's roof
//!      garden, P119/P166's canopy geometry).
//!   11a. G3 A Flat Roof Behind a Cornice (once, site-scale): from three
//!      stories up, replaces P117's slope with a flat roof.
//!   12. P118 Roof Garden (once, site-scale): turns a flat roof one story below
//!      the house next door into a garden, level with that house's upper
//!      floor. See p118_roof_garden's own module doc.
//!   13. P124 Activity Pockets (once, site-scale): bumps a small, real,
//!      partly enclosed pocket out from up to max_pockets_per_plaza
//!      buildings bordering each real Plaza (from P61), reading "jut
//!      forward into the open space" literally -- a real projection
//!      OUTWARD from the building's own footprint, toward the plaza, not
//!      a recession into it. Runs right after P107/P117/P118 and strictly
//!      before P127/P197/P119/P221 -- all of which need the FINAL building
//!      footprint, not a stale pre-bump one. See p124_activity_pockets's
//!      own module doc for the geometric reading and its own hard-won
//!      note on why it splices the bump into the ring directly rather
//!      than using subtract_convex + union_pieces (the same reassembly-
//!      reliability problem P95/P133 already hit).
//!   14. P119 Arcades / P166 Gallery Surround (once, site-scale): porches
//!      where they fit: at least six feet deep (P167), with a fire lane's 20 ft
//!      left clear in front, on fronts that look south or onto a park or a
//!      square. The ground floor stays clear on a walking street, for the shops.
//!      Reads the FINAL footprint and real `Building.floors`. See
//!      p119_arcades's own module doc.
//!   15. P127 Intimacy Gradient (once, site-scale): partitions every
//!      building's ground floor into a depth-ordered sequence of cells
//!      (public wall/entrance bay -> deepest point). Still needs P107's
//!      final footprint, which P124 (above) may have bumped -- P124
//!      itself already requires running before P127 (see its own module
//!      doc). No real dependency on P197 either direction
//!      (PATTERN_ORDERING_AUDIT.md §4.4: a free reorder), so placed here,
//!      ahead of P197, to match Alexander's own ascending numbering
//!      (127 < 197) at zero cost. See `p127_intimacy_gradient`'s own
//!      module doc for the full sourced sequence Alexander's own text
//!      lays out (127 -> 128 -> 129 -> 130 -> 131 -> 132 -> 133...).
//!   16. P197 Thick Walls (once, site-scale): assigns every real building a
//!      real, nonzero `wall_thickness_m`, capped relative to its own real
//!      footprint. Runs after P107, P124, and P117 -- every downstream
//!      stage clones and mutates the buildings those produced, so this
//!      field survives untouched to the end. Deliberately scalar-only,
//!      not carved geometry -- see p197_thick_walls's own module doc.
//!   17. P116 Cascade of Roofs (once, site-scale): partitions every
//!      already-roofed building's roof into per-cell `RoofSegment`s whose
//!      ridge height cascades with P127's own cell `depth` -- the same
//!      "social hierarchy of the spaces below" Alexander's own text names,
//!      reused rather than independently re-derived. Runs right after P127
//!      -- needs both P117's (possibly P118-flattened) whole-building
//!      `roof` and P127's real `interior_cells` to exist first. See
//!      p116_cascade_of_roofs's own module doc for why it reuses P127's
//!      cell polygons as the roof's wing partition instead of computing a
//!      separate one.
//!   18. P129 Common Areas at the Heart (once, site-scale): marks which of
//!      P127's cells is nearest the plan's center of gravity. No real
//!      dependency on P130 either direction (PATTERN_ORDERING_AUDIT.md
//!      §4.6 -- P130 never changes cell geometry or count) -- placed here,
//!      ahead of P130, to match BOTH Alexander's own ascending numbering
//!      (129 < 130) AND his own cited textual sequence (127 -> 128 -> 129
//!      -> 130 -> 131...) at zero cost.
//!   19. P130 Entrance Room (once, site-scale): tags the cell P127 built at
//!      depth 0.0 as `kind: "entrance"` -- a label only, no geometry
//!      change, see the module's own doc for why.
//!   20. P131 The Flow Through Rooms (once, site-scale): connects P127's
//!      cells -- a closed loop for free on courtyard buildings (the ring
//!      already is one), a chain for solid buildings, closed into a real
//!      loop with one passage cell only when short and wide enough (Pattern
//!      132's own cited ~50ft/15m threshold, folded into this operator).
//!   21. P133 Staircase as a Stage (once, site-scale): carves a real
//!      stair-core strip out of the common-area cell of every multi-story
//!      building, open to the room it interrupts. Needs P131's
//!      `connects_to` graph, P129's `is_common` flag, and real
//!      `Building.floors` -- all three are real by this point (P107 now
//!      derives floors itself; PATTERN_ORDERING_AUDIT.md §4.7), so this
//!      runs right after P131, Alexander's own exact canonical position
//!      (131 < 133) -- restoring the very ordering this operator's own
//!      module doc used to record as its real, hard-won bug (running here
//!      used to leave every building's `floors` at `None`, since only
//!      P221 derived it, silently matching nothing). Doesn't read or
//!      write anything P221 touches (confirmed: p221 never reads
//!      `interior_cells`) -- real, independent geometry. See the module's
//!      own doc for the clip_half_plane-based strip technique, borrowed
//!      from P131's own passage cell, and the union_pieces bug it
//!      replaced.
//!   22. P221 (once, site-scale): place real window/door openings on every
//!      building P107 just produced -- floor count from real height, window
//!      bays from real wall geometry, door on whichever wall faces the
//!      nearest street/open space. No randomness. See
//!      `p221_natural_doors_and_windows`'s own module doc for the pattern
//!      graph this closes (P107 -> P159 -> P221).
//!   23. P192 Windows Overlooking Life (once, site-scale): relocates a
//!      real ground-floor outer window P221 already placed to a different
//!      real wall edge when its current position fails a real proximity
//!      check (no street/open space within view_threshold_m, or blocked by
//!      a nearby building within blocked_threshold_m). Never adds or
//!      removes a window, only moves one that's already there. Needs
//!      P221's real openings to exist first. See
//!      p192_windows_overlooking_life's own module doc for the exact same
//!      proxy its own opinion already checks.
//!   24. P164 Street Windows (once, site-scale): adds a real ground-floor
//!      window to a street-adjacent building that P221 left blind (no
//!      window near a Local/Pedestrian street). Runs after P192 so windows
//!      it relocates away from a blind wall aren't immediately
//!      "un-blinded" by this step reading stale state, and before P165/
//!      P100 below since those also add openings to the same walls. See
//!      p164_street_windows's own module doc.
//!   25. P165 Opening to the Street (once, site-scale): adds real
//!      ground-floor windows along a building's own door wall edge until
//!      real opening-width coverage on that edge reaches
//!      `target_coverage`. Needs P221's real door placement to know which
//!      edge is the street-facing one. See p165_opening_to_the_street's
//!      own module doc.
//!   26. P100 Pedestrian Street (once, site-scale): adds a real
//!      ground-floor door to a doorless building near a Pedestrian-
//!      classified street until real entrance density along that street
//!      reaches `min_entrances_per_100m`. Never gives a second door to a
//!      building that already has one (see p100_pedestrian_street's own
//!      module doc for the real P110 Main Entrance tension this creates:
//!      P110 scores `1.0 / door_count` per building, so a future version
//!      of this operator that added second doors would lower P110's
//!      score -- this one never does). Runs after P165 so the coverage
//!      target above is computed before new doors change which edge
//!      qualifies as the "door wall."
//!   27. P110 Main Entrance (once, site-scale): relocates a building's
//!      first qualifying ground-floor door to whichever outer-ring edge
//!      sits closest to a real street, when its current position is
//!      farther than `visible_threshold_m` from any street. Needs P221's
//!      real door placement to have something to relocate; runs after
//!      P100 (above) so a building P100 just gave its first door to is
//!      already in its final entrance-count state before this stage reads
//!      it. Never touches multi-entrance singularity (deleting extra
//!      doors would regress P100/P112/P115/P165's own door-count-dependent
//!      scores) -- see p110_main_entrance's own module doc.
//!   28. P102 Family of Entrances (once, site-scale): nudges outlier door
//!      widths back into a tolerance band around the neighborhood-wide
//!      mean, closing the `similarity` half of the opinion. Runs right
//!      after P110 -- P110 may relocate (but never resizes) the very
//!      doors this operator measures, and P100 (further above) may have
//!      just added new ones, so this stage needs the FINAL entrance set
//!      and positions to compute a mean that won't go stale. Never
//!      addresses `clustering` (would require repositioning buildings,
//!      out of scope) -- see p102_family_of_entrances's own module doc.
//!   29. P160 Building Edge (once, site-scale): places a real wall niche
//!      flanking every real door P221 already placed, on the same wall
//!      edge. Runs after P221 for the real door data to flank -- a
//!      genuine Class C dependency (PATTERN_ORDERING_AUDIT.md §4.8), not a
//!      free reorder like the others above. Not fatal if no door has room
//!      for a niche on either side. See p160_building_edge's own module
//!      doc.
//!   29a. P34 Interchange (once, site-scale): brings a light rail line onto
//!      the site from the direction of the Tide's Newtown Road station (HRT's
//!      paused Naval Station Norfolk Transit Corridor would end here) and
//!      places its end-of-line station by the pattern's own rules: clear of
//!      buildings, within 300 ft of a street, ringed by buildings. Adds the
//!      `TransitLine`, a Transit `ActivityNode`, a square and a path to the
//!      streets. Before P87, so walls facing the station square get shops.
//!      See p34_interchange's own module doc.
//!   29b. P87 Individually Owned Shops (once, site-scale): divides every
//!      ground-floor outer wall that faces a street or square (a street's
//!      right-of-way or a square within 12 m, straight out, before another
//!      building) into ~5 m shop fronts and gives each one without a door its
//!      own `OpeningKind::ShopDoor`, between existing openings or in place
//!      of a window. After P160 (and P110/P165 before it) so the building's
//!      own entrance and windows are settled; before P161, whose sunny places
//!      would otherwise count as squares. See p87_individually_owned_shops's
//!      own module doc.
//!   29c. P9 Scattered Work (once, site-scale): gives every floor a use
//!      (`Building.floor_uses`): shops on ground floors with P87's shop doors,
//!      workshops on those without, and homes upstairs with work added a
//!      floor at a time across every building until it reaches its share of
//!      the floor area. After P87 and P96 (it needs the shop doors and the
//!      final story counts). See p9_scattered_work's own module doc.
//!   30. P161 Sunny Place (once, site-scale): adds a small, real,
//!      south-facing OpenSpace (reusing `OpenSpaceKind::Common` -- no
//!      dedicated "Sunny" variant exists, see p161_sunny_place's own
//!      module doc for why that's an honest reuse, not a perfect fit) next
//!      to a building that doesn't already have one, rejecting any
//!      candidate that would overlap a real building footprint. Runs
//!      after every other stage except P126 (below): earlier placement
//!      would change what P221 (long since run by now) reads as "real
//!      life" near a wall, perturbing every downstream stage and test
//!      expectation for zero real benefit. Also flags a real cross-pattern
//!      regression: these small spaces will lower
//!      `p60_accessible_green`'s own qualifying-size sub-score, since
//!      nothing about the site's actual large greens changed.
//!   31. P126 Something Roughly in the Middle (once, site-scale): places a
//!      generic `ActivityKind::Civic` marker, jittered off-center, near
//!      any real `Plaza`'s centroid that doesn't already have a real
//!      `ActivityNode` nearby (from P61/P124/P53 above). Runs LAST,
//!      strictly after P161 (which can add new small `OpenSpace` -- not
//!      Plaza-kind, so it doesn't create new candidates for this stage --
//!      but running last still means this stage sees the final, complete
//!      set of Plazas and ActivityNodes from every earlier stage, with
//!      nothing left to place after it that could add a Plaza this stage
//!      would otherwise miss). Idempotent: a Plaza that already has a
//!      nearby node from an earlier stage is skipped, not double-served.
//!      See p126_something_roughly_in_the_middle's own module doc.
//!   32. P172 Garden Growing Wild (once, site-scale): one
//!      `OpenSpaceKind::Meadow` on the site's own perimeter ring, under
//!      everything else ("without bare earth"). After P126 so no stage
//!      that sums open space ever sees it. See p172_garden_growing_wild's
//!      own module doc.
//!   32a. P64 Pools and Streams (once, site-scale): a pond drawn out along each
//!      of the bigger long parks, then ponds where the meadow has room, clear
//!      of every building, street, square, common and marker; a marsh round
//!      each, bald cypress in the shallows, and streams along a spanning tree of
//!      the ponds. Before P171, which keeps its trees out of the water. See
//!      p64_pools_and_streams's module doc.
//!   33. P171 Tree Places (once, site-scale): avenues along the streets,
//!      one spreading tree toward each square's middle, a ring inside
//!      each square, and groves with clearings on the rest of the meadow,
//!      all clear of buildings, streets and markers. Last, because trees
//!      fit the finished plan (the pattern's "shape the buildings to the
//!      trees" half isn't modeled). See p171_tree_places's own module doc.
//!   33a. G5 A Tree for Its Place (once, site-scale): a species for every
//!      tree, from Norfolk's own list of natives, half of each street's its
//!      own kind. See g05's own module doc.
//!
//! This is the single real orchestration function; `tests/corrected_pipeline.rs`
//! is the proof it composes end to end on real data, and `examples/dump_pipeline.rs`
//! is what produces fixtures for the external 3D vibe-check
//! (`tools/vibe-render/`). The web UI's "Run full pipeline" button runs an
//! older, shorter sequence client-side in JS (P37, P52, P29, P61, P95, P108,
//! P96, P107, P124, P197, at each operator's defaults), so it doesn't draw this
//! plan. The settings only this plan uses are the `*_params` functions below.

use crate::g04_a_long_park_with_houses_on_both_sides::{G4ALongPark, G4Params};
use crate::g05_a_tree_for_its_place::G5ATreeForItsPlace;
use crate::p21_four_story_limit::{P21FourStoryLimit, P21Params};
use crate::g01_a_front_of_its_own::{G1AFrontOfItsOwn, G1Params};
use crate::g02_brick_no_two_alike::G2BrickNoTwoAlike;
use crate::g03_flat_roof_behind_a_cornice::{G3FlatRoofBehindACornice, G3Params};
use crate::parameters::NoParams;
use crate::p107_wings_of_light::{P107Params, P107WingsOfLight};
use crate::p116_cascade_of_roofs::{P116CascadeOfRoofs, P116Params};
use crate::p127_intimacy_gradient::{P127IntimacyGradient, P127Params};
use crate::p129_common_areas_at_the_heart::{P129CommonAreasAtTheHeart, P129Params};
use crate::p130_entrance_room::{P130EntranceRoom, P130Params};
use crate::p131_the_flow_through_rooms::{P131Params, P131TheFlowThroughRooms};
use crate::p121_path_shape::{P121Params, P121PathShape};
use crate::p124_activity_pockets::{P124ActivityPockets, P124Params};
use crate::p117_sheltering_roof::{P117Params, P117ShelteringRoof};
use crate::p118_roof_garden::{P118Params, P118RoofGarden};
use crate::p119_arcades::{P119Arcades, P119Params, SIX_FEET_M};
use crate::p100_pedestrian_street::{P100Params, P100PedestrianStreet};
use crate::p102_family_of_entrances::{P102FamilyOfEntrances, P102Params};
use crate::p110_main_entrance::{P110MainEntrance, P110Params};
use crate::p126_something_roughly_in_the_middle::{P126Params, P126SomethingRoughlyInTheMiddle};
use crate::p171_tree_places::{P171Params, P171TreePlaces};
use crate::p87_individually_owned_shops::{P87IndividuallyOwnedShops, P87Params};
use crate::p9_scattered_work::{P9ScatteredWork, P9Params};
use crate::p64_pools_and_streams::{P64Params, P64PoolsAndStreams};
use crate::p34_interchange::{P34Interchange, P34Params};
use crate::p172_garden_growing_wild::{P172GardenGrowingWild, P172Params};
use crate::p133_staircase_as_a_stage::{P133Params, P133StaircaseAsAStage};
use crate::p160_building_edge::{P160BuildingEdge, P160Params};
use crate::p161_sunny_place::{P161Params, P161SunnyPlace};
use crate::p164_street_windows::{P164Params, P164StreetWindows};
use crate::p165_opening_to_the_street::{P165OpeningToTheStreet, P165Params};
use crate::p192_windows_overlooking_life::{P192Params, P192WindowsOverlookingLife};
use crate::p197_thick_walls::{P197Params, P197ThickWalls};
use crate::p221_natural_doors_and_windows::{P221NaturalDoorsAndWindows, P221Params};
use crate::p29_density_rings::{P29DensityRings, P29Params};
use crate::p37_house_cluster::{P37HouseCluster, P37Params};
use crate::p53_main_gateways::{P53MainGateways, P53Params};
use crate::p61_small_public_squares::{P61Params, P61SmallPublicSquares};
use crate::p95_building_complex::{P95BuildingComplex, P95Params};
use crate::p96_number_of_stories::{P96NumberOfStories, P96Params};
use crate::path_network::{PathNetwork, PathNetworkParams};
use crate::{apply_subdivision, Parameters, PatternOperator, Subdivision};
use street_smarts_core::nir::Neighborhood;
use street_smarts_core::Scope;

/// Run `f` once per block in `block_ids`, in declared order. `f` receives
/// the neighborhood state as of the start of that block's turn and this
/// block's own derived seed (`base_seed + index + 1` -- the exact
/// convention the P61/P95 per-block loop below already used by hand), and
/// returns an ORDERED sequence of steps for that block (e.g. `[p61_result,
/// p95_result]`), since later steps within one block routinely depend on
/// earlier ones already being applied -- P95 must see the block parcel
/// AFTER P61 has carved a square out of it, not before. `f` is expected to
/// fold its own steps internally (starting from a clone of the state it
/// was given) purely to compute each step correctly against the one
/// before it; `run_per_block` then re-applies that same ordered sequence
/// to its own running state, which is deterministic and produces an
/// identical result without `f` needing write access to the outer loop's
/// state directly. This is that loop's shape, extracted so the next
/// block-scale pattern doesn't have to re-derive it. See
/// PATTERN_LANGUAGE_SIMULATION.md §3.2.
///
/// A step that returns `Err` is skipped, not aborted -- same tolerance the
/// original loop and the web UI's per-block loop apply, since a real
/// rejection (a block too small to be worthwhile) is expected often enough
/// not to be a hard failure. Unlike the original loop, the skip reason is
/// collected rather than silently dropped -- see HARDENING_SPEC.md §1.3,
/// which wanted exactly this so a future check can tell "too small" apart
/// from "geometry op produced garbage" instead of both looking identical
/// after the fact.
/// How tall this plan builds: El Born's heights, not Alexander's four
/// stories. Jason, 2026-11-26: "push more for El Born rather than Gracia in
/// terms of height", chosen as edge rings of 4 floors, the core at 8 (only
/// P96's few widely spaced exceptions reach it) and an ordinary cap of 6.
/// The operators' own defaults stay Alexander's (P21: four stories); this is
/// the pipeline's choice against them, and the P21 opinion says so. Both
/// this pipeline and the ledger's corrected pipeline read these.
pub fn site_p29_params() -> P29Params {
    P29Params { core_target_stories: 8.0, edge_target_stories: 4.0, reach_frac: 0.7, ..P29Params::defaults() }
}
/// The ordinary cap P21 applies, raised to 6 for El Born. See `site_p29_params`.
pub fn site_p21_params() -> P21Params {
    P21Params { max_ordinary_stories: 6.0, ..P21Params::defaults() }
}
/// P96's cap matches P21's; its exceptions take the core ring's 8. See `site_p29_params`.
pub fn site_p96_params() -> P96Params {
    P96Params { max_ordinary_stories: 6.0, ..P96Params::defaults() }
}

/// G1's houses keep P21's cap; one house in a block may keep P96's exception.
pub fn site_g1_params() -> G1Params {
    G1Params { max_stories: site_p21_params().max_ordinary_stories, ..G1Params::defaults() }
}

/// Local pattern G4: long parks the width of Ghent's, laid before anything else.
pub fn site_g4_params() -> G4Params {
    G4Params::defaults()
}
/// Blocks for the whole site, streets left between them. Jason, 2026-12-22: "filling
/// in gaps makes perfect sense - let's do it!" About 5,000 m² each once the streets
/// are out, 70 m across: houses 15 m deep all round and a court. They stand 5 m back
/// from the middle of a 10 m street, 10 m from the site's edge and from a park, and
/// a leftover too thin for a court takes one row of houses. No common is set aside
/// inside, because the court is the block's common land.
pub fn site_p37_params() -> P37Params {
    P37Params {
        target_block_area_m2: 7000.0,
        max_blocks: 60.0,
        min_block_area_m2: 500.0,
        block_inset_m: 5.0,
        edge_setback_m: 10.0,
        thin_block_depth_m: 15.0,
        relax_rounds: 15.0,
        common_land_fraction: 0.0,
        ..P37Params::defaults()
    }
}
/// A street in every gap P37 left, as wide as the gap.
pub fn site_p52_params(p37: &P37Params) -> PathNetworkParams {
    PathNetworkParams { between_blocks_m: 2.0 * p37.block_inset_m, ..PathNetworkParams::defaults() }
}
/// A chain of squares on those streets. Jason, 2026-12-22: "chains of plazas
/// connected by walking streets". 73 m apart, and no more than 28 of them, are
/// El Born's: 18 in 25 ha, and this site is 40. See `p61_chain`.
pub fn site_p61_params() -> P61Params {
    P61Params { chain_spacing_m: 73.0, max_squares: 28.0, ..P61Params::defaults() }
}
/// Porches six feet deep, and only where they fit (Jason, 2026-12-22).
pub fn site_p119_params() -> P119Params {
    P119Params { where_they_fit: 1.0, arcade_depth_m: SIX_FEET_M, gallery_depth_m: SIX_FEET_M, ..P119Params::defaults() }
}

/// Each block is one ring of houses round one court: a courtyard block.
pub fn site_p95_params() -> P95Params {
    P95Params { courtyard_mode: 2.0, ..P95Params::defaults() }
}

pub fn run_per_block<F>(
    nbhd: &Neighborhood,
    block_ids: &[String],
    base_seed: u64,
    mut f: F,
) -> (Neighborhood, Vec<(String, String)>)
where
    F: FnMut(&Neighborhood, &str, u64) -> Vec<Result<Subdivision, String>>,
{
    let mut out = nbhd.clone();
    let mut skipped = Vec::new();
    for (i, block_id) in block_ids.iter().enumerate() {
        let block_seed = base_seed + i as u64 + 1;
        for step in f(&out, block_id, block_seed) {
            match step {
                Ok(sub) => out = apply_subdivision(&out, &sub),
                Err(reason) => skipped.push((block_id.clone(), reason)),
            }
        }
    }
    (out, skipped)
}

/// Split a total square budget across blocks proportional to block area,
/// using largest-remainder rounding so the sum of the returned counts is
/// exactly `total_squares` (not `total_squares` per block). Most blocks in
/// a real site end up with zero -- matching real precedent (Barcelona's
/// superilles place plaza nodes roughly one per several acres, not one per
/// block).
pub fn allocate_squares_by_area(block_areas_m2: &[f64], total_squares: usize) -> Vec<usize> {
    let total_area: f64 = block_areas_m2.iter().sum();
    if total_area <= 0.0 || total_squares == 0 {
        return vec![0; block_areas_m2.len()];
    }
    let raw_shares: Vec<f64> = block_areas_m2.iter()
        .map(|a| total_squares as f64 * a.max(0.0) / total_area)
        .collect();
    let mut counts: Vec<usize> = raw_shares.iter().map(|s| s.floor() as usize).collect();
    let assigned: usize = counts.iter().sum();
    let mut leftover = total_squares.saturating_sub(assigned);

    let mut remainders: Vec<(usize, f64)> = raw_shares.iter().map(|s| s.fract()).enumerate().collect();
    remainders.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    for (i, _) in remainders {
        if leftover == 0 { break; }
        counts[i] += 1;
        leftover -= 1;
    }
    counts
}

/// Run the full corrected pipeline on `parcel_id` within `baseline`, using
/// each operator's default parameters. `seed` drives P37's block seeding and
/// PathNetwork's site-scale steps directly; each block's P61/P95 pass gets
/// a distinct derived seed (`seed + block_index + 1`) so blocks don't all
/// place identical squares.
///
/// A block that fails P61 or P95 (e.g. too small to be worthwhile) is
/// skipped rather than aborting the whole run -- same tolerance the web UI's
/// per-block loop applies.
pub fn run_corrected_pipeline(baseline: &Neighborhood, parcel_id: &str, seed: u64) -> Neighborhood {
    run_corrected_pipeline_with_p37(baseline, parcel_id, seed, &site_p37_params())
}

/// Same as `run_corrected_pipeline`, but with an explicit P37 parameter set
/// -- lets callers (currently just `examples/dump_pipeline_seeding.rs`, for
/// comparing P37's `seeding_mode` prototype against production) swap P37's
/// behavior without touching every other stage. `run_corrected_pipeline`
/// itself is a thin wrapper over this with `site_p37_params`.
pub fn run_corrected_pipeline_with_p37(
    baseline: &Neighborhood,
    parcel_id: &str,
    seed: u64,
    p37_params: &P37Params,
) -> Neighborhood {
    run_corrected_pipeline_with_p37_traced(baseline, parcel_id, seed, p37_params).0
}

/// Same as `run_corrected_pipeline_with_p37`, but also returns the real,
/// literal sequence of operator ids that actually ran -- respecting every
/// `if let Ok(...)` skip -- as it executed, not a hand-copied guess at what
/// the function does. This is what closes `language_graph.rs`'s own
/// documented limitation ("does not, by itself, keep this table in sync
/// with `pipeline.rs`'s actual call sequence"): its test calls this
/// function and validates the returned trace, not a second, independently-
/// maintained literal that could silently drift from this one.
/// `run_corrected_pipeline_with_p37` is a thin wrapper that discards the
/// trace, so every existing caller/test is unaffected.
pub fn run_corrected_pipeline_with_p37_traced(
    baseline: &Neighborhood,
    parcel_id: &str,
    seed: u64,
    p37_params: &P37Params,
) -> (Neighborhood, Vec<&'static str>) {
    let mut trace: Vec<&'static str> = Vec::new();

    // P29 now runs at its own true canonical position (29 < 37) -- see
    // p29_density_rings's own module doc and PATTERN_ORDERING_AUDIT.md.
    // It needs nothing but the RAW site parcel `baseline` already has, and
    // only attaches a real DensityField to `pattern_fields`; it doesn't
    // touch any parcel. Not fatal if it fails (a degenerate parcel
    // polygon): P37 below tolerates a missing field exactly like a
    // pipeline that never ran P29 at all.
    let mut nbhd = baseline.clone();
    if let Ok(sub29) = P29DensityRings.apply(&nbhd, parcel_id, &site_p29_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub29);
        trace.push(P29DensityRings.name());
    }

    // Local pattern G4, from Ghent: the parks go down first, and the blocks are
    // laid out to face them. Not fatal on a site too small for one.
    if let Ok(g4) = G4ALongPark.apply(&nbhd, parcel_id, &site_g4_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &g4);
        trace.push(G4ALongPark.name());
    }

    let sub37 = P37HouseCluster.apply(&nbhd, parcel_id, p37_params, seed).unwrap();
    nbhd = apply_subdivision(&nbhd, &sub37);
    trace.push(P37HouseCluster.name());

    let sub52 = PathNetwork.apply(&nbhd, "*", &site_p52_params(p37_params), seed).unwrap();
    nbhd = apply_subdivision(&nbhd, &sub52);
    trace.push(PathNetwork.name());

    // P53 Main Gateways (once, site-scale): marks the site's own real
    // perimeter boundary (just populated above) with a real Gateway node
    // at its nearest crossing street endpoint, if one exists within the
    // real threshold. Not fatal if it fails (no street endpoint close
    // enough to any boundary) -- see p53_main_gateways.rs's own module doc.
    if let Ok(sub53) = P53MainGateways.apply(&nbhd, "*", &P53Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub53);
        trace.push(P53MainGateways.name());
    }

    // P61 Small Public Squares (once, site-scale): a chain of squares along the
    // walking streets, each made by setting one block back. Before P95, which
    // builds on what's left of the block.
    if let Ok(sub61) = P61SmallPublicSquares.apply(&nbhd, "*", &site_p61_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub61);
        trace.push(P61SmallPublicSquares.name());
    }

    let block_ids: Vec<String> = nbhd.select_ids(&Scope::Block);
    // "Did this stage run at all", as `LANGUAGE` models it: one block too small to
    // build on doesn't change that.
    let p95_ran = std::cell::Cell::new(false);
    let (folded, _skipped) = run_per_block(&nbhd, &block_ids, seed, |state, block_id, block_seed| {
        let sub95 = P95BuildingComplex.apply(state, block_id, &site_p95_params(), block_seed);
        p95_ran.set(p95_ran.get() || sub95.is_ok());
        vec![sub95]
    });
    nbhd = folded;
    if p95_ran.get() {
        trace.push(P95BuildingComplex.name());
    }

    // P21 Four-Story Limit (once, site-scale): caps every pad's
    // field-inherited target at the ordinary ceiling -- a pure per-pad
    // read, at its own earliest position. p96_number_of_stories (below) picks
    // the very few exceptions.
    if let Ok(sub21) = P21FourStoryLimit.apply(&nbhd, "*", &site_p21_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub21);
        trace.push(P21FourStoryLimit.name());
    }

    // P108 Connected Buildings doesn't run here any more: each block is one pad now, with
    // a street all round it, so there are no pads to join. Its houses share side walls
    // from the start (G1).

    // P96 Number of Stories (once, site-scale): picks the very few pads
    // that get to exceed P21's ordinary cap, "placed with great care...
    // widely spaced" -- ranks and spaces the finished pads, after P21's cap.
    if let Ok(sub96) = P96NumberOfStories.apply(&nbhd, "*", &site_p96_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub96);
        trace.push(P96NumberOfStories.name());
    }

    if let Ok(sub107) = P107WingsOfLight.apply(&nbhd, "*", &P107Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub107);
        trace.push(P107WingsOfLight.name());
    }

    // Local pattern G1, from Ghent: cut each block into houses with their own
    // fronts, before any stage that works once per building.
    if let Ok(g1) = G1AFrontOfItsOwn.apply(&nbhd, "*", &site_g1_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &g1);
        trace.push(G1AFrontOfItsOwn.name());
    }
    // P121 Path Shape: bend the plan, and open the walking streets in the middle, by
    // moving the ground under the finished houses. Everything after this works from
    // the bent fronts.
    if let Ok(sub121) = P121PathShape.apply(&nbhd, "*", &P121Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub121);
        trace.push(P121PathShape.name());
    }
    // Local pattern G2: a wall of its own for each.
    if let Ok(g2) = G2BrickNoTwoAlike.apply(&nbhd, "*", &NoParams, seed) {
        nbhd = apply_subdivision(&nbhd, &g2);
        trace.push(G2BrickNoTwoAlike.name());
    }

    // P124 Activity Pockets (once, site-scale): bumps a real, small
    // pocket out from up to max_pockets_per_plaza buildings bordering each
    // real Plaza. Runs right after P107 (needs real final building
    // footprints AND real Plazas from P61) and strictly BEFORE P197 (so
    // wall thickness applies to the post-bump footprint), P127 (so
    // interior cells partition the post-bump footprint, not a stale
    // one), and P221 (so window/door ring_index references the final
    // outer ring). Not fatal if no building qualifies -- currently never
    // qualifies on the real eastside-baseline fixture (see
    // p124_activity_pockets's own module doc for the real measured
    // numbers), so this stage is a real no-op there today, not broken.
    // P117 Sheltering Roof (once, site-scale): assigns every real building
    // with a real height_m a real shed roof, sloped down to true north --
    // also closes P162 North Face's own specifically-north claim by the
    // same geometry. Only needs height_m (already real by this point via
    // P96/P107's own fallback), not footprint or wall thickness -- no real
    // dependency on P124/P127/P197 either direction (PATTERN_ORDERING_
    // AUDIT.md §4.3/§4.4: a free reorder), so placed here, ahead of P124,
    // to match Alexander's own ascending numbering (117 < 124) at zero
    // cost. See p117_sheltering_roof's own module doc for what it does
    // and deliberately doesn't claim.
    if let Ok(sub117) = P117ShelteringRoof.apply(&nbhd, "*", &P117Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub117);
        trace.push(P117ShelteringRoof.name());
    }
    // Local pattern G3: three stories and up, a flat roof behind a cornice.
    if let Ok(g3) = G3FlatRoofBehindACornice.apply(&nbhd, "*", &G3Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &g3);
        trace.push(G3FlatRoofBehindACornice.name());
    }

    // P118 Roof Garden (once, site-scale): overwrites the site's own
    // max_gardens tallest real buildings from P117's sloped shed roof to a
    // flat, occupiable garden roof. Used to wait for P221 purely for real
    // Building.floors -- P107 now derives floors itself (PATTERN_ORDERING_
    // AUDIT.md §4.7), so this runs right after P117 to match Alexander's
    // own ascending numbering (117 < 118) at zero real cost: P118 only
    // touches `roof`, never footprint/cells/openings. A real bonus, not
    // just neutral -- p116_cascade_of_roofs (below) now sees each
    // building's FINAL roof (already flat where P118 applied) instead of
    // building degenerate cascade segments from a shed roof P118 was about
    // to overwrite anyway. Not fatal if no building qualifies.
    if let Ok(sub118) = P118RoofGarden.apply(&nbhd, "*", &P118Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub118);
        trace.push(P118RoofGarden.name());
    }

    if let Ok(sub124) = P124ActivityPockets.apply(&nbhd, "*", &P124Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub124);
        trace.push(P124ActivityPockets.name());
    }

    // P119 Arcades / P166 Gallery Surround (once, site-scale): places a
    // real ground-floor arcade plus upper-story galleries on each
    // building's real street/open-space-facing wall. Needs P124's FINAL
    // footprint (a real dependency -- Class C, not free) and real
    // Building.floors for P166's "every story" claim -- P107 now derives
    // floors itself (PATTERN_ORDERING_AUDIT.md §4.7), so this no longer
    // needs to wait for P221 specifically; runs right after P124, its own
    // real earliest valid position. Not fatal if no building has a real
    // facing target within threshold.
    if let Ok(sub119) = P119Arcades.apply(&nbhd, "*", &site_p119_params(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub119);
        trace.push(P119Arcades.name());
    }

    // P127 Intimacy Gradient (once, site-scale): partitions every
    // building's ground floor into a depth-ordered cell sequence. No real
    // dependency on P197 either direction (PATTERN_ORDERING_AUDIT.md
    // §4.4: a free reorder) -- placed here, ahead of P197, to match
    // Alexander's own ascending numbering (127 < 197) at zero cost. Still
    // needs P107's final footprint, which P124 (just above) may have
    // bumped -- P124 itself already requires running before P127 (see its
    // own module doc), so this ordering is unaffected.
    if let Ok(sub127) = P127IntimacyGradient.apply(&nbhd, "*", &P127Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub127);
        trace.push(P127IntimacyGradient.name());
    }

    // P197 Thick Walls (once, site-scale): assigns every real building a
    // real wall_thickness_m, capped relative to its own footprint. Runs
    // after P107, P124, and P117, so a bumped, roofed building's final
    // footprint is what gets a thickness -- every downstream stage
    // clones-and-mutates from here, so the field survives to the end of
    // the pipeline untouched. See p197_thick_walls's own module doc.
    if let Ok(sub197) = P197ThickWalls.apply(&nbhd, "*", &P197Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub197);
        trace.push(P197ThickWalls.name());
    }

    if let Ok(sub116) = P116CascadeOfRoofs.apply(&nbhd, "*", &P116Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub116);
        trace.push(P116CascadeOfRoofs.name());
    }

    // P129 Common Areas at the Heart (once, site-scale): marks which of
    // P127's cells is nearest the plan's center of gravity. No real
    // dependency on P130 either direction (PATTERN_ORDERING_AUDIT.md
    // §4.6 -- P130 never changes cell geometry or count, so nothing about
    // this operator's own center-of-gravity computation depends on
    // whether the entrance cell has been relabeled yet) -- placed here,
    // ahead of P130, to match BOTH Alexander's own ascending numbering
    // (129 < 130) AND his own cited textual sequence (127 -> 128 -> 129 ->
    // 130 -> 131...) at zero cost.
    if let Ok(sub129) = P129CommonAreasAtTheHeart.apply(&nbhd, "*", &P129Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub129);
        trace.push(P129CommonAreasAtTheHeart.name());
    }

    if let Ok(sub130) = P130EntranceRoom.apply(&nbhd, "*", &P130Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub130);
        trace.push(P130EntranceRoom.name());
    }

    if let Ok(sub131) = P131TheFlowThroughRooms.apply(&nbhd, "*", &P131Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub131);
        trace.push(P131TheFlowThroughRooms.name());
    }

    // P133 Staircase as a Stage (once, site-scale): carves a real
    // stair-core strip out of the common-area cell of every multi-story
    // building, open to the room it interrupts. Needs P131's connects_to
    // graph, P129's is_common flag, and real Building.floors -- all three
    // are real by this point (P107 now derives floors itself; PATTERN_
    // ORDERING_AUDIT.md §4.7), so this runs right after P131, Alexander's
    // own exact canonical position (131 < 133), restoring the numbering
    // this operator's own module doc records as its original real bug
    // (running here used to leave floors at None, since only P221 derived
    // it). Doesn't read or write anything P221 touches (openings) -- real,
    // independent geometry (interior stair core vs exterior wall
    // punches), confirmed by reading p221's own code: it never reads
    // interior_cells.
    if let Ok(sub133) = P133StaircaseAsAStage.apply(&nbhd, "*", &P133Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub133);
        trace.push(P133StaircaseAsAStage.name());
    }

    if let Ok(sub221) = P221NaturalDoorsAndWindows.apply(&nbhd, "*", &P221Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub221);
        trace.push(P221NaturalDoorsAndWindows.name());
    }

    // P192 Windows Overlooking Life (once, site-scale): relocates a real
    // ground-floor window P221 just placed if it fails a real proximity
    // check. Needs P221's real openings. See pipeline.rs's own step 23 doc.
    if let Ok(sub192) = P192WindowsOverlookingLife.apply(&nbhd, "*", &P192Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub192);
        trace.push(P192WindowsOverlookingLife.name());
    }

    // P164 Street Windows (once, site-scale): adds a real window to a
    // street-adjacent building P221/P192 left blind. See pipeline.rs's
    // own step 24 doc.
    if let Ok(sub164) = P164StreetWindows.apply(&nbhd, "*", &P164Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub164);
        trace.push(P164StreetWindows.name());
    }

    // P165 Opening to the Street (once, site-scale): adds real windows
    // along a building's own door wall until opening coverage meets
    // target. See pipeline.rs's own step 25 doc.
    if let Ok(sub165) = P165OpeningToTheStreet.apply(&nbhd, "*", &P165Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub165);
        trace.push(P165OpeningToTheStreet.name());
    }

    // P100 Pedestrian Street (once, site-scale): adds a real door to a
    // doorless building near a Pedestrian street until entrance density
    // meets target. See pipeline.rs's own step 26 doc (including the real
    // P110 Main Entrance tension this creates).
    if let Ok(sub100) = P100PedestrianStreet.apply(&nbhd, "*", &P100Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub100);
        trace.push(P100PedestrianStreet.name());
    }

    // P110 Main Entrance (once, site-scale): relocates a building's first
    // qualifying door to the outer-ring edge closest to a real street, when
    // it's currently farther than visible_threshold_m from any. Runs after
    // P100 so a building P100 just gave its first door to is already in its
    // final door-count state. See pipeline.rs's own step 27 doc.
    if let Ok(sub110) = P110MainEntrance.apply(&nbhd, "*", &P110Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub110);
        trace.push(P110MainEntrance.name());
    }

    // P102 Family of Entrances (once, site-scale): nudges outlier door
    // widths into a tolerance band around the neighborhood mean. Runs right
    // after P110 so the mean is computed against final entrance positions,
    // not stale ones. See pipeline.rs's own step 28 doc.
    if let Ok(sub102) = P102FamilyOfEntrances.apply(&nbhd, "*", &P102Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub102);
        trace.push(P102FamilyOfEntrances.name());
    }

    // P160 Building Edge (once, site-scale): places a real wall niche
    // flanking every real door P221 already placed. Needs real Opening
    // data, so runs after P221. Not fatal if no door has room for one.
    if let Ok(sub160) = P160BuildingEdge.apply(&nbhd, "*", &P160Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub160);
        trace.push(P160BuildingEdge.name());
    }

    // P34 Interchange (once, site-scale): a light rail line onto the site and
    // its station as a center, with a square and a path to the streets. Before
    // P87, so the walls facing the station square get shops. See step 29a.
    if let Ok(sub34) = P34Interchange.apply(&nbhd, "*", &P34Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub34);
        trace.push(P34Interchange.name());
    }

    // P87 Individually Owned Shops (once, site-scale): every ground floor
    // that faces a street or square divided into ~5 m shop fronts, each with
    // its own ShopDoor. See step 29a.
    if let Ok(sub87) = P87IndividuallyOwnedShops.apply(&nbhd, "*", &P87Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub87);
        trace.push(P87IndividuallyOwnedShops.name());
    }

    // P9 Scattered Work (once, site-scale): every floor gets a use, work
    // scattered through the homes. See step 29c.
    if let Ok(sub9) = P9ScatteredWork.apply(&nbhd, "*", &P9Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub9);
        trace.push(P9ScatteredWork.name());
    }

    // P161 Sunny Place (once, site-scale): adds a small real south-facing
    // open space next to a building that lacks one. Runs LAST -- see
    // pipeline.rs's own step 28 doc for why (and the real P60 Accessible
    // Green cross-pattern regression this creates).
    if let Ok(sub161) = P161SunnyPlace.apply(&nbhd, "*", &P161Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub161);
        trace.push(P161SunnyPlace.name());
    }

    // P126 Something Roughly in the Middle (once, site-scale): places a
    // generic Civic activity marker, jittered off-center, near any real
    // Plaza that doesn't already have a real ActivityNode nearby. Runs
    // LAST so it sees the final, complete set of Plazas and ActivityNodes
    // from every earlier stage. See pipeline.rs's own step 31 doc.
    if let Ok(sub126) = P126SomethingRoughlyInTheMiddle.apply(&nbhd, "*", &P126Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub126);
        trace.push(P126SomethingRoughlyInTheMiddle.name());
    }

    // P172 Garden Growing Wild, then P171 Tree Places (once each,
    // site-scale): the site's ground grows as meadow, then trees are
    // planted on it. After everything else, so no earlier stage counts the
    // meadow as open space or has to step around a tree. See steps 32-33.
    if let Ok(sub172) = P172GardenGrowingWild.apply(&nbhd, "*", &P172Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub172);
        trace.push(P172GardenGrowingWild.name());
    }
    // P64 Pools and Streams: ponds, marsh and bald cypress where the meadow
    // has room, before P171 plants around them. See p64_pools_and_streams.
    if let Ok(sub64) = P64PoolsAndStreams.apply(&nbhd, "*", &P64Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub64);
        trace.push(P64PoolsAndStreams.name());
    }
    if let Ok(sub171) = P171TreePlaces.apply(&nbhd, "*", &P171Params::defaults(), seed) {
        nbhd = apply_subdivision(&nbhd, &sub171);
        trace.push(P171TreePlaces.name());
    }
    // Local pattern G5: a species for each of them.
    if let Ok(g5) = G5ATreeForItsPlace.apply(&nbhd, "*", &NoParams, seed) {
        nbhd = apply_subdivision(&nbhd, &g5);
        trace.push(G5ATreeForItsPlace.name());
    }

    (nbhd, trace)
}
