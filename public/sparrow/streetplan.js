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
      // How far past its own edge, the way the shader counts it (negative inside), so a wide street keeps its floor beside
      // a narrow one, and where two pieces of a street meet, each keeps the ground nearest its own middle.
      const d = Math.hypot(x - s.dx * t, z - s.dz * t) - s.half, at = j * w + i;
      if (d < best[at] && d <= slack) { best[at] = d; owner[at] = k + 1; }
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

// ---------------------------------------------------------------- the smooth way: anything on small wheels
/**
 * A green street has a smooth stone path down its middle, and a level way from it to each door. Ours, in feet: 6 for the
 * path, so two wheelchairs can pass (5 is the least the federal rules ask for that) and a golf cart, about 4 wide, fits;
 * 4 for the way to a door.
 */
export const PATH_M = 1.83, WAY_M = 1.22, NARROW_M = 0.95; // and never under 3 feet (0.91)

const project = (s, x, z) => { const t = Math.min(s.len, Math.max(0, (x - s.ax) * s.dx + (z - s.az) * s.dz)); return { t, d: Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) }; };

/** (x, z) -> how far off the middle of the nearest green street (or of those `want` keeps), looking no further than `reach` metres (Infinity past it). */
export function offPath(rows, reach = 4, want = (s) => s.mode === 2) {
  const cells = new Map(), size = 8;
  for (const s of stretches(rows)) if (want(s)) {
    const own = new Set();
    for (let d = 0; ; d += size / 2) {
      const at = Math.min(d, s.len), i = Math.floor((s.ax + s.dx * at) / size), j = Math.floor((s.az + s.dz * at) / size);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) own.add(`${i + a},${j + b}`);
      if (d >= s.len) break;
    }
    for (const k of own) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); }
  }
  return (x, z) => {
    let best = Infinity;
    for (const s of cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`) || []) best = Math.min(best, project(s, x, z).d);
    return best <= reach ? best : Infinity;
  };
}

const PAVED = /^(pedestrian|arterial|street|plaza|walkway|boardwalk|platform|ramp)$/;
const DOOR_MAX = 14; // metres: further off than this, a door's way isn't straight out

/**
 * The doors at the ground, and the level way each needs. `look(x, z)`: what's underfoot there, { y, kind }, or null
 * under a building. A door that opens onto stone needs nothing. One that opens onto grass gets a way straight out to the
 * first smooth ground, or, where there's none, out and then round a corner to it; doors close together on one wall share a
 * wider one. `clear(way)`: whether nothing stands on it (a gallery's post); a way steps aside for a post, narrows to
 * NARROW_M or widens to go round it (`round`), before it gives up (`blocked`). Gives { doors, paved, ways, lost, shut }: `ways` as { x0, z0, x1, z1, y, width, doors,
 * wall }, `lost` the doors with nothing smooth near, and `shut` those that open onto a wall.
 */
export function doorWays(rows, detail, look, { step = 0.45, clear = () => true } = {}) {
  const W = detail.walls, O = detail.openings, off = offPath(rows), byWall = new Map(), out = { doors: 0, paved: 0, ways: [], lost: [], shut: [] };
  const smooth = (g, x, z) => PAVED.test(g.kind) || (/_grass$/.test(g.kind) && off(x, z) < PATH_M / 2 - 0.1);
  const door = (w, a) => {
    out.doors++;
    const [ax, az, dx, dz, nx, nz] = W.subarray(w * 9, w * 9 + 6), x = ax + dx * a, z = az + dz * a;
    let room = 0;
    for (let d = 0.3; d <= DOOR_MAX; d += step) {
      let g = look(x + nx * d, z + nz * d);
      if (!g) break;
      room = d;
      if (!smooth(g, x + nx * d, z + nz * d)) continue;
      if (d > 0.6) for (let k = 1; k < 3; k++) { // back to where the smooth ground starts
        const b = d - step / 3, h = look(x + nx * b, z + nz * b);
        if (!h || !smooth(h, x + nx * b, z + nz * b)) break;
        d = b; g = h;
      }
      if (d < 0.6) { out.paved++; return; }
      if (!byWall.has(w)) byWall.set(w, []);
      byWall.get(w).push({ a, len: d, y: g.y });
      return;
    }
    if (room < WAY_M) { out.shut.push({ wall: w, x, z, nx, nz }); return; }
    // Nothing straight out: out a little, then the shortest straight way to smooth ground from there.
    const found = [], half = WAY_M / 2; // the first leg runs on past the corner, so the two meet square
    for (const d of [WAY_M, 2.4]) {
      if (d > room) break;
      const ex = x + nx * d, ez = z + nz * d;
      for (let k = -4; k <= 4; k++) {
        const t = (k * Math.PI) / 8, ux = nx * Math.cos(t) - nz * Math.sin(t), uz = nz * Math.cos(t) + nx * Math.sin(t);
        for (let q = 0.4; q <= DOOR_MAX; q += 0.4) {
          const g = look(ex + ux * q, ez + uz * q);
          if (!g) break;
          if (!smooth(g, ex + ux * q, ez + uz * q)) continue;
          found.push({ total: d + q, legs: [{ x0: x, z0: z, x1: ex + nx * half, z1: ez + nz * half, y: g.y, width: WAY_M, doors: 1, wall: w }, { x0: ex, z0: ez, x1: ex + ux * q, z1: ez + uz * q, y: g.y, width: WAY_M, doors: 0, wall: w }] });
          break;
        }
      }
    }
    if (!found.length) { out.lost.push({ wall: w, x, z, nx, nz }); return; }
    found.sort((p, q) => p.total - q.total);
    out.ways.push(...(found.find((f) => f.legs.every(clear)) || { legs: found[0].legs.map((l) => ({ ...l, blocked: true })) }).legs);
  };
  const shops = new Map();
  for (const s of detail.shops) { if (!shops.has(s[0])) shops.set(s[0], []); shops.get(s[0]).push(s); door(s[0], s[3]); }
  for (let i = 0; i < detail.nOpenings; i++) {
    const o = i * 6, a = O[o + 2] / 100;
    if (!(O[o + 1] & 3) || O[o + 1] >> 2 || O[o + 3] > 15) continue; // a ground-floor door, at grade
    if (!(shops.get(O[o]) || []).some((s) => a > s[1] - 0.05 && a < s[2] + 0.05)) door(O[o], a);
  }
  for (const [w, list] of byWall) {
    const [ax, az, dx, dz, nx, nz] = W.subarray(w * 9, w * 9 + 6);
    list.sort((p, q) => p.a - q.a);
    for (let i = 0; i < list.length;) {
      let j = i + 1;
      while (j < list.length && list[j].a - list[j - 1].a < WAY_M + 0.5 && Math.abs(list[j].y - list[i].y) < 0.02) j++;
      const group = list.slice(i, j), a = (group[0].a + group[group.length - 1].a) / 2, len = Math.max(...group.map((g) => g.len));
      const over = group[group.length - 1].a - group[0].a;
      const at = (shift, width) => { const x = ax + dx * (a + shift), z = az + dz * (a + shift); return { x0: x, z0: z, x1: x + nx * len, z1: z + nz * len, y: group[0].y, width: over + width, doors: group.length, wall: w }; };
      out.ways.push([[0, WAY_M], [0.15, WAY_M], [-0.15, WAY_M], [0.3, WAY_M], [-0.3, WAY_M], [0, NARROW_M], [0.15, NARROW_M], [-0.15, NARROW_M], [0.3, NARROW_M], [-0.3, NARROW_M], [0.42, NARROW_M], [-0.42, NARROW_M]]
        .map(([shift, width]) => at(shift, width)).find(clear)
        // A post square in front of the door: wide enough to come out and go round it, 3 feet clear on one side.
        || [1, -1].filter((side) => clear(at(side * 0.825, NARROW_M))).map((side) => ({ ...at(side * 0.35, 1.9), round: true }))[0]
        || { ...at(0, WAY_M), blocked: true });
      i = j;
    }
  }
  return out;
}

/** (x, z, room) -> the way within `room` metres of whose edge that spot is (inside it: 0), or null. */
export function wayAt(ways) {
  const cells = new Map(), size = 6;
  for (const w of ways) {
    const r = w.width / 2 + 2.5;
    for (let i = Math.floor((Math.min(w.x0, w.x1) - r) / size); i <= Math.floor((Math.max(w.x0, w.x1) + r) / size); i++)
      for (let j = Math.floor((Math.min(w.z0, w.z1) - r) / size); j <= Math.floor((Math.max(w.z0, w.z1) + r) / size); j++) {
        const k = `${i},${j}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(w);
      }
  }
  return (x, z, room = 0) => (cells.get(`${Math.floor(x / size)},${Math.floor(z / size)}`) || []).find((w) => {
    const dx = w.x1 - w.x0, dz = w.z1 - w.z0, len = Math.hypot(dx, dz) || 1, qx = x - w.x0, qz = z - w.z0, a = (qx * dx + qz * dz) / len;
    return a > -room && a < len + room && Math.abs(qx * dz - qz * dx) / len < w.width / 2 + room;
  }) || null;
}

