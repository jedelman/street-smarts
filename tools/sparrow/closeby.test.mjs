import test from "node:test";
import assert from "node:assert/strict";
import { pull, onePerSaying, readingTime, TURN } from "../../public/sparrow/closeby.js";

test("on a laid table, the spoon in front of you speaks before the table under you", () => {
  const table = pull({ away: 0, size: 2.6, facing: 0.2 }), spoon = pull({ away: 0.3, size: 0.2, facing: 1 });
  assert.ok(spoon < table);
  assert.ok(pull({ away: 0.3, size: 0.2, facing: 1 }) < pull({ away: 0.3, size: 0.2, facing: -1 }), "what you face comes first");
});

test("what has just spoken waits its turn, then gets it back", () => {
  const next = pull({ away: 0.5, size: 0.4, facing: 0.5 });
  assert.ok(pull({ away: 0.1, size: 0.2, facing: 1, since: 0 }) > next);
  assert.ok(pull({ away: 0.1, size: 0.2, facing: 1, since: TURN }) < next);
  assert.ok(pull({ away: 0.5, size: 0.2, facing: 1, since: 6 }) < pull({ away: 0.1, size: 0.2, facing: 1, since: 0 }), "when everything has spoken, it goes round again");
});

test("six bowls count once, and things with nothing to say all stay", () => {
  const bowl = {}, a = { el: { facts: bowl } }, b = { el: { facts: bowl } }, c = { el: {} }, d = { el: {} };
  assert.deepEqual(onePerSaying([a, b, c, d]), [a, c, d]);
});

test("a stop lasts as long as its words take to read, within reason", () => {
  assert.equal(readingTime(["Out in the courtyard."]), 7);
  assert.equal(readingTime(["word ".repeat(24)]), 11);
  assert.equal(readingTime(["word ".repeat(90), null]), 15);
});
