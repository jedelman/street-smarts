//! P61's other way of making squares: a chain of them along the walking streets.
//!
//! P61 used to drop its squares inside blocks. Jason, 2026-12-22: "Making it more
//! like Barcelona would be nice - chains of plazas connected by walking streets".
//! So a square is made in one of two ways. Where two blocks face each other across a
//! walking street and the wall is about the length of a square, one of them is set
//! back until the street is a square's width from wall to wall. Where three walking
//! streets meet, one block gives up its corner: P61 wants its squares "along the
//! intersection of the paths which people use most often". The streets run on
//! through to the next one, and every block stays convex.
//!
//! How big and how far apart is measured from El Born, on OpenStreetMap's map of
//! it (© OpenStreetMap contributors, ODbL, read 2026-12-22): 18 squares in 25 ha,
//! the middle one 641 m² and about 24 by 41 m, 73 m from its nearest neighbor.
//! The width isn't El Born's but Alexander's, 60 feet, which is less.

use crate::convex_fill::{inradius, tidy};
use crate::planar::{clip_half_plane, convex_hull, point_segment_distance, Pt2};
use crate::walking_streets::{Lane, Lanes};

/// A block set back for a square still has houses 15 m deep round a court.
const KEEP_INRADIUS_M: f64 = 20.0;
/// Walls shorter than this make a corner, longer a street. El Born's middle
/// square is 41 m long.
const LENGTH_M: (f64, f64) = (24.0, 62.0);
/// The most a square may be from the nearest other, in spacings: El Born's loneliest
/// is 159 m from its neighbor, where the middle one is 73 m.
const REACH: f64 = 159.0 / 73.0;

#[derive(Debug, Clone)]
pub struct Square {
    pub ring: Vec<Pt2>,
    /// The block that made room for it.
    pub block: usize,
    /// At a meeting of streets, rather than along one.
    pub corner: bool,
    /// The square before it in the chain, and the walk between them.
    pub from: Option<(usize, f64)>,
    /// The street corners it can be left by, and how far each is.
    by: Vec<(usize, f64)>,
}

/// Make up to `most` squares, each `width_m` across the short way and at least
/// `spacing_m` on foot from the rest. Every square after the first is within
/// `REACH` times that of an earlier one, the nearest place first, so they make one chain.
pub fn chain(blocks: &mut [Vec<Pt2>], net: &Lanes, lane_width_m: f64, width_m: f64, spacing_m: f64, most: usize) -> Vec<Square> {
    let walks: Vec<Vec<f64>> = (0..net.nodes.len()).map(|n| net.walk_from(n)).collect();
    let walk = |x: &[(usize, f64)], y: &[(usize, f64)]| -> f64 {
        x.iter().flat_map(|p| y.iter().map(|q| p.1 + walks[p.0][q.0] + q.1)).fold(f64::MAX, f64::min)
    };
    let quiet = |l: &Lane| l.blocks.len() == 2 && !l.crossing;
    // Where a square could go: along a walking street, or where three of them meet.
    // The streets' ends stay put when a block gives way, so this holds all through.
    let mut places: Vec<(Vec<(usize, f64)>, Vec<usize>, Option<(Pt2, Pt2)>)> = Vec::new();
    for l in net.lanes.iter().filter(|l| quiet(l)) {
        let half = net.length(l) / 2.0;
        places.push((vec![(l.a, half), (l.b, half)], l.blocks.clone(), Some(net.ends(l))));
    }
    for i in 0..net.nodes.len() {
        let meeting: Vec<&Lane> = net.lanes.iter().filter(|l| l.a == i || l.b == i).collect();
        if meeting.len() == 3 && meeting.iter().all(|l| quiet(l)) {
            let mut round: Vec<usize> = meeting.iter().flat_map(|l| l.blocks.iter().copied()).collect();
            round.sort_unstable();
            round.dedup();
            places.push((vec![(i, 0.0)], round, None));
        }
    }
    let n = blocks.len().max(1) as f64;
    let center = blocks.iter().map(|b| crate::planar::centroid(b)).fold(Pt2::new(0.0, 0.0), |a, c| Pt2::new(a.x + c.x / n, a.y + c.y / n));

    let mut out: Vec<Square> = Vec::new();
    while out.len() < most {
        let mut best: Option<(f64, Square, Vec<Pt2>)> = None;
        for (by, round, along) in &places {
            let near = out.iter().enumerate().map(|(k, s)| (k, walk(by, &s.by))).min_by(|a, b| a.1.total_cmp(&b.1));
            let score = match near {
                None => -net.nodes[by[0].0].dist(center),
                Some((_, d)) if d < spacing_m || d > REACH * spacing_m => continue,
                Some((_, d)) => -d,
            };
            if best.as_ref().is_some_and(|b| b.0 >= score) {
                continue;
            }
            // The roomiest of the blocks round it gives way.
            let pick = round
                .iter()
                .filter_map(|&k| {
                    let (ring, rest) = match along {
                        Some(ends) => set_back(&blocks[k], *ends, lane_width_m, width_m)?,
                        None => {
                            let others: Vec<Pt2> = round.iter().filter(|j| **j != k).map(|&j| nearest(&blocks[j], net.nodes[by[0].0])).collect();
                            cut_corner(&blocks[k], net.nodes[by[0].0], &others, lane_width_m, width_m)?
                        }
                    };
                    Some((inradius(&rest), k, ring, rest))
                })
                .filter(|p| p.0 >= KEEP_INRADIUS_M)
                .max_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((_, block, ring, rest)) = pick {
                best = Some((score, Square { ring, block, corner: along.is_none(), from: near, by: by.clone() }, rest));
            }
        }
        let Some((_, square, rest)) = best else { break };
        blocks[square.block] = rest;
        out.push(square);
    }
    out
}

