// P171's trees in the walk: the GLB's two instanced meshes (crowns and
// trunks, EXT_mesh_gpu_instancing; see tools/vibe-render/pack_glb.py), given a
// breeze, a soft shadow each, and a collider so a sparrow can perch in one.
//
// Instance i of either mesh is tree i, and tree i is element base + i in the
// GLB's element table, so a hit on a tree answers like anything else.
//
// A site that also has each crown's clumps of branches (site.json's `crowns`)
// gets trees with trunks, limbs and twigs of their own instead (grove.js); the
// GLB's two meshes then only say where each tree stands, how big and what colour.
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { Grove, growTree, unpackClumps } from "./grove.js";
import { treeOf } from "./treeform.js";

const CROWN_SQUASH = 0.9; // pack_glb.CROWN_SQUASH
const CHUNK_M = 130; // chunk size: about 25 chunks on clean_baseline, 2 draws each
const NEAR_M = 60; // a chunk within this of the camera draws full crowns
// Used when a loader leaves the instance colors out (pack_glb.TREE_CROWN_COLORS).
const FORM_COLORS = { grove: "#3f6b35", avenue: "#4d7d3e", square: "#5b8c43", umbrella: "#35602e", cypress: "#a3562b" };

/**
 * From the loaded glTF scene: the crown and trunk InstancedMeshes, taken out of
 * the scene graph. `elements` is the element table. Null when there are none.
 */
export function takeTrees(gltfScene, elements) {
  let crowns = null, trunks = null;
  gltfScene.traverse((o) => {
    if (!o.isInstancedMesh) return;
    if (/crown/.test(o.name) || /crown/.test(o.material?.name || "")) crowns = o;
    else if (/trunk/.test(o.name) || /trunk/.test(o.material?.name || "")) trunks = o;
  });
  if (!crowns || !trunks) return null;
  let base = crowns.userData?.elementBase;
  if (!Number.isInteger(base)) base = elements.findIndex((e) => e.group === "trees");
  if (base < 0) return null;
  crowns.removeFromParent();
  trunks.removeFromParent();
  return { crowns, trunks, base };
}

// A breeze: what's high in a crown sways, each instance on its own phase, so far across and along. `through`: how
// much light comes through a leaf, seen from below.
function sway(material, uTime, [across, along], through = 0) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
        float lift = clamp(position.y + 0.5, 0.0, 1.5);
        transformed.x += sin(uTime * 1.3 + ph) * ${across.toFixed(3)} * lift;
        transformed.z += cos(uTime * 1.05 + ph * 1.7) * ${along.toFixed(3)} * lift;`);
    if (through) shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `outgoingLight += diffuseColor.rgb * ${through.toFixed(3)};\n#include <opaque_fragment>`);
  };
  return material;
}

// A soft shadow under each crown (`at(tree)`: its middle's [x, z] and how wide), on whatever ground the trunk stands on.
function softShadows(scene, list, groundAt, map, at) {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.55, color: 0x1d2a17, fog: true }), list.length);
  list.forEach((t, i) => {
    t.ground = groundAt(t.x, t.z, t.cy);
    const [x, z, r] = at(t);
    shadows.setMatrixAt(i, m.compose(p.set(x, t.ground + 0.015, z), q, s.set(r, 1, r)));
  });
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  scene.add(shadows);
  return shadows;
}

/**
 * Trees ready to draw and touch: { meshes, list, raycastFirst(ray, far) (with the tree's `el`), update(t, camera) }, and
 * either `bvh` or `pushOut(segment, radius)` for what bumps into them. `groundAt(x, z)` gives the ground's height under a
 * trunk, for its shadow. `clumps`: the site's crowns file, if it has one; `grown`: grow them by their habits without one;
 * `coarse`: a phone, which draws less of them.
 */
export function buildTrees(scene, packed, elements, groundAt, shadowTexture, { clumps = null, grown = false, coarse = false } = {}) {
  let shapes = null;
  try { shapes = clumps && unpackClumps(clumps); } catch { /* not a crowns file */ }
  if (shapes && shapes.length === packed.crowns.count) return plantGrove(scene, packed, elements, groundAt, shadowTexture, shapes, coarse);
  if (grown) return plantGrove(scene, packed, elements, groundAt, shadowTexture, [], coarse);
  return roundTrees(scene, packed, elements, groundAt, shadowTexture);
}

