// node --test tools/sparrow/
// How passers-by sound: vocables, every voice at one level (public/sparrow/murmur.js).
import test from "node:test";
import assert from "node:assert/strict";
import { murmurOf, levelOf, voiceOf, heard, readingTime, makeVoices, LEVEL } from "../../public/sparrow/murmur.js";

const LINE = "Okay, this part works. Most of the outdoor spaces sit on the sunny side of their building, 72% of them.";

test("every syllable of every voice sounds equally loud", () => {
  for (let seed = 0; seed < 200; seed++) {
    for (const s of murmurOf(LINE, seed, { mood: ["love", "gripe", "meh", "shrug", "question"][seed % 5] })) {
      const loud = s.gain * levelOf((s.from + s.to) / 2, s.vowel);
      assert.ok(Math.abs(loud / LEVEL - 1) < 1e-9);
      assert.ok(s.gain > 0 && s.gain < 1.2, `gain ${s.gain}`);
    }
  }
});

test("the ear's weighting is 1 at 1 kHz and falls off low down", () => {
  assert.ok(Math.abs(heard(1000) - 1) < 0.01);
  assert.ok(Math.abs(20 * Math.log10(heard(100)) + 19.1) < 0.3);
});

test("a person keeps their voice, and people differ", () => {
  assert.deepEqual(murmurOf(LINE, 24), murmurOf(LINE, 24));
  const pitches = new Set(Array.from({ length: 30 }, (_, i) => Math.round(voiceOf(i * 7 + 3).pitch)));
  assert.ok(pitches.size > 20, `${pitches.size} pitches among 30 people`);
  for (const p of pitches) assert.ok(p >= 100 && p <= 240, p);
});

test("a statement comes down at the end and a question goes up", () => {
  const says = murmurOf("The square is full of trees.", 5).at(-1), asks = murmurOf("Is the square full of trees?", 5).at(-1);
  assert.ok(says.to < says.from);
  assert.ok(asks.to > asks.from * 1.2);
});

test("syllables follow one another and are done before the line is read", () => {
  const long = Array(6).fill(LINE).join(" "), most = readingTime(LINE) - 0.3;
  for (const text of [LINE, long]) {
    let end = 0;
    for (const s of murmurOf(text, 9, { most })) {
      assert.ok(s.t >= end - 0.02 && s.t + s.dur <= most);
      end = s.t + s.dur;
    }
  }
  assert.deepEqual(murmurOf("", 1), []);
  assert.deepEqual(murmurOf("…", 1), []);
});

test("say() is done once, on time, muted or not; stop() means never", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let played = 0, stopped = 0, done = 0;
  const voices = makeVoices(() => { played++; return () => { stopped++; }; });
  const ms = voices.say("Hello there.", 1, { done: () => done++ });
  assert.equal(Math.round(ms), Math.round(readingTime("Hello there.") * 1000));
  t.mock.timers.tick(ms + 1);
  assert.deepEqual([played, stopped, done], [1, 1, 1]);
  voices.say("Hello there.", 1, { muted: true, done: () => done++ });
  t.mock.timers.tick(ms + 1);
  assert.deepEqual([played, done], [1, 2]);
  voices.say("Hello there.", 1, { done: () => done++ });
  voices.stop();
  t.mock.timers.tick(ms * 2);
  assert.deepEqual([played, stopped, done], [2, 2, 2]);
});
