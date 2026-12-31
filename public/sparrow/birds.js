// The birds: nineteen kinds from Dawn Chorus's list for Norfolk (birdlist.js), each where it would be in November. Sparrows
// scratch at the foot of the beds, waxwings strip the winterberries, a woodpecker hitches up a trunk, buffleheads dive.
// They let another small bird come close, one of their own kind closer, and fly to their next perch when you rush them.
// Low-poly, built from each kind's measured sizes; drawn as two instanced meshes a kind (at rest, on the wing), and only
// near you. On a small site they're all out from the start; on a big one they settle round you as you go, a few
// milliseconds of work a frame, always past where you can see them. A kind stays away from a site that has no place for
// it. Which birds live in these places is from the list; how many there are and where each one sits is ours, not a count.
import * as THREE from "three";
import { birdGeometry } from "./birdbody.js";
import { BIRDS, nextPlace } from "./birdlist.js";
import { rngOf } from "./bedplan.js";
import { tipOf } from "./beds.js";
import { clumpGeometry } from "./grove.js";

export const SCALE = 1.3; // every bird here is 1.3 times life size, because real size reads as a speck from a flying camera (you're larger still: gait.js)
// ---------------------------------------------------------------- the places
const GRASS = /^(park|common|meadow)$/, YARD = /^(lot|lot_converted|planting|walkway|grove)$/, WATER = /^(pond|water)$/, HARD = /^(sidewalk|walkway|shared_lane|plaza|pocket|local|pedestrian|street|lot|lot_converted|undecided)$/;
/**
 * Where each kind can be: { name: function* that comes to a list of [{ x, y, z, yaw, out }] }. `out` is a trunk's outward
 * normal, for one that clings. Each yields after a few looks at the model, so the work can be spread over frames.
 * ctx: `elements`, the model's; `look(x, z)` -> { y, kind, green (grass or planting) } or null (under a building, say);
 * `clear(a, b)`: nothing built between them; `trees`: trees.js's; `beds`: beds.js's plan; `stalks`: wetland.js's cattails;
 * `shrubs()` -> [{ x, z, r, h }], where a survey saw them; `crumbs`: benches and shop doors, [{ x, z, r (how near) }].
 * `round`: only within `r` metres of (x, z). `scale`: how many places, against a whole Eastside's.
 */
