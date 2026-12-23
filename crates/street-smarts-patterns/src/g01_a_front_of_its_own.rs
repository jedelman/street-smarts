//! G1 A Front of Its Own: every house in a block has its own door, its own
//! width and its own height.
//!
//! This is the first pattern here that isn't Alexander's. "G" is for Ghent, the
//! Norfolk neighborhood five miles away that it was measured in. The evidence, and
//! how it sits beside Alexander's patterns, is in `docs/local-patterns.md`.
//!
//! # The problem
//!
//! P95 cuts a block into about fourteen lots ("Never build large monolithic
//! buildings"). P108 then joins the lots that touch, and what it hands on is one
//! outline with no memory of them. Everything after it (roofs, doors, porches,
//! stairs) works per building, so a block of fourteen lots came out as one
//! building with one roof, one height and two doors. Measured on the plan
//! before this pattern: walls with a median of 22 m and as long as 149 m, and an
//! outside door that wasn't a shop's every 105 m of outside wall. Ghent's homes
//! have one every 8 to 10 m along their fronts.
//!
//! # Therefore
//!
//! Connected buildings stay connected, and each one keeps its own front. After
//! P107 has shaped a block round its court, cut the ring into houses with
//! walls square to the street:
//!
//! - **Widths** come from Ghent's own fronts (`GHENT_FRONTS_M`).
//! - **Corners** are one house each, facing both streets.
//! - **Height goes with width.** Ghent's narrow fronts are rarely its tall ones,
//!   so a narrow house here stands a story below its block.
//! - **Small buildings standing alone stay low.** Of the 570 homes read in Ghent
//!   that stand on under 200 m2, none has four stories and 534 have one or two.
//! - **A block's one tall exception is one house**, not the whole block (P21, P96).
//! - **The court needs room.** A block too thin to hold a court at least
//!   `2 * min_court_radius_m` across gets none; its houses run through from
//!   street to street, as deep as Ghent's.
//!
//! # What's ours, not Ghent's
//!
//! The target heights: Ghent is two to four stories, and Eastside is planned
//! at four to six. Ghent sets how height varies here, not how high it goes. So
//! are the 15 m house depth (P107's wing), the 7.5 m floor under the width
//! and every threshold not named in `docs/local-patterns.md`.

use crate::p29_density_rings::sample_density_field;
use crate::parameters::{ParamSpec, Parameters};
use crate::planar::{
    area, centroid, clip_half_plane, ensure_ccw, inset_convex, lnglat_to_local, local_to_lnglat, local_to_ring,
    point_in_polygon, point_segment_distance, ring_to_local, Pt2,
};
use crate::prng::Prng;
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::geometry::{LngLat, Polygon};
use street_smarts_core::nir::{Building, Neighborhood, OpenSpace, OpenSpaceKind, PatternField, RowHouse};
use street_smarts_core::opinion::SourceCitation;

/// Front widths of Ghent's home buildings of three to five stories: the 0th, 10th,
/// ... 100th percentile, in meters. 153 buildings in the Ghent Neighborhood
/// League's area, widths from Norfolk's building outlines, stories read from the
/// assessor's photos and checked against the 2024 laser survey.
pub const GHENT_FRONTS_M: [f64; 11] = [2.0, 6.1, 7.3, 8.9, 11.3, 15.9, 19.1, 24.8, 29.4, 39.6, 85.1];

/// The typology label a house in a row carries.
pub const HOUSE_TYPOLOGY: &str = "g01_house_v01";

/// How far out from a wall to look for the street or square it faces. The
/// renderer looks as far (`FRONTAGE_PROBE_M` in tools/vibe-render/render.py).
const PROBE_M: [f64; 8] = [1.0, 2.0, 3.0, 4.5, 6.0, 8.0, 10.0, 12.0];
/// A corner this close to straight, and this shallow, isn't one a builder would keep.
const FLAT_CORNER_DEG: f64 = 15.0;
const FLAT_CORNER_M: f64 = 1.5;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct G1Params {
    pub house_depth_m: f64,
    pub min_house_depth_m: f64,
    pub min_court_radius_m: f64,
    pub min_front_m: f64,
    pub max_front_m: f64,
    pub narrow_front_m: f64,
    pub max_stories: f64,
    pub small_footprint_m2: f64,
    pub small_max_stories: f64,
    pub floor_to_floor_m: f64,
}

