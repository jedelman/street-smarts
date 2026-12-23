//! Filling an awkward site with convex blocks, all of it accounted for.
//!
//! A site has notches. Cutting a Voronoi cell to it leaves a concave piece, and
//! `planar::inset_convex` on a concave piece returns its kernel or nothing: on
//! the Eastside site that lost seven blocks of fourteen, and two thirds of the
//! ground (2026-12-22). So inset the cell first, while it is convex, and then
//! cut it back from whatever it runs into, one straight cut at a time, keeping
//! the cut that costs least. What each cut takes off is tried again on its own.
//! Everything that comes out is convex, inside the site, clear of the parks, and
//! set back from every edge it meets.

use crate::planar::{area, clip_half_plane, inset_convex, point_segment_distance, Pt2};

/// The radius of the largest circle in a convex ring.
pub fn inradius(ring: &[Pt2]) -> f64 {
    let (mut lo, mut hi) = (0.0, 500.0);
    for _ in 0..40 {
        let mid = (lo + hi) / 2.0;
        if inset_convex(ring, mid).len() >= 3 { lo = mid } else { hi = mid }
    }
    lo
}

/// Drop repeated points, so a clipped ring has only real edges.
pub fn tidy(ring: &[Pt2]) -> Vec<Pt2> {
    let mut out: Vec<Pt2> = Vec::new();
    for &p in ring {
        if out.last().is_none_or(|q: &Pt2| q.dist(p) > 0.02) {
            out.push(p);
        }
    }
    while out.len() > 1 && out[0].dist(out[out.len() - 1]) <= 0.02 {
        out.pop();
    }
    out
}

/// A ring with the corners that move it less than `tol_m` taken out (Douglas and
/// Peucker's way), so a curved edge is a few straight ones.
pub fn plainer(ring: &[Pt2], tol_m: f64) -> Vec<Pt2> {
    fn keep(pts: &[Pt2], tol: f64, out: &mut Vec<Pt2>) {
        let (a, b) = (pts[0], pts[pts.len() - 1]);
        let far = (1..pts.len() - 1).map(|i| (i, point_segment_distance(pts[i], a, b))).max_by(|x, y| x.1.total_cmp(&y.1));
        match far {
            Some((i, d)) if d > tol => {
                keep(&pts[..=i], tol, out);
                keep(&pts[i..], tol, out);
            }
            _ => out.push(a),
        }
    }
    let r = tidy(ring);
    if r.len() < 5 {
        return r;
    }
    // Two corners surely worth keeping: the first, and the one farthest from it.
    let j = (1..r.len()).max_by(|x, y| r[0].dist(r[*x]).total_cmp(&r[0].dist(r[*y]))).unwrap_or(1);
    let mut out = Vec::new();
    keep(&r[..=j], tol_m, &mut out);
    let mut back = r[j..].to_vec();
    back.push(r[0]);
    keep(&back, tol_m, &mut out);
    if out.len() >= 3 { out } else { r }
}

/// The part of `a`-`b` inside a convex counter-clockwise ring.
fn segment_within(a: Pt2, b: Pt2, ring: &[Pt2]) -> Option<(Pt2, Pt2)> {
    let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
    let d = b.sub(a);
    for i in 0..ring.len() {
        let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
        let n = Pt2::new(-(q.y - p.y), q.x - p.x); // points into the ring
        let (s, v) = (a.sub(p).dot(n), d.dot(n));
        if v.abs() < 1e-12 {
            if s <= 0.0 { return None; }
        } else if v > 0.0 {
            lo = lo.max(-s / v);
        } else {
            hi = hi.min(-s / v);
        }
    }
    (hi - lo > 1e-9).then(|| (Pt2::new(a.x + d.x * lo, a.y + d.y * lo), Pt2::new(a.x + d.x * hi, a.y + d.y * hi)))
}

/// How far the segment `a`-`b` is from a convex ring; 0 if it runs into it.
fn clearance(a: Pt2, b: Pt2, ring: &[Pt2]) -> f64 {
    if segment_within(a, b, ring).is_some() {
        return 0.0;
    }
    let corners = ring.iter().map(|p| point_segment_distance(*p, a, b)).fold(f64::MAX, f64::min);
    corners.min(edge_distance(a, ring)).min(edge_distance(b, ring))
}

/// A line the ring must stay to the left of, `off` metres clear of it.
type Cut = (Pt2, Pt2);
fn shifted(a: Pt2, b: Pt2, off: f64) -> Cut {
    let l = a.dist(b).max(1e-12);
    let n = Pt2::new(-(b.y - a.y) / l * off, (b.x - a.x) / l * off);
    (Pt2::new(a.x + n.x, a.y + n.y), Pt2::new(b.x + n.x, b.y + n.y))
}