function roundTrees(scene, { crowns, trunks, base }, elements, groundAt, shadowTexture) {
  const n = crowns.count;
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const list = [];
  for (let i = 0; i < n; i++) {
    crowns.getMatrixAt(i, m);
    m.decompose(p, q, s);
    // The crown's own height (s.y: CROWN_SQUASH crown radii for most trees, more for P64's tall, narrow cypress).
    list.push({ x: p.x, z: p.z, cy: p.y, r: s.x, top: p.y + s.y, el: elements[base + i] || null, i });
  }

  const uTime = { value: 0 };
  const crownMat = sway(new THREE.MeshLambertMaterial({ color: 0xffffff }), uTime, [0.045, 0.035]);
  if (!crowns.instanceColor) {
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const h = Math.sin((base + i) * 12.9898) * 43758.5453;
      c.set(FORM_COLORS[list[i].el?.kind] || FORM_COLORS.grove).multiplyScalar(0.85 + 0.3 * (h - Math.floor(h)));
      crowns.setColorAt(i, c);
    }
  }
  const trunkMat = new THREE.MeshLambertMaterial({ color: trunks.material?.color || new THREE.Color("#5b4433") });

  // Drawn in chunks, so the camera's frustum culls the ones out of view, and
  // a chunk far away draws its crowns with 20 faces instead of 80.
  const lowCrown = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  const lp = lowCrown.attributes.position;
  for (let k = 0; k < lp.count; k++) {
    const y = lp.getY(k);
    if (y < -0.35) lp.setY(k, -0.35 + (y + 0.35) * 0.5); // the same flatter underside (pack_glb.unit_crown)
  }
  lowCrown.computeVertexNormals(); // non-indexed: flat, like the near crown
  const chunks = [];
  const byChunk = new Map();
  for (let i = 0; i < n; i++) {
    const key = `${Math.floor(list[i].x / CHUNK_M)},${Math.floor(list[i].z / CHUNK_M)}`;
    if (!byChunk.has(key)) byChunk.set(key, []);
    byChunk.get(key).push(i);
  }
  const col = new THREE.Color();
  for (const ids of byChunk.values()) {
    const make = (geometry, material, src) => {
      const im = new THREE.InstancedMesh(geometry, material, ids.length);
      ids.forEach((id, k) => { src.getMatrixAt(id, m); im.setMatrixAt(k, m); });
      if (src.instanceColor) ids.forEach((id, k) => { src.getColorAt(id, col); im.setColorAt(k, col); });
      im.computeBoundingSphere();
      im.matrixAutoUpdate = false;
      scene.add(im);
      return im;
    };
    const near = make(crowns.geometry, crownMat, crowns);
    const far = make(lowCrown, crownMat, crowns);
    far.visible = false;
    const trunk = make(trunks.geometry, trunkMat, trunks);
    chunks.push({ near, far, trunk, sphere: near.boundingSphere });
  }

  const shadows = softShadows(scene, list, groundAt, shadowTexture, (t) => [t.x, t.z, t.r * 1.15]);

  // The collider: a 20-face crown a little inside the drawn one, and the trunk,
  // written straight into one buffer (no per-tree geometry objects).
  const unitCrown = new THREE.IcosahedronGeometry(0.94, 0).toNonIndexed().attributes.position;
  const unitTrunk = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0).toNonIndexed().attributes.position;
  const per = unitCrown.count + unitTrunk.count;
  const pos = new Float32Array(n * per * 3), elem = new Float32Array(n * per);
  const v = new THREE.Vector3();
  let w = 0;
  for (let i = 0; i < n; i++) {
    for (const [im, unit] of [[crowns, unitCrown], [trunks, unitTrunk]]) {
      im.getMatrixAt(i, m);
      for (let k = 0; k < unit.count; k++, w++) {
        v.fromBufferAttribute(unit, k).applyMatrix4(m);
        pos[w * 3] = v.x; pos[w * 3 + 1] = v.y; pos[w * 3 + 2] = v.z;
        elem[w] = base + i;
      }
    }
  }
  const collider = new THREE.BufferGeometry();
  collider.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  collider.setAttribute("element", new THREE.BufferAttribute(elem, 1));
  const bvh = new MeshBVH(collider, { targetLeafSize: 8 });
  const elementAttr = collider.attributes.element;

  const all = [shadows];
  for (const c of chunks) all.push(c.near, c.far, c.trunk);
  return {
    meshes: all,
    bvh, list,
    raycastFirst(ray, far) {
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
      if (hit) hit.el = elements[elementAttr.getX(hit.face.a)] || null;
      return hit;
    },
    /** How high tree `t`'s crown is over (x, z), as it's drawn up close: -Infinity past its edge. */
    topOf(t, x, z) {
      crowns.getMatrixAt(t.i, m);
      const ray = new THREE.Ray(new THREE.Vector3(x, t.top + 5, z), new THREE.Vector3(0, -1, 0)).applyMatrix4(m.clone().invert()), c = crowns.geometry.attributes.position, idx = crowns.geometry.index;
      const at = (k, out) => out.fromBufferAttribute(c, idx ? idx.getX(k) : k), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), hit = new THREE.Vector3();
      let top = -Infinity;
      for (let k = 0, n = idx ? idx.count : c.count; k < n; k += 3) if (ray.intersectTriangle(at(k, a), at(k + 1, b), at(k + 2, d), false, hit)) top = Math.max(top, hit.applyMatrix4(m).y);
      return top;
    },
    /** The breeze, and each chunk's crowns near or far by the camera's distance. */
    update(t, camera) {
      uTime.value = t;
      if (!camera) return;
      for (const c of chunks) {
        const d = camera.position.distanceTo(c.sphere.center) - c.sphere.radius;
        const near = d < NEAR_M;
        if (c.near.visible !== near) { c.near.visible = near; c.far.visible = !near; }
      }
    },
  };
}

