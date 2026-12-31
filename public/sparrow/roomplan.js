// A shop's room, laid out by trade: what stands where between the shopfront and the back wall. The front's width, its glass
// and its door are the plan's (P87, by way of shopfronts.js), and so is how deep the building goes; what's inside is ours.
//
// The room's own frame: x runs along the front, z runs from the front (0) to the back wall, y is up from the floor, all in
// metres. Pure, no three.js: rooms.js draws it, and tools/sparrow/rooms.test.mjs tests it in Node.

export const CEILING = 3.0, DEEP = 9, SHALLOW = 4, NARROW = 3.4;
// Shallower than SHALLOW it's a starter shop, one counter deep, as long as there's 150 square feet behind the front.
export const STARTER = 150 / 10.7639;
const DOOR_TOP = 2.24;

/** What a shopfront's parts leave open, along the run (0..L): its panes, and its doorway. Null if it has no door. */
export function openingsOf(parts, at) {
  const glass = parts.filter((p) => p.k === "display" && p.tex && p.tex.atlas === "insides").map((p) => ({ x0: p.x - p.sx / 2, x1: p.x + p.sx / 2, y0: p.y - p.sy / 2, y1: p.y + p.sy / 2 }));
  const leaf = parts.find((p) => p.k === "mid" && Math.abs(p.x - at) < 0.05 && Math.abs(p.sy - DOOR_TOP) < 0.05);
  return leaf ? { glass, door: { x0: leaf.x - leaf.sx / 2, x1: leaf.x + leaf.sx / 2, y1: DOOR_TOP, color: leaf.color } } : null;
}

/**
 * The biggest room that fits behind a front `lo`..`hi` along a wall. `clear(along, out, dAlong, dOut, far)`: how far it's
 * clear from a spot behind the wall (`out` below 0 is indoors). -> { lo, hi, deep, starter }, or null if there's no room for one.
 */
export function fitRoom({ lo, hi, door }, clear) {
  const g = 0.12, inset = 0.25, back = Math.min(...[0.04, 0.27, 0.5, 0.73, 0.96].map((f) => clear(lo + (hi - lo) * f, -inset, 0, -1, DEEP + 1) + inset));
  const deep = Math.min(DEEP, back - g), starter = deep < SHALLOW;
  if (starter && (hi - lo) * back < STARTER) return null;
  // Then sideways from the way in, at a few depths: a wall that comes in at an angle narrows it.
  const mid = (door.x0 + door.x1) / 2;
  let a = lo + g, b = hi - g;
  for (const f of [0.08, 0.35, 0.65, 0.97]) {
    a = Math.max(a, mid - clear(mid, -deep * f, -1, 0, mid - lo + 0.5) + g);
    b = Math.min(b, mid + clear(mid, -deep * f, 1, 0, hi - mid + 0.5) - g);
  }
  return b - a >= NARROW && door.x0 > a && door.x1 < b ? { lo: a, hi: b, deep, starter } : null;
}

const pick = (rng, xs) => xs[Math.floor(rng() * xs.length)];
const SPINES = ["#7a2430", "#2f4a3a", "#d9b46a", "#3d4f7a", "#a8643a", "#efe6d2", "#4a2a3a", "#7a8f9a", "#c9873a"];
const FRUIT = ["#c23f2a", "#e0a030", "#6a9a3a", "#d9c04a", "#8a4a8a", "#e2803a"], PETALS = ["#c9484f", "#f0c948", "#f4efe4", "#c96a8a", "#8a5aa8", "#e2803a"];
const CLOTH = ["#3d4f7a", "#7a5a4a", "#c9b48a", "#8a2b1f", "#2f4a3a", "#8c8478", "#5b3a5e"], BRIGHT = ["#d9472f", "#f2b632", "#2f7a8a", "#5a8a3a", "#8a4a8a", "#e8e0cc"];

// What stands on a shelf: { every: metres of shelf to each, put(p, u, y, v, depth, rng) }, `p` placing a shape at u along
// the wall, y up, v out from it.
const GOODS = {
  books: { every: 0.085, put: (p, u, y, v, d, r) => p.box(u, y, v, 0.05 + r() * 0.03, 0.2 + r() * 0.1, d * 0.7, pick(r, SPINES)) },
  bottles: { every: 0.13, put: (p, u, y, v, d, r) => { const c = pick(r, ["#2c4a2e", "#3a1a1e", "#6b7a3a", "#1f2a22", "#c9a45a"]); p.can(u, y, v, 0.042, 0.2, c); p.can(u, y + 0.2, v, 0.016, 0.1, c); } },
  jars: { every: 0.17, put: (p, u, y, v, d, r) => { p.can(u, y, v, 0.062, 0.15, pick(r, ["#b5653a", "#d9b46a", "#7a2430", "#6a7a3a", "#e8dfc8"])); p.can(u, y + 0.15, v, 0.065, 0.025, "#b8913f"); } },
  loaves: { every: 0.24, put: (p, u, y, v, d, r) => p.ball(u, y + 0.07, v, 0.1 + r() * 0.02, pick(r, ["#b8793f", "#c98d4b", "#8f5a2c", "#d9a868"]), 0.68) },
  boxes: { every: 0.27, put: (p, u, y, v, d, r) => p.box(u, y, v, 0.17 + r() * 0.08, 0.14 + r() * 0.17, d * 0.75, pick(r, ["#a8452e", "#2b4a7a", "#c8a23a", "#5b6670", "#e8e0cc", "#3f6b35"])) },
  cups: { every: 0.13, put: (p, u, y, v) => p.can(u, y, v, 0.04, 0.085, "#f4efe4", 0.05) },
  files: { every: 0.1, put: (p, u, y, v, d, r) => p.box(u, y, v, 0.075, 0.29, d * 0.8, pick(r, ["#5b6670", "#8c8478", "#2b4a7a", "#e8e0cc", "#4a3a2a"])) },
  cloth: { every: 0.52, put: (p, u, y, v, d, r) => { for (let k = 0; k < 2 + (r() < 0.5 ? 1 : 0); k++) p.box(u, y + k * 0.085, v, 0.44, 0.08, d * 0.8, pick(r, CLOTH)); } },
  tubes: { every: 0.12, put: (p, u, y, v, d, r) => p.can(u, y, v, 0.032, 0.14 + r() * 0.08, pick(r, ["#f4efe4", "#c96a8a", "#7a8f9a", "#d9c7a0", "#2b2d31"])) },
  toys: { every: 0.3, put: (p, u, y, v, d, r) => (r() < 0.45 ? p.ball(u, y + 0.1, v, 0.1, pick(r, BRIGHT)) : p.box(u, y, v, 0.18, 0.12 + r() * 0.14, 0.18, pick(r, BRIGHT))) },
  pots: { every: 0.34, put: (p, u, y, v, d, r) => { p.can(u, y, v, 0.075, 0.13, "#a8643a", 0.095); p.ball(u, y + 0.24, v, 0.14, pick(r, ["#4f7a43", "#6a8f4f", "#3f6b45"])); } },
};

