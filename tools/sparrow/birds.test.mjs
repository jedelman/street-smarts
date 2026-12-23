// The walk's birds (public/sparrow/birdlist.js).
import test from "node:test";
import assert from "node:assert/strict";
import { BIRDS, nextPlace } from "../../public/sparrow/birdlist.js";
import { answerOf, nounOf, promptOf, patternsOf } from "../../public/sparrow/answers.js";

test("every bird has its sizes, its colors, a line and a voice", () => {
  const names = Object.keys(BIRDS);
  assert.equal(names.length, 19);
  assert.equal(names[0], "House Sparrow", "the one you are until you choose");
  for (const n of names) {
    const b = BIRDS[n];
    assert.equal(b.mm.length, 6, n);
    assert.ok(b.mm.every((v) => v > 0), n);
    for (const part of ["back", "belly", "head", "wing", "tail", "bill"]) assert.match(b.look[part], /^#[0-9a-f]{6}$/, `${n}'s ${part}`);
    for (const look of [b.look, b.mate || {}]) for (const v of Object.values(look)) assert.ok(typeof v === "number" || /^(#[0-9a-f]{6}|song|duck|dove)$/.test(v), `${n}: ${v}`);
    assert.match(b.line, /^[A-Z].*\.$/s, n);
    assert.ok(["hop", "run", "walk", "perch", "cling", "float"].includes(b.habit), n);
    assert.equal(!!b.fresh, n === "Wood Duck", "the one that keeps to fresh water");
    assert.ok(b.sings > 0 && b.sings <= 1, n);
  }
});

test("a voice is short, and in the range a phone can play", () => {
  for (const [n, b] of Object.entries(BIRDS)) {
    let s = 0;
    for (const [kind, f0, f1, dur, gap] of b.voice) {
      assert.match(kind, /^[wbtnh]$/, n);
      for (const f of [f0, f1]) assert.ok(f >= 400 && f <= 9000, `${n}: ${f} Hz`);
      assert.ok(dur > 0 && gap >= 0, n);
      s += dur + gap;
    }
    assert.ok(s < 3, `${n} goes on for ${s} s`);
  }
});

test("no summer visitors in November", () => {
  for (const n of ["Osprey", "Barn Swallow", "Ruby-throated Hummingbird", "Prothonotary Warbler", "Wood Thrush", "Gray Catbird", "Bobolink"]) assert.ok(!BIRDS[n], n);
  assert.deepEqual(Object.keys(BIRDS).filter((n) => BIRDS[n].guest).sort(), ["Bufflehead", "White-throated Sparrow", "Yellow-rumped Warbler"]);
});

test("a bird says what it is", () => {
  const el = { group: "birds", kind: "bird", name: "American Robin" };
  assert.equal(nounOf(el), "American Robin");
  assert.equal(promptOf(el), "Chirp at the American Robin");
  assert.equal(answerOf(el)[0], "An American Robin.");
  assert.equal(answerOf({ ...el, name: "Bufflehead" })[0], "A Bufflehead, here for the winter.");
  assert.deepEqual(patternsOf(el), []);
});

test("a flushed bird goes to the nearest free place away from you, and not through a wall", () => {
  const at = (x) => ({ x, y: 0, z: 0 }), places = [at(0), at(12), at(20), at(-12), at(200)], me = at(0);
  assert.equal(nextPlace(places, new Set([0]), me, -1, 0), 1);
  assert.equal(nextPlace(places, new Set([0, 1]), me, -1, 0), 3, "past you is all right, well clear");
  assert.equal(nextPlace(places, new Set([0]), me, -1, 0, 9, (q) => q.x !== 12), 3);
  assert.equal(nextPlace(places, new Set([0, 1, 2]), me, -6, 0), -1, "not back over your head");
  assert.equal(nextPlace([at(0), at(200)], new Set([0]), me, 1, 0), -1, "nor to the far end of the site");
});
