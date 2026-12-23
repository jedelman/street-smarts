//! G4 A Long Park with Houses on Both Sides -- a local pattern, from Ghent.
//!
//! Ghent keeps its parks thin. Nine linear panels in the League's area (the
//! assessor's class 615, "Norfolk Parks") are 30 m wide at the median and 65 to
//! 155 m long, end to end down the middle of a street, with houses facing them on
//! both long sides: on eight of the nine, houses stand along 56 to 90 percent of
//! the park's own length. Measured 2026-12-22 from the city's parcels and the
//! building outlines; see docs/local-patterns.md.
//!
//! The Eastside plan had its green in blobs in the middle of blocks, a shrunken
//! copy of each block, which no house faced and no street passed. The same green,
//! laid long and thin, puts far more doors on it: a 30 by 80 m panel has 160 m of
//! house front on its long sides, a 49 m square of the same area has 98 m on two.
//!
//! # What it does
//!
//! 1. A first run goes straight across the site through its middle, on the line
//!    the light rail comes in on (P34's `approach`), so the tram can run in grass.
//! 2. A second and a third run meet it square, one from each side, staggered so
//!    that no two runs make a crossroads (P50 T Junctions).
//! 3. Each run is cut into panels `panel_length_m` long with a walk between them.
//! 4. `greens` pairs of panels are joined and swell to `green_width_m` in the
//!    middle: P60 Accessible Green. Alexander asks for "one open public green within
//!    three minutes' walk -- about 750 feet -- of every house and workplace", "at
//!    least 150 feet across, and at least 60,000 square feet in area". Ghent's panels
//!    are 30 m wide, so none of them is one. The pairs are the ones that leave the
//!    least of the site more than 750 feet from a green.
//!
//! It only reserves the ground. P37 then fills the rest with blocks that stop a
//! street's width short of it, so houses come to stand along both sides.
//!
//! # Caveats
//!
//! - Which way the runs go and how many there are is this generator's choice, not
//!   Ghent's: Ghent's parks follow filled creeks and streetcar-era boulevards.
//! - What's planted and played on them isn't modeled beyond trees (P171).

use crate::convex_fill::{edge_distance, tidy};
use crate::parameters::{ParamSpec, Parameters};
use crate::planar::{self, area, centroid, clip_half_plane, lnglat_to_local, polygon_min_distance, local_to_lnglat, local_to_ring, point_in_polygon, ring_to_local, Pt2};
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::geometry::{LngLat, Polygon};
use street_smarts_core::nir::{Neighborhood, OpenSpace, OpenSpaceKind};
use street_smarts_core::opinion::SourceCitation;

/// P60's three numbers: "about 750 feet", "at least 150 feet across", "at least
/// 60,000 square feet".
const GREEN_WITHIN_M: f64 = 229.0;
const GREEN_ACROSS_M: f64 = 45.7;
const GREEN_AREA_M2: f64 = 5574.0;
/// How long a green takes to swell from a panel's width to its own.
const SWELL_M: f64 = 30.0;

/// In a park panel's id, between the site's id and the run and panel numbers.
pub const LONG_PARK: &str = "_LONG_PARK_";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct G4Params {
    pub width_m: f64,
    pub panel_length_m: f64,
    pub walk_between_m: f64,
    pub side_runs: f64,
    pub edge_clear_m: f64,
    pub approach_lng: f64,
    pub approach_lat: f64,
    pub greens: f64,
    pub green_width_m: f64,
}

