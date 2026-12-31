// Shops you can go into. Come up to a shopfront and its painted window gives way to a real room (roomplan.js lays it out):
// the wall is cut away at the panes and the doorway (seethrough.js), the door stands open, and there's a floor to land on.
// One room at a time, the nearest, built as you come and dropped as you leave, so sixteen hundred shops weigh no more than one.
// The front, its door and how deep the building goes are the plan's; the room behind it is ours.
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { seeThrough, see } from "./seethrough.js";
import { fitRoom, layRoom, CEILING } from "./roomplan.js";
import { openAir } from "./openair.js";

export const SLOTS = 3; // people a room can hold: people.js keeps this many for whichever is open
const AWAY = 1e5, NEAR = 9, LET_GO = 12, PORCH = 1.7; // metres; PORCH: how far out in front still counts as at the door
const lin = new Map(), color = new THREE.Color();
const linear = (hex) => { let c = lin.get(hex); if (!c) { color.set(hex); lin.set(hex, (c = [color.r, color.g, color.b])); } return c; };
function rngFor(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), h | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Unit shapes as [positions, normals, indices]: a box and a can stand on y = 0, a ball and a ring sit round their middles.
const take = (g) => [g.attributes.position.array, g.attributes.normal.array, g.index.array];
let UNIT = null;
const unit = () => UNIT || (UNIT = { box: take(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), ball: take(new THREE.SphereGeometry(1, 7, 5)), small: take(new THREE.SphereGeometry(1, 5, 4)) });
const cans = new Map();
const canOf = (taper, sides) => { // small ones on a shelf get five sides, and no bottom
  const k = `${Math.round(taper * 10)}|${sides}`;
  if (!cans.has(k)) { const g = take(new THREE.CylinderGeometry(Math.round(taper * 10) / 10, 1, 1, sides).translate(0, 0.5, 0)); if (sides < 8) g[2] = g[2].slice(0, -sides * 3); cans.set(k, g); }
  return cans.get(k);
};
const rings = new Map();
const ringOf = (r, t) => { const k = `${r}|${t}`; if (!rings.has(k)) rings.set(k, take(new THREE.TorusGeometry(r, t, 4, 18))); return rings.get(k); };

