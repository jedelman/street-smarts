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
use crate::planar::{self, area, centroid, clip_half_plane, lnglat_to_local, local_to_lnglat, local_to_ring, point_in_polygon, ring_to_local, Pt2};
use crate::subdivision::{PatternOperator, Subdivision, SubdivisionTrace};
use serde::{Deserialize, Serialize};
use street_smarts_core::geometry::{LngLat, Polygon};
use street_smarts_core::nir::{Neighborhood, OpenSpace, OpenSpaceKind};
use street_smarts_core::opinion::SourceCitation;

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
        ]
    }
    fn defaults() -> Self {
        Self { width_m: 30.0, panel_length_m: 80.0, walk_between_m: 8.0, side_runs: 2.0, edge_clear_m: 10.0, approach_lng: -76.1902, approach_lat: 36.8411 }
    }
    fn as_vector(&self) -> Vec<f64> {
        vec![self.width_m, self.panel_length_m, self.walk_between_m, self.side_runs, self.edge_clear_m, self.approach_lng, self.approach_lat]
    }
    fn from_vector(v: &[f64]) -> Self {
        let schema = Self::schema();
        let mut p = Self::defaults();
        let slots = [
            &mut p.width_m, &mut p.panel_length_m, &mut p.walk_between_m, &mut p.side_runs, &mut p.edge_clear_m, &mut p.approach_lng, &mut p.approach_lat,
        ];
        for (i, slot) in slots.into_iter().enumerate() {
            if let (Some(s), Some(x)) = (schema.get(i), v.get(i)) {
                *slot = s.clamp(*x);
            }
        }
        p
    }
}

/// One straight run of park: its line, and how wide it is.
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
            for p in panels.iter().flatten() {
                let (u, v) = (p.dot(d), p.dot(n));
                s = (s.0.min(u), s.1.max(u));
                t = (t.0.min(v), t.1.max(v));
            }
            let at = |u: f64| Pt2::new(d.x * u + n.x * (t.0 + t.1) / 2.0, d.y * u + n.y * (t.0 + t.1) / 2.0);
            Some(Run { from: at(s.0), to: at(s.1), width_m: t.1 - t.0 })
        })
        .collect()
}

/// The walks across each run, reaching `beyond_m` past the park on each side: one
/// between each panel and the next, and one round each end, `beyond_m` off it.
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
        let mut spans: Vec<(f64, f64)> = panels
            .iter()
            .filter(|ring| ring.iter().all(|p| r.side(*p).abs() < r.width_m / 2.0 + 0.5 && along(p) > -0.5 && along(p) < l + 0.5))
            .map(|ring| ring.iter().map(along).fold((f64::MAX, f64::MIN), |a, s| (a.0.min(s), a.1.max(s))))
            .collect();
        spans.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (Some(first), Some(last)) = (spans.first(), spans.last()) else { continue };
        let ends = [first.0 - beyond_m, last.1 + beyond_m];
        for s in spans.windows(2).map(|w| (w[0].1 + w[1].0) / 2.0).chain(ends) {
            let h = r.width_m / 2.0 + beyond_m;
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

        let mut new_open_space = Vec::new();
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
                new_open_space.push(OpenSpace {
                    id: format!("{parcel_id}{LONG_PARK}{}_{}", r + 1, k + 1),
                    polygon: Polygon::from_ring(local_to_ring(&ring, &origin)),
                    kind: OpenSpaceKind::Park,
                });
            }
            steps.push(format!("run {}: {:.0} m long in {} panels of {:.0} m.", r + 1, len, count, each));
        }
        let ground: f64 = new_open_space.iter().map(|o| o.polygon.area_m2()).sum();
        let trace = SubdivisionTrace {
            operator_name: self.name().into(),
            operator_source: self.source(),
            headline: format!(
                "{} park panels {:.0} m wide in {} runs: {:.0} m², {:.0}% of the site.",
                new_open_space.len(), params.width_m, runs.len(), ground, 100.0 * ground / area(&site)
            ),
            steps,
            caveats: vec![
                "The panels' width and length are Ghent's. Where the runs go, and that there are three, is this generator's choice.".into(),
                "The first run lies on the line P34 brings the light rail in on, so track may take part of its width.".into(),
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
        let sub = G4ALongPark.apply(&n, "S", &G4Params::defaults(), 1).unwrap();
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