impl Parameters for G1Params {
    fn schema() -> Vec<ParamSpec> {
        vec![
            ParamSpec::float("house_depth_m", "How deep a house on a court is, street to court.", 8.0, 24.0, 15.0).with_unit("m"),
            ParamSpec::float("min_house_depth_m", "The shallowest a house may be to leave the court room.", 6.0, 15.0, 10.0).with_unit("m"),
            ParamSpec::float("min_court_radius_m", "Half the width a court needs. A block too thin for it has houses running street to street.", 2.0, 15.0, 5.0).with_unit("m"),
            ParamSpec::float("min_front_m", "The narrowest front.", 4.0, 15.0, 7.5).with_unit("m"),
            ParamSpec::float("max_front_m", "The widest front.", 12.0, 45.0, 29.0).with_unit("m"),
            ParamSpec::float("narrow_front_m", "A front narrower than this stands a story below its block.", 0.0, 30.0, 9.5).with_unit("m"),
            ParamSpec::float("max_stories", "Stories above which a height is a rare exception, kept by one house in the block.", 1.0, 12.0, 4.0).with_unit("stories"),
            ParamSpec::float("small_footprint_m2", "A building standing alone on less ground than this stays low.", 0.0, 500.0, 200.0).with_unit("m2"),
            ParamSpec::float("small_max_stories", "The most stories such a building has.", 1.0, 6.0, 3.0).with_unit("stories"),
            ParamSpec::float("floor_to_floor_m", "One story's height; matches P107's and P221's.", 2.4, 5.0, 3.5).with_unit("m"),
        ]
    }
    fn defaults() -> Self {
        Self {
            house_depth_m: 15.0,
            min_house_depth_m: 10.0,
            min_court_radius_m: 5.0,
            min_front_m: 7.5,
            max_front_m: 29.0,
            narrow_front_m: 9.5,
            max_stories: 4.0,
            small_footprint_m2: 200.0,
            small_max_stories: 3.0,
            floor_to_floor_m: 3.5,
        }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![
            self.house_depth_m, self.min_house_depth_m, self.min_court_radius_m, self.min_front_m, self.max_front_m,
            self.narrow_front_m, self.max_stories, self.small_footprint_m2, self.small_max_stories, self.floor_to_floor_m,
        ]
    }
    fn from_vector(v: &[f64]) -> Self {
        let schema = Self::schema();
        let mut p = Self::defaults();
        let slots = [
            &mut p.house_depth_m, &mut p.min_house_depth_m, &mut p.min_court_radius_m, &mut p.min_front_m, &mut p.max_front_m,
            &mut p.narrow_front_m, &mut p.max_stories, &mut p.small_footprint_m2, &mut p.small_max_stories, &mut p.floor_to_floor_m,
        ];
        for (i, slot) in slots.into_iter().enumerate() {
            if let (Some(s), Some(x)) = (schema.get(i), v.get(i)) {
                *slot = s.clamp(*x);
            }
        }
        p
    }
}

/// One house's outline, counter-clockwise, with what each edge is.
#[derive(Debug, Clone)]
struct House {
    ring: Vec<Pt2>,
    party: Vec<usize>,
    court: Vec<usize>,
}

impl House {
    fn street_edges(&self) -> Vec<usize> {
        (0..self.ring.len()).filter(|i| !self.party.contains(i) && !self.court.contains(i)).collect()
    }
    fn edge_len(&self, i: usize) -> f64 {
        self.ring[i].dist(self.ring[(i + 1) % self.ring.len()])
    }
    fn street_front_m(&self) -> f64 {
        self.street_edges().into_iter().map(|i| self.edge_len(i)).sum()
    }
}

fn unit(a: Pt2, b: Pt2) -> Pt2 {
    let l = a.dist(b).max(1e-12);
    Pt2::new((b.x - a.x) / l, (b.y - a.y) / l)
}
fn along(p: Pt2, d: Pt2, s: f64) -> Pt2 {
    Pt2::new(p.x + d.x * s, p.y + d.y * s)
}
/// Inward normal of an edge of a counter-clockwise ring.
fn inward(d: Pt2) -> Pt2 {
    Pt2::new(-d.y, d.x)
}

/// A width drawn from Ghent's fronts, kept between the two limits.
fn draw_front(prng: &mut Prng, params: &G1Params) -> f64 {
    for _ in 0..32 {
        let x = prng.next_f64() * (GHENT_FRONTS_M.len() - 1) as f64;
        let i = (x.floor() as usize).min(GHENT_FRONTS_M.len() - 2);
        let w = GHENT_FRONTS_M[i] + (GHENT_FRONTS_M[i + 1] - GHENT_FRONTS_M[i]) * (x - i as f64);
        if w >= params.min_front_m && w <= params.max_front_m {
            return w;
        }
    }
    (params.min_front_m + params.max_front_m) / 2.0
}

