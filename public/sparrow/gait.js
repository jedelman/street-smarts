// How big a bird is against a house sparrow, and what that and its habit do to how you move and how far back the camera
// stands. Pure: tools/sparrow/you.test.mjs tests it in Node. The proportions are ours, for play; the masses are measured.

const SPARROW_G = 26.5;
/** Its length against a house sparrow's: the cube root of its mass. */
export const sizeOf = (B) => Math.cbrt(B.mm[0] / SPARROW_G);

/**
 * { size, girth (how big you are as one, and what bumps into things, against the sparrow you'd be), drawn (its body's scale
 * against life), back (the camera's distance, against the sparrow's), ground, fast (metres a second on foot), air, dash
 * (flying), floats, dives }. The walk's own sparrow is drawn 1.8 times life, to be seen from behind; the bigger the bird the
 * less it needs that, so a mallard is about twice the sparrow, not three times.
 */
export function gaitOf(B) {
  const size = sizeOf(B), girth = size ** 0.65, floats = B.habit === "float", foot = { run: 1.25, walk: 0.75, float: 0.6 }[B.habit] || 1;
  return {
    size, girth, drawn: (1.8 * girth) / size, back: Math.max(0.85, girth) ** 0.85,
    ground: 2 * foot, fast: 4.2 * foot, air: floats ? 9 : 7.5, dash: floats ? 18 : 15,
    floats, dives: !!B.look.dives,
  };
}

/** The start of its song, about `long` seconds of it: what it says in passing. At least one note. */
export function callOf(voice, long = 0.45) {
  const out = [];
  let s = 0;
  for (const n of voice) { if (out.length && s + n[3] > long) break; out.push(n); s += n[3] + n[4]; }
  return out;
}
