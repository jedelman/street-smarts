// Trees with a shape of their own. growTree() takes one tree (its foot, height, reach, form, and the clumps of branches the
// laser survey found in it: data/scripts/buildings/clumps.py) and grows a trunk and limbs out to each clump. A tree the
// survey didn't shape (young, new, or hidden under a bigger one) gets clumps by its form's habit instead, drawn from its own
// seed so it's always the same tree. The clumps are measured; the limbs between them, the bark and the leaves are drawn.
// Grove plants many: in chunks, each as detailed as it is near. Metres, x east, y north, z up; what's drawn is three.js's
// (x, z, -y). Shared by the parcel explorer and the 3D walk (street-smarts public/sparrow/grove.js): change it here, then
// copy it there.
import * as THREE from 'three';

// Each form's habit. gnarl: how far its limbs wander; fork: how far up the crown the trunk runs before it's all limbs;
// lift: how steeply limbs climb before they level; full: a clump's leaves against its wood (1: as wide as the returns);
// flat: a clump's height against its width where it's drawn by habit; stems: from the ground.
export const HABITS = {
  oak:       { gnarl: 0.20, fork: 0.35, lift: 0.45, full: 0.92, flat: 0.62, stems: 1 },
  evergreen: { gnarl: 0.30, fork: 0.12, lift: 0.30, full: 1.00, flat: 0.55, stems: 1 },   // live oak, mostly: low, wide and crooked
  plane:     { gnarl: 0.16, fork: 0.50, lift: 0.60, full: 0.86, flat: 0.70, stems: 1 },
  maple:     { gnarl: 0.12, fork: 0.45, lift: 0.60, full: 0.94, flat: 0.78, stems: 1 },
  round:     { gnarl: 0.16, fork: 0.40, lift: 0.55, full: 0.92, flat: 0.72, stems: 1 },
  street:    { gnarl: 0.14, fork: 0.40, lift: 0.70, full: 0.92, flat: 0.72, stems: 1, pruned: true },   // round, with no limb below its base
  crape:     { gnarl: 0.14, fork: 0.00, lift: 0.85, full: 0.84, flat: 0.72, stems: 4 },
  small:     { gnarl: 0.24, fork: 0.15, lift: 0.50, full: 0.90, flat: 0.60, stems: 2 },
  pine:      { gnarl: 0.09, fork: 0.92, lift: 0.15, full: 0.88, flat: 0.42, stems: 1 },
  cone:      { gnarl: 0.03, fork: 0.95, lift: 0.05, full: 1.00, flat: 0.80, stems: 1 },
};

export function rng(seed) {   // a small steady random: the same seed grows the same tree
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Clumps from the packed bytes: for each tree a count, then east, north, up, half-width, half-height for each. */
export function unpackClumps(bytes) {
  const out = [], i8 = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let i = 0; i < bytes.length;) {
    const n = bytes[i++], c = [];
    for (let k = 0; k < n; k++, i += 5) c.push([i8[i] * 0.2, i8[i + 1] * 0.2, bytes[i + 2] * 0.2, bytes[i + 3] * 0.05, bytes[i + 4] * 0.05]);
    out.push(c);
  }
  return out;
}

