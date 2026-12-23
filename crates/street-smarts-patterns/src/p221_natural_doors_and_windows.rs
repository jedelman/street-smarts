//! P221 Natural Doors and Windows — place real window and door openings on
//! every building's exterior walls, sized per room-width bay, shrinking
//! floor by floor going up.
//!
//! From Alexander, *A Pattern Language*, Pattern 221:
//! > Make a rule of thumb to avoid standard, ready-made windows and doors...
//! > place them according to the [needs of light and view from] the room
//! > and the building... make each window a different size, according to
//! > its place... the windows on the upper floors [get] smaller than those
//! > below, because the rooms get smaller, there is more daylight up
//! > there, and people need more enclosure the higher up they are.
//!
//! # Where this sits in the pattern graph
//! Fetched and confirmed against `patternlanguage.com/apl/aplsample` (not
//! the copyrighted full-text PDF -- see README's Reference section for that
//! link, kept as a citation only, never committed as a file):
//! - **P159 Light on Two Sides of Every Room** explicitly names itself as
//!   completing **P107 Wings of Light** (already built in this crate) and
//!   in turn calls for this pattern (P221) among others. `street-smarts-
//!   opinions::pattern::p159_light_on_two_sides` scores whether the result
//!   this operator produces actually achieves two-sided light -- P159 is a
//!   criterion Alexander states, not a shape rule, so it lives in the
//!   opinion/chorus architecture rather than here.
//! - P221 itself calls for three child patterns that would refine the
//!   opening's own geometry: **P222 Low Sill**, **P223 Deep Reveals**,
//!   **P239 Small Panes**. Their sample pages 404 on patternlanguage.com's
//!   free excerpt set, and the Cornell PDF mirror is too large to fetch
//!   directly -- their *names/numbers* are corroborated from two
//!   independent verified pages (P221's own "smaller patterns" list AND
//!   cross-referenced from P159's), but their exact prescribed dimensions
//!   are NOT verified. `sill_frac`/`window_width_ratio` below are
//!   reasonable placeholder geometry, not sourced numbers -- named honestly
//!   rather than hidden, same convention as every other operator's caveats
//!   in this crate.
//! - **P192 Windows Overlooking Life** is named in both P221's and P159's
//!   own reference lists (independently corroborated) and is used here,
//!   by title only, as the reasoning behind orienting the ground-floor
//!   door toward the nearest street/open space rather than picking a wall
//!   arbitrarily. Its own text is unverified; nothing beyond the
//!   self-evident title ("face activity, not a blank wall") is claimed.
//!
//! # What this operator does
//! Runs once, site-scale (`parcel_id == "*"`), over every `Building` already
//! on the neighborhood -- the first operator in this crate that primarily
//! targets `nbhd.buildings` rather than `Parcel`s, since window/door
//! placement is downstream of a real footprint+height, both of which only
//! exist once `p107_wings_of_light` (or the older `building_shape` stub)
//! has run. For each building:
//! - `floors` is read directly from `b.floors` if `p107_wings_of_light`
//!   already set it (see that operator's own "v0.3" module doc -- it
//!   derives floors from the SAME height_m/floor_to_floor_m it just used,
//!   right when height_m becomes real, closing a real ordering bug
//!   PATTERN_ORDERING_AUDIT.md §4.7 names). Falls back to `round(height_m /
//!   floor_to_floor_m)` -- this operator's own `floor_to_floor_m` param --
//!   only for a building that didn't come through P107 (e.g. a standalone
//!   test fixture), so this operator stays usable on its own.
//! - Walks the outer wall ring, and the courtyard ring too for buildings
//!   P107 shaped as `p107_courtyard_v01` -- courtyard-facing walls get
//!   windows exactly like street-facing ones, since a courtyard building's
//!   inner wall is real daylight, not decoration. `courtyard_door_target`
//!   real doors (default 3, P115 Courtyards Which Live) open onto the
//!   courtyard too, spread around it by angle -- see the "v0.3" module doc
//!   section below.
//! - Divides each wall segment long enough (`min_wall_segment_m`) into
//!   `room_width_m`-wide bays and places one `Window` opening per bay per
//!   floor, shrinking width and height by `size_falloff_per_floor` per
//!   floor above ground -- the one prescriptive P221 rule verified above.
//! - Places one `Door` opening on the ground floor of whichever wall
//!   segment's outward normal points most directly at the nearest point on
//!   `nbhd.streets`/`nbhd.open_space` (the P192-inspired heuristic).
//!
//! # What this operator deliberately does NOT do
//! - No randomness anywhere (`seed` is accepted, per the `PatternOperator`
//!   trait, but ignored -- every opening's position is a deterministic
//!   function of wall geometry, floor count, and proximity to the public
//!   realm). This is a deliberate departure from every other operator in
//!   this crate, most of which use `Prng` for jitter -- there's nothing
//!   here Alexander's own rule leaves to chance.
//! - No real room layout. A "bay" is a geometric subdivision of the
//!   exterior wall by an assumed `room_width_m`, not an actual interior
//!   partition -- there is no partition data anywhere in this pipeline.
//! - No P222/P223/P239 detail (sill depth, reveal, pane subdivision) beyond
//!   a flat sill/head height -- see the graph note above.
//! - Doesn't suppress openings on walls that happen to sit close to a
//!   DIFFERENT, unmerged building (only `p108_connected_buildings` merges
//!   are treated as party walls, by construction, since a merged building's
//!   polygon has no boundary where the party wall was). Two separate
//!   buildings standing close but not merged can each get windows facing
//!   the gap between them.
//!
//! # v0.2: four real extensions, closing P102/P164/P165/P192's own gaps
//!
//! `PHASE5_PATTERN_COVERAGE.md`'s own §D grouped these four patterns as
//! real candidates for this exact operator, since it already computes the
//! per-wall facing geometry each one needs:
//!
//! - **P192 Windows Overlooking Life**: every wall edge's own facing score
//!   toward `nearest_public_realm_point` (the same target door placement
//!   already uses) is now computed, not just the single best edge. A wall
//!   that genuinely faces real life (any street or resolved open space)
//!   within `life_facing_threshold_m` gets its window width boosted by
//!   `life_window_boost` -- the same P192-inspired reasoning door placement
//!   already uses, extended to windows specifically, per the doc's own
//!   suggested extension.
//! - **P164 Street Windows**: a stricter, additional target -- nearest
//!   point on a Local/Pedestrian-classified street centerline only (real
//!   text: "busy streets"). A wall facing THIS target within threshold
//!   gets the larger `street_window_boost` instead (the two boosts don't
//!   stack -- whichever applies, the larger wins).
//! - **P165 Opening to the Street**: when the chosen door edge was picked
//!   BY REAL FACING (a real street/open-space target existed and this
//!   edge pointed at it), the ground-floor opening widens toward
//!   `street_opening_width_frac` of its bay instead of staying a plain
//!   `door_width_m` door -- "the wall opens fully onto the street," not
//!   just a doorway, but only where there's a real street/open space to
//!   open onto (the no-target fallback keeps an ordinary door). A house in
//!   a row (local pattern G1) keeps an ordinary front door too: the shops
//!   either side of it (P87) are what opens its ground floor to the street.
//! - **P102 Family of Entrances**: buildings large enough to plausibly
//!   need more than one entrance -- `p108_connected_buildings`-merged
//!   courtyard buildings, or any building whose outer perimeter clears
//!   `multi_entrance_perimeter_m` -- get a SECOND door, placed on the
//!   next-best distinct qualifying wall edge. Cannot check "mutually
//!   visible" at all -- no line-of-sight/occlusion model exists in this
//!   pipeline to verify one door can actually be seen from the other.
//!
//! # v0.3: real courtyard doors, closing P115's own real gap
//!
//! Every courtyard's hole ring used to be shaped with an empty door-edge
//! list (`place_wall_openings(&hole_local, true, &[], ...)`) -- every bay
//! got a window, never a door, on every real courtyard this pipeline ever
//! produced. `street-smarts-opinions::p115_courtyards_which_live` named
//! this exactly (its own module doc: "literally zero doors opening onto
//! it -- exactly the opposite of Alexander's 'two or three doors'
//! requirement"). `choose_courtyard_door_edges` (below) now picks
//! `courtyard_door_target` (default 3, matching that opinion's own
//! `TARGET_DOORS`) real doors, spread around the hole ring by angle from
//! its own centroid rather than clustered on one wall -- Alexander's own
//! text ties the door count directly to "the natural paths which connect
//! these doors pass across the courtyard," which only means something
//! real if the doors sit on genuinely different sides for a path to cross
//! between. Doesn't check that those paths actually get built (no
//! path-routing-through-interior-space data exists in this schema, same
//! honest limit P115's own opinion names) or add the roofed veranda/porch
//! half of the pattern (no such structure exists anywhere in this schema).