impl Parameters for G4Params {
    fn schema() -> Vec<ParamSpec> {
        vec![
            ParamSpec::float("width_m", "How wide a park panel is (Ghent's median: 30 m).", 12.0, 60.0, 30.0).with_unit("m"),
            ParamSpec::float("panel_length_m", "About how long each panel is before a walk crosses it (Ghent's median: 80 m).", 40.0, 200.0, 80.0).with_unit("m"),
            ParamSpec::float("walk_between_m", "The walk between two panels.", 3.0, 20.0, 8.0).with_unit("m"),
            ParamSpec::float("side_runs", "Runs that meet the first one square: 0, 1 or 2.", 0.0, 2.0, 2.0),
            ParamSpec::float("edge_clear_m", "How far a run stops short of the site's edge.", 0.0, 40.0, 10.0).with_unit("m"),
            ParamSpec::float("approach_lng", "Longitude the first run points toward (P34's default approach).", -180.0, 180.0, -76.1902),
            ParamSpec::float("approach_lat", "Latitude the first run points toward.", -90.0, 90.0, 36.8411),
            ParamSpec::float("greens", "How many places the parks swell into a green (P60).", 0.0, 4.0, 3.0),
            ParamSpec::float("green_width_m", "How wide a green is in the middle (P60: at least 150 feet, 45.7 m).", 45.7, 80.0, 50.0).with_unit("m"),
        ]
    }
    fn defaults() -> Self {
        Self { width_m: 30.0, panel_length_m: 80.0, walk_between_m: 8.0, side_runs: 2.0, edge_clear_m: 10.0, approach_lng: -76.1902, approach_lat: 36.8411, greens: 3.0, green_width_m: 50.0 }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![self.width_m, self.panel_length_m, self.walk_between_m, self.side_runs, self.edge_clear_m, self.approach_lng, self.approach_lat, self.greens, self.green_width_m]
    }
    fn from_vector(v: &[f64]) -> Self {
        let schema = Self::schema();
        let mut p = Self::defaults();
        let slots = [
            &mut p.width_m, &mut p.panel_length_m, &mut p.walk_between_m, &mut p.side_runs, &mut p.edge_clear_m, &mut p.approach_lng, &mut p.approach_lat,
            &mut p.greens, &mut p.green_width_m,
        ];
        for (i, slot) in slots.into_iter().enumerate() {
            if let (Some(s), Some(x)) = (schema.get(i), v.get(i)) {
                *slot = s.clamp(*x);
            }
        }
        p
    }
}

/// One straight run of park: its line, and how wide it is where it isn't a green.
#[derive(Debug, Clone, Copy)]
pub struct Run {
    pub from: Pt2,
    pub to: Pt2,
    pub width_m: f64,
}
impl Run {
    /// Which side of the run's own line a point is on.
    pub fn side(&self, p: Pt2) -> f64 {
        let d = self.to.sub(self.from);
        (d.x * (p.y - self.from.y) - d.y * (p.x - self.from.x)) / d.len().max(1e-9)
    }
    pub fn middle(&self) -> Pt2 {
        Pt2::new((self.from.x + self.to.x) / 2.0, (self.from.y + self.to.y) / 2.0)
    }
}

/// The runs a neighborhood's long parks make, read back from their panels.
pub fn runs_of(nbhd: &Neighborhood, origin: &LngLat) -> Vec<Run> {
    let mut by_run: std::collections::BTreeMap<String, Vec<Vec<Pt2>>> = Default::default();
    for o in nbhd.open_space.iter().filter(|o| o.kind == OpenSpaceKind::Park) {
        if let Some((_, tail)) = o.id.split_once(LONG_PARK) {
            let run = tail.split('_').next().unwrap_or("").to_string();
            by_run.entry(run).or_default().push(ring_to_local(&o.polygon.outer, origin));
        }
    }
    by_run
        .into_values()
        .filter_map(|panels| {
            // The run lies along the longest side of its longest panel.
            let long = panels
                .iter()
                .flat_map(|r| (0..r.len()).map(move |i| (r[i], r[(i + 1) % r.len()])))
                .max_by(|x, y| x.0.dist(x.1).total_cmp(&y.0.dist(y.1)))?;
            // West to east, whichever of its two equal sides came out longest, so its
            // positive side is always the northern one.
            let long = if long.1.x < long.0.x { (long.1, long.0) } else { long };
            let l = long.0.dist(long.1).max(1e-9);
            let d = Pt2::new((long.1.x - long.0.x) / l, (long.1.y - long.0.y) / l);
            let n = Pt2::new(-d.y, d.x);
            let (mut s, mut t) = ((f64::MAX, f64::MIN), (f64::MAX, f64::MIN));
            let mut width_m = f64::MAX;
            for ring in &panels {
                let of = |e: Pt2| ring.iter().map(|p| p.dot(e)).fold((f64::MAX, f64::MIN), |a, x| (a.0.min(x), a.1.max(x)));
                let (u, v) = (of(d), of(n));
                s = (s.0.min(u.0), s.1.max(u.1));
                t = (t.0.min(v.0), t.1.max(v.1));
                // How wide the panel is at its end: a green swells past that.
                let end = ring.iter().filter(|p| p.dot(d) - u.0 < 1.0).map(|p| p.dot(n));
                let end = end.fold((f64::MAX, f64::MIN), |a, x| (a.0.min(x), a.1.max(x)));
                width_m = width_m.min(end.1 - end.0);
            }
            let at = |u: f64| Pt2::new(d.x * u + n.x * (t.0 + t.1) / 2.0, d.y * u + n.y * (t.0 + t.1) / 2.0);
            Some(Run { from: at(s.0), to: at(s.1), width_m })
        })
        .collect()
}