/** Clumps for a tree nobody measured, by its form's habit: [dx, dy, z, half-width, half-height]. */
function byHabit(form, K, H, R, base, rnd) {
  const out = [], D = H - base, turn = rnd() * 6.28, add = (a, d, z, w, v = w * K.flat) => out.push([Math.cos(a) * d, Math.sin(a) * d, z, w, v]);
  if (form === 'cone') { // tiers, each smaller than the last
    const n = 5;
    for (let i = 0; i < n; i++) { const f = i / (n - 1), w = R * (1 - 0.82 * f); add(turn + i * 2.4, R * 0.1 * rnd(), base + D * (0.12 + 0.8 * f), w, Math.max(D * 0.15, w * 0.5)); }
    return out;
  }
  if (form === 'pine') { // plates at the ends of a few limbs, one side and then the other, and a tuft on top
    const n = 4 + Math.round(R / 1.6);
    for (let i = 0; i < n; i++) { const f = i / n; add(turn + i * 2.4 + rnd(), R * (0.62 - 0.3 * f) * (0.7 + 0.5 * rnd()), base + D * (0.1 + 0.72 * f), R * (0.5 - 0.14 * f) * (0.85 + 0.3 * rnd())); }
    add(turn, R * 0.08, H - R * 0.2, R * 0.42, R * 0.24);
    return out;
  }
  const n = R < 1.4 ? 3 : R < 2.6 ? 4 : R < 4 ? 6 : 8, low = Math.ceil(n * 0.62);
  const side = turn + rnd() * 6.28;   // no tree is even: one side gets more light
  for (let i = 0; i < low; i++) {
    const a = turn + (i * 6.28) / low + (rnd() - 0.5) * 0.9, w = R * (0.4 + 0.16 * rnd()), more = 1 + 0.22 * Math.cos(a - side);
    add(a, (R * more - w) * (0.86 + 0.2 * rnd()), base + w * K.flat + (D - 2 * w * K.flat) * (0.06 + 0.42 * rnd()), w);
  }
  for (let i = low; i < n; i++) { const w = R * (0.38 + 0.18 * rnd()); add(side + (rnd() - 0.5) * 4.5, R * 0.34 * rnd(), H - w * K.flat * (1 + 0.7 * (i - low)), w); }
  return out;
}

/**
 * Grow a tree. t: { x, y, z (the ground, 0), H, R, base, form, T (trunk radius), seed, clumps ([[dx, dy, z, w, v]] or none) }.
 * Gives { clumps: [{ x, y, z, w, v, up }], T, stems, foot, fork, limbs: [[{ x, y, z, r }]], twigs }, the first `stems` limbs being
 * the trunks. The limbs and twigs are most of the work, so they're grown when first asked for.
 */