/// Fronts that fill `len` exactly: draw until it's full, then stretch or shrink
/// the lot by whichever count needs the least of it.
fn fill_fronts(len: f64, prng: &mut Prng, params: &G1Params) -> Vec<f64> {
    if len < 2.0 * params.min_front_m {
        return vec![len];
    }
    let mut widths = vec![draw_front(prng, params)];
    while widths.iter().sum::<f64>() < len {
        widths.push(draw_front(prng, params));
    }
    let total: f64 = widths.iter().sum();
    let short = total - widths[widths.len() - 1];
    if widths.len() > 1 && len - short < total - len {
        widths.pop();
    }
    let k = len / widths.iter().sum::<f64>();
    widths.iter_mut().for_each(|w| *w *= k);
    // Stretching can push one past the widest front there is: split it.
    let mut out = Vec::new();
    for w in widths {
        let n = (w / params.max_front_m).ceil().max(1.0);
        out.extend(std::iter::repeat_n(w / n, n as usize));
    }
    out
}

/// Radius of the largest circle in a convex ring.
fn inradius(ring: &[Pt2]) -> f64 {
    let (mut lo, mut hi) = (0.0, 500.0);
    for _ in 0..40 {
        let mid = (lo + hi) / 2.0;
        if inset_convex(ring, mid).len() >= 3 { lo = mid } else { hi = mid }
    }
    lo
}

/// Drop corners that are nearly straight. The ring is convex, so the result
/// always lies inside it.
fn square_up(ring: &[Pt2]) -> Vec<Pt2> {
    let mut r = ring.to_vec();
    loop {
        let n = r.len();
        if n <= 4 {
            return r;
        }
        let flat = (0..n)
            .filter_map(|i| {
                let (a, b, c) = (r[(i + n - 1) % n], r[i], r[(i + 1) % n]);
                let turn = unit(a, b).dot(unit(b, c)).clamp(-1.0, 1.0).acos().to_degrees();
                let off = point_segment_distance(b, a, c);
                (turn < FLAT_CORNER_DEG && off < FLAT_CORNER_M).then_some((i, off))
            })
            .min_by(|x, y| x.1.total_cmp(&y.1));
        match flat {
            Some((i, _)) => {
                r.remove(i);
            }
            None => return r,
        }
    }
}

/// The part of each outer edge that has the court straight behind it: `(from, to,
/// the court edge)` along the edge, or `None` where the court has no such side.
fn court_behind(outer: &[Pt2], court: &[Pt2], depth: f64) -> Vec<Option<(f64, f64, usize)>> {
    let m = court.len();
    (0..outer.len())
        .map(|i| {
            let (a, b) = (outer[i], outer[(i + 1) % outer.len()]);
            let (d, len) = (unit(a, b), a.dist(b));
            let n = inward(d);
            (0..m).find_map(|j| {
                let (p, q) = (court[j], court[(j + 1) % m]);
                let on = |x: Pt2| (x.sub(a).dot(n) - depth).abs() < 0.02;
                if p.dist(q) < 0.05 || !on(p) || !on(q) {
                    return None;
                }
                let (s, t) = (p.sub(a).dot(d).max(0.0), q.sub(a).dot(d).min(len));
                (t > s).then_some((s, t, j))
            })
        })
        .collect()
}

