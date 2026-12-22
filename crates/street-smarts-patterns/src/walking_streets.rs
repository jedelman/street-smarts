//! The streets between blocks, as a network.
//!
//! P37 leaves a street's width between every two blocks and, until 2026-12-22,
//! nothing said it was a street: P52 drew its paths from block center to block
//! center, through the houses' own ground, and 11,000 m² of gap was left blank.
//! Here each block is pushed out by half a street. Neighbors' outlines then meet
//! on the line down the middle, and those lines are the streets. They meet in
//! threes, because Voronoi cells do (P50 T Junctions).

use crate::convex_fill::{grow, tidy};
use crate::planar::{point_segment_distance, ring_to_local, Pt2};
use std::collections::BTreeMap;
use street_smarts_core::geometry::LngLat;
use street_smarts_core::nir::{Neighborhood, Parcel};

/// Ends this close are one corner.
const SNAP_M: f64 = 4.0;

#[derive(Debug, Clone)]
pub struct Lane {
    pub a: usize,
    pub b: usize,
    /// Blocks with a wall on it, by index.
    pub blocks: Vec<usize>,
    /// True for a walk between two park panels.
    pub crossing: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Lanes {
    pub nodes: Vec<Pt2>,
    pub lanes: Vec<Lane>,
}

impl Lanes {
    pub fn ends(&self, l: &Lane) -> (Pt2, Pt2) {
        (self.nodes[l.a], self.nodes[l.b])
    }
    pub fn length(&self, l: &Lane) -> f64 {
        self.nodes[l.a].dist(self.nodes[l.b])
    }
    /// Walking distance from one corner to every other.
    pub fn walk_from(&self, start: usize) -> Vec<f64> {
        let mut d = vec![f64::MAX; self.nodes.len()];
        d[start] = 0.0;
        let mut done = vec![false; self.nodes.len()];
        while let Some(u) = (0..d.len()).filter(|i| !done[*i] && d[*i] < f64::MAX).min_by(|x, y| d[*x].total_cmp(&d[*y])) {
            done[u] = true;
            for l in &self.lanes {
                let v = if l.a == u { l.b } else if l.b == u { l.a } else { continue };
                d[v] = d[v].min(d[u] + self.length(l));
            }
        }
        d
    }
}

fn node_at(p: Pt2, nodes: &mut Vec<(Pt2, usize)>) -> usize {
    match (0..nodes.len()).filter(|i| nodes[*i].0.dist(p) < SNAP_M).min_by(|x, y| nodes[*x].0.dist(p).total_cmp(&nodes[*y].0.dist(p))) {
        Some(i) => {
            let (q, n) = nodes[i];
            let k = n as f64;
            nodes[i] = (Pt2::new((q.x * k + p.x) / (k + 1.0), (q.y * k + p.y) / (k + 1.0)), n + 1);
            i
        }
        None => {
            nodes.push((p, 1));
            nodes.len() - 1
        }
    }
}

/// Streets `width_m` wide between `blocks` (convex rings, counter-clockwise),
/// with `crossings` added as they are.
pub fn between(blocks: &[Vec<Pt2>], crossings: &[(Pt2, Pt2)], width_m: f64) -> Lanes {
    let mut nodes: Vec<(Pt2, usize)> = Vec::new();
    let mut raw: Vec<(usize, usize, Option<usize>)> = Vec::new();
    for (k, b) in blocks.iter().enumerate() {
        let ring = tidy(&grow(&tidy(b), width_m / 2.0));
        let ids: Vec<usize> = ring.iter().map(|p| node_at(*p, &mut nodes)).collect();
        for i in 0..ids.len() {
            raw.push((ids[i], ids[(i + 1) % ids.len()], Some(k)));
        }
    }
    for (a, b) in crossings {
        let (a, b) = (node_at(*a, &mut nodes), node_at(*b, &mut nodes));
        raw.push((a, b, None));
    }
    let nodes: Vec<Pt2> = nodes.into_iter().map(|n| n.0).collect();
    // A corner partway along another block's edge splits that edge, so shared
    // stretches come out as the same pair of ends.
    let mut seen: BTreeMap<(usize, usize), Lane> = BTreeMap::new();
    for (a, b, block) in raw {
        if a == b {
            continue;
        }
        let (p, q) = (nodes[a], nodes[b]);
        let l = p.dist(q);
        let mut on: Vec<(f64, usize)> = (0..nodes.len())
            .filter(|i| *i != a && *i != b && point_segment_distance(nodes[*i], p, q) < SNAP_M * 0.6)
            .map(|i| (nodes[i].sub(p).dot(q.sub(p)) / (l * l), i))
            .filter(|(t, _)| *t > 0.0 && *t < 1.0)
            .collect();
        on.sort_by(|x, y| x.0.total_cmp(&y.0));
        let chain: Vec<usize> = std::iter::once(a).chain(on.into_iter().map(|x| x.1)).chain(std::iter::once(b)).collect();
        for w in chain.windows(2) {
            let key = (w[0].min(w[1]), w[0].max(w[1]));
            let lane = seen.entry(key).or_insert(Lane { a: key.0, b: key.1, blocks: vec![], crossing: block.is_none() });
            if let Some(k) = block {
                if !lane.blocks.contains(&k) {
                    lane.blocks.push(k);
                }
                lane.crossing = false;
            }
        }
    }
    let mut out = Lanes { nodes, lanes: seen.into_values().collect() };
    join_up(&mut out, blocks);
    out
}

/// The blocks of a neighborhood P37 has been over: their parcels, and their rings
/// counter-clockwise in local metres, in the same order.
pub fn blocks_of<'a>(nbhd: &'a Neighborhood, origin: &LngLat) -> (Vec<&'a Parcel>, Vec<Vec<Pt2>>) {
    let mut parcels: Vec<&Parcel> = nbhd.parcels.iter().filter(|p| p.spec.as_deref().is_some_and(|s| s.starts_with("BLOCK_"))).collect();
    parcels.sort_by(|a, b| a.id.cmp(&b.id));
    let rings = parcels
        .iter()
        .map(|p| {
            let mut r = ring_to_local(&p.polygon.outer, origin);
            if (0..r.len()).map(|i| { let (p, q) = (r[i], r[(i + 1) % r.len()]); p.x * q.y - q.x * p.y }).sum::<f64>() < 0.0 {
                r.reverse();
            }
            r
        })
        .collect();
    (parcels, rings)
}

