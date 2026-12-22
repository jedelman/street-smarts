//! Shared "which way does the public realm lie" geometry.
//!
//! Both `p221_natural_doors_and_windows` (door placement) and
//! `p127_intimacy_gradient` (the public-to-private depth axis) need the
//! same underlying fact about a building: which direction, among the real
//! streets and open space this pipeline already has, is "outward toward
//! the public realm." Before this module existed, that logic was a private
//! function duplicated inside `p221_natural_doors_and_windows` -- with
//! `p127_intimacy_gradient` now running BEFORE P221 in the pipeline
//! (Alexander's own numbering: 107 < 127 < 129 < 131 < 221, no reordering
//! needed), a second independent copy would have meant two operators
//! solving the identical problem with code that could silently drift
//! apart. This is the one shared implementation both now call.

use crate::planar::{local_to_lnglat, ring_to_local, Pt2};
use street_smarts_core::geometry::{haversine_m, LngLat};
use street_smarts_core::nir::{Building, Neighborhood};

/// Nearest point on any street centerline or open-space centroid to a
/// building's centroid -- real pipeline data, not a guess, for "which
/// direction is the public realm."
///
/// A house in a row (`g01_a_front_of_its_own`) already knows which wall is its
/// front, so its answer is a point straight out from the middle of that wall.
/// Without this, the nearest open space to most of them is the court behind.
pub fn nearest_public_realm_point(nbhd: &Neighborhood, b: &Building) -> Option<LngLat> {
    if let Some(p) = out_from_front(b, 4.0) {
        return Some(p);
    }
    let bc = b.polygon.centroid();
    let mut best: Option<(f64, LngLat)> = None;
    for s in &nbhd.streets {
        for p in &s.centerline {
            let d = haversine_m(&bc, p);
            if best.map(|(bd, _)| d < bd).unwrap_or(true) {
                best = Some((d, *p));
            }
        }
    }
    for o in &nbhd.open_space {
        let c = o.polygon.centroid();
        let d = haversine_m(&bc, &c);
        if best.map(|(bd, _)| d < bd).unwrap_or(true) {
            best = Some((d, c));
        }
    }
    best.map(|(_, p)| p)
}

/// The point `out_m` straight out from the middle of a row house's front wall.
/// `None` for a building that isn't in a row.
pub fn out_from_front(b: &Building, out_m: f64) -> Option<LngLat> {
    let row = b.row.as_ref()?;
    let origin = b.polygon.centroid();
    let ring = ring_to_local(&b.polygon.outer, &origin);
    if ring.len() < 3 || row.front >= ring.len() {
        return None;
    }
    let (p, q) = (ring[row.front], ring[(row.front + 1) % ring.len()]);
    let len = p.dist(q).max(1e-9);
    // g01's rings run counter-clockwise, so outward is to the right of the edge.
    let n = Pt2::new((q.y - p.y) / len, -(q.x - p.x) / len);
    let mid = Pt2::new((p.x + q.x) / 2.0 + n.x * out_m, (p.y + q.y) / 2.0 + n.y * out_m);
    Some(local_to_lnglat(mid, &origin))
}
