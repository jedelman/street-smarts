// The streets' own details (public/sparrow/streetplan.js): whose ground is whose, where lanterns could hang, where posts stand.
import test from "node:test";
import assert from "node:assert/strict";
import { stretches, ownerGrid, along, lengthOf, lanternSpots, mouths, postsAcross, grain } from "../../public/sparrow/streetplan.js";
import { lampParts } from "../../public/sparrow/lamp-parts.js";

// A walking street 60 m long and bent in the middle, running north off a green street; an asphalt road far away.
const walk = ["w", "pedestrian", "paving_stones", 10, [0, 0, 0, -30, 10, -58]];
const green = ["g", "local", "grass_pavers", 6, [-40, 3, 40, 3]];
const road = ["r", "arterial", "asphalt", 12, [-200, 200, 200, 200]];
const rows = [walk, green, road];
const cellAt = (g, x, z) => g.owner[Math.floor((z - g.z0) / g.cell) * g.w + Math.floor((x - g.x0) / g.cell)];

test("only laid streets get stones, and distance runs on through a bend", () => {
  const s = stretches(rows);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map((k) => k.mode), [1, 1, 2]);
  assert.equal(s[0].s0, 0);
  assert.equal(s[1].s0, 30);
  assert.ok(s.every((k) => Math.abs(Math.hypot(k.dx, k.dz) - 1) < 1e-9));
});

test("each bit of ground belongs to the nearest street, and far ground to none", () => {
  const s = stretches(rows), g = ownerGrid(s);
  assert.equal(cellAt(g, 1, -15), 1);
  assert.equal(cellAt(g, 8, -50), 2);
  assert.equal(cellAt(g, 30, 3.5), 3);
  assert.equal(cellAt(g, 35, -30), 0);
  assert.equal(ownerGrid([]), null);
});

test("walking along a street's points", () => {
  assert.ok(Math.abs(lengthOf(walk[4]) - (30 + Math.hypot(10, 28))) < 1e-9);
  const p = along(walk[4], 15);
  assert.ok(Math.abs(p.x) < 1e-9 && Math.abs(p.z + 15) < 1e-9 && Math.abs(p.dz + 1) < 1e-9);
  const end = along(walk[4], 999);
  assert.ok(Math.abs(end.x - 10) < 1e-9 && Math.abs(end.z + 58) < 1e-9, "past the end is the end");
});

test("lanterns: walking streets only, one side and then the other", () => {
  const l = lanternSpots(rows);
  assert.ok(l.length >= 3 && l.every((s) => s.street === 0));
  for (let i = 1; i < l.length; i++) assert.ok(l[i].nx * l[i - 1].nx + l[i].nz * l[i - 1].nz < 0, "sides alternate");
  assert.ok(l.every((s) => Math.abs(s.nx * s.dx + s.nz * s.dz) < 1e-9), "they face across the street");
});

test("posts stand where a walking street meets one with vehicles, just inside it, and nowhere else", () => {
  const m = mouths(rows);
  assert.equal(m.length, 1);
  assert.ok(m[0].z < -1.5 && m[0].z > -6, `just inside the walking street: ${m[0].z}`);
  assert.ok(m[0].dz < 0, "it faces in");
  assert.equal(mouths([walk]).length, 0);
});

test("posts across a mouth leave room for a wheelchair and not for a car", () => {
  for (const w of [3, 6, 10]) {
    const p = postsAcross(w), gaps = [-w / 2, ...p, w / 2].map((x, i, a) => (i ? x - a[i - 1] : null)).slice(1);
    assert.ok(p.length >= 1);
    // A post is 0.17 m thick: 0.915 m (36 in) is the least clear width of an accessible route, and a small car is about 1.6 m wide.
    assert.ok(gaps.every((g) => g - 0.17 >= 0.915 && g <= 1.6 + 1e-9), `${w} m: ${gaps.map((g) => g.toFixed(2))}`);
  }
});

test("a square's stones run along its walls", () => {
  const turn = (a) => { const c = Math.cos(a), s = Math.sin(a), q = [[0, 0], [30, 0], [30, 12], [0, 12]].map(([x, z]) => [x * c - z * s, x * s + z * c]); return q.map((p, i) => [...p, ...q[(i + 1) % 4]]); };
  for (const a of [0, 0.3, -0.5]) {
    const [dx, dz] = grain(turn(a)), off = Math.atan2(dz, dx) - a, quarter = Math.round(off / (Math.PI / 2)) * (Math.PI / 2);
    assert.ok(Math.abs(off - quarter) < 1e-6, `${a}`);
  }
});

test("the wall lantern: a plate on the wall, its light over the street above head height, no pole", () => {
  const p = lampParts("bracket", "other");
  assert.equal(p.filter((q) => q[0] === "pole").length, 0);
  const glow = p.filter((q) => q[0] === "glow");
  assert.equal(glow.length, 1);
  assert.ok(glow[0][3] > 0.5 && glow[0][2] > 3.5);
  assert.ok(Math.min(...p.filter((q) => q[0] === "box").map((q) => q[2] - q[5] / 2)) > 2.4, "clear of anyone's head");
});
