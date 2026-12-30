// Shops on wheels: carts the size Norfolk allows, that sell in one square for a while, then roll down the smooth paths to
// another and set up again. Not data: how many, what they sell and where they stop are ours. The squares, and the network
// they roll on, are the plan's (streetplan.js, which also says where one may stand).
import * as THREE from "three";
import { box, wheel, tint, all } from "./wheels.js";
import { CART, byCart } from "./streetplan.js";

const W = CART.wide, L = CART.long, TOP = 0.98, EAVES = 2.0, RIDGE = 2.2;
const ball = (r, x, y, z, color, sy = 1) => tint(new THREE.SphereGeometry(r, 8, 6).scale(1, sy, 1).translate(x, y, z), color);
const can = (r, h, x, y, z, color, r2 = r) => tint(new THREE.CylinderGeometry(r2, r, h, 12).translate(x, y + h / 2, z), color);
const grid = (nx, nz, x0, z0, dx, dz, f) => Array.from({ length: nx * nz }, (_, k) => f(x0 + (k % nx) * dx, z0 + Math.floor(k / nx) * dz, k)).flat();
const of = (list, k) => list[k % list.length];

// What's on the counter: x across it (the customer's side is +x), z along it.
const GOODS = {
  coffee: () => [box(0.42, 0.4, 0.62, -0.1, TOP + 0.2, 0.42, "#b9bfc3"), box(0.46, 0.05, 0.66, -0.1, TOP + 0.43, 0.42, "#2b2d31"), box(0.1, 0.06, 0.5, 0.15, TOP + 0.26, 0.42, "#2b2d31"),
    ...grid(2, 3, -0.2, 0.26, 0.17, 0.16, (x, z) => [can(0.05, 0.1, x, TOP + 0.455, z, "#f4efe4", 0.06)]), can(0.05, 0.42, 0.22, TOP, -0.18, "#f4efe4"), can(0.05, 0.34, 0.22, TOP, -0.33, "#f4efe4"),
    can(0.09, 0.26, -0.25, TOP, -0.3, "#6e4b3a"), can(0.09, 0.26, -0.25, TOP, -0.55, "#8a2b1f"), box(0.34, 0.12, 0.34, 0.12, TOP + 0.06, -0.68, "#8b5a2b"), ...grid(2, 2, 0.04, -0.76, 0.16, 0.16, (x, z) => [ball(0.07, x, TOP + 0.15, z, "#c98d4b", 0.7)])],
  flowers: () => grid(3, 5, -0.34, -0.8, 0.34, 0.4, (x, z, k) => { const c = of(["#c9484f", "#f0c948", "#f4efe4", "#c96a8a", "#8a5aa8", "#e2803a"], k * 5 + 1), h = 0.2 + (x < 0 ? 0.16 : 0);
    return [can(0.11, h, x, TOP, z, "#8f979c", 0.14), ball(0.17, x, TOP + h + 0.05, z, "#4f7a43", 0.7), ...[0, 1, 2, 3, 4, 5].map((i) => ball(0.065, x + Math.cos(i * 1.05) * 0.1, TOP + h + 0.17 + (i % 2) * 0.05, z + Math.sin(i * 1.05) * 0.1, c))]; }),
  peanuts: () => [can(0.24, 0.42, -0.12, TOP, 0.5, "#a8452e"), can(0.26, 0.05, -0.12, TOP + 0.42, 0.5, "#c9a24a"), can(0.06, 0.2, -0.12, TOP + 0.47, 0.5, "#8f979c"), box(0.6, 0.16, 0.6, 0.12, TOP + 0.08, -0.12, "#8b5a2b"),
    ...grid(5, 5, -0.1, -0.34, 0.11, 0.11, (x, z, k) => [ball(0.06, x, TOP + 0.17 + (k % 3) * 0.015, z, of(["#c99a5b", "#b98848", "#d2a869"], k), 0.75)]), ...grid(2, 4, 0.12, -0.92, 0.2, 0.13, (x, z) => [box(0.12, 0.24, 0.09, x, TOP + 0.12, z, "#efe6d2"), box(0.1, 0.04, 0.07, x, TOP + 0.25, z, "#c99a5b")])],
  soup: () => [...[0.55, 0.02].flatMap((z, k) => [can(0.23, 0.36, -0.08, TOP, z, "#c3c9cc"), can(0.24, 0.03, -0.08, TOP + 0.36, z, "#8f979c"), ball(0.035, -0.08, TOP + 0.41, z, "#1d1f22"), can(0.03, 0.02, 0.2, TOP, z, k ? "#8a2b1f" : "#3f6b35")]),
    ...grid(2, 2, 0.02, -0.75, 0.24, 0.22, (x, z) => [can(0.07, 0.16, x, TOP, z, "#f4efe4", 0.09)]), box(0.3, 0.1, 0.24, -0.28, TOP + 0.05, -0.62, "#c98d4b")],
  bread: () => grid(2, 3, -0.24, -0.62, 0.5, 0.62, (x, z, k) => [box(0.44, 0.12, 0.54, x, TOP + 0.06, z, "#a57b4c"), ...grid(2, 3, x - 0.1, z - 0.17, 0.2, 0.17, (a, b) => [ball(k % 2 ? 0.1 : 0.09, a, TOP + 0.16, b, of(["#b9732f", "#d19a55", "#8f5524"], k), 0.75)])]),
  books: () => [0.3, 0.02, -0.26].flatMap((x, row) => Array.from({ length: 30 }, (_, k) => box(0.19, 0.2 + ((k * 7 + row * 3) % 5) * 0.022, 0.052, x, TOP + 0.13 + row * 0.1, -0.9 + k * 0.062, of(["#6b2430", "#2f4a3a", "#efe6d2", "#1f3a5a", "#c8a23a", "#8a4a36", "#3b2a3f"], k * 3 + row))).concat(row ? [box(0.24, row * 0.1, 1.9, x, TOP + row * 0.05, 0, "#6e4b3a")] : [])),
  repairs: () => [can(0.03, 0.4, -0.1, TOP, 0.55, "#8f979c"), tint(new THREE.TorusGeometry(0.29, 0.02, 6, 20).rotateY(Math.PI / 2).translate(-0.1, TOP + 0.5, 0.55), "#1d1f22"), ...[0, 1, 2, 3].map((k) => tint(new THREE.CylinderGeometry(0.004, 0.004, 0.56, 4).rotateX((k * Math.PI) / 4).translate(-0.1, TOP + 0.5, 0.55), "#c3c9cc")),
    box(0.3, 0.2, 0.46, 0.14, TOP + 0.1, -0.1, "#b23a2e"), box(0.04, 0.05, 0.3, 0.14, TOP + 0.23, -0.1, "#1d1f22"), box(0.16, 0.18, 0.2, -0.2, TOP + 0.09, -0.62, "#2b4a7a"), ...grid(1, 5, 0.3, -0.88, 1, 0.1, (x, z, k) => [box(0.24, 0.02, 0.03, x - 0.1, TOP + 0.01, z, k % 2 ? "#8f979c" : "#c8a23a")])],
  fruit: () => grid(2, 4, -0.27, -0.75, 0.52, 0.5, (x, z, k) => [box(0.47, 0.14 + (x < 0 ? 0.14 : 0), 0.45, x, TOP + 0.07 + (x < 0 ? 0.07 : 0), z, "#a57b4c"), ...grid(3, 3, x - 0.14, z - 0.14, 0.14, 0.14, (a, b, i) => [ball(0.075, a, TOP + 0.18 + (x < 0 ? 0.14 : 0), b, of([["#d9772f"], ["#8a2b1f", "#b23a2e"], ["#6b8a3a"], ["#e2c04a"], ["#b23a2e"], ["#7a3b5e"], ["#d9772f"], ["#8fa84a"]][k], i))])]),
};
/** What each sells: its sign, its paint and awning, and how the walk names it. `food`: it's a food stand too (P93). */
export const TRADES = [
  { id: "coffee", sign: "COFFEE", noun: "coffee cart", food: true, paint: "#2f4a3a", stripe: "#2f4a3a" },
  { id: "flowers", sign: "FLOWERS", noun: "flower cart", food: false, paint: "#7a4a6b", stripe: "#c96a8a" },
  { id: "peanuts", sign: "HOT PEANUTS", noun: "peanut cart", food: true, paint: "#a8452e", stripe: "#b8472e" },
  { id: "books", sign: "BOOKS", noun: "book cart", food: false, paint: "#1f3a5a", stripe: "#1f3a5a" },
  { id: "bread", sign: "BREAD", noun: "bread cart", food: true, paint: "#a0622d", stripe: "#c9a46a" },
  { id: "repairs", sign: "REPAIRS", noun: "repair cart", food: false, paint: "#2b2d31", stripe: "#c8a23a" },
  { id: "soup", sign: "SOUP", noun: "soup cart", food: true, paint: "#8a2b1f", stripe: "#8a2b1f" },
  { id: "fruit", sign: "FRUIT", noun: "fruit cart", food: true, paint: "#3f6b35", stripe: "#3f6b35" },
];