/** A room's drawing and what stops a bird, both in its own frame. `front`: { glass, door } in the room's x, y from its floor. */
function raise(plan, { wide: W, deep: D, front }) {
  const pos = [], col = [], idx = [], hard = [], hardIdx = [];
  const lamps = plan.lamps, dim = plan.dim;
  /** The light on a surface at x, y, z facing nx, ny, nz: the lamps, warm; the day through the glass, cool; and what bounces. */
  const light = (x, y, z, nx, ny, nz) => {
    let w = 0;
    for (const l of lamps) { const a = l[0] - x, b = l[1] - y, c = l[2] - z, q = a * a + b * b + c * c, d = Math.sqrt(q) || 1e-3; w += (0.22 + 0.78 * Math.max(0, (a * nx + b * ny + c * nz) / d)) / (0.8 + q * 0.42); }
    const day = 0.62 * Math.exp(-Math.max(0, z) / 2.4) * (0.35 + 0.65 * Math.max(0, -nz)), k = 0.86 * w * dim, low = 0.86 + 0.14 * Math.min(1, y / 0.8);
    return [(0.3 + k * 1.0 + day * 0.86) * low, (0.275 + k * 0.84 + day * 0.93) * low, (0.245 + k * 0.6 + day) * low];
  };
  const vert = (x, y, z, nx, ny, nz, c, glow, shade = 1) => {
    const l = glow ? [glow, glow, glow] : light(x, y, z, nx, ny, nz);
    pos.push(x, y, z); col.push(c[0] * l[0] * shade, c[1] * l[1] * shade, c[2] * l[2] * shade);
  };
  const quad = (a, b, c, d, n, hue, shade) => { const i = pos.length / 3; for (const p of [a, b, c, d]) vert(p[0], p[1], p[2], n[0], n[1], n[2], hue, 0, shade ? shade(p) : 1); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const wallOf = (a, b, c, d) => { const i = hard.length / 3; hard.push(...a, ...b, ...c, ...d); hardIdx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const block = (x, y, z, sx, sy, sz) => {
    const [P, , I] = unit().box, i = hard.length / 3;
    for (let k = 0; k < P.length; k += 3) hard.push(x + P[k] * sx, y + P[k + 1] * sy, z + P[k + 2] * sz);
    for (const v of I) hardIdx.push(i + v);
  };
  const stamp = ([P, N, I], x, y, z, sx, sy, sz, hue, glow, across = false) => {
    const i = pos.length / 3;
    for (let k = 0; k < P.length; k += 3) {
      const px = across ? P[k + 2] : P[k], pz = across ? -P[k] : P[k + 2], nx = across ? N[k + 2] : N[k], nz = across ? -N[k] : N[k + 2];
      vert(x + px * sx, y + P[k + 1] * sy, z + pz * sz, nx, N[k + 1], nz, hue, glow);
    }
    for (const v of I) idx.push(i + v);
  };
  const feet = [];
  for (const s of plan.shapes) {
    const c = s.color ? linear(s.color) : null;
    if (s.s === "box") {
      if (c) stamp(unit().box, s.x, s.y, s.z, s.sx, s.sy, s.sz, c, s.glow);
      if (s.solid) block(s.x, s.y, s.z, s.sx, s.sy, s.sz);
      if (s.y < 0.2 && s.sy > 0.1) feet.push([s.x - s.sx / 2, s.x + s.sx / 2, s.z - s.sz / 2, s.z + s.sz / 2]);
    } else if (s.s === "can") {
      stamp(canOf(s.r2 / s.r, s.r < 0.075 ? 5 : 8), s.x, s.y, s.z, s.r, s.h, s.r, c, s.glow);
      if (s.solid) block(s.x, s.y, s.z, s.r * 1.8, s.h, s.r * 1.8);
      if (s.y < 0.2 && s.r > 0.1) feet.push([s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r]);
    } else if (s.s === "ball") stamp(s.r < 0.08 ? unit().small : unit().ball, s.x, s.y, s.z, s.r, s.r * s.sy, s.r, c, s.glow);
    else stamp(ringOf(s.r, s.t), s.x, s.y, s.z, 1, 1, 1, c, s.glow, s.across);
  }

  // The floor, darker close to what stands on it.
  const under = (p) => { let k = 1; for (const f of feet) { const d = Math.hypot(Math.max(f[0] - p[0], 0, p[0] - f[1]), Math.max(f[2] - p[2], 0, p[2] - f[3])); if (d < 0.7) k = Math.min(k, 1 - 0.42 * Math.exp(-d / 0.2)); } return k; };
  const tones = { boards: ["#9a7048", "#8f6741", "#a57a50", "#946b45"], tiles: ["#e6dcc4", "#b9a184"], stone: ["#a9a49a", "#b3aea3", "#9f9a90"], carpet: ["#7d8578"] }[plan.floor], hue = tones.map(linear), roll = rngFor(plan.trade);
  const across = plan.floor === "boards" ? 0.2 : plan.floor === "tiles" ? 0.36 : 0.5, along = plan.floor === "boards" ? 0.6 : across, nx = Math.ceil(W / across), nz = Math.ceil(D / along);
  for (let i = 0; i < nx; i++) {
    let tone = 0;
    for (let k = 0; k < nz; k++) {
      if (plan.floor === "tiles") tone = (i + k) % 2; else if (plan.floor === "stone" || k % 3 === 0) tone = Math.floor(roll() * hue.length);
      const x0 = i * across, x1 = Math.min(W, x0 + across), z0 = k * along, z1 = Math.min(D, z0 + along);
      quad([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [0, 1, 0], hue[tone], under);
    }
  }
  // Three walls and a ceiling, facing in.
  const paint = linear(plan.wall), white = linear("#f3eee2"), step = 0.55;
  const sheet = (len, high, put, n, c) => { const a = Math.ceil(len / step), b = Math.ceil(high / step); for (let i = 0; i < a; i++) for (let k = 0; k < b; k++) quad(...put((i * len) / a, ((i + 1) * len) / a, (k * high) / b, ((k + 1) * high) / b), n, c); };
  sheet(D, CEILING, (a, b, y0, y1) => [[0, y0, b], [0, y0, a], [0, y1, a], [0, y1, b]], [1, 0, 0], paint);
  sheet(D, CEILING, (a, b, y0, y1) => [[W, y0, a], [W, y0, b], [W, y1, b], [W, y1, a]], [-1, 0, 0], paint);
  sheet(W, CEILING, (a, b, y0, y1) => [[b, y0, D], [a, y0, D], [a, y1, D], [b, y1, D]], [0, 0, -1], paint);
  sheet(W, D, (a, b, z0, z1) => [[a, CEILING, z0], [b, CEILING, z0], [b, CEILING, z1], [a, CEILING, z1]], [0, -1, 0], white);
  // The front from inside: all but its panes and its doorway, with the thickness of the wall round each.
  const T = 0.1, open = [...front.glass, front.door], xs = [0, W], ys = [0, CEILING];
  for (const o of open) { xs.push(o.x0, o.x1); ys.push(o.y0, o.y1); }
  const uniq = (v, hi) => [...new Set(v.map((q) => Math.min(hi, Math.max(0, +q.toFixed(3)))))].sort((a, b) => a - b), X = uniq(xs, W), Y = uniq(ys, CEILING);
  const within = (o, x, y) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1;
  for (let i = 0; i + 1 < X.length; i++) for (let k = 0; k + 1 < Y.length; k++) {
    const mx = (X[i] + X[i + 1]) / 2, my = (Y[k] + Y[k + 1]) / 2, q = [[X[i], Y[k], T], [X[i + 1], Y[k], T], [X[i + 1], Y[k + 1], T], [X[i], Y[k + 1], T]];
    if (!open.some((o) => within(o, mx, my))) quad(...q, [0, 0, 1], paint);
    if (!within(front.door, mx, my)) wallOf(...q);
  }
  for (const o of open) {
    const c = linear("#efe6d2");
    quad([o.x0, o.y0, 0], [o.x0, o.y0, T], [o.x0, o.y1, T], [o.x0, o.y1, 0], [1, 0, 0], c); quad([o.x1, o.y0, T], [o.x1, o.y0, 0], [o.x1, o.y1, 0], [o.x1, o.y1, T], [-1, 0, 0], c);
    quad([o.x0, o.y1, T], [o.x1, o.y1, T], [o.x1, o.y1, 0], [o.x0, o.y1, 0], [0, -1, 0], c); if (o.y0 > 0.05) quad([o.x0, o.y0, 0], [o.x1, o.y0, 0], [o.x1, o.y0, T], [o.x0, o.y0, T], [0, 1, 0], c);
  }
  const d = front.door;
  wallOf([0, 0, 0], [0, 0, D], [W, 0, D], [W, 0, 0]); wallOf([d.x0, 0, -0.4], [d.x0, 0, 0], [d.x1, 0, 0], [d.x1, 0, -0.4]); // the floor, and the sill it runs out over
  wallOf([0, CEILING, 0], [W, CEILING, 0], [W, CEILING, D], [0, CEILING, D]);
  wallOf([0, 0, 0], [0, 0, D], [0, CEILING, D], [0, CEILING, 0]); wallOf([W, 0, 0], [W, 0, D], [W, CEILING, D], [W, CEILING, 0]); wallOf([0, 0, D], [W, 0, D], [W, CEILING, D], [0, CEILING, D]);
  return { pos, col, idx, hard, hardIdx };
}

/**
 * `shops`: frontages.js's, each with its `front` ({ lo, L, glass, door }); `walls`: the detail table's. `clearance(x, z, dx, dz, far)`:
 * how far it's clear of the model at waist height; `groundAt(x, z)`: the ground there, below head height.
 */
export function buildRooms(scene, { shops, walls, clearance, groundAt, reduced = false }) {
  const list = shops.filter((s) => s.front), fits = new Map(), material = seeThrough(new THREE.MeshBasicMaterial({ vertexColors: true }), { cut: false });
  const slots = Array.from({ length: SLOTS }, () => ({ x: AWAY, y: 0, z: AWAY, yaw: 0, state: "wait", indoors: true, shop: null }));
  const inv = new THREE.Matrix4(), local = new THREE.Vector3(), q3 = new THREE.Vector3(), ball = new THREE.Sphere(new THREE.Vector3(), 0.15), ray = new THREE.Ray();
  let room = null, next = null, scanT = 0;

  /** A shop's room: where it is and how big, worked out the first time it's asked for; null where there isn't the floor for one. */
  function fitOf(shop) {
    if (fits.has(shop)) return fits.get(shop);
    const o = shop.wall * 9, A = [walls[o], walls[o + 1]], u = [walls[o + 2], walls[o + 3]], n = [walls[o + 4], walls[o + 5]], f = shop.front;
    const spot = (along, out) => [A[0] + u[0] * along + n[0] * out, A[1] + u[1] * along + n[1] * out], shift = (r) => ({ ...r, x0: r.x0 + f.lo, x1: r.x1 + f.lo });
    const door = shift(f.door), fit = fitRoom({ lo: f.lo, hi: f.lo + f.L, door }, (a, out, da, dout, far) => clearance(...spot(a, out), u[0] * da + n[0] * dout, u[1] * da + n[1] * dout, far));
    let got = null;
    if (fit) {
      // Its frame: x along the wall, the way that keeps it right-handed with z going in.
      const right = n[1] * u[0] - n[0] * u[1] > 0, toX = (a) => (right ? fit.hi - a : a - fit.lo), start = spot(right ? fit.hi : fit.lo, 0), dir = right ? -1 : 1;
      const wide = fit.hi - fit.lo, deep = fit.deep, mid = spot((fit.lo + fit.hi) / 2, -deep / 2), step = spot((door.x0 + door.x1) / 2, 1.1), foot = groundAt(...spot((door.x0 + door.x1) / 2, 0.35));
      const y = Math.max(groundAt(...mid) + 0.02, foot);
      const turn = (r) => { const a = toX(r.x0), b = toX(r.x1); return { ...r, x0: Math.max(0.02, Math.min(a, b)), x1: Math.min(wide - 0.02, Math.max(a, b)), y0: Math.max(0, (r.y0 || 0) - y), y1: r.y1 - y }; };
      const frame = new THREE.Matrix4().makeBasis(new THREE.Vector3(u[0] * dir, 0, u[1] * dir), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-n[0], 0, -n[1])).setPosition(start[0], y, start[1]);
      got = { shop, wide, deep, starter: fit.starter, y, frame, back: frame.clone().invert(), front: { glass: f.glass.map(shift).map(turn).filter((r) => r.x1 - r.x0 > 0.15), door: turn(door) }, doorstep: new THREE.Vector3(step[0], groundAt(...step), step[1]) };
    }
    fits.set(shop, got);
    return got;
  }
  const yawOf = (fit, yaw) => { q3.set(Math.sin(yaw), 0, Math.cos(yaw)).transformDirection(fit.frame); return Math.atan2(q3.x, q3.z); };

  function build(fit) {
    const plan = layRoom({ trade: fit.shop.kit, wide: fit.wide, deep: fit.deep, glass: fit.front.glass, door: fit.front.door, paint: fit.shop.front.paint, rng: rngFor(fit.shop.front.key) });
    const g = raise(plan, fit), geo = new THREE.BufferGeometry(), hard = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(g.pos), 3)); geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.col), 3)); geo.setIndex(g.idx);
    hard.setAttribute("position", new THREE.BufferAttribute(new Float32Array(g.hard), 3)); hard.setIndex(g.hardIdx); hard.applyMatrix4(fit.frame);
    const mesh = new THREE.Mesh(geo, material);
    mesh.applyMatrix4(fit.frame); mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.updateMatrixWorld(true);
    scene.add(mesh);
    const perch = new THREE.Vector3(plan.perch.x, plan.perch.y, plan.perch.z).applyMatrix4(fit.frame);
    room = { ...fit, plan, mesh, bvh: new MeshBVH(hard), k: 0, closing: false, air: null, perch, perchYaw: yawOf(fit, plan.perch.yaw), triangles: g.idx.length / 3 };
    plan.people.forEach((p, i) => { q3.set(p.x, 0, p.z).applyMatrix4(fit.frame); Object.assign(slots[i], { x: q3.x, y: fit.y + 0.005, z: q3.z, yaw: yawOf(fit, p.yaw), state: p.state, shop: fit.shop }); });
    const rects = [fit.front.door, ...fit.front.glass].slice(0, see.uCutRects.value.length);
    see.uCutN.value = rects.length;
    see.uCutRoom.value.set(fit.wide, CEILING, fit.deep);
    rects.forEach((r, i) => see.uCutRects.value[i].set((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.x1 - r.x0) / 2, (r.y1 - r.y0) / 2));
  }
  function drop() {
    if (!room) return;
    scene.remove(room.mesh); room.mesh.geometry.dispose();
    for (const s of slots) Object.assign(s, { x: AWAY, z: AWAY, state: "wait", shop: null });
    see.uCutOn.value = 0;
    room = null;
  }
  const toLocal = (p) => local.copy(p).applyMatrix4(room.back);
  /** Whether `p` is in the open room, or at its door, out as far as `porch` metres. */
  const inside = (p, porch = 0) => { if (!room) return false; const q = toLocal(p); return q.x > -0.05 && q.x < room.wide + 0.05 && q.y > -0.6 && q.y < CEILING + 0.1 && q.z > -porch && q.z < room.deep + 0.05; };

  const api = {
    slots,
    get room() { return room; },
    get bvh() { return room ? room.bvh : null; },
    fitOf,
    inside: (p) => inside(p),
    atHome: (p) => inside(p, PORCH),
    /** Whether a point of the model is in the open doorway, or the room itself: nothing of the model's is there to bump into. */
    hole(p) {
      if (!room) return false;
      const q = toLocal(p), d = room.front.door;
      if (q.z > 0.15) return q.z < room.deep && q.x > 0 && q.x < room.wide && q.y > -1 && q.y < CEILING;
      return q.z > -0.15 && q.x > d.x0 && q.x < d.x1 && q.y > -0.3 && q.y < d.y1;
    },
    /** Whether it's in the doorway or behind a pane: what a tap on the front is really pointing at is inside. */
    opening(p) { if (!room) return false; const q = toLocal(p); return Math.abs(q.z) < 0.15 && [room.front.door, ...room.front.glass].some((r) => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1); },
    /** Open this one now, whatever's open. -> the room, or null if it can't be. */
    openNow(shop) {
      const fit = fitOf(shop);
      if (!fit) return null;
      if (!room || room.shop !== shop) { drop(); build(fit); }
      room.k = 1; room.closing = false; next = null;
      return room;
    },
    /** The nearest shops to `p` you can go into, one of each trade first; not those in `but`. */
    nearest(p, n = 1, but = new Set()) {
      const by = list.filter((s) => !but.has(s)).map((s) => [Math.hypot(s.door.x - p.x, s.door.z - p.z), s]).sort((a, b) => a[0] - b[0]), out = [], kinds = new Set([...but].map((s) => s.kit));
      for (const fresh of [true, false]) for (const [d, s] of by) { if (out.length >= n) return out; if (d > 400 || out.includes(s) || (fresh && kinds.has(s.kit)) || !fitOf(s)) continue; kinds.add(s.kit); out.push(s); }
      return out;
    },
    /** The way through the open room's air, worked out the first time you're sent somewhere in it: { way(a, b) }, in the world. */
    get air() {
      if (!room) return null;
      if (!room.air) {
        const R = room, w = new THREE.Vector3(), dir = new THREE.Vector3();
        const world = (p) => w.set(p[0], p[1], p[2]).applyMatrix4(R.frame);
        const fits = (x, y, z) => { if (y < 0.16) return false; world([x, y, z]); ball.center.copy(w); return !R.bvh.shapecast({ intersectsBounds: (b) => b.intersectsSphere(ball), intersectsTriangle: (t) => t.intersectsSphere(ball) }); };
        const clear = (a, b) => {
          const p = world(a).clone(), far = dir.copy(world(b)).sub(p).length();
          if (far < 1e-3) return true;
          dir.divideScalar(far);
          const sx = dir.z * 0.1, sz = -dir.x * 0.1;
          return [[0, 0], [1, 0], [-1, 0], [0, 0.1], [0, -0.09]].every(([s, up]) => { ray.origin.set(p.x + sx * s, p.y + up, p.z + sz * s); ray.direction.copy(dir); return !R.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far); });
        };
        const grid = openAir({ min: [0, 0, -PORCH], max: [R.wide, 2.6, R.deep] }, fits, clear, 0.4), into = (p) => { w.set(p[0], p[1], p[2]).applyMatrix4(R.back); return [w.x, w.y, w.z]; };
        R.air = { open: grid.open, way: (a, b) => { const got = grid.way(into(a), into(b)); return got && got.map((p) => { world(p); return [w.x, w.y, w.z]; }); } };
      }
      return room.air;
    },
    /** Somewhere to land for a tap at `p` in the room: there, a little off the walls. */
    settleAt(p) { const q = toLocal(p), g = 0.25; q.x = Math.min(room.wide - g, Math.max(g, q.x)); q.z = Math.min(room.deep - g, Math.max(g, q.z)); q.y = Math.min(2.2, Math.max(0.02, q.y)); return q.clone().applyMatrix4(room.frame); },
    /** Keep a camera in the room you're in: off its walls and its ceiling. The front's left open. */
    contain(cam) { if (!room) return; const q = toLocal(cam); if (q.z < -0.2) return; q.x = Math.min(room.wide - 0.12, Math.max(0.12, q.x)); q.z = Math.min(room.deep - 0.12, q.z); q.y = Math.min(CEILING - 0.12, Math.max(0.08, q.y)); cam.copy(q.applyMatrix4(room.frame)); },
    /** Each frame: `held` while you're in it or on your way in, so it stays. */
    update(dt, bird, held) {
      scanT -= dt;
      if (scanT <= 0 && !held) {
        scanT = 0.2;
        const low = bird.pos.y < 7 && bird.speed < 7;
        let best = null, bd = NEAR;
        if (low) for (const s of list) { const d = Math.hypot(s.door.x - bird.pos.x, s.door.z - bird.pos.z); if (d < bd && fitOf(s)) { bd = d; best = s; } }
        const now = room ? Math.hypot(room.shop.door.x - bird.pos.x, room.shop.door.z - bird.pos.z) : Infinity;
        if (room && (now > LET_GO || !low || (best && best !== room.shop && bd < now - 1.5))) { room.closing = true; next = best; }
        else if (room) { room.closing = false; next = null; }
        else if (best) { build(fitOf(best)); }
      } else if (held && room) room.closing = false;
      if (!room) return;
      room.k = Math.min(1, Math.max(0, room.k + (dt / (reduced ? 0.05 : 0.45)) * (room.closing ? -1 : 1)));
      if (room.closing && room.k <= 0) { drop(); if (next && fitOf(next)) build(fitOf(next)); next = null; }
    },
    /** After the camera has moved: where the front stands, seen from it. */
    look(camera) { see.uCutOn.value = room ? room.k : 0; if (room) see.uCutFrom.value.multiplyMatrices(inv.copy(room.back), camera.matrixWorld); },
  };
  return api;
}
