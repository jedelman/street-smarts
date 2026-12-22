// Buildings as they stand, streamed: a site whose buildings were measured (site.json's `buildings`) keeps only a plain mass
// for each in its model, and their records (roofs from a laser survey, fronts read from photographs) in tiles, an index of
// them in buildings.json. The tiles nearest you come first, and ahead of the way you're going; until one lands, and wherever
// one can't be fetched, its masses stand there, solid. buildings.js, shared with the Ghent Streets parcel explorer
// (jason-edelman.org/ghent-streets/explorer/buildings.js: change it there, then copy it here), turns a record into walls,
// roofs, windows and porches. Close to you all of that is drawn, in its own materials; farther off, the same building
// without window frames, railings and steps, in two draws a tile, which is also what you bump into, perch on and touch.
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { Buf, KEYS, addBuilding, buffers, materials } from "./buildings.js";
import { seeThrough } from "./seethrough.js";
import { nextTile } from "./tiles.js";

const NEAR_M = 80, KEEP_M = 130; // a tile nearer than NEAR_M gets its full drawing; past KEEP_M that's thrown away
const AHEAD_S = 4; // seconds: a tile counts as near as you'll be to it this long from now, going as you're going
const EMPTY = { E: [], J: [], O: [], C: [], P: [], K: [] };

/** Walls darken a little toward the ground, as the walk's others do (model.js shadeWalls). */
function grounded(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vWall, vUp;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWall = 1.0 - abs(normalize(objectNormal).y);\nvUp = (modelMatrix * vec4(transformed, 1.0)).y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWall, vUp;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, mix(0.74, 1.0, smoothstep(0.0, 2.6, vUp)), vWall);");
  };
  return seeThrough(material);
}

