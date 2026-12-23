//! P37 House Cluster — carve raw land into blocks BEFORE anything else runs.
//!
//! From Alexander, *A Pattern Language*, Pattern 37:
//! > People will not feel that they have a stake in their own house cluster,
//! > or take responsibility for it, unless the cluster itself is a distinct,
//! > identifiable place, separated from other clusters by common land.
//!
//! # Why this exists
//! `block_grouping.rs` already cites this pattern (alongside P14/P36) but
//! groups pads that ALREADY EXIST -- it clusters P95's output after the
//! fact, for PathNetwork's benefit. That's a real operator with a real
//! job, but it can't fix the actual gap: nothing carves the site into
//! human-scaled clusters BEFORE P95 seeds buildings. Running P95 once
//! across a 47-acre raw parcel produces ~100 pads in one flat Voronoi
//! field -- no big/small contrast anywhere, one thin path threading
//! through a uniform mesh. That's not a parameter to tune; Alexander's own
//! sequence has an intermediate-scale pattern here and this pipeline
//! didn't have an operator for it. This is that operator: it carves the
//! RAW parcel into block-scale sub-parcels FIRST, using the same
//! Voronoi-seed-and-clip machinery `P95BuildingComplex` already uses for
//! building pads, just at 10-20x coarser granularity (blocks, not pads).
//!
//! Emits blocks tagged `spec = "BLOCK_<n>"` -- the SAME convention
//! `PathNetwork` already looks for (`spec.starts_with("BLOCK_")`), so it
//! connects these blocks with zero changes on its end. `block_grouping.rs`
//! becomes unused once this runs first in a corrected pipeline (it has
//! nothing left to group -- there's no flat pad soup to cluster after the
//! fact) but isn't removed; it's still a real operator for pipelines that
//! don't use this one.
//!
//! # v0.2: common land, closing the gap above
//!
//! v0.1 deferred block-level common land entirely. This version reserves
//! one: after carving each block, a `common_land_fraction` (default 26% --
//! P67 Common Land's own opinion checks against Alexander's literal "over
//! 25 percent," and v0.2's own first default of 12% failed that check; see
//! `street-smarts-opinions::pattern::p67_common_land`) slice of that
//! block's own area is scaled inward from the block's
//! footprint toward its centroid (`planar::scale_toward_centroid`) and
//! emitted as `OpenSpaceKind::Common` -- a real, distinct kind from
//! `Plaza` (P61's intentional, publicly-scaled square) or a P95 courtyard
//! (a designed space within one building complex). This is the SAME
//! architecture P61's raw-land placement already uses: the block `Parcel`
//! itself is emitted unchanged (still the full carved footprint), and
//! downstream P95 picks the common land up via its existing reserved-land
//! subtraction (`reserved_holes_for_part` scans ALL of `nbhd.open_space`,
//! not just `Plaza`-kind) -- no P95 changes were needed for this.
//!
//! Skipped when the target area falls below `min_common_land_area_m2`
//! (mirrors P61's own `min_meaningful_area_m2` reasoning) -- a tiny
//! detached-annex block that only barely survives its own inset shouldn't
//! also lose more of itself to a common-land patch nobody could use.
//!
//! `p61_small_public_squares::place_new_squares_n` was updated at the same
//! time to subtract whatever common land P37 already placed on a block
//! before scattering its own squares there, so the two don't overlap when
//! a block happens to get both.
//!
//! # What this still does NOT do
//! - Placement is a centered, scaled-down copy of the block's own shape --
//!   an honest first approximation (same category of simplification as
//!   P61's grid partition), not Alexander's real intent that common land
//!   be what the cluster's houses actually face onto, shaped by real
//!   entrances and sightlines this operator has no model of.
//! - The common-land fraction is uniform across all blocks. Real house
//!   clusters vary in how much shared land they set aside; this doesn't
//!   respond to block shape, adjacency, or anything but its own area.
//!
//! # v0.3: field-guided seeding (prototype, opt-in)
//!
//! `seeding_mode` (0=Stratified, the unchanged v0.2 default; 1=FieldGuided)
//! is a narrow port of eastside-commons' `EC_FieldSolver` idea: instead of
//! a blind jittered grid, block seeds are placed at local maxima of a
//! rasterized pressure field built from real anchors already present in
//! `nbhd` -- a positive Gaussian bump at every parcel whose `spec` starts
//! with `"CIVIC"` (eastside-commons' own tagging convention for civic
//! anchors, e.g. `CIVIC_700`), and positive pressure along every street
//! centerline in `nbhd.streets`. The intuition: house clusters in real
//! neighborhoods aren't scattered at random -- they cluster near existing
//! civic anchors and along existing streets, the same way EC's pattern
//! defs paint pressure toward `SPINE`/`MAP` anchors. See `field.rs` for
//! the ported math and for what was deliberately NOT ported (EC's
//! line-tracing and bounding-rect footprints -- street-smarts keeps its
//! own, more rigorous Voronoi-cell footprint step regardless of seeding
//! mode). Falls back to `Stratified` automatically when the parcel has no
//! CIVIC-tagged neighbors and no streets to pull toward -- a raw
//! greenfield site with literally nothing to converge on.
//!
//! # v0.4: sampling P29's real density field as each block is individuated
//!
//! `p29_density_rings` used to run AFTER this operator, tagging each
//! `BLOCK_n` it had just produced. It now runs BEFORE (Alexander's own
//! canonical order, 29 < 37 -- see that operator's own module doc and
//! `PATTERN_ORDERING_AUDIT.md`), attaching a real `DensityField` to
//! `Neighborhood.pattern_fields` instead of touching any parcel directly.
//! This operator is where that field actually gets consumed: every new
//! block, right as it's created, is sampled via `p29_density_rings::
//! sample_density_field` at its own real centroid to set `density_tier`/
//! `target_stories` directly -- the individuation moment itself, not a
//! separate pass over already-individuated blocks afterward. If no
//! `PatternField::Density` is present (P29 didn't run, or ran against a
//! different parcel_id), both stay `None`, exactly as before this change.
//! `run_native` below does the identical sampling for its own `DensityTier`
//! component, from the same `(ring_idx, n_rings)` pair the string path
//! uses -- the dual-write responsibility `p29_density_rings::run_native`
//! used to have moved here along with the sampling itself, since this is
//! now the operator that actually individuates a block.

