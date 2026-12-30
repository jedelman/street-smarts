// The street itself, underfoot and on its walls, after the lanes of El Born in Barcelona. What's there was read by
// eye from openly licensed photographs of twelve of its streets and squares, and counted in the city's own inventory
// (docs/local-patterns.md): slabs in rows across the lane from wall to wall with no curb, the low line and its iron
// grates down the middle, lanterns on brackets instead of posts, a stone at each door, posts only where vehicles
// could turn in, and smaller stones in the squares, where the seats and the lamp posts are.
//
// The plan gives each street's line, its width and what it's laid with (pack_glb.py's add_streets). The size and
// color of the stones, and where each lantern, post and doorstone goes, are ours.
import * as THREE from "three";
import { Parts, FULL_BOX, POST, CONE, SHRUB } from "./frontages.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBVH } from "three-mesh-bvh";
import { stretches, ownerGrid, lanternSpots, mouths, postsAcross, grain, PATH_M } from "./streetplan.js";

const IRON = "#24262a", DOORSTONE = "#a79f92", SAWN = ["#b0a694", "#a99f8e", "#b6ac9b"];

// ---------------------------------------------------------------- the floor
const FLOOR_HEAD = `
uniform highp usampler2D uOwner;
uniform highp sampler2D uStretch;
uniform vec3 uGrid; // west and north corner, cells a metre
varying vec3 vWP;
varying vec3 vGrain; // a square's: the way its stones run, and 1
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// How much of a pixel \`fw\` metres across falls in the joint nearest to x, joints \`w\` wide every \`every\` metres.
float joint(float x, float every, float w, float fw) {
  float d = abs(fract(x / every + 0.5) - 0.5) * every, k = max(fw, 0.002);
  float near = clamp((w + k) * 0.5 - d, 0.0, min(w, k)) / k;
  return mix(near, w / every, smoothstep(0.35, 0.9, k / every));
}
// Stones \`deep\` along the way you walk and \`wide\` across it, each row's joints off the last one's: .x the joints, .y the stone's own tone (-1..1).
vec2 stones(vec2 p, vec2 fw, float deep, float wide, float w, float seed) {
  float row = floor(p.x / deep), y = p.y + wide * (0.5 * mod(row, 2.0) + 0.3 * hash21(vec2(row, seed)));
  float j = max(joint(p.x, deep, w, fw.x), joint(y, wide, w, fw.y));
  float tone = hash21(vec2(row + seed * 7.0, floor(y / wide))) * 2.0 - 1.0;
  return vec2(j, tone * (1.0 - smoothstep(0.3, 1.0, max(fw.x / deep, fw.y / wide))));
}`;