// ---- trees with a shape of their own (grove.js)

const HOLD = 0.88; // a clump is this solid to land on: loose sprigs past it give way

function plantGrove(scene, { crowns, trunks, base }, elements, groundAt, shadowTexture, shapes, coarse) {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const trees = [], list = [];
  for (let i = 0; i < crowns.count; i++) {
    crowns.getMatrixAt(i, m);
    m.decompose(p, q, s);
    const el = elements[base + i] || null, of = treeOf({ at: p.toArray(), half: s.toArray(), kind: el?.kind, dbh: el?.floors, species: el?.typology, clumps: shapes[i] });
    const { x, y, R, T } = of.spec, leaf = new THREE.Color(FORM_COLORS.grove), bark = new THREE.Color(of.bark);
    if (crowns.instanceColor) crowns.getColorAt(i, leaf);
    const grown = growTree(of.spec);
    trees.push({ x, y, grown, leaf, bark });
    // Its middle and its reach, for its shadow and for what might touch it; and the top of its highest clump, to perch on.
    const box = new THREE.Box3(), c = new THREE.Vector3();
    let crest = grown.clumps[0];
    for (const u of grown.clumps) {
      box.expandByPoint(c.set(u.x - u.w, u.z - u.v, -u.y - u.w)).expandByPoint(c.set(u.x + u.w, u.z + u.v, -u.y + u.w));
      if (u.z + u.v > crest.z + crest.v) crest = u;
    }
    const perch = new THREE.Vector3(crest.x, crest.z + crest.v * HOLD, -crest.y);
    list.push({ x, z: -y, cy: (box.min.y + box.max.y) / 2, r: R, top: box.max.y, el, box: box.expandByPoint(c.set(x - T, 0, -y - T)).expandByPoint(c.set(x + T, 0, -y + T)), perch, grown });
  }
  const uTime = { value: 0 };
  const leaves = sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uTime, [0.04, 0.03], 0.16);
  const bark = new THREE.MeshLambertMaterial({ vertexColors: true });
  const shadows = softShadows(scene, list, groundAt, shadowTexture, (t) => [(t.box.min.x + t.box.max.x) / 2, (t.box.min.z + t.box.max.z) / 2, Math.max(t.box.max.x - t.box.min.x, t.box.max.z - t.box.min.z) * 0.56]);
  const grove = new Grove(scene, trees, { leaves, bark, chunk: 65, under: coarse ? -1 : 5, near: coarse ? 18 : 36, mid: coarse ? 70 : 150 });

  // What the sparrow and a tap can touch: each clump as the ellipsoid it's drawn round, each limb as a tapering rod. Found
  // through squares of trees, then each tree's box.
  const CELL = 26, cells = new Map(), key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const t of list) {
    const k = key(t.x, t.z);
    if (!cells.has(k)) cells.set(k, { box: new THREE.Box3(), trees: [] });
    cells.get(k).trees.push(t); cells.get(k).box.union(t.box);
  }
  const squares = [...cells.values()];
  const rods = (t) => (t.rods ||= t.grown.limbs.flatMap((l) => l.slice(1).map((b, i) => [l[i], b])).filter(([a]) => a.r > 0.045)
    .map(([a, b]) => ({ a: new THREE.Vector3(a.x, a.z, -a.y), b: new THREE.Vector3(b.x, b.z, -b.y), ra: a.r, rb: Math.min(a.r, b.r) })));
  const o = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3(), near = new THREE.Vector3(), mid = new THREE.Vector3(), ab = new THREE.Vector3(), oa = new THREE.Vector3(), reach = new THREE.Box3();

  return {
    get meshes() { return [shadows, ...grove.meshes]; },
    list,
    /** The first clump or limb along a ray, as three-mesh-bvh would give it: { distance, point, face: { normal }, el }. */
    raycastFirst(ray, far) {
      let best = far, tree = null;
      const hits = (box) => box.containsPoint(ray.origin) || (ray.intersectBox(box, near) && near.distanceTo(ray.origin) < best);
      for (const sq of squares) {
        if (!hits(sq.box)) continue;
        for (const t of sq.trees) {
          if (!hits(t.box)) continue;
          for (const c of t.grown.clumps) {
            const w = c.w * HOLD, v = c.v * HOLD;
            o.set((ray.origin.x - c.x) / w, (ray.origin.y - c.z) / v, (ray.origin.z + c.y) / w); d.set(ray.direction.x / w, ray.direction.y / v, ray.direction.z / w);
            const A = d.dot(d), B = o.dot(d), D = B * B - A * (o.dot(o) - 1);
            if (D < 0) continue;
            const e = Math.sqrt(D), at = -B - e >= 0 ? (-B - e) / A : (-B + e) / A; // from inside a clump, its far side
            if (at < 0 || at >= best) continue;
            best = at; tree = t; n.copy(o).addScaledVector(d, at); n.set(n.x / w, n.y / v, n.z / w).normalize();
          }
          for (const { a, b, ra, rb } of rods(t)) { // a rod's side; its ends are inside the next one
            ab.subVectors(b, a); oa.subVectors(ray.origin, a);
            const r = (ra + rb) / 2, L = ab.dot(ab), dl = ab.dot(ray.direction), ol = ab.dot(oa);
            const A = L - dl * dl, B = L * oa.dot(ray.direction) - ol * dl, D = B * B - A * (L * oa.dot(oa) - ol * ol - r * r * L);
            if (D < 0 || A < 1e-9) continue;
            const at = (-B - Math.sqrt(D)) / A, y = ol + at * dl;
            if (at < 0 || at >= best || y < 0 || y > L) continue;
            best = at; tree = t; n.copy(oa).addScaledVector(ray.direction, at).addScaledVector(ab, -y / L).normalize();
          }
        }
      }
      return tree && { distance: best, point: ray.at(best, new THREE.Vector3()), face: { normal: n.clone() }, el: tree.el };
    },
    /** Move a small upright capsule (`seg`, its two ends; `R` round) clear of any clump or limb it's in. */
    pushOut(seg, R) {
      reach.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(R);
      for (const sq of squares) {
        if (!sq.box.intersectsBox(reach)) continue;
        for (const t of sq.trees) {
          if (!t.box.intersectsBox(reach)) continue;
          for (const { a, b, ra, rb } of rods(t)) {
            mid.lerpVectors(seg.start, seg.end, 0.5); ab.subVectors(b, a);
            const f = THREE.MathUtils.clamp(oa.subVectors(mid, a).dot(ab) / ab.dot(ab), 0, 1), r = ra + (rb - ra) * f + R;
            n.copy(mid).sub(a).addScaledVector(ab, -f);
            const far = n.length();
            if (far >= r || far < 1e-6) continue;
            n.multiplyScalar((r - far) / far); seg.start.add(n); seg.end.add(n);
          }
          for (const c of t.grown.clumps) {
            const w = c.w * HOLD + R, v = c.v * HOLD + R;
            mid.lerpVectors(seg.start, seg.end, 0.5); o.set((mid.x - c.x) / w, (mid.y - c.z) / v, (mid.z + c.y) / w);
            const f = o.length();
            if (f >= 1) continue;
            if (f < 1e-3) o.set(0, 1e-3, 0);
            n.set(o.x / w, o.y / v, o.z / w); // which way is out, steepest first
            n.multiplyScalar(((1 - f) * o.length()) / n.lengthSq()); seg.start.add(n); seg.end.add(n);
          }
        }
      }
    },
    /** The breeze, and how much of each square of trees is drawn, by the camera's distance: their limbs a few trees a frame. */
    update(t, camera) {
      uTime.value = t;
      if (!camera) return;
      grove.update(camera.position, 4); // (and shows them again, if an era that hid them is over)
    },
    settled: (camera) => grove.settled(camera.position),
    materials: [leaves, bark],
    grove,
  };
}
