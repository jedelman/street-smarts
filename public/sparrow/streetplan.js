// What a street's floor and furniture need to know about its line, worked out without three.js so that
// tools/sparrow/streetfloor.test.mjs can test it in Node: which stretch of which street every bit of ground belongs
// to, where lanterns could hang, and where a walking street meets one that carries vehicles. streetfloor.js draws it.

/** Stone from wall to wall, grass with stones set in it, or neither (asphalt keeps its flat color). */
export const LAID = { paving_stones: 1, grass_pavers: 2 };

/** Every straight stretch of the laid streets: { ax, az, dx, dz, len, s0 (metres from the street's start), half, mode, street }. */
export function stretches(rows) {
  const out = [];
  rows.forEach(([, , surface, width, p], street) => {
    const mode = LAID[surface];
    if (!mode) return;
    let s0 = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x = p[i + 2] - p[i], z = p[i + 3] - p[i + 1], len = Math.hypot(x, z);
      if (len < 0.05) continue;
      out.push({ ax: p[i], az: p[i + 1], dx: x / len, dz: z / len, len, s0, half: width / 2, mode, street });
      s0 += len;
    }
  });
  return out;
}

/**
 * The ground as a grid of `cell` metres, each cell holding 1 + the index of the nearest stretch, or 0 where none is
 * within reach (`slack` past the street's own width: a street that opens in the middle is wider than its line says).
 */
export function ownerGrid(list, { cell = 0.5, slack = 7 } = {}) {
  if (!list.length) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const s of list) for (const t of [0, s.len]) {
    const x = s.ax + s.dx * t, z = s.az + s.dz * t, r = s.half + slack;
    x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r);
  }
  const w = Math.ceil((x1 - x0) / cell), h = Math.ceil((z1 - z0) / cell);
  const owner = new Uint16Array(w * h), best = new Float32Array(w * h).fill(Infinity);
  list.forEach((s, k) => {
    const r = s.half + slack, bx = s.ax + s.dx * s.len, bz = s.az + s.dz * s.len;
    const c0 = Math.max(0, Math.floor((Math.min(s.ax, bx) - r - x0) / cell)), c1 = Math.min(w - 1, Math.ceil((Math.max(s.ax, bx) + r - x0) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(s.az, bz) - r - z0) / cell)), r1 = Math.min(h - 1, Math.ceil((Math.max(s.az, bz) + r - z0) / cell));
    for (let j = r0; j <= r1; j++) for (let i = c0; i <= c1; i++) {
      const x = x0 + (i + 0.5) * cell - s.ax, z = z0 + (j + 0.5) * cell - s.az;
      const t = Math.min(s.len, Math.max(0, x * s.dx + z * s.dz));
      // Past its own edge a street counts as further off, so a wide street keeps its floor beside a narrow one.
      const d = Math.max(0, Math.hypot(x - s.dx * t, z - s.dz * t) - s.half * 0.5), at = j * w + i;
      if (d < best[at] && d <= r) { best[at] = d; owner[at] = k + 1; }
    }
  });
  return { x0, z0, w, h, cell, owner };
}

/** The point `d` metres along a street's points ([x0, z0, x1, z1, ...]), with its direction: { x, z, dx, dz }. */
export function along(p, d) {
  let last = null;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x = p[i + 2] - p[i], z = p[i + 3] - p[i + 1], len = Math.hypot(x, z);
    if (len < 1e-6) continue;
    last = { x: p[i] + (x * Math.min(d, len)) / len, z: p[i + 1] + (z * Math.min(d, len)) / len, dx: x / len, dz: z / len };
    if (d <= len) return last;
    d -= len;
  }
  return last;
}
export const lengthOf = (p) => { let n = 0; for (let i = 0; i + 3 < p.length; i += 2) n += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return n; };

/** Where to look for a wall to hang a lantern on: down each walking street, one side and then the other. */
export function lanternSpots(rows, { every = 17, from = 5 } = {}) {
  const out = [];
  rows.forEach(([, kind, , , p], street) => {
    if (kind !== "pedestrian") return;
    const n = lengthOf(p);
    for (let d = from, k = street; d < n - 2; d += every, k++) { // neighbours start on different sides
      const at = along(p, d), side = k % 2 ? 1 : -1;
      out.push({ street, x: at.x, z: at.z, dx: at.dx, dz: at.dz, nx: -at.dz * side, nz: at.dx * side });
    }
  });
  return out;
}

/**
 * The mouths of the walking streets: each end that comes out on a street carrying vehicles, with the line across it
 * where posts would stand: [{ street, x, z, dx, dz (into the walking street), width }].
 */
export function mouths(rows, { setBack = 1.2 } = {}) {
  const out = [], roads = rows.filter(([, kind]) => kind !== "pedestrian");
  const near = (x, z) => roads.some(([, , , width, p]) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ex = p[i + 2] - p[i], ez = p[i + 3] - p[i + 1], q = ex * ex + ez * ez;
      if (q < 1e-9) continue;
      const t = Math.min(1, Math.max(0, ((x - p[i]) * ex + (z - p[i + 1]) * ez) / q));
      if (Math.hypot(x - p[i] - t * ex, z - p[i + 1] - t * ez) < width / 2 + 1.5) return true;
    }
    return false;
  });
  rows.forEach(([, kind, , width, p], street) => {
    if (kind !== "pedestrian") return;
    const n = lengthOf(p);
    for (const end of [0, 1]) {
      const tip = along(p, end ? n : 0);
      if (!tip || !near(tip.x, tip.z)) continue;
      // Step in from the tip until the vehicles' street is behind you, then a little more.
      let d = 0;
      while (d < n / 2 && near(...["x", "z"].map((k) => along(p, end ? n - d : d)[k]))) d += 0.5;
      const at = along(p, end ? n - d - setBack : d + setBack), s = end ? -1 : 1;
      out.push({ street, x: at.x, z: at.z, dx: at.dx * s, dz: at.dz * s, width });
    }
  });
  return out;
}

/** Posts across a mouth `width` metres wide: offsets from the middle, evenly spaced, never more than `gap` apart. */
export function postsAcross(width, gap = 1.6) {
  const n = Math.max(1, Math.ceil(width / gap) - 1);
  return Array.from({ length: n }, (_, k) => ((k + 1) / (n + 1) - 0.5) * width);
}

/** The way a square's stones run: along its longest walls. `edges` are [x0, z0, x1, z1]; returns a unit [dx, dz]. */
export function grain(edges) {
  // Lengths by direction, folded to a quarter turn, so opposite and square-on walls pull the same way.
  let c = 0, s = 0;
  for (const [x0, z0, x1, z1] of edges) {
    const x = x1 - x0, z = z1 - z0, len = Math.hypot(x, z), a = 4 * Math.atan2(z, x);
    c += len * Math.cos(a); s += len * Math.sin(a);
  }
  const a = Math.atan2(s, c) / 4;
  return [Math.cos(a), Math.sin(a)];
}