export function growTree(t) {
  const K = HABITS[t.form] || HABITS.round, rnd = rng(t.seed ?? `${t.x},${t.y}`), own = t.clumps && t.clumps.length > 1;
  const H = Math.max(1.2, t.H || 0, own ? Math.max(...t.clumps.map((c) => c[2] + c[4] * 0.6)) : 0), R = Math.max(0.4, t.R || 0);
  const base = Math.min(t.base > 0 ? t.base : H * (t.form === 'pine' ? 0.5 : t.form === 'cone' ? 0.08 : t.form === 'evergreen' ? 0.24 : 0.32), H * 0.7);
  const raw = own ? t.clumps : byHabit(t.form, K, H, R, base, rnd);
  const T = Math.max(t.T || 0.05 + 0.035 * R, 0.011 * H), g = t.z || 0;   // the listed trunk, unless it's too thin to hold the tree up
  const C = raw.map(([dx, dy, z, w, v]) => ({ x: dx, y: dy, z, w: w * K.full, v: v * K.full }));
  // ── the trunk: leaning to where its weight is, to the fork (or, in a pine, nearly to the top)
  let W = 0, mx = 0, my = 0;
  for (const c of C) { const a = c.w * c.w; W += a; mx += a * c.x; my += a * c.y; }
  mx /= W; my /= W;
  const far = Math.hypot(mx, my), up = 0.35 + 0.65 * K.fork;
  const stems = R < 0.9 || H > 9 ? 1 : K.stems, limbs = [], nodes = [];
  const wander = (s) => (rnd() - 0.5) * 2 * s;
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * 6.28 + rnd() * 1.2, foot = stems > 1 ? T * 1.6 : 0, top = Math.min(H - 0.3, base + (H - base) * (K.fork + (stems > 1 ? 0.25 : 0)));
    const hold = Math.min(up, (top * (0.08 + 0.7 * K.gnarl)) / (far || 1));   // a trunk leans only so far: 8 to 16 degrees, the crooked kinds most
    const lean = stems > 1 ? R * 0.34 : 0, tx = mx * hold + Math.cos(a) * lean, ty = my * hold + Math.sin(a) * lean;
    const n = Math.max(3, Math.min(6, Math.round(top / 1.6))), path = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n, e = f * f * (1.6 - 0.6 * f), k = i && i < n ? K.gnarl * Math.min(1.2, top * 0.14) : 0;   // it leans more as it rises, and wanders on the way
      path.push({ x: Math.cos(a) * foot + (tx - Math.cos(a) * foot) * e + wander(k), y: Math.sin(a) * foot + (ty - Math.sin(a) * foot) * e + wander(k), z: top * f, up: i ? path[i - 1] : null, load: 0, own: s, len: top * f });
    }
    limbs.push(path);
    path.forEach((p, i) => { if (i === n || (p.z >= (K.pruned ? base : Math.min(base * 0.8, top * 0.6)) && p.z > 0.4)) nodes.push(p); });
  }
  const lo = Math.min(...C.map((c) => c.z - c.v)), hi = Math.max(...C.map((c) => c.z + c.v)), tall = Math.max(0.5, hi - lo), sun = rng(`${t.seed ?? `${t.x},${t.y}`} leaves`);
  const end = limbs[0][limbs[0].length - 1], foot = limbs[0][0], at = (p) => ({ x: t.x + p.x, y: t.y + p.y, z: g + p.z });
  let wood = null;
  return {
    T, stems, foot: at(foot), fork: at(end),
    clumps: C.map((c) => ({ ...at(c), w: c.w, v: c.v, up: (c.z - lo) / tall, yaw: sun() * 6.28, tone: sun() })),
    get limbs() { return (wood ||= branch()).limbs; },
    get twigs() { return (wood ||= branch()).twigs; },
  };
  function branch() {
    // ── the limbs: each clump, nearest first, to the best place to leave the trunk or a limb already grown
    const reach = (c) => Math.min(...nodes.map((p) => Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z)));
    for (const c of C.slice().sort((a, b) => reach(a) - reach(b))) {
      const at = { x: c.x, y: c.y, z: c.z - c.v * 0.15 };
      let best = null, cost = Infinity;
      for (const p of nodes) {
        const flat = Math.hypot(at.x - p.x, at.y - p.y), rise = at.z - p.z, d = Math.hypot(flat, rise);
        const v = d + 0.3 * p.len + 2.2 * Math.max(0, K.lift * 0.5 * flat - rise);   // wood takes the short way, and doesn't like to go down
        if (v < cost) { cost = v; best = p; }
      }
      const d = Math.hypot(at.x - best.x, at.y - best.y, at.z - best.z);
      if (d < 0.25) { best.load += c.w * c.w; c.end = best; continue; }
      best.on = true;
      const n = d < 1.2 ? 2 : d < 3.5 ? 3 : 4, path = [best], bow = K.lift * d * 0.22, k = K.gnarl * Math.min(d, 5) * 0.32;
      for (let i = 1; i <= n; i++) {
        const f = i / n, mid = i < n ? 1 : 0;
        const p = { x: best.x + (at.x - best.x) * f + wander(k * mid), y: best.y + (at.y - best.y) * f + wander(k * mid),
          z: best.z + (at.z - best.z) * f + (at.z < best.z ? 1 : 0.6) * bow * Math.sin(f * Math.PI) * (t.form === 'pine' || t.form === 'cone' ? -0.5 : 1) + wander(k * 0.6 * mid), up: path[i - 1], load: 0, len: best.len + d * f };
        path.push(p); nodes.push(p);
      }
      path[n].load += c.w * c.w; c.end = path[n];
      limbs.push(path);
    }
    // ── how thick: a limb carries all the wood past it, so its section is the sum of theirs (near enough). Every stem carries
    // some; a lone trunk stops at the last limb it bears, never in a bare spike.
    if (stems > 1) for (const l of limbs.slice(0, stems)) l[l.length - 1].load += W * 0.1;
    const seen = new Set();
    for (let i = limbs.length - 1; i >= 0; i--) for (let j = limbs[i].length - 1; j > 0; j--) { const p = limbs[i][j]; if (!seen.has(p)) { seen.add(p); if (p.up) p.up.load += p.load; } }
    while (stems === 1 && limbs[0].length > 2 && !limbs[0][limbs[0].length - 1].load) limbs[0].pop();
    const ends = new Map(), all = limbs.slice(0, stems).map((l) => Math.max(1e-6, l[0].load));
    const grown = limbs.map((path, i) => {
      const thick = (p) => Math.max(0.018, T * (stems > 1 ? 0.62 : 1) * Math.pow(Math.min(1, p.load / Math.max(...all)), 0.42));
      return path.map((p, j) => {
        const q = { x: t.x + p.x, y: t.y + p.y, z: g + p.z, r: i >= stems && j === 0 ? Math.min(thick(p), thick(path[1]) * 1.25) : thick(p) };
        if (j || i < stems) ends.set(p, q);
        if (j === path.length - 1 && !p.on) q.r = Math.min(q.r * 0.7, 0.07);   // down to twigs by its end, unless another limb carries on from there
        return q;
      });
    });
    // ── twigs: every limb's end breaks up into finer ones, out through its clump
    const twigs = C.flatMap((c) => {
      const at = ends.get(c.end), r0 = Math.min(0.05, at.r * 0.8), n = c.w > 1.3 ? 6 : c.w > 0.7 ? 4 : 3, a0 = rnd() * 6.28;
      return Array.from({ length: n }, (_, i) => {
        const a = a0 + i * 2.4 + wander(0.4), far = c.w * (0.62 + 0.3 * rnd()), rise = c.v * (-0.25 + 1.1 * rnd()), k = far * 0.16;
        const tip = { x: t.x + c.x + Math.cos(a) * far, y: t.y + c.y + Math.sin(a) * far, z: g + c.z + rise, r: 0.004 };
        return [{ ...at, r: r0 }, { x: at.x + (tip.x - at.x) * 0.45 + wander(k), y: at.y + (tip.y - at.y) * 0.45 + wander(k), z: at.z + (tip.z - at.z) * 0.55 + wander(k * 0.6), r: r0 * 0.6 }, tip];
      });
    });
    return { limbs: grown, twigs };
  }
}