/// Fill what is free of `cell` (convex, counter-clockwise, already set back from
/// its neighbors) with convex pieces: inside `site`, out of every one of `keep_out`,
/// `setback_m` from each edge they had to be cut back from, and `gap_m` from each
/// other. Pieces under `min_area_m2` are left out.
pub fn fill(cell: &[Pt2], site: &[Pt2], keep_out: &[Vec<Pt2>], setback_m: f64, gap_m: f64, min_area_m2: f64) -> Vec<Vec<Pt2>> {
    let mut out = Vec::new();
    let site = &plainer(site, 0.05 * setback_m);
    fill_into(cell, site, keep_out, (setback_m, gap_m, min_area_m2), 0, &mut out);
    out
}

fn fill_into(cell: &[Pt2], site: &[Pt2], keep_out: &[Vec<Pt2>], (setback, gap, min_area): (f64, f64, f64), depth: usize, out: &mut Vec<Vec<Pt2>>) {
    let mut region = tidy(cell);
    let mut cuts: Vec<(Vec<Pt2>, Cut)> = Vec::new(); // what the region was before each cut, and the cut
    let edges = |ring: &[Pt2]| -> Vec<Cut> { (0..ring.len()).map(|i| (ring[i], ring[(i + 1) % ring.len()])).collect() };
    let mut obstacles = edges(site);
    keep_out.iter().for_each(|k| obstacles.extend(edges(k)));
    for _ in 0..80 {
        if region.len() < 3 || area(&region) < min_area {
            break;
        }
        // Any edge that runs through the region, or closer to it than the setback.
        let hits: Vec<Cut> = obstacles.iter().copied().filter(|(a, b)| clearance(*a, *b, &region) < setback - 0.02).collect();
        if hits.is_empty() {
            break;
        }
        // Two ways to clear each: keep the ground on one side of its line, or the other.
        let best = hits
            .iter()
            .flat_map(|&(a, b)| [shifted(a, b, setback), shifted(b, a, setback)])
            .map(|c| (tidy(&clip_half_plane(&region, c.0, c.1)), c))
            .filter(|(r, _)| r.len() >= 3 && area(r) < area(&region) - 1e-6)
            .map(|(r, c)| { let v = usable(&r, site, keep_out); (r, c, v) })
            .max_by(|x, y| x.2.total_cmp(&y.2));
        let Some((next, cut, _)) = best else { region.clear(); break };
        cuts.push((region, cut));
        region = next;
    }
    if region.len() >= 3 && area(&region) >= min_area && is_free(&region, site, keep_out) {
        out.push(region);
    }
    if depth < 4 {
        for (before, (a, b)) in cuts {
            // The other side of the cut, a full gap away from the piece just kept.
            let c = shifted(b, a, gap);
            let rest = tidy(&clip_half_plane(&before, c.0, c.1));
            if rest.len() >= 3 && area(&rest) >= min_area {
                fill_into(&rest, site, keep_out, (setback, gap, min_area), depth + 1, out);
            }
        }
    }
}

/// A convex ring pushed out by `d`, mitred.
pub fn grow(ring: &[Pt2], d: f64) -> Vec<Pt2> {
    let n = ring.len();
    let line = |i: usize| {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        shifted(b, a, d)
    };
    (0..n)
        .map(|i| {
            let ((a, b), (p, q)) = (line((i + n - 1) % n), line(i));
            let (r, s) = (b.sub(a), q.sub(p));
            let den = r.x * s.y - r.y * s.x;
            if den.abs() < 1e-9 {
                return p2_mid(a, q, ring[i], d);
            }
            let t = ((p.x - a.x) * s.y - (p.y - a.y) * s.x) / den;
            Pt2::new(a.x + r.x * t, a.y + r.y * t)
        })
        .collect()
}
/// A corner so nearly straight that its two lines don't meet: just move it out.
fn p2_mid(a: Pt2, q: Pt2, at: Pt2, d: f64) -> Pt2 {
    let m = Pt2::new((a.x + q.x) / 2.0 - at.x, (a.y + q.y) / 2.0 - at.y);
    let l = m.len().max(1e-9);
    Pt2::new(at.x + m.x / l * d, at.y + m.y / l * d)
}

/// How much of `ground` (any simple ring) a convex counter-clockwise ring covers.
/// Cutting a notched ring this way can leave it doubled back along the cut, which
/// adds nothing to its area.
fn overlap(ground: &[Pt2], ring: &[Pt2]) -> f64 {
    let mut left = ground.to_vec();
    for i in 0..ring.len() {
        if left.len() < 3 {
            return 0.0;
        }
        left = clip_half_plane(&left, ring[i], ring[(i + 1) % ring.len()]);
    }
    if left.len() < 3 { 0.0 } else { area(&left) }
}
/// How much of a convex ring is free ground.
fn usable(ring: &[Pt2], site: &[Pt2], keep_out: &[Vec<Pt2>]) -> f64 {
    overlap(site, ring) - keep_out.iter().map(|k| overlap(k, ring)).sum::<f64>()
}
fn is_free(ring: &[Pt2], site: &[Pt2], keep_out: &[Vec<Pt2>]) -> bool {
    let a = area(ring);
    a > 0.0 && usable(ring, site, keep_out) > 0.995 * a
}