/// Cut a ring round a court into houses. Every cut is square to the street, so
/// it can only fall where the court lies straight behind.
fn houses_round_court(outer: &[Pt2], court: &[Pt2], depth: f64, prng: &mut Prng, params: &G1Params) -> Option<Vec<House>> {
    let n = outer.len();
    let behind = court_behind(outer, court, depth);
    let sides: Vec<usize> = (0..n).filter(|i| behind[*i].is_some()).collect();
    if sides.len() < 2 {
        return None;
    }
    let edge_len = |i: usize| outer[i].dist(outer[(i + 1) % n]);
    // Each corner house: the ground past the last cut on one side and before the
    // first on the next, plus enough front on both to make a house of it.
    let mut lead = vec![0.0; n]; // added to a side's start
    let mut tail = vec![0.0; n]; // and to its end
    for (k, &i) in sides.iter().enumerate() {
        let j = sides[(k + 1) % sides.len()];
        let mut front = edge_len(i) - behind[i].unwrap().1 + behind[j].unwrap().0;
        let mut e = (i + 1) % n;
        while e != j {
            front += edge_len(e);
            e = (e + 1) % n;
        }
        let want = draw_front(prng, params).max(params.min_front_m * 2.0);
        let more = ((want - front) / 2.0).max(params.min_front_m * 0.5);
        tail[i] = more;
        lead[j] = more;
    }
    let mut cuts: Vec<(usize, f64)> = Vec::new();
    for &i in &sides {
        let (s, t, _) = behind[i].unwrap();
        let free = (t - s) - lead[i] - tail[i];
        if free >= params.min_front_m {
            let mut at = s + lead[i];
            cuts.push((i, at));
            for w in fill_fronts(free, prng, params) {
                at += w;
                cuts.push((i, at.min(t)));
            }
        } else if t - s >= 1.0 {
            // Too short for a house between the corners: they meet partway along,
            // in proportion to how much each wanted.
            cuts.push((i, s + (t - s) * lead[i] / (lead[i] + tail[i]).max(1e-9)));
        }
    }
    if cuts.len() < 3 || cuts.iter().all(|c| c.0 == cuts[0].0) {
        return None;
    }
    let m = court.len();
    let mut houses = Vec::new();
    for k in 0..cuts.len() {
        let ((i, s), (j, t)) = (cuts[k], cuts[(k + 1) % cuts.len()]);
        let at = |e: usize, x: f64| along(outer[e], unit(outer[e], outer[(e + 1) % n]), x);
        let back = |e: usize, x: f64| along(at(e, x), inward(unit(outer[e], outer[(e + 1) % n])), depth);
        let mut ring = vec![at(i, s)];
        let push = |ring: &mut Vec<Pt2>, p: Pt2| {
            if ring.last().is_none_or(|q: &Pt2| q.dist(p) > 0.02) {
                ring.push(p);
            }
        };
        let mut e = i;
        while e != j {
            e = (e + 1) % n;
            push(&mut ring, outer[e]);
        }
        push(&mut ring, at(j, t));
        let first_party = ring.len() - 1;
        push(&mut ring, back(j, t));
        // Back along the court, from this cut to the one we started at.
        let (hi, hj) = (behind[i].unwrap().2, behind[j].unwrap().2);
        let mut h = hj;
        while h != hi {
            push(&mut ring, court[h]);
            h = (h + m - 1) % m;
        }
        push(&mut ring, back(i, s));
        let last = ring.len() - 1;
        houses.push(House { party: vec![first_party, last], court: (first_party + 1..last).collect(), ring });
    }
    Some(houses)
}

/// Cut a block with no court into houses that run through from side to side,
/// across its long axis.
fn houses_through(outer: &[Pt2], prng: &mut Prng, params: &G1Params) -> Vec<House> {
    let n = outer.len();
    let span = |d: Pt2| {
        let (mut lo, mut hi) = (f64::MAX, f64::MIN);
        for p in outer {
            let x = p.dot(d);
            lo = lo.min(x);
            hi = hi.max(x);
        }
        (lo, hi)
    };
    // The thin way through a convex block is square to one of its sides.
    let long = (0..n)
        .map(|i| unit(outer[i], outer[(i + 1) % n]))
        .min_by(|a, b| {
            let w = |d: Pt2| { let (lo, hi) = span(inward(d)); hi - lo };
            w(*a).total_cmp(&w(*b))
        })
        .unwrap_or(Pt2::new(1.0, 0.0));
    let (lo, hi) = span(long);
    let across = inward(long);
    let slice = |s: f64, t: f64| {
        // clip_half_plane keeps what lies left of a -> b.
        let (p, q) = (along(Pt2::new(0.0, 0.0), long, s), along(Pt2::new(0.0, 0.0), long, t));
        let r = clip_half_plane(outer, along(p, across, 1.0), p);
        let r = clip_half_plane(&r, q, along(q, across, 1.0));
        let mut out: Vec<Pt2> = Vec::new();
        for p in r {
            if out.last().is_none_or(|x: &Pt2| x.dist(p) > 0.02) {
                out.push(p);
            }
        }
        if out.len() > 1 && out[0].dist(out[out.len() - 1]) <= 0.02 {
            out.pop();
        }
        out
    };
    let mut at = vec![lo];
    for w in fill_fronts(hi - lo, prng, params) {
        at.push(at[at.len() - 1] + w);
    }
    *at.last_mut().unwrap() = hi;
    // A pointed end is no house: join it to the next one.
    let too_small = params.min_front_m * params.min_house_depth_m;
    while at.len() > 2 {
        match (0..at.len() - 1).find(|k| area(&slice(at[*k], at[*k + 1])) < too_small) {
            Some(0) => { at.remove(1); }
            Some(k) => { at.remove(k); }
            None => break,
        }
    }
    let inner: Vec<f64> = at[1..at.len() - 1].to_vec();
    at.windows(2)
        .map(|w| {
            let ring = slice(w[0], w[1]);
            let party = (0..ring.len())
                .filter(|i| {
                    let (a, b) = (ring[*i].dot(long), ring[(*i + 1) % ring.len()].dot(long));
                    inner.iter().any(|c| (a - c).abs() < 1e-6 && (b - c).abs() < 1e-6)
                })
                .collect();
            House { ring, party, court: vec![] }
        })
        .filter(|h| h.ring.len() >= 3)
        .collect()
}