use crate::orientation::nearest_public_realm_point;
use crate::parameters::{ParamSpec, Parameters};
use crate::planar::{centroid, lnglat_to_local, ring_to_local, Pt2};
use street_smarts_core::geometry::{haversine_m, LngLat};
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::components::BuildingTypology;
use street_smarts_core::nir::{Building, Neighborhood, Opening, OpeningKind};
use street_smarts_core::opinion::SourceCitation;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct P221Params {
    /// Assumed room width -- how far apart window bays are spaced along a
    /// wall. Same category of placeholder as P107's `max_wing_width_m`:
    /// plausible, not derived from any real room program.
    pub room_width_m: f64,
    /// Fraction of a bay's width the window itself occupies.
    pub window_width_ratio: f64,
    /// Fraction of `floor_to_floor_m` up from this floor's base where the
    /// window sill sits.
    pub window_sill_frac: f64,
    /// Fraction of `floor_to_floor_m` up from this floor's base where the
    /// window head sits.
    pub window_head_frac: f64,
    /// Multiplicative shrink applied to window width AND height per floor
    /// above ground -- P221's own verified rule ("windows on the upper
    /// floors smaller than those below").
    pub size_falloff_per_floor: f64,
    /// Floor-to-floor height. Should match `p107_wings_of_light`'s own
    /// parameter of the same name for a building's `floors` count to be
    /// consistent with the height P107 actually built.
    pub floor_to_floor_m: f64,
    /// Ground-floor door width.
    pub door_width_m: f64,
    /// Ground-floor door head height (door sill is always 0 -- a door has
    /// no sill above the floor by definition).
    pub door_head_height_m: f64,
    /// Don't bother placing openings on a wall segment shorter than this --
    /// not enough room for even one bay.
    pub min_wall_segment_m: f64,
    /// Multiplicative boost to window_width_ratio on a wall that genuinely
    /// faces real life (any street or resolved open space) within
    /// `life_facing_threshold_m` -- P192 Windows Overlooking Life.
    pub life_window_boost: f64,
    /// Larger multiplicative boost (overrides `life_window_boost` when it
    /// applies) on a wall facing a Local/Pedestrian-classified street
    /// specifically -- P164 Street Windows' "busy streets."
    pub street_window_boost: f64,
    /// Distance, in metres, within which a wall's facing target must sit
    /// for the P192/P164 window boosts to apply.
    pub life_facing_threshold_m: f64,
    /// Fraction of its own bay width a ground-floor door widens to when
    /// its wall was chosen BY REAL FACING toward a street/open-space
    /// target -- P165 Opening to the Street ("opens fully onto the
    /// street"). Only applies when a real target exists; the no-target
    /// fallback keeps an ordinary `door_width_m` door.
    pub street_opening_width_frac: f64,
    /// Outer-perimeter threshold above which a building gets a second
    /// entrance even if it isn't a P108-merged courtyard -- P102 Family
    /// of Entrances' "buildings large enough to need more than one door."
    pub multi_entrance_perimeter_m: f64,
    /// Target number of real doors opening onto a courtyard building's
    /// hole ring -- P115 Courtyards Which Live's own literal "at least
    /// two or three doors open from the building into it." Spread around
    /// the ring by angle (see `choose_courtyard_door_edges`), not all on
    /// one wall, so the doors' own natural paths have a real courtyard to
    /// cross between them.
    pub courtyard_door_target: f64,
}