// ── what's drawn ──
/**
 * A clump of leaves, unit size, in four weights: 0, a few faces for far off; 1, a bunch of tufts; 2, for close to: smaller
 * tufts with gaps the limbs show through, and loose sprigs along their edges (draw it two-sided); 3, a spray: the same with
 * fewer tufts, for standing under, where a wide clump is drawn as several (sprays). Darker underneath and within, paler toward the light.
 */
export function clumpGeometry(level) {
  const pos = [], col = [], nor = [], tufts = [], N = [1, 4, 13, 9][level], rnd = rng(`clump ${level}`);
  if (!level) tufts.push([new THREE.Vector3(), 1.02]);
  else for (let i = 0; i < N; i++) { // spread round the clump, more of them above than below
    const y = 0.88 - (1.4 * (i + 0.5)) / N, a = i * 2.39996 + 0.5, r = Math.sqrt(1 - Math.min(1, y * y));
    tufts.push([new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar([0, 0.5, 0.66, 0.68][level] * (0.84 + 0.3 * rnd())), [0, 0.66, 0.42, 0.44][level] * (0.8 + 0.42 * rnd())]);
  }
  const src = (level ? new THREE.IcosahedronGeometry(1, 0) : new THREE.OctahedronGeometry(1, 0)).attributes.position;
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], m = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
  const face = (q, light) => {
    n.crossVectors(e.subVectors(q[1], q[0]), f.subVectors(q[2], q[0])).normalize();
    for (const v of q) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); const c = (0.72 + 0.28 * Math.min(1, Math.max(0, (v.y + 0.7) / 1.5))) * light; col.push(c, c, c); }
  };
  tufts.forEach(([at, size], ti) => {
    const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(ti * 1.3, ti * 2.1, ti * 0.7));
    for (let i = 0; i < src.count; i += 3) {
      p.forEach((v, k) => { v.fromBufferAttribute(src, i + k); const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719 + ti) * 43758.5453; v.applyMatrix4(turn).multiplyScalar(size * (0.8 + 0.44 * (h - Math.floor(h)))).add(at); });
      m.copy(p[0]).add(p[1]).add(p[2]).divideScalar(3);
      if (tufts.some(([o, r], k) => k !== ti && m.distanceTo(o) < r * 0.78)) continue;   // buried in the next tuft
      face(p, 0.94 + 0.12 * rnd());
      if (level < 2 || rnd() < 0.35) continue;
      // a sprig: two leaves off this face, out and a little down
      e.subVectors(m, at).normalize(); const L = size * (0.36 + 0.42 * rnd()), root = m.clone().addScaledVector(e, -0.02), tip = m.clone().addScaledVector(e, L).add(new THREE.Vector3((rnd() - 0.5) * L, (rnd() - 0.65) * L * 0.7, (rnd() - 0.5) * L));
      const w = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(e).normalize().multiplyScalar(L * 0.3), mid = root.clone().lerp(tip, 0.45);
      const light = 0.98 + 0.16 * rnd();
      face([root, mid.clone().add(w), tip], light); face([root, tip, mid.clone().sub(w).addScaledVector(e, L * 0.1)], light * 0.95);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A clump as sprays all about one size, so that leaves overhead are the size of leaves however wide the clump is. */
export function sprays(u, size = 1.15) {
  const n = Math.min(30, Math.max(1, Math.round(0.9 * (u.w / size) ** 2))), out = [];
  if (n === 1) return [u];
  const w = Math.min(u.w * 0.72, size * 1.12), v = Math.min(u.v * 0.8, Math.max(u.v * 0.4, w * 0.62));
  for (let i = 0; i < n; i++) {   // round the clump as clumpGeometry's tufts are, more of them above than below
    const y = 0.86 - (1.5 * (i + 0.5)) / n, a = i * 2.39996 + u.yaw, r = Math.sqrt(1 - y * y);
    out.push({ x: u.x + Math.cos(a) * r * (u.w - w * 0.86), y: u.y + Math.sin(a) * r * (u.w - w * 0.86), z: u.z + y * (u.v - v * 0.8), w: w * (0.88 + 0.24 * ((i * 0.618) % 1)), v, up: Math.min(1, Math.max(0, u.up + y * 0.22)), yaw: u.yaw + i * 1.7, tone: Math.min(1, Math.max(0, u.tone + 0.3 * (((i * 0.382 + u.tone) % 1) - 0.5))) });
  }
  return out;
}

export const wood = () => ({ pos: [], nor: [], idx: [], col: [] });
/** A mesh's geometry from what limbsInto wrote. */
export function woodGeometry(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
  g.setIndex(o.idx);
  return g;
}
/** Limbs (and twigs, if asked) as tapering tubes, written into wood(); the trunk flares where it meets the ground. */
export function limbsInto(out, tree, color, twigs = true, sides = 5) {
  const d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), ref = new THREE.Vector3();
  (twigs ? [...tree.limbs, ...tree.twigs] : tree.limbs).forEach((path, li) => {
    const trunk = li < tree.stems, n = trunk ? sides + 1 : li >= tree.limbs.length ? 3 : path[0].r > 0.07 ? sides : sides - 1, start = out.pos.length / 3, P = path.map((p) => new THREE.Vector3(p.x, p.z, -p.y)), rings = [];
    P.forEach((p, i) => rings.push([p, path[i].r, 0]));
    if (trunk) { const p = P[0].clone(), q = P[0].clone().lerp(P[1], Math.min(0.5, (tree.T * 2.2) / P[0].distanceTo(P[1]))); p.y -= 0.12; rings.splice(0, 1, [p, path[0].r * 1.75, 0.3], [q, path[0].r * 1.04, 0.08]); }
    rings.forEach(([p, r, rib], i) => {
      d.subVectors(rings[Math.min(i + 1, rings.length - 1)][0], rings[Math.max(i - 1, 0)][0]).normalize();
      if (!i) { ref.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0); u.crossVectors(d, ref); }
      u.addScaledVector(d, -u.dot(d)).normalize(); v.crossVectors(d, u);   // each ring carries on from the last, so a sharp bend doesn't pinch
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.2832 + i * 0.35, w = r * (1 + rib * (k % 2 ? 1 : -0.6)), s = 0.86 + 0.14 * (k % 2), c = Math.cos(a), e = Math.sin(a), nx = u.x * c + v.x * e, ny = u.y * c + v.y * e, nz = u.z * c + v.z * e;
        out.pos.push(p.x + nx * w, p.y + ny * w, p.z + nz * w); out.nor.push(nx, ny, nz);
        out.col.push(color.r * s, color.g * s, color.b * s);
      }
      if (i) for (let k = 0; k < n; k++) { const q = start + (i - 1) * n, k1 = (k + 1) % n; out.idx.push(q + k, q + n + k, q + k1, q + k1, q + n + k, q + n + k1); }
    });
  });
  return out;
}