use crate::convex_fill::{fill, inradius, tidy};
use crate::field::Field;
use crate::g04_a_long_park_with_houses_on_both_sides::{beyond_ends, on_this_side, parted, runs_of, seen_from, Run, LONG_PARK};
use crate::p29_density_rings::{sample_density_field, sample_density_field_ring};
use crate::p95_building_complex::stratified_seeds;
use crate::parameters::Parameters;
use street_smarts_patterns_derive::Parameters;
use crate::planar::{
    area, average_centroid, bbox, centroid, clip_half_plane, clip_to_polygon, ensure_ccw, inset_convex, lnglat_to_local, local_to_ring,
    point_in_polygon, ring_to_local, scale_toward_centroid, union_pieces, voronoi_cell, Pt2,
};
use crate::prng::Prng;
use crate::subdivision::{apply_subdivision, PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::components::{DensityTier, PadRole};
use street_smarts_core::geometry::{LngLat, Polygon};
use street_smarts_core::nir::{Boundary, BoundaryKind, Neighborhood, OpenSpace, OpenSpaceKind, Parcel, PatternField};
use street_smarts_core::opinion::SourceCitation;
use street_smarts_core::world::World;

/// Migrated to `#[derive(Parameters)]` (PATTERN_LANGUAGE_SIMULATION.md
/// §3.3) as the proof-of-concept for the macro -- the other 13 `P*Params`
/// structs in this crate stay hand-written for now; this one demonstrates
/// the derive produces the identical `schema`/`defaults`/`as_vector`/
/// `from_vector` shape (see `street-smarts-patterns-derive`'s own doc
/// comment and `tests/p37_params_derive_matches_hand_written.rs`).
#[derive(Debug, Clone, Serialize, Deserialize, Parameters)]
pub struct P37Params {
    /// Target block area in m². Alexander's own House Cluster examples run
    /// roughly 8-12 households sharing common land; at redevelopment scale
    /// (~500m² per eventual building pad, per P95's own default) that's
    /// very roughly 0.6-1 hectare (1.5-2.5 acres) per cluster. Default
    /// splits the difference.
    #[param(min = 2000.0, max = 20000.0, default = 7000.0, unit = "m²", desc = "Target land area per house-cluster block.")]
    pub target_block_area_m2: f64,
    /// Minimum block count regardless of area (a tiny parcel still gets
    /// split into at least this many, if it can).
    #[param(min = 1.0, max = 10.0, default = 2.0, unit = "blocks", integer, desc = "Minimum block count regardless of area.")]
    pub min_blocks: f64,
    /// Maximum block count regardless of area.
    #[param(min = 1.0, max = 80.0, default = 12.0, unit = "blocks", integer, desc = "Maximum block count regardless of area.")]
    pub max_blocks: f64,
    /// Gap between blocks in metres -- real streets, wider than P95's
    /// pad_inset_m (alleys between buildings within one complex). This is
    /// the right-of-way PathNetwork's connectors will run through.
    #[param(min = 4.0, max = 20.0, default = 10.0, unit = "m", desc = "Right-of-way between blocks -- real streets, wider than pad-to-pad alleys.")]
    pub block_inset_m: f64,
    /// Stratified-random jitter strength, same meaning as P95's seed_jitter.
    #[param(min = 0.0, max = 1.0, default = 0.5, desc = "How randomized block seed placement is. 0=grid-like, 1=pure random.")]
    pub seed_jitter: f64,
    /// Minimum block area in m² after inset. Blocks smaller than this are
    /// discarded as slivers.
    #[param(min = 500.0, max = 5000.0, default = 1500.0, unit = "m²", desc = "Drop blocks smaller than this after inset.")]
    pub min_block_area_m2: f64,
    /// Fraction of each block's own area reserved as informal common land
    /// (Alexander's "common land" that identifies the cluster) -- scaled
    /// inward from the block's footprint toward its centroid. 0 disables
    /// common-land generation entirely.
    #[param(min = 0.0, max = 0.4, default = 0.26, desc = "Fraction of each block reserved as informal common land (0 disables it).")]
    pub common_land_fraction: f64,
    /// Skip common-land generation for a block if the resulting patch
    /// would be smaller than this -- not worth reserving land nobody could
    /// use as shared space.
    #[param(min = 50.0, max = 1000.0, default = 150.0, unit = "m²", desc = "Skip common-land generation for a block if the patch would be smaller than this.")]
    pub min_common_land_area_m2: f64,
    /// Block-seeding strategy, float-encoded like P95's `courtyard_mode`:
    /// 0=Stratified (blind jittered grid, the v0.2 default), 1=FieldGuided
    /// (prototype -- seeds pulled toward CIVIC-tagged parcels and street
    /// centerlines already in the neighborhood; see the v0.3 module doc).
    #[param(min = 0.0, max = 1.0, default = 0.0, desc = "Block-seeding strategy: 0=Stratified (blind jittered grid), 1=FieldGuided (prototype -- seeds pulled toward civic anchors and streets).")]
    pub seeding_mode: f64,
    /// Rounds of moving each seed to the middle of its own cell (Lloyd's
    /// method), so blocks come out near one size and near round. 0 leaves the
    /// seeds where they fell.
    #[param(min = 0.0, max = 40.0, default = 0.0, unit = "rounds", integer, desc = "Rounds of evening out block sizes. 0 leaves them as they fall.")]
    pub relax_rounds: f64,
    /// How far blocks stand back from the site's own edge. 0 uses `block_inset_m`.
    #[param(min = 0.0, max = 20.0, default = 0.0, unit = "m", desc = "How far blocks stand back from the site's own edge. 0 uses block_inset_m.")]
    pub edge_setback_m: f64,
    /// A block too thin for a court between two rows of houses is one row of
    /// houses, no deeper than this; what's behind it stays open. 0 leaves thin
    /// blocks as deep as they come.
    #[param(min = 0.0, max = 30.0, default = 0.0, unit = "m", desc = "Deepest a block too thin for a court may be. 0 for no limit.")]
    pub thin_block_depth_m: f64,
}

/// A block needs this much half-width to hold a court: two rows of houses at
/// least 10 m deep, and G1's least court between them.
const COURT_BLOCK_RADIUS_M: f64 = 15.0;

pub struct P37HouseCluster;

impl PatternOperator for P37HouseCluster {
    type Params = P37Params;

    fn name(&self) -> &'static str { "p37_house_cluster" }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p37".into(),
            display: "Alexander et al., A Pattern Language, Pattern 37 (House Cluster)".into(),
            url: Some("https://patternlanguage.com/apl/aplsample/apl37/apl37.htm".into()),
        }
    }
    fn description(&self) -> &'static str {
        "Carve a raw parcel into human-scaled BLOCK_n sub-parcels before any building or square is placed."
    }

    fn apply(
        &self,
        nbhd: &Neighborhood,
        parcel_id: &str,
        params: &Self::Params,
        seed: u64,
    ) -> Result<Subdivision, String> {
        let source = nbhd
            .parcels
            .iter()
            .find(|p| p.id == parcel_id)
            .ok_or_else(|| format!("parcel {} not found", parcel_id))?;

        let parts = source.polygon.parts_view();
        if parts.is_empty() {
            return Err("source parcel has no geometry parts".into());
        }

        let origin = LngLat::new(
            average_lng(&source.polygon.outer),
            average_lat(&source.polygon.outer),
        );

        // P29's own real density field, if it ran against this same
        // parcel_id -- sampled below at each new block's own centroid as
        // it's created. `None` reproduces this operator's own pre-field
        // behavior exactly (density_tier/target_stories left unset).
        let density_field = nbhd.pattern_fields.iter().find_map(|f| match f {
            PatternField::Density(d) => Some(d),
            _ => None,
        });

        let mut all_new_parcels: Vec<Parcel> = Vec::new();
        let mut all_new_open: Vec<OpenSpace> = Vec::new();
        let mut steps: Vec<String> = Vec::new();
        let mut prng = Prng::new(seed);
        let mut global_block_idx = 0;
        let mut n_common_land_emitted = 0;
        let mut n_common_land_skipped_small = 0;
        let mut n_density_sampled = 0;

        for (part_idx, part) in parts.iter().enumerate() {
            let local_poly = ring_to_local(&part.outer, &origin);
            if local_poly.len() < 3 {
                steps.push(format!("part[{}]: skipped (degenerate, only {} pts)", part_idx, local_poly.len()));
                continue;
            }
            let part_area_m2 = area(&local_poly);
            let part_area_ac = part_area_m2 / 4046.86;

            // min_blocks is a floor for parts big enough to plausibly hold
            // that many -- it shouldn't force a small standalone part (a
            // detached annex, say) to split into pieces too small to
            // survive the inset. A part smaller than one target block just
            // becomes ONE block, not min_blocks worth of doomed fragments.
            let raw_target = part_area_m2 / params.target_block_area_m2;
            let n_blocks = if raw_target < 1.0 {
                1
            } else {
                (raw_target.round() as usize).clamp(params.min_blocks as usize, params.max_blocks as usize)
            };
            steps.push(format!(
                "part[{}] ({:.2} ac, {:.0} m²): targeting {} block(s) of ~{:.0} m² each",
                part_idx, part_area_ac, part_area_m2, n_blocks, params.target_block_area_m2
            ));

            let seeds = if params.seeding_mode >= 0.5 {
                let result = field_guided_seeds(nbhd, &local_poly, &origin, n_blocks, &mut prng);
                steps.push(format!(
                    "part[{}]: field-guided seeding -- {} civic anchor(s), {} street segment(s), {} seed(s) from field maxima{}",
                    part_idx, result.n_civic_anchors, result.n_street_segments, result.n_field_seeds,
                    if result.n_field_seeds < n_blocks { ", remainder filled by stratified seeding" } else { "" }
                ));
                if result.seeds.is_empty() {
                    steps.push(format!("part[{}]: no civic anchors or streets nearby -- falling back to stratified seeding", part_idx));
                    stratified_seeds(&local_poly, n_blocks, params.seed_jitter, &mut prng)
                } else {
                    result.seeds
                }
            } else {
                stratified_seeds(&local_poly, n_blocks, params.seed_jitter, &mut prng)
            };
            if seeds.len() < 1 {
                steps.push(format!("part[{}]: 0 valid seeds -- too small or too concave. Skipping.", part_idx));
                continue;
            }
            steps.push(format!("part[{}]: placed {} block seed(s) (target {})", part_idx, seeds.len(), n_blocks));

            let (min_pt, max_pt) = bbox(&local_poly);
            let w = max_pt.x - min_pt.x;
            let h = max_pt.y - min_pt.y;
            let pad = (w + h) * 0.5;
            let bound_rect = vec![
                Pt2::new(min_pt.x - pad, min_pt.y - pad),
                Pt2::new(max_pt.x + pad, min_pt.y - pad),
                Pt2::new(max_pt.x + pad, max_pt.y + pad),
                Pt2::new(min_pt.x - pad, max_pt.y + pad),
            ];

            // Parks laid before the blocks (G4): each cell stays on its own seed's
            // side of them, a street's width clear.
            let parks: Vec<Vec<Pt2>> = nbhd.open_space.iter()
                .filter(|o| o.kind == OpenSpaceKind::Park && o.id.contains(LONG_PARK))
                .map(|o| ensure_ccw(&ring_to_local(&o.polygon.outer, &origin)))
                .collect();
            let runs = runs_of(nbhd, &origin);
            let mut seeds: Vec<Pt2> = if params.relax_rounds >= 1.0 && params.seeding_mode < 0.5 {
                seeds_by_ground(&local_poly, &runs, params, &mut prng)
            } else {
                seeds.into_iter().filter(|s| clear_of_parks(*s, &runs)).collect()
            };
            let cell_of = |i: usize, seeds: &[Pt2]| {
                let same_side: Vec<Pt2> = seeds.iter().copied().filter(|q| *q == seeds[i] || !parted(seeds[i], *q, &runs)).collect();
                voronoi_cell(seeds[i], &same_side, &bound_rect)
            };
            for _ in 0..params.relax_rounds.round() as usize {
                let next: Vec<Pt2> = (0..seeds.len())
                    .map(|i| {
                        let cell = on_this_side(&cell_of(i, &seeds), seeds[i], &runs, 0.0);
                        let (mut a, mut x, mut y) = (0.0, 0.0, 0.0);
                        for piece in clip_to_polygon(&cell, &local_poly) {
                            let (g, c) = (area(&piece), area_centroid(&piece));
                            a += g;
                            x += g * c.x;
                            y += g * c.y;
                        }
                        let to = Pt2::new(x / a.max(1e-9), y / a.max(1e-9));
                        if a > 1.0 && !parted(seeds[i], to, &runs) { to } else { seeds[i] }
                    })
                    .collect();
                seeds = next;
            }

            let mut n_emitted = 0;
            let mut n_dropped_small = 0;
            let alone = seeds.len() == 1 && runs.is_empty();
            // A part with only one block has no neighbor to leave a street for, so
            // it keeps its own shape. Otherwise the cell is set back while it's
            // still convex, then cut to the site and round the parks. (Until
            // 2026-12-22 it was cut to the site first and set back after, which
            // lost most of any block on a notched edge.)
            let street = 2.0 * params.block_inset_m;
            let edge = if params.edge_setback_m > 0.0 { params.edge_setback_m } else { params.block_inset_m };
            let site = ensure_ccw(&local_poly);
            let mut cells: Vec<Vec<Vec<Pt2>>> = Vec::new();
            for i in 0..seeds.len() {
                let raw = cell_of(i, &seeds);
                if raw.is_empty() { continue; }
                cells.push(if alone || params.block_inset_m <= 0.0 {
                    union_pieces(&clip_to_polygon(&raw, &local_poly))
                } else {
                    let cell = on_this_side(&inset_convex(&ensure_ccw(&raw), params.block_inset_m), seeds[i], &runs, street);
                    fill(&cell, &site, &parks, edge, street, params.min_block_area_m2)
                });
            }
            // No seed's cell crosses a park's line, even past the park's end.
            for cell in beyond_ends(&runs, street) {
                cells.push(fill(&cell, &site, &parks, edge, street, params.min_block_area_m2));
            }
            for pieces in cells {
                for piece in pieces {
                    if piece.len() < 3 { continue; }
                    let inset = if params.thin_block_depth_m > 0.0 && !alone { thin_to_a_row(&piece, params.thin_block_depth_m) } else { piece };
                    if inset.len() < 3 || area(&inset) < params.min_block_area_m2 {
                        n_dropped_small += 1;
                        continue;
                    }
                    let block_ring = local_to_ring(&inset, &origin);
                    let block_area_m2 = area(&inset);
                    global_block_idx += 1;
                    let block_id = format!("{}_BLOCK_{}", parcel_id, global_block_idx);

                    // Sample P29's real density field (if attached) at this
                    // block's own real centroid -- the individuation moment
                    // itself, not a later pass. Same vertex-averaging
                    // convention `p29_density_rings` itself uses for a
                    // polygon's own "origin". `None` when no field is
                    // present, exactly this operator's pre-field behavior.
                    let (density_tier, target_stories) = match density_field {
                        Some(field) => {
                            let centroid = LngLat::new(
                                block_ring.iter().map(|p| p.lng).sum::<f64>() / block_ring.len() as f64,
                                block_ring.iter().map(|p| p.lat).sum::<f64>() / block_ring.len() as f64,
                            );
                            let (label, stories) = sample_density_field(field, centroid);
                            n_density_sampled += 1;
                            (Some(label), Some(stories))
                        }
                        None => (None, None),
                    };

                    all_new_parcels.push(Parcel {
                        id: block_id.clone(),
                        polygon: Polygon::from_ring(block_ring),
                        area_acres: block_area_m2 / 4046.86,
                        // The string comes FROM the component (not the
                        // other way around) -- the strongest form of
                        // dual-write, since there's no separate branch
                        // chain that could drift from PadRole::to_label's
                        // own definition. See run_native below and
                        // components.rs's own doc comment.
                        use_category: Some(PadRole::HouseClusterBlock.to_label().into()),
                        ownership: None,
                        is_eda: true,
                        spec: Some(format!("BLOCK_{}", global_block_idx)),
                        density_tier,
                        target_stories,
                    });
                    n_emitted += 1;

                    // Common land: Alexander's "distinct, identifiable
                    // place" a cluster's households share. Scaled inward
                    // from the block's own footprint toward its centroid --
                    // does NOT touch the block Parcel just emitted above,
                    // same architecture P61's raw-land squares use. P95
                    // picks this up later via its existing reserved-land
                    // subtraction (scans ALL open_space, not just Plaza).
                    if params.common_land_fraction > 0.0 {
                        let target_area = block_area_m2 * params.common_land_fraction;
                        if target_area >= params.min_common_land_area_m2 {
                            let factor = params.common_land_fraction.sqrt();
                            let common_local = scale_toward_centroid(&inset, factor);
                            if common_local.len() >= 3 {
                                all_new_open.push(OpenSpace {
                                    id: format!("{block_id}_common"),
                                    polygon: Polygon::from_ring(local_to_ring(&common_local, &origin)),
                                    kind: OpenSpaceKind::Common,
                                });
                                n_common_land_emitted += 1;
                            }
                        } else {
                            n_common_land_skipped_small += 1;
                        }
                    }
                }
            }
            steps.push(format!(
                "part[{}]: emitted {} block(s), dropped {} fragment(s) too small after inset",
                part_idx, n_emitted, n_dropped_small
            ));
        }

        if all_new_parcels.is_empty() {
            return Err(format!(
                "P37 produced no blocks for parcel {} (all parts too small, too concave, or fully consumed by inset)",
                parcel_id
            ));
        }

        steps.push(format!(
            "common land: {} block(s) got a {:.0}%-of-area common-land patch, {} skipped (below {:.0} m²).",
            n_common_land_emitted, params.common_land_fraction * 100.0, n_common_land_skipped_small, params.min_common_land_area_m2
        ));
        steps.push(if density_field.is_some() {
            format!("density: {n_density_sampled} block(s) sampled a real P29 density field for density_tier/target_stories.")
        } else {
            "density: no P29 density field present -- density_tier/target_stories left unset on every block.".to_string()
        });

        let trace = SubdivisionTrace {
            operator_name: "p37_house_cluster".into(),
            operator_source: self.source(),
            headline: format!(
                "Carved {} into {} house-cluster block(s) ({} with common land), replacing the single raw parcel.",
                parcel_id, all_new_parcels.len(), n_common_land_emitted
            ),
            steps,
            caveats: vec![
                "Common land is a centered, scaled-down copy of each block's own shape -- an \
                 honest first approximation, not Alexander's real intent that it be shaped by \
                 where the cluster's houses actually face and enter. See the module doc comment's \
                 v0.2 section.".into(),
                "Random seeding means each reseed produces a different block layout. Block \
                 boundaries from Voronoi cells are geometric, not social -- they don't know about \
                 existing paths of use, sightlines, or where people would actually want the edge \
                 between two clusters to fall.".into(),
                "Blocks are emitted with is_eda=true and no ownership -- downstream operators \
                 (P52, P61, P95) need to run PER BLOCK, targeting each BLOCK_n parcel \
                 individually, not '*'.".into(),
                "seeding_mode=FieldGuided is a v0.3 prototype: seeds cluster toward CIVIC-tagged \
                 parcels and streets already in the neighborhood instead of a blind jittered grid, \
                 but the pressure-field math (sigma, weights, threshold) hasn't been tuned against \
                 real outcomes the way Stratified's parameters have -- treat its output as a \
                 hypothesis to compare against Stratified, not a default.".into(),
                "density_tier/target_stories are sampled from P29's own real density field at each \
                 block's centroid, if that field is present -- p29_density_rings must have already \
                 run against this SAME parcel_id for that to be true. No field present means both \
                 stay unset, same as a pipeline that never ran P29 at all.".into(),
            ],
            seed,
            params: params.as_map(),
        };

        Ok(Subdivision {
            new_parcels: all_new_parcels,
            new_open_space: all_new_open,
            new_buildings: vec![],
            new_streets: vec![],
            new_activity_nodes: vec![],
            // The parcel is about to be replaced by its blocks, so its outline is
            // kept: it's how far the site goes, for planting and for gateways.
            new_boundaries: if params.edge_setback_m > 0.0 {
                let mut ring = source.polygon.outer.clone();
                if ring.first() != ring.last() {
                    ring.extend(ring.first().copied());
                }
                vec![Boundary { id: "site_perimeter".into(), centerline: ring, kind: BoundaryKind::Jurisdictional }]
            } else {
                vec![]
            },
            replaced_parcel_ids: vec![parcel_id.to_string()],
            replaced_open_space_ids: vec![],
            replaced_building_ids: vec![],
            entity_provenance: std::collections::BTreeMap::new(),
            trace,
            new_fields: vec![],
            new_trees: vec![],
            new_ground_cover: vec![],
            new_transit: vec![],
        })
    }
}