/// The walks across each run, reaching `beyond_m` past the park on each side: one
/// between each panel and the next, one round each end, `beyond_m` off it, and one
/// over the grass in the middle of each green.
pub fn walks_across(nbhd: &Neighborhood, origin: &LngLat, beyond_m: f64) -> Vec<(Pt2, Pt2)> {
    let panels: Vec<Vec<Pt2>> = nbhd
        .open_space
        .iter()
        .filter(|o| o.kind == OpenSpaceKind::Park && o.id.contains(LONG_PARK))
        .map(|o| ring_to_local(&o.polygon.outer, origin))
        .collect();
    let mut out = Vec::new();
    for r in runs_of(nbhd, origin) {
        let l = r.from.dist(r.to).max(1e-9);
        let d = Pt2::new((r.to.x - r.from.x) / l, (r.to.y - r.from.y) / l);
        let along = |p: &Pt2| p.sub(r.from).dot(d);
        // Where along the run each panel starts and stops, and how far out it reaches.
        let mut spans: Vec<(f64, f64, f64)> = panels
            .iter()
            .filter(|ring| r.side(centroid(ring)).abs() < 1.0 && ring.iter().all(|p| along(p) > -0.5 && along(p) < l + 0.5))
            .map(|ring| ring.iter().fold((f64::MAX, f64::MIN, 0.0), |a: (f64, f64, f64), p| (a.0.min(along(p)), a.1.max(along(p)), a.2.max(r.side(*p).abs()))))
            .collect();
        spans.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (Some(first), Some(last)) = (spans.first(), spans.last()) else { continue };
        let half = r.width_m / 2.0;
        let mut at = vec![(first.0 - beyond_m, half), (last.1 + beyond_m, half)];
        at.extend(spans.windows(2).map(|w| ((w[0].1 + w[1].0) / 2.0, half)));
        at.extend(spans.iter().filter(|s| s.2 > half + 1.0).map(|s| ((s.0 + s.1) / 2.0, s.2)));
        for (s, reach) in at {
            let h = reach + beyond_m;
            let m = Pt2::new(r.from.x + d.x * s, r.from.y + d.y * s);
            out.push((Pt2::new(m.x - d.y * h, m.y + d.x * h), Pt2::new(m.x + d.y * h, m.y - d.x * h)));
        }
    }
    out
}

/// The longest stretch of the line through `p` along `d` that stays in `site`,
/// at least `clear` from its edge for a band `half` wide each side.
fn stretch(p: Pt2, d: Pt2, half: f64, clear: f64, site: &[Pt2]) -> Option<(f64, f64)> {
    let n = Pt2::new(-d.y, d.x);
    let ok = |s: f64| {
        [-half, 0.0, half].iter().all(|o| {
            let q = Pt2::new(p.x + d.x * s + n.x * o, p.y + d.y * s + n.y * o);
            point_in_polygon(q, site) && edge_distance(q, site) >= clear
        })
    };
    let (mut best, mut start): (Option<(f64, f64)>, Option<f64>) = (None, None);
    for k in -1000..=1001 {
        let s = k as f64;
        if k <= 1000 && ok(s) {
            start.get_or_insert(s);
        } else if let Some(a) = start.take() {
            if best.is_none_or(|(x, y)| s - 1.0 - a > y - x) {
                best = Some((a, s - 1.0));
            }
        }
    }
    best.filter(|(a, b)| b - a > 0.0)
}