export function placesFor({ elements, look, trees, beds, stalks, shrubs, crumbs }, rnd, round, scale) {
  const shuffle = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const yaw = () => rnd() * 6.283, ray = new THREE.Ray(), v = new THREE.Vector3(), MAX = Math.ceil(160 * scale);
  const here = (p) => !round || Math.hypot(p.x - round.x, p.z - round.z) < round.r;
  const lots = (n) => Math.max(12, Math.round(n * scale));
  /** About `n` points on open ground that `ok(what's there)` says is right, shared out by area with `least` a piece: `clear` metres from anything else and `apart` from each other. */
  function* inside(kinds, ok, clear, n, apart, least) {
    const els = [], out = [];
    let total = 0;
    for (const e of elements) {
      if (e.group === "trees" || !kinds.test(e.kind || "") || !e.center || e.box.isEmpty()) continue;
      const b = e.box, x0 = round ? Math.max(b.min.x, round.x - round.r) : b.min.x, x1 = round ? Math.min(b.max.x, round.x + round.r) : b.max.x, z0 = round ? Math.max(b.min.z, round.z - round.r) : b.min.z, z1 = round ? Math.min(b.max.z, round.z + round.r) : b.max.z;
      if (x1 <= x0 || z1 <= z0) continue;
      els.push([x0, z0, x1 - x0, z1 - z0]); total += (x1 - x0) * (z1 - z0);
    }
    for (const [x0, z0, w, d] of shuffle(els)) {
      const share = (n * w * d) / total, want = Math.max(least, share < 1 && els.length > n ? (rnd() < share ? 1 : 0) : Math.round(share));
      for (let k = 0, got = 0; k < want * 4 && got < want; k++) {
        const x = x0 + rnd() * w, z = z0 + rnd() * d;
        if (!here({ x, z })) continue;
        yield;
        const g = look(x, z);
        if (!g || !ok(g)) continue;
        if (out.some((o) => Math.abs(o.x - x) < apart && Math.abs(o.z - z) < apart)) continue;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => { const q = look(x + i * clear, z + j * clear); return !q || !ok(q); })) continue;
        if (!free(x, z)) continue;
        out.push({ x, y: g.y, z, yaw: yaw() }); got++;
      }
    }
    return shuffle(out);
  }
  const near = (beds || []).filter(here), green = shrubs ? shrubs().filter(here) : [], list = trees ? trees.list.filter((t) => t.el && here(t)) : [];
  const tops = (names) => shuffle(near.flatMap((b) => b.plants.filter((p) => names.includes(p.kind)))).slice(0, MAX * 2).map((p) => { const [x, y, z] = tipOf(p); return { x, y, z, yaw: yaw() }; });
  function* crowns(want, most = MAX) { // on an outer spray of leaves, facing out
    const out = [];
    for (const t of shuffle(list.filter(want)).slice(0, most)) {
      yield;
      let a, r, x, z;
      if (t.grown) {
        const high = t.grown.clumps.filter((c) => c.z > t.cy), cs = high.length ? high : t.grown.clumps, c = cs[Math.floor(rnd() * cs.length)];
        a = Math.atan2(c.x - t.x, -c.y - t.z) + (rnd() - 0.5); r = c.w * 0.45; x = c.x + Math.sin(a) * r; z = -c.y + Math.cos(a) * r;
      } else { a = yaw(); r = t.r * (0.25 + 0.45 * rnd()); x = t.x + Math.sin(a) * r; z = t.z + Math.cos(a) * r; }
      const y = crownOver(x, z);
      if (y > t.ground + 2) out.push({ x, y, z, yaw: a });
    }
    return out;
  }
  // Trees by where they are, to ask what's over a point: in a real street crowns run into each other.
  const CELL = 16, cells = new Map(), cell = (x, z) => `${Math.floor(x / CELL)} ${Math.floor(z / CELL)}`;
  for (const t of list) { const k = cell(t.x, t.z); cells.has(k) ? cells.get(k).push(t) : cells.set(k, [t]); }
  const about = (x, z) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(cell(x + i * CELL, z + j * CELL)) || []));
  const crownOver = (x, z) => about(x, z).reduce((top, t) => (Math.hypot(t.x - x, t.z - z) < t.r * 1.5 + 1 ? Math.max(top, t.grown ? leafTop(t, x, z) : trees.topOf(t, x, z)) : top), -Infinity);
  /** Room for a bird on the ground there: not in a trunk's root flare, nor in under a shrub. */
  const free = (x, z) => about(x, z).every((t) => Math.hypot(t.x - x, t.z - z) > (t.grown ? t.grown.T * 2 + 0.2 : 0.6)) && !green.some((s) => Math.abs(s.x - x) < s.r && Math.abs(s.z - z) < s.r && Math.hypot(s.x - x, s.z - z) < s.r);
  const kindIn = (re) => (t) => re.test(t.el.typology || "");
  /** The first of these ways of finding places that finds any. */
  function* first(...ways) { for (const w of ways) { const p = yield* w(); if (p.length) return p; } return []; }
  const tree = () => crowns(() => true);
  let water = null;
  const afloat = function* () { return (water ||= yield* inside(WATER, (g) => WATER.test(g.kind), 1.6, lots(90), 2.4, round ? 0 : 6)); };
  const wet = round ? null : elements.filter((e) => e.kind === "pond" && e.center);
  /** On the ground at the edge of what grows there: `r` metres from the middle of each of `at`. */
  function* edge(at, ok) {
    const out = [];
    for (const p of at.slice(0, MAX)) {
      yield;
      const a = yaw(), x = p.x + Math.sin(a) * p.r, z = p.z + Math.cos(a) * p.r, g = look(x, z);
      if (g && ok(g) && free(x, z)) out.push({ x, y: g.y, z, yaw: yaw() });
    }
    return out;
  }
  return {
    foot: () => first(
      function* () { // on the lane's edge, or in under a bed's plants
        return shuffle(near.filter((b) => b.wall < 0).flatMap((b) => {
          const low = b.plants.filter((p) => p.kind === b.kinds[1]), tall = b.plants.filter((p) => p.kind === b.kinds[0]);
          if (!low.length || !tall.length) return [];
          const p = low[Math.floor(rnd() * low.length)], q = tall.reduce((m, t) => (Math.hypot(t.x - p.x, t.z - p.z) < Math.hypot(m.x - p.x, m.z - p.z) ? t : m)), d = Math.hypot(p.x - q.x, p.z - q.z) || 1;
          const x = p.x + ((p.x - q.x) / d) * 0.75, z = p.z + ((p.z - q.z) / d) * 0.75, g = look(x, z);
          return g ? [{ x, y: g.y, z, yaw: yaw() }] : [];
        }));
      },
      () => edge(shuffle(green.map((s) => ({ ...s, r: s.r + 0.25 }))), (g) => g.green || HARD.test(g.kind)), // or at a yard's shrubs
      () => edge(shuffle(list.map((t) => ({ x: t.x, z: t.z, r: (t.grown ? t.grown.T * 2 : 0.6) + 0.4 + rnd() }))), (g) => g.green)), // or on the leaves under the trees
    shrub: () => first(function* () { return tops(["Inkberry", "Winterberry", "Virginia sweetspire", "Sweet pepperbush"]); },
      function* () {
        const out = [];
        for (const s of shuffle(green.filter((q) => q.h > 0.7)).slice(0, MAX)) { yield; const g = look(s.x, s.z); if (g && crownOver(s.x, s.z) === -Infinity) out.push({ x: s.x, y: g.y + s.h * 0.98, z: s.z, yaw: yaw() }); }
        return out;
      }, tree),
    berries: function* () { return [...tops(["Winterberry"]), ...(yield* crowns(kindIn(/Redcedar|Holly/), near.length ? 12 : MAX))]; },
    myrtle: () => first(function* () { return tops(["Wax myrtle"]); }, () => crowns(kindIn(/Bayberry|Wax myrtle/i)), tree),
    switchgrass: () => first(function* () { return tops(["Switchgrass"]); }, () => crowns(kindIn(/Sweetgum|Sycamore|Planetree|Birch|Pine/)), tree),
    tree,
    oak: () => crowns(kindIn(/oak$/i)),
    holly: () => first(function* () {
      const out = [];
      for (const t of shuffle(list.filter(kindIn(/Holly|Redcedar/))).slice(0, MAX)) { yield; if (t.perch) out.push({ x: t.perch.x, y: crownOver(t.perch.x, t.perch.z), z: t.perch.z, yaw: yaw() }); }
      return out;
    }, tree),
    trunk: function* () {
      const out = [];
      for (const t of shuffle(list.slice()).slice(0, MAX)) {
        yield;
        const a = yaw(), y = t.ground + 1.9 + rnd() * 1.3, o = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
        const hit = trees.raycastFirst(ray.set(v.set(t.x + o.x * 1.2, y, t.z + o.z * 1.2), o.clone().negate()), 1.4);
        if (hit && Math.hypot(hit.point.x - t.x, hit.point.z - t.z) < 0.6) out.push({ x: hit.point.x, y, z: hit.point.z, yaw: a + Math.PI, out: o });
      }
      return out;
    },
    lawn: () => inside(round ? /^(park|common|meadow|lot|lot_converted|planting|walkway|grove)$/ : GRASS, (g) => GRASS.test(g.kind) || (g.green && YARD.test(g.kind)), 1.2, lots(260), 0.8, 0),
    water: afloat,
    bank: () => {
      if (wet) return crowns((t) => wet.some((e) => Math.abs(t.x - e.center.x) < (e.box.max.x - e.box.min.x) / 2 + 6 && Math.abs(t.z - e.center.z) < (e.box.max.z - e.box.min.z) / 2 + 6));
      return (function* () { // beside a wide water: trees with some of it within a few metres
        const by = new Set();
        if (!(yield* afloat()).length) return [];
        for (const t of list) { yield; if ([0, 1, 2, 3, 4, 5, 6, 7].some((k) => { const g = look(t.x + Math.sin(k * 0.785) * 9, t.z + Math.cos(k * 0.785) * 9); return g && WATER.test(g.kind); })) by.add(t); }
        return yield* crowns((t) => by.has(t));
      })();
    },
    cattail: function* () {
      return shuffle((stalks || []).filter(here)).slice(0, MAX).map((s) => {
        const top = new THREE.Vector3(0, s.h * 0.82 + 0.2, 0).applyEuler(new THREE.Euler(s.lean, s.yaw, 0));
        return { x: s.x + top.x, y: s.y + top.y, z: s.z + top.z, yaw: yaw() };
      });
    },
    crumbs: () => first(() => edge(shuffle((crumbs || []).filter(here).flatMap((c) => [0, 1, 2, 3, 4].map(() => ({ x: c.x, z: c.z, r: (c.r || 0.9) + rnd() * 1.6 })))), (g) => HARD.test(g.kind) || GRASS.test(g.kind)), // by a bench or a shop's door
      () => inside(/^lot$/, (g) => g.kind === "lot", 0.6, lots(120), 0.8, 0)),
  };
}
const DOWN = new THREE.Vector3(0, -1, 0);
const B_TREES = new Set(["perch", "hop"]); // the habits that will take to a tree
const ROOFS = 19; // metres: over four floors and a parapet

