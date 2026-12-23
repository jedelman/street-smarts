// The birds: eighteen kinds from Dawn Chorus's list for Norfolk (birdlist.js), each where it would be in November. Sparrows
// scratch at the foot of the beds, waxwings strip the winterberries, a woodpecker hitches up a trunk, buffleheads dive.
// They let another small bird come close, and fly to their next perch when you rush them. Low-poly, built from each kind's
// measured sizes; drawn as two instanced meshes a kind (at rest, on the wing), and only near you. Decoration, not data.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BIRDS, nextPlace } from "./birdlist.js";
import { rngOf } from "./bedplan.js";
import { tipOf } from "./beds.js";
import { clumpGeometry } from "./grove.js";

const SCALE = 1.3; // the sparrow you are is 1.3 times life size (main.js's SIZE), so they are too
const COLOR = new THREE.Color();

// ---------------------------------------------------------------- the bodies
/** Color each face by where its middle is on the shape before it's stretched. */
function paint(geo, colorOf) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    COLOR.set(typeof colorOf === "string" ? colorOf : colorOf(x, y, z));
    for (let k = 0; k < 3; k++) COLOR.toArray(col, (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  g.setAttribute("flap", new THREE.BufferAttribute(new Float32Array(p.count), 1));
  return g;
}
const ball = (w = 10, h = 8) => new THREE.SphereGeometry(1, w, h);

/** One kind of bird facing +z, its feet (a duck's waterline) at y = 0. `flying`: level, legs tucked, wings out for the shader to beat. */
export function birdGeometry([mass, bill, depth, leg, wing, tail], L, flying) {
  const T = 0.022 * Math.cbrt(mass), mm = 0.001, duck = L.shape === "duck", dove = L.shape === "dove", parts = [];
  const tilt = flying ? 0.05 : duck ? 0.04 : dove ? 0.25 : 0.5, legs = flying || duck ? 0 : leg * mm * 0.95;
  const c = Math.cos(tilt), s = Math.sin(tilt), cy = duck ? T * 0.17 : legs + T * 0.33, w = T * (duck ? 0.4 : 0.34), h = T * (duck ? 0.33 : 0.35), l = T * (duck ? 0.78 : 0.68);
  const along = (d, up) => [0, cy + d * s + up * c, d * c - up * s]; // a point on the body's own axes
  const add = (g) => parts.push(g);

  add(paint(ball(12, 8), (x, y, z) => (L.rump && z < -0.5 && y > 0.05 ? L.rump
    : L.band && z > 0.5 && z < 0.78 && y < 0.55 ? L.band
    : L.breast && z > 0.3 && y < 0.5 ? L.breast
    : L.flank && Math.abs(x) > 0.55 && y < 0.25 && z < 0.5 ? L.flank
    : L.saddle && y > 0.6 && Math.abs(x) < 0.35 ? L.saddle
    : y > (duck ? 0.35 : 0.12) || (z < -0.75 && !duck) ? L.back : L.belly)).scale(w, h, l).rotateX(-tilt).translate(0, cy, 0));

  const R = T * (duck ? 0.24 : dove ? 0.19 : 0.29) * (L.bigHead || 1), [, hy, hz] = duck ? [0, cy + T * 0.52, T * 0.62] : along(T * (flying ? 0.68 : 0.5), T * (flying ? 0.12 : 0.34));
  if (duck || dove) { // a neck
    const [, by, bz] = along(T * 0.5, T * 0.1), a = new THREE.Vector3(0, by, bz), b = new THREE.Vector3(0, hy, hz), d = b.clone().sub(a), len = d.length();
    add(paint(new THREE.CylinderGeometry(R * 0.72, R * (duck ? 1.05 : 1.25), len, 8, 2), (x, y) => (L.collar && y < 0 ? L.collar : L.throat && duck && y < 0 ? L.throat : dove ? L.head : L.head))
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a.add(b).multiplyScalar(0.5).toArray()));
  }
  add(paint(ball(12, 9), (x, y, z) => (L.lores && z > 0.5 && y > 0.08 && y < 0.5 && Math.abs(x) > 0.2 ? L.lores : L.mask && z > 0.35 && y > -0.5 && y < 0.32 ? L.mask
    : L.bib && z > 0.1 && y < -0.3 ? L.bib : L.throat && z > 0.1 && y < -0.3 ? L.throat
    : L.cheek && Math.abs(x) > 0.55 && Math.abs(y) < 0.35 ? L.cheek
    : L.nape && z < -0.25 && y > -0.15 && y < 0.75 ? L.nape
    : L.brow && y > 0.12 && y < 0.5 && Math.abs(x) > 0.35 ? L.brow
    : L.stripe && Math.abs(x) < 0.28 && y > 0.5 ? L.stripe
    : L.cap && y > 0.3 ? L.cap : L.collar && !duck && y < -0.45 ? L.collar : L.head)).scale(R * 0.95, R * 0.95, R).translate(0, hy, hz));
  if (L.crest) add(paint(new THREE.ConeGeometry(R * 0.55, R * 1.5 * L.crest, 5), L.cap || L.head).rotateX(-0.75).translate(0, hy + R * 0.95, hz - R * 0.5));
  const B = bill * mm * 0.85, D = depth * mm;
  add(paint(duck ? new THREE.BoxGeometry(D * 1.1, D * 0.55, B).translate(0, 0, B / 2) : new THREE.ConeGeometry(D / 2, B, 5).rotateX(Math.PI / 2).translate(0, 0, B / 2), L.bill).translate(0, hy - R * 0.12, hz + R * 0.86));
  for (const k of [1, -1]) add(paint(new THREE.OctahedronGeometry(R * 0.17, 0), "#0e0c0b").translate(k * R * 0.78, hy + R * 0.14, hz + R * 0.52));

  // The tail: out along the back, or cocked up over it.
  const tl = tail * mm * (duck ? 0.6 : 0.85), up = flying ? 0 : L.tailUp ? 1.15 + tilt : dove ? 0.12 : duck ? 0.25 : -0.12, tw = T * (flying ? 0.4 : 0.24);
  add(paint(new THREE.BoxGeometry(tw, T * 0.05, tl, 3, 1, 4), (x, y, z) => (L.tip && z < -tl * 0.3 ? L.tip : L.edge && Math.abs(x) > tw * 0.2 ? L.edge : L.tail))
    .translate(0, 0, -tl / 2).rotateX(up - tilt).translate(...along(-l * 0.8, h * 0.25)));

  if (!flying) {
    for (const k of [1, -1]) { // wings, folded
      add(paint(ball(8, 6), (x, y, z) => (L.epaulet && z > 0.35 && y > -0.1 ? L.epaulet : L.bars && (Math.abs(z - 0.42) < 0.14 || (Math.abs(z) < 0.12 && y < 0.3)) ? L.bars
        : L.spots && z < 0 && Math.sin(z * 31 + y * 17) > 0.75 ? L.spots : L.wing)).scale(T * 0.09, h * 0.66, l * 0.82).rotateX(-tilt * 0.8).translate(k * w * 0.9, cy + h * 0.14, -T * 0.12));
      if (legs) add(paint(new THREE.BoxGeometry(T * 0.035, legs + T * 0.1, T * 0.035), L.leg || "#4a4038").translate(k * T * 0.12, (legs + T * 0.1) / 2, T * 0.02));
    }
  } else {
    const b = wing * mm * 1.35, chord = T * (duck ? 0.62 : 0.8), y0 = cy + h * 0.45;
    for (const k of [1, -1]) {
      const P = [[k * w * 0.5, chord * 0.55, 0], [k * w * 0.5, -chord * 0.45, 0], [k * b * 0.5, chord * 0.62, 0.35], [k * b * 0.5, -chord * 0.4, 0.35], [k * b, -chord * 0.1, 1], [k * b * 0.86, -chord * 0.35, 0.9]];
      const F = [[0, 1, 2], [2, 1, 3], [2, 3, 5], [2, 5, 4]], pos = [], flap = [];
      for (const f of F) for (const i of f) { pos.push(P[i][0], y0, P[i][1]); flap.push(P[i][2] * b * 0.72); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      const wingG = paint(g, (x, y, z) => (L.epaulet && Math.abs(x) < b * 0.35 && z > 0 ? L.epaulet : L.bars && Math.abs(Math.abs(x) - b * 0.5) < b * 0.13 ? L.bars : L.wing));
      wingG.setAttribute("flap", new THREE.Float32BufferAttribute(flap, 1));
      add(wingG);
    }
  }
  for (const g of parts) g.computeVertexNormals();
  return mergeGeometries(parts, false);
}

// ---------------------------------------------------------------- the places
/**
 * Where each kind can be: { name: [{ x, y, z, yaw, out }] }. `out` is a trunk's outward normal, for one that clings.
 * `look(x, z)` -> { y, kind }; `clear(a, b)`: nothing built between them; `trees`: trees.js's; `beds`: beds.js's plan; `stalks`: wetland.js's cattails.
 */
function placesFor({ elements, look, trees, beds, stalks }, rnd) {
  const shuffle = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const yaw = () => rnd() * 6.283, ray = new THREE.Ray(), v = new THREE.Vector3(), MAX = 160;
  const inside = (kinds, clear, n, apart, least) => { // about `n` points on open ground, shared out by area with `least` a piece: `clear` metres from anything else and `apart` from each other
    const els = elements.filter((e) => kinds.test(e.kind || "") && e.center && !e.box.isEmpty()), out = [];
    const total = els.reduce((s, e) => s + (e.box.max.x - e.box.min.x) * (e.box.max.z - e.box.min.z), 0);
    for (const e of els) {
      const b = e.box, want = Math.max(least, Math.round((n * (b.max.x - b.min.x) * (b.max.z - b.min.z)) / total));
      for (let k = 0, got = 0; k < want * 4 && got < want; k++) {
        const x = b.min.x + rnd() * (b.max.x - b.min.x), z = b.min.z + rnd() * (b.max.z - b.min.z), g = look(x, z);
        if (!g || !kinds.test(g.kind)) continue;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => { const q = look(x + i * clear, z + j * clear); return !q || !kinds.test(q.kind); })) continue;
        if (out.some((o) => Math.abs(o.x - x) < apart && Math.abs(o.z - z) < apart)) continue;
        out.push({ x, y: g.y, z, yaw: yaw() }); got++;
      }
    }
    return shuffle(out);
  };
  const tops = (names) => shuffle((beds || []).flatMap((b) => b.plants.filter((p) => names.includes(p.kind)))).slice(0, MAX * 2).map((p) => { const [x, y, z] = tipOf(p); return { x, y, z, yaw: yaw() }; });
  const list = trees ? trees.list.filter((t) => t.el) : [];
  const crowns = (want) => shuffle(list.filter(want)).slice(0, MAX).map((t) => { // on an outer spray of leaves, facing out
    const high = t.grown.clumps.filter((c) => c.z > t.cy), cs = high.length ? high : t.grown.clumps, c = cs[Math.floor(rnd() * cs.length)];
    const a = Math.atan2(c.x - t.x, -c.y - t.z) + (rnd() - 0.5), r = c.w * 0.45, x = c.x + Math.sin(a) * r, z = -c.y + Math.cos(a) * r, y = leafTop(t, x, z);
    return y > t.ground + 2 ? { x, y, z, yaw: a } : null;
  }).filter(Boolean);
  const kindIn = (re) => (t) => re.test(t.el.typology || "");
  const water = inside(/^pond$/, 1.6, 90, 2.4, 6), wet = elements.filter((e) => e.kind === "pond" && e.center);
  return {
    foot: () => shuffle((beds || []).filter((b) => b.wall < 0).flatMap((b) => { // on the lane's edge, or in under the plants
      const low = b.plants.filter((p) => p.kind === b.kinds[1]), tall = b.plants.filter((p) => p.kind === b.kinds[0]);
      if (!low.length || !tall.length) return [];
      const p = low[Math.floor(rnd() * low.length)], q = tall.reduce((m, t) => (Math.hypot(t.x - p.x, t.z - p.z) < Math.hypot(m.x - p.x, m.z - p.z) ? t : m)), d = Math.hypot(p.x - q.x, p.z - q.z) || 1;
      const x = p.x + ((p.x - q.x) / d) * 0.75, z = p.z + ((p.z - q.z) / d) * 0.75, g = look(x, z);
      return g ? [{ x, y: g.y, z, yaw: yaw() }] : [];
    })),
    shrub: () => tops(["Inkberry", "Winterberry", "Virginia sweetspire", "Sweet pepperbush"]),
    berries: () => [...tops(["Winterberry"]), ...crowns(kindIn(/Redcedar/)).slice(0, 12)],
    myrtle: () => tops(["Wax myrtle"]),
    switchgrass: () => tops(["Switchgrass"]),
    tree: () => crowns(() => true),
    oak: () => crowns(kindIn(/Oak$/)),
    holly: () => shuffle(list.filter(kindIn(/Holly|Redcedar/))).slice(0, MAX).map((t) => (t.perch ? { x: t.perch.x, y: leafTop(t, t.perch.x, t.perch.z), z: t.perch.z, yaw: yaw() } : null)).filter(Boolean),
    trunk: () => shuffle(list.slice()).slice(0, MAX).map((t) => {
      const a = yaw(), y = t.ground + 1.9 + rnd() * 1.3, out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const hit = trees.raycastFirst(ray.set(v.set(t.x + out.x * 1.2, y, t.z + out.z * 1.2), out.clone().negate()), 1.4);
      return hit && Math.hypot(hit.point.x - t.x, hit.point.z - t.z) < 0.6 ? { x: hit.point.x, y, z: hit.point.z, yaw: a + Math.PI, out } : null;
    }).filter(Boolean),
    lawn: () => inside(/^(park|common|meadow)$/, 1.2, 260, 0.8, 0),
    water: () => water,
    bank: () => crowns((t) => wet.some((e) => Math.abs(t.x - e.center.x) < (e.box.max.x - e.box.min.x) / 2 + 6 && Math.abs(t.z - e.center.z) < (e.box.max.z - e.box.min.z) / 2 + 6)),
    cattail: () => shuffle((stalks || []).slice()).slice(0, MAX).map((s) => {
      const top = new THREE.Vector3(0, s.h * 0.82 + 0.2, 0).applyEuler(new THREE.Euler(s.lean, s.yaw, 0));
      return { x: s.x + top.x, y: s.y + top.y, z: s.z + top.z, yaw: yaw() };
    }),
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
/**
 * ctx: placesFor's. Returns { list, meshes, kinds, update(dt, t, bird, camPos) -> how many flew up, headOf(i, out), greet(i, bird),
 * singer(pos) -> i or -1 }, or null where there's nowhere for them.
 */
export function buildBirds(scene, ctx, { coarse = false, seed = 1851 } = {}) {
  const rnd = rngOf(seed), at = placesFor(ctx, rnd), found = new Map(), list = [], meshes = [], SEE = coarse ? 45 : 80, uTime = { value: 0 };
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
  const still = material(0), sets = [];
  for (const [name, B] of Object.entries(BIRDS)) {
    if (!found.has(B.at)) found.set(B.at, { places: at[B.at](), taken: new Set() }); // kinds that share ground share it out
    const { places, taken } = found.get(B.at), leads = [], flocks = Math.max(1, Math.round(B.flocks * (coarse ? 0.6 : 1)));
    if (!places.length) continue;
    const sex = [B.look, B.mate && { ...B.look, ...B.mate }].filter(Boolean).map((L) => ({ rest: birdGeometry(B.mm, L, false), fly: birdGeometry(B.mm, L, true), birds: [] }));
    for (let f = 0; f < flocks; f++) {
      const lead = places.findIndex((p, i) => !taken.has(i) && leads.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 30));
      if (lead < 0) break;
      leads.push(places[lead]);
      const near = places.map((p, i) => [Math.hypot(p.x - places[lead].x, p.z - places[lead].z), i]).filter(([d, i]) => d < 14 && !taken.has(i)).sort((a, b) => a[0] - b[0]);
      for (let k = 0; k < B.size; k++) {
        const spot = near[k] ? near[k][1] : -1, home = places[spot < 0 ? lead : spot];
        if (spot >= 0) taken.add(spot);
        else if (B.habit === "perch" || B.habit === "cling") break; // nowhere for it to sit by the others
        const p = { ...home };
        if (spot < 0) { p.x += (rnd() - 0.5) * 1.4; p.z += (rnd() - 0.5) * 1.4; }
        const s = sex[k % sex.length], b = {
          name, B, flock: `${name} ${f}`, own: found.get(B.at), places, taken, spot, home: p, pos: new THREE.Vector3(p.x, p.y, p.z), out: p.out || null, yaw: p.yaw, want: p.yaw,
          state: "rest", timer: rnd() * 3, go: 0, lift: 0, pitch: 0, calm: 0, sing: 0, down: 0, seed: rnd() * 10, from: new THREE.Vector3(), to: null, u: 0, long: 1,
        };
        s.birds.push(b); list.push(b);
      }
    }
    const rate = 6.283 * Math.min(9, 5 + 12 / Math.cbrt(B.mm[0]));
    for (const s of sex) {
      if (!s.birds.length) continue;
      for (const [k, geo, mat] of [["restMesh", s.rest, still], ["flyMesh", s.fly, material(rate)]]) {
        const im = new THREE.InstancedMesh(geo, mat, s.birds.length);
        im.frustumCulled = false; im.count = 0; im.visible = false;
        scene.add(im); meshes.push(im); s[k] = im;
      }
      sets.push(s);
    }
  }
  if (!list.length) return null;

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), S = new THREE.Vector3(SCALE, SCALE, SCALE), X = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), BASIS = new THREE.Matrix4(), P = new THREE.Vector3();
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
    kinds: [...new Set(list.map((b) => b.name))],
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
        const r = bird.air || bird.speed > 2.2 ? 2 : 0.55;
        if (!b.calm && Math.abs(b.pos.x - bird.pos.x) < r && Math.abs(b.pos.z - bird.pos.z) < r && Math.abs(b.pos.y - bird.pos.y) < 1.4) scared.add(b.flock);
      }
      if (scared.size) for (const b of list) if (scared.has(b.flock) && b.state === "rest" && b.near && !b.calm) { fly(b, bird); flushed++; }
      for (const s of sets) {
        let rest = 0, wing = 0;
        for (const b of s.birds) {
          if (!b.near) continue;
          if (b.state === "fly") { M.compose(P.copy(b.pos), Q.setFromEuler(E.set(-0.1 * Math.cos(Math.PI * b.u), b.yaw, 0)), S); s.flyMesh.setMatrixAt(wing++, M); continue; }
          if (b.out) { // on a trunk: head up, feet to the bark
            BASIS.makeBasis(X.crossVectors(b.out, UP).normalize(), b.out, UP);
            Q.setFromRotationMatrix(BASIS).multiply(new THREE.Quaternion().setFromAxisAngle(X.set(1, 0, 0), b.pitch + 0.1));
          } else Q.setFromEuler(E.set(b.pitch - (b.sing ? 0.25 + 0.1 * Math.sin(t * 22) : 0), b.yaw, 0));
          s.restMesh.setMatrixAt(rest++, M.compose(P.set(b.pos.x, b.pos.y + b.lift, b.pos.z), Q, S));
        }
        for (const [m, n] of [[s.restMesh, rest], [s.flyMesh, wing]]) { m.count = n; m.visible = n > 0; if (n) m.instanceMatrix.needsUpdate = true; }
      }
      return flushed;
    },
    /** Someone near (x, y, z) who feels like singing, or -1: the keener singers oftener, by chance. */
    singer(pos, within = 30) {
      let best = -1, score = 0;
      list.forEach((b, i) => { const d = b.pos.distanceTo(pos); if (d > within || b.state !== "rest" || b.down > 0) return; const w = b.B.sings * (1 - d / within) * Math.random(); if (w > score) { score = w; best = i; } });
      return best;
    },
  };
}
