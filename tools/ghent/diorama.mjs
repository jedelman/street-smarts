// diorama.mjs: one place, before and after, as two small GLBs a model viewer can turn in the hand (Jason, 2026-11-28:
// "a panel that shows one before and after for a street and a courtyard, as a model viewer").
//
// For each place it cuts the same box out of two models on the same survey: the baseline proposal (build.py --baseline:
// the converted ground floors, on today's streets) and this build. The cut is exact: every triangle is clipped to the box's four sides, a building the box cuts through
// is closed with a section face up to its roof, a building that stands outside the box is left out, and it all
// stands on a plinth. Then it bakes in what the walk adds at runtime and a plain viewer wouldn't show: the buildings as
// measured (their records, drawn by public/sparrow/buildings.js, in place of the model's plain masses), the trees
// (grown as the walk grows them, public/sparrow/grove.js), and each ground floor's shop front (its lit windows and a plain sign board over the door, or a
// lit storefront), each only where all of it is inside the box. Left out: the shop fronts' awnings, hanging signs and
// what stands outside them (tables, benches, planters, window boxes); the front walks, shrubs and hedges; the people; the
// lamps; the signs' lettering. It also measures what changed inside the box (asphalt, new surfaces, open lawn, trees, shop fronts)
// from the geometry itself, for the panel to state. The two models of a place share one bounding box, so a viewer
// frames them the same.
//
// The places, each by a stated rule:
//   street     the stretch of walking street with the most buildings along it: of every walking-street line, the 64 m
//              square round its middle that holds walls of the most different buildings (this build's model)
//   courtyard  the showcase's (tools/ghent/showcase.mjs): the passage with the most shops opening onto it, the whole
//              passage in the box, since its shops face it all along
//
//   tools/vibe-render/.venv/bin/python3 tools/ghent/build.py --baseline target/closeup/baseline.glb
//   curl -o target/closeup/three.module.js https://unpkg.com/three@0.185.1/build/three.module.js   (and three.core.js beside it)
//   node tools/ghent/diorama.mjs --before target/closeup/baseline.glb
//   writes public/sites/ghent-streets/closeup/{street,courtyard}-{before,after}.glb and closeup.json

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";

const ROOT = new URL("../../", import.meta.url).pathname;
// buildings.js asks for "three", as the page's import map names it.
registerHooks({ resolve: (s, ctx, next) => next(s === "three" ? new URL("target/closeup/three.module.js", `file://${ROOT}`).href : s, ctx) });
const { addBuilding, buffers } = await import("../../public/sparrow/buildings.js");
const { growTree, unpackClumps, clumpGeometry, clumpColour, limbsInto, wood } = await import("../../public/sparrow/grove.js");
const { treeOf } = await import("../../public/sparrow/treeform.js");
const THREE = await import("three");
const SITE = `${ROOT}public/sites/ghent-streets/`;
const args = process.argv.slice(2);
const opt = (k, d = null) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);

// ---------------------------------------------------------------- reading a GLB
function readGlb(path) {
  const b = readFileSync(path);
  const jl = b.readUInt32LE(12);
  const gltf = JSON.parse(b.subarray(20, 20 + jl).toString());
  const s0 = 20 + jl, bl = b.readUInt32LE(s0);
  const bin = b.subarray(s0 + 8, s0 + 8 + bl);
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const ARR = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const acc = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], n = SIZE[a.type];
    const A = ARR[a.componentType];
    const off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (v.byteStride && v.byteStride !== n * A.BYTES_PER_ELEMENT) throw new Error("strided accessors aren't handled");
    return new A(bin.buffer.slice(off, off + a.count * n * A.BYTES_PER_ELEMENT));
  };
  const view = (i) => { const v = gltf.bufferViews[i]; const off = bin.byteOffset + (v.byteOffset || 0); return bin.buffer.slice(off, off + v.byteLength); };
  return { gltf, acc, view, table: gltf.nodes[0].extras.streetSmarts };
}

// ---------------------------------------------------------------- geometry, by material
class Bucket {
  constructor() { this.p = []; this.n = []; this.c = null; }
  tri(a, b, c, na, nb, nc, col) {
    this.p.push(...a, ...b, ...c);
    this.n.push(...na, ...nb, ...nc);
    if (col) { (this.c || (this.c = [])).push(...col, ...col, ...col); }
  }
  /** A quad a-b-c-d, wound so that its front faces `nrm` (viewers cull back faces). */
  quad(a, b, c, d, nrm, col) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = (u[1] * v[2] - u[2] * v[1]) * nrm[0] + (u[2] * v[0] - u[0] * v[2]) * nrm[1] + (u[0] * v[1] - u[1] * v[0]) * nrm[2];
    if (f < 0) [b, d] = [d, b];
    this.tri(a, b, c, nrm, nrm, nrm, col); this.tri(a, c, d, nrm, nrm, nrm, col);
  }
  get count() { return this.p.length / 9; }
}