/** How high tree `t`'s leaves are over (x, z), as they're drawn up close: -Infinity where there are none. */
let leafShape = null;
const ON = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), HIT = new THREE.Vector3(), LEAF_RAY = new THREE.Ray();
function leafTop(t, x, z) {
  leafShape ||= clumpGeometry(2).attributes.position;
  let top = -Infinity;
  for (const u of t.grown.clumps) {
    if (Math.hypot(u.x - x, -u.y - z) > u.w * 1.6 || u.z + u.v * 1.6 < top) continue;
    LEAF_RAY.set(ON.set(x - u.x, 0, z + u.y).applyAxisAngle(UPWARD, -u.yaw).divideScalar(u.w).setY(3), DOWN);
    for (let i = 0; i < leafShape.count; i += 3) {
      if (LEAF_RAY.intersectTriangle(A.fromBufferAttribute(leafShape, i), B.fromBufferAttribute(leafShape, i + 1), C.fromBufferAttribute(leafShape, i + 2), false, HIT)) top = Math.max(top, u.z + HIT.y * u.v);
    }
  }
  return top;
}
const UPWARD = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- alive
const PER_HA = 1.7 / 60; // birdlist.js's `flocks` are for Eastside's sixty hectares; round you on a big site they're a bit closer together
const TERRITORY = 260, MOVE = 140, UNSEEN = 100; // metres: how far round you they settle, how far you go before they settle again, and how close a new one may land
const shapes = new Map(); // each kind's geometry, once