/** A cart, long along z, its counter looking out along +x, pushed from -z. All of it within CART. */
function geometry(t) {
  const wood = "#a57b4c", steel = "#8f979c", slope = Math.atan2(RIDGE - EAVES, W / 2), n = 9, step = L / n;
  return all([
    ...[-1, 1].flatMap((s) => [wheel(0.36, 0.045, s * (W / 2 - 0.03), 0.36, -0.12, "#2b2118"), wheel(0.3, 0.05, s * (W / 2 - 0.03), 0.36, -0.12, "#c8a23a"), wheel(0.06, 0.06, s * (W / 2 - 0.03), 0.36, -0.12, "#2b2118"), wheel(0.1, 0.05, s * 0.36, 0.1, 0.84),
      box(0.05, 0.05, 0.42, s * 0.4, 0.9, -L / 2 + 0.21, wood), box(0.02, 0.36, 1.5, s * (W / 2 - 0.115), 0.68, 0.08, "#f0e6d0"), box(0.03, 0.29, 1.43, s * (W / 2 - 0.115), 0.68, 0.08, t.paint),
      ...[-0.66, 0.96].map((z) => box(0.045, EAVES - TOP, 0.045, s * (W / 2 - 0.09), (EAVES + TOP) / 2, z, wood))]),
    box(0.86, 0.05, 0.05, 0, 0.9, -L / 2 + 0.025, wood), box(W - 0.26, 0.5, 1.72, 0, 0.67, 0.16, t.paint), box(W - 0.06, 0.06, 1.86, 0, TOP - 0.03, 0.13, wood), box(0.05, 0.3, 0.9, 0, 0.32, 0.3, steel),
    // The awning: two slopes in stripes, a scalloped edge, and closed ends.
    ...Array.from({ length: n }, (_, k) => { const z = -L / 2 + (k + 0.5) * step, c = k % 2 ? "#f4ecd8" : t.stripe; return [-1, 1].flatMap((s) => [
      tint(new THREE.BoxGeometry(W / 2 / Math.cos(slope), 0.025, step).rotateZ(-s * slope).translate((s * W) / 4, (EAVES + RIDGE) / 2, z), c), box(0.015, 0.06, step, s * (W / 2 - 0.01), EAVES - 0.03, z, c), tint(new THREE.CylinderGeometry(step / 2, step / 2, 0.015, 12).rotateZ(Math.PI / 2).scale(1, 0.5, 1).translate(s * (W / 2 - 0.01), EAVES - 0.06, z), c)]); }).flat(),
    ...GOODS[t.id](),
  ]);
}

