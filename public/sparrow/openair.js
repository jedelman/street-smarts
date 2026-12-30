// The open air of a small place, for finding a way through it: under a roof and round a doorway, where flying over the
// top (main.js's surveyRoute) goes nowhere. The place is cut into cells; a cell is open if a bird fits there. Pure, so
// tools/sparrow/openair.test.mjs tests it in Node.

/**
 * box: { min: [x, y, z], max: [x, y, z] }. fits(x, y, z): whether a bird fits there. clear(a, b): whether it can go
 * straight from a to b ([x, y, z] each). -> { open, way(a, b) }, `way` giving the turns to make on the way to b, b last,
 * or null where there's no way through.
 */
export function openAir(box, fits, clear, step = 0.4) {
  const n = [0, 1, 2].map((k) => Math.max(1, Math.ceil((box.max[k] - box.min[k]) / step)));
  const at = (i, k) => box.min[k] + (i + 0.5) * step;
  const id = (x, y, z) => (y * n[2] + z) * n[0] + x;
  const place = (c) => { const x = c % n[0], r = (c - x) / n[0], z = r % n[2]; return [at(x, 0), at((r - z) / n[2], 1), at(z, 2)]; };
  const open = new Uint8Array(n[0] * n[1] * n[2]);
  for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++) if (fits(at(x, 0), at(y, 1), at(z, 2))) open[id(x, y, z)] = 1;

  /** The open cells nearest `p` that it can be reached from in a straight line, nearest first; a few are plenty. */
  function near(p, many = 6) {
    const c = p.map((v, k) => Math.min(n[k] - 1, Math.max(0, Math.floor((v - box.min[k]) / step)))), found = [];
    for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const x = c[0] + dx, y = c[1] + dy, z = c[2] + dz;
      if (x < 0 || y < 0 || z < 0 || x >= n[0] || y >= n[1] || z >= n[2] || !open[id(x, y, z)]) continue;
      const q = [at(x, 0), at(y, 1), at(z, 2)];
      found.push([Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), id(x, y, z), q]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const out = found.filter(([, , q], i) => i < 60 && clear(p, q)).slice(0, many);
    return (out.length ? out : found.slice(0, 1)).map(([d, cell]) => [cell, d]);
  }

  function way(a, b) {
    if (clear(a, b)) return [b];
    const goals = new Map(near(b)), cost = new Map(), back = new Map(), done = new Set();
    if (!goals.size) return null;
    const heap = [];
    const push = (c, f) => { heap.push([f, c]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], end = heap.pop();
      if (heap.length) { heap[0] = end; let i = 0; for (;;) { let s = i; for (const q of [2 * i + 1, 2 * i + 2]) if (q < heap.length && heap[q][0] < heap[s][0]) s = q; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } }
      return top;
    };
    const left = (c) => { const p = place(c); return Math.hypot(p[0] - b[0], p[1] - b[1], p[2] - b[2]); };
    for (const [c, d] of near(a)) { cost.set(c, d); push(c, d + left(c)); }
    let end = -1;
    while (heap.length) {
      const [, c] = pop();
      if (done.has(c)) continue;
      done.add(c);
      if (goals.has(c)) { end = c; break; }
      const x = c % n[0], r = (c - x) / n[0], z = r % n[2], y = (r - z) / n[2];
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, Z = z + dz;
        if ((!dx && !dy && !dz) || X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
        const q = id(X, Y, Z);
        if (!open[q] || done.has(q)) continue;
        // No cutting a corner: every cell a slanting step brushes has to be open too.
        if ((dx && !open[id(X, y, z)]) || (dy && !open[id(x, Y, z)]) || (dz && !open[id(x, y, Z)])) continue;
        const g = cost.get(c) + step * Math.hypot(dx, dy, dz);
        if (g < (cost.get(q) ?? Infinity)) { cost.set(q, g); back.set(q, c); push(q, g + left(q)); }
      }
    }
    if (end < 0) return null;
    const cells = [];
    for (let c = end; c !== undefined; c = back.get(c)) cells.push(place(c));
    cells.reverse().push(b);
    // Pull it tight: from each turn, straight to the last one in sight.
    const out = [];
    for (let i = -1; i < cells.length - 1;) {
      const p = i < 0 ? a : cells[i];
      let j = cells.length - 1;
      while (j > i + 1 && !clear(p, cells[j])) j--;
      out.push(cells[j]);
      i = j;
    }
    return out;
  }
  return { open: open.reduce((s, v) => s + v, 0), way };
}