/**
 * ctx: placesFor's. `whole`: the site is small enough to fill at once; else they settle round you. Returns { list, meshes,
 * kinds, settle(pos, ms) (call it once a frame), update(dt, t, bird, camPos) -> how many flew up, headOf(i, out),
 * greet(i, bird), singer(pos) -> i or -1, kin(pos, name) -> i or -1 }, or null where there's nowhere for them.
 */
export function buildBirds(scene, ctx, { coarse = false, seed = 1851, whole = true, start = null } = {}) {
  const rnd = rngOf(seed), list = [], meshes = [], SEE = coarse ? 45 : 80, uTime = { value: 0 };
  let found = new Map();
  const material = (rate) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: rate ? THREE.DoubleSide : THREE.FrontSide });
    if (rate) {
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = uTime;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float flap;")
          .replace("#include <begin_vertex>", `#include <begin_vertex>\ntransformed.y += flap * sin(uTime * ${rate.toFixed(1)} + float(gl_InstanceID) * 1.7);`);
      };
      m.customProgramCacheKey = () => `bird flap ${rate.toFixed(1)}`;
    }
    return m;
  };
  const still = material(0), sets = new Map(), CAP = 48; // no more of one look than this are ever near enough to draw
  /** What a kind's males or females are drawn with, made when the first of them turns up. */
  const setOf = (name, B, k) => {
    const looks = [B.look, B.mate && { ...B.look, ...B.mate }].filter(Boolean), i = k % looks.length, key = `${name} ${i}`;
    if (sets.has(key)) return key;
    if (!shapes.has(key)) shapes.set(key, [birdGeometry(B.mm, looks[i], false), birdGeometry(B.mm, looks[i], true)]);
    const s = {}, rate = 6.283 * Math.min(9, 5 + 12 / Math.cbrt(B.mm[0]));
    for (const [m, geo, mat] of [["restMesh", shapes.get(key)[0], still], ["flyMesh", shapes.get(key)[1], material(rate)]]) {
      const im = new THREE.InstancedMesh(geo, mat, CAP);
      im.frustumCulled = false; im.count = 0; im.visible = false;
      scene.add(im); meshes.push(im); s[m] = im;
    }
    sets.set(key, s);
    return key;
  };
  const freshWater = ctx.elements.some((e) => e.kind === "pond");

  /** Fill the ground round `c` (all of it, if `whole`) with the birds that are now too far off to see: out of sight of `c`, unless you've only just been `put` there. */
  function* fill(c, put) {
    const scale = whole ? 1 : ((Math.PI * TERRITORY * TERRITORY) / 1e4) * PER_HA, next = new Map(), round = whole ? null : { x: c.x, z: c.z, r: TERRITORY };
    const at = placesFor(ctx, rnd, round, scale), spare = [];
    list.forEach((b, i) => { if (Math.hypot(b.pos.x - c.x, b.pos.z - c.z) > UNSEEN + 10) spare.push(i); });
    const kept = new Set(list.keys());
    for (const i of spare) kept.delete(i);
    let flock = list.length ? Math.max(...list.map((b) => b.flock)) + 1 : 0;
    for (const [name, B] of Object.entries(BIRDS)) {
      if (B.fresh && !freshWater) continue;
      if (!next.has(B.at)) next.set(B.at, { places: yield* at[B.at](), taken: new Set() }); // kinds that share ground share it out
      yield;
      const { places, taken } = next.get(B.at), leads = [], want = Math.max(1, Math.round(B.flocks * scale * (coarse ? 0.6 : 1)));
      if (!places.length) continue;
      const have = new Set([...kept].filter((i) => list[i].name === name).map((i) => list[i].flock)).size;
      const hidden = (p) => put || Math.hypot(p.x - c.x, p.z - c.z) > UNSEEN;
      for (let f = have; f < want; f++) {
        const lead = places.findIndex((p, i) => !taken.has(i) && hidden(p) && leads.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 30));
        if (lead < 0) break;
        leads.push(places[lead]);
        flock++;
        const near = places.map((p, i) => [Math.hypot(p.x - places[lead].x, p.z - places[lead].z), i]).filter(([d, i]) => d < 14 && !taken.has(i)).sort((a, b) => a[0] - b[0]);
        for (let k = 0; k < B.size; k++) {
          const spot = near[k] ? near[k][1] : -1, home = places[spot < 0 ? lead : spot];
          if (spot >= 0) taken.add(spot);
          else if (B.habit === "perch" || B.habit === "cling") break; // nowhere for it to sit by the others
          const p = { ...home };
          if (spot < 0) { p.x += (rnd() - 0.5) * 1.4; p.z += (rnd() - 0.5) * 1.4; }
          const b = {
            name, B, flock, set: setOf(name, B, k), own: next.get(B.at), places, taken, spot, home: p, pos: new THREE.Vector3(p.x, p.y, p.z), out: p.out || null, yaw: p.yaw, want: p.yaw,
            state: "rest", timer: rnd() * 3, go: 0, lift: 0, pitch: 0, calm: 0, sing: 0, down: 0, seed: rnd() * 10, from: new THREE.Vector3(), to: null, u: 0, long: 1,
          };
          if (spare.length) list[spare.pop()] = b; else list.push(b);
        }
        yield;
      }
    }
    if (!next.has("tree")) next.set("tree", { places: yield* at.tree(), taken: new Set() });
    found = next;
  }
  const run = (g, ms) => { const end = performance.now() + ms; let r; do r = g.next(); while (!r.done && performance.now() < end); return r.done; };
  const centre = new THREE.Vector3(), last = new THREE.Vector3();
  let job = null, rush = false;
  if (!whole) last.copy(centre.copy(start));
  run(fill(centre, true), Infinity);
  if (!list.length && whole) return null;

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), S = new THREE.Vector3(SCALE, SCALE, SCALE), X = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), LEAN = new THREE.Quaternion(), BASIS = new THREE.Matrix4(), P = new THREE.Vector3();
  const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
  const fly = (b, bird) => {
    // Somewhere of its own kind if there's any near; else, for one that perches, a tree.
    const ways = [b.own, B_TREES.has(b.B.habit) && found.get("tree")].filter(Boolean), clear = (q) => !ctx.clear || ctx.clear(b.pos, q);
    if (b.spot >= 0) b.taken.delete(b.spot);
    b.spot = -1;
    b.over = 0;
    for (const w of [...ways, ...ways.map((w) => ({ ...w, over: true }))]) { // round the buildings if it can, over the roofs if it can't
      const i = nextPlace(w.places, w.taken, b.pos, bird.pos.x, bird.pos.z, b.B.habit === "float" ? 5 : 9, w.over ? undefined : clear);
      if (i < 0) continue;
      if (w.over) b.over = Math.max(4, ROOFS - Math.min(b.pos.y, w.places[i].y));
      w.taken.add(i); b.places = w.places; b.taken = w.taken; b.spot = i; b.home = { ...w.places[i] };
      break;
    }
    b.state = "fly"; b.from.copy(b.pos); b.to = new THREE.Vector3(b.home.x, b.home.y, b.home.z); b.u = 0;
    b.long = Math.max(0.8, b.from.distanceTo(b.to) / (b.B.mm[0] > 300 ? 9 : 7) + b.over / 6); b.lift = b.down = b.pitch = 0;
  };
  /** One step of a bird at rest, by its habit. */
  const live = (b, dt, t) => {
    const { habit, look } = b.B;
    b.timer -= dt;
    if (habit === "perch") {
      if (b.timer <= 0) { b.want += (rnd() - 0.5) * 2.2; b.timer = 0.8 + rnd() * 3; }
      b.pitch = 0.08 * Math.sin(t * 0.9 + b.seed);
    } else if (habit === "cling") { // hitch up the trunk, stop, drum
      if (b.timer <= 0) { b.go = rnd() < 0.5 ? 1 : 0; b.timer = b.go ? 0.5 : 1.2 + rnd() * 2; if (b.pos.y > b.home.y + 0.7) b.pos.y = b.home.y; }
      if (b.go) b.pos.y += Math.max(0, Math.sin(t * 14)) * 0.35 * dt;
      b.pitch = b.go ? 0 : 0.16 * Math.max(0, Math.sin(t * 34)) * (Math.sin(t * 1.3 + b.seed) > 0.2 ? 1 : 0);
    } else if (habit === "float") {
      if (b.timer <= 0) { // turn; now and then a dive, or tip up
        b.timer = 2.5 + rnd() * 5; b.want = Math.atan2(b.home.x - b.pos.x, b.home.z - b.pos.z) + (rnd() - 0.5) * 2.4;
        if (!b.down && rnd() < 0.5) b.down = look.dives ? 4 + rnd() * 2 : -(1.6 + rnd());
      }
      const T = 0.022 * Math.cbrt(b.B.mm[0]) * SCALE, dive = b.down > 0, tip = b.down < 0;
      if (b.down) { b.down -= Math.sign(b.down) * dt; if (Math.abs(b.down) < dt) b.down = 0; }
      b.pitch += ((dive ? 0.9 : tip ? 1.35 : 0) - b.pitch) * Math.min(1, dt * 5);
      b.lift += ((dive ? -T * 1.9 : tip ? T * 0.05 : 0) - b.lift) * Math.min(1, dt * 4);
      const v = tip ? 0 : dive ? 0.35 : 0.16, nx = b.pos.x + Math.sin(b.yaw) * v * dt, nz = b.pos.z + Math.cos(b.yaw) * v * dt;
      if (Math.hypot(nx - b.home.x, nz - b.home.z) < 1) { b.pos.x = nx; b.pos.z = nz; } else b.want = Math.atan2(b.home.x - b.pos.x, b.home.z - b.pos.z);
    } else { // on the ground: hop and scratch, run and stop, or walk and peck
      if (b.timer <= 0) {
        b.go = b.go ? 0 : 1;
        b.timer = b.go ? (habit === "run" ? 0.5 + rnd() * 0.5 : 0.3 + rnd() * 0.9) : 1 + rnd() * 2.6;
        if (b.go) b.want = Math.hypot(b.pos.x - b.home.x, b.pos.z - b.home.z) > (habit === "hop" ? 0.35 : 1) ? Math.atan2(b.home.x - b.pos.x, b.home.z - b.pos.z) : b.want + (rnd() - 0.5) * 2.6;
      }
      if (b.go) { const v = { hop: 0.45, run: 1.3, walk: 0.3 }[habit]; b.pos.x += Math.sin(b.yaw) * v * dt; b.pos.z += Math.cos(b.yaw) * v * dt; }
      b.lift = b.go && habit === "hop" ? Math.abs(Math.sin(t * 13 + b.seed)) * 0.03 : 0;
      b.pitch = b.go ? 0 : habit === "run" ? 0.12 : 0.75 * Math.max(0, Math.sin(t * 5 + b.seed)) ** 4; // a robin stands and looks; the rest peck
    }
  };

  return {
    list, meshes,
    get kinds() { return [...new Set(list.map((b) => b.name))]; },
    /** Once a frame: when you've gone far enough, `ms` milliseconds of settling the ground round you. */
    settle(pos, ms = 2) {
      if (whole) return;
      const gone = Math.hypot(pos.x - centre.x, pos.z - centre.z), put = gone > MOVE && Math.hypot(pos.x - last.x, pos.z - last.z) > 25; // set down somewhere else: they can be there already, beside you
      last.copy(pos);
      if (job && !put) { if (run(job, rush ? ms * 6 : ms)) job = null; return; }
      if (gone < MOVE) return;
      centre.copy(pos);
      job = fill(pos.clone(), rush = put); // (a jump cuts the view anyway: hurry)
    },
    headOf: (i, out) => out.copy(list[i].pos).setY(list[i].pos.y + 0.06 * Math.cbrt(list[i].B.mm[0]) * SCALE),
    /** One's flock stays put for a while, though you hurry up to it. */
    wait(i, seconds) { for (const o of list) if (o.flock === list[i].flock) o.calm = Math.max(o.calm, seconds); },
    /** You chirp at one: it turns to you, stays a while, and sings. */
    greet(i, bird) {
      const b = list[i], to = (o) => Math.atan2(bird.pos.x - o.pos.x, bird.pos.z - o.pos.z);
      b.calm = 8; b.sing = 1.6; b.timer = 2; b.go = 0;
      if (!b.out) b.want = to(b);
      if (b.name !== "White-throated Sparrow") return;
      for (const o of list) if (o.flock === b.flock && o.state === "rest") { // the flock comes over to see who's there
        const a = o.seed * 2, y = o.home.y;
        o.calm = 12; o.home = { ...o.home, x: bird.pos.x + Math.sin(a) * 0.5, y, z: bird.pos.z + Math.cos(a) * 0.5 };
        if (o !== b) { o.want = to(o); o.go = 1; o.timer = 0.5 + o.pos.distanceTo(bird.pos) / 0.45; }
      }
    },
    update(dt, t, bird, camPos) {
      uTime.value = t;
      let flushed = 0;
      const scared = new Set();
      for (const b of list) {
        b.near = b.pos.distanceToSquared(camPos) < SEE * SEE;
        if (!b.near && b.state !== "fly") continue;
        b.calm = Math.max(0, b.calm - dt); b.sing = Math.max(0, b.sing - dt);
        if (b.state === "fly") {
          b.u = Math.min(1, b.u + dt / b.long);
          const e = b.u * b.u * (3 - 2 * b.u);
          b.pos.lerpVectors(b.from, b.to, e);
          b.pos.y += b.over ? Math.sqrt(Math.sin(Math.PI * b.u)) * b.over : Math.sin(Math.PI * b.u) * Math.min(3.5, 0.6 + b.long * 0.9);
          b.yaw = turn(b.yaw, Math.atan2(b.to.x - b.from.x, b.to.z - b.from.z), Math.min(1, dt * 10));
          if (b.u >= 1) { b.state = "rest"; b.pos.copy(b.to); b.yaw = b.want = b.home.yaw; b.out = b.home.out || null; b.timer = 0.6 + rnd(); }
          continue;
        }
        live(b, dt, t);
        b.yaw = turn(b.yaw, b.want, Math.min(1, dt * 9));
        const kin = b.name === bird.kind, r = bird.air || bird.speed > 2.2 ? (kin ? 0.9 : 2) : kin ? 0.2 : 0.55;
        if (!b.calm && Math.abs(b.pos.x - bird.pos.x) < r && Math.abs(b.pos.z - bird.pos.z) < r && Math.abs(b.pos.y - bird.pos.y) < 1.4) scared.add(b.flock);
      }
      if (scared.size) for (const b of list) if (scared.has(b.flock) && b.state === "rest" && b.near && !b.calm) { fly(b, bird); flushed++; }
      for (const s of sets.values()) s.rest = s.wing = 0;
      for (const b of list) {
        if (!b.near) continue;
        const s = sets.get(b.set);
        if (b.state === "fly") {
          if (s.wing < CAP) s.flyMesh.setMatrixAt(s.wing++, M.compose(P.copy(b.pos), Q.setFromEuler(E.set(-0.1 * Math.cos(Math.PI * b.u), b.yaw, 0)), S));
          continue;
        }
        if (s.rest >= CAP) continue;
        if (b.out) { // on a trunk: head up, feet to the bark
          BASIS.makeBasis(X.crossVectors(b.out, UP).normalize(), b.out, UP);
          Q.setFromRotationMatrix(BASIS).multiply(LEAN.setFromAxisAngle(X.set(1, 0, 0), b.pitch + 0.1));
        } else Q.setFromEuler(E.set(b.pitch - (b.sing ? 0.25 + 0.1 * Math.sin(t * 22) : 0), b.yaw, 0));
        s.restMesh.setMatrixAt(s.rest++, M.compose(P.set(b.pos.x, b.pos.y + b.lift, b.pos.z), Q, S));
      }
      for (const s of sets.values()) for (const [m, n] of [[s.restMesh, s.rest], [s.flyMesh, s.wing]]) { m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true; }
      return flushed;
    },
    /** Someone near (x, y, z) who feels like singing, or -1: the keener singers oftener, by chance. */
    singer(pos, within = 30) {
      let best = -1, score = 0;
      list.forEach((b, i) => { const d = b.pos.distanceTo(pos); if (d > within || b.state !== "rest" || b.down > 0) return; const w = b.B.sings * (1 - d / within) * Math.random(); if (w > score) { score = w; best = i; } });
      return best;
    },
    /** The nearest of a kind, close enough to hear you sing, or -1. */
    kin(pos, name, within = 45) {
      let best = -1, far = within;
      list.forEach((b, i) => { if (b.name !== name || b.state !== "rest" || b.down > 0) return; const d = b.pos.distanceTo(pos); if (d < far) { far = d; best = i; } });
      return best;
    },
  };
}
