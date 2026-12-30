// Take a street out of the Ghent walk: the ground, houses and trees round one spot, as they stand today, turned to a building's own frame.
//
//   python ../ghent/build.py; python ../ghent/build.py --baseline work/base.glb        the walk, and Ghent before the changes to its streets
//   node street.mjs work/ X Z TURN [RADIUS]                                            writes work/today.json, for street.py
//
// X and Z are the building's middle in the walk (metres; z runs south), TURN how many degrees west of true south its own south faces. Houses come straight from
// the survey's records (data/ghent/buildings.json), drawn by the walk's own buildings.js. One standing on the spot itself is left out, since the room replaces it.
import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), PUBLIC = path.join(ROOT, "public");
const work = path.resolve(process.argv[2]), [X, Z, TURN, RADIUS = 75] = process.argv.slice(3).map(Number);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp" };
const INSTEAD = {
  "/sites/ghent-streets/model.glb": path.join(work, "base.glb"),
  "/sites/ghent-streets/trees.bin": path.join(work, "base-trees.bin"),
  "/records.json": path.join(ROOT, "data/ghent/buildings.json"),
};
const server = http.createServer(async (ask, answer) => {
  let url = path.posix.normalize(decodeURIComponent(ask.url.split("?")[0]));
  if (url.endsWith("/")) url += "index.html";
  try {
    let body = await readFile(INSTEAD[url] || path.join(PUBLIC, url));
    if (url === "/sites/ghent-streets/buildings.json") { // only the tiles near the spot (their boxes are in survey metres: y runs north)
      const index = JSON.parse(body), away = (v, low, high) => Math.max(low - v, 0, v - high);
      index.tiles = index.tiles.filter(({ box: [x0, y0, x1, y1] }) => Math.hypot(away(X, x0, x1), away(-Z, y0, y1)) < RADIUS);
      body = JSON.stringify(index);
    }
    answer.writeHead(200, { "content-type": TYPES[path.extname(url)] || "application/octet-stream" }).end(body);
  } catch { answer.writeHead(404).end(); }
}).listen(0, "127.0.0.1");

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on("pageerror", (e) => console.error("the page:", e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/ghent/?debug`);
  await page.waitForFunction("window.__walk", null, { timeout: 120000 });
  await page.evaluate(([x, z]) => __walk.warp({ stand: [x - 6, z + 15], look: [x, 1, z] }), [X, Z]);
  // Then the opening shot has to come down from the sky, since what's drawn depends on how far off the camera is, and the trees grow their limbs.
  await page.waitForFunction(() => {
    const w = __walk;
    return w.camera.position.distanceTo(w.bird.pos) < 30 && w.trees.settled(w.camera) && w.buildings.tiles.every((t) => t.state === "up" || t.state === "failed");
  }, null, { timeout: 90000 });
  const out = await page.evaluate(lift, [X, Z, TURN, RADIUS]);
  await writeFile(path.join(work, "today.json"), JSON.stringify(out));
  console.log(`${new Set(out.houses.map((h) => h.i)).size} houses, ${out.parts.length} other things`);
} finally {
  await browser.close();
  server.close();
}

async function lift([X, Z, TURN, RADIUS]) {
  const walk = window.__walk, V = walk.bird.pos.constructor, turn = (TURN * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
  const pack = (a) => { const u = new Uint8Array(new Float32Array(a).buffer); let r = ""; for (let i = 0; i < u.length; i += 32768) r += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(r); };
  const own = (x, y, z) => [(x - X) * c + (z - Z) * s, y, -(x - X) * s + (z - Z) * c];
  const scene = walk.site.meshes[0].parent, parts = [], v = new V(), m = scene.matrixWorld.clone();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.position || o.renderOrder < -5) return;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mat.type === "ShaderMaterial" || (mat.map && mat.transparent)) return;
    const { position, color } = o.geometry.attributes, ix = o.geometry.index, n = ix ? ix.count : position.count, P = [], C = [];
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      let tint = [1, 1, 1];
      if (o.isInstancedMesh) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
        v.setFromMatrixPosition(m);
        if (Math.hypot(v.x - X, v.z - Z) > RADIUS + 4) continue;
        if (o.instanceColor) tint = [o.instanceColor.getX(i), o.instanceColor.getY(i), o.instanceColor.getZ(i)];
      } else m.copy(o.matrixWorld);
      for (let t = 0; t < n; t += 3) {
        const tri = [];
        let near = false;
        for (let j = 0; j < 3; j++) {
          v.fromBufferAttribute(position, ix ? ix.getX(t + j) : t + j).applyMatrix4(m);
          tri.push(...own(v.x, v.y, v.z));
          near ||= Math.hypot(v.x - X, v.z - Z) < RADIUS;
        }
        if (!near) continue;
        const q = ix ? ix.getX(t) : t, paint = mat.vertexColors && color ? [color.getX(q), color.getY(q), color.getZ(q)] : [1, 1, 1];
        P.push(...tri);
        C.push(...["r", "g", "b"].map((k, j) => (mat.color ? mat.color[k] : 0.5) * paint[j] * tint[j]));
      }
    }
    if (!P.length) return;
    const names = (k) => (o.userData[k] ? [...o.userData[k]] : null);
    parts.push({ info: { mat: mat.type, vc: !!mat.vertexColors, map: !!mat.map, inst: o.isInstancedMesh ? o.count : 0, tri: n / 3, groups: names("groups"), kinds: names("kinds") }, P: pack(P), C: pack(C) });
  });

  const { buffers, addBuilding, KEYS } = await import("/sparrow/buildings.js"), { recs } = await (await fetch("/records.json")).json(), houses = [];
  recs.forEach((r, i) => {
    const d = Math.hypot(r.o[0] - X, -r.o[1] - Z);
    if (d < 3 || d > RADIUS + 25) return;
    const B = buffers();
    addBuilding(B, { E: [], J: [], O: [], C: [], P: [], K: [], ...r }, false, { plain: d > 60 });
    for (const k of KEYS) {
      const b = B[k], P = [], C = [];
      if (!b.idx.length) continue;
      for (const q of b.idx) { P.push(...own(b.pos[q * 3], b.pos[q * 3 + 1], b.pos[q * 3 + 2])); C.push(b.col[q * 3], b.col[q * 3 + 1], b.col[q * 3 + 2]); }
      houses.push({ i, k, d, P: pack(P), C: pack(C) });
    }
  });
  return { houses, parts };
}