/** Clip a polygon (vertices {p:[x,y,z], n:[x,y,z]}) to the box's four vertical sides (Sutherland–Hodgman). */
function clipPoly(poly, box) {
  const planes = [[0, 1, box.x0], [0, -1, box.x1], [2, 1, box.z0], [2, -1, box.z1]]; // axis, sign, value: keep sign*(v-value) >= 0
  for (const [ax, sg, val] of planes) {
    if (!poly.length) break;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const da = sg * (A.p[ax] - val), db = sg * (B.p[ax] - val);
      if (da >= 0) out.push(A);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push({ p: A.p.map((v, k) => v + (B.p[k] - v) * t), n: A.n.map((v, k) => v + (B.n[k] - v) * t) });
      }
    }
    poly = out;
  }
  return poly;
}

/**
 * The buildings of a model, from their records, clipped to the box, into buckets by what they're made of. Only those whose
 * footprint reaches into the box; where the box cuts a roof over its own building, the cut edge goes into `cuts` (by
 * side: x0, x1, z0, z1) for the section faces.
 */
function cutBuildings(recs, box, buckets, feet, cuts) {
  const PL = [[0, box.x0], [0, box.x1], [2, box.z0], [2, box.z1]];
  for (const rec of recs) {
    const xs = rec.W.flatMap((w) => [w[0], w[2]]), ys = rec.W.flatMap((w) => [w[1], w[3]]);
    const lo = [rec.o[0] + Math.min(...xs) / 100, -rec.o[1] - Math.max(...ys) / 100], hi = [rec.o[0] + Math.max(...xs) / 100, -rec.o[1] - Math.min(...ys) / 100];
    if (hi[0] < box.x0 || lo[0] > box.x1 || hi[1] < box.z0 || lo[1] > box.z1) continue;
    const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
    if (!feet.some((f) => mid[0] > f.x0 - 0.5 && mid[0] < f.x1 + 0.5 && mid[1] > f.z0 - 0.5 && mid[1] < f.z1 + 0.5)) continue;
    const B = buffers();
    addBuilding(B, { E: [], J: [], O: [], C: [], P: [], K: [], ...rec }, false, {});
    for (const [k, b] of Object.entries(B)) {
      if (!b.idx.length) continue;
      const name = { glass: "glass", lit: "glass_lit" }[k] || "building", bk = buckets[name] || (buckets[name] = new Bucket());
      for (let t = 0; t < b.idx.length; t += 3) {
        const v = (j) => { const i = b.idx[t + j] * 3; return { p: b.pos.slice(i, i + 3), n: b.nor.slice(i, i + 3) }; };
        const tri = [v(0), v(1), v(2)], q = tri.map((a) => a.p);
        if (Math.max(q[0][0], q[1][0], q[2][0]) < box.x0 || Math.min(q[0][0], q[1][0], q[2][0]) > box.x1 || Math.max(q[0][2], q[1][2], q[2][2]) < box.z0 || Math.min(q[0][2], q[1][2], q[2][2]) > box.z1) continue;
        const poly = clipPoly(tri, box), i = b.idx[t] * 3, col = name === "building" ? b.col.slice(i, i + 3) : null;
        if (poly.length < 3) continue;
        if (k === "roof") for (let j = 0; j < poly.length; j++) {
          const A = poly[j].p, C = poly[(j + 1) % poly.length].p;
          PL.forEach(([ax, val], side) => {
            const o = ax === 0 ? 2 : 0;
            if (Math.abs(A[ax] - val) < 1e-4 && Math.abs(C[ax] - val) < 1e-4 && Math.abs(A[o] - C[o]) > 0.01) cuts[side].push(A[o] < C[o] ? [A[o], A[1], C[o], C[1]] : [C[o], C[1], A[o], A[1]]);
          });
        }
        // Wound so that its front faces its normal (viewers cull back faces; the walk draws both).
        const [a, b1, c] = poly.map((w) => w.p), u = b1.map((w, j) => w - a[j]), w = c.map((x, j) => x - a[j]), n = poly[0].n;
        if ((u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2] < 0) poly.reverse();
        for (let j = 1; j + 1 < poly.length; j++) bk.tri(poly[0].p, poly[j].p, poly[j + 1].p, poly[0].n, poly[j].n, poly[j + 1].n, col);
      }
    }
  }
}

