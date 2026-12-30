// Loads a street-smarts GLB into a few cheap meshes, the element table, and
// one collision BVH.
//
// A packed GLB (tools/vibe-render/pack_glb.py) arrives as one mesh per
// material, with the element table in its root extras. An older, unpacked
// one (a node per solid, a primitive per face) is merged here by material,
// so it draws in ~15 calls too; its elements come from the node names.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBVH } from "three-mesh-bvh";
import { readElements } from "./answers.js";
import { takeTrees } from "./trees.js";
import { readDetail } from "./frontages.js";
import { bakedMaterial } from "./bakedlight.js";

const NAME = /^(.*?)_(\d+)_(.*)$/; // render.py's f"{group}_{n}_{kind}"
// Kinds that keep their translucency here: the halos, and the ghostly
// low-confidence kinds (render.py's CONFIDENCE_ALPHA). Everything else is
// solid: you walk around it.
const SEE_THROUGH = new Set(["undecided", "building_unshaped"]);

/** `apart` (a promise of buildings.json, or of null): the elements it lists are kept out of the meshes and the collider,
 *  and handed over as `masses`, for measured.js to stand up and then replace, tile by tile. */
export async function loadSite(url, onProgress, apart = null, squeezed = false) {
  const loader = new GLTFLoader();
  if (squeezed) loader.setMeshoptDecoder((await import("three/addons/libs/meshopt_decoder.module.js")).MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (e) => {
    if (onProgress) onProgress(e.lengthComputable && e.total ? e.loaded / e.total : null);
  });
  gltf.scene.updateMatrixWorld(true);
  let table = null;
  gltf.scene.traverse((o) => { if (o.userData && o.userData.streetSmarts) table = o.userData.streetSmarts; });
  // P171's trees are instanced; they're drawn and collided apart (trees.js).
  const trees = table ? takeTrees(gltf.scene, readElements(table)) : null;
  // Walls, openings and shop fronts, for the street-level detail (frontages.js).
  const detail = table ? await readDetail(gltf.parser, table).catch(() => null) : null;
  const parts = table ? packedParts(gltf, table) : looseParts(gltf);
  // Waypoints: glTF camera nodes a pipeline placed (a tour's stops), with where to look in their extras.
  const waypoints = new Map();
  gltf.scene.traverse((o) => {
    const x = o.userData;
    if (!x || !x.waypoint) return;
    const eye = o.getWorldPosition(new THREE.Vector3());
    const look = Array.isArray(x.look) ? new THREE.Vector3(...x.look) : eye.clone().add(o.getWorldDirection(new THREE.Vector3()).negate());
    waypoints.set(x.waypoint, { id: x.waypoint, eye, stand: table && table.light ? eye.clone() : new THREE.Vector3(eye.x, 0.2, eye.z), look, title: x.title || null, source: x.source || null });
  });
  // Open water's outlines (Ghent's Hague), for a hole in the walk's ground disc where the water lies below it.
  const water = table && table.water && table.water.version === 1 ? table.water : null;
  // The greens that lie below the land to hold rain (Eastside's), the same way: their outlines, and the land's level.
  const sunk = table && table.sunk && table.sunk.version === 1 ? table.sunk : null;
  const index = await apart;
  return { ...assemble(parts, index ? new Set(index.tiles.flatMap((t) => t.els)) : null), trees, detail, transit: (table && table.transit) || [], facts: (table && table.facts) || null, waypoints, overlays: (table && table.overlays) || [], water, sunk,
    /** Light that's painted on: the hours the model holds, and the land's colour in each (bakedlight.js). */
    light: (table && table.light && table.light.version === 1 && table.light) || null,
    /** Each street's line, for the floor laid on it (streetfloor.js): pack_glb.py's rows. */
    streets: (table && table.streets && table.streets.version === 1 && table.streets.rows) || [] };
}

