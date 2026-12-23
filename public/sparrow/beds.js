// The green streets' planting (bedplan.js says what grows where): evergreen mounds, twiggy shrubs hung with berries,
// grasses gone gold and copper, ferns. Each clump is drawn close up as leaves and blades, and from further off as a
// simpler shape of the same size and color. All of it ours, drawn from what the regional guide says of each plant.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clumpGeometry } from "./grove.js";
import { planBeds, rngOf, PLANTS } from "./bedplan.js";

const CHUNK = 24; // metres: one draw per kind of plant per square this size

// ---------------------------------------------------------------- the plants, one unit high and wide, standing on y = 0
/** Blades or twigs from one foot: `bend` how far they lean out, `tip` a seed head's share of the height, pale. */
function blades(n, { thin, bend, bow, spread = 0.12, tip = 0, dark = 0.55, seed = 9 }) {
  const rnd = rngOf(seed), pos = [], col = [];
  const tri = (a, b, c, light) => { for (const [v, l] of [[a, light[0]], [b, light[1]], [c, light[2]]]) { pos.push(...v); col.push(l, l, l); } };
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rnd() * 0.5, out = bend * (0.25 + 0.75 * rnd()), h = 0.72 + 0.28 * rnd(), foot = spread * rnd(), c = Math.cos(a), s = Math.sin(a), w = thin * (0.7 + 0.6 * rnd());
    const at = (r, y, side) => [c * r - s * w * side, y, s * r + c * w * side];
    const r0 = foot, r1 = foot + out * 0.32, r2 = foot + out, y1 = h * (0.6 + bow * 0.1), y2 = h * (1 - bow * 0.35), pale = 0.85 + 0.3 * rnd();
    tri(at(r0, 0, -1), at(r0, 0, 1), at(r1, y1, 1), [dark, dark, pale]); tri(at(r0, 0, -1), at(r1, y1, 1), at(r1, y1, -1), [dark, pale, pale]);
    tri(at(r1, y1, -1), at(r1, y1, 1), at(r2, y2, 0), [pale, pale, pale * 1.1]);
    if (tip) { // its seed head: a slim diamond at the end
      const r3 = r2 + out * 0.1, y3 = y2 + tip * 0.4, y0 = y2 - tip * 0.6, q = (r, y, k) => [c * r - s * thin * 2.4 * k, y, s * r + c * thin * 2.4 * k];
      tri(q(r2 - out * 0.12, y0, 0), q(r2, y2, 1), q(r2, y2, -1), [1.25, 1.35, 1.35]); tri(q(r2, y2, 1), q(r3, y3, 0), q(r2, y2, -1), [1.35, 1.45, 1.35]);
    }
  }
  return finish(pos, col);
}
/** Fronds arching out and over, broad in the middle. */
function fronds(n, seed = 5) {
  const rnd = rngOf(seed), pos = [], col = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, c = Math.cos(a), s = Math.sin(a), L = 0.42 + 0.12 * rnd(), top = 0.75 + 0.25 * rnd(), w = 0.075;
    const P = [[0.03, 0, 0.2], [L * 0.45, top * 0.8, 1], [L * 0.85, top, 0.8], [L * 1.25, top * 0.72, 0]];
    for (let k = 0; k < 3; k++) {
      const [r0, y0, w0] = P[k], [r1, y1, w1] = P[k + 1], v = (r, y, q) => [c * r - s * w * q, y - Math.abs(q) * 0.03, s * r + c * w * q], l = [0.6, 0.9, 1.1][k], m = [0.9, 1.1, 1.2][k];
      for (const [q, light] of [[[v(r0, y0, -w0), v(r0, y0, w0), v(r1, y1, w1)], [l, l, m]], [[v(r0, y0, -w0), v(r1, y1, w1), v(r1, y1, -w1)], [l, m, m]]])
        q.forEach((p, j) => { pos.push(...p); col.push(light[j], light[j], light[j]); });
    }
  }
  return finish(pos, col);
}
function finish(pos, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  // Lit as the clump is, not as each thin blade is: normals up and out from its foot.
  const nor = new Float32Array(pos.length), n = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) n.set(pos[i], 0.55, pos[i + 2]).normalize().toArray(nor, i);
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  return g;
}
/** A mound of leaves on the ground: grove.js's clump, its foot at y = 0. */
const mound = (level) => clumpGeometry(level).scale(0.5, 0.56, 0.5).translate(0, 0.42, 0);
/** A bare shrub: stems up from one foot, side twigs off them, and where its berries hang. { geometry, at: [[x, y, z]] } */
function shrub(n, side, thin, seed = 21) {
  const rnd = rngOf(seed), pos = [], col = [], at = [], A = new THREE.Vector3(), B = new THREE.Vector3(), W = new THREE.Vector3(), D = new THREE.Vector3();
  const twig = (a, b, w0, w1) => { // two crossed slivers, so it shows from every side
    D.subVectors(b, a);
    for (const k of [0, 1]) {
      W.set(k ? D.z : -D.z, 0, k ? D.x : D.x).normalize(); if (k) W.cross(D).normalize();
      const q = [a.clone().addScaledVector(W, -w0), a.clone().addScaledVector(W, w0), b.clone().addScaledVector(W, w1), b.clone().addScaledVector(W, -w1)];
      for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) { pos.push(v.x, v.y, v.z); const l = 0.7 + 0.4 * v.y; col.push(l, l, l); }
    }
  };
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rnd() * 0.6, lean = 0.12 + 0.34 * rnd(), top = 0.74 + 0.24 * rnd();
    const foot = new THREE.Vector3(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), mid = new THREE.Vector3(Math.cos(a) * lean * 0.45, top * 0.5, Math.sin(a) * lean * 0.45), tip = new THREE.Vector3(Math.cos(a) * lean, top, Math.sin(a) * lean);
    twig(foot, mid, thin, thin * 0.75); twig(mid, tip, thin * 0.75, thin * 0.3);
    at.push(tip.toArray());
    for (let k = 0; k < side; k++) {
      const f = 0.1 + (0.8 * (k + rnd())) / side, b = a + (k % 2 ? 1 : -1) * (0.7 + 0.7 * rnd()), L = 0.14 + 0.13 * rnd();
      A.lerpVectors(mid, tip, f); B.set(A.x + Math.cos(b) * L, A.y + L * (0.35 + 0.5 * rnd()), A.z + Math.sin(b) * L);
      twig(A, B, thin * 0.5, thin * 0.2);
      for (const g of [0.35, 0.65, 0.95]) at.push([A.x + (B.x - A.x) * g, A.y + (B.y - A.y) * g, A.z + (B.z - A.z) * g]);
    }
  }
  return { geometry: finish(pos, col), at };
}
/** Where a small bird can stand on top of `p`, one of bedplan.js's plants: [x, y, z]. */
let perches = null;
export function tipOf(p) {
  const form = PLANTS[p.kind].form;
  if (!perches) perches = shrub(9, 3, 0.011).at.filter(([, y]) => y > 0.72);
  const [x, y, z] = form === "twigs" ? perches[Math.floor(p.tone * perches.length) % perches.length] : [0, { mound: 0.93, grass: 0.78, fern: 0.8 }[form], 0];
  const w = p.w * 1.12, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return [p.x + (x * c + z * s) * w, p.y - 0.02 + y * p.h, p.z + (z * c - x * s) * w];
}
/** Where a mound's berries sit: just under the tips of its leaves. */
function overMound(n, seed = 3) {
  const rnd = rngOf(seed);
  return Array.from({ length: n }, (_, i) => {
    const a = i * 2.39996, y = 0.36 + 0.6 * ((i + 0.5) / n), r = 0.47 * Math.sqrt(Math.max(0.05, 1 - ((y - 0.5) / 0.55) ** 2)) * (0.78 + 0.28 * rnd());
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
}
const berries = (at, size, seed = 11) => {
  const rnd = rngOf(seed), off = () => (rnd() - 0.5) * size * 1.4;
  return mergeGeometries(at.map(([x, y, z]) => new THREE.OctahedronGeometry(size * (0.8 + 0.4 * rnd()), 0).translate(x + off(), y + off(), z + off())), false);
};
const FORMS = () => { // each: [close up, further off]; its berries too, where it has them
  const near = shrub(9, 3, 0.011), far = shrub(6, 1, 0.022);
  return {
    mound: [mound(2), mound(1)], "mound berries": [berries(overMound(16), 0.02), null],
    grass: [blades(54, { thin: 0.0085, bend: 0.66, bow: 0.9, spread: 0.16, tip: 0.1 }), blades(15, { thin: 0.03, bend: 0.6, bow: 0.9, spread: 0.16, tip: 0.1 })],
    twigs: [near.geometry, far.geometry], "twigs berries": [berries(near.at, 0.016), berries(far.at, 0.034)],
    fern: [fronds(13), fronds(6)],
  };
};

/**
 * Plant the beds. `look(x, z)` -> { y, kind } or null, as bedplan.js wants it. Returns { beds, meshes, update(t, camera) }, or null
 * where there's no green street.
 */
export function plantBeds(scene, rows, detail, look, trunks, { coarse = false } = {}) {
  const beds = planBeds(rows, detail, look, { trunks });
  if (!beds.length) return null;
  const uTime = { value: 0 }, forms = FORMS(), chunks = new Map(), meshes = [];
  const leaf = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  leaf.onBeforeCompile = (shader) => { // a breeze, more of it the higher up, each plant in its own time
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5, lift = position.y * position.y;
        transformed.x += sin(uTime * 1.7 + ph) * 0.045 * lift;
        transformed.z += cos(uTime * 1.3 + ph * 1.6) * 0.035 * lift;`);
  };
  const solid = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const soilGeo = new THREE.CircleGeometry(0.5, 9).rotateX(-Math.PI / 2);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const put = (chunk, key, color) => {
    if (!chunk.parts.has(key)) chunk.parts.set(key, { m: [], c: [] });
    const it = chunk.parts.get(key);
    it.m.push(...M.elements); it.c.push(color.r, color.g, color.b);
  };
  for (const bed of beds) for (const p of bed.plants) {
    const kind = PLANTS[p.kind], key = `${Math.floor(p.x / CHUNK)},${Math.floor(p.z / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, { parts: new Map(), box: new THREE.Box3() });
    const chunk = chunks.get(key);
    chunk.box.expandByPoint(P.set(p.x, p.y, p.z));
    M.compose(P.set(p.x, p.y - 0.02, p.z), Q.setFromAxisAngle(UP, p.yaw), S.set(p.w * 1.12, p.h, p.w * 1.12));
    put(chunk, kind.form, C.set(kind.color).multiplyScalar(0.86 + 0.28 * p.tone));
    if (kind.berry) put(chunk, `${kind.form} berries`, C.set(kind.berry));
    M.compose(P.set(p.x, p.y + 0.012 + 0.006 * p.tone, p.z), Q, S.set(p.w * 1.35, 1, p.w * 1.35)); // leaf litter under it
    put(chunk, "soil", C.set("#4a3a2b").multiplyScalar(0.85 + 0.3 * p.tone));
  }
  for (const chunk of chunks.values()) {
    chunk.at = chunk.box.getCenter(new THREE.Vector3());
    chunk.near = []; chunk.far = []; chunk.both = [];
    for (const [key, it] of chunk.parts) {
      const n = it.c.length / 3;
      const make = (geometry, material, list) => {
        const im = new THREE.InstancedMesh(geometry, material, n);
        im.instanceMatrix.array.set(it.m);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(it.c), 3);
        im.computeBoundingSphere();
        im.matrixAutoUpdate = false;
        im.visible = false;
        scene.add(im); meshes.push(im); list.push(im);
      };
      if (key === "soil") { make(soilGeo, solid, chunk.both); continue; }
      const material = key.endsWith(" berries") ? solid : leaf;
      forms[key].forEach((geometry, i) => geometry && make(geometry, material, i ? chunk.far : chunk.near));
    }
    delete chunk.parts;
  }
  const list = [...chunks.values()], near = coarse ? 13 : 24, reach = coarse ? 60 : 120;
  return {
    beds, meshes,
    update(t, camera) {
      uTime.value = t;
      for (const c of list) {
        const d = camera.position.distanceTo(c.at), close = d < near + CHUNK * 0.5, there = d < reach;
        for (const m of c.near) m.visible = close;
        for (const m of c.far) m.visible = there && !close;
        for (const m of c.both) m.visible = there;
      }
    },
  };
}