fn nearest(block: &[Pt2], to: Pt2) -> Pt2 {
    block.iter().copied().min_by(|a, b| a.dist(to).total_cmp(&b.dist(to))).unwrap_or(to)
}

/// A square where streets meet at `node`, by cutting `block`'s corner there: the
/// square, and what's left of the block. `others` are the other blocks' corners. None
/// if the corner has gone already, or the cut would leave a wall under 15 m.
fn cut_corner(block: &[Pt2], node: Pt2, others: &[Pt2], lane_width_m: f64, width_m: f64) -> Option<(Vec<Pt2>, Vec<Pt2>)> {
    let i = (0..block.len()).min_by(|x, y| block[*x].dist(node).total_cmp(&block[*y].dist(node)))?;
    let corner = block[i];
    if corner.dist(node) > lane_width_m || others.len() != 2 || others.iter().any(|o| o.dist(node) > lane_width_m) {
        return None;
    }
    let (before, after) = (block[(i + block.len() - 1) % block.len()], block[(i + 1) % block.len()]);
    let unit = |v: Pt2| { let l = v.len().max(1e-9); Pt2::new(v.x / l, v.y / l) };
    let (u, v) = (unit(before.sub(corner)), unit(after.sub(corner)));
    let n = unit(Pt2::new(u.x + v.x, u.y + v.y)); // into the block
    let from = others.iter().map(|o| o.sub(corner).dot(n)).fold(f64::MAX, f64::min);
    let depth = width_m + from; // `from` is negative: how far across the others are already
    if depth < 3.0 {
        return None;
    }
    let (p, q) = (depth / u.dot(n).max(0.2), depth / v.dot(n).max(0.2));
    if corner.dist(before) < p + 15.0 || corner.dist(after) < q + 15.0 {
        return None;
    }
    let c = Pt2::new(corner.x + u.x * p, corner.y + u.y * p);
    let d = Pt2::new(corner.x + v.x * q, corner.y + v.y * q);
    let rest = tidy(&clip_half_plane(block, c, d));
    let mut round = others.to_vec();
    round.extend([c, d]);
    let ring = convex_hull(&round);
    (rest.len() >= 3 && ring.len() == 4).then_some((ring, rest))
}

