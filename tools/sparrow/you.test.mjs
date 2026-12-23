// Which bird you are (public/sparrow/gait.js, and the list it reads).
import test from "node:test";
import assert from "node:assert/strict";
import { BIRDS } from "../../public/sparrow/birdlist.js";
import { callOf, gaitOf, sizeOf } from "../../public/sparrow/gait.js";

test("the sparrow is what the others are measured against", () => {
  const g = gaitOf(BIRDS["House Sparrow"]);
  assert.equal(g.size, 1);
  assert.equal(g.girth, 1);
  assert.equal(g.back, 1);
  assert.deepEqual([g.ground, g.fast, g.air, g.dash], [2, 4.2, 7.5, 15]);
});

test("a heavier bird is a bigger one, and never too big for a door", () => {
  const by = Object.values(BIRDS).sort((a, b) => a.mm[0] - b.mm[0]).map(gaitOf);
  for (let i = 1; i < by.length; i++) assert.ok(by[i].girth >= by[i - 1].girth && by[i].back >= by[i - 1].back);
  assert.ok(by.at(-1).girth < 2.3, "a mallard is about twice the sparrow you'd be");
  assert.ok(by[0].girth > 0.7, "a chickadee can still be seen");
  for (const b of Object.values(BIRDS)) assert.ok(gaitOf(b).drawn >= 1, "nobody's drawn smaller than life");
});

test("ducks float, and only the bufflehead dives", () => {
  const names = (k) => Object.keys(BIRDS).filter((n) => gaitOf(BIRDS[n])[k]).sort();
  assert.deepEqual(names("floats"), ["Bufflehead", "Mallard", "Wood Duck"]);
  assert.deepEqual(names("dives"), ["Bufflehead"]);
  assert.ok(sizeOf(BIRDS.Mallard) > sizeOf(BIRDS.Bufflehead));
});

test("what you say in passing is the start of your song, and short", () => {
  for (const [n, b] of Object.entries(BIRDS)) {
    const call = callOf(b.voice);
    assert.ok(call.length >= 1, n);
    assert.deepEqual(call, b.voice.slice(0, call.length), n);
    if (call.length > 1) assert.ok(call.reduce((s, x, i) => s + x[3] + (i < call.length - 1 ? x[4] : 0), 0) <= 0.45 + 1e-9, n);
  }
});

test("each bird has its own address", () => {
  const slug = (name) => name.toLowerCase().replace(/[^a-z]+/g, "-");
  assert.equal(new Set(Object.keys(BIRDS).map(slug)).size, Object.keys(BIRDS).length);
});
