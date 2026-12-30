// Which thing you mean, in a room where a dozen are in reach.
//
// Out in a street the nearest thing will do. On a laid table it won't: the table is always nearest, because you're
// standing on it, and the spoon never gets a word in. So in a room a small thing beats a big one, a thing you face beats
// one behind you, and a thing that has just spoken waits its turn, so pressing E again moves on to the next.
//
// Pure, so Node can test it: tools/sparrow/closeby.test.mjs.

/** How long a thing that has spoken stands back, in seconds; and how long the very last one does. */
export const TURN = 30, LAST = 8;

/** Lower is likelier: `away` (m) to its box, its `size` (the box's diagonal, m), `facing` (1 ahead of you, -1 behind), and `since` it last spoke (s). */
export function pull({ away, size, facing, since = Infinity }) {
  return away + 0.22 * Math.min(size, 3) - 0.35 * facing + 0.9 * Math.max(0, 1 - since / TURN) + 0.6 * Math.max(0, 1 - since / LAST);
}

/** One of each: six bowls say the same thing, so only the likeliest of them counts. `found` is sorted, likeliest first. */
export function onePerSaying(found) {
  const said = new Set();
  return found.filter(({ el }) => !el.facts || (!said.has(el.facts) && said.add(el.facts)));
}

/** Seconds to read some lines aloud in your head, for a tour's stop: no shorter than a look round, no longer than you'd stand. */
export function readingTime(lines) {
  const words = lines.filter(Boolean).join(" ").split(/\s+/).filter(Boolean).length;
  return Math.min(15, Math.max(7, 3 + words / 3));
}