impl P37HouseCluster {
    /// Native `System` port (inherent method, not a second `impl System`
    /// -- see `system.rs`'s own module doc for why). Every block this
    /// operator emits gets the SAME `PadRole::HouseClusterBlock` -- there's
    /// no branching to duplicate the way P29's ring assignment has, so
    /// that half of dual-write is just: run `apply()` unchanged, then tag
    /// every NEW parcel id `apply()` reported with that one constant.
    ///
    /// Also writes a `DensityTier` component per new block when a real
    /// `PatternField::Density` is present -- the dual-write responsibility
    /// `p29_density_rings::run_native` used to have, moved here since this
    /// is now the operator that actually samples the field (see this
    /// file's own "v0.4" module doc). Computed via `sample_density_field_
    /// ring` from each new block's own centroid, independently of the
    /// string `density_tier` `apply()` already wrote onto the same
    /// parcel -- not parsed back out of it -- same "two independent
    /// projections of one computation" discipline P29's own pre-field
    /// version established.
    pub fn run_native(&self, world: &World, params: &P37Params, parcel_id: &str, seed: u64) -> Result<World, String> {
        let nbhd = world.to_neighborhood();
        let sub = self.apply(&nbhd, parcel_id, params, seed)?;
        let density_field = nbhd.pattern_fields.iter().find_map(|f| match f {
            PatternField::Density(d) => Some(d),
            _ => None,
        });
        let new_ids: Vec<String> = sub.new_parcels.iter().map(|p| p.id.clone()).collect();
        let new_tiers: Vec<(String, DensityTier)> = density_field
            .map(|field| {
                sub.new_parcels
                    .iter()
                    .map(|p| {
                        let centroid = LngLat::new(
                            p.polygon.outer.iter().map(|q| q.lng).sum::<f64>() / p.polygon.outer.len() as f64,
                            p.polygon.outer.iter().map(|q| q.lat).sum::<f64>() / p.polygon.outer.len() as f64,
                        );
                        let (ring_idx, n_rings, _) = sample_density_field_ring(field, centroid);
                        (p.id.clone(), DensityTier::from_ring(ring_idx, n_rings))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let new_nbhd = apply_subdivision(&nbhd, &sub);
        let mut new_world = World::from_neighborhood(&new_nbhd);
        for id in new_ids {
            new_world.pad_roles.insert(id, PadRole::HouseClusterBlock);
        }
        for (id, tier) in new_tiers {
            new_world.density_tiers.insert(id, tier);
        }
        Ok(new_world)
    }
}

fn clear_of_parks(p: Pt2, runs: &[Run]) -> bool {
    seen_from(p, runs).iter().all(|r| r.side(p).abs() > r.width_m / 2.0)
}

/// Seeds in proportion to the ground on each side of the parks, so no quarter
/// gets two blocks where it has room for ten. Which spots is random; how many
/// isn't. Meant to be evened out after (`relax_rounds`).
fn seeds_by_ground(site: &[Pt2], runs: &[Run], params: &P37Params, prng: &mut Prng) -> Vec<Pt2> {
    const STEP_M: f64 = 7.0;
    let (lo, hi) = bbox(site);
    let mut quarters: std::collections::BTreeMap<Vec<bool>, Vec<Pt2>> = Default::default();
    let mut y = lo.y + STEP_M / 2.0;
    while y < hi.y {
        let mut x = lo.x + STEP_M / 2.0;
        while x < hi.x {
            let p = Pt2::new(x, y);
            if point_in_polygon(p, site) && clear_of_parks(p, runs) {
                let seen = seen_from(p, runs);
                quarters.entry(seen.iter().map(|r| r.side(p) > 0.0).collect()).or_default().push(p);
            }
            x += STEP_M;
        }
        y += STEP_M;
    }
    let total = quarters.values().map(Vec::len).sum::<usize>() as f64 * STEP_M * STEP_M;
    let all = (total / params.target_block_area_m2).clamp(params.min_blocks, params.max_blocks);
    let mut seeds: Vec<Pt2> = Vec::new();
    for spots in quarters.values() {
        let n = (all * spots.len() as f64 * STEP_M * STEP_M / total).round().max(1.0) as usize;
        let first = seeds.len();
        for _ in 0..n {
            // The farthest from its neighbors of a handful of random spots.
            let best = (0..12)
                .map(|_| spots[(prng.next_u64() as usize) % spots.len()])
                .map(|p| (seeds[first..].iter().map(|q| q.dist(p)).fold(f64::MAX, f64::min), p))
                .max_by(|a, b| a.0.total_cmp(&b.0));
            seeds.extend(best.map(|b| b.1));
        }
    }
    seeds
}

/// The center of a ring's area, not of its corners.
fn area_centroid(ring: &[Pt2]) -> Pt2 {
    let o = ring[0];
    let (mut a, mut x, mut y) = (0.0, 0.0, 0.0);
    for w in ring.windows(2).skip(1) {
        let (p, q) = (w[0].sub(o), w[1].sub(o));
        let c = p.x * q.y - p.y * q.x;
        a += c;
        x += c * (p.x + q.x) / 3.0;
        y += c * (p.y + q.y) / 3.0;
    }
    if a.abs() < 1e-9 { centroid(ring) } else { Pt2::new(o.x + x / a, o.y + y / a) }
}

/// A convex block too thin for a court, cut to one row of houses along its
/// longest side.
fn thin_to_a_row(ring: &[Pt2], depth_m: f64) -> Vec<Pt2> {
    let r = inradius(ring);
    if r >= COURT_BLOCK_RADIUS_M || 2.0 * r <= depth_m {
        return ring.to_vec();
    }
    let n = ring.len();
    let Some((a, b)) = (0..n).map(|i| (ring[i], ring[(i + 1) % n])).max_by(|x, y| x.0.dist(x.1).total_cmp(&y.0.dist(y.1))) else { return ring.to_vec() };
    let l = a.dist(b).max(1e-9);
    let m = Pt2::new(-(b.y - a.y) / l * depth_m, (b.x - a.x) / l * depth_m);
    tidy(&clip_half_plane(ring, Pt2::new(b.x + m.x, b.y + m.y), Pt2::new(a.x + m.x, a.y + m.y)))
}

fn average_lng(ring: &[LngLat]) -> f64 {
    if ring.is_empty() { return 0.0; }
    ring.iter().map(|p| p.lng).sum::<f64>() / ring.len() as f64
}
fn average_lat(ring: &[LngLat]) -> f64 {
    if ring.is_empty() { return 0.0; }
    ring.iter().map(|p| p.lat).sum::<f64>() / ring.len() as f64
}

struct FieldSeedResult {
    seeds: Vec<Pt2>,
    n_civic_anchors: usize,
    n_street_segments: usize,
    n_field_seeds: usize,
}

/// v0.3 prototype: place block seeds at local maxima of a pressure field
/// built from real anchors in `nbhd` -- see the module doc's v0.3 section
/// and `field.rs` for what's actually being ported from EC_FieldSolver.
fn field_guided_seeds(
    nbhd: &Neighborhood,
    local_poly: &[Pt2],
    origin: &LngLat,
    target: usize,
    prng: &mut Prng,
) -> FieldSeedResult {
    if target == 0 || local_poly.len() < 3 {
        return FieldSeedResult { seeds: vec![], n_civic_anchors: 0, n_street_segments: 0, n_field_seeds: 0 };
    }

    let (min_pt, max_pt) = bbox(local_poly);
    let w = (max_pt.x - min_pt.x).max(1.0);
    let h = (max_pt.y - min_pt.y).max(1.0);
    // Pad the field beyond the polygon's own bbox so a civic anchor or
    // street just outside the block-carving parcel still pulls seeds
    // toward that edge, not just anchors strictly inside it.
    let pad = w.max(h) * 0.15;
    let field_min = Pt2::new(min_pt.x - pad, min_pt.y - pad);
    let field_max = Pt2::new(max_pt.x + pad, max_pt.y + pad);
    let diag = ((w + 2.0 * pad).powi(2) + (h + 2.0 * pad).powi(2)).sqrt();
    // Aim for roughly 80 cells across the diagonal -- fine enough to find
    // real local maxima, coarse enough to stay fast on a large site.
    let cell_size = (diag / 80.0).max(3.0);

    let mut field = Field::new(field_min, field_max, cell_size);
    let mut n_civic_anchors = 0;
    let mut n_street_segments = 0;

    for p in &nbhd.parcels {
        if p.spec.as_deref().map(|s| s.starts_with("CIVIC")).unwrap_or(false) {
            let anchor_lnglat = average_centroid(&p.polygon.outer);
            let anchor_local = lnglat_to_local(&anchor_lnglat, origin);
            field.paint_gaussian(anchor_local, 45.0, 1.0);
            n_civic_anchors += 1;
        }
    }
    for street in &nbhd.streets {
        for pair in street.centerline.windows(2) {
            let a = lnglat_to_local(&pair[0], origin);
            let b = lnglat_to_local(&pair[1], origin);
            field.paint_segment(a, b, 18.0, 0.6);
            n_street_segments += 1;
        }
    }

    if n_civic_anchors == 0 && n_street_segments == 0 {
        return FieldSeedResult { seeds: vec![], n_civic_anchors, n_street_segments, n_field_seeds: 0 };
    }
    field.normalize();

    let poly_area = area(local_poly);
    let min_separation = (poly_area / target as f64).sqrt() * 0.6;
    let field_seeds = field.find_seeds(local_poly, target, 0.12, min_separation);
    let n_field_seeds = field_seeds.len();

    let mut seeds = field_seeds;
    if seeds.len() < target {
        // The field tells us where pressure IS, not where the parcel still
        // has usable room once target exceeds the number of real anchors
        // -- fill remaining slots with stratified seeding, rejecting any
        // candidate that would crowd a seed the field already placed.
        let extra = stratified_seeds(local_poly, target * 2, 0.6, prng);
        for p in extra {
            if seeds.len() >= target { break; }
            if seeds.iter().all(|&q| q.dist(p) >= min_separation * 0.6) {
                seeds.push(p);
            }
        }
    }

    FieldSeedResult { seeds, n_civic_anchors, n_street_segments, n_field_seeds }
}
