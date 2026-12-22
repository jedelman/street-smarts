// New buildings, drawn in the same records as the standing ones (buildings.js draws both): five-floor courtyard
// buildings, cottages, a house and its accessory home. Geometry only, in metres (x east, y north), with no three.js, so
// Node can run it too (data/scripts/test_patterns.mjs, and street-smarts' car-free Ghent).
//
// What the drawings hold to, all of it ours unless it says otherwise:
//   five floors  A ground floor 4 m high, for shops on a street front, and four of 3.2 m. Homes look out front and back.
//                The way up is an open gallery round the courtyard, joining at least two stairs, because Virginia's code
//                lets one stair serve apartments only up to three storeys. Long fronts break into fronts 14 to 20 m wide.
//   windows      None in a wall nearer than 3 m to a neighbour's lot line or a standing building.
//   houses       A raised floor, a porch or a stoop to the street or the court, the gable or the eave to the front.
// The colours are Ghent's own: walls, trim and doors as the assessor's photographs show them.

const BRICK = ['#8f4a3c', '#a04434', '#7e4238', '#a84a33', '#9a5a48', '#b08a54', '#c9b592', '#8d4238', '#6e443c', '#b5674a', '#dfe1e0', '#c07a5c'];
const SIDING = ['#eef0f0', '#a08b78', '#ece4c6', '#ccd3d6', '#c9c2a4', '#9fb0a6', '#d8b98c', '#8fa3b0', '#e6decb', '#b9c4b0'];
const TRIM = ['#ece9e2', '#efeeea', '#e6decb', '#dcdcd4', '#f0efe9'];
const DOOR = ['#33453f', '#6b2a2a', '#2f3f55', '#1f2a26', '#7a3b22', '#24504a', '#a8393c', '#3b3b3b'];
const ROOF = ['#5f6164', '#57524e', '#6f7070', '#7a746c', '#6d6a66'];
const AWNING = ['#2f4a3a', '#6b2a2a', '#2f3f55', '#b07c2a', '#3b3b3b'];
const SLATE = ['#5b6168', '#6a6459', '#4f5a58', '#736a62'];

const rng = (s) => { let q = Math.max(1, Math.floor(Math.abs(s)) % 2147483646); return () => { q = (q * 16807) % 2147483647; return q / 2147483647; }; };
export const seedAt = (x, y) => Math.round(Math.abs(x * 7919 + y * 104729) * 10) + 17;
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const cm = (v) => Math.round(v * 100);
const deg = (n) => Math.round(Math.atan2(n[1], n[0]) * 1800 / Math.PI) / 10;

function start(o, seed) {
  const L = (q) => [cm(q[0] - o[0]), cm(q[1] - o[1])];
  const r = { o: [Math.round(o[0] * 100) / 100, Math.round(o[1] * 100) / 100], k: 1, m: 0, b: 0, F: [], E: [], W: [], J: [], O: [], C: [], P: [], K: [], a: 0 };
  return { r, L, R: rng(seed) };
}
const flatRing = (ring, L, z) => ring.flatMap((q) => [...L(q), cm(z)]);

// ── Five floors (or any number) ──
export const GROUND = 4, STOREY = 3.2, GALLERY = 1.6;
export const heightOf = (floors) => GROUND + (floors - 1) * STOREY;

