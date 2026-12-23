// Where the green streets' planting goes (public/sparrow/bedplan.js).
import test from "node:test";
import assert from "node:assert/strict";
import { planBeds, split, runs, nextKind, rngOf, PLANTS, SUN, SHADE } from "../../public/sparrow/bedplan.js";
import { answerOf, nounOf, promptOf, touchable } from "../../public/sparrow/answers.js";

// A 60 m green street running east, 6 m wide, with meadow both sides. A wall 5 m south of its middle, facing it (north),
// from x = 10 to 40: a shop at 0-8 m along, a door at 20 m, a window at 14 m.
const ROWS = [["s", "local", "grass_pavers", 6, [0, 0, 60, 0]]];
const WALL = [40, 5, -1, 0, 0, -1, 30, 1, 0];
const DETAIL = {
  walls: new Float32Array(WALL), nWalls: 1,
  openings: new Uint16Array([0, 1, 2000, 0, 100, 210, 0, 0, 1400, 90, 120, 130]), nOpenings: 2,
  shops: [[0, 0, 8, 4, 1, 2.1, 0, 0]],
};
const NONE = { walls: new Float32Array(0), nWalls: 0, openings: new Uint16Array(0), nOpenings: 0, shops: [] };
const lane = (x, z) => x >= 0 && x <= 60 && Math.abs(z) <= 3;
const open = (x, z) => ({ y: lane(x, z) ? 0 : -0.3, kind: lane(x, z) ? "local_grass" : "meadow" });
const built = (x, z) => (x > 10 && x < 40 && z > 5 ? null : open(x, z));

test("beds keep off the lane, on the open side and at the wall's foot", () => {
  const beds = planBeds(ROWS, DETAIL, built);
  assert.ok(beds.some((b) => b.wall < 0) && beds.some((b) => b.wall === 0));
  for (const b of beds) for (const p of b.plants) {
    assert.ok(!lane(p.x, p.z), `${p.kind} stands in the lane at ${p.x}, ${p.z}`);
    assert.ok(built(p.x, p.z), `${p.kind} stands inside the building`);
    assert.equal(p.y, -0.3, "on the meadow, not up on the lane");
  }
});

test("nothing is planted in front of a shop or a door, nor taller than the sills", () => {
  const beds = planBeds(ROWS, DETAIL, built).filter((b) => b.wall === 0);
  for (const p of beds.flatMap((b) => b.plants)) {
    const along = 40 - p.x; // the wall runs west from x = 40
    assert.ok(along > 8.4, `in front of the shop at ${along}`);
    assert.ok(Math.abs(along - 20) > 1.2, `in front of the door at ${along}`);
    assert.ok(p.h <= 0.85);
  }
});

test("a trunk keeps its room", () => {
  const trunks = [{ x: 20, z: -3.9 }, { x: 45, z: 4 }];
  for (const p of planBeds(ROWS, NONE, open, { trunks }).flatMap((b) => b.plants))
    for (const t of trunks) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) > 0.45);
});

test("a long run breaks into beds with room to step through", () => {
  for (let seed = 1; seed < 60; seed++) for (const len of [2, 3, 8, 14, 23, 57]) {
    const beds = split(len, rngOf(seed));
    beds.forEach(([a, b], i) => {
      assert.ok(b - a >= 2.4 && b - a <= 11, `${b - a} m long, from ${len}`);
      assert.ok(b <= len + 1e-9);
      if (i) assert.ok(a - beds[i - 1][1] >= 2.19);
    });
    assert.equal(beds.length === 0, len < 2.4);
  }
  assert.deepEqual(runs([true, true, false, true]), [[0, 2], [3, 4]]);
});

test("no bed leads with the plant before it, and every plant gets used", () => {
  const used = new Map(), rnd = rngOf(9);
  let last = null;
  for (let i = 0; i < 200; i++) { const k = nextKind(SUN.tall, last, used, rnd); assert.notEqual(k, last); last = k; }
  assert.equal(used.size, SUN.tall.length);
  const n = [...used.values()];
  assert.ok(Math.max(...n) - Math.min(...n) <= 3, "in even shares");
  for (const k of [...SUN.tall, ...SUN.low, ...SHADE.tall, ...SHADE.low]) assert.ok(PLANTS[k], k);
});

test("other streets get no beds, and the plan is the same every time", () => {
  assert.equal(planBeds([["s", "local", "paving_stones", 6, [0, 0, 60, 0]]], DETAIL, built).length, 0);
  assert.deepEqual(planBeds(ROWS, DETAIL, built), planBeds(ROWS, DETAIL, built));
});

test("a bed says what grows in it", () => {
  const el = { group: "beds", kind: "bed", plants: ["Virginia sweetspire", "Christmas fern"] };
  assert.ok(touchable(el));
  assert.equal(nounOf(el), "bed of Virginia sweetspire and Christmas fern");
  assert.equal(promptOf({ ...el, plants: ["Switchgrass"] }), "Rummage in the switchgrass");
  const lines = answerOf(el);
  assert.equal(lines[0], "A bed of Virginia sweetspire and Christmas fern.");
  assert.match(lines[1], /^Virginia sweetspire: Its leaves go red/);
});