const FLOOR_BODY = `
#define PATH ${PATH_M.toFixed(3)}
if (vWall < 0.5) {
  vec2 px = dFdx(vWP.xz), py = dFdy(vWP.xz), p = vec2(0.0), d = vec2(0.0);
  float mode = 0.0, seed = 1.0, past = 0.0;
  if (vGrain.z > 0.5) { d = normalize(vGrain.xy); p = vec2(dot(vWP.xz, d), dot(vWP.xz, vec2(-d.y, d.x))); mode = 3.0; }
  else {
    // The four cells around this spot, and the nearest of their stretches: the grid says who's near, the lines say who's nearest.
    ivec2 at = ivec2(floor((vWP.xz - uGrid.xy) * uGrid.z - 0.5)), size = textureSize(uOwner, 0);
    uint seen = 0u;
    float best = 1e6;
    for (int k = 0; k < 4; k++) {
      ivec2 c = at + ivec2(k & 1, k >> 1);
      uint own = c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y ? 0u : texelFetch(uOwner, c, 0).r;
      if (own == 0u || own == seen) continue;
      seen = own;
      vec4 a = texelFetch(uStretch, ivec2(int(own) - 1, 0), 0), b = texelFetch(uStretch, ivec2(int(own) - 1, 1), 0);
      vec2 q = vWP.xz - a.xy, l = vec2(dot(q, a.zw), dot(q, vec2(-a.w, a.z)));
      float over = max(max(-l.x, l.x - fract(b.w) * 1000.0), 0.0), far = length(vec2(over, l.y)) - b.y * 0.5;
      if (far < best) { best = far; past = over; d = a.zw; p = vec2(l.x + b.x, l.y); mode = b.z; seed = floor(b.w); }
    }
  }
  if (mode > 0.0) {
    vec2 n = vec2(-d.y, d.x), fw = vec2(abs(dot(px, d)) + abs(dot(py, d)), abs(dot(px, n)) + abs(dot(py, n)));
    vec3 base = diffuseColor.rgb;
    if (mode < 1.5) { // a lane: slabs in rows across it, and down its low middle the channel that carries the rain to the greens (rain.py): long stone lids with a slot between them, a grate now and then
      vec2 s = stones(p, fw, 0.42, 0.72, 0.014, seed);
      // Gray stone, some of it warmer, a little darker toward the low line, where the wet stands.
      vec3 stone = mix(vec3(0.275, 0.262, 0.24), vec3(0.35, 0.305, 0.24), smoothstep(-0.2, 1.0, s.y)) * (1.0 + 0.12 * s.y);
      stone *= 1.0 - 0.16 * exp(-p.y * p.y / 0.7);
      float run = clamp((0.23 + fw.y * 0.5 - abs(p.y)) / max(fw.y, 0.002), 0.0, 1.0) * min(1.0, 0.46 / max(fw.y, 0.46));
      vec2 r = stones(p + 0.31, fw, 0.9, 40.0, 0.014, seed + 3.0);
      stone = mix(stone, vec3(0.243, 0.232, 0.213) * (1.0 + 0.06 * r.y), run);
      s.x = mix(s.x, r.x, run);
      stone *= 1.0 - 0.52 * s.x;
      stone *= 1.0 - 0.8 * clamp((0.006 + fw.y * 0.5 - abs(p.y)) / max(fw.y, 0.002), 0.0, 1.0) * min(1.0, 0.012 / max(fw.y, 0.012)); // half an inch, so a small wheel crosses it
      vec2 g = vec2(mod(p.x + seed * 5.0, 12.0) - 6.0, p.y);
      if (abs(g.x) < 0.38 && abs(g.y) < 0.21) stone = vec3(0.03) + 0.05 * joint(g.x, 0.032, 0.02, fw.x);
      diffuseColor.rgb = stone;
    } else if (mode < 2.5) { // a green street: stones set in the grass, some of them long since grown over, and down the middle a smooth path for anything on small wheels
      vec2 s = stones(p, fw, 0.62, 0.78, 0.17, seed);
      float row = floor(p.x / 0.62), y = p.y + 0.78 * (0.5 * mod(row, 2.0) + 0.3 * hash21(vec2(row, seed)));
      float gone = step(0.9 - 0.25 * smoothstep(1.2, 2.8, abs(p.y)), hash21(vec2(row + 11.0, floor(y / 0.78) + seed)));
      gone *= 1.0 - smoothstep(0.4, 1.2, max(fw.x, fw.y));
      vec3 grass = vec3(0.15, 0.215, 0.082) * (0.92 + 0.16 * hash21(floor(vWP.xz * 9.0)) * (1.0 - smoothstep(0.03, 0.12, max(fw.x, fw.y))));
      vec3 floorAt = mix(vec3(0.30, 0.285, 0.25) * (1.0 + 0.12 * s.y), grass, max(s.x, gone));
      // The path: broad slabs sawn flat, two across, their joints tight enough to roll over. Paler than the rest, so it's easy to find.
      vec2 w = stones(p, fw, 1.2, PATH * 0.5, 0.006, seed + 5.0);
      vec3 sawn = vec3(0.445, 0.40, 0.325) * (1.0 + 0.05 * w.y) * (1.0 - 0.45 * w.x);
      float wide = max(fw.y, 0.004), edge = PATH * 0.5 - length(vec2(past, p.y));
      diffuseColor.rgb = mix(floorAt, sawn, clamp(edge / wide + 0.5, 0.0, 1.0));
    } else { // a square: smaller stones
      vec2 s = stones(p, fw, 0.2, 0.42, 0.012, 2.0);
      diffuseColor.rgb = mix(base, vec3(0.42, 0.37, 0.30), 0.5) * (1.0 + 0.11 * s.y) * (1.0 - 0.42 * s.x);
    }
  }
}`;