impl Parameters for P221Params {
    fn schema() -> Vec<ParamSpec> {
        vec![
            ParamSpec::float(
                "room_width_m",
                "Assumed room width -- spacing between window bays along a wall.",
                2.5, 7.0, 4.0,
            ).with_unit("m"),
            ParamSpec::float(
                "window_width_ratio",
                "Fraction of a bay's width the window itself occupies.",
                0.2, 0.9, 0.55,
            ),
            ParamSpec::float(
                "window_sill_frac",
                "Fraction of floor-to-floor height where the window sill sits.",
                0.1, 0.6, 0.35,
            ),
            ParamSpec::float(
                "window_head_frac",
                "Fraction of floor-to-floor height where the window head sits.",
                0.6, 0.98, 0.85,
            ),
            ParamSpec::float(
                "size_falloff_per_floor",
                "Multiplicative shrink of window width/height per floor above ground (P221: smaller higher up).",
                0.6, 1.0, 0.92,
            ),
            ParamSpec::float(
                "floor_to_floor_m",
                "Floor-to-floor height -- should match p107_wings_of_light's own value.",
                2.5, 5.0, 3.5,
            ).with_unit("m"),
            ParamSpec::float(
                "door_width_m",
                "Ground-floor door width.",
                0.7, 2.0, 1.0,
            ).with_unit("m"),
            ParamSpec::float(
                "door_head_height_m",
                "Ground-floor door head height.",
                1.9, 2.4, 2.1,
            ).with_unit("m"),
            ParamSpec::float(
                "min_wall_segment_m",
                "Don't place openings on a wall segment shorter than this.",
                1.0, 10.0, 2.5,
            ).with_unit("m"),
            ParamSpec::float(
                "life_window_boost",
                "Window-width multiplier on a wall facing real life (street/open space) within life_facing_threshold_m (P192).",
                1.0, 2.0, 1.25,
            ),
            ParamSpec::float(
                "street_window_boost",
                "Larger window-width multiplier on a wall facing a Local/Pedestrian street specifically (P164).",
                1.0, 2.5, 1.5,
            ),
            ParamSpec::float(
                "life_facing_threshold_m",
                "Distance within which a wall's facing target must sit for the P192/P164 window boosts to apply.",
                5.0, 60.0, 30.0,
            ).with_unit("m"),
            ParamSpec::float(
                "street_opening_width_frac",
                "Fraction of its bay a ground-floor door widens to when its wall really faces a street/open-space target (P165).",
                0.5, 0.95, 0.75,
            ),
            ParamSpec::float(
                "multi_entrance_perimeter_m",
                "Outer-perimeter threshold above which a building gets a second entrance (P102).",
                20.0, 300.0, 100.0,
            ).with_unit("m"),
            ParamSpec::float(
                "courtyard_door_target",
                "Target number of real doors opening onto a courtyard's hole ring, spread by angle (P115).",
                0.0, 5.0, 3.0,
            ).with_unit("doors"),
        ]
    }
    fn defaults() -> Self {
        Self {
            room_width_m: 4.0,
            window_width_ratio: 0.55,
            window_sill_frac: 0.35,
            window_head_frac: 0.85,
            size_falloff_per_floor: 0.92,
            floor_to_floor_m: 3.5,
            door_width_m: 1.0,
            door_head_height_m: 2.1,
            min_wall_segment_m: 2.5,
            life_window_boost: 1.25,
            street_window_boost: 1.5,
            life_facing_threshold_m: 30.0,
            street_opening_width_frac: 0.75,
            multi_entrance_perimeter_m: 100.0,
            courtyard_door_target: 3.0,
        }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![
            self.room_width_m,
            self.window_width_ratio,
            self.window_sill_frac,
            self.window_head_frac,
            self.size_falloff_per_floor,
            self.floor_to_floor_m,
            self.door_width_m,
            self.door_head_height_m,
            self.min_wall_segment_m,
            self.life_window_boost,
            self.street_window_boost,
            self.life_facing_threshold_m,
            self.street_opening_width_frac,
            self.multi_entrance_perimeter_m,
            self.courtyard_door_target,
        ]
    }
    fn from_vector(v: &[f64]) -> Self {
        let schema = Self::schema();
        let mut p = Self::defaults();
        if let (Some(s), Some(x)) = (schema.get(0), v.get(0)) { p.room_width_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(1), v.get(1)) { p.window_width_ratio = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(2), v.get(2)) { p.window_sill_frac = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(3), v.get(3)) { p.window_head_frac = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(4), v.get(4)) { p.size_falloff_per_floor = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(5), v.get(5)) { p.floor_to_floor_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(6), v.get(6)) { p.door_width_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(7), v.get(7)) { p.door_head_height_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(8), v.get(8)) { p.min_wall_segment_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(9), v.get(9)) { p.life_window_boost = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(10), v.get(10)) { p.street_window_boost = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(11), v.get(11)) { p.life_facing_threshold_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(12), v.get(12)) { p.street_opening_width_frac = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(13), v.get(13)) { p.multi_entrance_perimeter_m = s.clamp(*x); }
        if let (Some(s), Some(x)) = (schema.get(14), v.get(14)) { p.courtyard_door_target = s.clamp(*x); }
        p
    }
}

pub struct P221NaturalDoorsAndWindows;

impl PatternOperator for P221NaturalDoorsAndWindows {
    type Params = P221Params;