const lookAlong = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
/** One tree on its own, standing at its (x, y): its clumps and its limbs. */
export function treeGroup(t, { leaves, bark }, level = 2) {
  const g = new THREE.Group(), n = t.grown.clumps.length, crown = new THREE.InstancedMesh(clumpGeometry(level), leaves, n), m = new THREE.Matrix4(), o = wood();
  t.grown.clumps.forEach((u, j) => { crown.setMatrixAt(j, m.compose(new THREE.Vector3(u.x, u.z, -u.y), lookAlong.setFromAxisAngle(UP, u.yaw), new THREE.Vector3(u.w, u.v, u.w))); crown.setColorAt(j, clumpColour(t.leaf, u)); });
  limbsInto(o, t.grown, t.bark);
  g.add(crown, new THREE.Mesh(woodGeometry(o), bark));
  for (const c of g.children) c.castShadow = c.receiveShadow = true;
  return g;
}

// A clump's own green: paler at the top, where the light is, and no two quite the same.
const hsl = {}, shade = new THREE.Color();
export function clumpColour(leaf, u) {
  leaf.getHSL(hsl);
  return shade.setHSL((hsl.h + (u.tone - 0.5) * 0.035 + 1) % 1, Math.min(1, Math.max(0, hsl.s * (0.92 + 0.2 * u.tone))), Math.min(1, Math.max(0, hsl.l * (0.84 + 0.26 * u.up + 0.14 * (u.tone - 0.5)))));
}