/// How far the nearest edge of `ring` is from `p`.
pub fn edge_distance(p: Pt2, ring: &[Pt2]) -> f64 {
    (0..ring.len()).map(|i| point_segment_distance(p, ring[i], ring[(i + 1) % ring.len()])).fold(f64::MAX, f64::min)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planar::point_in_polygon;
    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Pt2> {
        vec![Pt2::new(x0, y0), Pt2::new(x1, y0), Pt2::new(x1, y1), Pt2::new(x0, y1)]
    }

    #[test]
    fn open_ground_is_kept_whole() {
        let out = fill(&rect(20.0, 20.0, 80.0, 80.0), &rect(0.0, 0.0, 100.0, 100.0), &[], 5.0, 10.0, 100.0);
        assert_eq!(out.len(), 1);
        assert!((area(&out[0]) - 3600.0).abs() < 1e-6);
    }

    #[test]
    fn a_notched_site_loses_only_the_gaps() {
        // An L: a 200 m square with its top right quarter missing. The old way,
        // inset_convex on the L, keeps a quarter of it at most.
        let l = vec![Pt2::new(0.0, 0.0), Pt2::new(200.0, 0.0), Pt2::new(200.0, 100.0), Pt2::new(100.0, 100.0), Pt2::new(100.0, 200.0), Pt2::new(0.0, 200.0)];
        let out = fill(&rect(-50.0, -50.0, 250.0, 250.0), &l, &[], 5.0, 10.0, 500.0);
        let total: f64 = out.iter().map(|r| area(r)).sum();
        assert_eq!(out.len(), 2, "{out:?}");
        // The most there is to have: 190 x 90 along the bottom, 90 x 90 above it.
        assert!((total - 25_200.0).abs() < 1.0, "{total}");
        for r in &out {
            assert!(r.iter().all(|p| point_in_polygon(*p, &l) && edge_distance(*p, &l) > 4.9), "{r:?}");
        }
    }

    #[test]
    fn a_curved_edge_doesnt_stop_it() {
        let mut site = vec![Pt2::new(0.0, 0.0), Pt2::new(100.0, 0.0), Pt2::new(100.0, 80.0)];
        site.extend((0..=60).map(|i| { let t = i as f64 / 60.0; Pt2::new(100.0 - 100.0 * t, 80.0 + 12.0 * (std::f64::consts::PI * t).sin()) }));
        assert!(plainer(&site, 0.5).len() < 16);
        let out = fill(&rect(-20.0, -20.0, 120.0, 120.0), &site, &[], 10.0, 10.0, 500.0);
        assert!(out.iter().map(|r| area(r)).sum::<f64>() > 5000.0, "{out:?}");
    }

    #[test]
    fn a_sharp_corner_near_an_edge_isnt_a_collision() {
        // The point of the wedge is 10.5 m from the end wall: clear enough.
        let wedge = vec![Pt2::new(12.0, 40.0), Pt2::new(89.5, 50.0), Pt2::new(12.0, 60.0)];
        let out = fill(&wedge, &rect(0.0, 0.0, 100.0, 100.0), &[], 10.0, 10.0, 100.0);
        assert_eq!(out.len(), 1);
        assert!((area(&out[0]) - area(&wedge)).abs() < 1e-6);
    }

    #[test]
    fn a_small_lobe_of_a_big_cell_is_found() {
        // 100 m of ground at the end of a cell half a kilometre across.
        let out = fill(&rect(-400.0, -400.0, 100.0, 400.0), &rect(0.0, 0.0, 300.0, 100.0), &[], 10.0, 10.0, 500.0);
        assert_eq!(out.len(), 1);
        assert!((area(&out[0]) - 90.0 * 80.0).abs() < 1.0, "{}", area(&out[0]));
    }

    #[test]
    fn a_park_is_built_round_never_on() {
        let park = rect(80.0, -10.0, 110.0, 210.0);
        let out = fill(&rect(5.0, 5.0, 195.0, 195.0), &rect(0.0, 0.0, 200.0, 200.0), &[park.clone()], 10.0, 10.0, 500.0);
        assert_eq!(out.len(), 2);
        assert!(out.iter().flatten().all(|p| edge_distance(*p, &park) > 9.9));
    }

    #[test]
    fn growing_undoes_insetting() {
        let r = rect(0.0, 0.0, 50.0, 30.0);
        assert!((area(&grow(&inset_convex(&r, 5.0), 5.0)) - 1500.0).abs() < 1e-6);
        assert!((inradius(&r) - 15.0).abs() < 1e-3);
    }
}