    fn name(&self) -> &'static str { "p221_natural_doors_and_windows" }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p221".into(),
            display: "Alexander et al., A Pattern Language, Pattern 221 (Natural Doors and Windows)".into(),
            url: Some("https://patternlanguage.com/apl/aplsample/apl221/apl221.htm".into()),
        }
    }
    fn description(&self) -> &'static str {
        "Place window and door openings on every building's exterior walls, sized per room-width bay, shrinking floor by floor going up."
    }

    /// `parcel_id` must be `"*"` -- this operator places openings on every
    /// building in one pass; it doesn't target parcels at all.
    fn apply(
        &self,
        nbhd: &Neighborhood,
        parcel_id: &str,
        params: &Self::Params,
        _seed: u64,
    ) -> Result<Subdivision, String> {
        if parcel_id != "*" {
            return Err("p221_natural_doors_and_windows only supports parcel_id \"*\" -- it places openings on every building in one pass.".into());
        }
        if nbhd.buildings.is_empty() {
            return Err("p221_natural_doors_and_windows: no buildings found -- run p107_wings_of_light (or building_shape) first.".into());
        }

        let mut new_buildings: Vec<Building> = Vec::new();
        let mut replaced: Vec<String> = Vec::new();
        let mut steps: Vec<String> = Vec::new();
        let mut n_shaped = 0;
        let mut n_skipped = 0;
        let mut total_windows = 0usize;
        let mut total_doors = 0usize;

        for b in &nbhd.buildings {
            if b.polygon.outer.len() < 3 {
                n_skipped += 1;
                continue;
            }
            // Prefer the real floors P107 already derived (from the SAME
            // height_m/floor_to_floor_m relationship, at the moment
            // height_m became real) over recomputing it here from this
            // operator's own, separately-configurable floor_to_floor_m --
            // see this file's own module doc and p107_wings_of_light's
            // "v0.3" section. Fallback only for a building that didn't
            // come through P107.
            let floors = b.floors.unwrap_or_else(|| {
                ((b.height_m.unwrap_or(params.floor_to_floor_m)) / params.floor_to_floor_m)
                    .round()
                    .max(1.0) as u32
            });

            let origin = b.polygon.centroid();
            let outer_local = ring_to_local(&b.polygon.outer, &origin);
            if outer_local.len() < 3 {
                n_skipped += 1;
                continue;
            }

            let target = nearest_public_realm_point(nbhd, b);
            let target_local = target.map(|t| lnglat_to_local(&t, &origin));
            let walkable_target = nearest_walkable_street_point(nbhd, b);
            let walkable_target_local = walkable_target.map(|t| lnglat_to_local(&t, &origin));
            let (door_edge, door_by_facing) = match &b.row {
                // A house in a row was given its front when it was cut.
                Some(row) => (Some(row.front), true),
                None => choose_door_wall(&outer_local, target_local, params.min_wall_segment_m, None),
            };

            // P102 Family of Entrances: a P108-merged courtyard, or any
            // building whose outer perimeter clears multi_entrance_perimeter_m,
            // is large enough to plausibly need more than one entrance --
            // place a second door on the next-best distinct qualifying edge.
            // Cannot check "mutually visible" -- no line-of-sight model exists.
            let wants_second_entrance = BuildingTypology::label_is_courtyard(b.typology.as_deref())
                || ring_perimeter_m(&outer_local) >= params.multi_entrance_perimeter_m;
            let second_door = if let Some(row) = &b.row {
                // Its second door is the back one, onto the court.
                let len = |i: usize| outer_local[i].dist(outer_local[(i + 1) % outer_local.len()]);
                row.court_walls.iter().copied()
                    .filter(|i| *i < outer_local.len() && len(*i) >= params.min_wall_segment_m)
                    .max_by(|x, y| len(*x).total_cmp(&len(*y)))
                    .map(|i| (Some(i), false))
            } else if wants_second_entrance {
                door_edge.map(|first| choose_door_wall(&outer_local, target_local, params.min_wall_segment_m, Some(first)))
            } else {
                None
            };

            let mut door_edges: Vec<(usize, bool)> = Vec::new();
            if let Some(e) = door_edge {
                // A house in a row has shops beside its door to open its ground floor.
                door_edges.push((e, door_by_facing && b.row.is_none()));
            }
            if let Some((Some(e), by_facing)) = second_door {
                door_edges.push((e, by_facing));
            }

            let mut openings: Vec<Opening> = Vec::new();
            place_wall_openings(&outer_local, false, &door_edges, target_local, walkable_target_local, floors, params, &mut openings);
            // Nothing opens through a wall shared with the house next door.
            openings.retain(|o| !b.is_party_wall(o.ring_index));

            if BuildingTypology::label_is_courtyard(b.typology.as_deref()) {
                if let Some(part) = b.polygon.parts_view().first() {
                    if let Some(hole) = part.holes.first() {
                        let hole_local = ring_to_local(hole, &origin);
                        if hole_local.len() >= 3 {
                            // P115 Courtyards Which Live: real doors opening onto
                            // the courtyard, spread around it by angle -- not the
                            // empty door_edges this used to pass (see this file's
                            // own "v0.3" module doc for the real gap that closed).
                            let courtyard_doors: Vec<(usize, bool)> = choose_courtyard_door_edges(
                                &hole_local,
                                params.courtyard_door_target.round().max(0.0) as usize,
                                params.min_wall_segment_m,
                            )
                                .into_iter()
                                .map(|i| (i, false))
                                .collect();
                            place_wall_openings(&hole_local, true, &courtyard_doors, target_local, walkable_target_local, floors, params, &mut openings);
                        }
                    }
                }
            }

            if openings.is_empty() {
                n_skipped += 1;
                continue;
            }
            for o in &openings {
                match o.kind {
                    OpeningKind::Window => total_windows += 1,
                    OpeningKind::Door | OpeningKind::ShopDoor => total_doors += 1,
                }
            }

            let mut updated = b.clone();
            updated.floors = Some(floors);
            updated.openings = openings;
            new_buildings.push(updated);
            replaced.push(b.id.clone());
            n_shaped += 1;
        }

        if n_shaped == 0 {
            return Err(format!(
                "p221_natural_doors_and_windows: 0 of {} building(s) had a wall long enough for an opening (min_wall_segment_m = {:.1}m).",
                nbhd.buildings.len(), params.min_wall_segment_m
            ));
        }

        steps.push(format!(
            "Placed {} window(s) and {} door(s) across {} building(s); skipped {} (degenerate footprint or no wall >= {:.1}m).",
            total_windows, total_doors, n_shaped, n_skipped, params.min_wall_segment_m
        ));

        let trace = SubdivisionTrace {
            operator_name: "p221_natural_doors_and_windows".into(),
            operator_source: self.source(),
            headline: format!(
                "Placed real window/door openings on {} building(s): {} windows, {} doors.",
                n_shaped, total_windows, total_doors
            ),
            steps,
            caveats: vec![
                "room_width_m (the window-bay spacing) is a plausible placeholder, not derived \
                 from any real room program -- same category of assumption as P107's \
                 max_wing_width_m.".into(),
                "P222 Low Sill / P223 Deep Reveals / P239 Small Panes -- the child patterns P221 \
                 itself calls for -- are named here but their exact prescribed dimensions are \
                 unverified (404 on patternlanguage.com's free excerpt set; the Cornell PDF \
                 mirror is too large to fetch and isn't committed to this repo for copyright \
                 reasons -- see README). sill/head fractions here are reasonable stand-ins, not \
                 sourced numbers.".into(),
                "Door-wall selection (nearest street/open-space point) is a heuristic inspired by \
                 P192 Windows Overlooking Life's title, not a verified implementation of that \
                 pattern's actual text.".into(),
                "Doesn't suppress openings facing a DIFFERENT, unmerged nearby building -- only \
                 walls shared inside one block (g01_a_front_of_its_own's party walls) are kept blind. Two close but \
                 separately-shaped buildings can each get windows facing the gap between them."
                    .into(),
                "No real room layout anywhere in this pipeline -- a 'bay' is a geometric \
                 subdivision of the exterior wall by room_width_m, not an actual interior \
                 partition.".into(),
                "P102's second entrance is placed on the next-best facing/length edge with no \
                 check that it's actually visible from the first -- no line-of-sight/occlusion \
                 model exists in this pipeline to verify 'mutually visible.'".into(),
                "P164's 'busy street' collapses to Street.classification's Local/Pedestrian values \
                 -- no traffic volume or pedestrian-count concept exists to distinguish a \
                 genuinely busy street from a quiet one of the same classification.".into(),
                "P165's widened door is still an ordinary Door opening (not a new opening type) --\
                 just wider when it's chosen by real facing toward a street/open-space target, not \
                 a literal full-wall-height storefront.".into(),
                "Courtyard doors (P115) are spread by angle around the hole ring, but nothing \
                 checks that the paths connecting them actually cross the courtyard, or adds the \
                 roofed veranda/porch Alexander's own text also calls for -- neither has any data \
                 to check against in this schema.".into(),
            ],
            seed: _seed,
            params: params.as_map(),
        };

        Ok(Subdivision {
            new_parcels: vec![],
            new_open_space: vec![],
            new_buildings,
            new_streets: vec![],
            new_activity_nodes: vec![],
            new_boundaries: vec![],
            replaced_parcel_ids: vec![],
            replaced_open_space_ids: vec![],
            replaced_building_ids: replaced,
            entity_provenance: std::collections::BTreeMap::new(),
            trace,
            new_fields: vec![],
            new_trees: vec![],
            new_ground_cover: vec![],
            new_transit: vec![],
        })
    }
}