/**
 * Many trees in one scene. trees: [{ x, y, grown (growTree's), leaf, bark (THREE.Color) }]; leaves and bark: the materials to draw
 * them with (vertex colours on). Kept in square chunks, each drawn from under (3, if asked), close (2), at a middling distance (1) or
 * far off (0: a few faces a clump, and a straight trunk) by how near the camera is; the limbs of a chunk are only made when it's first come near, a few
 * trees a frame.
 */
export class Grove {
  constructor(parent, trees, { leaves, bark, chunk = 130, under = -1, near = 70, mid = 220, shadows = false }) {
    Object.assign(this, { parent, trees, leaves, bark, under, near, mid, shadows });
    this.shapes = (under < 0 ? [0, 1, 2] : [0, 1, 2, 3]).map(clumpGeometry);
    const stick = new THREE.CylinderGeometry(0.62, 1, 1, 5, 1, true).translate(0, 0.5, 0), byChunk = new Map();
    this.stick = stick;
    stick.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(stick.attributes.position.count * 3).fill(0.95), 3));
    trees.forEach((t, i) => { const k = `${Math.floor(t.x / chunk)},${Math.floor(t.y / chunk)}`; if (!byChunk.has(k)) byChunk.set(k, []); byChunk.get(k).push(i); });
    this.at = new Array(trees.length);   // tree -> where it's kept: its chunk, its first clump there, its place among the trunks
    this.hidden = new Set(); this.bared = new Set();
    const mesh = this.mesh = (g, mat, n) => { const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = m.receiveShadow = shadows; m.matrixAutoUpdate = false; parent.add(m); return m; };
    this.chunks = [...byChunk.values()].map((ids) => {
      const q = { ids, level: 0, limbs: null, box: new THREE.Box3() };
      q.crowns = mesh(this.shapes[0], leaves, ids.reduce((n, i) => n + trees[i].grown.clumps.length, 0));
      q.trunks = mesh(stick, bark, ids.length);
      let n = 0;
      ids.forEach((i, k) => {
        const t = trees[i]; this.at[i] = { q, from: n, k };
        for (const u of t.grown.clumps) {
          q.crowns.setColorAt(n++, clumpColour(t.leaf, u));
          q.box.expandByPoint(new THREE.Vector3(u.x - u.w, 0, -u.y - u.w)).expandByPoint(new THREE.Vector3(u.x + u.w, u.z + u.v, -u.y + u.w));
        }
        q.trunks.setColorAt(k, t.bark);
        this.#place(i, true);
      });
      q.crowns.boundingSphere = q.trunks.boundingSphere = q.box.getBoundingSphere(new THREE.Sphere());
      return q;
    });
  }
  get meshes() { return this.chunks.flatMap((q) => [q.crowns, q.trunks, ...(q.limbs ? [q.limbs] : []), ...(q.sprays ? [q.sprays] : [])]); }
  #place(i, shown) {
    const { q, from, k } = this.at[i], g = this.trees[i].grown, m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0);
    g.clumps.forEach((u, j) => q.crowns.setMatrixAt(from + j, shown && !(this.bared.has(i) && q.limbs) ? m.compose(p.set(u.x, u.z, -u.y), lookAlong.setFromAxisAngle(UP, u.yaw), s.set(u.w, u.v, u.w)) : none));
    const a = g.foot, b = g.fork, d = new THREE.Vector3(b.x - a.x, b.z - a.z + 0.1, a.y - b.y), l = d.length(), r = g.T * (g.stems > 1 ? 0.8 : 1);
    q.trunks.setMatrixAt(k, shown ? m.compose(p.set(a.x, a.z - 0.1, -a.y), lookAlong.setFromUnitVectors(UP, d.normalize()), s.set(r, l, r)) : none);
    q.crowns.instanceMatrix.needsUpdate = q.trunks.instanceMatrix.needsUpdate = true;
    this.#unspray(q);
  }
  #unspray(q) { if (q.sprays) { this.parent.remove(q.sprays); q.sprays.dispose(); q.sprays = null; } }
  // A chunk's leaves for standing under them.
  #spray(q) {
    const all = q.ids.filter((i) => !this.hidden.has(i) && !this.bared.has(i)).flatMap((i) => this.trees[i].grown.clumps.flatMap((u) => sprays(u).map((c) => [c, this.trees[i].leaf])));
    const m = q.sprays = this.mesh(this.shapes[3], this.leaves, all.length), at = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3();
    all.forEach(([c, leaf], k) => { m.setMatrixAt(k, at.compose(p.set(c.x, c.z, -c.y), lookAlong.setFromAxisAngle(UP, c.yaw), s.set(c.w, c.v, c.w))); m.setColorAt(k, clumpColour(leaf, c)); });
    m.boundingSphere = q.crowns.boundingSphere;
  }
  /** Take trees (by their index) out of the picture. Returns what puts them back. */
  hide(ids) {
    const mine = ids.filter((i) => !this.hidden.has(i)), stir = (shown) => { for (const i of mine) { this.hidden[shown ? 'delete' : 'add'](i); this.#place(i, shown); this.#fell(this.at[i].q); } };
    stir(false);
    return () => stir(true);
  }
  /** Take trees' leaves off, as the laser saw them in February (once their limbs are up; till then they keep them). Returns what puts the leaves back. */
  bare(ids) {
    const mine = ids.filter((i) => !this.bared.has(i)), stir = (off) => { for (const i of mine) { this.bared[off ? 'add' : 'delete'](i); this.#place(i, !this.hidden.has(i)); } };
    stir(true);
    return () => stir(false);
  }
  #fell(q) { q.part = null; if (q.limbs) { this.parent.remove(q.limbs); q.limbs.geometry.dispose(); q.limbs = null; this.#dress(q); } }
  #dress(q) { for (const i of q.ids) if (this.bared.has(i)) this.#place(i, !this.hidden.has(i)); }
  // A chunk's limbs, as many trees of it as there's time for, carrying on where it left off. True once they're all up.
  #limb(q, until) {
    const fine = q.level > 1;   // twigs, and rounder limbs, only close to
    if (!q.part || q.part.fine !== fine) q.part = { fine, k: 0, o: wood() };
    for (const w = q.part; w.k < q.ids.length;) {
      const i = q.ids[w.k++];
      if (!this.hidden.has(i)) limbsInto(w.o, this.trees[i].grown, this.trees[i].bark, fine, fine ? 5 : 4);
      if (performance.now() > until && w.k < q.ids.length) return false;
    }
    const g = woodGeometry(q.part.o);
    this.#fell(q);
    q.fine = fine;
    q.limbs = new THREE.Mesh(g, this.bark);
    q.limbs.castShadow = q.limbs.receiveShadow = this.shadows;
    q.limbs.matrixAutoUpdate = false;
    this.parent.add(q.limbs);
    this.#dress(q);
    return true;
  }
  /** Draw each chunk as its distance from `eye` asks, growing limbs for `ms` at most, nearest first. Returns whether anything changed; `growing` says whether there's more to do. */
  update(eye, ms = 10) {
    let changed = false;
    const until = performance.now() + ms, wait = [];
    for (const q of this.chunks) {
      q.d = q.box.distanceToPoint(eye);
      const level = q.d <= this.under ? 3 : q.d < this.near ? 2 : q.d < this.mid ? 1 : 0;
      if (level !== q.level) { q.level = level; q.crowns.geometry = this.shapes[Math.min(2, level)]; changed = true; }
      if (level === 3 && !q.sprays) { this.#spray(q); changed = true; } else if (q.sprays && q.d > this.under + 30) this.#unspray(q);
      if (level && !(q.limbs && (q.fine || level < 2))) wait.push(q);
      if (!level && q.limbs && q.d > this.mid * 1.6) this.#fell(q);
    }
    for (const q of wait.sort((a, b) => a.d - b.d)) { if (this.#limb(q, until)) { changed = true; q.up = true; } if (performance.now() > until) break; }
    this.growing = wait.some((q) => !q.up);
    for (const q of wait) q.up = false;
    for (const q of this.chunks) {
      const limbs = !!(q.level && q.limbs);
      if (q.limbs) q.limbs.visible = limbs;
      if (q.sprays) q.sprays.visible = q.level === 3;
      q.crowns.visible = q.level < 3;
      const sticks = !limbs && q.d < this.mid * 2.2;   // farther off, a trunk is less than a pixel wide
      if (q.trunks.visible !== sticks) { q.trunks.visible = sticks; changed = true; }
    }
    return changed;
  }
  /** Whether every chunk near `eye` has its limbs (for photographs, and for a page that only draws when something changes). */
  settled(eye) { return this.chunks.every((q) => (q.limbs && (q.fine || q.level < 2)) || q.box.distanceToPoint(eye) >= this.mid); }
  dispose() {
    for (const q of this.chunks) { this.#fell(q); this.#unspray(q); this.parent.remove(q.crowns, q.trunks); q.crowns.dispose(); q.trunks.dispose(); }
    for (const g of [...this.shapes, this.stick]) g.dispose();
  }
}