/// Two panels of a run joined into one that swells to a green in the middle, or
/// None where they're too short to hold 60,000 square feet of it.
fn swelled(first: &[Pt2], next: &[Pt2], width_m: f64) -> Option<Vec<Pt2>> {
    const STEPS: usize = 6;
    let len = first[0].dist(next[1]);
    let end = first[0].dist(first[3]);
    let d = Pt2::new((next[1].x - first[0].x) / len, (next[1].y - first[0].y) / len);
    let n = Pt2::new(-d.y, d.x);
    let eased = |t: f64| t * t * (3.0 - 2.0 * t);
    // The part that's 150 feet across all along has to be 60,000 square feet itself.
    let big_enough = |w: f64| {
        let t = (0..=100).map(|i| i as f64 / 100.0).find(|t| end + (w - end) * eased(*t) >= GREEN_ACROSS_M)?;
        let long = len - 2.0 * SWELL_M * t;
        (long > w && long * GREEN_ACROSS_M.max(0.96 * w) >= GREEN_AREA_M2).then_some(w)
    };
    let w = (0..30).find_map(|i| big_enough(width_m.max(end) + i as f64))?;
    let out = |t: f64| (w - end) / 2.0 * eased(t);
    let at = |p: Pt2, s: f64, o: f64| Pt2::new(p.x + d.x * s + n.x * o, p.y + d.y * s + n.y * o);
    let ease = |p: Pt2, way: f64, side: f64| (0..=STEPS).map(move |i| { let t = i as f64 / STEPS as f64; at(p, way * SWELL_M * t, side * out(t)) }).collect::<Vec<Pt2>>();
    let mut ring = ease(first[0], 1.0, -1.0);
    ring.extend(ease(next[1], -1.0, -1.0).into_iter().rev());
    ring.extend(ease(next[2], -1.0, 1.0));
    ring.extend(ease(first[3], 1.0, 1.0).into_iter().rev());
    Some(ring)
}

/// The `want` greens, no two sharing a panel, that leave the fewest of `ground`'s
/// points more than 750 feet from the middle of one.
fn best_greens(can: &[(usize, Vec<Pt2>)], want: usize, ground: &[Pt2]) -> Vec<usize> {
    let near: Vec<Vec<bool>> = can.iter().map(|(_, ring)| { let c = centroid(ring); ground.iter().map(|p| p.dist(c) <= GREEN_WITHIN_M).collect() }).collect();
    fn pick(from: usize, want: usize, can: &[(usize, Vec<Pt2>)], near: &[Vec<bool>], chosen: &mut Vec<usize>, best: &mut (usize, Vec<usize>)) {
        let n = near.first().map_or(0, Vec::len);
        let reached = (0..n).filter(|p| chosen.iter().any(|c| near[*c][*p])).count();
        if reached > best.0 {
            *best = (reached, chosen.clone());
        }
        if want == 0 {
            return;
        }
        for i in from..can.len() {
            if chosen.iter().all(|c| can[i].0 > can[*c].0 + 1) {
                chosen.push(i);
                pick(i + 1, want - 1, can, near, chosen, best);
                chosen.pop();
            }
        }
    }
    let mut best = (0, Vec::new());
    pick(0, want, can, &near, &mut Vec::new(), &mut best);
    best.1
}

pub struct G4ALongPark;

impl PatternOperator for G4ALongPark {
    type Params = G4Params;