/// A square made on the lane `(a, b)` by setting `block` back: the square, and
/// what's left of the block. None if the wall there is too short or too long.
fn set_back(block: &[Pt2], (a, b): (Pt2, Pt2), lane_width_m: f64, width_m: f64) -> Option<(Vec<Pt2>, Vec<Pt2>)> {
    let m = Pt2::new((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
    // The block's wall on this street: the one nearest the middle of it that runs its way.
    let lane = b.sub(a);
    let (p, q) = (0..block.len())
        .map(|i| (block[i], block[(i + 1) % block.len()]))
        .filter(|(p, q)| q.sub(*p).dot(lane).abs() > 0.96 * p.dist(*q) * a.dist(b))
        .min_by(|x, y| point_segment_distance(m, x.0, x.1).total_cmp(&point_segment_distance(m, y.0, y.1)))?;
    let l = p.dist(q);
    if point_segment_distance(m, p, q) > lane_width_m || !(LENGTH_M.0..=LENGTH_M.1).contains(&l) {
        return None;
    }
    // The block is on the left of its own wall.
    let n = Pt2::new(-(q.y - p.y) / l, (q.x - p.x) / l);
    let off = |c: Pt2, o: f64| Pt2::new(c.x + n.x * o, c.y + n.y * o);
    let back = width_m - lane_width_m;
    let rest = tidy(&clip_half_plane(block, off(p, back), off(q, back)));
    let ring = vec![off(p, -lane_width_m), off(q, -lane_width_m), off(q, back), off(p, back)];
    (rest.len() >= 3).then_some((ring, rest))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planar::area;
    use crate::walking_streets::between;

    /// A grid of 60 m blocks on 10 m streets, staggered like brickwork.
    fn town(nx: usize, ny: usize) -> Vec<Vec<Pt2>> {
        (0..ny)
            .flat_map(|j| {
                (0..nx).map(move |i| {
                    let (x, y) = (i as f64 * 70.0 + (j % 2) as f64 * 35.0, j as f64 * 70.0);
                    vec![Pt2::new(x, y), Pt2::new(x + 60.0, y), Pt2::new(x + 60.0, y + 60.0), Pt2::new(x, y + 60.0)]
                })
            })
            .collect()
    }

    /// The least a shape measures across, in any direction.
    fn across(ring: &[Pt2]) -> f64 {
        (0..ring.len())
            .map(|i| {
                let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
                let n = Pt2::new(-(q.y - p.y) / p.dist(q), (q.x - p.x) / p.dist(q));
                ring.iter().map(|r| r.sub(p).dot(n).abs()).fold(0.0, f64::max)
            })
            .fold(f64::MAX, f64::min)
    }

    #[test]
    fn squares_are_no_wider_than_sixty_feet_and_one_walk_apart() {
        let mut blocks = town(6, 6);
        let before: f64 = blocks.iter().map(|b| area(b)).sum();
        let net = between(&blocks, &[], 10.0);
        let squares = chain(&mut blocks, &net, 10.0, 18.3, 73.0, 14);
        assert!(squares.len() >= 10, "{}", squares.len());
        for (i, s) in squares.iter().enumerate() {
            assert!((12.0..=18.4).contains(&across(&s.ring)), "{:?}", s);
            assert_eq!(s.from.is_none(), i == 0);
            assert!(s.from.is_none_or(|(k, d)| k < i && (73.0..=159.0).contains(&d)));
        }
        // Every square cost some block some ground, and every block is still convex.
        assert!(before - blocks.iter().map(|b| area(b)).sum::<f64>() > 100.0 * squares.len() as f64);
        for b in &blocks {
            assert!((area(&convex_hull(b)) - area(b)).abs() < 1e-6);
        }
    }

    #[test]
    fn a_square_never_stands_on_a_building() {
        let mut blocks = town(5, 5);
        let net = between(&blocks, &[], 10.0);
        for s in chain(&mut blocks, &net, 10.0, 18.3, 73.0, 20) {
            let c = crate::planar::centroid(&s.ring);
            assert!(blocks.iter().all(|b| !crate::planar::point_in_polygon(c, b)));
        }
    }

    #[test]
    fn a_block_too_small_for_a_court_keeps_its_ground() {
        let mut blocks = vec![vec![Pt2::new(0.0, 0.0), Pt2::new(40.0, 0.0), Pt2::new(40.0, 30.0), Pt2::new(0.0, 30.0)], vec![Pt2::new(0.0, 40.0), Pt2::new(40.0, 40.0), Pt2::new(40.0, 70.0), Pt2::new(0.0, 70.0)]];
        let net = between(&blocks, &[], 10.0);
        assert!(chain(&mut blocks, &net, 10.0, 18.3, 73.0, 5).is_empty());
    }
}