// Each trade: its walls and floor, what's on the wall facing the counter (`far`), on the back wall, behind the counter
// (`keep`) and on it, what stands in the middle, and what's in the window.
const ROOMS = {
  books: { wall: "#e9dfc8", floor: "boards", far: "books", back: "books", keep: "books", on: "stack", middle: "booktables", window: "books", high: 2.45 },
  coffee: { wall: "#e6dcc6", floor: "tiles", far: "bench", back: "pictures", keep: "cups", on: "espresso", middle: "cafe", window: "pots" },
  bistro: { wall: "#d8c3a0", floor: "boards", far: "banquette", back: "pictures", keep: "bottles", on: "glasses", middle: "bistro", window: "pots", dim: 0.85 },
  bakery: { wall: "#f0e2c8", floor: "tiles", far: "jars", back: "loaves", keep: "loaves", on: "case", middle: "cafe", window: "loaves" },
  greengrocer: { wall: "#e8e6d2", floor: "tiles", far: "crates", back: "jars", keep: "jars", on: "scale", middle: "crates", window: "crates" },
  florist: { wall: "#e6e2d6", floor: "stone", far: "buckets", back: "pots", keep: "pots", on: "paper", middle: "buckets", window: "buckets" },
  wine: { wall: "#dcc9a8", floor: "boards", far: "bottles", back: "bottles", keep: "bottles", on: "glasses", middle: "barrels", window: "bottles", high: 2.3, dim: 0.85 },
  bikes: { wall: "#dfe2df", floor: "stone", far: "bikes", back: "tools", keep: "boxes", on: "till", middle: "stand", window: "bike" },
  hardware: { wall: "#e4dcc4", floor: "boards", far: "boxes", back: "tools", keep: "tubes", on: "till", middle: "gondola", window: "boxes", high: 2.4 },
  records: { wall: "#cfd2c8", floor: "boards", far: "sleeves", back: "sleeves", keep: "sleeves", on: "deck", middle: "bins", window: "sleeves" },
  tailor: { wall: "#e2ddd2", floor: "boards", far: "rail", back: "mirror", keep: "cloth", on: "till", middle: "cutting", window: "rail" },
  hairdresser: { wall: "#ece6da", floor: "tiles", far: "chairs", back: "tubes", keep: "tubes", on: "till", middle: null, window: "pots" },
  accountant: { wall: "#e4e2da", floor: "carpet", far: "files", back: "pictures", keep: "files", on: "papers", middle: "desks", window: "pots" },
  architect: { wall: "#f0eee6", floor: "boards", far: "drawings", back: "drawings", keep: "files", on: "model", middle: "models", window: "model" },
  design: { wall: "#f0eee6", floor: "boards", far: "drawings", back: "files", keep: "books", on: "papers", middle: "desks", window: "pots" },
  school: { wall: "#f2ead2", floor: "carpet", far: "toys", back: "drawings", keep: "toys", on: "stack", middle: "little", window: "toys", high: 1.25 },
};
const PLAIN = { wall: "#e6dfcf", floor: "boards", far: "pictures", back: "pictures", keep: "boxes", on: "till", middle: "cafe", window: "pots" };
export const TRADES = Object.keys(ROOMS);

// A starter shop, one counter deep: what's on its back wall, and what there's a corner for by the window or the wall.
const STARTERS = {
  books: ["books"], coffee: ["cups", "stools"], bistro: ["bottles", "stools"], bakery: ["loaves", "stools"], greengrocer: ["crates"], florist: ["buckets"], wine: ["bottles"], bikes: ["tools", "bike"],
  hardware: ["boxes"], records: ["sleeves"], tailor: ["cloth", "form"], hairdresser: ["tubes", "chair"], accountant: ["files", "seat"], architect: ["drawings", "seat"], design: ["drawings", "seat"], school: ["toys", "little"],
};

/**
 * Lay one out. `wide`, `deep`: the room. `glass`, `door`: the front's openings, in the room's x. `rng`: this shop's own.
 * -> { shapes: [{ s: "box" | "can" | "ball" | "ring", x, y, z, ..., color, solid, glow }], lamps, people: [{ x, y, z, yaw, state }],
 *      perch: { x, y, z, yaw }, wall, floor, dim }. Boxes and cans stand on their y; `solid` ones stop a bird.
 */
