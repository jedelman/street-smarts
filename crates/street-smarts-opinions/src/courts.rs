//! Courts shared by a row of houses.
//!
//! A courtyard used to be a hole in one building. Once `g01_a_front_of_its_own`
//! cuts the block into houses, the same court is walled by many buildings, and a
//! detector looking for a hole finds none. This finds those courts by block, so
//! P115 and P41 judge the same ground they judged before the cut.

use std::collections::BTreeMap;
use street_smarts_core::geometry::{haversine_m, point_to_polyline_m, LngLat};
use street_smarts_core::nir::{Building, Neighborhood, OpenSpace, OpenSpaceKind, OpeningKind};

/// One court and the houses round it.
pub struct SharedCourt<'a> {
    pub block: &'a str,
    pub houses: Vec<&'a Building>,
    /// The court itself, when the plan still carries it as open space.
    pub ground: Option<&'a OpenSpace>,
}

impl SharedCourt<'_> {
    /// Ground-floor doors opening onto the court, over all its houses.
    pub fn doors(&self) -> usize {
        self.houses
            .iter()
            .map(|b| b.openings.iter().filter(|o| o.kind == OpeningKind::Door && !o.on_hole && b.is_court_wall(o.ring_index)).count())
            .sum()
    }
    pub fn center(&self) -> LngLat {
        if let Some(o) = self.ground {
            return o.polygon.centroid();
        }
        let n = self.houses.len().max(1) as f64;
        let (mut lng, mut lat) = (0.0, 0.0);
        for b in &self.houses {
            let c = b.polygon.centroid();
            lng += c.lng / n;
            lat += c.lat / n;
        }
        LngLat::new(lng, lat)
    }
}

/// Every court with houses on it, in block order.
pub fn shared_courts(n: &Neighborhood) -> Vec<SharedCourt<'_>> {
    let mut by_block: BTreeMap<&str, Vec<&Building>> = BTreeMap::new();
    for b in &n.buildings {
        if let Some(row) = b.row.as_ref().filter(|r| !r.court_walls.is_empty()) {
            by_block.entry(row.block.as_str()).or_default().push(b);
        }
    }
    by_block
        .into_iter()
        .map(|(block, houses)| {
            let id = houses[0].parcel_id.as_ref().map(|p| format!("{p}_P107_courtyard"));
            let ground = id.and_then(|id| n.open_space.iter().find(|o| o.id == id));
            SharedCourt { block, houses, ground }
        })
        .collect()
}

/// Length of outer-ring edge `i`, in meters.
pub fn edge_len_m(b: &Building, i: usize) -> f64 {
    match (b.polygon.outer.get(i), b.polygon.outer.get(i + 1)) {
        (Some(p), Some(q)) => haversine_m(p, q),
        _ => 0.0,
    }
}

/// How deep a house in a row is: its longest shared wall. `None` for a building
/// that shares none.
pub fn row_depth_m(b: &Building) -> Option<f64> {
    let row = b.row.as_ref()?;
    row.party_walls.iter().map(|i| edge_len_m(b, *i)).fold(None, |m: Option<f64>, x| Some(m.map_or(x, |m| m.max(x))))
}

/// Is this the court inside a block, rather than a square anyone crosses?
pub fn is_court(o: &OpenSpace) -> bool {
    o.id.ends_with("_P107_courtyard")
}

/// The land a block's homes share: what P37 set aside for them, or the courts
/// inside the block.
pub fn common_land<'a>(n: &'a Neighborhood, block_id: &str) -> Vec<&'a OpenSpace> {
    let (own, inside) = (format!("{block_id}_common"), format!("{block_id}_"));
    n.open_space
        .iter()
        .filter(|o| (o.kind == OpenSpaceKind::Common && o.id == own) || (is_court(o) && o.id.starts_with(&inside)))
        .collect()
}

/// Metres from `p` to a piece of open ground: 0 on it.
pub fn distance_to(o: &OpenSpace, p: &LngLat) -> f64 {
    let r = &o.polygon.outer;
    let mut inside = false;
    for i in 0..r.len() {
        let (a, b) = (&r[i], &r[(i + 1) % r.len()]);
        if (a.lat > p.lat) != (b.lat > p.lat) && p.lng < (b.lng - a.lng) * (p.lat - a.lat) / (b.lat - a.lat) + a.lng {
            inside = !inside;
        }
    }
    if inside { 0.0 } else { point_to_polyline_m(p, r) }
}