/// Nearest point on a Local- or Pedestrian-classified street's centerline
/// only -- the stricter "busy street" target P164 Street Windows needs,
/// narrower than `nearest_public_realm_point`'s any-street-or-open-space
/// reasoning.
fn nearest_walkable_street_point(nbhd: &Neighborhood, b: &Building) -> Option<LngLat> {
    let bc = b.polygon.centroid();
    let mut best: Option<(f64, LngLat)> = None;
    for s in &nbhd.streets {
        if !matches!(s.classification.as_deref(), Some("local") | Some("pedestrian")) {
            continue;
        }
        for p in &s.centerline {
            let d = haversine_m(&bc, p);
            if best.map(|(bd, _)| d < bd).unwrap_or(true) {
                best = Some((d, *p));
            }
        }
    }
    best.map(|(_, p)| p)
}

/// Sum of edge lengths around `ring`, in local metres.
fn ring_perimeter_m(ring: &[Pt2]) -> f64 {
    let n = ring.len();
    if n < 2 {
        return 0.0;
    }
    (0..n).map(|i| ring[i].dist(ring[(i + 1) % n])).sum()
}

/// A wall edge's facing score toward `target`: positive (and increasing)
/// when the edge's outward normal points at `target` and `target` is
/// close; `None` if the edge faces away, or `target` is `None`/degenerate.
/// Shared by `choose_door_wall` (pick the single best edge) and
/// `place_wall_openings` (score EVERY edge, for the P192/P164 window
/// boosts).
fn edge_facing(ring: &[Pt2], c: Pt2, i: usize, target: Pt2) -> Option<(f64, f64)> {
    let n = ring.len();
    let a = ring[i];
    let b = ring[(i + 1) % n];
    let mid = Pt2::new((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
    let edge = b.sub(a);
    let mut normal = Pt2::new(edge.y, -edge.x);
    if normal.dot(mid.sub(c)) < 0.0 {
        normal = Pt2::new(-normal.x, -normal.y);
    }
    let to_target = target.sub(mid);
    let dist = to_target.len();
    if dist < 1e-6 {
        return None;
    }
    let facing = normal.dot(to_target) / (normal.len() * dist);
    if facing > 0.0 {
        Some((facing, dist))
    } else {
        None
    }
}

/// Pick the outer-ring edge index whose outward normal points most directly
/// at `target_local`, among edges long enough to hold a door and not equal
/// to `exclude`. Falls back to the single longest qualifying edge when
/// there's no target (no streets or open space anywhere in the
/// neighborhood) or none qualifies by direction. Returns `(edge, by_facing)`
/// -- `by_facing` is true when a real target was matched (not the
/// longest-edge fallback), the signal P165 Opening to the Street uses to
/// decide whether a door widens toward the street.
fn choose_door_wall(ring: &[Pt2], target_local: Option<Pt2>, min_len: f64, exclude: Option<usize>) -> (Option<usize>, bool) {
    let n = ring.len();
    if n < 2 {
        return (None, false);
    }
    let c = centroid(ring);
    let mut best_by_len: Option<(usize, f64)> = None;
    let mut best_by_facing: Option<(usize, f64)> = None;

    for i in 0..n {
        if Some(i) == exclude {
            continue;
        }
        let a = ring[i];
        let b = ring[(i + 1) % n];
        let len = a.dist(b);
        if len < min_len {
            continue;
        }
        if best_by_len.map(|(_, bl)| len > bl).unwrap_or(true) {
            best_by_len = Some((i, len));
        }
        if let Some(target) = target_local {
            if let Some((facing, dist)) = edge_facing(ring, c, i, target) {
                let score = facing / dist.max(1.0); // prefer close AND facing
                if best_by_facing.map(|(_, bs)| score > bs).unwrap_or(true) {
                    best_by_facing = Some((i, score));
                }
            }
        }
    }

    match best_by_facing {
        Some((i, _)) => (Some(i), true),
        None => (best_by_len.map(|(i, _)| i), false),
    }
}

/// Pick up to `target` edges of a courtyard's hole `ring`, spread around it
/// by angle from the ring's own centroid rather than clustered on one wall
/// -- P115 Courtyards Which Live's "at least two or three doors... and the
/// natural paths which connect these doors pass across the courtyard" only
/// means something real if the doors sit on genuinely different sides.
/// Divides the full circle into `target` angular sectors and picks the
/// longest qualifying (>= `min_len`) edge in each; a sector with no
/// qualifying edge (an irregular hole with fewer real long sides than
/// `target`) is filled afterward from whatever longest candidates are left,
/// so a real hole still gets as close to `target` doors as its own edge
/// count allows, rather than silently under-placing.
fn choose_courtyard_door_edges(ring: &[Pt2], target: usize, min_len: f64) -> Vec<usize> {
    let n = ring.len();
    if n < 2 || target == 0 {
        return vec![];
    }
    let c = centroid(ring);
    let candidates: Vec<(usize, f64, f64)> = (0..n)
        .filter_map(|i| {
            let a = ring[i];
            let b = ring[(i + 1) % n];
            let len = a.dist(b);
            if len < min_len {
                return None;
            }
            let mid = Pt2::new((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
            let angle = (mid.y - c.y).atan2(mid.x - c.x);
            Some((i, angle, len))
        })
        .collect();
    if candidates.is_empty() {
        return vec![];
    }
    let target = target.min(candidates.len());

    let mut chosen: Vec<usize> = Vec::with_capacity(target);
    let two_pi = 2.0 * std::f64::consts::PI;
    for k in 0..target {
        let lo = -std::f64::consts::PI + k as f64 * two_pi / target as f64;
        let hi = -std::f64::consts::PI + (k as f64 + 1.0) * two_pi / target as f64;
        let best = candidates.iter()
            .filter(|&&(i, angle, _)| angle >= lo && angle < hi && !chosen.contains(&i))
            .max_by(|a, b| a.2.partial_cmp(&b.2).unwrap());
        if let Some(&(i, _, _)) = best {
            chosen.push(i);
        }
    }
    if chosen.len() < target {
        let mut remaining: Vec<&(usize, f64, f64)> = candidates.iter().filter(|&&(i, _, _)| !chosen.contains(&i)).collect();
        remaining.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap());
        for &(i, _, _) in remaining {
            if chosen.len() >= target {
                break;
            }
            chosen.push(i);
        }
    }
    chosen
}

/// Place window (and, on the chosen door edge(s), one door each) openings
/// along every long-enough segment of `ring`, per floor, per `room_width_m`
/// bay. `door_edges` is `(edge_index, opens_to_real_street)` -- the second
/// element is P165's own "chosen by real facing" signal, widening that
/// specific door. Every other edge's window width is boosted when it
/// faces real life (`life_target`, P192) or a walkable street specifically
/// (`walkable_target`, P164, the larger of the two boosts winning).
#[allow(clippy::too_many_arguments)]
fn place_wall_openings(
    ring: &[Pt2],
    on_hole: bool,
    door_edges: &[(usize, bool)],
    life_target: Option<Pt2>,
    walkable_target: Option<Pt2>,
    floors: u32,
    params: &P221Params,
    out: &mut Vec<Opening>,
) {
    let n = ring.len();
    if n < 2 {
        return;
    }
    let c = centroid(ring);
    for i in 0..n {
        let a = ring[i];
        let b = ring[(i + 1) % n];
        let len = a.dist(b);
        if len < params.min_wall_segment_m {
            continue;
        }
        let n_bays = (len / params.room_width_m).round().max(1.0) as usize;
        let bay_len = len / n_bays as f64;
        let door_here = door_edges.iter().find(|&&(e, _)| e == i).map(|&(_, opens_to_street)| opens_to_street);
        let door_bay = n_bays / 2;

        // P192/P164: does this edge face real life, or a walkable street
        // specifically, within life_facing_threshold_m? The larger boost
        // wins; neither stacks with the other.
        let faces_walkable = walkable_target
            .and_then(|t| edge_facing(ring, c, i, t))
            .is_some_and(|(_, dist)| dist <= params.life_facing_threshold_m);
        let faces_life = life_target
            .and_then(|t| edge_facing(ring, c, i, t))
            .is_some_and(|(_, dist)| dist <= params.life_facing_threshold_m);
        let window_boost = if faces_walkable {
            params.street_window_boost
        } else if faces_life {
            params.life_window_boost
        } else {
            1.0
        };

        for k in 0..n_bays {
            let t = (k as f64 + 0.5) / n_bays as f64;
            if let (true, Some(opens_to_street)) = (k == door_bay, door_here) {
                // P165 Opening to the Street: when this wall was chosen BY
                // REAL FACING toward a street/open-space target, the
                // ground-floor opening widens toward street_opening_width_frac
                // of its own bay instead of staying an ordinary door.
                let width_m = if opens_to_street {
                    (bay_len * params.street_opening_width_frac).max(params.door_width_m).min(bay_len * 0.9)
                } else {
                    params.door_width_m.min(bay_len * 0.9)
                };
                out.push(Opening {
                    kind: OpeningKind::Door,
                    ring_index: i,
                    on_hole,
                    t,
                    width_m,
                    sill_height_m: 0.0,
                    head_height_m: params.door_head_height_m,
                    floor: 0,
                });
                continue; // ground floor: door instead of a window in this bay
            }
            for f in 0..floors {
                let falloff = params.size_falloff_per_floor.powi(f as i32);
                let width = (bay_len * params.window_width_ratio * window_boost * falloff).min(bay_len * 0.9);
                let floor_h = params.floor_to_floor_m;
                let mid_frac = (params.window_sill_frac + params.window_head_frac) / 2.0;
                let half_h = (params.window_head_frac - params.window_sill_frac) * falloff / 2.0;
                let sill = ((mid_frac - half_h) * floor_h).max(0.05);
                let head = ((mid_frac + half_h) * floor_h).min(floor_h - 0.05);
                if head <= sill || width < 0.3 {
                    continue;
                }
                out.push(Opening {
                    kind: OpeningKind::Window,
                    ring_index: i,
                    on_hole,
                    t,
                    width_m: width,
                    sill_height_m: sill,
                    head_height_m: head,
                    floor: f,
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::geometry::{LngLat, Polygon, PolygonPart};
    use street_smarts_core::nir::{NeighborhoodMeta, Street};

    fn nbhd(buildings: Vec<Building>, streets: Vec<Street>) -> Neighborhood {
        Neighborhood {
            id: "test".into(),
            bbox_wgs84: [0.0, 0.0, 0.001, 0.001],
            parcels: vec![],
            buildings,
            streets,
            open_space: vec![],
            boundaries: vec![],
            activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(),
                fetched_at: "test".into(),
                license: "test".into(),
                layer_provenance: Default::default(),
                label: "P221 unit fixture".into(),
            },
            pattern_fields: vec![],
            trees: vec![],
            ground_cover: vec![],
            transit: vec![],
        }
    }

    fn square_building(id: &str, side_m: f64, height_m: f64) -> Building {
        let m = 1.0 / 111_320.0;
        let s = side_m * m;
        Building {
            id: id.into(),
            polygon: Polygon::from_ring(vec![
                LngLat::new(0.0, 0.0),
                LngLat::new(s, 0.0),
                LngLat::new(s, s),
                LngLat::new(0.0, s),
                LngLat::new(0.0, 0.0),
            ]),
            height_m: Some(height_m),
            typology: Some("p107_solid_v01".into()),
            year_built: None,
            parcel_id: Some("PAD_1".into()),
            floors: None,
            openings: vec![],
            interior_cells: vec![],
            wall_thickness_m: None,
            roof: None,
        canopies: vec![], roof_segments: vec![], wall_niches: vec![], floor_uses: vec![], row: None, finish: None, }
    }

    fn courtyard_building(id: &str, outer_side_m: f64, hole_side_m: f64, height_m: f64) -> Building {
        let m = 1.0 / 111_320.0;
        let os = outer_side_m / 2.0 * m;
        let hs = hole_side_m / 2.0 * m;
        Building {
            id: id.into(),
            polygon: Polygon::from_parts(vec![PolygonPart {
                outer: vec![
                    LngLat::new(-os, -os), LngLat::new(os, -os),
                    LngLat::new(os, os), LngLat::new(-os, os), LngLat::new(-os, -os),
                ],
                holes: vec![vec![
                    LngLat::new(-hs, -hs), LngLat::new(hs, -hs),
                    LngLat::new(hs, hs), LngLat::new(-hs, hs), LngLat::new(-hs, -hs),
                ]],
            }]),
            height_m: Some(height_m),
            typology: Some("p107_courtyard_v01".into()),
            year_built: None,
            parcel_id: Some("PAD_1".into()),
            floors: None,
            openings: vec![],
            interior_cells: vec![],
            wall_thickness_m: None,
            roof: None,
        canopies: vec![], roof_segments: vec![], wall_niches: vec![], floor_uses: vec![], row: None, finish: None, }
    }

    #[test]
    fn places_windows_and_a_door_on_a_two_story_building() {
        let street = Street {
            id: "S1".into(),
            centerline: vec![LngLat::new(-0.0005, 0.0), LngLat::new(-0.0005, 0.0002)],
            classification: Some("local".into()),
            row_width_m: Some(8.0),
            surface: None,
        };
        let n = nbhd(vec![square_building("B1", 20.0, 7.0)], vec![street]);
        let sub = P221NaturalDoorsAndWindows
            .apply(&n, "*", &P221Params::defaults(), 1)
            .expect("should place openings");
        assert_eq!(sub.new_buildings.len(), 1);
        assert_eq!(sub.replaced_building_ids, vec!["B1".to_string()]);
        let b = &sub.new_buildings[0];
        assert_eq!(b.floors, Some(2));
        let doors: Vec<_> = b.openings.iter().filter(|o| o.kind == OpeningKind::Door).collect();
        let windows: Vec<_> = b.openings.iter().filter(|o| o.kind == OpeningKind::Window).collect();
        assert_eq!(doors.len(), 1, "expected exactly one door");
        assert!(!windows.is_empty(), "expected at least one window");
    }

    #[test]
    fn windows_shrink_going_up_floors() {
        let n = nbhd(vec![square_building("B1", 20.0, 10.5)], vec![]);
        let sub = P221NaturalDoorsAndWindows
            .apply(&n, "*", &P221Params::defaults(), 1)
            .expect("should place openings");
        let b = &sub.new_buildings[0];
        assert_eq!(b.floors, Some(3));
        let w0 = b.openings.iter().find(|o| o.kind == OpeningKind::Window && o.floor == 0).unwrap().width_m;
        let w2 = b.openings.iter().find(|o| o.kind == OpeningKind::Window && o.floor == 2).unwrap().width_m;
        assert!(w2 < w0, "top-floor window ({w2}) should be smaller than ground-floor window ({w0})");
    }

    #[test]
    fn no_buildings_is_an_error_not_a_silent_no_op() {
        let n = nbhd(vec![], vec![]);
        let err = P221NaturalDoorsAndWindows.apply(&n, "*", &P221Params::defaults(), 1);
        assert!(err.is_err());
    }

    /// P164 Street Windows: a wall facing a Local-classified street within
    /// life_facing_threshold_m should get wider ground-floor windows than
    /// the far wall, via street_window_boost.
    #[test]
    fn a_wall_facing_a_local_street_gets_wider_windows_than_the_far_wall() {
        let m = 1.0 / 111_320.0;
        // South street, close to the building's south (low-y) wall.
        // Short segment centered under the building's own x-span, so its
        // nearest vertex sits roughly due south rather than skewed
        // east/west (nearest_public_realm_point picks the nearest
        // polyline VERTEX, not a perpendicular projection).
        let street = Street {
            id: "S1".into(),
            centerline: vec![LngLat::new(5.0 * m, -5.0 * m), LngLat::new(15.0 * m, -5.0 * m)],
            classification: Some("local".into()),
            row_width_m: Some(5.5),
            surface: None,
        };
        let n = nbhd(vec![square_building("B1", 20.0, 3.5)], vec![street]);
        let sub = P221NaturalDoorsAndWindows.apply(&n, "*", &P221Params::defaults(), 1).expect("should place openings");
        let b = &sub.new_buildings[0];
        // Outer ring winds (0,0)->(s,0)->(s,s)->(0,s): edge 0 is the south
        // wall (low-y), edge 2 is the north wall (high-y) -- the far side.
        let south_window = b.openings.iter().find(|o| o.kind == OpeningKind::Window && o.floor == 0 && o.ring_index == 0).map(|o| o.width_m);
        let north_window = b.openings.iter().find(|o| o.kind == OpeningKind::Window && o.floor == 0 && o.ring_index == 2).map(|o| o.width_m);
        if let (Some(sw), Some(nw)) = (south_window, north_window) {
            assert!(sw > nw, "south (street-facing) window {sw} should be wider than north (far) window {nw}");
        }
    }

    /// P165 Opening to the Street: a door edge chosen BY REAL FACING toward
    /// a street widens beyond the plain door_width_m; the no-target
    /// fallback (no streets/open space anywhere) keeps an ordinary door.
    #[test]
    fn a_door_facing_a_real_street_widens_beyond_the_plain_door_width() {
        let m = 1.0 / 111_320.0;
        // Short segment centered under the building's own x-span, so its
        // nearest vertex sits roughly due south rather than skewed
        // east/west (nearest_public_realm_point picks the nearest
        // polyline VERTEX, not a perpendicular projection).
        let street = Street {
            id: "S1".into(),
            centerline: vec![LngLat::new(5.0 * m, -5.0 * m), LngLat::new(15.0 * m, -5.0 * m)],
            classification: Some("local".into()),
            row_width_m: Some(5.5),
            surface: None,
        };
        let with_street = nbhd(vec![square_building("B1", 20.0, 3.5)], vec![street]);
        let sub = P221NaturalDoorsAndWindows.apply(&with_street, "*", &P221Params::defaults(), 1).expect("should place openings");
        let door_width = sub.new_buildings[0].openings.iter().find(|o| o.kind == OpeningKind::Door).unwrap().width_m;
        assert!(door_width > P221Params::defaults().door_width_m, "a door facing a real street should widen beyond the plain door_width_m, got {door_width}");

        let no_target = nbhd(vec![square_building("B2", 20.0, 3.5)], vec![]);
        let sub2 = P221NaturalDoorsAndWindows.apply(&no_target, "*", &P221Params::defaults(), 1).expect("should place openings");
        let fallback_width = sub2.new_buildings[0].openings.iter().find(|o| o.kind == OpeningKind::Door).unwrap().width_m;
        assert!((fallback_width - P221Params::defaults().door_width_m).abs() < 1e-6, "with no real street/open-space target, the door should stay the plain door_width_m, got {fallback_width}");
    }

    /// P102 Family of Entrances: a building whose outer perimeter clears
    /// multi_entrance_perimeter_m gets a second, distinct entrance.
    #[test]
    fn a_large_building_gets_a_second_entrance() {
        let n = nbhd(vec![square_building("B1", 35.0, 3.5)], vec![]); // 140m perimeter > 100m default
        let sub = P221NaturalDoorsAndWindows.apply(&n, "*", &P221Params::defaults(), 1).expect("should place openings");
        let doors: Vec<_> = sub.new_buildings[0].openings.iter().filter(|o| o.kind == OpeningKind::Door).collect();
        assert_eq!(doors.len(), 2, "a 140m-perimeter building should get two entrances");
        assert_ne!(doors[0].ring_index, doors[1].ring_index, "the two entrances should be on distinct wall edges");
    }

    /// P102 Family of Entrances: a small courtyard-typed building (P108
    /// merge) gets a second entrance even though its own perimeter alone
    /// wouldn't clear multi_entrance_perimeter_m.
    #[test]
    fn a_small_courtyard_building_still_gets_a_second_entrance() {
        let mut b = square_building("B1", 20.0, 3.5); // 80m perimeter, under the 100m default
        b.typology = Some("p107_courtyard_v01".into());
        let n = nbhd(vec![b], vec![]);
        let sub = P221NaturalDoorsAndWindows.apply(&n, "*", &P221Params::defaults(), 1).expect("should place openings");
        let doors: Vec<_> = sub.new_buildings[0].openings.iter().filter(|o| o.kind == OpeningKind::Door).collect();
        assert_eq!(doors.len(), 2, "a courtyard-typed building should get two entrances regardless of its own perimeter");
    }

    /// P115 Courtyards Which Live: a real courtyard (a building with an
    /// actual polygon hole) gets courtyard_door_target real doors opening
    /// onto its own hole ring, spread across distinct wall edges -- not the
    /// old empty door_edges that left every courtyard bay a window.
    #[test]
    fn a_courtyard_gets_real_doors_spread_across_distinct_walls() {
        let b = courtyard_building("CY1", 40.0, 16.0, 9.0);
        let n = nbhd(vec![b], vec![]);
        let sub = P221NaturalDoorsAndWindows
            .apply(&n, "*", &P221Params::defaults(), 1)
            .expect("should place openings");
        let b = &sub.new_buildings[0];
        let courtyard_doors: Vec<_> = b.openings.iter()
            .filter(|o| o.kind == OpeningKind::Door && o.on_hole)
            .collect();
        assert_eq!(courtyard_doors.len(), 3, "expected P221Params::defaults()'s courtyard_door_target (3) real courtyard doors, got {}", courtyard_doors.len());
        let mut edges: Vec<usize> = courtyard_doors.iter().map(|o| o.ring_index).collect();
        edges.sort();
        edges.dedup();
        assert_eq!(edges.len(), 3, "the 3 courtyard doors should sit on 3 distinct wall edges, got edges {edges:?}");
        // The outer ring should still get its own ordinary (non-hole) door.
        assert!(b.openings.iter().any(|o| o.kind == OpeningKind::Door && !o.on_hole), "the outer wall should still get its own real door");
    }

    #[test]
    fn courtyard_door_target_zero_leaves_the_courtyard_windows_only() {
        let params = P221Params { courtyard_door_target: 0.0, ..P221Params::defaults() };
        let b = courtyard_building("CY1", 40.0, 16.0, 9.0);
        let n = nbhd(vec![b], vec![]);
        let sub = P221NaturalDoorsAndWindows
            .apply(&n, "*", &params, 1)
            .expect("should place openings");
        let courtyard_doors = sub.new_buildings[0].openings.iter()
            .filter(|o| o.kind == OpeningKind::Door && o.on_hole)
            .count();
        assert_eq!(courtyard_doors, 0, "courtyard_door_target = 0 should leave the courtyard ring windows-only, matching the pre-fix default");
        let courtyard_windows = sub.new_buildings[0].openings.iter()
            .filter(|o| o.kind == OpeningKind::Window && o.on_hole)
            .count();
        assert!(courtyard_windows > 0, "the courtyard ring should still get real windows");
    }
}