    fn name(&self) -> &'static str {
        "g04_a_long_park_with_houses_on_both_sides"
    }
    fn description(&self) -> &'static str {
        "Local pattern G4, from Ghent: reserve long thin parks before the blocks, so houses can face them from both sides."
    }
    fn source(&self) -> SourceCitation {
        SourceCitation {
            id: "ghent_g04".into(),
            display: "Local pattern G4, A Long Park with Houses on Both Sides: measured in Ghent, Norfolk".into(),
            url: Some("https://github.com/jedelman/street-smarts/blob/main/docs/local-patterns.md".into()),
        }
    }

    fn apply(&self, nbhd: &Neighborhood, parcel_id: &str, params: &Self::Params, seed: u64) -> Result<Subdivision, String> {
        let parcel = nbhd.parcels.iter().find(|p| p.id == parcel_id).ok_or_else(|| format!("parcel {parcel_id} not found"))?;
        let origin = planar::average_centroid(&parcel.polygon.outer);
        let site = tidy(&ring_to_local(&parcel.polygon.outer, &origin));
        if site.len() < 3 {
            return Err("g04: the parcel has no shape.".into());
        }
        let half = params.width_m / 2.0;
        let middle = centroid(&site);
        let toward = lnglat_to_local(&LngLat::new(params.approach_lng, params.approach_lat), &origin).sub(middle);
        let l = toward.len();
        let d = if l > 1.0 { Pt2::new(toward.x / l, toward.y / l) } else { Pt2::new(1.0, 0.0) };
        let n = Pt2::new(-d.y, d.x);
        let at = |o: Pt2, e: Pt2, s: f64| Pt2::new(o.x + e.x * s, o.y + e.y * s);

        let too_short = 1.5 * params.panel_length_m;
        let Some((s0, s1)) = stretch(middle, d, half, params.edge_clear_m, &site).filter(|(a, b)| b - a >= too_short) else {
            return Err(format!("g04: no room for a park {:.0} m wide and {:.0} m long through the middle of {parcel_id}.", params.width_m, too_short));
        };
        let mut runs = vec![Run { from: at(middle, d, s0), to: at(middle, d, s1), width_m: params.width_m }];
        // The side runs: a street's width off the first one, at a third and two
        // thirds of the way along it, wherever nearby they come out longest.
        let gap = params.edge_clear_m;
        for (k, (side, share)) in [(1.0, 1.0 / 3.0), (-1.0, 2.0 / 3.0)].into_iter().enumerate() {
            if k as f64 >= params.side_runs.round() {
                break;
            }
            let e = Pt2::new(n.x * side, n.y * side);
            let best = (-8..=8)
                .filter_map(|j| {
                    let foot = at(middle, d, s0 + (s1 - s0) * share + j as f64 * 6.0);
                    let (a, b) = stretch(foot, e, half, params.edge_clear_m, &site)?;
                    let a = a.max(half + gap);
                    (b - a >= too_short).then(|| (b - a - 0.5 * (j as f64 * 6.0).abs(), Run { from: at(foot, e, a), to: at(foot, e, b), width_m: params.width_m }))
                })
                .max_by(|x, y| x.0.total_cmp(&y.0));
            if let Some((_, r)) = best {
                runs.push(r);
            }
        }

        // Each panel's run, and its ring: near side first, then the far one back.
        let mut panels: Vec<(usize, Vec<Pt2>)> = Vec::new();
        let mut steps = Vec::new();
        for (r, run) in runs.iter().enumerate() {
            let len = run.from.dist(run.to);
            let e = Pt2::new((run.to.x - run.from.x) / len, (run.to.y - run.from.y) / len);
            let m = Pt2::new(-e.y * half, e.x * half);
            let count = ((len + params.walk_between_m) / (params.panel_length_m + params.walk_between_m)).round().max(1.0);
            let each = (len + params.walk_between_m) / count - params.walk_between_m;
            for k in 0..count as usize {
                let s = k as f64 * (each + params.walk_between_m);
                let (a, b) = (at(run.from, e, s), at(run.from, e, s + each));
                let ring = vec![Pt2::new(a.x - m.x, a.y - m.y), Pt2::new(b.x - m.x, b.y - m.y), Pt2::new(b.x + m.x, b.y + m.y), Pt2::new(a.x + m.x, a.y + m.y)];
                panels.push((r, ring));
            }
            steps.push(format!("run {}: {:.0} m long in {} panels of {:.0} m.", r + 1, len, count, each));
        }
        // Where two panels could be one green: in one run, and clear of every other park.
        let can: Vec<(usize, Vec<Pt2>)> = (1..panels.len())
            .filter(|i| panels[*i].0 == panels[*i - 1].0)
            .filter_map(|i| Some((i - 1, swelled(&panels[i - 1].1, &panels[i].1, params.green_width_m)?)))
            .filter(|(i, ring)| panels.iter().enumerate().all(|(j, q)| j == *i || j == *i + 1 || polygon_min_distance(ring, &q.1) > params.walk_between_m - 1.5))
            .collect();
        let ground: Vec<Pt2> = {
            const STEP_M: f64 = 12.0;
            let of = |f: fn(&Pt2) -> f64| site.iter().map(f).fold((f64::MAX, f64::MIN), |a, x| (a.0.min(x), a.1.max(x)));
            let (x, y) = (of(|p| p.x), of(|p| p.y));
            let (nx, ny) = (((x.1 - x.0) / STEP_M) as usize, ((y.1 - y.0) / STEP_M) as usize);
            (0..=nx).flat_map(|i| (0..=ny).map(move |j| (i, j))).map(|(i, j)| Pt2::new(x.0 + STEP_M * i as f64, y.0 + STEP_M * j as f64)).filter(|p| point_in_polygon(*p, &site)).collect()
        };
        let chosen: Vec<&(usize, Vec<Pt2>)> = best_greens(&can, params.greens.round() as usize, &ground).into_iter().map(|i| &can[i]).collect();
        let reached = ground.iter().filter(|p| chosen.iter().any(|g| centroid(&g.1).dist(**p) <= GREEN_WITHIN_M)).count() as f64 / ground.len().max(1) as f64;
        steps.push(format!("{} greens, each two panels joined and swelled to {:.0} m: {:.0}% of the site is within 750 feet of the middle of one.", chosen.len(), params.green_width_m, 100.0 * reached));

        let mut new_open_space = Vec::new();
        let mut in_run = [0; 3];
        for (i, (r, ring)) in panels.iter().enumerate() {
            if chosen.iter().any(|g| g.0 + 1 == i) {
                continue;
            }
            let ring = chosen.iter().find(|g| g.0 == i).map_or(ring, |g| &g.1);
            in_run[*r] += 1;
            new_open_space.push(OpenSpace {
                id: format!("{parcel_id}{LONG_PARK}{}_{}", r + 1, in_run[*r]),
                polygon: Polygon::from_ring(local_to_ring(ring, &origin)),
                kind: OpenSpaceKind::Park,
            });
        }
        let ground: f64 = new_open_space.iter().map(|o| o.polygon.area_m2()).sum();
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!(
                "{} park panels {:.0} m wide in {} runs, {} of them swelling to a green: {:.0} m², {:.0}% of the site.",
                new_open_space.len(), params.width_m, runs.len(), chosen.len(), ground, 100.0 * ground / area(&site)
            ),
            steps,
            caveats: vec![
                "The panels' width and length are Ghent's. Where the runs go, and that there are three, is this generator's choice.".into(),
                "The first run lies on the line P34 brings the light rail in on, so track may take part of its width, and cross a green on it.".into(),
                "A green's 750 feet is a straight line to its middle. A walk round the blocks is longer.".into(),
            ],
            seed,
            params: params.as_map(),
        };
        Ok(Subdivision {
            new_parcels: vec![],
            new_open_space,
            new_buildings: vec![],
            new_streets: vec![],
            new_activity_nodes: vec![],
            new_boundaries: vec![],
            replaced_parcel_ids: vec![],
            replaced_open_space_ids: vec![],
            replaced_building_ids: vec![],
            entity_provenance: Default::default(),
            trace,
            new_fields: vec![],
            new_trees: vec![],
            new_ground_cover: vec![],
            new_transit: vec![],
        })
    }
}