/// Where the public ground is, in one local frame: street centerlines with their
/// half widths, and squares. And what stands on it: the plan's squares are partly
/// built over (P108 joins lots across the courts between them), and a square under
/// a building is no place for a front door.
struct Public {
    streets: Vec<(Vec<Pt2>, f64)>,
    squares: Vec<Vec<Pt2>>,
    built: Vec<Vec<Pt2>>,
}

impl Public {
    fn new(nbhd: &Neighborhood, origin: &LngLat) -> Self {
        Self {
            streets: nbhd
                .streets
                .iter()
                .filter(|s| s.centerline.len() >= 2)
                .map(|s| (s.centerline.iter().map(|p| lnglat_to_local(p, origin)).collect(), s.row_width_m.unwrap_or(4.0) / 2.0))
                .collect(),
            squares: nbhd
                .open_space
                .iter()
                .filter(|o| o.kind == OpenSpaceKind::Plaza && !o.id.ends_with("_P107_courtyard"))
                .map(|o| ring_to_local(&o.polygon.outer, origin))
                .collect(),
            built: nbhd.buildings.iter().map(|b| ring_to_local(&b.polygon.outer, origin)).collect(),
        }
    }
    /// How far straight out from `p`, along `n`, the first open street or square is.
    /// `None` if another building comes first, or none is in reach.
    fn ahead(&self, p: Pt2, n: Pt2) -> Option<f64> {
        for d in PROBE_M {
            let q = along(p, n, d);
            if self.built.iter().any(|r| point_in_polygon(q, r)) {
                return None;
            }
            let on_street = |(line, half): &(Vec<Pt2>, f64)| line.windows(2).any(|w| point_segment_distance(q, w[0], w[1]) <= *half);
            if self.streets.iter().any(on_street) || self.squares.iter().any(|r| point_in_polygon(q, r)) {
                return Some(d);
            }
        }
        None
    }
}

/// The edge the front door goes on: the widest that looks at a street or square
/// close by, or the widest there is.
fn front_edge(house: &House, public: &Public) -> usize {
    let n = house.ring.len();
    let score = |i: usize| {
        let (a, b) = (house.ring[i], house.ring[(i + 1) % n]);
        let mid = Pt2::new((a.x + b.x) / 2.0, (a.y + b.y) / 2.0);
        let d = unit(a, b);
        let near = public.ahead(mid, Pt2::new(d.y, -d.x)).is_some();
        a.dist(b) * if near { 4.0 } else { 1.0 }
    };
    house.street_edges().into_iter().max_by(|x, y| score(*x).total_cmp(&score(*y))).unwrap_or(0)
}

fn seed_of(id: &str, seed: u64) -> u64 {
    id.bytes().fold(14_695_981_039_346_656_037_u64, |h, b| (h ^ b as u64).wrapping_mul(1_099_511_628_211)) ^ seed
}

pub struct G1AFrontOfItsOwn;

impl PatternOperator for G1AFrontOfItsOwn {
    type Params = G1Params;