/** The streets as a network: { nodes: [{ x, z, links: [edge] }], edges: [{ a, b, len, p, surface }] }, of the rows `want` keeps. */
export function network(rows, want = () => true) {
  const nodes = [], edges = [];
  const node = (x, z) => { let k = nodes.findIndex((n) => Math.hypot(n.x - x, n.z - z) < 0.3); if (k < 0) k = nodes.push({ x, z, links: [] }) - 1; return k; };
  for (const row of rows) {
    if (!want(row)) continue;
    const p = row[4], a = node(p[0], p[1]), b = node(p[p.length - 2], p[p.length - 1]), e = edges.push({ a, b, len: lengthOf(p), p, surface: row[2] }) - 1;
    nodes[a].links.push(e);
    if (b !== a) nodes[b].links.push(e);
  }
  return { nodes, edges };
}

/** The points of `p` between two distances along it, in the order asked. */
function piece(p, d0, d1) {
  const back = d1 < d0, lo = Math.min(d0, d1), hi = Math.max(d0, d1), a = along(p, lo), b = along(p, hi), out = [{ x: a.x, z: a.z }];
  for (let i = 0, d = 0; i + 1 < p.length; i += 2) {
    if (i) d += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    if (d > lo + 0.05 && d < hi - 0.05) out.push({ x: p[i], z: p[i + 1] });
  }
  out.push({ x: b.x, z: b.z });
  return back ? out.reverse() : out;
}