/// Cut `ring` back to the ground on `seed`'s side of every run it could see.
/// A run hidden behind another doesn't count: side runs stop at the first one.
pub fn on_this_side(ring: &[Pt2], seed: Pt2, runs: &[Run], clear_m: f64) -> Vec<Pt2> {
    let mut out = ring.to_vec();
    for run in seen_from(seed, runs) {
        let side = run.side(seed).signum();
        let (a, b) = if side > 0.0 { (run.from, run.to) } else { (run.to, run.from) };
        let l = a.dist(b).max(1e-9);
        let off = run.width_m / 2.0 + clear_m;
        let n = Pt2::new(-(b.y - a.y) / l * off, (b.x - a.x) / l * off);
        out = clip_half_plane(&out, Pt2::new(a.x + n.x, a.y + n.y), Pt2::new(b.x + n.x, b.y + n.y));
    }
    out
}
/// The ground straight on from each end of each run, a street's width off it: as wide
/// as the park, and longer than any site. Blocks are laid out to the sides of a run's
/// whole line, so this is the only part of it nobody else fills. An end that meets
/// another run has none.
pub fn beyond_ends(runs: &[Run], street_m: f64) -> Vec<Vec<Pt2>> {
    const FAR_M: f64 = 2000.0;
    let mut out = Vec::new();
    for (i, r) in runs.iter().enumerate() {
        for (tail, head) in [(r.to, r.from), (r.from, r.to)] {
            let l = tail.dist(head).max(1e-9);
            let d = Pt2::new((head.x - tail.x) / l, (head.y - tail.y) / l);
            let at = |s: f64, o: f64| Pt2::new(head.x + d.x * s - d.y * o, head.y + d.y * s + d.x * o);
            let next = at(street_m + 1.0, 0.0);
            if runs.iter().enumerate().any(|(j, q)| j != i && crate::planar::point_segment_distance(next, q.from, q.to) < q.width_m / 2.0 + street_m) {
                continue;
            }
            let h = r.width_m / 2.0;
            out.push(vec![at(street_m, -h), at(FAR_M, -h), at(FAR_M, h), at(street_m, h)]);
        }
    }
    out
}