// One front's worth of building. ring: its outline, anticlockwise. side(mid, n): 'street' | 'court' | 'yard' | 'blind'.
// taken(q): true where another part of the same building stands. gate: { c, dir, w, h } a passage through the ground
// floor, along dir. shops: shopfronts on the street sides' ground floor.
export function section({ ring, side, taken = () => false, floors = 5, shops = false, gate = null, seed = 1, stair = true }) {
  const o = ring.reduce((s, q) => [s[0] + q[0] / ring.length, s[1] + q[1] / ring.length], [0, 0]);
  const { r, L, R } = start(o, seed), H = heightOf(floors), topZ = H - STOREY;
  r.fl = floors; r.H = cm(H); r.fh = cm(STOREY);
  const brick = pick(R, BRICK), slate = floors > 3 && R() < 0.6, style = Math.floor(R() * 4), crown = [3, 4, 1, 3][Math.floor(R() * 4)];
  r.c = [brick, slate ? pick(R, SLATE) : brick, pick(R, TRIM), pick(R, ROOF), pick(R, DOOR), 0, shops ? pick(R, AWNING) : 0];
  r.g = [0, slate ? 3 : 0]; if (slate) r.sp = cm(topZ);
  r.F.push([3, flatRing(ring, L, H)]);
  r.G = ring.flatMap((q) => L(q));
  let front = null;
  const put = (at, n, z, w, h, k, fl = 0) => r.O.push([...L(at), deg(n), cm(z), cm(w), cm(h), k, fl]);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.3) return;
    const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [d[1], -d[0]];
    const at = (s, e = 0) => [a[0] + d[0] * s + n[0] * e, a[1] + d[1] * s + n[1] * e];
    // where the wall is open to the air
    const runs = [], step = 0.25;
    for (let s = 0, on = null; s <= len + 1e-6; s += step) {
      const free = s < len - 1e-6 && !taken(at(Math.min(s + step / 2, len - 0.01), 0.3));
      if (free && on === null) on = s;
      if (!free && on !== null) { runs.push([on, Math.min(s, len)]); on = null; }
      if (s + step > len + 1e-6 && on !== null) { runs.push([on, len]); break; }
    }
    // a party wall shows only where the next roof is lower
    if (!runs.length) { r.W.push([...L(a), ...L(b), cm(H - 0.6), cm(H - 0.6), cm(H), cm(H), 0]); return; }
    for (const [s0, s1] of runs) {
      const l = s1 - s0, p0 = at(s0), p1 = at(s1), kind = side(at((s0 + s1) / 2), n), street = kind === 'street';
      let cut = null;
      if (gate && Math.abs(n[0] * gate.dir[0] + n[1] * gate.dir[1]) > 0.9) {
        const t = (gate.c[0] - a[0]) * d[0] + (gate.c[1] - a[1]) * d[1];
        if (t - gate.w / 2 > s0 && t + gate.w / 2 < s1) cut = [t - gate.w / 2, t + gate.w / 2];
      }
      const wall = (x0, x1, lo) => r.W.push([...L(at(x0)), ...L(at(x1)), cm(lo), cm(lo), cm(H), cm(H), 0]);
      if (cut) { wall(s0, cut[0], 0); wall(...cut, gate.h); wall(cut[1], s1, 0); } else wall(s0, s1, 0);
      if (street) {
        if (!front || l > front.l) front = { l, n };
        r.K.push([...L(p0), ...L(p1), cm(H), 38, crown, deg(n)]);
        if (floors > 3) r.K.push([...L(p0), ...L(p1), cm(topZ) - 12, 12, 1, deg(n)]);
        r.K.push([...L(p0), ...L(p1), cm(GROUND) - 34, 12, 1, deg(n)]);
      } else r.E.push([...L(p0), cm(H), ...L(p1), cm(H), 1]);
      if (kind === 'blind' || l < 2) continue;
      const bays = Math.max(1, Math.round(l / 3.3)), pitch = l / bays, x = (j) => s0 + (j + 0.5) * pitch;
      const inGate = (s, w) => cut && s + w / 2 > cut[0] - 0.2 && s - w / 2 < cut[1] + 0.2;
      const zf = (f) => (f ? GROUND + (f - 1) * STOREY : 0);
      if (kind === 'court') {
        // the gallery: a deck at each upper floor, doors and windows off it
        for (let f = 0; f < floors; f++) for (let j = 0; j < bays; j++) {
          if (!f && inGate(x(j), 2)) continue;
          if (j % 3 === (f === 0 ? 1 : 0)) { put(at(x(j) - pitch * 0.18), n, zf(f) + 0.02, 0.95, 2.1, 3); if (pitch > 2.9) put(at(x(j) + pitch * 0.24), n, zf(f) + 0.95, 0.8, 1.35, 0); } else put(at(x(j)), n, zf(f) + 0.85, Math.min(1.7, pitch - 0.9), 1.55, 0);
        }
        if (floors > 1 && l > 5) {
          const tie0 = s0 > 0.01 || taken(at(-0.3, 0.3)), tie1 = s1 < len - 0.01 || taken(at(len + 0.3, 0.3)), g0 = s0 + (tie0 ? GALLERY : 0), g1 = s1 - (tie1 ? GALLERY : 0), posts = Math.max(1, Math.round((g1 - g0) / 4.6)), zr = H - 0.55;
          const u = [p0, p1, at(s1, GALLERY), at(s0, GALLERY)];
          const ends = [[at(g0, GALLERY), at(g1, GALLERY)]];
          if (!tie0) ends.push([at(s0, 0), at(s0, GALLERY)]);
          if (!tie1) ends.push([at(s1, GALLERY), at(s1, 0)]);
          // outward is to the right of travel, so the outer rail runs with the wall
          const rails = ends.map(([p, q]) => [...L(p), ...L(q)]);
          r.P.push({ u: [u[3], u[2], u[1], u[0]].flatMap(L), l: floors - 1, v: Array.from({ length: floors - 1 }, (_, f) => cm(zf(f + 1))), s: 'square', r: 'iron', c: Array.from({ length: posts + 1 }, (_, j) => [...L(at(g0 + ((g1 - g0) * j) / posts, GALLERY - 0.1)), cm(zr)]), x: rails, e: rails });
          r.F.push([1, [...L(at(s0, GALLERY + 0.25)), cm(zr + 0.04), ...L(at(s1, GALLERY + 0.25)), cm(zr + 0.04), ...L(p1), cm(zr + 0.3), ...L(p0), cm(zr + 0.3)]]);
        }
        continue;
      }
      const door = street && stair && !cut ? (bays > 2 ? Math.floor(bays / 2) : 0) : -1;
      for (let j = 0; j < bays; j++) {
        const s = x(j);
        // ground floor
        if (j === door) put(at(s), n, 0.02, 1.9, 2.95, 4, 1);
        else if (!inGate(s, pitch - 0.5)) {
          if (street && shops) put(at(s), n, 0.45, pitch - 0.55, 2.7, 6, 1);
          else put(at(s), n, 1.15, Math.min(1.3, pitch - 1), 1.85, 0, 1);
        }
        for (let f = 1; f < floors; f++) {
          const z = zf(f) + 0.75;
          if (j === door) { put(at(s), n, z - STOREY / 2 + (f === 1 ? 0.35 : 0), 0.95, 1.5, 0, 1); continue; }
          const pair = street && (style === 1 || (style === 2 && j % 2 === 0)) && pitch > 2.6;
          if (pair) for (const e of [-0.52, 0.52]) put(at(s + e), n, z, 0.86, 1.75, 0, 1);
          else put(at(s), n, z, street ? 1.2 : 1.1, street ? 1.8 : 1.6, 0, 1);
        }
        // balconies on the street, a bay in from each end
        if (street && style === 3 && j !== door && (j === 1 || j === bays - 2) && bays > 3) {
          const w = 1.15, q = [at(s - w), at(s + w), at(s + w, 1), at(s - w, 1)], e = [[q[0], q[3]], [q[3], q[2]], [q[2], q[1]]].map(([p, t]) => [...L(p), ...L(t)]);
          r.P.push({ u: [q[0], q[3], q[2], q[1]].reverse().flatMap(L), l: 3, v: [1, 2, 3].map((f) => cm(zf(f) + 0.02)), s: 'square', r: 'iron', c: [], x: e, e });
        }
      }
    }
  });
  // the gate's own walls and ceiling
  if (gate) {
    const t = [-gate.dir[1], gate.dir[0]], hits = ring.map((a, i) => { const b = ring[(i + 1) % ring.length], e = [b[0] - a[0], b[1] - a[1]], D = gate.dir[0] * -e[1] + gate.dir[1] * e[0]; if (Math.abs(D) < 1e-6) return null; const w = [a[0] - gate.c[0], a[1] - gate.c[1]], s = (w[0] * -e[1] + w[1] * e[0]) / D, m = (gate.dir[0] * w[1] - gate.dir[1] * w[0]) / D; return m >= 0 && m <= 1 ? s : null; }).filter((v) => v !== null).sort((p, q) => p - q);
    if (hits.length >= 2) {
      const [s0, s1] = [hits[0], hits[hits.length - 1]], P = (s, e) => [gate.c[0] + gate.dir[0] * s + t[0] * e, gate.c[1] + gate.dir[1] * s + t[1] * e], w = gate.w / 2;
      r.W.push([...L(P(s0, w)), ...L(P(s1, w)), 0, 0, cm(gate.h), cm(gate.h), 0], [...L(P(s1, -w)), ...L(P(s0, -w)), 0, 0, cm(gate.h), cm(gate.h), 0]);
      r.F.push([4, flatRing([P(s0, -w), P(s1, -w), P(s1, w), P(s0, w)], L, gate.h)]);
    }
  }
  r.n = front ? deg(front.n) : 0;
  r.a = deg([ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]]);
  if (stair && floors > 3) r.C.push([0, 0, 230, 230, cm(H + 1.5)]);         // the lift's and stair's head
  return r;
}

