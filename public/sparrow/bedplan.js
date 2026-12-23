// Where the green streets' planting goes, worked out without three.js so that tools/sparrow/beds.test.mjs can test it
// in Node. beds.js draws it.
//
// P51 lays a green street in grass and stone. Along nearly all of it the plan leaves about two metres of meadow between
// the lane's edge and whatever stands beside it, and that's where the beds go, so the whole width of the lane stays
// clear. The rules are ours:
//   - on the open side a bed runs along the lane's edge, five to nine metres of it, then a gap to step through to the green;
//   - on a wall's side it keeps to the foot of the wall, and off every shop front and door;
//   - sun or shade picks the plants, and no bed leads with the plant the last one led with.
// The plants are natives from the "Streetside Places" and shade lists of "Native Plants for Southeast Virginia, including
// Hampton Roads" (Plant Virginia Natives, 2nd ed.), and what each does in November is from its entry there. The sizes
// are the guide's low end, kept low enough to see over.
import { stretches, along, lengthOf } from "./streetplan.js";

// form: how beds.js draws it. h, w: metres. The colors are ours.
export const PLANTS = {
  "Inkberry": { form: "mound", h: [0.75, 1.05], w: 1.0, color: "#35502f", berry: "#17151c", line: "Evergreen, with black berries all winter. It's native to wet ground, and stands in for boxwood." },
  "Wax myrtle": { form: "mound", h: [1.1, 1.5], w: 1.2, color: "#596f40", berry: "#9fb0bf", line: "Evergreen, and the yellow-rumped warbler's favorite. Crush a leaf and it smells good." },
  "Virginia sweetspire": { form: "mound", h: [0.7, 0.95], w: 1.0, color: "#8b3036", line: "Its leaves go red to purple, and hold on well into the winter." },
  "Sweet pepperbush": { form: "mound", h: [0.9, 1.2], w: 0.95, color: "#c39a35", line: "Its leaves turn yellow. In July and August its flowers bring in the hummingbirds." },
  "Winterberry": { form: "twigs", h: [1.1, 1.5], w: 1.1, color: "#5b4b41", berry: "#cf2a21", line: "A holly that drops its leaves, so its red berries show. Cedar waxwings eat them." },
  "American beautyberry": { form: "twigs", h: [0.9, 1.2], w: 1.2, color: "#7d6a4a", berry: "#9a3f9c", line: "Its purple berries stay on after the leaves drop, from September to March." },
  "Switchgrass": { form: "grass", h: [1.1, 1.5], w: 0.9, color: "#d0ad58", line: "It turns bright yellow in fall. Goldfinches eat the seed." },
  "Little bluestem": { form: "grass", h: [0.55, 0.8], w: 0.6, color: "#a8593a", line: "Blue-green in summer, mahogany red now. Its fuzzy white seeds feed birds in winter." },
  "Christmas fern": { form: "fern", h: [0.4, 0.55], w: 0.8, color: "#44693a", line: "Evergreen, and glad of the shade." },
};
export const SUN = { tall: ["Switchgrass", "Winterberry", "Wax myrtle", "American beautyberry", "Sweet pepperbush"], low: ["Little bluestem", "Inkberry"] };
export const SHADE = { tall: ["Inkberry", "Virginia sweetspire", "Sweet pepperbush"], low: ["Christmas fern"] };
const WALL = { sun: ["Little bluestem", "Inkberry", "Virginia sweetspire"], shade: ["Christmas fern", "Inkberry"] }; // under the windows

const SOFT = /^(meadow|park|common)$/;
const LANE_CLEAR = 0.15, DEEP = 1.3, WALL_DEEP = 0.8, GAP = 2.2, SHORT = 2.4;

export const rngOf = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** The next kind from `list`, not the `last` one, and least used so far first (ties by chance). */
export function nextKind(list, last, used, rnd) {
  const open = list.filter((k) => k !== last || list.length === 1).map((k) => [(used.get(k) || 0) + rnd() * 1.5, k]).sort((a, b) => a[0] - b[0]);
  used.set(open[0][1], (used.get(open[0][1]) || 0) + 1);
  return open[0][1];
}