/** Every non-instanced primitive of a model but its buildings' masses, clipped to the box, into buckets by material name. */
function cutMeshes(M, box, buckets) {
  const { gltf, acc } = M;
  for (const node of gltf.nodes) {
    if (node.mesh == null || node.extensions) continue;
    for (const prim of gltf.meshes[node.mesh].primitives) {
      const P = acc(prim.attributes.POSITION), N = acc(prim.attributes.NORMAL);
      const I = prim.indices != null ? acc(prim.indices) : null;
      const mat = gltf.materials[prim.material].name;
      if (/^(wall|roof|shingle|stucco)_/.test(mat)) continue;
      const nT = I ? I.length / 3 : P.length / 9;
      const v = (k) => ({ p: [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]], n: [N[k * 3], N[k * 3 + 1], N[k * 3 + 2]] });
      for (let t = 0; t < nT; t++) {
        const ia = I ? I[t * 3] : t * 3, ib = I ? I[t * 3 + 1] : t * 3 + 1, ic = I ? I[t * 3 + 2] : t * 3 + 2;
        const xs = [P[ia * 3], P[ib * 3], P[ic * 3]], zs = [P[ia * 3 + 2], P[ib * 3 + 2], P[ic * 3 + 2]];
        if (Math.max(...xs) < box.x0 || Math.min(...xs) > box.x1 || Math.max(...zs) < box.z0 || Math.min(...zs) > box.z1) continue;
        const poly = clipPoly([v(ia), v(ib), v(ic)], box);
        if (poly.length < 3) continue;
        const bk = buckets[mat] || (buckets[mat] = new Bucket());
        for (let k = 1; k + 1 < poly.length; k++) bk.tri(poly[0].p, poly[k].p, poly[k + 1].p, poly[0].n, poly[k].n, poly[k + 1].n);
      }
    }
  }
}

/** Area of a bucket's upward-facing triangles, in m² (what covers the ground). */
function groundArea(bk) {
  if (!bk) return 0;
  let a = 0;
  for (let i = 0; i < bk.p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = bk.p.slice(i, i + 9);
    const ux = bx - ax, uz = bz - az, vx = cx - ax, vz = cz - az;
    const ny = (bk.n[i + 1] + bk.n[i + 4] + bk.n[i + 7]) / 3;
    if (ny > 0.7) a += Math.abs(ux * vz - uz * vx) / 2;
  }
  return a;
}

// ---------------------------------------------------------------- the buildings' footprints (the survey's)
const inRing = (r, x, z) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
};
const segDist = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
/** True when (x, z) is on a footprint or within d metres of it. */
function nearFoot(f, x, z, d) {
  if (x < f.x0 - d || x > f.x1 + d || z < f.z0 - d || z > f.z1 + d) return false;
  if (inRing(f.ring, x, z)) return true;
  for (let i = 0; i < f.ring.length; i++) if (segDist(x, z, f.ring[i], f.ring[(i + 1) % f.ring.length]) <= d) return true;
  return false;
}
/** The survey's footprints that reach into the box, in walk coordinates (z = -y), each with its part inside the box. */
function footprints(box) {
  const out = [];
  for (const b of survey.buildings) {
    const ring = b.poly.map(([x, y]) => [x, -y]);
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
    const f = { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    if (f.x1 < box.x0 || f.x0 > box.x1 || f.z1 < box.z0 || f.z0 > box.z1) continue;
    f.inside = clipPoly(ring.map(([x, z]) => ({ p: [x, 0, z], n: [0, 1, 0] })), box).map((q) => [q.p[0], q.p[2]]);
    let a = 0;
    for (let i = 0; i < f.inside.length; i++) { const p = f.inside[i], q = f.inside[(i + 1) % f.inside.length]; a += p[0] * q[1] - q[0] * p[1]; }
    f.area = Math.abs(a) / 2;
    if (f.area > 0.05) out.push(f);
  }
  return out;
}

/**
 * Close every building the box cuts through: on each side of the box, under each stretch where a footprint meets that
 * side, a face from the ground up to the roof's cut edge (a model maker's section, in one dark colour).
 */
function capSections(box, feet, cuts, buckets) {
  const bk = buckets.section || (buckets.section = new Bucket());
  const PL = [[0, box.x0, [-1, 0, 0]], [0, box.x1, [1, 0, 0]], [2, box.z0, [0, 0, -1]], [2, box.z1, [0, 0, 1]]];
  PL.forEach(([ax, val, nrm], side) => {
    const at = (q) => (ax === 0 ? q[0] : q[1]), along = (q) => (ax === 0 ? q[1] : q[0]);
    const stretches = [];
    for (const f of feet) {
      const r = f.inside;
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        if (Math.abs(at(p) - val) < 1e-3 && Math.abs(at(q) - val) < 1e-3) stretches.push([Math.min(along(p), along(q)), Math.max(along(p), along(q))]);
      }
    }
    const pt = (s, y) => (ax === 0 ? [val, y, s] : [s, y, val]);
    for (const [s0, y0, s1, y1] of cuts[side]) {
      const mid = (s0 + s1) / 2, st = stretches.find(([lo, hi]) => mid >= lo && mid <= hi);
      if (!st) continue;
      const lo = Math.max(s0, st[0]), hi = Math.min(s1, st[1]);
      if (hi - lo < 0.01) continue;
      const y = (s) => y0 + ((y1 - y0) * (s - s0)) / (s1 - s0);
      bk.quad(pt(lo, 0), pt(hi, 0), pt(hi, y(hi)), pt(lo, y(lo)), nrm);
    }
  });
}