// A building made of straight bars, broken into fronts. bars: [{ ring (a rectangle, anticlockwise), gate? }].
export function bars(list, { side, floors = 5, shops = false } = {}) {
  const inRect = (q, g) => g.every((a, i) => { const b = g[(i + 1) % g.length]; return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= -1e-6; });
  const parts = [];
  for (const { ring, gate } of list) {
    let [a, b, c, d] = ring;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < Math.hypot(c[0] - b[0], c[1] - b[1])) [a, b, c, d] = [b, c, d, a];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 17)), mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], mid = Math.floor(n / 2);
    for (let i = 0; i < n; i++) {
      const g = [mix(a, b, i / n), mix(a, b, (i + 1) / n), mix(d, c, (i + 1) / n), mix(d, c, i / n)];
      parts.push({ ring: g, gate: gate && i === mid ? { ...gate, c: mix(mix(g[0], g[1], 0.5), mix(g[3], g[2], 0.5), 0.5) } : null, stair: n < 3 || i === 0 || i === n - 1 || i % 2 === 0 });
    }
  }
  return parts.map((p, i) => section({ ...p, side, floors, shops, taken: (q) => parts.some((o, j) => j !== i && inRect(q, o.ring)), seed: seedAt(...p.ring[0]) + i * 31 }));
}

