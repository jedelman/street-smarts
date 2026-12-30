// Touches Ghent in 600 places and works out, from the plan and the web walk's drawing alone, what's there and whose it is.
// The Unreal tests then touch the same places. Doesn't use pack.mjs, so a mistake there can't hide.
// Usage: node truth.mjs OUT.json [SITE]
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), site = path.resolve(process.argv[3] ?? path.join(root, "public/sites/ghent-streets"));
registerHooks({ resolve: (s, c, next) => (s === "three" ? { url: pathToFileURL(path.join(root, "public/lib/three-0.185.1/three.module.min.js")).href, shortCircuit: true } : next(s, c)) });
const { addBuilding, buffers } = await import(pathToFileURL(path.join(root, "public/sparrow/buildings.js")).href);
const model = fs.readFileSync(path.join(site, "model.glb")), about = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12))).nodes[0].extras.streetSmarts;
let seed = 12; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

const houses = [];
for (const tile of JSON.parse(fs.readFileSync(path.join(site, "buildings.json"))).tiles) {
  const d = JSON.parse(fs.readFileSync(path.join(site, tile.file)));
  (d.recs || []).forEach((r, i) => {
    const B = buffers(), own = d.of[i], tris = [], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    addBuilding(B, { E: [], J: [], O: [], C: [], P: [], K: [], ...r }, false, { plain: false });
    for (const b of Object.values(B)) for (const v of b.idx) for (let a = 0; a < 3; a++) { const q = b.pos[v * 3 + a]; tris.push(q); lo[a] = Math.min(lo[a], q); hi[a] = Math.max(hi[a], q); }
    if (tris.length) houses.push({ who: about.strings[about.elements[(Array.isArray(own) ? own : [own])[0]][about.fields.indexOf("source")]], tris: Float64Array.from(tris), lo, hi });
  });
}

// how far along a..b each triangle is met
function meets(house, a, d, found) {
  for (let i = 0; i < 3; i++) if (Math.min(a[i], a[i] + d[i]) > house.hi[i] || Math.max(a[i], a[i] + d[i]) < house.lo[i]) return;
  const t = house.tris;
  for (let i = 0; i < t.length; i += 9) {
    const e = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]], f = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]];
    const p = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]], det = e[0] * p[0] + e[1] * p[1] + e[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [a[0] - t[i], a[1] - t[i + 1], a[2] - t[i + 2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const far = (f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det;
    if (far >= 0 && far <= 1) found.push([far, house.who]);
  }
}
const spots = [];
for (let tries = 0; spots.length < 600 && tries < 6000; tries++) {
  const h = houses[Math.floor(rnd() * houses.length)], i = Math.floor(rnd() * (h.tris.length / 9)) * 9, t = h.tris.subarray(i, i + 9);
  const mid = [0, 1, 2].map((a) => (t[a] + t[a + 3] + t[a + 6]) / 3), u = [0, 1, 2].map((a) => t[a + 3] - t[a]), w = [0, 1, 2].map((a) => t[a + 6] - t[a]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n); if (l < 0.02) continue;   // big enough to hit fairly
  // half from the sky, half straight at a wall from 5 m out
  const down = spots.length % 2 === 0, side = rnd() < 0.5 ? 1 : -1;
  if (down ? Math.abs(n[1] / l) < 0.1 : Math.abs(n[1] / l) > 0.1) continue;   // looking straight along a wall's face, there's no right answer
  const from = down ? [mid[0], 80, mid[2]] : mid.map((v, a) => v + side * n[a] / l * 5), to = down ? [mid[0], -1, mid[2]] : mid.map((v, a) => v - side * n[a] / l * 0.2);
  const d = to.map((v, a) => v - from[a]), found = []; for (const o of houses) meets(o, from, d, found);
  if (!found.length) continue;
  found.sort((a, b) => a[0] - b[0]); const long = Math.hypot(...d), first = found[0][0] * long;
  const unreal = (p) => [p[0] * 100, p[2] * 100, p[1] * 100];
  // two walls within 2 cm of each other are a tie, and either is a right answer
  spots.push({ from: unreal(from), to: unreal(to), far: first * 100, who: [...new Set(found.filter((f) => f[0] * long - first < 0.02).map((f) => f[1]))] });
}
fs.writeFileSync(process.argv[2], JSON.stringify(spots));
console.log(`${spots.length} spots on ${new Set(spots.flatMap((s) => s.who)).size} buildings`);