/** The lawn and yard you can see: the ground the lawn surfaces cover, less the buildings standing on it (0.25 m cells). */
function openLawn(buckets, box, feet, step = 0.25) {
  const nx = Math.ceil((box.x1 - box.x0) / step), nz = Math.ceil((box.z1 - box.z0) / step), g = new Uint8Array(nx * nz);
  const cells = (x0, x1, z0, z1, fn) => {
    const i0 = Math.max(0, Math.floor((x0 - box.x0) / step)), i1 = Math.min(nx - 1, Math.floor((x1 - box.x0) / step));
    const k0 = Math.max(0, Math.floor((z0 - box.z0) / step)), k1 = Math.min(nz - 1, Math.floor((z1 - box.z0) / step));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) fn(i, k, box.x0 + (i + 0.5) * step, box.z0 + (k + 0.5) * step);
  };
  for (const name of ["lawn", "lawn_converted"]) {
    const bk = buckets[name];
    if (!bk) continue;
    for (let t = 0; t < bk.p.length; t += 9) {
      if ((bk.n[t + 1] + bk.n[t + 4] + bk.n[t + 7]) / 3 <= 0.7) continue;
      const ax = bk.p[t], az = bk.p[t + 2], bx = bk.p[t + 3], bz = bk.p[t + 5], cx = bk.p[t + 6], cz = bk.p[t + 8];
      const d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(d) < 1e-9) continue;
      cells(Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz), (i, k, x, z) => {
        const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / d, v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / d;
        if (u >= 0 && v >= 0 && u + v <= 1) g[k * nx + i] = 1;
      });
    }
  }
  for (const f of feet) cells(f.x0, f.x1, f.z0, f.z1, (i, k, x, z) => { if (inRing(f.ring, x, z)) g[k * nx + i] = 0; });
  let n = 0;
  for (const c of g) n += c;
  return n * step * step;
}

// ---------------------------------------------------------------- trees (where the GLB's crowns stand; grown as the walk grows them)
// At this size a clump is a few tufts, or one lumpy ball if it's small; limbs (never trunks) under 20 cm through are left out.
const TUFTS = clumpGeometry(1).attributes.position;
const BALL = (() => {
  const g = new THREE.IcosahedronGeometry(1, 0).attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i); const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453; v.multiplyScalar(0.88 + 0.3 * (h - Math.floor(h))); g.setXYZ(i, v.x, v.y, v.z); }
  return g;
})();
function bakeTrees(M, box, buckets) {
  const { gltf, acc, table } = M;
  const node = gltf.nodes.find((n) => n.extensions?.EXT_mesh_gpu_instancing && gltf.materials[gltf.meshes[n.mesh].primitives[0].material].name === "tree_crowns");
  if (!node) return 0;
  const at = node.extensions.EXT_mesh_gpu_instancing.attributes, T = acc(at.TRANSLATION), S = acc(at.SCALE), C = acc(at._COLOR_0);
  if (M.crowns.length !== T.length / 3) throw new Error("the clumps don't match the model's trees");
  const first = table.elements.findIndex((e) => table.strings[e[0]] === "trees");
  const crowns = buckets.tree_crowns || (buckets.tree_crowns = Object.assign(new Bucket(), { flat: true })), trunks = buckets.tree_trunks || (buckets.tree_trunks = Object.assign(new Bucket(), { flat: true }));
  const up = [0, 1, 0], leaf = new THREE.Color();
  let count = 0;
  for (let i = 0; i < T.length / 3; i++) {
    const [x, y, z] = T.subarray(i * 3, i * 3 + 3);
    if (x < box.x0 + 0.5 || x > box.x1 - 0.5 || z < box.z0 + 0.5 || z > box.z1 - 0.5) continue;
    count++;
    const e = table.elements[first + i], { spec, bark } = treeOf({ at: [x, y, z], half: S.subarray(i * 3, i * 3 + 3), kind: table.strings[e[1]], dbh: e[4], clumps: M.crowns[i] });
    const tree = growTree(spec), stout = { limbs: tree.limbs.filter((l, k) => k < tree.stems || l[0].r > 0.1), foot: tree.foot, stems: tree.stems, T: tree.T };
    leaf.fromArray(C, i * 3);
    for (const u of tree.clumps) {
      const P = u.w < 3.5 ? BALL : TUFTS, cs = Math.cos(u.yaw), sn = Math.sin(u.yaw), tint = clumpColour(leaf, u).toArray();
      const p = (k) => { const a = P.getX(k), c = P.getZ(k); return [u.x + (a * cs + c * sn) * u.w, u.z + P.getY(k) * u.v, -u.y + (c * cs - a * sn) * u.w]; };
      for (let k = 0; k < P.count; k += 3) {
        crowns.tri(p(k), p(k + 1), p(k + 2), up, up, up, tint);
        // darker underneath: by the corner, so that neighbouring faces share theirs
        const c = crowns.c, at = c.length - 9;
        for (let j = 0; j < 3; j++) { const shade = 0.74 + 0.28 * Math.min(1, Math.max(0, (P.getY(k + j) + 0.7) / 1.5)); for (let h = 0; h < 3; h++) c[at + j * 3 + h] *= shade; }
      }
    }
    const o = limbsInto(wood(), stout, new THREE.Color(bark), false, 3), g = (A, k) => A.slice(k * 3, k * 3 + 3);
    for (let k = 0; k < o.idx.length; k += 3) { const [a, b, c] = o.idx.slice(k, k + 3); trunks.tri(g(o.pos, a), g(o.pos, b), g(o.pos, c), g(o.nor, a), g(o.nor, b), g(o.nor, c), g(o.col, a)); }
  }
  return count;
}