// ── Houses ──
// A house standing free: ring [front left, front right, back right, back left] seen from the street, looking in, turned
// so it's anticlockwise; the front is ring[0]-ring[1]. porch: { w, d, x } metres (x from the front's middle).
export function dwelling({ ring, floors = 2, porch = null, gable = 'front', seed = 1, back = true, base = 0.45, both = false }) {
  const o = ring.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0]), { r, L, R } = start(o, seed);
  const [a, b, c, d] = ring, W = Math.hypot(b[0] - a[0], b[1] - a[1]), D = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const u = [(b[0] - a[0]) / W, (b[1] - a[1]) / W], n = [u[1], -u[0]], P = (x, y) => [a[0] + u[0] * (x + W / 2) - n[0] * y, a[1] + u[1] * (x + W / 2) - n[1] * y];   // x from the middle, y back from the front
  const fh = 2.85, H = base + floors * fh, rise = Math.min(W, D) * (floors > 1 ? 0.36 : 0.3), eave = 0.4;
  Object.assign(r, { k: 0, fl: floors, b: cm(base), fh: cm(fh), H: cm(H), n: deg(n), a: deg(u), G: ring.flatMap((q) => L(q)) });
  const siding = R() < 0.75, wall = siding ? pick(R, SIDING) : pick(R, BRICK), shingle = floors > 1 && R() < 0.35;
  r.c = [wall, shingle ? pick(R, SIDING) : wall, pick(R, TRIM), pick(R, ROOF), pick(R, DOOR), 0, 0];
  r.g = [siding ? 2 : 0, shingle ? 3 : siding ? 2 : 0]; if (shingle) r.sp = cm(base + fh);
  // walls, a gable at each end of the ridge
  const front = gable === 'front', X = W / 2, seg = (p, q, h0, h1) => r.W.push([...L(p), ...L(q), 0, 0, cm(h0), cm(h1), 0]);
  if (front) { seg(P(-X, 0), P(0, 0), H, H + rise); seg(P(0, 0), P(X, 0), H + rise, H); seg(P(X, 0), P(X, D), H, H); seg(P(X, D), P(0, D), H, H + rise); seg(P(0, D), P(-X, D), H + rise, H); seg(P(-X, D), P(-X, 0), H, H); }
  else { seg(P(-X, 0), P(X, 0), H, H); seg(P(X, 0), P(X, D / 2), H, H + rise); seg(P(X, D / 2), P(X, D), H + rise, H); seg(P(X, D), P(-X, D), H, H); seg(P(-X, D), P(-X, D / 2), H, H + rise); seg(P(-X, D / 2), P(-X, 0), H + rise, H); }
  const half = front ? X : D / 2, drop = (rise / half) * eave, roof = (pts) => { r.F.push([0, pts.flatMap(([x, y, z]) => [...L(P(x, y)), cm(z)])]); };
  const edge = (p, q) => r.E.push([...L(P(p[0], p[1])), cm(p[2]), ...L(P(q[0], q[1])), cm(q[2]), 0]);
  const zl = H - drop, zt = H + rise;
  if (front) {
    const y0 = -eave, y1 = D + eave, xl = X + eave;
    roof([[-xl, y0, zl], [0, y0, zt], [0, y1, zt], [-xl, y1, zl]].reverse()); roof([[0, y0, zt], [xl, y0, zl], [xl, y1, zl], [0, y1, zt]].reverse());
    edge([-xl, y0, zl], [0, y0, zt]); edge([0, y0, zt], [xl, y0, zl]); edge([xl, y0, zl], [xl, y1, zl]); edge([xl, y1, zl], [0, y1, zt]); edge([0, y1, zt], [-xl, y1, zl]); edge([-xl, y1, zl], [-xl, y0, zl]);
  } else {
    const xl = X + eave, y0 = -eave, y1 = D + eave, m = D / 2;
    roof([[-xl, y0, zl], [xl, y0, zl], [xl, m, zt], [-xl, m, zt]]); roof([[-xl, m, zt], [xl, m, zt], [xl, y1, zl], [-xl, y1, zl]]);
    edge([-xl, y0, zl], [xl, y0, zl]); edge([xl, y0, zl], [xl, m, zt]); edge([xl, m, zt], [xl, y1, zl]); edge([xl, y1, zl], [-xl, y1, zl]); edge([-xl, y1, zl], [-xl, m, zt]); edge([-xl, m, zt], [-xl, y0, zl]);
  }
  // the front: a door on one side, a wide window on the other, two or three windows over
  const s = R() < 0.5 ? 1 : -1, put = (x, y, dir, z, w, h, k, fl = 0) => r.O.push([...L(P(x, y)), deg(dir), cm(z), cm(w), cm(h), k, fl]), back_ = [-n[0], -n[1]], left = [-u[0], -u[1]], dx = porch ? porch.x * s : s * X * 0.5;
  put(dx, 0, n, base + 0.02, 0.95, 2.1, 3, 1);
  const far = dx > 0 ? (-X + dx - 0.7) / 2 : (X + dx + 0.7) / 2;
  for (const e of W > 5 ? [-0.5, 0.5] : [0]) put(far + e, 0, n, base + 0.7, 0.86, 1.6, 0, 1);
  if (floors > 1) for (const x of W > 5.4 ? [-X * 0.55, X * 0.55] : [0]) for (const e of [-0.45, 0.45]) put(x + e, 0, n, base + fh + 0.7, 0.78, 1.5, 0, 1);
  if (front && floors > 1) put(0, 0, n, H + rise * 0.2, 0.7, 0.85, 1, 1);
  for (let f = 0; f < floors; f++) for (const y of [D * 0.25, D * 0.68]) { put(X, y, u, base + f * fh + 0.8, 0.85, 1.4, 0); put(-X, y, left, base + f * fh + 0.8, 0.85, 1.4, 0); }
  if (back) { put(-X * 0.45, D, back_, base + 0.02, 1.5, 2.1, 5); put(X * 0.5, D, back_, base + 0.8, 1.2, 1.3, 0); if (floors > 1) for (const x of [-X * 0.5, X * 0.5]) put(x, D, back_, base + fh + 0.7, 1.1, 1.4, 0); }
  // a house between a court and a street has a porch and a door on both
  if (both) {
    const w = 1.25, x = -X * 0.45, y = D + 1.5, zp = base + fh - 0.12, q = [P(x + w, y), P(x - w, y), P(x - w, D), P(x + w, D)], e = [[q[0], q[1]], [q[1], q[2]], [q[3], q[0]]].map(([p, t]) => [...L(p), ...L(t)]);
    r.P.push({ u: q.flatMap((v) => L(v)), l: 1, s: 'square', r: 'wood', c: [-1, 1].map((t) => [...L(P(x + t * (w - 0.14), y - 0.14)), cm(zp - 0.2)]), x: [e[1], e[2]], e });
    r.F.push([1, [[x + w + 0.25, y + 0.3, zp - 0.15], [x - w - 0.25, y + 0.3, zp - 0.15], [x - w - 0.25, D, zp + 0.42], [x + w + 0.25, D, zp + 0.42]].flatMap(([a_, b_, z]) => [...L(P(a_, b_)), cm(z)])]);
    r.E.push([...L(P(x + w + 0.25, y + 0.3)), cm(zp - 0.15), ...L(P(x - w - 0.25, y + 0.3)), cm(zp - 0.15), 0]);
  }
  // the porch or stoop, its roof, and the steps
  if (porch) {
    const w = porch.w / 2, px = porch.w >= W - 0.2 ? 0 : dx, zp = base + fh - 0.12, q = [P(px - w, -porch.d), P(px + w, -porch.d), P(px + w, 0), P(px - w, 0)], posts = porch.w > 4 ? [-1, -0.12 * s, 1] : [-1, 1];
    const e = [[q[0], q[1]], [q[1], q[2]], [q[3], q[0]]].map(([p, t]) => [...L(p), ...L(t)]);
    r.P.push({ u: q.flatMap((v) => L(v)), l: 1, s: pick(R, porch.w > 4 ? ['square', 'round', 'turned', 'tapered'] : ['square', 'turned']), r: 'wood', c: posts.map((t) => [...L(P(px + t * (w - 0.14), -porch.d + 0.14)), cm(zp - 0.2)]), x: e, e });
    r.F.push([1, [[px - w - 0.25, -porch.d - 0.3, zp - 0.15], [px + w + 0.25, -porch.d - 0.3, zp - 0.15], [px + w + 0.25, 0, zp + 0.42], [px - w - 0.25, 0, zp + 0.42]].flatMap(([x, y, z]) => [...L(P(x, y)), cm(z)])]);
    r.E.push([...L(P(px - w - 0.25, -porch.d - 0.3)), cm(zp - 0.15), ...L(P(px + w + 0.25, -porch.d - 0.3)), cm(zp - 0.15), 0]);
    r.S = [...L(P(dx, -porch.d)), deg(n), 120, Math.max(2, Math.round(base / 0.17)), 0];
  } else r.S = [...L(P(dx, 0)), deg(n), 130, Math.max(2, Math.round(base / 0.17)), 90];
  return r;
}
