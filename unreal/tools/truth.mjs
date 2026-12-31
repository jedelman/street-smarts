// Touches Ghent in 900 places, 600 on buildings and 300 on trees, and works out, from the plan and the web walk's drawing alone, what's there and whose it is.
// The Unreal tests then touch the same places. Doesn't use pack.js, land.js or trees.js (the ones in public/place), so a mistake there can't hide.
// Usage: node truth.mjs OUT.json [SITE]
import fs from "node:fs";
import path from "node:path";
import { PUBLIC, addBuilding, buffers, growTree, treeOf, unpackClumps } from "./three.mjs";

const site = path.resolve(process.argv[3] ?? path.join(PUBLIC, "sites/ghent-streets"));
const model = fs.readFileSync(path.join(site, "model.glb")), long = model.readUInt32LE(12), gltf = JSON.parse(model.subarray(20, 20 + long)), about = gltf.nodes[0].extras.streetSmarts;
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

// Trees, touched from straight above. What there is to touch of a clump of leaves has eight flat sides, and reaches 0.88 of the way out (HOLD in public/sparrow/trees.js), so how high it is over any spot is simple to say.
const floats = (i) => { const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], at = 28 + long + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return Array.from({ length: a.count * 3 }, (_, n) => model.readFloatLE(at + n * 4)); };
const crowns = gltf.nodes.find((n) => n.extensions?.EXT_mesh_gpu_instancing && /crown/.test(JSON.stringify(gltf.materials[gltf.meshes[n.mesh].primitives[0].material].name)));
const { TRANSLATION, SCALE } = crowns.extensions.EXT_mesh_gpu_instancing.attributes, at = floats(TRANSLATION), half = floats(SCALE), first = crowns.extras?.elementBase ?? gltf.meshes[crowns.mesh].extras.elementBase;
const shapes = unpackClumps(fs.readFileSync(path.join(site, "trees.bin"))), field = (e, name) => about.elements[e][about.fields.indexOf(name)], text = (e, name) => about.strings[field(e, name)] ?? null, clumps = [];
shapes.forEach((shape, i) => { const e = first + i, tree = growTree(treeOf({ at: at.slice(i * 3, i * 3 + 3), half: half.slice(i * 3, i * 3 + 3), kind: text(e, "kind"), species: text(e, "typology"), dbh: field(e, "floors"), clumps: shape }).spec); for (const c of tree.clumps) clumps.push({ x: c.x, z: -c.y, up: c.z, w: c.w * 0.88, v: c.v * 0.88, who: text(e, "source") }); });
for (let n = 0; n < 300; n++) {
  const c = clumps[Math.floor(rnd() * clumps.length)], x = c.x + (rnd() - 0.5) * c.w * 0.8, z = c.z + (rnd() - 0.5) * c.w * 0.8;
  const tops = clumps.map((o) => [o.up + o.v * (1 - (Math.abs(x - o.x) + Math.abs(z - o.z)) / o.w), o]).filter(([top, o]) => top > o.up), top = Math.max(...tops.map(([t]) => t));
  spots.push({ tree: true, from: [x * 100, z * 100, 8000], to: [x * 100, z * 100, -100], far: 8000 - top * 100, who: [...new Set(tops.filter(([t]) => top - t < 0.02).map(([, o]) => o.who))] });
}
fs.writeFileSync(process.argv[2], JSON.stringify(spots));
console.log(`${spots.length} spots on ${new Set(spots.flatMap((s) => s.who)).size} buildings and trees`);