// ---------------------------------------------------------------- windows, doors and shop fronts (the detail table)
const SIGNS = ["#2f5d50", "#7a2e2a", "#2b4a6f", "#6b4e2a", "#4a3a5e", "#3d5a2a"];
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const srgb = (hex) => [1, 3, 5].map((k) => { const c = parseInt(hex.slice(k, k + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
function bakeFronts(M, box, buckets) {
  const { table, view } = M;
  const d = table.detail;
  if (!d || d.version !== 2) return { shops: 0 };
  const W = new Float32Array(view(d.walls.bufferView), 0, d.walls.count * 9);
  const O = new Uint16Array(view(d.openings.bufferView), 0, d.openings.count * 6);
  const wall = (i) => ({ ax: W[i * 9], az: W[i * 9 + 1], dx: W[i * 9 + 2], dz: W[i * 9 + 3], nx: W[i * 9 + 4], nz: W[i * 9 + 5], L: W[i * 9 + 6] });
  // A window, door, sign or storefront is drawn only when all of it is inside the box (its wall is cut exactly there).
  const inside = (x, z) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1;
  const spanIn = (w, a, b) => inside(w.ax + w.dx * a, w.az + w.dz * a) && inside(w.ax + w.dx * b, w.az + w.dz * b);
  // A flat rectangle on a wall's face: centred `along` metres from its start, `out` metres proud of it.
  const rect = (bk, w, along, y0, y1, width, out, col) => {
    const cx = w.ax + w.dx * along + w.nx * out, cz = w.az + w.dz * along + w.nz * out, hx = w.dx * width / 2, hz = w.dz * width / 2;
    bk.quad([cx - hx, y0, cz - hz], [cx + hx, y0, cz + hz], [cx + hx, y1, cz + hz], [cx - hx, y1, cz - hz], [w.nx, 0, w.nz], col);
  };
  const B = (name) => buckets[name] || (buckets[name] = new Bucket());
  const shopsByWall = new Map();
  for (const r of d.shops.rows) { if (!shopsByWall.has(r[0])) shopsByWall.set(r[0], []); shopsByWall.get(r[0]).push(r); }
  const shopAt = (wi, along) => (shopsByWall.get(wi) || []).find((s) => along > s[1] - 0.1 && along < s[2] + 0.1) || null;
  const walls = new Map();
  const W_ = (i) => walls.get(i) || (walls.set(i, wall(i)), walls.get(i));
  for (let i = 0; i < d.openings.count; i++) {
    const o = i * 6, wi = O[o];
    const w = W_(wi);
    const door = (O[o + 1] & 3) !== 0, floor = O[o + 1] >> 2;
    const along = O[o + 2] / 100, bottom = O[o + 3] / 100, width = O[o + 4] / 100, height = O[o + 5] / 100;
    if (!spanIn(w, along - width / 2 - 0.08, along + width / 2 + 0.08)) continue;
    const sh = floor === 0 ? shopAt(wi, along) : null;
    if (!sh || door || (sh[8] === "storefront" && spanIn(w, sh[1], sh[2]))) continue; // the building's own; the storefront's below
    rect(B("glass_lit"), w, along, bottom, bottom + height, width, 0.06);
  }
  let shops = 0;
  for (const [wi, rows] of shopsByWall) {
    const w = W_(wi);
    for (const r of rows) {
      const [, lo, hi, doorAt, , doorH, , , typ, biz, , first] = r;
      const col = srgb(SIGNS[hash(biz || r[10] || wi) % SIGNS.length]);
      const f = first || 0.2;
      if (typ === "storefront") {
        if (!spanIn(w, lo, hi)) continue;
        shops++;
        rect(B("glass_lit"), w, (lo + hi) / 2, f + 0.4, f + 2.9, hi - lo, 0.045);
        rect(B("sign"), w, (lo + hi) / 2, f + 3.0, f + 3.55, hi - lo, 0.06, col);
      } else {
        const top = f + (doorH || 2.2);
        const sw = Math.min(1.9, Math.max(1.0, hi - lo - 0.4));
        if (!spanIn(w, doorAt - sw / 2, doorAt + sw / 2)) continue;
        shops++;
        rect(B("sign"), w, doorAt, top + 0.25, top + 0.75, sw, 0.07, col);
      }
    }
  }
  return { shops };
}

// ---------------------------------------------------------------- the plinth
function plinth(box, buckets, depth = 1.6) {
  const bk = buckets.plinth || (buckets.plinth = new Bucket());
  const { x0, x1, z0, z1 } = box, y0 = -depth, y1 = 0.0;
  bk.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  bk.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
  bk.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
  bk.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  bk.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  // Its top, 2 cm under the lowest surface (as the walk's ground disc is), so no gap between surfaces shows through.
  const top = buckets.ground || (buckets.ground = new Bucket());
  top.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, 1, 0]);
}

/** Give each model of a place the same bounding box (zero-area triangles at its corners), so a viewer frames both alike. */
function shareBounds(all) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const buckets of all) for (const bk of Object.values(buckets)) for (let i = 0; i < bk.p.length; i += 3) {
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], bk.p[i + k]); hi[k] = Math.max(hi[k], bk.p[i + k]); }
  }
  for (const buckets of all) {
    const bk = buckets.plinth;
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) bk.tri([x, y, z], [x, y, z], [x, y, z], [0, 1, 0], [0, 1, 0], [0, 1, 0]);
  }
  return { lo, hi };
}

