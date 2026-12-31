// The streets' own details (public/sparrow/streetplan.js): whose ground is whose, where lanterns could hang, where posts stand.
import test from "node:test";
import assert from "node:assert/strict";
import { stretches, ownerGrid, along, lengthOf, lanternSpots, mouths, postsAcross, grain, offPath, doorWays, wayAt, network, onto, roll, PATH_M, WAY_M, NARROW_M } from "../../public/sparrow/streetplan.js";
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

// ---- the smooth way

test("where two pieces of a green street meet, each keeps the ground nearest it, so the path has no break", () => {
  const bend = [["b", "local", "grass_pavers", 6, [0, 0, 20, 0, 34, 14]]], s = stretches(bend), g = ownerGrid(s);
  for (let d = 0.3; d < 6; d += 0.5) {
    assert.equal(cellAt(g, 20 - d, 0.1), 1);
    const q = along(bend[0][4], 20 + d);
    assert.equal(cellAt(g, q.x, q.z), 2, `${d} m past the bend`);
  }
});

test("the path is sized for two wheelchairs, and a way for one", () => {
  assert.ok(PATH_M >= 1.525, "60 inches, for two to pass");
  assert.ok(WAY_M >= 0.915 && NARROW_M >= 0.915, "36 inches, the least there may be");
  const off = offPath(rows);
  assert.ok(Math.abs(off(10, 4.2) - 1.2) < 1e-9);
  assert.equal(off(0, -20), Infinity, "a walking street has no path of its own: all of it is stone");
});

// The green street again, 6 m wide along z = 3, from z = 0 to 6. A wall faces it from 2 m back, at
// z = 8, soft ground between; a door at x = 30, another a metre along, one far off at x = 0.
const under = (x, z) => (z > 8 ? null : { y: z > 6 ? 0 : 0.3, kind: z >= 0 && z <= 6 ? "local_grass" : z < 0 && Math.abs(x) < 5 ? "pedestrian" : "meadow" });
const door = (wall, at, floor = 0) => [wall, 1 | (floor << 2), at * 100, 0, 100, 210];
const build = (wall, ...doors) => ({ walls: new Float32Array(wall), openings: new Uint16Array(doors.flat()), nOpenings: doors.length, shops: [] });
const south = [35, 8, -1, 0, 0, -1, 40, 1, 0];

test("every door on the grass gets a level way to the path, and neighbors share one", () => {
  const plan = doorWays([green], build(south, door(0, 5), door(0, 6.2), door(0, 35), door(0, 12, 2)), under);
  assert.equal(plan.doors, 3, "an upstairs door isn't one");
  assert.deepEqual(plan.ways.map((w) => w.doors), [2, 1]);
  assert.ok(Math.abs(plan.ways[0].width - (1.2 + WAY_M)) < 1e-6);
  for (const w of plan.ways) {
    assert.equal(w.y, 0.3, "level with the street, not down on the soft ground");
    assert.ok(offPath([green])(w.x1, w.z1) < PATH_M / 2, "it reaches the path");
    assert.equal(w.z0, 8, "and the door");
  }
  const on = wayAt(plan.ways);
  assert.ok(on(29.4, 7) && !on(20, 7));
  assert.ok(!on(28, 7) && on(28, 7, 0.4), "room beside it counts when asked for");
});

test("a door onto stone needs nothing, and one onto a wall is counted as shut", () => {
  const onStone = [4, -1, -1, 0, 0, -1, 8, 1, 0], shutIn = [-20, 8, -1, 0, 0, 1, 8, 1, 0];
  assert.equal(doorWays([green], build(onStone, door(0, 4)), under).paved, 1);
  const p = doorWays([green], build(shutIn, door(0, 4)), under);
  assert.deepEqual([p.shut.length, p.ways.length], [1, 0]);
});

test("a way steps aside for a post, goes round one it can't miss, and says when it can't", () => {
  const plan = build(south, door(0, 5));
  const post = (x) => (w) => Math.abs(x - w.x0) > w.width / 2 + 0.05;
  const aside = doorWays([green], plan, under, { clear: post(30.55) }).ways[0];
  assert.ok(!aside.round && Math.abs(aside.x0 - 30) <= 0.45 && aside.width >= NARROW_M);
  const round = doorWays([green], plan, under, { clear: post(30) }).ways[0];
  assert.ok(round.round && round.width === 1.9 && Math.abs(round.x0 - 30) < 0.4, "wide enough to come out and go round");
  assert.ok(doorWays([green], plan, under, { clear: () => false }).ways[0].blocked);
});

test("a door with nothing smooth straight ahead gets a way round the corner", () => {
  const away = [-30, 20, -1, 0, 0, -1, 10, 1, 0]; // looks at a green street that stops short of it
  const short = ["s", "local", "grass_pavers", 6, [-30, 14, 0, 14]], soft = (x, z) => (z > 20 ? null : { y: 0.3, kind: x > -33 && Math.abs(z - 14) < 3 ? "local_grass" : "meadow" });
  const p = doorWays([short], build(away, door(0, 4)), soft);
  assert.equal(p.ways.length, 2);
  assert.equal(p.lost.length, 0);
  assert.ok(offPath([short])(p.ways[1].x1, p.ways[1].z1) < PATH_M / 2);
});

test("the way from place to place keeps to the streets, and to the right", () => {
  const net = network(rows, (r) => r[2] !== "asphalt");
  assert.equal(net.edges.length, 2);
  assert.ok(onto(net, 2, -10).off - 2 < 1e-9);
  const cross = [["a", "local", "grass_pavers", 6, [0, 0, 50, 0]], ["b", "local", "grass_pavers", 6, [50, 0, 50, 40]], ["c", "local", "grass_pavers", 6, [50, 0, 90, 0]]], n = network(cross);
  assert.deepEqual([n.nodes.length, n.edges.length], [4, 3]);
  const there = roll(n, { x: 5, z: 0 }, { x: 50, z: 30 }, { right: 0.4 }), back = roll(n, { x: 50, z: 30 }, { x: 5, z: 0 }, { right: 0.4 });
  for (const p of [...there, ...back]) assert.ok(onto(n, p.x, p.z).off < 0.45);
  assert.ok(there[1].z > 0.39, "going east, the right hand is south");
  assert.ok(back[1].x > 50.39, "going north, it's east");
  assert.ok(Math.sign(there[there.length - 2].x - 50) !== Math.sign(back[1].x - 50), "two people meeting pass each other");
  assert.equal(roll(network(rows, (r) => r[2] === "asphalt" || r === green), { x: 0, z: 3 }, { x: 0, z: 200 }), null, "no way through is said, not guessed");
});
