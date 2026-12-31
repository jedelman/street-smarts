// The web walk's birds, by its own rules for where each kind belongs (public/sparrow/birds.js, birdlist.js) and in its own drawings (birdbody.js). Which kinds live in these places is from its list; how many there are and where each sits is ours.
// A flock comes with a few places it could be. In the game it's at the first of them until somebody comes too close, and then it goes to another (unreal/Source/StreetSmarts/StreetBirds.h). They're life size, because here you're a person.
import { birdGeometry } from "../sparrow/birdbody.js";
import { BIRDS, nextPlace } from "../sparrow/birdlist.js";
import { placesFor } from "../sparrow/birds.js";
import { Buf } from "../sparrow/buildings.js";
import { pack } from "./pack.js";
import { add, seeded } from "./people.js";

const BY_WATER = { water: 4, bank: 4 };       // times as many flocks, because the little water there is gets all of its share
const PER_HA = 1.7 / 60;                       // birds.js's: how much of an Eastside's flocks there is to a hectare
const SEEN = 70, OTHERS = 3, TOGETHER = 14;    // metres. A small bird farther off is a speck; how many other places a flock knows; and how near each other they sit
const STILL = 9, WING = 8;                     // the joints in Content/Python/make.py: one that never moves, and a wing's corner
const cm = (v) => Math.round(v * 100) / 100;
const looksOf = (name) => { const { look, mate } = BIRDS[name], called = name.toLowerCase(); return [[called, look], ...(mate ? [[`${called}, mate`, { ...look, ...mate }]] : [])]; };

/** The kinds there could be: nobody draws cattails here, and one keeps to ponds. */
export const kindsFor = (grounds) => Object.keys(BIRDS).filter((k) => BIRDS[k].at !== "cattail" && (!BIRDS[k].fresh || grounds.some((e) => e.kind === "pond")));
/** A kind at rest and on the wing, for pack(). */
export function birdShapes(name) {
  return looksOf(name).flatMap(([called, look]) => [false, true].map((flying) => ({ shape: flying ? `${called}, flying` : called, levels: [{ below: 1, B: { feather: new Buf() }, draw: [({ feather: b }) => {
    const g = birdGeometry(BIRDS[name].mm, look, flying), c = g.attributes.color.array, flap = g.attributes.flap.array;
    add(b, g, (i) => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]], (i) => (flap[i] ? WING : STILL), (i) => flap[i]);
  }] }] })));
}

/** What a trunk is like at a height: where its middle is, and how thick it is there. */
function trunkAt({ g }, y) {
  for (const path of g.limbs.slice(0, g.stems)) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i]; if (y < a.z || y > b.z) continue;
    const u = (y - a.z) / (b.z - a.z || 1); return { x: a.x + (b.x - a.x) * u, z: -(a.y + (b.y - a.y) * u), r: a.r + (b.r - a.r) * u };
  }
  return null;
}
/** Grown trees, the way the web walk keeps them (public/sparrow/trees.js). */
function treesFor(grown) {
  const list = grown.map(({ t, g }) => {
    const crest = g.clumps.reduce((m, c) => (c.z + c.v > m.z + m.v ? c : m), g.clumps[0]);
    return { x: t.at[0], z: t.at[2], cy: t.at[1], r: t.half[0], ground: 0, el: { typology: t.species }, grown: g, perch: crest && { x: crest.x, z: -crest.y } };
  }).filter((t) => t.perch);
  return { list, raycastFirst: ({ origin: o, direction: d }) => {
    let hit = null;
    for (const tree of list) {
      if (Math.hypot(tree.x - o.x, tree.z - o.z) > 2) continue;
      const c = trunkAt({ g: tree.grown }, o.y); if (!c) continue;
      const along = (c.x - o.x) * d.x + (c.z - o.z) * d.z, off = Math.hypot(o.x + d.x * along - c.x, o.z + d.z * along - c.z); if (along < 0 || off > c.r) continue;
      const far = along - Math.sqrt(c.r * c.r - off * off); if (!hit || far < hit.far) hit = { far, point: { x: o.x + d.x * far, z: o.z + d.z * far } };
    }
    return hit;
  } };
}

