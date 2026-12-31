// A shop's room (public/sparrow/roomplan.js): what the shopfront leaves open, the room that fits behind it, and that every
// trade's layout leaves you a way in, somewhere to stand, and nobody standing in the furniture.
import test from "node:test";
import assert from "node:assert/strict";
import { fitRoom, layRoom, openingsOf, CEILING, DEEP, SHALLOW, STARTER, TRADES } from "../../public/sparrow/roomplan.js";
import { BUSINESSES, growFront } from "../../public/sparrow/shopfronts.js";

const rngOf = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const WIDTHS = [3.6, 4.6, 6.1, 8.8, 9.6], DEPTHS = [1.55, 2.1, 2.45, 2.9, 3.4, 3.95, 4, 5.5, 7.4, 9]; // under four metres: a starter shop, one counter deep

const holds = (L, deep) => deep >= SHALLOW || L * (deep + 0.12) >= STARTER; // the shallow ones are only opened when there's 150 square feet

/** Every business, wide and narrow, shallow and deep, with its door to one side, in the middle and to the other. */
function* rooms() {
  for (const biz of BUSINESSES) for (const L of WIDTHS) for (const deep of DEPTHS) for (const f of [0.25, 0.5, 0.75]) {
    if (!holds(L, deep)) continue;
    const seed = 7 + Math.round(L * 100 + deep * 10 + f * 4), at = Math.min(L - 1.05, Math.max(1.05, L * f));
    const front = openingsOf(growFront({ biz, L, at, doorWidth: 1, rng: rngOf(seed) }).parts, at), g = 0.12, wide = L - 2 * g;
    const turn = (r) => ({ ...r, x0: Math.max(0.02, r.x0 - g), x1: Math.min(wide - 0.02, r.x1 - g) });
    const door = turn(front.door), glass = front.glass.map(turn);
    yield { name: `${biz.id} ${L} by ${deep}, door at ${at.toFixed(1)}`, biz, wide, deep, door, glass, plan: layRoom({ trade: biz.id, wide, deep, glass, door, rng: rngOf(seed) }) };
  }
}
const solids = (plan) => plan.shapes.filter((s) => s.solid).map((s) => { const x = s.s === "box" ? s.sx / 2 : s.r * 0.9, z = s.s === "box" ? s.sz / 2 : s.r * 0.9; return { x0: s.x - x, x1: s.x + x, z0: s.z - z, z1: s.z + z, y0: s.y, y1: s.y + (s.s === "box" ? s.sy : s.h) }; });
const inside = (b, x, y, z, r = 0) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r && y > b.y0 && y < b.y1;

test("every business has a layout of its own", () => assert.deepEqual([...TRADES].sort(), BUSINESSES.map((b) => b.id).sort()));

test("a front leaves its panes and its doorway open, and they don't overlap", () => {
  for (const { name, wide, door, glass } of rooms()) {
    assert.ok(door.x1 - door.x0 > 0.85, `${name}: a door to go in by`);
    assert.ok(glass.length < 10 && (glass.length > 0 || wide < 4), `${name}: ${glass.length} panes`); // the narrowest are all door
    for (const g of glass) assert.ok(g.x1 <= door.x0 + 0.001 || g.x0 >= door.x1 - 0.001, `${name}: a pane beside the door, not across it`);
  }
});

test("everything in a room is in the room", () => {
  for (const { name, wide, deep, plan } of rooms()) for (const s of plan.shapes) {
    const x = s.s === "box" ? s.sx / 2 : s.r, z = s.s === "box" ? s.sz / 2 : s.r, top = s.s === "box" ? s.y + s.sy : s.s === "can" ? s.y + s.h : s.y + s.r;
    assert.ok([s.x, s.y, s.z, x, z, top].every(Number.isFinite), `${name}: a number`);
    if (s.s === "ring") continue;
    assert.ok(s.x - x > -0.05 && s.x + x < wide + 0.05 && s.z - z > -0.05 && s.z + z < deep + 0.05 && top < CEILING + 0.05, `${name}: ${JSON.stringify(s)}`);
  }
});