// -> { elements, pieces: [{ geometry (world space, position+normal, indexed), ranges, source material }] }
function packedParts(gltf, table) {
  const elements = readElements(table);
  const pieces = [], baked = table.light && table.light.version === 1 ? table.light : null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const g = new THREE.BufferGeometry();
    if (baked) { // its light is painted on (bakedlight.js): finished colours for each hour, and positions packed small
      const p = o.geometry.attributes.position, at = new Float32Array(p.count * 3), v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray(at, i * 3);
      g.setAttribute("position", new THREE.BufferAttribute(at, 3));
      baked.hours.forEach((_, k) => g.setAttribute(`light${k}`, o.geometry.attributes[`_light_${k}`]));
      g.setIndex(o.geometry.index);
      pieces.push({ geometry: g, ranges: o.userData.ranges || [], material: o.material, baked: { glass: !!o.material.transparent, hours: baked.hours.length } });
      return;
    }
    g.setAttribute("position", o.geometry.attributes.position);
    if (o.geometry.attributes.normal) g.setAttribute("normal", o.geometry.attributes.normal);
    g.setIndex(o.geometry.index);
    g.applyMatrix4(o.matrixWorld);
    // A model packed without normals (pack_glb normals=False): every face has its own vertices, so they come out flat.
    if (!g.attributes.normal) g.computeVertexNormals();
    pieces.push({ geometry: g, ranges: o.userData.ranges || [], material: o.material });
  });
  return { elements, pieces };
}

function looseParts(gltf) {
  const elements = [];
  const byMaterial = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    let named = o, m = null;
    while (named && !(m = NAME.exec(named.name || ""))) named = named.parent;
    let e = elements.findIndex((x) => x.node === named);
    if (e < 0) {
      e = elements.length;
      elements.push({ index: e, node: named, group: m ? m[1] : "other", kind: m ? m[3] : (o.name || ""), source: null, typology: null, floors: null });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", o.geometry.attributes.position.clone());
    g.setAttribute("normal", o.geometry.attributes.normal.clone());
    g.setIndex(o.geometry.index ? o.geometry.index.clone() : null);
    g.applyMatrix4(o.matrixWorld);
    const slot = byMaterial.get(o.material) || { geos: [], ranges: [], tris: 0 };
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    slot.ranges.push(e, slot.tris, tris);
    slot.tris += tris;
    slot.geos.push(g.index ? g : g.toNonIndexed());
    byMaterial.set(o.material, slot);
  });
  for (const el of elements) delete el.node;
  const pieces = [];
  for (const [material, slot] of byMaterial) {
    pieces.push({ geometry: mergeGeometries(slot.geos, false), ranges: slot.ranges, material });
  }
  return { elements, pieces };
}

/**
 * Walls darken a little toward the ground they stand on (a cheap stand-in for
 * the light a street loses between buildings), and each solid takes its tint.
 * Ground slabs and roofs aren't darkened: only faces that stand up.
 */
function shadeWalls(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aTint;\nvarying float vTint, vWall, vY;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vTint = aTint;
        vec3 wn = normalize(mat3(modelMatrix) * objectNormal);
        vWall = 1.0 - abs(wn.y);
        vY = (modelMatrix * vec4(transformed, 1.0)).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vTint, vWall, vY;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float ao = mix(0.68, 1.0, smoothstep(0.0, 2.6, vY)) * mix(1.0, 1.06, smoothstep(6.0, 20.0, vY));
        diffuseColor.rgb *= vTint * mix(1.0, ao, vWall);`);
  };
}

/** The water's clock (P64's ponds and streams ripple): main.js sets .value each frame. */
export const waterTime = { value: 0 };
/** Open water: a sheen that catches the sun, and a slow ripple in it. */
function waterMaterial(color) {
  const m = new THREE.MeshPhongMaterial({ color, specular: 0x9cc0c4, shininess: 90 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vWPos;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize(normal + vec3(sin(vWPos.x * 0.9 + uTime * 1.3) + sin(vWPos.z * 1.7 - uTime * 0.8) * 0.5, 0.0,
                                         cos(vWPos.z * 0.8 + uTime * 1.1) + cos(vWPos.x * 1.5 + uTime * 0.6) * 0.5) * 0.05);`);
  };
  return m;
}