/** Every trade's sign, lettered once: { texture, rect(k) -> [v0, v1] }. */
function signs() {
  const c = document.createElement("canvas"), h = 72;
  c.width = 512; c.height = h * TRADES.length;
  const g = c.getContext("2d");
  g.textAlign = "center"; g.textBaseline = "middle";
  TRADES.forEach((t, k) => {
    g.fillStyle = t.paint; g.fillRect(0, k * h, 512, h);
    g.strokeStyle = "#f0e6d0"; g.lineWidth = 3; g.strokeRect(6, k * h + 6, 500, h - 12);
    g.fillStyle = "#f6efe0"; g.font = "700 46px Georgia, 'Times New Roman', serif"; g.letterSpacing = "6px";
    g.fillText(t.sign, 259, k * h + h / 2 + 2);
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return { texture, rect: (k) => [1 - (k + 1) / TRADES.length, 1 - k / TRADES.length] };
}
function signGeometry([v0, v1]) {
  const one = (s) => { const g = new THREE.PlaneGeometry(1.56, 0.22).rotateY((s * Math.PI) / 2).translate(s * (W / 2 - 0.06), EAVES - 0.235, 0.15), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) > 0.5 ? v1 : v0); return g; };
  return all([one(1), one(-1)]);
}

const PACE = 1.05, HANDS = 1.5; // m/s pushing a cart; how far behind its middle whoever pushes it walks
/** Where the keeper is, in the cart's own frame, as they go from pushing it (u = 0) round to the counter (u = 1): { x, z, yaw (to the cart's) }. */
const KEEP = [[0, -HANDS], [-1.02, -HANDS + 0.1], [-1.02, 0.1]];
function keepAt(u) {
  const a = Math.hypot(KEEP[1][0] - KEEP[0][0], KEEP[1][1] - KEEP[0][1]), b = KEEP[2][1] - KEEP[1][1], d = u * (a + b);
  const [p, q, f] = d < a ? [KEEP[0], KEEP[1], d / a] : [KEEP[1], KEEP[2], (d - a) / b];
  return { x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f };
}
const KEEP_M = 2.5;
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * `spots`: the pitches, [{ x, z, yaw, square }] (streetplan.js pitches). `way(a, b)`: the smooth way from one to another as
 * [{ x, z }, ...], or null. `busy(pitch)`: whether someone's standing there just now. `settled(shop)`: called when one has set up. `y`: the squares' height.
 * Each shop is { trade, x, z, yaw, open, keeper, stands, roofY, onRoof(pos), delta, el }: people.js walks its keeper and
 * sends it customers, who stand at its `stands` while it's `open`.
 */
