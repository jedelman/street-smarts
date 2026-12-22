// How a passer-by sounds: no words, only the murmur of someone talking. The line
// itself is on screen. Each clause gets a run of short vowels in that person's own
// voice, falling at the end of a statement and rising at the end of a question.
//
// Every syllable of every voice is set to the same loudness. How loud a vowel sounds
// depends on where the voice's harmonics land on it and on how well the ear hears
// them, so the level is worked out from those (levelOf) rather than set by hand.
//
// This file only decides what to play. sound.js plays it. Tested in Node:
// tools/sparrow/murmur.test.mjs.

/** First and second formants, in Hz, of the vowels people murmur in. */
const VOWELS = { a: [730, 1150], e: [530, 1750], o: [500, 900], u: [370, 950], i: [340, 2100], uh: [600, 1200] };
const NAMES = Object.keys(VOWELS);
/** Filter widths, and how much of the plain voice comes through under them. */
export const TONE = { q1: 5, q2: 8, second: 0.55, chest: 0.3, chestHz: 420 };
/** What every syllable comes out at, before the voices' own fader. */
export const LEVEL = 0.1;

/** How the ear weighs a frequency, 1 at 1 kHz: the A-weighting curve (IEC 61672). */
export function heard(f) {
  const f2 = f * f;
  const r = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return r * 1.2589;
}
const band = (f, at, q) => 1 / Math.sqrt(1 + (q * (f / at - at / f)) ** 2);

/** How loud a sawtooth at `pitch` sounds through a vowel, before any gain. */
export function levelOf(pitch, [f1, f2]) {
  let sum = 0;
  for (let k = 1; k * pitch < 6000; k++) {
    const f = k * pitch;
    const through = band(f, f1, TONE.q1) + TONE.second * band(f, f2, TONE.q2) + TONE.chest / Math.sqrt(1 + (f / TONE.chestHz) ** 4);
    sum += (((2 / Math.PI) / k) * through * heard(f)) ** 2 / 2;
  }
  return Math.sqrt(sum);
}

/** The same numbers every time for the same person and line. */
function rolls(seed) {
  let s = (Math.imul(seed + 1, 2654435761) >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
}

/** A person's voice: pitch, size of mouth, pace. */
export function voiceOf(seed) {
  const r = rolls(seed);
  const pitch = 105 * 2 ** (r() * 1.15); // 105 to 233 Hz
  return { pitch, mouth: 0.92 + 0.0011 * (pitch - 105) + r() * 0.08, pace: 0.155 + r() * 0.045 };
}

const MOODS = {
  love: { lift: 1.08, swing: 1.5, pace: 0.95 }, gripe: { lift: 0.94, swing: 0.8, pace: 0.9 },
  meh: { lift: 1, swing: 0.8, pace: 1.05 }, shrug: { lift: 0.96, swing: 0.6, pace: 1.15 }, question: { lift: 1.04, swing: 1.2, pace: 1 },
};

/**
 * The murmur for a line: [{ t, dur, from, to, vowel: [f1, f2], gain }], times in
 * seconds, pitches and formants in Hz. Never runs past `most` seconds.
 */
export function murmurOf(text, seed, { mood = "meh", most = Infinity } = {}) {
  const v = voiceOf(seed), m = MOODS[mood] || MOODS.meh, r = rolls(seed * 31 + text.length);
  const out = [];
  let t = 0.05;
  for (const [, words, stop] of text.matchAll(/([^.,;:!?…—“”"]+)([.,;:!?…—“”"]*)/g)) {
    const n = Math.min(9, Math.round((words.match(/[\p{L}\p{N}][\p{L}\p{N}'’%-]*/gu) || []).length * 0.75 + 0.3));
    for (let i = 0; i < n; i++) {
      const last = i === n - 1, along = n > 1 ? i / (n - 1) : 1;
      const dur = v.pace * m.pace * (0.8 + r() * 0.4) * (last ? 1.45 : 1);
      if (t + dur > most) return out;
      // Clauses start a little high and come down; a question goes up at the end.
      const asks = stop.includes("?") && last;
      const tilt = 1 + 0.12 * m.swing * (0.5 - along) + 0.06 * m.swing * (r() - 0.5);
      const from = v.pitch * m.lift * tilt, to = from * (asks ? 1.35 : last ? 0.86 : 0.97 + r() * 0.06);
      const vowel = VOWELS[NAMES[Math.floor(r() * NAMES.length)]].map((f) => f * v.mouth);
      out.push({ t, dur, from, to, vowel, gain: LEVEL / levelOf((from + to) / 2, vowel) });
      t += dur * 0.98;
    }
    t += /[.!?…]/.test(stop) ? 0.34 : 0.16;
  }
  return out;
}

/** How long a line stays up: long enough to read it, in seconds. */
export const readingTime = (text) => 0.9 + text.length * 0.062;

/**
 * The voices themselves. `play(syllables, volume)` starts a murmur and returns what
 * stops it (sound.murmur). say() returns the line's time in ms and calls `done` once,
 * when there's been time to read it, with sound or without.
 */
export function makeVoices(play) {
  let token = 0, quiet = () => {};
  const hush = () => { quiet(); quiet = () => {}; };
  return {
    say(text, seed, { mood, muted = false, volume = 1, done = () => {} } = {}) {
      const mine = ++token, secs = readingTime(text);
      hush();
      if (!muted) quiet = play(murmurOf(text, seed, { mood, most: secs - 0.3 }), volume) || quiet;
      setTimeout(() => { if (mine === token) { hush(); done(); } }, secs * 1000);
      return secs * 1000;
    },
    /** Quiet, but the words keep their time. */
    hush,
    stop() { token++; hush(); },
  };
}
