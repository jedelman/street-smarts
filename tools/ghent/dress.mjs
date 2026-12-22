// The car-free change's new buildings as records (standing.py): five floors, homes looking out front and back, open
// galleries on the court side joining two stairs, as Ghent Streets' patterns page draws them. newbuild.mjs is that site's
// generator (jason-edelman.org/ghent-streets/explorer/newbuild.js: change it there, then copy it here).
//   node tools/ghent/dress.mjs < jobs.json > records.json      [{ ring, sides }] -> [[record, …], …]
import { readFileSync } from "node:fs";
import { bars, section, seedAt } from "./newbuild.mjs";

const jobs = JSON.parse(readFileSync(0, "utf8"));
const out = jobs.map(({ ring, sides }) => {
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { a, n: [d[1], -d[0]], kind: sides[i] };
  });
  // the edge of the whole building a front's wall lies on
  const side = (p, n) => {
    let best = null;
    for (const e of edges) {
      const t = e.n[0] * n[0] + e.n[1] * n[1];
      if (t < 0.9) continue;
      const off = Math.abs((p[0] - e.a[0]) * e.n[0] + (p[1] - e.a[1]) * e.n[1]);
      if (!best || off < best.off) best = { off, kind: e.kind };
    }
    return best && best.off < 0.5 ? best.kind : "blind";
  };
  const straight = ring.length === 4 && edges.every((e, i) => Math.abs(e.n[0] * edges[(i + 1) % 4].n[0] + e.n[1] * edges[(i + 1) % 4].n[1]) < 0.03);
  return straight ? bars([{ ring }], { side, floors: 5 }) : [section({ ring, side, floors: 5, seed: seedAt(...ring[0]) })];
});
process.stdout.write(JSON.stringify(out));
