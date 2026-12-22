//! P121 Path Shape -- walking streets that open out in the middle, on a plan that
//! bends.
//!
//! From Alexander, *A Pattern Language*, Pattern 121 (p. 589), via
//! patternlanguage.cc/Patterns/Path-Shape-(121): "Make a bulge in the middle of a
//! public path, and make the ends narrower, so that the path forms an enclosure
//! which is a place to stay, not just a place to pass through." And how: "to create
//! the shape of the path, move the building fronts into the right positions, and on
//! no account allow a set-back between the building and the path".
//!
//! # What it does
//!
//! It moves the ground, not the buildings on it, so nothing comes apart. Every
//! corner in the plan (houses, courts, blocks, squares, parks, streets) is moved by
//! the same smooth rule, and two houses that shared a wall still share it.
//!
//! 1. **The plan bends.** A long wave, `bend_m` to each side over `bend_length_m`,
//!    runs along the first long park and across it. It fades out toward the site's
//!    edge, which has its own shape already. This part isn't in Alexander's pattern:
//!    it's El Born's. Over any 150 m of a street there, the middle strays 3.5 m from
//!    straight at the median and 5.6 m at the upper quartile. In Gràcia, laid out as
//!    a grid, it's 0.6 and 1.0 (measured 2026-12-22 on OpenStreetMap, © OpenStreetMap
//!    contributors, ODbL). By the same measure a straight street under this bend
//!    strays 5.7 m at the median: one of El Born's curvier streets, not its typical one.
//! 2. **Walking streets open.** Between two corners, the fronts on each side step
//!    back a house at a time, most in the middle and not at all at the corners. The
//!    street gains `open_share` of its length in width, up to `open_max_m`. This part is
//!    Alexander's and not El Born's, whose streets are no wider in the middle.
//! 3. **Houses keep their depth.** A house is as deep as light reaches (P107), so
//!    whatever the first two take or give comes out of the court behind it.
//! 4. **The floor runs wall to wall.** Each walking street's whole floor is laid as
//!    `PAVING` ground cover, `{street id}_floor`: a street has one width in the data,
//!    and these don't.
//!
//! A stretch is left alone when a square already opens off its middle, when it's
//! shorter than `min_length_m`, or on any side whose block has no court to spare.
//!
//! # Caveats
//!
//! - Houses go slightly out of square, by the slope of the street in front of them.
//! - How much a street opens is ours. Alexander gives no figure here; he sends the
//!   reader to P123 Pedestrian Density for it.

use crate::convex_fill::{edge_distance, inradius, tidy};
use crate::g04_a_long_park_with_houses_on_both_sides::runs_of;
use crate::p172_garden_growing_wild::site_ring;
use crate::parameters::{ParamSpec, Parameters};
use crate::planar::{average_centroid, lnglat_to_local, local_to_lnglat, point_in_polygon, point_segment_distance, ring_to_local, Pt2};
use crate::prng::Prng;
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::geometry::{LngLat, Polygon, PolygonPart};
use street_smarts_core::nir::{GroundCover, Neighborhood, OpenSpaceKind, Parcel, Street};
use street_smarts_core::opinion::SourceCitation;

/// A square whose edge comes this close to a street's middle line opens off it.
const OPENS_WITHIN_M: f64 = 5.5;
/// Ground cover: a walking street's floor, from wall to wall.
pub const PAVING: &str = "paving";
/// Two corners this close are the same corner.
const SAME_M: f64 = 0.7;
/// How far along a court's wall one corner's correction reaches.
const EASE_M: f64 = 6.0;
/// How deep behind a front the ground moves with it: a house, and a step.
const HOUSE_M: f64 = 16.0;
/// The court's share: the ground past the house takes this long to come to rest.
const COURT_M: f64 = 9.0;
/// The least a court may be left, from its middle to its houses.
const COURT_RADIUS_M: f64 = 4.0;
/// Walking streets this wide run from wall to wall. A narrower one is a path.
const WALL_TO_WALL_M: f64 = 8.0;
/// The bend fades out over this much ground inside the site's edge.
const EDGE_FADE_M: f64 = 60.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct P121Params {
    pub bend_m: f64,
    pub bend_length_m: f64,
    pub open_share: f64,
    pub open_max_m: f64,
    pub min_length_m: f64,
}