/** Take the triangles of the elements in `apart` out of a piece: into `masses`, by element, each with the piece's colour. */
function takeApart(piece, apart, masses) {
  const g = piece.geometry, pos = g.attributes.position, idx = g.index, r = piece.ranges, kept = [], ranges = [];
  let any = false;
  for (let k = 0; k < r.length; k += 3) if (apart.has(r[k])) any = true;
  if (!any) return piece;
  const color = piece.material && piece.material.color ? piece.material.color : new THREE.Color("#999999");
  for (let k = 0; k < r.length; k += 3) {
    const at = r[k + 1] * 3, n = r[k + 2] * 3;
    if (!apart.has(r[k])) {
      ranges.push(r[k], kept.length / 3, r[k + 2]);
      for (let t = at; t < at + n; t++) kept.push(idx ? idx.getX(t) : t);
      continue;
    }
    const p = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) { const v = idx ? idx.getX(at + t) : at + t; p[t * 3] = pos.getX(v); p[t * 3 + 1] = pos.getY(v); p[t * 3 + 2] = pos.getZ(v); }
    if (!masses.has(r[k])) masses.set(r[k], []);
    masses.get(r[k]).push({ pos: p, color });
  }
  if (!kept.length) return null;
  g.setIndex(kept);
  return { ...piece, ranges };
}

/** A lawn's color, a bed's or a leafy floor's: as much green as red, and well more than blue. */
const isGrass = ({ r, g, b }) => r <= g * 1.12 && b < g * 0.6;