/** The nearest spot on the network: { edge, d (metres along it), off }. */
export function onto(net, x, z) {
  let best = null;
  net.edges.forEach(({ p }, edge) => {
    let s0 = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ex = p[i + 2] - p[i], ez = p[i + 3] - p[i + 1], len = Math.hypot(ex, ez);
      if (len < 1e-6) continue;
      const { t, d } = project({ ax: p[i], az: p[i + 1], dx: ex / len, dz: ez / len, len }, x, z);
      if (!best || d < best.off) best = { edge, d: s0 + t, off: d };
      s0 += len;
    }
  });
  return best;
}

/**
 * The shortest way from one spot to another along the network, as points: from -> its nearest street -> ... -> to, or null.
 * `right` keeps that many metres to the right of the middle, so people coming the other way get by.
 */
export function roll(net, from, to, { right = 0 } = {}) {
  const a = onto(net, from.x, from.z), b = onto(net, to.x, to.z);
  if (!a || !b) return null;
  const E = net.edges, whole = (k, d0, d1) => piece(E[k].p, d0, d1);
  let pts;
  if (a.edge === b.edge) pts = whole(a.edge, a.d, b.d);
  else {
    const dist = new Map(), prev = new Map(), open = new Map([[E[a.edge].a, a.d], [E[a.edge].b, E[a.edge].len - a.d]].sort((p, q) => q[1] - p[1])), done = new Set();
    if (E[a.edge].a === E[a.edge].b) open.set(E[a.edge].a, Math.min(a.d, E[a.edge].len - a.d));
    for (const [n, d] of open) dist.set(n, d);
    while (open.size) {
      let n = -1, d = Infinity;
      for (const [k, v] of open) if (v < d) { n = k; d = v; }
      open.delete(n); done.add(n);
      for (const k of net.nodes[n].links) {
        const m = E[k].a === n ? E[k].b : E[k].a, q = d + E[k].len;
        if (!done.has(m) && q < (dist.get(m) ?? Infinity)) { dist.set(m, q); prev.set(m, k); open.set(m, q); }
      }
    }
    const ea = (dist.get(E[b.edge].a) ?? Infinity) + b.d, eb = (dist.get(E[b.edge].b) ?? Infinity) + E[b.edge].len - b.d;
    if (!Number.isFinite(Math.min(ea, eb))) return null;
    let n = ea <= eb ? E[b.edge].a : E[b.edge].b;
    const legs = [whole(b.edge, ea <= eb ? 0 : E[b.edge].len, b.d)];
    while (prev.has(n)) { const k = prev.get(n), m = E[k].a === n ? E[k].b : E[k].a; legs.unshift(whole(k, E[k].a === m ? 0 : E[k].len, E[k].a === m ? E[k].len : 0)); n = m; }
    legs.unshift(whole(a.edge, a.d, n === E[a.edge].a ? 0 : E[a.edge].len));
    pts = legs.flat();
  }
  pts = pts.filter((p, i) => !i || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.05);
  if (right && pts.length > 1) pts = pts.map((p, i) => {
    const u = pts[Math.max(0, i - 1)], v = pts[Math.min(pts.length - 1, i + 1)], dx = v.x - u.x, dz = v.z - u.z, len = Math.hypot(dx, dz) || 1;
    return { x: p.x - (dz / len) * right, z: p.z + (dx / len) * right };
  });
  return [{ x: from.x, z: from.z }, ...pts, { x: to.x, z: to.z }];
}