impl Parameters for P121Params {
    fn schema() -> Vec<ParamSpec> {
        vec![
            ParamSpec::float("bend_m", "How far the plan's long wave carries a street to each side.", 0.0, 12.0, 8.0).with_unit("m"),
            ParamSpec::float("bend_length_m", "How long one full wave is.", 150.0, 600.0, 300.0).with_unit("m"),
            ParamSpec::float("open_share", "How much width a walking street gains in the middle, as a share of its length.", 0.0, 0.2, 0.1),
            ParamSpec::float("open_max_m", "The most width it gains.", 0.0, 14.0, 8.0).with_unit("m"),
            ParamSpec::float("min_length_m", "The shortest stretch between corners worth opening.", 15.0, 100.0, 35.0).with_unit("m"),
        ]
    }
    fn defaults() -> Self {
        Self { bend_m: 8.0, bend_length_m: 300.0, open_share: 0.1, open_max_m: 8.0, min_length_m: 35.0 }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![self.bend_m, self.bend_length_m, self.open_share, self.open_max_m, self.min_length_m]
    }
    fn from_vector(v: &[f64]) -> Self {
        let schema = Self::schema();
        let mut p = Self::defaults();
        for (i, slot) in [&mut p.bend_m, &mut p.bend_length_m, &mut p.open_share, &mut p.open_max_m, &mut p.min_length_m].into_iter().enumerate() {
            if let (Some(s), Some(x)) = (schema.get(i), v.get(i)) {
                *slot = s.clamp(*x);
            }
        }
        p
    }
}

/// One stretch of walking street, corner to corner, and how far each side steps back.
struct Stretch {
    from: Pt2,
    along: Pt2,
    len: f64,
    half: f64,
    left: f64,
    right: f64,
}

/// The rule every corner in the plan moves by.
struct Shape {
    middle: Pt2,
    d: Pt2,
    n: Pt2,
    bend: f64,
    k: f64,
    site: Vec<Pt2>,
    stretches: Vec<Stretch>,
    /// The court ends of the walls houses share, and what puts each back at its own
    /// distance from the front.
    depths: Vec<(Pt2, Pt2)>,
}

fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

impl Shape {
    fn moved(&self, p: Pt2) -> Pt2 {
        let to = self.carried(p);
        // A court's other corners go some of the way with the nearest wall's end, so a
        // short stretch of wall between them can't turn over.
        let near = self.depths.iter().map(|(c, by)| (c.dist(p), by)).min_by(|a, b| a.0.total_cmp(&b.0));
        let Some((far, by)) = near.filter(|(far, _)| *far < EASE_M) else { return to };
        let share = if far < SAME_M { 1.0 } else { 1.0 - far / EASE_M };
        Pt2::new(to.x + by.x * share, to.y + by.y * share)
    }

    fn carried(&self, p: Pt2) -> Pt2 {
        let r = p.sub(self.middle);
        let fade = if point_in_polygon(p, &self.site) { smooth(edge_distance(p, &self.site) / EDGE_FADE_M) } else { 0.0 };
        // Two waves that never quite line up, so no bend is the last one's twin.
        let wave = |x: f64| ((self.k * x).sin() + 0.35 * (1.7 * self.k * x).sin()) / 1.2;
        let across = fade * self.bend * wave(r.dot(self.d));
        let along = fade * self.bend * 0.8 * wave(r.dot(self.n));
        let mut to = Pt2::new(p.x + self.n.x * across + self.d.x * along, p.y + self.n.y * across + self.d.y * along);
        for s in &self.stretches {
            let q = p.sub(s.from);
            let (u, v) = (q.dot(s.along), s.along.x * q.y - s.along.y * q.x);
            let past = v.abs() - s.half - HOUSE_M;
            if u <= 0.0 || u >= s.len || past >= COURT_M {
                continue;
            }
            let rise = (std::f64::consts::PI * u / s.len).sin().powi(2);
            let side = (v / s.half).clamp(-1.0, 1.0);
            let back = (s.left - s.right) / 2.0 + side * (s.left + s.right) / 2.0;
            let out = back * rise * smooth(1.0 - past.max(0.0) / COURT_M);
            // Lean with the front, half of what would keep the house square to it.
            let slope = back * std::f64::consts::PI / s.len * (2.0 * std::f64::consts::PI * u / s.len).sin();
            let deep = (v.abs() - s.half).clamp(0.0, HOUSE_M + COURT_M) * smooth(1.0 - past.max(0.0) / COURT_M);
            let lean = -0.5 * slope * deep * v.signum();
            to = Pt2::new(to.x - s.along.y * out + s.along.x * lean, to.y + s.along.x * out + s.along.y * lean);
        }
        to
    }
}