function assemble({ elements, pieces }, apart = null) {
  const masses = new Map();
  if (apart) pieces = pieces.map((p) => takeApart(p, apart, masses)).filter(Boolean);
  const bounds = new THREE.Box3();
  const boxes = elements.map(() => new THREE.Box3());
  const meshes = [];
  const colliderGeos = [];
  const v = new THREE.Vector3();
  for (const [e, parts] of masses) for (const { pos } of parts) for (let i = 0; i < pos.length; i += 3) boxes[e].expandByPoint(v.fromArray(pos, i));
  for (const e of masses.keys()) bounds.union(boxes[e]);

  for (const piece of pieces) {
    const g = piece.geometry;
    const pos = g.attributes.position, idx = g.index;
    const r = piece.ranges;
    // Element of every vertex (each solid has its own vertices), for the collider.
    const vertEl = new Float32Array(pos.count).fill(-1);
    const kinds = new Set(), groups = new Set(), eras = new Set();
    for (let k = 0; k < r.length; k += 3) {
      const e = r[k], box = boxes[e];
      if (elements[e]) { kinds.add(elements[e].kind); groups.add(elements[e].group); eras.add(elements[e].era); }
      for (let t = r[k + 1] * 3, end = (r[k + 1] + r[k + 2]) * 3; t < end; t++) {
        const vi = idx ? idx.getX(t) : t;
        vertEl[vi] = e;
        box.expandByPoint(v.fromBufferAttribute(pos, vi));
      }
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    bounds.union(g.boundingBox);

    const src = piece.material || {};
    const halo = groups.has("activity_glow");
    const seeThrough = halo || [...kinds].some((k) => SEE_THROUGH.has(k));
    const glow = groups.size > 0 && [...groups].every((g) => g === "activity" || g === "activity_glow");
    const color = src.color ? src.color.clone() : new THREE.Color("#999999");
    const isContext = kinds.size === 1 && kinds.has("context");
    if (isContext) color.lerp(new THREE.Color("#d9cfc0"), 0.35); // backdrop, not the model
    const isWater = kinds.size > 0 && [...kinds].every((k) => k === "pond" || k === "stream" || k === "water");
    const m = piece.baked ? bakedMaterial(piece.baked) : isWater ? waterMaterial(color) : new THREE.MeshLambertMaterial({ color });
    if (!isWater && !piece.baked) shadeWalls(m, kinds);
    // A slight brightness difference per solid, so neighbors read apart (style, not data).
    const tint = new Float32Array(pos.count).fill(1);
    for (let k = 0; k < r.length; k += 3) {
      const h = Math.sin(r[k] * 12.9898) * 43758.5453;
      const v = 0.93 + 0.12 * (h - Math.floor(h));
      for (let tt = r[k + 1] * 3, end = (r[k + 1] + r[k + 2]) * 3; tt < end; tt++) tint[idx ? idx.getX(tt) : tt] = v;
    }
    g.setAttribute("aTint", new THREE.BufferAttribute(tint, 1));
    if (seeThrough && src.opacity < 0.99) {
      m.transparent = true;
      m.opacity = halo ? 0.45 : Math.max(0.35, src.opacity);
      m.depthWrite = false;
    }
    if (src.emissive && (src.emissive.r + src.emissive.g + src.emissive.b) > 0) {
      m.emissive.copy(src.emissive);
      m.emissiveIntensity = Math.min(2.5, src.emissiveIntensity || 1);
    }
    if (glow) { m.emissive.copy(color); m.emissiveIntensity = halo ? 0.6 : 0.25; }
    const mesh = new THREE.Mesh(g, m);
    // A mesh belongs to one year where the model holds two (a pipeline keeps each year's materials apart).
    const era = eras.size === 1 ? [...eras][0] : null;
    if (eras.size > 1 && [...eras].some((x) => x)) console.warn("a mesh mixes years:", [...eras]);
    mesh.userData = { ranges: r, kinds, groups, glow, halo, era };
    mesh.matrixAutoUpdate = false;
    meshes.push(mesh);

    // The collider: positions and element ids only.
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", pos);
    cg.setAttribute("element", new THREE.BufferAttribute(vertEl, 1));
    cg.setIndex(idx);
    cg.setAttribute("green", new THREE.BufferAttribute(new Uint8Array(pos.count).fill(isGrass(color) ? 1 : 0), 1));
    colliderGeos.push({ cg, era });
  }

  // One collider, or one a year where the model holds two: each year's own solids and what both share.
  const eraIds = [...new Set(colliderGeos.map((c) => c.era).filter(Boolean))];
  const collider = (era) => new MeshBVH(mergeGeometries(colliderGeos.filter((c) => !c.era || c.era === era).map((c) => c.cg), false), { targetLeafSize: 8 });
  const bvhs = eraIds.length ? Object.fromEntries(eraIds.map((e) => [e, collider(e)])) : null;
  const bvh = bvhs ? bvhs[eraIds[0]] : collider(null);

  for (const [i, el] of elements.entries()) {
    el.box = boxes[i];
    el.center = boxes[i].isEmpty() ? null : boxes[i].getCenter(new THREE.Vector3());
  }
  const at = new THREE.Vector3();
  return {
    meshes, elements, bounds, bvh, bvhs, masses,
    /** Colliders that come and go (measured.js: one for each tile of buildings): { bvh, box }. */
    solids: [],
    /** The nearest thing of the model along a ray: the current collider's, or one of the solids'. */
    raycastFirst(ray, far) {
      let best = this.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
      if (best) best.of = this.bvh;
      for (const s of this.solids) {
        if (!s.box.containsPoint(ray.origin)) {
          const p = ray.intersectBox(s.box, at);
          if (!p || p.distanceTo(ray.origin) > (best ? best.distance : far)) continue;
        }
        const h = s.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
        if (h && (!best || h.distance < best.distance)) { h.of = s.bvh; best = h; }
      }
      return best;
    },
    /** The element a raycastFirst hit landed on, or null. */
    elementOfHit(hit) {
      if (!hit || !hit.face) return null;
      const e = (hit.of || this.bvh).geometry.attributes.element.getX(hit.face.a);
      return e >= 0 ? elements[e] : null;
    },
    /** Whether a raycastFirst hit landed on grass or planting, by its color (a yard's lawn and its drive are one element). */
    greenAt(hit) {
      const g = hit && hit.face && (hit.of || this.bvh).geometry.attributes.green;
      return !!g && g.getX(hit.face.a) > 0;
    },
  };
}
