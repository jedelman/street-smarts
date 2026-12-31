// The shops on wheels (public/sparrow/streetplan.js, shopcarts.js, answers.js): where one may stand, and how people get round it.
import test from "node:test";
import assert from "node:assert/strict";
import { CART, TEN_FEET, fromCart, byCart, facing, outline, crosses, aside, pitches, offPath } from "../../public/sparrow/streetplan.js";
import { answerOf, promptOf, touchable, patternsOf, PATTERNS } from "../../public/sparrow/answers.js";

const FT = 0.3048, cart = (x, z, yaw = 0) => ({ x, z, yaw });

test("a cart is no bigger than the largest pushcart Norfolk allows", () => {
  assert.ok(CART.wide <= 4 * FT + 0.005 && CART.long <= 7 * FT + 0.005 && CART.high < 7.5 * FT);
});

test("distance is from the cart's body, whichever way it's turned", () => {
  assert.equal(fromCart(cart(0, 0), 0.3, 0.9), 0);
  assert.ok(Math.abs(fromCart(cart(0, 0), CART.wide / 2 + 2, 0) - 2) < 1e-9);
  assert.ok(Math.abs(fromCart(cart(0, 0, Math.PI / 2), CART.long / 2 + 2, 0) - 2) < 1e-9);
  for (const yaw of [0, 0.7, -2.4]) for (const q of outline(cart(5, -3, yaw))) assert.ok(fromCart(cart(5, -3, yaw), q.x, q.z) < 1e-9);
});

test("the counter faces where it's told", () => {
  for (const [tx, tz] of [[10, 0], [0, 10], [-4, 3], [2, -9]]) {
    const yaw = facing(0, 0, tx, tz), front = byCart(cart(0, 0, yaw), 1, 0), len = Math.hypot(tx, tz);
    assert.ok(Math.abs(front.x - tx / len) < 1e-9 && Math.abs(front.z - tz / len) < 1e-9);
  }
});

test("pitches keep ten feet from doors and each other, and out of the fire lane", () => {
  const street = ["s", "pedestrian", "paving_stones", 10, [-30, 0, 30, 0]], offLane = offPath([street], 6, () => true);
  const spots = [];
  for (let x = -20; x <= 20; x += 0.5) for (let z = -12; z <= 12; z += 0.5) spots.push(cart(x, z, facing(x, z, 0, 0)));
  const doors = [{ x: 0, z: 12 }, { x: 8, z: 12 }], out = pitches(spots, { doors, offLane });
  assert.ok(out.length > 4);
  for (const c of out) {
    assert.ok(doors.every((d) => fromCart(c, d.x, d.z) >= TEN_FEET));
    assert.ok(outline(c).every((q) => offLane(q.x, q.z) >= TEN_FEET));
    for (const o of out) if (o !== c) assert.ok(outline(o).every((q) => fromCart(c, q.x, q.z) >= TEN_FEET));
  }
  // Norfolk's own distances (20 feet from a door and from another vendor) leave room for fewer.
  assert.ok(pitches(spots, { doors, offLane, door: 20 * FT, gap: 20 * FT }).length < out.length);
  assert.equal(pitches(spots, { doors, offLane, most: 2 }).length, 2);
  assert.equal(pitches(spots, { clear: () => false }).length, 0);
});

test("the wide-open default looks only at the green streets, as before", () => {
  const rows = [["w", "pedestrian", "paving_stones", 10, [0, 0, 0, -30]], ["g", "local", "grass_pavers", 6, [-40, 9, 40, 9]]];
  assert.equal(offPath(rows)(0, -10), Infinity);
  assert.equal(offPath(rows, 4, () => true)(1, -10), 1);
});

test("a walk through a cart is known for one, and people go round without a jump", () => {
  const c = cart(0, 0);
  assert.ok(crosses(c, { x: -5, z: 0 }, { x: 5, z: 0 }));
  assert.ok(!crosses(c, { x: -5, z: 3 }, { x: 5, z: 3 }));
  for (const [hx, hz] of [[0, 1], [1, 0], [0.7071, 0.7071]]) for (const off of [-0.4, 0.05, 0.5]) for (const yaw of [0, 0.5]) {
    let last = null;
    for (let d = -6; d <= 6; d += 0.05) {
      const x = hx * d - hz * off, z = hz * d + hx * off, q = aside(cart(0, 0, yaw), x, z, hx, hz);
      if (last) assert.ok(Math.hypot(q.x - last.x, q.z - last.z) < 0.35, `a jump at ${d} going ${hx}, ${hz}`);
      if (Math.abs(d) > 5.5) assert.ok(Math.hypot(q.x - x, q.z - z) < 1e-9);
      if (hx * hz === 0 && yaw === 0) assert.ok(fromCart(cart(0, 0), q.x, q.z) > 0.2, "clear of the body");
      last = q;
    }
  }
});

test("a cart says what it is, and that it's ours", () => {
  const coffee = { group: "carts", kind: "cart", name: "coffee cart", food: true, open: true }, books = { group: "carts", kind: "cart", name: "book cart", food: false, open: false };
  assert.ok(touchable(coffee));
  assert.equal(promptOf(coffee), "See what's on the coffee cart");
  assert.deepEqual(patternsOf(coffee), [87, 93]);
  assert.deepEqual(patternsOf(books), [87]);
  const lines = answerOf(coffee);
  assert.equal(lines[0], "A coffee cart.");
  assert.match(lines.join(" "), /are ours/);
  assert.equal(lines.at(-1), `P93 Food Stands: ${PATTERNS[93].gist}.`);
  assert.match(answerOf(books)[1], /On its way/);
});