export function layRoom({ trade, wide: W, deep: D, glass = [], door, paint = "#5a4632", rng }) {
  const T = ROOMS[trade] || PLAIN, shapes = [], people = [], lamps = [];
  let perch = null;
  // Laid out with the way in on the low side and the counter on the high side, then turned round if it's the other way.
  const turned = (door.x0 + door.x1) / 2 > W / 2, X = (x) => (turned ? W - x : x), way = turned ? W - door.x1 : door.x0, wayTo = turned ? W - door.x0 : door.x1;
  const put = (o) => { shapes.push({ ...o, x: X(o.x) }); };
  const at = {
    box: (x, y, z, sx, sy, sz, color, o) => put({ s: "box", x, y, z, sx, sy, sz, color, ...o }),
    can: (x, y, z, r, h, color, r2 = r, o) => put({ s: "can", x, y, z, r, h, color, r2, ...o }),
    ball: (x, y, z, r, color, sy = 1, o) => put({ s: "ball", x, y, z, r, color, sy, ...o }),
    ring: (x, y, z, r, t, color, across = false) => put({ s: "ring", x, y, z, r, t, color, across }),
  };
  const someone = (x, z, tx, tz, state, y = 0) => people.push({ x: X(x), y, z, yaw: Math.atan2(X(tx) - X(x), tz - z), state });
  /** Placing against a wall: u along it, v out from it. */
  const against = (side) => ({
    box: (u, y, v, su, sy, sv, color, o) => (side === "back" ? at.box(u, y, D - v, su, sy, sv, color, o) : at.box(side === "far" ? v : W - v, y, u, sv, sy, su, color, o)),
    can: (u, y, v, ...a) => (side === "back" ? at.can(u, y, D - v, ...a) : at.can(side === "far" ? v : W - v, y, u, ...a)),
    ball: (u, y, v, ...a) => (side === "back" ? at.ball(u, y, D - v, ...a) : at.ball(side === "far" ? v : W - v, y, u, ...a)),
    ring: (u, y, v, r, t, c) => (side === "back" ? at.ring(u, y, D - v, r, t, c) : at.ring(side === "far" ? v : W - v, y, u, r, t, c, true)),
  });
  const wood = pick(rng, ["#8b6a45", "#6e4b34", "#a57b4c", "#5a3f2a"]), pale = "#d9c7a0", iron = "#2b2d31";

  /** Shelves of `kind` along a wall from u0 to u1, `high` tall. */
  const shelves = (side, u0, u1, kind, high = 2.1, depth = 0.34) => {
    const p = against(side), len = u1 - u0, mid = (u0 + u1) / 2, G = GOODS[kind], low = 0.12, n = Math.max(1, Math.round((high - low) / 0.42)), step = (high - low) / n;
    if (len < 0.5) return;
    p.box(mid, 0, 0.012, len, high, 0.024, wood);
    p.box(mid, 0, depth / 2, len, low, depth, wood);
    const bays = Math.max(1, Math.round(len / 1.1));
    for (let k = 0; k <= bays; k++) p.box(u0 + (len * k) / bays, 0, depth / 2, 0.035, high, depth, wood);
    for (let k = 1; k <= n; k++) p.box(mid, low + k * step - 0.03, depth / 2, len, 0.03, depth, wood);
    for (let k = 0; k < n; k++) for (let u = u0 + 0.09 + G.every / 2; u < u1 - 0.09; u += G.every) if (rng() < 0.92) G.put(p, u, low + k * step + 0.002, depth * 0.55, depth, rng);
    p.box(mid, 0, depth / 2, len, high, depth, null, { solid: true });
  };
  const legs = (x, z, sx, sz, h, c = iron) => { for (const a of [-1, 1]) for (const b of [-1, 1]) at.box(x + a * (sx / 2 - 0.05), 0, z + b * (sz / 2 - 0.05), 0.05, h, 0.05, c); };
  const table = (x, z, sx, sz, h = 0.74, top = wood) => { at.box(x, h - 0.045, z, sx, 0.045, sz, top, { solid: true }); legs(x, z, sx, sz, h - 0.045); };
  const seat = (x, z, dx, dz, c = wood, h = 0.45) => { at.box(x, h - 0.04, z, 0.4, 0.04, 0.4, c); legs(x, z, 0.38, 0.38, h - 0.04, c); at.box(x - dx * 0.19, h, z - dz * 0.19, dx ? 0.04 : 0.4, 0.42, dz ? 0.04 : 0.4, c); at.box(x, 0, z, 0.36, h, 0.36, null, { solid: true }); };
  const tray = (x, y, z, sx, sz, colors, r = 0.045) => { // a crate, heaped
    at.box(x, y, z, sx, 0.16, sz, pale, { solid: true });
    const c = pick(rng, colors), nx = Math.max(2, Math.floor(sx / (r * 2.1))), nz = Math.max(2, Math.floor(sz / (r * 2.1)));
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) at.ball(x + ((i + 0.5) / nx - 0.5) * (sx - 0.05), y + 0.165 + rng() * 0.015, z + ((k + 0.5) / nz - 0.5) * (sz - 0.05), r, c);
  };
  const bucket = (x, y, z) => { const h = 0.24 + rng() * 0.08, c = pick(rng, PETALS); at.can(x, y, z, 0.11, h, "#8f979c", 0.14, { solid: true }); at.ball(x, y + h + 0.05, z, 0.17, "#4f7a43", 0.7); for (let k = 0; k < 7; k++) at.ball(x + Math.cos(k * 0.9) * 0.11, y + h + 0.16 + (k % 2) * 0.06, z + Math.sin(k * 0.9) * 0.11, 0.055, c); };
  const frame = (side, u, y, su, sy, c) => { const p = against(side); p.box(u, y, 0.02, su, sy, 0.03, iron); p.box(u, y + 0.03, 0.035, su - 0.06, sy - 0.06, 0.012, "#f0e9da"); p.box(u, y + sy * 0.3, 0.043, su * 0.5, sy * 0.38, 0.008, c); };
  const bike = (p, u, y, v, c) => { for (const s of [-0.5, 0.5]) p.ring(u + s, y + 0.33, v, 0.32, 0.022, "#1d1f22"); p.box(u - 0.08, y + 0.72, v, 0.72, 0.035, 0.035, c); p.box(u + 0.02, y + 0.3, v, 0.5, 0.035, 0.035, c); p.box(u - 0.2, y + 0.33, v, 0.035, 0.5, 0.035, c); p.box(u + 0.34, y + 0.33, v, 0.035, 0.56, 0.035, c); p.box(u - 0.2, y + 0.84, v, 0.24, 0.05, 0.12, "#4a2f1e"); p.box(u + 0.34, y + 0.88, v, 0.05, 0.03, 0.46, "#1d1f22"); };

  if (D < SHALLOW) { starterShop(); return finish(); }

  // ---- the walls
  const farTo = D - 0.42, farFrom = way < 1.0 ? 1.35 : 0.65, high = T.high || 2.1;
  const far = (kind) => {
    const p = against("far"), len = farTo - farFrom;
    if (GOODS[kind]) return shelves("far", farFrom, farTo, kind, high);
    if (kind === "crates" || kind === "buckets") {
      const n = Math.max(2, Math.floor(len / 0.62));
      for (const [row, y] of [[0, 0.62], [1, 0.36]]) {
        p.box(farFrom + len / 2, 0, 0.22 + row * 0.42, len, y, 0.42, wood, { solid: true });
        for (let k = 0; k < n; k++) { const u = farFrom + ((k + 0.5) * len) / n; if (kind === "crates") tray(0.22 + row * 0.42, y, u, 0.38, len / n - 0.05, FRUIT, 0.05); else bucket(0.22 + row * 0.42, y, u); }
      }
      for (let u = farFrom + 0.5; u < farTo - 0.3; u += 1.5) frame("far", u, 1.65, 0.6, 0.4, pick(rng, FRUIT));
    } else if (kind === "bench" || kind === "banquette") {
      p.box(farFrom + len / 2, 0, 0.24, len, 0.44, 0.44, kind === "bench" ? wood : "#7a2f2a", { solid: true });
      p.box(farFrom + len / 2, 0.44, 0.05, len, 0.5, 0.08, kind === "bench" ? wood : "#7a2f2a");
      const n = Math.max(1, Math.floor(len / 1.5));
      for (let k = 0; k < n; k++) {
        const u = farFrom + ((k + 0.5) * len) / n;
        table(0.82, u, 0.6, 0.6, 0.74, kind === "bench" ? pale : "#f2ece0");
        if (W > 4.4) seat(1.32, u, -1, 0);
        at.can(0.82, 0.74, u + 0.12, 0.035, 0.08, "#f4efe4", 0.045); at.can(0.76, 0.74, u - 0.14, 0.03, 0.12, kind === "bench" ? "#6a8f4f" : "#f7e2a8", 0.02, kind === "bench" ? {} : { glow: 1 });
        frame("far", u, 1.35, 0.55, 0.7, pick(rng, CLOTH));
      }
      someone(0.26, farFrom + (0.5 * len) / n, 1.4, farFrom + (0.5 * len) / n, "sit");
    } else if (kind === "bikes") {
      for (let u = farFrom + 0.9; u < farTo - 0.7; u += 1.75) { bike(p, u, 0.0, 0.3, pick(rng, BRIGHT)); p.box(u, 0, 0.3, 1.5, 0.9, 0.2, null, { solid: true }); bike(p, u, 1.35, 0.27, pick(rng, BRIGHT)); }
    } else if (kind === "sleeves") sleeves("far", farFrom, farTo);
    else if (kind === "rail") {
      p.box(farFrom + len / 2, 1.62, 0.34, len, 0.03, 0.03, "#b8913f"); for (const u of [farFrom + 0.05, farTo - 0.05]) p.box(u, 0, 0.34, 0.03, 1.62, 0.03, "#b8913f");
      for (let u = farFrom + 0.2; u < farTo - 0.15; u += 0.13) { const c = pick(rng, CLOTH), h = 0.75 + rng() * 0.35; p.box(u, 1.56 - h, 0.34, 0.075, h, 0.44, c); }
      p.box(farFrom + len / 2, 0.3, 0.34, len, 1.3, 0.4, null, { solid: true });
    } else if (kind === "chairs") {
      const n = Math.max(1, Math.floor(len / 1.6));
      for (let k = 0; k < n; k++) {
        const u = farFrom + ((k + 0.5) * len) / n;
        p.box(u, 0.95, 0.02, 0.8, 1.15, 0.03, "#b8913f"); p.box(u, 0.99, 0.04, 0.72, 1.07, 0.01, "#c9d6da"); p.box(u, 0.78, 0.17, 1.1, 0.05, 0.32, pale, { solid: true });
        for (let j = 0; j < 4; j++) p.can(u - 0.4 + j * 0.12, 0.83, 0.14, 0.03, 0.14, pick(rng, ["#f4efe4", "#c96a8a", "#7a8f9a"]));
        at.can(1.05, 0, u, 0.22, 0.05, iron); at.can(1.05, 0.05, u, 0.04, 0.36, "#8f979c"); at.box(1.05, 0.41, u, 0.5, 0.1, 0.5, "#1d1f22", { solid: true }); at.box(1.29, 0.5, u, 0.08, 0.5, 0.48, "#1d1f22");
      }
      someone(1.02, farFrom + (0.5 * len) / n, 0, farFrom + (0.5 * len) / n, "sit");
      someone(1.66, farFrom + (0.5 * len) / n + 0.1, 1.0, farFrom + (0.5 * len) / n, "talk");
    } else if (kind === "drawings") for (let u = farFrom + 0.5; u < farTo - 0.3; u += 0.95) frame("far", u, 1.15 + rng() * 0.2, 0.75, 0.95, pick(rng, trade === "school" ? BRIGHT : ["#7a8f9a", "#2b4a7a", "#a8643a"]));
    else for (let u = farFrom + 0.6; u < farTo - 0.4; u += 1.5) frame("far", u, 1.3, 0.8, 0.6, pick(rng, CLOTH));
  };
  /** Tools hung along the back, over a bench. */
  function tools(u0, u1, bench = 0.6) {
    const p = against("back");
    p.box((u0 + u1) / 2, 0.95, 0.02, u1 - u0, 1.3, 0.03, "#c9a872"); for (let u = u0 + 0.15; u < u1 - 0.1; u += 0.2) for (const y of [1.1, 1.62]) { const h = 0.2 + rng() * 0.22; p.box(u, y, 0.05, 0.035, h, 0.025, pick(rng, ["#8a2b1f", "#2b2d31", "#8b6a45"])); p.box(u, y + h, 0.05, 0.05 + rng() * 0.09, 0.06, 0.03, "#8f979c"); }
    if (bench) { p.box((u0 + u1) / 2, 0.82, bench / 2, u1 - u0, 0.06, bench, wood, { solid: true }); for (const u of [u0 + 0.05, u1 - 0.05]) p.box(u, 0, bench / 2, 0.07, 0.82, bench - 0.1, wood); }
  }
  function sleeves(side, u0, u1, y0 = 0.95) {
    const p = against(side);
    for (let y = y0; y < 2.3; y += 0.42) { p.box((u0 + u1) / 2, y - 0.03, 0.05, u1 - u0, 0.02, 0.08, wood); for (let u = u0 + 0.22; u < u1 - 0.15; u += 0.4) { const c = pick(rng, [...BRIGHT, ...SPINES]); p.box(u, y, 0.045, 0.32, 0.32, 0.015, c); p.box(u, y + 0.08, 0.056, 0.16, 0.16, 0.008, pick(rng, [...BRIGHT, "#1d1f22"])); } }
  }
  const backTo = W - 1.45; // clear of the counter's corner
  const back = (kind) => {
    const p = against("back"), u0 = 1.35, u1 = Math.max(u0, backTo);
    // The way through to the back room.
    p.box(0.75, 0, 0.03, 0.96, 2.12, 0.05, wood); p.box(0.75, 0, 0.055, 0.82, 2.04, 0.04, paint); p.ball(1.06, 1.02, 0.1, 0.035, "#b8913f");
    if (GOODS[kind]) return shelves("back", u0, u1, kind, high);
    if (kind === "sleeves") sleeves("back", u0, u1);
    else if (kind === "tools") tools(u0, u1);
    else if (kind === "mirror") { p.box((u0 + u1) / 2, 0.15, 0.03, Math.min(1.3, u1 - u0), 2.1, 0.05, "#b8913f"); p.box((u0 + u1) / 2, 0.22, 0.06, Math.min(1.3, u1 - u0) - 0.12, 1.96, 0.02, "#c9d6da"); }
    else for (let u = u0 + 0.5; u < u1 - 0.2; u += 1.1) frame("back", u, 1.2, 0.8, kind === "drawings" ? 1.0 : 0.65, pick(rng, trade === "school" ? BRIGHT : CLOTH));
  };
  far(T.far); back(T.back);

  // ---- the counter, with its keeper behind it
  const cz0 = Math.min(D - 2.3, Math.max(1.5, D * 0.36)), cz1 = D - 0.95, cx = W - 1.3, cw = 0.6, ch = trade === "school" ? 0.8 : 1.0, cl = cz1 - cz0;
  if (T.keep === "sleeves") sleeves("keep", cz0, cz1, 1.0); else shelves("keep", cz0, cz1, T.keep, 2.1, 0.28);
  at.box(cx, 0, cz0 + cl / 2, cw - 0.08, ch - 0.05, cl - 0.08, paint);
  at.box(cx, ch - 0.05, cz0 + cl / 2, cw, 0.05, cl, pale);
  at.box(cx, 0, cz0 + cl / 2, cw, ch, cl, null, { solid: true });
  for (let k = 0; k < Math.round(cl / 0.7); k++) at.box(cx - cw / 2 + 0.03, 0.12, cz0 + ((k + 0.5) * cl) / Math.round(cl / 0.7), 0.02, ch - 0.3, cl / Math.round(cl / 0.7) - 0.14, "#f0e6d0", {});
  const near = cz0 + 0.35, midZ = cz0 + cl * 0.45, room4 = (z, half) => z + half < cz1 - 0.45; // the far end stays clear: it's where you come in to look round
  const till = (z) => { at.box(cx + 0.05, ch, z, 0.3, 0.14, 0.34, iron); at.box(cx + 0.02, ch + 0.14, z, 0.04, 0.2, 0.28, "#5b6670"); };
  till(near);
  const on = T.on;
  if (on === "espresso") { at.box(cx + 0.06, ch, midZ, 0.42, 0.42, 0.72, "#b9bfc3", { solid: true }); at.box(cx + 0.06, ch + 0.42, midZ, 0.46, 0.04, 0.76, iron); at.box(cx - 0.17, ch + 0.24, midZ, 0.1, 0.06, 0.58, iron); for (let k = 0; k < 8; k++) at.can(cx - 0.04 + (k % 2) * 0.12, ch + 0.46, midZ - 0.28 + Math.floor(k / 2) * 0.17, 0.045, 0.09, "#f4efe4", 0.055); }
  else if (on === "case" || on === "scale") { if (on === "case") { for (let k = 0; k < 3; k++) if (room4(midZ - 0.5 + k * 0.5, 0.22)) tray(cx - 0.02, ch, midZ - 0.5 + k * 0.5, 0.44, 0.44, ["#b8793f", "#c98d4b", "#d9a868"], 0.07); } else { at.box(cx, ch, midZ, 0.3, 0.1, 0.3, "#c3c9cc"); at.can(cx, ch + 0.1, midZ, 0.17, 0.05, "#c3c9cc", 0.2); if (room4(midZ + 0.55, 0.25)) tray(cx, ch, midZ + 0.55, 0.4, 0.5, FRUIT, 0.05); } }
  else if (on === "stack") for (let j = 0; j < 3; j++) for (let k = 0; k < 4; k++) at.box(cx + (rng() - 0.5) * 0.05, ch + k * 0.045, midZ - 0.3 + j * 0.34, 0.24, 0.042, 0.18, pick(rng, SPINES));
  else if (on === "glasses") for (let k = 0; k < 10; k++) { const z = midZ - 0.4 + Math.floor(k / 2) * 0.17, x = cx - 0.05 + (k % 2) * 0.13; at.can(x, ch, z, 0.03, 0.09, "#dfe6e4", 0.008); at.can(x, ch + 0.09, z, 0.03, 0.09, "#dfe6e4", 0.04); }
  else if (on === "paper") { at.can(cx, ch, midZ, 0.05, 0.5, "#c9a872"); at.box(cx, ch, midZ + 0.45, 0.4, 0.02, 0.5, "#e9dfc7"); if (room4(midZ + 0.95, 0.2)) bucket(cx, ch, midZ + 0.95); }
  else if (on === "deck") { at.box(cx, ch, midZ, 0.42, 0.1, 0.46, "#2a2622"); at.can(cx, ch + 0.1, midZ, 0.16, 0.012, "#1d1f22"); at.can(cx, ch + 0.112, midZ, 0.05, 0.004, "#c23f2a"); }
  else if (on === "model") { at.box(cx, ch, midZ, 0.5, 0.03, 0.8, "#e9e4d8"); for (let k = 0; k < 7; k++) at.box(cx - 0.15 + (k % 2) * 0.3, ch + 0.03, midZ - 0.3 + k * 0.1, 0.16, 0.08 + rng() * 0.14, 0.09, "#f6f2e8"); }
  else if (on === "papers") for (let k = 0; k < 3; k++) at.box(cx, ch, midZ - 0.35 + k * 0.4, 0.22, 0.03 + rng() * 0.05, 0.3, "#f4efe4");
  someone(W - 0.68, near + 0.5, cx - 1, near + 0.5, "talk");
  if (people.length < 3) someone(cx - 0.75, near + 0.55, cx, near + 0.5, "talk");

  // ---- the middle, where there's room between the wall and the counter
  const L0 = T.far === "chairs" ? 1.9 : T.far === "bench" || T.far === "banquette" ? 1.6 : T.far === "crates" || T.far === "buckets" ? 0.9 : 0.55, R0 = cx - cw / 2 - 1.0, room = R0 - L0 - 0.75, mx = R0 - Math.min(room, 1.1) / 2;
  const slots = []; for (let z = 2.3; z < D - 1.2; z += 1.75) slots.push(z);
  if (room > 0.5 && T.middle) slots.forEach((z, k) => {
    const s = Math.min(1.1, room);
    switch (T.middle) {
      case "booktables": table(mx, z, s, 0.95, 0.72); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let h = 0; h < 1 + Math.floor(rng() * 4); h++) at.box(mx + (i - 1) * s * 0.3, 0.72 + h * 0.04, z + (j - 1) * 0.29, s * 0.22, 0.037, 0.22, pick(rng, SPINES)); break;
      case "cafe": case "bistro": table(mx, z, 0.66, 0.66, 0.74, T.middle === "bistro" ? "#f2ece0" : pale); seat(mx, z - 0.62, 0, 1); seat(mx, z + 0.62, 0, -1); at.can(mx, 0.74, z, 0.03, 0.12, T.middle === "bistro" ? "#f7e2a8" : "#6a8f4f", 0.02, T.middle === "bistro" ? { glow: 1 } : {}); break;
      case "crates": at.box(mx, 0, z, s, 0.55, 1.15, wood, { solid: true }); for (const a of [-1, 1]) for (const b of [-1, 1]) tray(mx + a * s * 0.25, 0.55, z + b * 0.29, s * 0.47, 0.54, FRUIT, 0.05); break;
      case "buckets": at.box(mx, 0, z, s, 0.4, 0.9, wood, { solid: true }); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) bucket(mx + (i - 1) * s * 0.33, 0.4, z + (j - 1) * 0.31); break;
      case "barrels": at.can(mx, 0, z, 0.3, 0.9, "#6b4526", 0.3, { solid: true }); at.can(mx, 0.2, z, 0.31, 0.05, iron); at.can(mx, 0.65, z, 0.31, 0.05, iron); for (let i = 0; i < 6; i++) GOODS.bottles.put(at, mx + Math.cos(i * 1.05) * 0.17, 0.9, z + Math.sin(i * 1.05) * 0.17, 0.3, rng); break;
      case "stand": if (k === 0) { at.can(mx, 0, z, 0.25, 0.04, iron); at.can(mx, 0.04, z, 0.03, 1.1, "#8f979c"); bike({ ring: (u, y, v, r, tt, c) => at.ring(v, y, u, r, tt, c, true), box: (u, y, v, su, sy, sv, c) => at.box(v, y, u, sv, sy, su, c) }, z, 0.55, mx + 0.1, "#2f7a8a"); at.box(mx, 0, z, 0.3, 1.4, 1.2, null, { solid: true }); } break;
      case "gondola": at.box(mx, 0, z, 0.06, 1.2, 1.4, wood); for (const a of [-1, 1]) for (const y of [0.1, 0.5, 0.9]) { at.box(mx + a * 0.16, y, z, 0.28, 0.025, 1.4, wood); for (let u = -0.56; u < 0.6; u += 0.27) GOODS.boxes.put({ box: (uu, yy, vv, su, sy, sv, c) => at.box(mx + a * 0.16, yy, uu, 0.2, Math.min(sy, 0.28), su, c) }, z + u, y + 0.025, 0, 0.3, rng); } at.box(mx, 0, z, 0.6, 1.2, 1.4, null, { solid: true }); break;
      case "bins": at.box(mx, 0.55, z, s, 0.3, 1.2, wood, { solid: true }); legs(mx, z, s, 1.2, 0.55); for (const a of [-1, 1]) for (let u = -0.52; u < 0.55; u += 0.075) at.box(mx + a * s * 0.24, 0.62, z + u, 0.32, 0.31, 0.02, pick(rng, [...BRIGHT, ...SPINES])); break;
      case "cutting": if (k === 0) { table(mx, z, s, 1.7, 0.92); at.box(mx, 0.92, z - 0.3, s * 0.8, 0.02, 0.8, pick(rng, CLOTH)); at.box(mx + 0.1, 0.94, z + 0.5, 0.5, 0.1, 0.12, pick(rng, CLOTH)); } else { at.can(mx, 0, z, 0.2, 0.03, iron); at.can(mx, 0.03, z, 0.02, 0.75, iron); at.can(mx, 0.78, z, 0.13, 0.35, "#e2d3b8", 0.18, { solid: true }); at.can(mx, 1.13, z, 0.18, 0.22, "#e2d3b8", 0.12); } break;
      case "desks": table(mx, z, s, 0.75); at.box(mx - 0.15, 0.74, z + 0.1, 0.5, 0.34, 0.03, iron); at.box(mx - 0.15, 0.77, z + 0.082, 0.46, 0.28, 0.01, "#a9c7d6", { glow: 0.55 }); at.box(mx + 0.3, 0.74, z - 0.1, 0.2, 0.03, 0.28, "#f4efe4"); seat(mx - 0.1, z - 0.6, 0, 1, iron); break;
      case "models": table(mx, z, s, 1.2, 0.86, pale); at.box(mx, 0.86, z, s * 0.85, 0.03, 1.0, "#e9e4d8"); for (let i = 0; i < 12; i++) at.box(mx + ((i % 3) - 1) * s * 0.26, 0.89, z - 0.36 + Math.floor(i / 3) * 0.24, s * 0.18, 0.06 + rng() * 0.2, 0.15, i % 5 ? "#f6f2e8" : "#a8643a"); break;
      case "little": at.can(mx, 0.46, z, Math.min(0.5, s / 2), 0.04, pick(rng, BRIGHT), Math.min(0.5, s / 2), { solid: true }); at.can(mx, 0, z, 0.05, 0.46, pale); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.6; at.can(mx + Math.cos(a) * 0.72, 0, z + Math.sin(a) * 0.72, 0.14, 0.27, BRIGHT[(i + k) % 5], 0.14, { solid: true }); } for (let i = 0; i < 5; i++) at.box(mx - 0.2 + i * 0.1, 0.5, z + (rng() - 0.5) * 0.3, 0.07, 0.07, 0.07, pick(rng, BRIGHT)); break;
      default:
    }
  });
  if (T.floor !== "tiles" && T.floor !== "stone" && room > 0.5) at.box(mx, 0.004, D * 0.55, Math.min(1.9, room + 0.9), 0.012, D * 0.5, pick(rng, ["#7a3b32", "#3d4f5a", "#7a6a45"]), { rug: true });

  // Where you come in to look round: the back end of the counter, facing the street.
  stand(cx, ch, cz1 - 0.3, W / 2);
  return finish();

  /** Where you come in to look round, up on the counter, facing `tx`, `tz`. */
  function stand(x, y, z, tx, tz = 0) { perch = { x: X(x), y, z }; perch.yaw = Math.atan2(X(tx) - perch.x, tz - perch.z); }

  /** One counter deep: it stands across the end away from the door, the shelves run along the back, and the floor between is yours. */
  function starterShop() {
    const [kind, extra] = STARTERS[trade] || ["boxes"], thin = D < 2.2, sd = thin ? 0.2 : 0.3, cw = 0.5, cx = W - 0.85 - cw / 2, ch = trade === "school" ? 0.8 : 1.0;
    const cz0 = 0.62, cz1 = D < 2.4 ? D - 0.04 : D - 0.66, cl = cz1 - cz0, edge = cx - cw / 2, p = against("back"); // deep enough, and there's a way round it; if not, the top lifts
    const u0 = 0.12, u1 = edge - (D < 2.4 ? 0.3 : 0.6), mid = (u0 + u1) / 2, len = u1 - u0;
    // Behind the counter.
    if (T.keep === "sleeves") sleeves("keep", 0.7, D - 0.1, 1.0); else shelves("keep", 0.7, D - 0.05, T.keep, 2.1, 0.22);
    // Along the back.
    if (GOODS[kind]) shelves("back", u0, u1, kind, T.high || 2.1, sd);
    else if (kind === "crates" || kind === "buckets") {
      const n = Math.max(2, Math.floor(len / 0.62)), deep = thin ? 0.3 : 0.42;
      p.box(mid, 0, deep / 2, len, 0.62, deep, wood, { solid: true });
      for (let k = 0; k < n; k++) { const u = u0 + ((k + 0.5) * len) / n; if (kind === "crates") tray(u, 0.62, D - deep / 2, len / n - 0.05, deep - 0.05, FRUIT, 0.05); else bucket(u, 0.62, D - deep / 2); }
      for (const y of [1.32, 1.74]) { const G = GOODS[kind === "crates" ? "jars" : "pots"]; if (kind === "buckets" && y > 1.5) continue; p.box(mid, y - 0.03, sd / 2, len, 0.03, sd, wood); for (let u = u0 + 0.2; u < u1 - 0.1; u += G.every) if (rng() < 0.9) G.put(p, u, y, sd * 0.55, sd, rng); }
    } else if (kind === "sleeves") sleeves("back", u0, u1);
    else if (kind === "tools") tools(u0, u1, 0);
    else for (let u = u0 + 0.5; u < u1 - 0.3; u += 0.95) frame("back", u, 1.1, 0.75, 0.95, pick(rng, trade === "school" ? BRIGHT : ["#7a8f9a", "#2b4a7a", "#a8643a"]));
    // The counter, with its keeper behind it.
    at.box(cx, 0, cz0 + cl / 2, cw - 0.08, ch - 0.05, cl - 0.06, paint); at.box(cx, ch - 0.05, cz0 + cl / 2, cw, 0.05, cl, pale); at.box(cx, 0, cz0 + cl / 2, cw, ch, cl, null, { solid: true });
    for (let k = 0, n = Math.max(1, Math.round(cl / 0.7)); k < n; k++) at.box(cx - cw / 2 + 0.03, 0.12, cz0 + ((k + 0.5) * cl) / n, 0.02, ch - 0.3, cl / n - 0.14, "#f0e6d0");
    at.box(cx + 0.08, ch, cz0 + 0.2, 0.26, 0.13, 0.28, iron); at.box(cx + 0.05, ch + 0.13, cz0 + 0.2, 0.04, 0.17, 0.24, "#5b6670");
    if (T.on === "espresso" && cl > 1.8) { at.box(cx + 0.05, ch, cz0 + 0.68, 0.38, 0.4, 0.5, "#b9bfc3", { solid: true }); at.box(cx + 0.05, ch + 0.4, cz0 + 0.68, 0.42, 0.04, 0.54, iron); }
    someone(W - 0.52, cz0 + 0.24, cx - 1, cz0 + 0.24, "talk");
    // A corner for something else, on the side of the door away from the counter, or under the window.
    const nook = way - 0.12; // how much wall there is before the door
    if (extra === "stools") for (const q of glass) { const a = turned ? W - q.x1 : q.x0, b = turned ? W - q.x0 : q.x1; if (D < 2.2 || b > edge - 0.1) continue; for (let u = a + 0.35; u < b - 0.2; u += 0.62) { at.can(u, 0, 0.84, 0.15, 0.03, iron); at.can(u, 0.03, 0.84, 0.025, 0.55, iron); at.can(u, 0.58, 0.84, 0.16, 0.05, wood, 0.16, { solid: true }); } }
    else if (extra === "bike" && len > 1.9) bike(p, mid, 0.02, thin ? 0.24 : 0.3, "#2f7a8a");
    else if (extra === "form" && nook > 0.6 && D > 2) { at.can(0.4, 0, D * 0.5, 0.19, 0.03, iron); at.can(0.4, 0.03, D * 0.5, 0.02, 0.75, iron); at.can(0.4, 0.78, D * 0.5, 0.13, 0.35, "#e2d3b8", 0.18, { solid: true }); at.can(0.4, 1.13, D * 0.5, 0.18, 0.22, "#e2d3b8", 0.12); }
    else if (extra === "chair" && nook > 1 && D > 2.4) { at.box(0.6, 0.41, D * 0.5, 0.5, 0.1, 0.5, "#1d1f22", { solid: true }); at.can(0.6, 0.05, D * 0.5, 0.04, 0.36, "#8f979c"); at.can(0.6, 0, D * 0.5, 0.22, 0.05, iron); at.box(0.84, 0.5, D * 0.5, 0.08, 0.5, 0.48, "#1d1f22"); at.box(0.03, 0.95, D * 0.5, 0.03, 1.1, 0.75, "#b8913f"); at.box(0.05, 1.0, D * 0.5, 0.01, 1.0, 0.66, "#c9d6da"); }
    else if (extra === "seat" && nook > 0.9 && D > 2) seat(0.4, D * 0.52, 1, 0);
    else if (extra === "little" && nook > 1.3 && D > 2.4) { at.can(0.75, 0.46, D * 0.5, 0.36, 0.04, pick(rng, BRIGHT), 0.36, { solid: true }); at.can(0.75, 0, D * 0.5, 0.05, 0.46, pale); for (const a of [0.6, 2.7, 4.7]) at.can(0.75 + Math.cos(a) * 0.52, 0, D * 0.5 + Math.sin(a) * 0.52, 0.13, 0.27, pick(rng, BRIGHT), 0.13); }
    if (nook > 0.5 && extra !== "chair") for (let z = 1.45; z < D - sd - 0.35; z += 0.9) frame("far", z, 1.3, 0.55, 0.7, pick(rng, CLOTH));
    // Somebody looking along the shelves, if there's room to get by.
    if (D > 2.5) { const x = Math.max(u0 + 0.5, Math.min(way - 0.35, u1 - 1.6)), z = D - sd - 0.42; if (!shapes.some((q) => q.solid && Math.abs(q.x - X(x)) < (q.sx || q.r * 2) / 2 + 0.2 && Math.abs(q.z - z) < (q.sz || q.r * 2) / 2 + 0.2 && q.y < 1)) someone(x, z, x + 0.2, D, "talk"); }
    // Halfway along the counter, or it's all back wall behind you, and looking down the room past the door.
    stand(cx, ch, Math.max(cz0 + 0.55, Math.min(cz1 - 0.26, T.on === "espresso" && cl > 1.8 ? 9 : D * 0.6)), (way + wayTo) / 2, D * 0.25);
  }

  /** The window, the door and the lamps, which every shop has. */
  function finish() {
    // ---- the window: a ledge behind each pane, with what they sell on it
    for (const q of glass) {
      const a = turned ? W - q.x1 : q.x0, b = turned ? W - q.x0 : q.x1, w = b - a - 0.06, m = (a + b) / 2;
      if (w < 0.5 || q.y0 < 0.3 || (m > way - 0.3 && m < wayTo + 0.3)) continue; // a sidelight by the door
      const top = Math.max(0.3, q.y0 - 0.06);
      at.box(m, 0, 0.36, w, top, 0.44, wood, { solid: true });
      const p = { box: (u, y, v, su, sy, sv, c) => at.box(u, y, 0.36, su, sy, Math.min(0.3, sv), c), can: (u, y, v, ...r) => at.can(u, y, 0.36, ...r), ball: (u, y, v, ...r) => at.ball(u, y, 0.36, ...r) };
      const kind = T.window;
      if (GOODS[kind]) { for (let u = a + 0.15; u < b - 0.1; u += GOODS[kind].every * (kind === "books" ? 1.1 : 1.35)) if (rng() < 0.85) GOODS[kind].put(p, u, top, 0, 0.34, rng); }
      else if (T.window === "crates") for (let u = a + 0.32; u < b - 0.2; u += 0.62) tray(u, top, 0.36, 0.56, 0.4, FRUIT, 0.05);
      else if (T.window === "buckets") for (let u = a + 0.25; u < b - 0.15; u += 0.42) bucket(u, top, 0.36);
      else if (T.window === "sleeves") for (let u = a + 0.25; u < b - 0.2; u += 0.45) { at.box(u, top, 0.36, 0.32, 0.32, 0.02, pick(rng, BRIGHT)); at.box(u, top + 0.09, 0.34, 0.15, 0.15, 0.02, "#1d1f22"); }
      else if (T.window === "model") for (let u = a + 0.25; u < b - 0.2; u += 0.3) at.box(u, top, 0.36, 0.2, 0.1 + rng() * 0.3, 0.2, "#f6f2e8");
      else if (T.window === "rail") { at.can(m, top, 0.36, 0.13, 0.4, pick(rng, CLOTH), 0.19); at.can(m, top + 0.4, 0.36, 0.19, 0.24, pick(rng, CLOTH), 0.13); }
      else if (T.window === "bike" && w > 1.5) bike({ ring: (u, y, v, r, tt, c) => at.ring(u, y, 0.36, r, tt, c), box: (u, y, v, su, sy, sv, c) => at.box(u, y, 0.36, su, sy, sv, c) }, m, top, 0, "#c23f2a");
    }
    // The door, standing open against the wall beside it.
    at.box(way > 0.62 ? way - 0.03 : wayTo + 0.03, 0.01, 0.12 + (wayTo - way) / 2, 0.05, DOOR_TOP - 0.04, wayTo - way - 0.02, door.color || paint);

    // ---- the lamps
    const small = D < SHALLOW, n = Math.max(2, Math.round((small ? W : D) / 2.6)), shade = pick(rng, [iron, "#2f4a3a", "#b8913f", "#8a2b1f"]);
    for (let k = 0; k < n; k++) {
      const z = small ? D * 0.5 : ((k + 0.5) * D) / n, x = small ? ((k + 0.5) * W) / n : W * 0.46; // down the room, whichever way it's long
      at.box(x, 2.34, z, 0.015, CEILING - 2.34, 0.015, iron); at.can(x, 2.16, z, 0.2, 0.18, shade, 0.05); at.ball(x, 2.16, z, 0.065, "#ffe9bd", 1, { glow: 1.2 });
      lamps.push([X(x), 2.1, z]);
    }
    return { shapes, lamps, people: people.slice(0, 3), perch, wall: T.wall, floor: T.floor, dim: T.dim || 1, trade };
  }
}