/// `ring` with every one of `corners` that lies on it made a corner of it too, and
/// no edge longer than `step`. What touched before then still touches after.
fn with_corners(ring: &[Pt2], corners: &[Pt2], step: f64, closed: bool) -> Vec<Pt2> {
    const ON_M: f64 = 0.6;
    let mut out = Vec::new();
    let last = if closed { ring.len() } else { ring.len().saturating_sub(1) };
    for i in 0..last {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        let l = a.dist(b);
        let mut at: Vec<(f64, Pt2)> = vec![(0.0, a)];
        if l > 0.05 {
            let d = Pt2::new((b.x - a.x) / l, (b.y - a.y) / l);
            at.extend(corners.iter().filter(|p| point_segment_distance(**p, a, b) < ON_M).map(|p| (p.sub(a).dot(d), *p)).filter(|(s, _)| *s > 0.3 && *s < l - 0.3));
            at.sort_by(|x, y| x.0.total_cmp(&y.0));
            at.dedup_by(|x, y| x.0 - y.0 < 0.05);
            // On the edge itself, so an outline keeps its own line where it differs.
            for (s, p) in at.iter_mut() {
                *p = Pt2::new(a.x + d.x * *s, a.y + d.y * *s);
            }
            let mut fine = Vec::new();
            for j in 0..at.len() {
                let (s, p) = at[j];
                let e = at.get(j + 1).map_or(l, |x| x.0);
                let m = ((e - s) / step).ceil().max(1.0) as usize;
                fine.push(p);
                fine.extend((1..m).map(|k| { let t = s + (e - s) * k as f64 / m as f64; Pt2::new(a.x + d.x * t, a.y + d.y * t) }));
            }
            out.extend(fine);
        } else {
            out.push(a);
        }
    }
    if !closed {
        out.extend(ring.last());
    }
    out
}

pub struct P121PathShape;

impl PatternOperator for P121PathShape {
    type Params = P121Params;