// ---------------------------------------------------------------- writing a GLB
const EXTRA_MATERIALS = {
  trim: "#e9e1d2", glass: "#26323b", glass_lit: "#f2c27a", door: "#3a2a1e", sign: "#ffffff", plinth: "#2b2622",
  ground: "#bdb4a1", section: "#5a514a", building: "#ffffff",
};
function writeGlb(path, buckets, srcMaterials, centre) {
  // Indexed (vertices shared within a material where position, normal and colour agree; trees carry no normals, which a glTF viewer then shades flat) and quantized (KHR_mesh_quantization:
  // positions as 16-bit integers under one scale, normals as 8-bit), so a diorama of a block stays well under a megabyte.
  const names = Object.keys(buckets).filter((k) => buckets[k].count);
  let ext = 0;
  for (const name of names) { const bk = buckets[name]; for (let i = 0; i < bk.p.length; i += 3) ext = Math.max(ext, Math.abs(bk.p[i] - centre[0]), Math.abs(bk.p[i + 1]), Math.abs(bk.p[i + 2] - centre[1])); }
  const Q = 32000 / (ext || 1), scale = 1 / Q;
  const chunks = [], accessors = [], views = [], meshes = [], materials = [];
  let off = 0;
  const push = (arr, target, byteStride) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(byteStride ? { byteStride } : {}), ...(target ? { target } : {}) });
    chunks.push(buf);
    off += buf.length;
    const pad = (4 - (off % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
    return views.length - 1;
  };
  for (const name of names) {
    const bk = buckets[name], nv = bk.p.length / 3;
    const snap = Math.max(1, Math.round(Q * (bk.flat ? 0.05 : 0.008))); // trees to the nearest 5 cm, the rest to 8 mm, which packs smaller (Q leaves room for the rounding)
    const key = new Map(), pos = [], nrm = [], col = [], idx = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) {
      const at3 = (x) => Math.round((x * Q) / snap) * snap, px = at3(bk.p[v * 3] - centre[0]), py = at3(bk.p[v * 3 + 1]), pz = at3(bk.p[v * 3 + 2] - centre[1]);
      const l = Math.hypot(bk.n[v * 3], bk.n[v * 3 + 1], bk.n[v * 3 + 2]) || 1;
      const nx = Math.round((bk.n[v * 3] / l) * 127), ny = Math.round((bk.n[v * 3 + 1] / l) * 127), nz = Math.round((bk.n[v * 3 + 2] / l) * 127);
      const c = bk.c ? bk.c.slice(v * 3, v * 3 + 3).map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)) : null;
      const k = `${px},${py},${pz},${nx},${ny},${nz}${c ? `,${c}` : ""}`;
      let at = key.get(k);
      if (at === undefined) { at = pos.length / 4; key.set(k, at); pos.push(px, py, pz, 0); nrm.push(nx, ny, nz, 0); if (c) col.push(...c, 255); }
      idx[v] = at;
    }
    const P = new Int16Array(pos), N = new Int8Array(nrm), count = pos.length / 4;
    const min = [32767, 32767, 32767], max = [-32767, -32767, -32767];
    for (let i = 0; i < P.length; i += 4) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i + k]); max[k] = Math.max(max[k], P[i + k]); }
    const attrs = {};
    accessors.push({ bufferView: push(P, 34962, 8), componentType: 5122, count, type: "VEC3", min, max });
    attrs.POSITION = accessors.length - 1;
    if (!bk.flat) {
      accessors.push({ bufferView: push(N, 34962, 4), componentType: 5120, normalized: true, count, type: "VEC3" });
      attrs.NORMAL = accessors.length - 1;
    }
    if (bk.c) {
      accessors.push({ bufferView: push(new Uint8Array(col), 34962, 4), componentType: 5121, normalized: true, count, type: "VEC4" });
      attrs.COLOR_0 = accessors.length - 1;
    }
    const I = count < 65536 ? new Uint16Array(idx) : idx;
    accessors.push({ bufferView: push(I, 34963), componentType: count < 65536 ? 5123 : 5125, count: I.length, type: "SCALAR" });
    const src = srcMaterials[name];
    const mat = src ? JSON.parse(JSON.stringify(src)) : { name, pbrMetallicRoughness: { baseColorFactor: [...srgb(EXTRA_MATERIALS[name] || "#ff00ff"), 1], metallicFactor: 0, roughnessFactor: 1 } };
    if (name === "tree_trunks") mat.pbrMetallicRoughness.baseColorFactor = [1, 1, 1, 1]; // each tree's own bark is in its vertices
    if (name === "glass_lit") mat.emissiveFactor = srgb("#7a5a2a");
    if (name === "glass") mat.pbrMetallicRoughness.roughnessFactor = 0.35;
    materials.push(mat);
    meshes.push({ name, primitives: [{ attributes: attrs, indices: accessors.length - 1, material: materials.length - 1, mode: 4 }] });
  }
  // One node per mesh under a parent that undoes the quantization's scale.
  const nodes = [{ name: "diorama", scale: [scale, scale, scale], children: meshes.map((_, i) => i + 1) }, ...meshes.map((m, i) => ({ name: m.name, mesh: i }))];
  const gltf = {
    asset: { version: "2.0", generator: "street-smarts tools/ghent/diorama.mjs" },
    extensionsUsed: ["KHR_mesh_quantization"], extensionsRequired: ["KHR_mesh_quantization"],
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, materials, accessors, bufferViews: views,
    buffers: [{ byteLength: off }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  writeFileSync(path, Buffer.concat([head, jh, json, bh, bin]));
  return 12 + 8 + json.length + 8 + bin.length;
}

// ---------------------------------------------------------------- the places
function diorama(M, box) {
  const buckets = {}, feet = footprints(box), cuts = [[], [], [], []];
  cutMeshes(M, box, buckets);
  cutBuildings(M.recs, box, buckets, feet, cuts);
  capSections(box, feet, cuts, buckets);
  const trees = bakeTrees(M, box, buckets);
  const { shops } = bakeFronts(M, box, buckets);
  plinth(box, buckets);
  const area = (k) => Math.round(groundArea(buckets[k]));
  // Lawns and yards: what's open to the sky (the lawn surfaces run on under the buildings). The buildings' footprints
  // inside the box are kept too, so a test can check the ground adds up to no more than the box.
  // Asphalt: the streets' three tones (build.py); the concrete streets and the lots' paving aren't counted in it.
  const measures = { asphalt_m2: area("street") + area("street_fresh") + area("street_worn"), soft_m2: area("soft"), pavers_m2: area("pavers"), planting_m2: area("planting"),
    court_m2: area("court"), lawn_m2: Math.round(openLawn(buckets, box, feet)), trees, shop_fronts: shops,
    footprint_m2: Math.round(feet.reduce((a, f) => a + f.area, 0)) };
  const srcMaterials = Object.fromEntries(M.gltf.materials.map((m) => [m.name, m]));
  return { buckets, measures, srcMaterials };
}

const beforePath = opt("--before");
if (!beforePath) throw new Error("--before <the baseline's model.glb> is required (see the header)");
const BEFORE = readGlb(beforePath), AFTER = readGlb(opt("--after", `${SITE}model.glb`));
// Their buildings: the baseline's beside it, this build's in the tiles the walk streams.
BEFORE.recs = JSON.parse(readFileSync(beforePath.replace(".glb", "") + "-buildings.json")).recs;
BEFORE.crowns = unpackClumps(readFileSync(beforePath.replace(".glb", "") + "-trees.bin"));
AFTER.crowns = unpackClumps(readFileSync(`${SITE}trees.bin`));
AFTER.recs = JSON.parse(readFileSync(`${SITE}buildings.json`)).tiles.flatMap((t) => JSON.parse(readFileSync(`${SITE}${t.file}`)).recs || []);
const showcase = JSON.parse(readFileSync(`${SITE}showcase.json`));
const changes = JSON.parse(readFileSync(`${SITE}changes.json`));
const survey = JSON.parse(readFileSync(`${ROOT}data/ghent/survey.json`));
const archive = opt("--archive-title", "The baseline proposal, lived in");
const r2 = (v) => Math.round(v * 100) / 100;
/** The point d metres along a survey polyline, in walk coordinates (z = -y), and the direction there. */
const along = (line, d) => {
  for (let j = 1; j < line.length; j++) {
    const a = line[j - 1], b = line[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= L || j === line.length - 1) { const f = Math.min(1, d / L); return { x: a[0] + (b[0] - a[0]) * f, z: -(a[1] + (b[1] - a[1]) * f), ux: (b[0] - a[0]) / L, uz: -(b[1] - a[1]) / L }; }
    d -= L;
  }
};
const lengthOf = (line) => line.slice(1).reduce((s, q, j) => s + Math.hypot(q[0] - line[j][0], q[1] - line[j][1]), 0);

// street: the walking-street line whose middle 64 m square holds walls of the most different buildings.
const STREET_HALF = 32;
const wallMids = survey.buildings.flatMap((b, i) => b.poly.map(([x, y], j) => { const [x1, y1] = b.poly[(j + 1) % b.poly.length]; return [(x + x1) / 2, -(y + y1) / 2, i]; }));
let street = null;
for (const [src, piece] of Object.entries(changes.streets.pieces)) {
  if (piece.treatment !== "walking") continue;
  const line = survey.streets[+src.split(":").pop()].line, len = lengthOf(line), m = along(line, len / 2);
  const bs = new Set(wallMids.filter(([x, z]) => Math.abs(x - m.x) < STREET_HALF && Math.abs(z - m.z) < STREET_HALF).map((w) => w[2]));
  if (!street || bs.size > street.buildings) street = { src, piece, line, len, m, buildings: bs.size };
}
// courtyard: the showcase's, with its whole passage in a square box.
const courtShot = showcase.shots.find((s) => s.id === "courtyard");
const ck = +courtShot.source.split(":")[1], court = changes.courtyards[ck];
const PLACES = [
  (() => {
    const { m, line, len, piece, src } = street;
    const a = along(line, Math.max(0, len / 2 - 14)), b = along(line, Math.min(len, len / 2 + 20));
    return { id: "street", title: `A walking street: ${piece.name}`, source: src,
      why: `Chosen as the stretch of walking street with the most buildings along it: walls of ${street.buildings} buildings within the ${2 * STREET_HALF} m square round the middle of this line of ${piece.name}.`,
      centre: [m.x, m.z], half: STREET_HALF, dir: [b.x - a.x, b.z - a.z],
      shot: { stand: [r2(a.x), r2(a.z)], look: [r2(b.x), 2.4, r2(b.z)], pitch: 30, zoom: 2.2 } };
  })(),
  (() => {
    const xs = court.path.map((p) => p[0]), zs = court.path.map((p) => -p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 12;
    const p0 = court.path[0], p1 = court.path[court.path.length - 1];
    return { id: "courtyard", title: courtShot.title, source: courtShot.source, why: courtShot.why[0],
      centre: [cx, cz], half, dir: [p1[0] - p0[0], -(p1[1] - p0[1])],
      shot: { stand: courtShot.stand, look: courtShot.look, pitch: courtShot.pitch, zoom: courtShot.zoom } };
  })(),
];

const places = [];
for (const P of PLACES) {
  const { id } = P, [cx, cz] = P.centre, h = P.half;
  // The box: square, the same for before and after.
  const box = { x0: cx - h, x1: cx + h, z0: cz - h, z1: cz + h };
  const centre = [cx, cz];
  mkdirSync(`${SITE}closeup`, { recursive: true });
  const out = {};
  const made = [["before", BEFORE], ["after", AFTER]].map(([when, M]) => [when, diorama(M, box)]);
  shareBounds(made.map(([, d]) => d.buckets));
  for (const [when, d] of made) {
    const file = `closeup/${id}-${when}.glb`;
    const bytes = writeGlb(`${SITE}${file}`, d.buckets, d.srcMaterials, centre);
    out[when] = { file, bytes, measures: d.measures };
    console.log(id, when, `${(bytes / 1024).toFixed(0)} KB`, JSON.stringify(d.measures));
  }
  // The camera: looking along the street or passage, from a little to its side (model-viewer: theta 0 puts the camera
  // on +z looking toward -z).
  const [hx, hz] = P.dir;
  const theta = Math.round((Math.atan2(-hx, -hz) * 180) / Math.PI) + 25;
  places.push({ id, title: P.title, why: P.why, source: P.source, shot: P.shot, box: { size_m: Math.round(2 * h) },
    orbit: `${theta}deg 55deg auto`, ...out });
}

const closeup = {
  version: 1,
  note: "Made by tools/ghent/diorama.mjs from two models of the same survey, cut to the same box; where the box cuts through a building, a dark face closes it. Baked in: the buildings as measured, the trees (their leaves in the clumps the laser saw; trunks and limbs drawn), and each shop front's lit windows and a plain sign board. Left out: the shop fronts' awnings, hanging signs and what stands outside them (tables, benches, planters, window boxes); the front walks, shrubs and hedges; the people; the lamps; the signs' lettering. The door each converted building beside the courtyard opens onto it, where its middle window was, is ours: the one exception to keeping doors and windows where they are.",
  before: { id: "ghent-baseline", title: archive },
  after: { title: "This build: the first two changes to the baseline" },
  places,
  // What the after models were cut from: the bundle's changes.json, by hash (a test fails when it moves on without them).
  changes_sha256: createHash("sha256").update(readFileSync(`${SITE}changes.json`)).digest("hex"),
};
writeFileSync(`${SITE}closeup.json`, JSON.stringify(closeup, null, 1) + "\n");
console.log("closeup.json:", places.map((p) => p.id).join(", "));