function layFloor(material, uniforms) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aGrain;\nvarying vec3 vWP, vGrain;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGrain = aGrain;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FLOOR_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FLOOR_BODY}`);
  };
  material.customProgramCacheKey = () => "street-floor";
  material.needsUpdate = true;
}

/** The outline of one element's top face: the edges that only one of its triangles has. */
function outline(geometry, from, count) {
  const pos = geometry.attributes.position, idx = geometry.index, at = (t) => (idx ? idx.getX(t) : t);
  let top = -Infinity;
  for (let t = from; t < from + count; t++) top = Math.max(top, pos.getY(at(t)));
  const edges = new Map(), key = (v) => `${Math.round(pos.getX(v) * 100)},${Math.round(pos.getZ(v) * 100)}`;
  for (let t = from; t < from + count; t += 3) {
    const v = [at(t), at(t + 1), at(t + 2)];
    if (v.some((k) => pos.getY(k) < top - 0.01)) continue;
    for (let k = 0; k < 3; k++) {
      const a = key(v[k]), b = key(v[(k + 1) % 3]), e = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (edges.has(e)) edges.set(e, null);
      else edges.set(e, [pos.getX(v[k]), pos.getZ(v[k]), pos.getX(v[(k + 1) % 3]), pos.getZ(v[(k + 1) % 3])]);
    }
  }
  return [...edges.values()].filter(Boolean);
}

/** Lay the stones on every street and square of `site` (its streets as pack_glb.py's rows). */
export function layStones(site, rows, { coarse = false } = {}) {
  const list = stretches(rows), grid = ownerGrid(list, { cell: coarse ? 0.8 : 0.5 });
  if (!grid) return 0;
  const owner = new THREE.DataTexture(grid.owner, grid.w, grid.h, THREE.RedIntegerFormat, THREE.UnsignedShortType);
  owner.internalFormat = "R16UI";
  owner.unpackAlignment = 2;
  owner.needsUpdate = true;
  const data = new Float32Array(list.length * 8);
  list.forEach((s, k) => {
    data.set([s.ax, s.az, s.dx, s.dz], k * 4);
    data.set([s.s0, s.half, s.mode, (s.street % 97) + 1 + Math.min(s.len, 999) / 1000], (list.length + k) * 4); // seed, and its length after the point
  });
  const stretch = new THREE.DataTexture(data, list.length, 2, THREE.RGBAFormat, THREE.FloatType);
  stretch.needsUpdate = true;
  const uniforms = { uOwner: { value: owner }, uStretch: { value: stretch }, uGrid: { value: new THREE.Vector3(grid.x0, grid.z0, 1 / grid.cell) } };
  let n = 0;
  for (const m of site.meshes) {
    const { kinds, ranges } = m.userData, square = kinds.size === 1 && kinds.has("plaza");
    if (kinds.size && [...kinds].every((k) => k === "arterial")) Object.assign(m.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); // where a street runs out onto a road, at the same height, the road shows
    if (!square && ![...kinds].every((k) => /^(pedestrian|local|street)(_grass)?$/.test(k))) continue;
    const g = m.geometry, frame = new Float32Array(g.attributes.position.count * 3);
    if (square) for (let k = 0; k < ranges.length; k += 3) {
      const from = ranges[k + 1] * 3, count = ranges[k + 2] * 3, [dx, dz] = grain(outline(g, from, count));
      for (let t = from; t < from + count; t++) frame.set([dx, dz, 1], (g.index ? g.index.getX(t) : t) * 3);
    }
    g.setAttribute("aGrain", new THREE.BufferAttribute(frame, 3));
    layFloor(m.material, uniforms);
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- on the walls
/**
 * Lanterns for lamps.js: [x, z, "bracket", "other", yaw], the yaw facing the street. One goes up where a wall of a
 * building stands beside the lane at lantern height with no window, door or porch in its way; near misses try a
 * little further along. `cast(x, y, z, dx, dz, far)` -> { point, el } or null: the first thing of the model that way.
 */
export function hangLanterns(rows, detail, cast) {
  const W = detail.walls, O = detail.openings, CELL = 12, cells = new Map(), byWall = new Map();
  for (let i = 0; i < detail.nWalls; i++) {
    const [ax, az, dx, dz, , , len] = W.subarray(i * 9, i * 9 + 7);
    for (let t = 0, seen = null; t <= len + CELL / 2; t += CELL / 2) {
      const d = Math.min(t, len), key = `${Math.floor((ax + dx * d) / CELL)},${Math.floor((az + dz * d) / CELL)}`;
      if (key === seen) continue;
      seen = key;
      if (!cells.has(key)) cells.set(key, new Set());
      cells.get(key).add(i);
    }
  }
  for (let i = 0; i < detail.nOpenings; i++) { const w = O[i * 6]; if (!byWall.has(w)) byWall.set(w, []); byWall.get(w).push(i * 6); }
  const clear = (x, z) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const w of cells.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`) || []) {
      const [ax, az, dx, dz, nx, nz, len] = W.subarray(w * 9, w * 9 + 7), qx = x - ax, qz = z - az, a = qx * dx + qz * dz;
      if (Math.abs(qx * nx + qz * nz) > 0.12 || a < 0.35 || a > len - 0.35) continue;
      for (const o of byWall.get(w) || []) {
        const mid = O[o + 2] / 100, lo = O[o + 3] / 100, hi = lo + O[o + 5] / 100, half = O[o + 4] / 200;
        if (Math.abs(mid - a) < half + 0.3 && hi > 3.55 && lo < 4.2) return null;
      }
      return [nx, nz];
    }
    return null;
  };
  const out = [];
  for (const s of lanternSpots(rows)) {
    for (const shift of [0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6]) {
      const x = s.x + s.dx * shift, z = s.z + s.dz * shift, hit = cast(x, 3.9, z, s.nx, s.nz, 11);
      if (!hit || !hit.el || hit.el.group !== "buildings") continue;
      const n = clear(hit.point.x, hit.point.z);
      if (!n) continue;
      if (out.some((o) => Math.hypot(o[0] - hit.point.x, o[1] - hit.point.z) < 7)) break;
      out.push([hit.point.x, hit.point.z, "bracket", "other", Math.atan2(n[0], n[1])]);
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------- on the ground
/**
 * A stone at every street door, and iron posts across the mouths of the walking streets. `ground(x, z)` -> the height
 * of open street or square there, or null (a building, a park, a tree in the way). `ways`: the level way each door on a
 * green street needs (streetplan.js's doorWays), laid in slabs. Returns { meshes, posts, doorstones, bvh, update(camera) }:
 * `bvh` is the ways' own stone, to stand on.
 */
export function furnish(scene, rows, detail, ground, { coarse = false, ways = [] } = {}) {
  const lambert = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const parts = new Parts({
    stone: { geometry: FULL_BOX, material: lambert, reach: 70, chunk: 60 },
    post: { geometry: POST, material: lambert, reach: 130, chunk: 120 },
    cap: { geometry: SHRUB, material: lambert, reach: 130, chunk: 120 },
    foot: { geometry: CONE, material: lambert, reach: 60, chunk: 60 },
    slab: { geometry: FULL_BOX, material: lambert, reach: 170, chunk: 60 },
  });
  const M = new THREE.Matrix4(), R = new THREE.Matrix4(), S = new THREE.Matrix4(), T = new THREE.Matrix4(), col = new THREE.Color();
  const put = (kind, x, y, z, yaw, sx, sy, sz, color) => {
    M.copy(T.makeTranslation(x, y, z)).multiply(R.makeRotationY(yaw)).multiply(S.makeScale(sx, sy, sz));
    parts.add(kind, M, col.set(color));
  };
  const W = detail.walls, O = detail.openings;
  let doorstones = 0, posts = 0;
  const doorstone = (w, a, wide) => {
    if (!(W[w + 7] & 1)) return; // onto a street or a square
    const x = W[w] + W[w + 2] * a, z = W[w + 1] + W[w + 3] * a, nx = W[w + 4], nz = W[w + 5], y = ground(x + nx * 0.6, z + nz * 0.6);
    if (y == null) return;
    put("stone", x + nx * 0.2, y - 0.044, z + nz * 0.2, Math.atan2(nx, nz), wide + 0.36, 0.1, 0.4, DOORSTONE); // level with the street: no step at a door
    doorstones++;
  };
  const shops = new Map();
  for (const s of detail.shops) { if (!shops.has(s[0])) shops.set(s[0], []); shops.get(s[0]).push(s); }
  for (let i = 0; i < detail.nOpenings; i++) {
    const o = i * 6;
    if (!(O[o + 1] & 3) || O[o + 1] >> 2 || O[o + 3] > 15) continue; // a ground-floor door, at grade
    const a = O[o + 2] / 100;
    if (!(shops.get(O[o]) || []).some((s) => a > s[1] - 0.05 && a < s[2] + 0.05)) doorstone(O[o] * 9, a, O[o + 4] / 100);
  }
  for (const s of detail.shops) if (!s[6]) doorstone(s[0] * 9, s[3], s[4]); // a shop front's own door (not an arcade's)
  for (const m of mouths(rows)) for (const off of postsAcross(m.width)) {
    const x = m.x - m.dz * off, z = m.z + m.dx * off, y = ground(x, z);
    if (y == null) continue;
    put("foot", x, y + 0.05, z, 0, 0.3, 0.14, 0.3, IRON);
    put("post", x, y + 0.42, z, 0, 0.17, 0.84, 0.17, IRON);
    put("post", x, y + 0.7, z, 0, 0.21, 0.04, 0.21, IRON);
    put("cap", x, y + 0.86, z, 0, 0.2, 0.15, 0.2, IRON);
    posts++;
  }
  // The ways: slabs the width of the way, a hair above the street so they show over its grass, and as deep as the street is.
  const solid = [];
  ways.forEach((w, i) => {
    const dx = w.x1 - w.x0, dz = w.z1 - w.z0, len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / 0.95)), each = len / n, yaw = Math.atan2(dx, dz), top = w.y + 0.008 + (i % 3) * 0.001;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      put("slab", w.x0 + dx * f, top - 0.17, w.z0 + dz * f, yaw, w.width, 0.34, each - 0.006, SAWN[(i * 5 + k * 2) % 3]);
    }
    solid.push(new THREE.BoxGeometry(w.width, 0.34, len).applyMatrix4(R.makeRotationY(yaw)).translate((w.x0 + w.x1) / 2, top - 0.17, (w.z0 + w.z1) / 2));
  });
  const meshes = parts.build(scene), scale = coarse ? 0.7 : 1;
  return {
    meshes, posts, doorstones, ways, bvh: solid.length ? new MeshBVH(mergeGeometries(solid)) : null,
    update(camera) {
      for (const m of meshes) {
        const s = m.boundingSphere;
        m.visible = camera.position.distanceTo(s.center) - s.radius < m.userData.reach * scale;
      }
    },
  };
}