// ---------------------------------------------------------------- shops on wheels
/** The largest pushcart Norfolk allows (Vendor Regulations, 2015): 4 feet by 7, and under 7 feet 6 inches high. */
export const CART = { wide: 1.22, long: 2.13, high: 2.28 };
/** What a cart stays clear of, ours: 10 feet from a door, a wall and the next cart, and 10 from a street's middle, so 20 stay open for a fire engine. */
export const TEN_FEET = 3.05;

/** How far a spot is from a cart's body, 0 inside it. A cart is { x, z, yaw }, its counter looking out along its own +x. */
export function fromCart(c, x, z) {
  const dx = x - c.x, dz = z - c.z, k = Math.cos(c.yaw), s = Math.sin(c.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx * k - dz * s) - CART.wide / 2), Math.max(0, Math.abs(dx * s + dz * k) - CART.long / 2));
}
/** A spot in a cart's own frame (x out from the counter, z along it) in the plan's. */
export const byCart = (c, x, z) => ({ x: c.x + x * Math.cos(c.yaw) + z * Math.sin(c.yaw), z: c.z - x * Math.sin(c.yaw) + z * Math.cos(c.yaw) });
/** Which way a cart at (x, z) turns for its counter to face (tx, tz). */
export const facing = (x, z, tx, tz) => Math.atan2(-(tz - z), tx - x);
/** The corners of a cart, the middles of its sides, and its own middle. */
export const outline = (c, more = 0) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => byCart(c, i * (CART.wide / 2 + more), j * (CART.long / 2 + more))));
/** Whether the straight way from a to b passes within `room` of a cart. */
export function crosses(c, a, b, room = 0.3) {
  const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(len / 0.25));
  for (let i = 0; i <= n; i++) if (fromCart(c, a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n) < room) return true;
  return false;
}

/**
 * Where someone walking along (hx, hz) through (x, z) steps to, to go round a cart: out past its side, or round its end if
 * they're crossing it, easing out before and back in after. Gives { x, z }, the same spot if there's nothing to go round.
 */
export function aside(c, x, z, hx, hz, room = 0.34) {
  const dx = x - c.x, dz = z - c.z;
  if (Math.abs(dx) + Math.abs(dz) > 6) return { x, z };
  const k = Math.cos(c.yaw), s = Math.sin(c.yaw), q = [dx * k - dz * s, dx * s + dz * k], half = [CART.wide / 2 + room, CART.long / 2 + room];
  const h = [hx * k - hz * s, hx * s + hz * k], i = Math.abs(h[0]) > Math.abs(h[1]) ? 1 : 0, j = 1 - i; // i: the way they step; j: the way they go
  // The side their line passes on, the same all the way along it, so nobody changes sides halfway.
  const side = q[i] - (q[j] * h[i]) / (h[j] || 1) < 0 ? -1 : 1, f = Math.min(1, Math.max(0, (half[j] + 1.6 - Math.abs(q[j])) / 1.6));
  const push = Math.max(0, half[i] - side * q[i]) * f * f * (3 - 2 * f);
  if (!push) return { x, z };
  q[i] += side * push;
  return byCart(c, q[0], q[1]);
}

/**
 * Which of `spots` (carts, best first) can be pitches at the same time: each `door` metres from every door, `gap` from
 * the next, and `lane` from the middle of a street, by `offLane(x, z)`; `clear(cart)` says whether nothing else is in the way. At most `most`.
 */
export function pitches(spots, { doors = [], offLane = () => Infinity, clear = () => true, door = TEN_FEET, gap = TEN_FEET, lane = TEN_FEET, most = Infinity } = {}) {
  const out = [];
  for (const c of spots) {
    if (out.length >= most) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < CART.long + CART.wide + gap && (outline(c).some((q) => fromCart(o, q.x, q.z) < gap) || outline(o).some((q) => fromCart(c, q.x, q.z) < gap)))) continue;
    if (doors.some((d) => fromCart(c, d.x, d.z) < door) || outline(c).some((q) => offLane(q.x, q.z) < lane) || !clear(c)) continue;
    out.push(c);
  }
  return out;
}