    fn name(&self) -> &'static str {
        "g01_a_front_of_its_own"
    }
    fn description(&self) -> &'static str {
        "Cut each block into houses that share side walls, each with its own front, door and height. Front widths are Ghent's (Norfolk)."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "ghent_survey_2026".into(),
            display: "Ghent, Norfolk, Virginia: a survey of its buildings (2026), Local pattern G1".into(),
            url: Some("https://jason-edelman.org/ghent-streets/".into()),
        }
    }

    /// `parcel_id` must be `"*"`: it cuts every building P107 shaped.
    fn apply(&self, nbhd: &Neighborhood, parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        if parcel_id != "*" {
            return Err("g01_a_front_of_its_own only supports parcel_id \"*\": it cuts every block in one pass.".into());
        }
        let field = nbhd.pattern_fields.iter().find_map(|f| match f {
            PatternField::Density(d) => Some(d),
            _ => None,
        });
        let [x0, y0, x1, y1] = nbhd.bbox_wgs84;
        let origin = LngLat::new((x0 + x1) / 2.0, (y0 + y1) / 2.0);
        let public = Public::new(nbhd, &origin);
        let cap = params.max_stories.round().max(1.0) as u32;

        let mut new_buildings: Vec<Building> = Vec::new();
        let mut new_open_space: Vec<OpenSpace> = Vec::new();
        let mut replaced_building_ids: Vec<String> = Vec::new();
        let mut replaced_open_space_ids: Vec<String> = Vec::new();
        let (mut n_court, mut n_through, mut n_alone) = (0usize, 0usize, 0usize);
        let mut fronts: Vec<f64> = Vec::new();

        for b in &nbhd.buildings {
            let shaped_here = b.typology.as_deref().is_some_and(|t| t.starts_with("p107_"));
            if !shaped_here || b.row.is_some() || b.polygon.outer.len() < 4 {
                continue;
            }
            let mut prng = Prng::new(seed_of(&b.id, seed));
            let outer = square_up(&ensure_ccw(&ring_to_local(&b.polygon.outer, &origin)));
            if outer.len() < 3 {
                continue;
            }
            let r = inradius(&outer);
            let depth = params.house_depth_m.min(r - params.min_court_radius_m);
            let round_court = (depth >= params.min_house_depth_m).then(|| inset_convex(&outer, depth)).filter(|c| c.len() >= 3).and_then(|court| {
                houses_round_court(&outer, &court, depth, &mut prng, params).map(|h| (h, court))
            });
            let courtyard_id = b.parcel_id.as_ref().map(|p| format!("{p}_P107_courtyard"));
            let had_court = courtyard_id.as_ref().filter(|id| nbhd.open_space.iter().any(|o| &o.id == *id));
            let houses = match round_court {
                Some((houses, court)) => {
                    n_court += 1;
                    // The court P107 made, redrawn to the houses' own depth.
                    if let Some(id) = &courtyard_id {
                        new_open_space.push(OpenSpace {
                            id: id.clone(),
                            polygon: Polygon::from_ring(local_to_ring(&court, &origin)),
                            kind: OpenSpaceKind::Plaza,
                        });
                    }
                    houses
                }
                None => {
                    let houses = houses_through(&outer, &mut prng, params);
                    if houses.len() > 1 { n_through += 1 } else { n_alone += 1 }
                    houses
                }
            };
            if let Some(id) = had_court {
                replaced_open_space_ids.push(id.clone());
            }

            let block_floors = b.floors.unwrap_or(1).max(1);
            let alone = houses.len() == 1;
            // One house in the block keeps an exceptional height: the one on the
            // most ground, since height goes with width.
            let tall = (block_floors > cap).then(|| {
                (0..houses.len()).max_by(|x, y| area(&houses[*x].ring).total_cmp(&area(&houses[*y].ring)))
            }).flatten();

            for (k, house) in houses.iter().enumerate() {
                let front = front_edge(house, &public);
                let width = house.edge_len(front);
                let ground = area(&house.ring);
                let here = local_to_lnglat(centroid(&house.ring), &origin);
                let mut floors = match field {
                    Some(f) => (sample_density_field(f, here).1.round().max(1.0) as u32).min(cap),
                    None => block_floors.min(cap),
                };
                if alone && ground < params.small_footprint_m2 {
                    floors = floors.min(params.small_max_stories.round().max(1.0) as u32);
                } else if !alone && house.street_front_m() < params.narrow_front_m {
                    floors = floors.saturating_sub(1).max(2.min(floors));
                }
                if tall == Some(k) && !(alone && ground < params.small_footprint_m2) {
                    floors = block_floors;
                }
                // Neighbors' eaves in Ghent differ by a meter at the median.
                let height_m = floors as f64 * params.floor_to_floor_m + prng.range(-0.3, 0.9);
                fronts.push(width);
                new_buildings.push(Building {
                    id: if alone { b.id.clone() } else { format!("{}_h{:02}", b.id, k + 1) },
                    polygon: Polygon::from_ring(local_to_ring(&house.ring, &origin)),
                    height_m: Some(height_m),
                    typology: Some(HOUSE_TYPOLOGY.into()),
                    floors: Some(floors),
                    row: Some(RowHouse {
                        block: b.id.clone(),
                        party_walls: house.party.clone(),
                        court_walls: house.court.clone(),
                        front,
                    }),
                    ..b.clone()
                });
            }
            replaced_building_ids.push(b.id.clone());
        }

        if new_buildings.is_empty() {
            return Err("g01_a_front_of_its_own: no building shaped by P107 to cut; run p107_wings_of_light first.".into());
        }
        fronts.sort_by(f64::total_cmp);
        let median = fronts[fronts.len() / 2];
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!(
                "{} houses in {} blocks, each with its own front: {:.0} m wide at the median.",
                new_buildings.len(), replaced_building_ids.len(), median
            ),
            steps: vec![
                format!("{n_court} block(s) cut into houses round a shared court."),
                format!("{n_through} block(s) too thin for a court, cut into houses running from side to side."),
                format!("{n_alone} building(s) left whole, too small to share."),
            ],
            caveats: vec![
                "Front widths are drawn from Ghent's home buildings of three to five stories, between \
                 min_front_m and max_front_m; which house gets which width is random, not surveyed.".into(),
                "Target heights are the site's own, not Ghent's, which is two to four stories.".into(),
                "Party walls are where the cuts fall. Structure, fire separation and each house's second \
                 way out aren't modeled.".into(),
                "Every street-side wall counts as a front, including one across a narrow gap from the \
                 next block.".into(),
            ],
            seed,
            params: params.as_map(),
        };
        Ok(Subdivision {
            new_parcels: vec![],
            new_open_space,
            new_buildings,
            new_streets: vec![],
            new_activity_nodes: vec![],
            new_boundaries: vec![],
            replaced_parcel_ids: vec![],
            replaced_open_space_ids,
            replaced_building_ids,
            entity_provenance: Default::default(),
            trace,
            new_fields: vec![],
            new_trees: vec![],
            new_ground_cover: vec![],
            new_transit: vec![],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::subdivision::apply_subdivision;
    use street_smarts_core::nir::{NeighborhoodMeta, Street};

    fn rect(w: f64, h: f64) -> Vec<Pt2> {
        vec![Pt2::new(0.0, 0.0), Pt2::new(w, 0.0), Pt2::new(w, h), Pt2::new(0.0, h)]
    }

    fn block(id: &str, ring: &[Pt2], floors: u32) -> Building {
        let o = LngLat::new(0.0, 0.0);
        Building {
            id: id.into(),
            polygon: Polygon::from_ring(local_to_ring(ring, &o)),
            height_m: Some(floors as f64 * 3.5),
            typology: Some("p107_solid_v01".into()),
            year_built: None, parcel_id: Some(format!("{id}_pad")), floors: Some(floors), openings: vec![],
            interior_cells: vec![], wall_thickness_m: None, roof: None, roof_segments: vec![], canopies: vec![],
            wall_niches: vec![], floor_uses: vec![], row: None, finish: None,
        }
    }

    fn nbhd(buildings: Vec<Building>) -> Neighborhood {
        let o = LngLat::new(0.0, 0.0);
        Neighborhood {
            id: "test".into(), bbox_wgs84: [-0.001, -0.001, 0.001, 0.001], parcels: vec![], buildings,
            streets: vec![Street {
                id: "S1".into(),
                centerline: vec![local_to_lnglat(Pt2::new(-20.0, -8.0), &o), local_to_lnglat(Pt2::new(200.0, -8.0), &o)],
                classification: Some("local".into()), row_width_m: Some(6.0), surface: None,
            }],
            open_space: vec![], boundaries: vec![], activity_nodes: vec![],
            metadata: NeighborhoodMeta {
                source: "synthetic".into(), fetched_at: "test".into(), license: "test".into(),
                layer_provenance: Default::default(), label: "G1 unit fixture".into(),
            },
            pattern_fields: vec![], trees: vec![], ground_cover: vec![], transit: vec![],
        }
    }

    fn site() -> G1Params {
        G1Params { max_stories: 6.0, ..G1Params::defaults() }
    }

    fn cut(b: Building, params: &G1Params) -> (Neighborhood, Subdivision) {
        let n = nbhd(vec![b]);
        let s = G1AFrontOfItsOwn.apply(&n, "*", params, 42).expect("cuts");
        (apply_subdivision(&n, &s), s)
    }

    #[test]
    fn a_block_round_a_court_loses_no_ground_and_overlaps_none() {
        let ring = rect(90.0, 60.0);
        let (n, s) = cut(block("B", &ring, 6), &site());
        let houses: f64 = n.buildings.iter().map(|b| b.polygon.area_m2()).sum();
        let court: f64 = s.new_open_space.iter().map(|o| o.polygon.area_m2()).sum();
        assert!((court - 60.0 * 30.0).abs() < 5.0, "court {court}");
        assert!((houses + court - 90.0 * 60.0).abs() < 10.0, "houses {houses} + court {court}");
        assert!(n.buildings.len() >= 8, "{} houses", n.buildings.len());
    }

    #[test]
    fn every_house_has_a_front_and_two_shared_walls_as_deep_as_the_block() {
        let (n, _) = cut(block("B", &rect(90.0, 60.0), 6), &site());
        for b in &n.buildings {
            let r = b.row.as_ref().unwrap();
            let ring = ring_to_local(&b.polygon.outer, &LngLat::new(0.0, 0.0));
            let len = |i: usize| ring[i].dist(ring[(i + 1) % ring.len()]);
            assert_eq!(r.party_walls.len(), 2, "{}", b.id);
            for p in &r.party_walls {
                assert!((len(*p) - 15.0).abs() < 0.1, "{} party wall {}", b.id, len(*p));
            }
            assert!(!r.court_walls.is_empty(), "{} has no court side", b.id);
            assert!(b.is_street_wall(r.front), "{} front is on the street side", b.id);
            assert!(len(r.front) >= 5.0, "{} front {}", b.id, len(r.front));
        }
    }

    #[test]
    fn a_thin_block_gets_houses_that_run_through() {
        let (n, s) = cut(block("B", &rect(80.0, 22.0), 6), &site());
        assert!(s.new_open_space.is_empty());
        assert!(n.buildings.len() >= 3, "{} houses", n.buildings.len());
        let total: f64 = n.buildings.iter().map(|b| b.polygon.area_m2()).sum();
        assert!((total - 80.0 * 22.0).abs() < 5.0, "{total}");
        assert!(n.buildings.iter().all(|b| b.row.as_ref().unwrap().court_walls.is_empty()));
        // The front is the side with the street.
        for b in &n.buildings {
            let ring = ring_to_local(&b.polygon.outer, &LngLat::new(0.0, 0.0));
            let f = b.row.as_ref().unwrap().front;
            assert!(ring[f].y.abs() < 0.1 && ring[(f + 1) % ring.len()].y.abs() < 0.1, "{} faces the street", b.id);
        }
    }

    #[test]
    fn a_small_building_alone_stays_whole_and_low() {
        let (n, _) = cut(block("B", &rect(11.0, 12.0), 6), &site());
        assert_eq!(n.buildings.len(), 1);
        assert_eq!(n.buildings[0].id, "B");
        assert_eq!(n.buildings[0].floors, Some(3));
        assert!(n.buildings[0].row.as_ref().unwrap().party_walls.is_empty());
    }

    #[test]
    fn a_tall_exception_is_one_house_not_the_block() {
        let (n, _) = cut(block("B", &rect(90.0, 60.0), 8), &site());
        let tall: Vec<_> = n.buildings.iter().filter(|b| b.floors == Some(8)).collect();
        assert_eq!(tall.len(), 1);
        assert!(n.buildings.iter().all(|b| b.floors.unwrap() == 8 || b.floors.unwrap() <= 6));
    }

    #[test]
    fn narrow_fronts_stand_lower() {
        let p = site();
        let (n, _) = cut(block("B", &rect(220.0, 60.0), 6), &p);
        let mut seen = 0;
        for b in &n.buildings {
            let ring = ring_to_local(&b.polygon.outer, &LngLat::new(0.0, 0.0));
            let front: f64 = (0..ring.len()).filter(|i| b.is_street_wall(*i)).map(|i| ring[i].dist(ring[(i + 1) % ring.len()])).sum();
            assert_eq!(b.floors, Some(if front < p.narrow_front_m { 5 } else { 6 }), "{} front {front}", b.id);
            seen += (front < p.narrow_front_m) as usize;
        }
        assert!(seen > 0, "a 220 m block has some narrow fronts");
    }

    #[test]
    fn same_seed_same_houses() {
        let a = cut(block("B", &rect(90.0, 60.0), 6), &site()).0;
        let b = cut(block("B", &rect(90.0, 60.0), 6), &site()).0;
        assert_eq!(a.buildings, b.buildings);
    }

    #[test]
    fn nothing_from_p107_is_an_error() {
        let mut b = block("B", &rect(90.0, 60.0), 6);
        b.typology = None;
        assert!(G1AFrontOfItsOwn.apply(&nbhd(vec![b]), "*", &site(), 1).is_err());
    }

    #[test]
    fn params_roundtrip() {
        let p = G1Params { narrow_front_m: 12.0, ..G1Params::defaults() };
        assert_eq!(G1Params::from_vector(&p.as_vector()).as_vector(), p.as_vector());
    }
}