/** A collider from position arrays, each with the element its vertices belong to (what a hit there touches). */
function solid(parts) {
  const nv = parts.reduce((s, p) => s + p.pos.length / 3, 0), ni = parts.reduce((s, p) => s + p.idx.length, 0);
  const pos = new Float32Array(nv * 3), el = new Float32Array(nv), idx = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const p of parts) {
    pos.set(p.pos, v * 3);
    el.set(p.el, v);
    for (let k = 0; k < p.idx.length; k++) idx[i + k] = p.idx[k] + v;
    v += p.pos.length / 3; i += p.idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("element", new THREE.BufferAttribute(el, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  return { bvh: new MeshBVH(g, { targetLeafSize: 8 }), box: g.boundingBox.clone() };
}

/**
 * The site's buildings, streamed into `scene`. `index` is buildings.json, `base` its address, `site.masses` the plain
 * masses the model kept apart (element -> [{ pos, color }]). Puts each tile's collider in `site.solids`.
 */
export function streamBuildings(scene, site, index, base, { coarse = false, saveData = false, groundAt, onSwap = null } = {}) {
  const M = materials(false);
  for (const k of KEYS) grounded(M[k]);
  const plain = grounded(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const REACH = saveData ? 260 : coarse ? 600 : Infinity; // how far from you a tile is worth fetching (metres)
  const DROP = REACH * 1.5; // and past this, worth forgetting
  const AT_ONCE = coarse ? 4 : 6;
  const root = new THREE.Group();
  scene.add(root);
  const put = (group, geometry, material) => {
    const m = new THREE.Mesh(geometry, material);
    m.matrixAutoUpdate = false;
    group.add(m);
  };

  const tiles = index.tiles.map((q) => {
    const t = { url: new URL(q.file, base).href, els: q.els, flat: [q.box[0], -q.box[3], q.box[2], -q.box[1]], state: "idle", tries: 0, recs: null, far: null, near: null, green: null };
    // its masses: one mesh, and a collider
    const pos = [], col = [], el = [];
    for (const e of q.els) for (const p of site.masses.get(e) || []) {
      const c = p.color;
      for (let i = 0; i < p.pos.length; i += 3) { pos.push(p.pos[i], p.pos[i + 1], p.pos[i + 2]); col.push(c.r, c.g, c.b); el.push(e); }
    }
    t.mass = new THREE.Group();
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(col), 3));
      g.computeVertexNormals();
      put(t.mass, g, plain);
      t.massSolid = { ...solid([{ pos, el, idx: Array.from({ length: pos.length / 3 }, (_, i) => i) }]), tile: t };
      site.solids.push(t.massSolid);
    }
    root.add(t.mass);
    t.box = t.massSolid ? t.massSolid.box.clone() : new THREE.Box3(new THREE.Vector3(t.flat[0], 0, t.flat[1]), new THREE.Vector3(t.flat[2], 2, t.flat[3]));
    return t;
  });
  const boxOf = new Map(); // element -> its mass's box, for when a tile is forgotten
  for (const t of tiles) for (const e of t.els) boxOf.set(e, site.elements[e].box);

  const setSolid = (t, s) => {
    const i = site.solids.findIndex((x) => x.tile === t);
    if (i >= 0) site.solids.splice(i, 1);
    if (s) site.solids.push(s);
  };
  /** A tile's records, drawn plainly, in place of its masses. */
  const raise = (t) => {
    const walls = new Buf(), glass = new Buf(), spans = [];
    const B = Object.fromEntries(KEYS.map((k) => [k, k === "glass" || k === "lit" ? glass : walls]));
    t.recs.forEach((r, i) => { const v0 = walls.n; addBuilding(B, r, false, { plain: true }); spans.push([t.of[i], v0, walls.n]); });
    t.far = new THREE.Group();
    if (walls.idx.length) put(t.far, walls.geometry(), plain);
    if (glass.idx.length) put(t.far, glass.geometry(), M.glass);
    root.add(t.far);
    if (walls.idx.length) {
      const el = new Float32Array(walls.n), boxes = new Map(), v = new THREE.Vector3();
      for (const [e, a, b] of spans) {
        if (!boxes.has(e)) boxes.set(e, new THREE.Box3());
        for (let i = a; i < b; i++) { el[i] = e; boxes.get(e).expandByPoint(v.fromArray(walls.pos, i * 3)); }
      }
      for (const [e, box] of boxes) { site.elements[e].box = box; site.elements[e].center = box.getCenter(new THREE.Vector3()); }
      const s = { ...solid([{ pos: walls.pos, el, idx: walls.idx }]), tile: t };
      setSolid(t, s);
      t.box.copy(s.box);
    }
    if (t.shrubs || t.hedges) { t.green = buildShrubs(t, groundAt); if (t.green) root.add(t.green); }
    t.mass.visible = false;
    t.state = "up";
    if (onSwap) onSwap(t);
  };
  const strike = (t) => { root.remove(t.near); for (const m of t.near.children) m.geometry.dispose(); t.near = null; };
  const forget = (t) => {
    if (t.near) strike(t);
    root.remove(t.far); for (const m of t.far.children) m.geometry.dispose();
    if (t.green) { root.remove(t.green); t.green.dispose(); }
    t.far = t.green = t.recs = null;
    for (const e of t.els) { const b = boxOf.get(e); site.elements[e].box = b; site.elements[e].center = b.isEmpty() ? null : b.getCenter(new THREE.Vector3()); }
    setSolid(t, t.massSolid || null);
    t.mass.visible = true;
    t.state = "idle";
    if (onSwap) onSwap(t);
  };
  const full = (t) => {
    const B = buffers();
    for (const r of t.recs) addBuilding(B, r, false, {});
    t.near = new THREE.Group();
    for (const k of KEYS) if (B[k].idx.length) put(t.near, B[k].geometry(), M[k]);
    root.add(t.near);
  };

  let asking = 0;
  const ask = (t) => {
    t.state = "asked"; asking++;
    return fetch(t.url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((d) => {
      t.recs = (d.recs || []).map((r) => ({ ...EMPTY, ...r })); t.of = d.of || []; t.shrubs = d.shrubs; t.hedges = d.hedges;
      t.state = "here";
    }).catch(() => { // try again in a while, and after three goes leave its masses standing
      t.state = ++t.tries < 3 ? "waiting" : "failed";
      if (t.state === "waiting") setTimeout(() => { t.state = "idle"; }, 1500 * t.tries);
    }).finally(() => { asking--; });
  };
  const flat = (t, p) => Math.hypot(Math.max(t.flat[0] - p.x, 0, p.x - t.flat[2]), Math.max(t.flat[1] - p.z, 0, p.z - t.flat[3]));
  const ahead = new THREE.Vector3(), scale = coarse ? 0.7 : 1;
  return {
    root, tiles,
    get counts() { const c = {}; for (const t of tiles) c[t.state] = (c[t.state] || 0) + 1; c.near = tiles.filter((t) => t.near).length; return c; },
    /** Every tile within `r` metres of `p`, drawn (what can't be fetched, or takes longer than `ms`, isn't waited for). */
    async ready(p, r, ms = 4000) {
      const mine = tiles.filter((t) => flat(t, p) < r), until = performance.now() + ms;
      while (performance.now() < until) {
        for (const t of mine) { if (t.state === "idle" && asking < AT_ONCE * 2) ask(t); if (t.state === "here") raise(t); }
        if (mine.every((t) => t.state === "up" || t.state === "failed")) return true;
        await new Promise((ok) => setTimeout(ok, 16));
      }
      return false;
    },
    /** Whether every tile within `r` metres of `p` is drawn, and fully where it's near enough to be (for photographs). */
    settled(p, r) { return tiles.every((t) => t.state === "failed" || (flat(t, p) > r || flat(t, p) > REACH || t.state === "up") && (t.near || !t.recs || !t.recs.length || t.box.distanceToPoint(p) >= NEAR_M * scale)); },
    /** Once a frame: ask for what's wanted, and spend a few milliseconds drawing what has come. (`all`: no budget.) */
    update(camera, at, vel, all = false) {
      ahead.copy(at).addScaledVector(vel, AHEAD_S);
      while (asking < AT_ONCE) { const t = nextTile(tiles, at, ahead, REACH); if (!t) break; ask(t); }
      const t0 = performance.now();
      let raw = null, rd = Infinity, bare = null, bd = NEAR_M * scale;
      for (const t of tiles) {
        if (t.state === "here") { const d = flat(t, at); if (d < rd) { rd = d; raw = t; } }
        if (t.state !== "up") continue;
        t.d = t.box.distanceToPoint(camera.position);
        if (t.near && t.d > KEEP_M * scale) strike(t);
        else if (!t.near && t.recs.length && t.d < bd) { bd = t.d; bare = t; }
        if (flat(t, at) > DROP) forget(t);
      }
      if (all) { for (const t of tiles) { if (t.state === "here") raise(t); if (t.state === "up" && !t.near && t.recs.length && t.d < NEAR_M * scale) full(t); } }
      else { // what's nearest you first, whichever of the two it wants; the other too if there's time left in the frame
        const jobs = [raw && [rd, raise, raw], bare && [bd, full, bare]].filter(Boolean).sort((p, q) => p[0] - q[0]);
        for (const [, job, t] of jobs) { if (performance.now() - t0 < 4) job(t); }
      }
      for (const t of tiles) {
        if (t.far) t.far.visible = !t.near;
        if (t.green) t.green.visible = t.green.boundingSphere.distanceToPoint(camera.position) < 320 * scale;
      }
    },
  };
}

let SHRUB = null;
function shrub() {
  if (SHRUB) return SHRUB;
  const unit = new THREE.IcosahedronGeometry(1, 1), p = unit.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { // lumpy, the same at each shared corner
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 7.1 + v.y * 3.3) * Math.cos(v.z * 5.7 - v.y * 2.1);
    v.multiplyScalar(1 + 0.09 * n);
    p.setXYZ(i, v.x, Math.max(v.y, -0.75), v.z);
  }
  unit.computeVertexNormals();
  SHRUB = { unit, material: seeThrough(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true })) };
  return SHRUB;
}
/** Shrubs and hedges where a survey found them: [x, y, radius, height] and [x0, y0, x1, y1, width, height], y north. */
function buildShrubs({ shrubs, hedges }, groundAt) {
  const { unit, material } = shrub(), v = new THREE.Vector3();
  const GREENS = ["#4a5f35", "#3f5730", "#56683a", "#5f6b41", "#3a4f33"].map((c) => new THREE.Color(c));
  const hash = (a, b) => { const q = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return q - Math.floor(q); };
  const at = [];
  for (const [x, y, r, h] of shrubs || []) at.push([x, y, r, h, hash(x, y) * Math.PI]);
  for (const [x0, y0, x1, y1, w, h] of hedges || []) { // a hedge: a row of them, close enough to touch
    const l = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(l / (w * 0.6)));
    for (let i = 0; i <= n; i++) at.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, w * 0.58, h, i]);
  }
  if (!at.length) return null;
  const im = new THREE.InstancedMesh(unit, material, at.length);
  const m = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), size = new THREE.Vector3();
  at.forEach(([x, y, r, h, yaw], i) => {
    const g = groundAt(x, -y), ry = h / 1.72;
    im.setMatrixAt(i, m.compose(v.set(x, g + ry * 0.72, -y), Q.setFromAxisAngle(up, yaw), size.set(r, ry, r)));
    im.setColorAt(i, c.copy(GREENS[Math.floor(hash(y, x) * 5) % 5]).multiplyScalar(0.85 + 0.3 * hash(x + 1, y)));
  });
  im.computeBoundingSphere();
  im.matrixAutoUpdate = false;
  return im;
}