    fn name(&self) -> &'static str {
        "p121_path_shape"
    }
    fn description(&self) -> &'static str {
        "Pattern 121: walking streets open out in the middle by moving the building fronts, on a plan that bends the way El Born's does."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "alexander_apl_p121".into(),
            display: "Alexander et al., A Pattern Language, Pattern 121 (Path Shape)".into(),
            url: Some("https://patternlanguage.cc/Patterns/Path-Shape-(121)".into()),
        }
    }

    fn apply(&self, nbhd: &Neighborhood, _parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        let ring = site_ring(nbhd).ok_or("p121: no site ring, so no edge to fade out toward.")?;
        if nbhd.buildings.is_empty() || !nbhd.streets.iter().any(|s| s.classification.as_deref() == Some("pedestrian")) {
            return Err("p121: needs walking streets with buildings on them.".into());
        }
        let origin = average_centroid(&ring);
        let site = tidy(&ring_to_local(&ring, &origin));
        let runs = runs_of(nbhd, &origin);
        let (middle, d) = match runs.first() {
            Some(r) => { let l = r.from.dist(r.to).max(1e-9); (r.middle(), Pt2::new((r.to.x - r.from.x) / l, (r.to.y - r.from.y) / l)) }
            None => (Pt2::new(0.0, 0.0), Pt2::new(1.0, 0.0)),
        };
        // The plan's own parcels. The lots the city has on record lie under them, and stay put.
        let ours = |p: &&Parcel| p.spec.is_some();
        let blocks: Vec<Vec<Pt2>> = nbhd.parcels.iter().filter(ours).map(|p| tidy(&ring_to_local(&p.polygon.outer, &origin))).filter(|r| r.len() >= 3).collect();
        // How far the ground behind a front can step back and leave a court.
        let room = |p: Pt2| {
            blocks.iter().find(|b| point_in_polygon(p, b)).map_or(0.0, |b| {
                let ccw: Vec<Pt2> = if (0..b.len()).map(|i| { let (a, c) = (b[i], b[(i + 1) % b.len()]); a.x * c.y - c.x * a.y }).sum::<f64>() < 0.0 { b.iter().rev().copied().collect() } else { b.clone() };
                (inradius(&ccw) - HOUSE_M - COURT_RADIUS_M).max(0.0)
            })
        };
        let squares: Vec<Vec<Pt2>> = nbhd.open_space.iter()
            .filter(|o| o.kind == OpenSpaceKind::Plaza && !o.id.ends_with("_courtyard"))
            .map(|o| ring_to_local(&o.polygon.outer, &origin)).collect();

        let mut prng = Prng::new(seed ^ 0x1210);
        let mut stretches = Vec::new();
        let (mut short, mut squared, mut tight) = (0, 0, 0);
        for s in nbhd.streets.iter().filter(|s| s.classification.as_deref() == Some("pedestrian") && s.centerline.len() == 2) {
            let (a, b) = (lnglat_to_local(&s.centerline[0], &origin), lnglat_to_local(&s.centerline[1], &origin));
            let len = a.dist(b);
            let share = 0.3 + 0.4 * prng.next_f64();
            if len < params.min_length_m {
                short += 1;
                continue;
            }
            let along = Pt2::new((b.x - a.x) / len, (b.y - a.y) / len);
            let at = |t: f64, o: f64| Pt2::new(a.x + along.x * len * t - along.y * o, a.y + along.y * len * t + along.x * o);
            let opens = |q: &Vec<Pt2>| (0..=20).any(|i| { let p = at(0.25 + 0.025 * i as f64, 0.0); point_in_polygon(p, q) || edge_distance(p, q) <= OPENS_WITHIN_M });
            if squares.iter().any(opens) {
                squared += 1;
                continue;
            }
            let half = s.row_width_m.unwrap_or(10.0) / 2.0;
            let gain = (params.open_share * len).min(params.open_max_m);
            let left = (gain * share).min(room(at(0.5, half + 4.0)));
            let right = (gain * (1.0 - share)).min(room(at(0.5, -half - 4.0)));
            if left + right < 1.0 {
                tight += 1;
                continue;
            }
            stretches.push(Stretch { from: a, along, len, half, left, right });
        }
        let opened = stretches.len();
        let widest = stretches.iter().map(|s| 2.0 * s.half + s.left + s.right).fold(0.0, f64::max);
        let mut shape = Shape { depths: vec![], middle, d, n: Pt2::new(-d.y, d.x), bend: params.bend_m, k: 2.0 * std::f64::consts::PI / params.bend_length_m, site, stretches };

        let local = |r: &[LngLat]| -> Vec<Pt2> { r.iter().map(|p| lnglat_to_local(p, &origin)).collect() };
        let mut depths: Vec<(Pt2, Pt2)> = Vec::new();
        for b in &nbhd.buildings {
            let Some(row) = &b.row else { continue };
            let r = local(&b.polygon.outer);
            let r = if r.len() > 1 && r[0].dist(r[r.len() - 1]) < 0.01 { &r[..r.len() - 1] } else { &r[..] };
            if row.front >= r.len() {
                continue;
            }
            let front = [r[row.front], r[(row.front + 1) % r.len()]];
            for w in row.party_walls.iter().filter(|w| **w < r.len()) {
                let (a, b) = (r[*w], r[(*w + 1) % r.len()]);
                let at_front = |p: Pt2| front.iter().any(|f| f.dist(p) < 0.05);
                let (f, c) = match (at_front(a), at_front(b)) {
                    (true, false) => (a, b),
                    (false, true) => (b, a),
                    _ => continue,
                };
                if depths.iter().any(|(d, _)| d.dist(c) < SAME_M) {
                    continue;
                }
                let (f2, c2) = (shape.carried(f), shape.carried(c));
                let by = f.dist(c) / f2.dist(c2).max(1e-9) - 1.0;
                depths.push((c, Pt2::new((c2.x - f2.x) * by, (c2.y - f2.y) * by)));
            }
        }
        shape.depths = depths;
        // A house at a sharp corner can have no room for all of it. It gives some back,
        // and the last round gives back everything, which is the smooth rule alone.
        let outlines: Vec<Vec<Pt2>> = nbhd.buildings.iter().filter(|b| b.row.is_some()).map(|b| tidy(&local(&b.polygon.outer)))
            .chain(nbhd.open_space.iter().filter(|o| o.id.ends_with("_courtyard")).map(|o| tidy(&local(&o.polygon.outer))))
            .collect();
        for round in 1..=6 {
            let turned: Vec<Pt2> = outlines.iter().filter(|r| turns_over(r, &r.iter().map(|p| shape.moved(*p)).collect::<Vec<_>>())).flatten().copied().collect();
            if turned.is_empty() {
                break;
            }
            let keep = if round < 6 { 0.5 } else { 0.0 };
            for (_, by) in shape.depths.iter_mut().filter(|(c, _)| turned.iter().any(|p| p.dist(*c) < EASE_M)) {
                *by = Pt2::new(by.x * keep, by.y * keep);
            }
        }
        let moved = |r: &[Pt2]| -> Vec<LngLat> { r.iter().map(|p| local_to_lnglat(shape.moved(*p), &origin)).collect() };
        let corners: Vec<Pt2> = nbhd.buildings.iter().flat_map(|b| b.polygon.parts_view().into_iter().flat_map(|p| std::iter::once(p.outer).chain(p.holes))).flat_map(|r| local(&r)).collect();
        // An outline that has to follow others gains their corners; a house keeps its own.
        let bent = |ring: &[LngLat], step: f64| -> Vec<LngLat> {
            let r = local(ring);
            let closed = r.len() > 1 && r[0].dist(r[r.len() - 1]) < 0.01;
            let open = if closed { &r[..r.len() - 1] } else { &r[..] };
            let near: Vec<Pt2> = { let (lo, hi) = bounds(open); corners.iter().copied().filter(|p| p.x > lo.x - 1.0 && p.x < hi.x + 1.0 && p.y > lo.y - 1.0 && p.y < hi.y + 1.0).collect() };
            let mut out = moved(&with_corners(open, &near, step, true));
            if closed {
                out.push(out[0]);
            }
            out
        };
        let reshape = |g: &Polygon, f: &dyn Fn(&[LngLat]) -> Vec<LngLat>| Polygon {
            outer: f(&g.outer),
            holes: g.holes.iter().map(|h| f(h)).collect(),
            parts: g.parts.iter().map(|p| PolygonPart { outer: f(&p.outer), holes: p.holes.iter().map(|h| f(h)).collect() }).collect(),
        };

        let new_buildings: Vec<_> = nbhd.buildings.iter().map(|b| { let mut b = b.clone(); b.polygon = reshape(&b.polygon, &|r| moved(&local(r))); b }).collect();
        let new_parcels: Vec<_> = nbhd.parcels.iter().filter(ours).map(|p| { let mut p = p.clone(); p.polygon = reshape(&p.polygon, &|r| bent(r, 30.0)); p }).collect();
        let new_open_space: Vec<_> = nbhd.open_space.iter().map(|o| {
            let step = if o.kind == OpenSpaceKind::Park { 6.0 } else { 30.0 };
            let mut o = o.clone();
            o.polygon = reshape(&o.polygon, &|r| bent(r, step));
            o
        }).collect();
        let mut strays = Vec::new();
        let new_streets: Vec<Street> = nbhd.streets.iter().map(|s| {
            let line = with_corners(&local(&s.centerline), &[], 8.0, false);
            let to: Vec<Pt2> = line.iter().map(|p| shape.moved(*p)).collect();
            if s.classification.as_deref() == Some("pedestrian") && to.len() > 2 {
                strays.push(to.iter().map(|p| point_segment_distance(*p, to[0], to[to.len() - 1])).fold(0.0, f64::max));
            }
            let mut s = s.clone();
            s.centerline = straighter(&to, 0.1).iter().map(|p| local_to_lnglat(*p, &origin)).collect();
            s
        }).collect();
        let new_ground_cover: Vec<GroundCover> = nbhd.streets.iter()
            .filter(|s| s.classification.as_deref() == Some("pedestrian") && s.centerline.len() == 2 && s.row_width_m.unwrap_or(0.0) >= WALL_TO_WALL_M)
            .map(|s| {
                let (a, b) = (lnglat_to_local(&s.centerline[0], &origin), lnglat_to_local(&s.centerline[1], &origin));
                let (len, half) = (a.dist(b).max(1e-9), s.row_width_m.unwrap_or(0.0) / 2.0);
                let u = Pt2::new((b.x - a.x) / len, (b.y - a.y) / len);
                // Along the foot of the walls, corner by corner, and by eye where there's none.
                let side = |o: f64| {
                    let mut at: Vec<f64> = corners.iter()
                        .map(|p| { let q = p.sub(a); (q.dot(u), u.x * q.y - u.y * q.x) })
                        .filter(|(s, v)| *s > 0.3 && *s < len - 0.3 && (v - o).abs() < SAME_M).map(|(s, _)| s).collect();
                    at.extend([0.0, len]);
                    at.sort_by(f64::total_cmp);
                    at.dedup_by(|x, y| *x - *y < 0.05);
                    let foot: Vec<Pt2> = at.iter().map(|s| Pt2::new(a.x + u.x * s - u.y * o, a.y + u.y * s + u.x * o)).collect();
                    moved(&with_corners(&foot, &[], 12.0, false))
                };
                let mut ring = side(-half);
                ring.extend(side(half).into_iter().rev());
                ring.push(ring[0].clone());
                GroundCover { id: format!("{}_floor", s.id), polygon: Polygon::from_ring(ring), kind: PAVING.into() }
            })
            .collect();
        let new_activity_nodes: Vec<_> = nbhd.activity_nodes.iter().map(|a| { let mut a = a.clone(); a.location = local_to_lnglat(shape.moved(lnglat_to_local(&a.location, &origin)), &origin); a }).collect();

        strays.sort_by(f64::total_cmp);
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!("{opened} walking streets open out in the middle, the widest to {widest:.0} m, on a plan that bends {:.0} m each way.", params.bend_m),
            steps: vec![
                format!("left alone: {short} stretches too short, {squared} with a square off the middle already, {tight} with no court to spare"),
                format!("a walking street strays {:.1} m from straight at the median, corner to corner", strays.get(strays.len() / 2).copied().unwrap_or(0.0)),
            ],
            caveats: vec![
                "The bend is El Born's and the opening is Alexander's. How much a street opens is ours: he gives no figure.".into(),
                "Houses lean out of square with the street in front of them. They keep their depth, and the courts give up the difference.".into(),
            ],
            seed,
            params: params.as_map(),
        };
        Ok(Subdivision {
            replaced_parcel_ids: new_parcels.iter().map(|p| p.id.clone()).collect(),
            replaced_open_space_ids: new_open_space.iter().map(|o| o.id.clone()).collect(),
            replaced_building_ids: new_buildings.iter().map(|b| b.id.clone()).collect(),
            new_parcels,
            new_open_space,
            new_buildings,
            new_streets,
            new_activity_nodes,
            new_boundaries: vec![],
            entity_provenance: Default::default(),
            trace,
            new_fields: vec![],
            new_trees: vec![],
            new_ground_cover,
            new_transit: vec![],
        })
    }
}