test("you can go in at the door, and along to the counter's far end", () => {
  for (const { name, door, wide, deep, plan } of rooms()) {
    const all = solids(plan), step = 0.1, nx = Math.floor(wide / step), nz = Math.floor(deep / step), blocked = (i, k) => all.some((b) => inside(b, (i + 0.5) * step, 0.1, (k + 0.5) * step, 0.12));
    const seen = new Set(), at = [[Math.floor((door.x0 + door.x1) / 2 / step), 0]];
    let back = 0;
    while (at.length) {
      const [i, k] = at.pop(), id = k * 1000 + i;
      if (i < 0 || k < 0 || i >= nx || k >= nz || seen.has(id) || blocked(i, k)) continue;
      seen.add(id); back = Math.max(back, k * step);
      at.push([i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]);
    }
    assert.ok(back > deep - 1.2, `${name}: a way from the door to the back, got ${back.toFixed(1)} m in`);
  }
});

test("where you come in to look round is clear, on the counter, and faces the street", () => {
  for (const { name, door, deep, plan } of rooms()) {
    const { x, y, z, yaw } = plan.perch, all = solids(plan);
    assert.ok(all.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && Math.abs(b.y1 - y) < 0.01), `${name}: something under your feet`);
    assert.ok(!all.some((b) => inside(b, x, y + 0.12, z, 0.1)), `${name}: nothing where you stand`);
    if (deep >= SHALLOW) { assert.ok(Math.cos(yaw) < -0.5, `${name}: facing the front`); continue; }
    // One counter deep, you look down the room to the door.
    const to = Math.atan2((door.x0 + door.x1) / 2 - x, -z);
    assert.ok(Math.cos(yaw) < 0 && Math.cos(yaw - to) > 0.87, `${name}: the door ahead of you`);
  }
});

test("nobody stands in the furniture", () => {
  for (const { name, wide, deep, plan } of rooms()) {
    assert.ok(plan.people.length >= 1 && plan.people.length <= 3, name);
    for (const p of plan.people) {
      assert.ok(p.x > 0.15 && p.x < wide - 0.15 && p.z > 0.15 && p.z < deep - 0.15, `${name}: in the room`);
      if (p.state !== "sit") assert.ok(!solids(plan).some((b) => inside(b, p.x, 0.9, p.z, 0.1)), `${name}: ${JSON.stringify(p)}`);
    }
  }
});

test("a shop is laid out the same way every time", () => {
  const one = () => layRoom({ trade: "books", wide: 6, deep: 8, glass: [{ x0: 0.3, x1: 2.2, y0: 0.62, y1: 2.33 }], door: { x0: 2.5, x1: 3.5 }, rng: rngOf(5) });
  assert.deepEqual(one(), one());
});

test("a room is as big as the building lets it be, and no bigger", () => {
  // A building `back` metres deep, its side walls at `left` and `right`.
  const walls = (left, right, back) => (along, out, da, dout, far) => Math.min(far, da < 0 ? along - left : da > 0 ? right - along : back + out);
  const front = { lo: 2, hi: 8, door: { x0: 4.5, x1: 5.5 } };
  const deep = fitRoom(front, walls(0, 20, 25));
  assert.equal(deep.deep, DEEP);
  assert.ok(Math.abs(deep.lo - 2.12) < 1e-9 && Math.abs(deep.hi - 7.88) < 1e-9);
  assert.ok(fitRoom(front, walls(0, 20, 6)).deep < 6);
  assert.ok(fitRoom(front, walls(3, 20, 25)).lo > 3, "a wall that comes in narrows it");
  assert.equal(deep.starter, false);
  const small = fitRoom(front, walls(0, 20, 3)); // six metres by three: 194 square feet
  assert.ok(small.starter && Math.abs(small.deep - 2.88) < 1e-9, "shallow, but a starter shop");
  assert.equal(fitRoom(front, walls(0, 20, 2.2)), null, "142 square feet: too small for one");
  assert.equal(fitRoom(front, walls(4.4, 6.5, 25)), null, "too narrow for one");
});
