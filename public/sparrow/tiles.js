// The order a site's building tiles are fetched in (measured.js). Pure: tools/sparrow/tiles.test.mjs tests it in Node.

/** Which tile to fetch next: the nearest unasked-for one within `reach` of where you are or will be, or null. Pure. */
export function nextTile(tiles, at, ahead, reach = Infinity) {
  const from = (b, p) => Math.hypot(Math.max(b[0] - p.x, 0, p.x - b[2]), Math.max(b[1] - p.z, 0, p.z - b[3]));
  let best = null, bd = reach;
  for (const t of tiles) {
    if (t.state !== "idle") continue;
    const d = Math.min(from(t.flat, at), from(t.flat, ahead));
    if (d < bd || (d === bd && !best)) { bd = d; best = t; }
  }
  return best;
}