/// Link any stretch of streets cut off from the rest, by the shortest straight
/// way that doesn't go through a block.
fn join_up(net: &mut Lanes, blocks: &[Vec<Pt2>]) {
    loop {
        let used: Vec<usize> = (0..net.nodes.len()).filter(|i| net.lanes.iter().any(|l| l.a == *i || l.b == *i)).collect();
        let Some(&first) = used.first() else { return };
        let d = net.walk_from(first);
        let (near, far): (Vec<usize>, Vec<usize>) = used.iter().partition(|i| d[**i] < f64::MAX);
        let through = |p: Pt2, q: Pt2| {
            (1..20).any(|k| {
                let t = k as f64 / 20.0;
                let m = Pt2::new(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
                blocks.iter().any(|b| crate::planar::point_in_polygon(m, b))
            })
        };
        let link = near
            .iter()
            .flat_map(|a| far.iter().map(move |b| (*a, *b)))
            .filter(|(a, b)| !through(net.nodes[*a], net.nodes[*b]))
            .min_by(|x, y| net.nodes[x.0].dist(net.nodes[x.1]).total_cmp(&net.nodes[y.0].dist(net.nodes[y.1])));
        match link {
            Some((a, b)) => net.lanes.push(Lane { a: a.min(b), b: a.max(b), blocks: vec![], crossing: false }),
            None => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Pt2> {
        vec![Pt2::new(x0, y0), Pt2::new(x1, y0), Pt2::new(x1, y1), Pt2::new(x0, y1)]
    }

    #[test]
    fn two_blocks_share_one_street_between_them() {
        let net = between(&[rect(0.0, 0.0, 50.0, 50.0), rect(60.0, 0.0, 110.0, 50.0)], &[], 10.0);
        let shared: Vec<&Lane> = net.lanes.iter().filter(|l| l.blocks.len() == 2).collect();
        assert_eq!(shared.len(), 1);
        assert_eq!(net.lanes.len(), 7);
        let (a, b) = net.ends(shared[0]);
        assert!((a.x - 55.0).abs() < 1e-6 && (b.x - 55.0).abs() < 1e-6);
    }

    #[test]
    fn a_long_block_is_split_where_the_others_corners_meet_it() {
        // Two blocks over one: a T junction, nothing doubled.
        let net = between(&[rect(0.0, 60.0, 50.0, 110.0), rect(60.0, 60.0, 110.0, 110.0), rect(0.0, 0.0, 110.0, 50.0)], &[], 10.0);
        let middle = net.nodes.iter().position(|p| p.dist(Pt2::new(55.0, 55.0)) < 1.0).expect("a corner at the T");
        assert_eq!(net.lanes.iter().filter(|l| l.a == middle || l.b == middle).count(), 3);
        assert_eq!(net.lanes.iter().filter(|l| l.blocks.len() == 2).count(), 3);
    }

    #[test]
    fn everything_is_reachable() {
        let net = between(&[rect(0.0, 0.0, 50.0, 50.0), rect(120.0, 0.0, 170.0, 50.0)], &[], 10.0);
        assert!(net.walk_from(net.lanes[0].a).iter().all(|d| *d < f64::MAX));
    }
}