export function buildShops(scene, spots, { count = 10, y = 0.3, way, busy = () => false, settled = () => {}, rng = Math.random, stay = [300, 600] } = {}) {
  if (!spots.length) return null;
  const body = new THREE.MeshLambertMaterial({ vertexColors: true }), lettering = signs(), sign = new THREE.MeshLambertMaterial({ map: lettering.texture });
  const free = spots.map((s) => ({ ...s, by: null })), shops = [], up = new THREE.Vector3(0, 1, 0), local = new THREE.Vector3(), was = new THREE.Vector3();
  const inUse = (square) => shops.some((s) => s.pitch && s.pitch.square === square);
  const list = free.slice().sort(() => rng() - 0.5);
  for (let k = 0; k < count; k++) {
    // One to a square while there are squares to go round.
    const pitch = list.find((q) => !q.by && !inUse(q.square)) || list.find((q) => !q.by);
    if (!pitch) break;
    const trade = TRADES[k % TRADES.length], mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(geometry(trade), body), new THREE.Mesh(signGeometry(lettering.rect(k % TRADES.length)), sign));
    scene.add(mesh);
    const s = { trade, mesh, pitch, x: pitch.x, z: pitch.z, px: pitch.x, pz: pitch.z, side: 0, yaw: pitch.yaw, open: true, state: "open", timer: 20 + stay[1] * rng(), u: 1, speed: 0, held: 0, d: 0, path: null, next: null, roofY: y + RIDGE, delta: new THREE.Vector3(), keeper: { x: 0, y, z: 0, yaw: 0, state: "talk" } };
    pitch.by = s;
    s.keeper.shop = s;
    s.stands = [0, 0.72, -0.72].map((z) => ({ along: z, x: 0, y, z: 0, yaw: 0, taken: null, shop: s }));
    s.onRoof = (p) => {
      local.copy(p).sub(mesh.position).applyAxisAngle(up, -s.yaw);
      if (Math.abs(local.x) > W / 2 || Math.abs(local.z) > L / 2) return false;
      s.roofY = y + RIDGE + 0.015 - (Math.abs(local.x) / (W / 2)) * (RIDGE - EAVES);
      return p.y > s.roofY - 0.3 && p.y < s.roofY + 0.4;
    };
    setStands(s);
    settled(s);
    put(s, 0);
    shops.push(s);
  }
  function setStands(s) { for (const q of s.stands) { const at = byCart(s.pitch, W / 2 + 0.62, q.along); q.x = at.x; q.z = at.z; q.yaw = Math.atan2(-Math.cos(s.pitch.yaw), Math.sin(s.pitch.yaw)); } }
  function put(s, moved) {
    s.mesh.position.set(s.x, y, s.z);
    s.mesh.rotation.y = s.yaw;
    const at = keepAt(s.u), q = byCart(s, at.x, at.z), k = s.keeper;
    // Round the back of it they look where they're going; at the counter, across it; pushing, ahead.
    const want = s.u >= 1 ? s.yaw + Math.PI / 2 : s.u <= 0 ? s.yaw : Math.hypot(q.x - k.x, q.z - k.z) > 1e-4 ? Math.atan2(q.x - k.x, q.z - k.z) : k.yaw;
    k.yaw += turnTo(k.yaw, want) * (moved ? Math.min(1, moved * 6) : 1);
    k.state = s.u > 0 && s.u < 1 ? "walk" : s.u >= 1 ? "talk" : s.speed > 0.08 ? "push" : "wait";
    k.x = q.x; k.z = q.z;
  }
  /** Another square to go to: one of the nearest with room, and a smooth way there. */
  function choose(s) {
    const near = free.filter((q) => !q.by && !inUse(q.square) && !busy(q)).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).slice(0, 7);
    const ways = [];
    for (let k = 0; k < 3 && near.length; k++) { // the shortest of three
      const q = near.splice(Math.floor(rng() * near.length), 1)[0], pts = way(s.pitch, q);
      if (pts && pts.length > 1) ways.push({ q, pts, len: pts.reduce((m, p, i) => (i ? m + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0) });
    }
    return ways.sort((a, b) => a.len - b.len)[0] || null;
  }
  function step(s, dt, others) {
    was.copy(s.mesh.position);
    s.timer -= dt;
    if (s.state === "open") {
      if (s.timer <= 0) {
        const to = choose(s);
        if (!to) s.timer = 5 + rng() * 10;
        else { s.next = to.q; to.q.by = s; s.path = to.pts; s.leg = 0; s.open = false; s.state = "pack"; s.timer = 7; }
      }
    } else if (s.state === "pack") {
      // Whoever's at the counter finishes and goes; then round to the handles.
      if (s.timer <= 0 || s.stands.every((q) => !q.taken)) s.u = Math.max(0, s.u - (dt * PACE) / KEEP_M);
      if (s.u <= 0) { s.pitch.by = null; s.pitch = null; for (const q of s.stands) q.taken = null; s.state = "roll"; s.leg = 1; }
    } else if (s.state === "roll") {
      const to = s.path[s.leg], dx = to.x - s.px, dz = to.z - s.pz, far = Math.hypot(dx, dz);
      const turn = far > 0.05 ? turnTo(s.yaw, Math.atan2(dx, dz)) : 0;
      // Over to the right for whoever's coming; stop for anyone right in front; after a few seconds, edge on.
      const hx = Math.sin(s.yaw), hz = Math.cos(s.yaw);
      let blocked = false, over = false;
      for (const p of others) {
        const qx = p.x - s.x, qz = p.z - s.z, a = qx * hx + qz * hz, off = -qx * hz + qz * hx;
        if (a > 0.6 && a < 2.3 && Math.abs(off) < W / 2 + 0.2) blocked = true;
        if (a > -1.5 && a < 9 && Math.abs(off + s.side) < 1.5) over = true;
      }
      s.side += ((over ? 0.85 : 0) - s.side) * Math.min(1, dt * 0.8) * (s.speed > 0.1 ? 1 : 0.2);
      s.held = blocked ? s.held + dt : 0;
      const want = blocked ? (s.held > 6 ? 0.25 : 0) : PACE * Math.max(0, 1 - Math.abs(turn) * 1.4);
      s.speed += (want - s.speed) * Math.min(1, dt * (blocked ? 6 : 2));
      s.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * 1.1);
      const go = Math.min(far, s.speed * dt);
      if (far > 1e-6) { s.px += (dx / far) * go; s.pz += (dz / far) * go; }
      const ease = Math.min(1, dt * 4);
      s.x += (s.px - hz * s.side - s.x) * ease; s.z += (s.pz + hx * s.side - s.z) * ease;
      if (far - go < 0.08) { if (++s.leg >= s.path.length) { s.pitch = s.next; s.next = null; s.state = "set"; s.speed = 0; s.side = 0; } }
    } else if (s.state === "set") {
      const turn = turnTo(s.yaw, s.pitch.yaw), ease = Math.min(1, dt * 3);
      s.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * 0.8);
      s.x += (s.pitch.x - s.x) * ease; s.z += (s.pitch.z - s.z) * ease;
      if (Math.abs(turn) < 0.01) {
        s.yaw = s.pitch.yaw;
        s.u = Math.min(1, s.u + (dt * PACE) / KEEP_M);
        if (s.u >= 1) { s.x = s.px = s.pitch.x; s.z = s.pz = s.pitch.z; setStands(s); settled(s); s.open = true; s.state = "open"; s.timer = stay[0] + rng() * (stay[1] - stay[0]); }
      }
    }
    put(s, dt);
    s.delta.subVectors(s.mesh.position, was);
  }
  return {
    shops, spots: free,
    /** `others`: positions ({ x, z }) a cart on the move stops for. */
    update(dt, others) { for (const s of shops) { step(s, dt, others.filter((p) => p !== s.mesh.position && p !== s.keeper.pos && Math.abs(p.x - s.x) < 9 && Math.abs(p.z - s.z) < 9)); } },
    /** The shop a ray meets first, nearer than `far`: { shop, distance }, or null. */
    pick(ray, far) {
      let best = null;
      for (const s of shops) {
        const r = _r.copy(ray);
        r.origin.sub(s.mesh.position).applyAxisAngle(up, -s.yaw); r.direction.applyAxisAngle(up, -s.yaw);
        const hit = r.intersectBox(BODY, _v), d = hit ? hit.distanceTo(r.origin) : Infinity;
        if (d < (best ? best.distance : far)) best = { shop: s, distance: d };
      }
      return best;
    },
  };
}
const _r = new THREE.Ray(), _v = new THREE.Vector3(), BODY = new THREE.Box3(new THREE.Vector3(-W / 2, 0, -L / 2), new THREE.Vector3(W / 2, RIDGE, L / 2));