/// Runs whose middle can be reached from `p` without crossing the line of another
/// run `p` can see. A side run ends at the first one, so its line means nothing
/// on the first one's far side.
pub fn seen_from(p: Pt2, runs: &[Run]) -> Vec<Run> {
    let mut seen: Vec<Run> = Vec::new();
    for r in runs {
        if seen.iter().all(|q| q.side(p) * q.side(r.middle()) > 0.0) {
            seen.push(*r);
        }
    }
    seen
}
/// Whether two points have a long park between them.
pub fn parted(a: Pt2, b: Pt2, runs: &[Run]) -> bool {
    let (x, y) = (seen_from(a, runs), seen_from(b, runs));
    x.len() != y.len() || x.iter().any(|r| r.side(a) * r.side(b) < 0.0)
}

/// Lng/lat of a run's middle, for tests and traces.
pub fn middle_lnglat(run: &Run, origin: &LngLat) -> LngLat {
    local_to_lnglat(run.middle(), origin)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::subdivision::apply_subdivision;
    use street_smarts_core::nir::Parcel;

    fn site(w: f64, h: f64) -> (Neighborhood, LngLat) {
        let o = LngLat::new(-76.2, 36.85);
        let ring = vec![Pt2::new(-w / 2.0, -h / 2.0), Pt2::new(w / 2.0, -h / 2.0), Pt2::new(w / 2.0, h / 2.0), Pt2::new(-w / 2.0, h / 2.0)];
        let mut n: Neighborhood = serde_json::from_str(r#"{"id":"t","bbox_wgs84":[0,0,0.01,0.01],"metadata":{"source":"s","fetched_at":"t","license":"l","label":"x"}}"#).unwrap();
        n.parcels.push(Parcel {
            id: "S".into(), polygon: Polygon::from_ring(local_to_ring(&ring, &o)), area_acres: w * h / 4046.86, use_category: None,
            ownership: None, is_eda: false, spec: None, density_tier: None, target_stories: None,
        });
        (n, o)
    }

    #[test]
    fn panels_are_ghents_size_and_dont_touch() {
        let (n, o) = site(600.0, 600.0);
        let sub = G4ALongPark.apply(&n, "S", &G4Params { greens: 0.0, ..G4Params::defaults() }, 1).unwrap();
        assert!(sub.new_open_space.len() >= 9, "{}", sub.trace.headline);
        let rings: Vec<Vec<Pt2>> = sub.new_open_space.iter().map(|s| ring_to_local(&s.polygon.outer, &o)).collect();
        for r in &rings {
            assert!((r[0].dist(r[3]) - 30.0).abs() < 0.1);
            assert!((60.0..110.0).contains(&r[0].dist(r[1])), "{}", r[0].dist(r[1]));
        }
        for i in 0..rings.len() {
            for j in 0..i {
                assert!(crate::planar::polygon_min_distance(&rings[i], &rings[j]) > 7.0);
            }
        }
    }

    #[test]
    fn runs_can_be_read_back_and_part_the_site() {
        let (n, o) = site(600.0, 600.0);
        let sub = G4ALongPark.apply(&n, "S", &G4Params::defaults(), 1).unwrap();
        let runs = runs_of(&apply_subdivision(&n, &sub), &o);
        assert_eq!(runs.len(), 3);
        assert!(runs.iter().all(|r| (r.width_m - 30.0).abs() < 0.2));
        let m = runs[0].middle();
        let n1 = Pt2::new(m.x + 60.0, m.y + 60.0);
        let n2 = Pt2::new(m.x - 60.0, m.y - 60.0);
        assert!(parted(n1, n2, &runs) || runs[0].side(n1) * runs[0].side(n2) > 0.0);
        // Each side of the first run sees the first run and its own side run only.
        for p in [n1, n2] {
            let seen = seen_from(p, &runs);
            assert_eq!(seen.len(), if runs[0].side(p) == 0.0 { 1 } else { 2 });
        }
    }

    /// A green is 60,000 square feet of ground that's 150 feet across, no park comes
    /// within a walk's width of another, and the runs read back as if it weren't there.
    #[test]
    fn greens_are_alexanders_size_and_leave_the_runs_alone() {
        let (n, o) = site(620.0, 620.0);
        let sub = G4ALongPark.apply(&n, "S", &G4Params::defaults(), 1).unwrap();
        let rings: Vec<Vec<Pt2>> = sub.new_open_space.iter().map(|s| ring_to_local(&s.polygon.outer, &o)).collect();
        let greens: Vec<&Vec<Pt2>> = rings.iter().filter(|r| r.len() > 5).collect();
        assert_eq!(greens.len(), 3, "{:?}", sub.trace.steps);
        for g in greens {
            // Edge points come in facing pairs. Walk along them, and add up the ground
            // where they stand 150 feet apart or more.
            let mut ground = 0.0;
            for i in 0..13 {
                let (w0, w1) = (g[i].dist(g[27 - i]), g[i + 1].dist(g[26 - i]));
                let long = (g[i].dist(g[i + 1]).powi(2) - ((w1 - w0) / 2.0).powi(2)).max(0.0).sqrt();
                for k in 0..50 {
                    let w = w0 + (w1 - w0) * (k as f64 + 0.5) / 50.0;
                    if w >= GREEN_ACROSS_M { ground += w * long / 50.0; }
                }
            }
            assert!(ground >= GREEN_AREA_M2, "{ground:.0} m² of it is 150 feet across");
        }
        for i in 0..rings.len() {
            for j in 0..i {
                assert!(polygon_min_distance(&rings[i], &rings[j]) > 7.0);
            }
        }
        let after = apply_subdivision(&n, &sub);
        let runs = runs_of(&after, &o);
        assert!(runs.iter().all(|r| (r.width_m - 30.0).abs() < 0.2), "{runs:?}");
        // One walk round each end, one between each panel and the next, one over each green.
        assert_eq!(walks_across(&after, &o, 5.0).len(), 3 * 2 + (rings.len() - 3) + 3);
        // The site's own corners are the last places without a green close by.
        let far = [Pt2::new(0.0, 0.0), Pt2::new(200.0, 0.0), Pt2::new(-200.0, 0.0)];
        assert!(far.iter().all(|p| rings.iter().any(|g| g.len() > 5 && centroid(g).dist(*p) < 240.0)));
    }

    #[test]
    fn a_small_site_gets_none() {
        let (n, _) = site(90.0, 90.0);
        assert!(G4ALongPark.apply(&n, "S", &G4Params::defaults(), 1).is_err());
    }

    #[test]
    fn params_roundtrip() {
        let d = G4Params::defaults();
        assert_eq!(G4Params::from_vector(&d.as_vector()).as_vector(), d.as_vector());
    }
}