/// Has moving `was` to `now` turned any of its walls round, or crossed two of them?
fn turns_over(was: &[Pt2], now: &[Pt2]) -> bool {
    let n = was.len();
    let wall = |r: &[Pt2], i: usize| (r[i], r[(i + 1) % n]);
    let side = |a: Pt2, b: Pt2, p: Pt2| (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    (0..n).any(|i| {
        let ((a, b), (c, d)) = (wall(was, i), wall(now, i));
        b.sub(a).dot(d.sub(c)) < 0.25 * a.dist(b).powi(2)
            || (i + 2..n).filter(|j| (j + 1) % n != i).any(|j| {
                let (e, f) = wall(now, j);
                side(c, d, e) * side(c, d, f) <= 0.0 && side(e, f, c) * side(e, f, d) <= 0.0
            })
    })
}

fn bounds(r: &[Pt2]) -> (Pt2, Pt2) {
    r.iter().fold((Pt2::new(f64::MAX, f64::MAX), Pt2::new(f64::MIN, f64::MIN)), |(a, b), p| (Pt2::new(a.x.min(p.x), a.y.min(p.y)), Pt2::new(b.x.max(p.x), b.y.max(p.y))))
}

/// A line without the points that barely turn it.
fn straighter(line: &[Pt2], tol: f64) -> Vec<Pt2> {
    let n = line.len();
    if n < 3 {
        return line.to_vec();
    }
    match (1..n - 1).map(|i| (i, point_segment_distance(line[i], line[0], line[n - 1]))).max_by(|a, b| a.1.total_cmp(&b.1)) {
        Some((i, d)) if d > tol => {
            let mut out = straighter(&line[..=i], tol);
            out.pop();
            out.extend(straighter(&line[i..], tol));
            out
        }
        _ => vec![line[0], line[n - 1]],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use street_smarts_core::nir::{Boundary, BoundaryKind, Building, NeighborhoodMeta, RowHouse};

    const O: LngLat = LngLat { lng: -76.2, lat: 36.85 };

    fn ring(pts: &[(f64, f64)]) -> Polygon {
        Polygon::from_ring(pts.iter().chain(pts.first()).map(|(x, y)| local_to_lnglat(Pt2::new(*x, *y), &O)).collect())
    }

    /// A 100 m walking street, 10 m wide, with a row of five 20 m houses 15 m deep on
    /// each side and 30 m of court behind them.
    fn street() -> Neighborhood {
        let mut n = Neighborhood {
            id: "t".into(), bbox_wgs84: [0.0; 4], parcels: vec![], buildings: vec![], open_space: vec![], activity_nodes: vec![],
            streets: vec![Street {
                id: "S".into(), centerline: vec![local_to_lnglat(Pt2::new(-50.0, 0.0), &O), local_to_lnglat(Pt2::new(50.0, 0.0), &O)],
                row_width_m: Some(10.0), classification: Some("pedestrian".into()), surface: None,
            }],
            boundaries: vec![Boundary {
                id: "site_perimeter".into(), kind: BoundaryKind::Jurisdictional,
                centerline: ring(&[(-300.0, -300.0), (300.0, -300.0), (300.0, 300.0), (-300.0, 300.0)]).outer,
            }],
            metadata: NeighborhoodMeta { source: "synthetic".into(), fetched_at: "t".into(), license: "t".into(), layer_provenance: Default::default(), label: "P121".into() },
            pattern_fields: vec![], trees: vec![], ground_cover: vec![], transit: vec![],
        };
        for side in [1.0, -1.0] {
            let block = format!("B{side}");
            let mut parcel: Parcel = serde_json::from_value(serde_json::json!({ "id": block, "polygon": ring(&[(-50.0, side * 5.0), (50.0, side * 5.0), (50.0, side * 65.0), (-50.0, side * 65.0)]) })).unwrap();
            parcel.spec = Some("P95_CELL".into());
            n.parcels.push(parcel);
            for i in 0..5 {
                let (a, b) = (-50.0 + 20.0 * i as f64, -30.0 + 20.0 * i as f64);
                let mut h: Building = serde_json::from_value(serde_json::json!({ "id": format!("{block}_h{i}"), "polygon": ring(&[(a, side * 5.0), (b, side * 5.0), (b, side * 20.0), (a, side * 20.0)]) })).unwrap();
                h.row = Some(RowHouse { block: block.clone(), party_walls: vec![1, 3], court_walls: vec![2], front: 0 });
                n.buildings.push(h);
            }
        }
        n
    }

    fn at(p: &LngLat) -> Pt2 {
        lnglat_to_local(p, &O)
    }

    #[test]
    fn the_middle_opens_the_ends_dont_and_houses_stay_joined_and_as_deep() {
        let n = street();
        let sub = P121PathShape.apply(&n, "*", &P121Params { bend_m: 0.0, ..P121Params::defaults() }, 1).unwrap();
        let house = |id: &str| sub.new_buildings.iter().find(|b| b.id == id).unwrap().polygon.outer.iter().map(at).collect::<Vec<_>>();
        let (up, down) = (house("B1_h2"), house("B-1_h2"));
        let middle = up[0].dist(down[0]).min(up[1].dist(down[1]));
        assert!(middle > 14.0 && middle < 18.5, "{middle:.1}");
        let ends = house("B1_h0")[0].dist(house("B-1_h0")[0]);
        assert!((ends - 10.0).abs() < 0.05, "{ends:.2}");
        for side in ["1", "-1"] {
            for i in 0..4 {
                let (a, b) = (house(&format!("B{side}_h{i}")), house(&format!("B{side}_h{}", i + 1)));
                assert!(a[1].dist(b[0]) < 0.01 && a[2].dist(b[3]) < 0.01, "houses {i} and {} come apart", i + 1);
                assert!((a[1].dist(a[2]) - 15.0).abs() < 0.1, "{:.2} m deep", a[1].dist(a[2]));
            }
        }
    }

    #[test]
    fn the_floor_reaches_every_front() {
        let n = street();
        let sub = P121PathShape.apply(&n, "*", &P121Params::defaults(), 1).unwrap();
        assert_eq!(sub.new_ground_cover.len(), 1);
        let floor = &sub.new_ground_cover[0];
        assert_eq!((floor.id.as_str(), floor.kind.as_str()), ("S_floor", PAVING));
        let floor: Vec<Pt2> = floor.polygon.outer.iter().map(at).collect();
        for b in &sub.new_buildings {
            for p in &b.polygon.outer[..2] {
                assert!(edge_distance(at(p), &floor) < 0.05, "{} is off the paving", b.id);
            }
        }
    }

    #[test]
    fn a_block_with_no_court_to_spare_keeps_its_front() {
        let mut n = street();
        for p in &mut n.parcels {
            let side = at(&p.polygon.outer[2]).y.signum();
            p.polygon = ring(&[(-50.0, side * 5.0), (50.0, side * 5.0), (50.0, side * 20.0), (-50.0, side * 20.0)]);
        }
        let sub = P121PathShape.apply(&n, "*", &P121Params { bend_m: 0.0, ..P121Params::defaults() }, 1).unwrap();
        for (was, now) in n.buildings.iter().zip(&sub.new_buildings) {
            assert!(was.polygon.outer.iter().zip(&now.polygon.outer).all(|(a, b)| at(a).dist(at(b)) < 0.01));
        }
    }

    #[test]
    fn it_takes_the_place_of_what_it_moved() {
        let n = street();
        let sub = P121PathShape.apply(&n, "*", &P121Params::defaults(), 1).unwrap();
        let out = crate::subdivision::apply_subdivision(&n, &sub);
        assert_eq!((out.streets.len(), out.buildings.len(), out.parcels.len()), (1, 10, 2));
        assert!(out.streets[0].centerline.len() > 2, "the street bends");
    }

    #[test]
    fn params_roundtrip() {
        let p = P121Params { bend_m: 3.0, bend_length_m: 250.0, open_share: 0.05, open_max_m: 6.0, min_length_m: 40.0 };
        assert_eq!(P121Params::from_vector(&p.as_vector()).as_vector(), p.as_vector());
    }
}