/** The squares there could be birds in: [{ key, x, z, grow() }], and grow() is the tile. trees: trees.js's woods(). */
export function aviary({ grounds, kinds, doors, trees, look }, size) {
  const squares = new Map(), woods = new Map(trees.map((t) => [`${t.x} ${t.z}`, t]));
  for (const { box: { min, max } } of grounds) for (let x = Math.floor(min.x / size); x * size < max.x; x++) for (let z = Math.floor(min.z / size); z * size < max.z; z++) squares.set(`birds_${x}_${z}`, { x: x * size, z: z * size });
  return [...squares].map(([key, { x, z }]) => ({ key, x, z, grow: () =>
    pack({ key, middle: [x + size / 2, z + size / 2], who: [], flocks: flocks({ x, z, size, grounds, kinds, doors, look, grown: woods.get(`${x} ${z}`)?.stand() ?? [], rnd: seeded(x / size + 0.5, z / size) }) }, []) }));
}

/** The flocks of one square. grown: its trees (trees.js's stand()). look: land.js's above(). */
function flocks({ x, z, size, grounds, kinds, doors, grown, look, rnd }) {
  const inside = (p) => p.x >= x && p.x < x + size && p.z >= z && p.z < z + size, round = { x: x + size / 2, z: z + size / 2, r: size * 0.7072 }, out = [];
  const near = grounds.filter(({ box }) => box.max.x > x && box.min.x < x + size && box.max.z > z && box.min.z < z + size), scale = ((size * size) / 1e4) * PER_HA;
  const finds = placesFor({ elements: near, look: (px, pz) => { const g = look(px, pz); return g && g.y < 1 ? g : null; }, trees: treesFor(grown), crumbs: doors.filter(inside) }, rnd, round, scale * 6);   // six times the room they need, so there's somewhere else to go
  const known = new Map(), places = (at) => {
    if (!known.has(at)) { const g = finds[at](); let r; do r = g.next(); while (!r.done); known.set(at, { places: r.value.filter(inside), taken: new Set() }); }
    return known.get(at);
  };
  for (const name of kinds) {
    const B = BIRDS[name], want = Math.floor(B.flocks * scale * (BY_WATER[B.at] ?? 1) + rnd()); if (!want) continue;
    const own = places(B.at), sits = B.habit === "perch" || B.habit === "cling", looks = looksOf(name).map(([called]) => called);
    /** Where each of them would be, round one of the places, or as many as there's room for. */
    const settle = ({ places: all, taken }, lead, many) => {
      const by = all.map((p, i) => [Math.hypot(p.x - all[lead].x, p.z - all[lead].z), i]).filter(([d, i]) => d < TOGETHER && !taken.has(i)).sort((a, b) => a[0] - b[0]), spots = [];
      for (let k = 0; k < many; k++) {
        if (by[k]) { spots.push(all[by[k][1]]); taken.add(by[k][1]); continue; }
        if (sits) break;
        const px = all[lead].x + (rnd() - 0.5) * 1.4, pz = all[lead].z + (rnd() - 0.5) * 1.4; spots.push({ x: px, z: pz, y: B.habit === "float" ? all[lead].y : look(px, pz)?.y ?? all[lead].y, yaw: rnd() * 6.283 });
      }
      return spots;
    };
    for (let f = 0; f < want; f++) {
      const lead = own.places.findIndex((_, i) => !own.taken.has(i)); if (lead < 0) break;
      const spots = [settle(own, lead, B.size)], first = own.places[lead], ways = [own, ...(sits && B.habit === "perch" || B.habit === "hop" ? [places("tree")] : [])];
      for (const way of ways) while (spots.length <= OTHERS) {
        const next = nextPlace(way.places, way.taken, first, first.x, first.z, B.habit === "float" ? 5 : 9, (q) => spots.every((s) => Math.hypot(s[0].x - q.x, s[0].z - q.z) > 9)); if (next < 0) break;
        const there = settle(way, next, spots[0].length); if (there.length < spots[0].length) continue;   // not room for all of them, and now it's taken, so it won't be asked again
        spots.push(there);
      }
      if (spots.length < 2) continue;   // nowhere to go when you come, and a bird that sits there and takes it isn't one
      out.push({ kind: name, does: B.habit, seen: SEEN, start: cm(rnd() * 100), beat: cm(6.283 * Math.min(9, 5 + 12 / Math.cbrt(B.mm[0]))), pace: B.mm[0] > 300 ? 9 : 7, long: Math.round(22 * Math.cbrt(B.mm[0])) / 1000, dives: !!B.look.dives,
        who: spots[0].map((_, k) => looks[k % looks.length]), places: spots.map((s) => s.map((p) => [cm(p.x), cm(p.z), cm(p.y), cm(p.yaw), ...(p.out ? [cm(p.out.x), cm(p.out.z)] : [])])) });
    }
  }
  return out;
}