/** Runs of true in `ok`, as [from, to) index pairs. */
export function runs(ok) {
  const out = [];
  for (let i = 0, from = -1; i <= ok.length; i++) {
    if (ok[i] && from < 0) from = i;
    if (!ok[i] && from >= 0) { out.push([from, i]); from = -1; }
  }
  return out;
}

/** A run `len` metres long as beds with gaps between: [[from, to], ...]. Never shorter than SHORT, never a gap at the end. */
export function split(len, rnd) {
  if (len < SHORT) return [];
  const out = [];
  for (let at = 0; at < len;) {
    let to = at + 5 + 4 * rnd();
    if (len - to < SHORT + GAP) to = len - at > 11 ? (at + len - GAP) / 2 : len; // what's left is too short for a bed of its own
    out.push([at, to]);
    at = to + GAP;
  }
  return out;
}

/**
 * The beds along every street laid in grass. `look(x, z)`: what's underfoot there, { y, kind }, or null under a building.
 * `trunks`: [{ x, z }]. Gives [{ street, wall (or -1), shade, kinds, x, y, z, len, plants: [{ kind, x, y, z, h, w, yaw, tone }] }].
 */
export function planBeds(rows, detail, look, { trunks = [], step = 1, seed = 5151 } = {}) {
  const rnd = rngOf(seed), beds = [], used = new Map(), green = stretches(rows).filter((s) => s.mode === 2);
  if (!green.length) return beds;
  const cells = new Map(), at = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const t of trunks) { const k = at(t.x, t.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
  const byTrunk = (x, z, r) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of cells.get(at(x + i * 4, z + j * 4)) || []) if (Math.hypot(t.x - x, t.z - z) < r) return true;
    return false;
  };
  const soft = (x, z) => { const g = look(x, z); return g && SOFT.test(g.kind) ? g : null; };
  const size = (kind) => { const P = PLANTS[kind]; return { h: P.h[0] + (P.h[1] - P.h[0]) * rnd(), w: P.w * (0.88 + 0.24 * rnd()), yaw: rnd() * 6.283, tone: rnd() }; };

  // The open side, along the lane's edge.
  rows.forEach(([, , surface, width, p], street) => {
    if (surface !== "grass_pavers") return;
    const n = Math.floor(lengthOf(p) / step), half = width / 2;
    for (const side of [-1, 1]) {
      const spots = Array.from({ length: n }, (_, i) => {
        const a = along(p, (i + 0.5) * step), nx = -a.dz * side, nz = a.dx * side, q = (o) => [a.x + nx * (half + o), a.z + nz * (half + o)];
        const g = soft(...q(DEEP + LANE_CLEAR));
        if (!g || !soft(...q(LANE_CLEAR + 0.1)) || !look(...q(2.7))) return null; // a wall close behind has the other kind of bed
        return { ...a, nx, nz, y: g.y };
      });
      let last = null;
      for (const [from, to] of runs(spots.map(Boolean))) for (const [b0, b1] of split((to - from) * step, rnd)) {
        const mid = spots[Math.min(to - 1, from + Math.floor((b0 + b1) / 2 / step))];
        // In shade where a wall across the lane stands to the south (z runs south).
        const across = mid.nz < -0.35 && !look(mid.x - mid.nx * (half + 2.7), mid.z - mid.nz * (half + 2.7)), pick = across ? SHADE : SUN;
        const tall = (last = nextKind(pick.tall, last, used, rnd)), low = nextKind(pick.low.filter((k) => k !== tall), null, used, rnd);
        const bed = { street, wall: -1, shade: across, kinds: [tall, low], x: mid.x + mid.nx * (half + 0.8), z: mid.z + mid.nz * (half + 0.8), y: mid.y, len: b1 - b0, plants: [] };
        for (const [kind, off] of [[tall, 0.95], [low, 0.4]]) {
          for (let d = b0 + 0.3; d < b1 - 0.2;) {
            const s = size(kind), i = Math.min(to - 1, from + Math.floor(d / step)), g = spots[i], f = d + from * step - (i + 0.5) * step, o = half + LANE_CLEAR + off + (rnd() - 0.5) * 0.2;
            const x = g.x + g.dx * f + g.nx * o, z = g.z + g.dz * f + g.nz * o;
            if (!byTrunk(x, z, 0.45 + s.w * 0.35)) bed.plants.push({ kind, x, y: g.y, z, ...s });
            d += s.w * 0.82;
          }
        }
        if (bed.plants.length > 2) beds.push(bed);
      }
    }
  });

  // The foot of the walls.
  const W = detail.walls, O = detail.openings, busy = new Map();
  const take = (w, a, b) => { if (!busy.has(w)) busy.set(w, []); busy.get(w).push([a, b]); };
  for (const s of detail.shops) take(s[0], s[1] - 0.4, s[2] + 0.4);
  for (let i = 0; i < detail.nOpenings; i++) {
    const o = i * 6, a = O[o + 2] / 100, half = O[o + 4] / 200;
    if (O[o + 1] & 3 && O[o + 3] < 40) take(O[o], a - half - 0.7, a + half + 0.7); // a door, at the ground
  }
  const blocked = (w, a, b) => (busy.get(w) || []).some(([lo, hi]) => b > lo && a < hi);
  const near = new Map();
  green.forEach((s) => { for (let d = 0; d <= s.len; d += 4) { const x = s.ax + s.dx * d, z = s.az + s.dz * d; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = `${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`; if (!near.has(k)) near.set(k, new Set()); near.get(k).add(s); } } });
  const toLane = (x, z) => { // how far off the nearest green street's edge, and which
    let best = Infinity, street = -1;
    for (const s of near.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`) || []) {
      const t = Math.min(s.len, Math.max(0, (x - s.ax) * s.dx + (z - s.az) * s.dz)), d = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) - s.half;
      if (d < best) { best = d; street = s.street; }
    }
    return [best, street];
  };
  let last = null;
  for (let w = 0; w < detail.nWalls; w++) {
    const [ax, az, dx, dz, nx, nz, len, flags] = W.subarray(w * 9, w * 9 + 8);
    if (!(flags & 1) || len < SHORT) continue;
    const n = Math.floor(len / step), shade = nz < -0.35, streets = [];
    const spots = Array.from({ length: n }, (_, i) => {
      const a = (i + 0.5) * step, x = ax + dx * a, z = az + dz * a;
      if (blocked(w, a - step / 2, a + step / 2)) return null;
      const [d, street] = toLane(x + nx * WALL_DEEP, z + nz * WALL_DEEP);
      if (d < LANE_CLEAR || d > 3) return null;
      const g = soft(x + nx * 0.65, z + nz * 0.65);
      if (!g || !soft(x + nx * 0.2, z + nz * 0.2)) return null;
      streets[i] = street;
      return g;
    });
    for (const [from, to] of runs(spots.map(Boolean))) {
      if ((to - from) * step < SHORT - 0.4) continue;
      const kind = (last = nextKind(shade ? WALL.shade : WALL.sun, last, used, rnd)), mid = (from + (to - from) / 2) * step;
      const bed = { street: streets[from], wall: w, shade, kinds: [kind], x: ax + dx * mid + nx * 0.45, z: az + dz * mid + nz * 0.45, y: spots[from].y, len: (to - from) * step, plants: [] };
      for (let a = from * step + 0.35; a < to * step - 0.25;) {
        const s = size(kind), o = 0.42 + (rnd() - 0.5) * 0.12, x = ax + dx * a + nx * o, z = az + dz * a + nz * o;
        s.h = Math.min(s.h, 0.85); s.w = Math.min(s.w, 0.85);
        if (!byTrunk(x, z, 0.6)) bed.plants.push({ kind, x, y: spots[Math.min(to - 1, Math.floor(a / step))].y, z, ...s });
        a += s.w * 0.85;
      }
      if (bed.plants.length > 1) beds.push(bed);
    }
  }
  return beds;
}
