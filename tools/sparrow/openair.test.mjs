import test from "node:test";
import assert from "node:assert/strict";
import { openAir } from "../../public/sparrow/openair.js";

// A room 6 by 4 by 6 m with a roof, in a 14 m yard. Its only way in is a door 1.6 m wide and 2.2 m high in the wall at z = 3.
const R = 0.2;
const solid = (x, y, z) => {
  const in_ = Math.abs(x) < 3.1 && Math.abs(z) < 3.1 && y < 4.1, hollow = Math.abs(x) < 2.9 && Math.abs(z) < 2.9 && y < 3.9;
  return in_ && !hollow && !(z > 2.8 && Math.abs(x) < 0.8 && y < 2.2);
};
const fits = (x, y, z) => y > R && [[0, 0, 0], [R, 0, 0], [-R, 0, 0], [0, R, 0], [0, -R, 0], [0, 0, R], [0, 0, -R]].every(([a, b, c]) => !solid(x + a, y + b, z + c));
const clear = (a, b) => { const n = 80; for (let i = 0; i <= n; i++) { const k = i / n; if (solid(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k)) return false; } return true; };
const air = openAir({ min: [-7, 0, -7], max: [7, 6, 7] }, fits, clear, 0.4);

test("straight there when nothing's in the way", () => {
  assert.deepEqual(air.way([-5, 1, 6], [5, 1, 6]), [[5, 1, 6]]);
});

test("into the room from behind it: round to the door and through it, every leg clear", () => {
  const from = [0, 1, -6], to = [2, 1, -2], way = air.way(from, to);
  assert.ok(way && way.length >= 2, "it has to turn");
  assert.deepEqual(way.at(-1), to);
  let p = from;
  for (const q of way) { assert.ok(clear(p, q), `${p} to ${q}`); p = q; }
  assert.ok(way.length <= 7, `pulled tight, not cell by cell: ${way.length} turns`);
});

test("no way in when the door is shut", () => {
  const shut = (x, y, z) => fits(x, y, z) && !(Math.abs(z - 3) < 0.6 && Math.abs(x) < 1.2 && y < 2.6);
  const closed = (a, b) => clear(a, b) && !((a[2] - 3) * (b[2] - 3) < 0 && Math.abs(a[0]) < 3);
  assert.equal(openAir({ min: [-7, 0, -7], max: [7, 6, 7] }, shut, closed, 0.4).way([0, 1, 6], [0, 1, 0]), null);
});
