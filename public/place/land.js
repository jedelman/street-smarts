// The ground and the water, from the site's model.glb. The buildings in it are plain masses the records replace, so they're left out, and trees.js grows its trees.
import { ShapeUtils, Vector2 } from "three";
import { pack } from "./pack.js";
import { Buf } from "../sparrow/buildings.js";

export const TILE = 120; const FAR = 2600;                                 // metres: a square, and from the middle to the edge of the plain land under everything
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, ARRAY = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array };
const LEFT_OUT = /^(wall|roof|stucco|shingle|line)_/;          // masses, and lines drawn for a map

/** What a site's model says about itself, before any of its numbers. */
export function heading(file) {
  const long = new DataView(file.buffer, file.byteOffset).getUint32(12, true);
  return { gltf: JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + long))), numbers: file.subarray(28 + long) };
}

/** The part of a flat shape on one side of a line: where axis 0 (x) or 1 (z) is above, or below, a number. */
function side(shape, axis, at, above) {
  const out = [], inside = (p) => (above ? p[axis] >= at : p[axis] <= at);
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    if (inside(p)) out.push(p);
    if (inside(p) !== inside(q) && p[axis] !== at && q[axis] !== at) { const t = (at - p[axis]) / (q[axis] - p[axis]), cut = [0, 1].map((a) => p[a] + (q[a] - p[a]) * t); cut[axis] = at; out.push(cut); }
  });
  return out;
}

/** A flat shape cut along the lines of a grid. */
export function* squared(shape, size, axis = 0) {
  if (axis > 1) { yield shape; return; }
  const along = shape.map((p) => p[axis]), last = Math.ceil(Math.max(...along) / size) - 1;
  for (let n = Math.floor(Math.min(...along) / size); n <= last; n++) {
    const piece = side(side(shape, axis, n * size, true), axis, (n + 1) * size, false);
    if (piece.length > 2) yield* squared(piece, size, axis + 1);
  }
}

/** Reads one of a model's lists of numbers. */
export const reader = ({ gltf, numbers }) => (i) => {
  const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView], T = ARRAY[a.componentType], at = numbers.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0);
  return new T(numbers.buffer.slice(at, at + a.count * WIDTH[a.type] * T.BYTES_PER_ELEMENT));
};

/** Every triangle of the model that faces up: each([x, y, z, x, y, z, x, y, z], whose it is, whether it's grass or planting). */
function facingUp({ gltf, ...land }, each) {
  const read = reader({ gltf, ...land }), T = new Array(9);
  for (const node of gltf.nodes) {
    if (node.mesh == null || node.extensions?.EXT_mesh_gpu_instancing) continue;
    const mesh = gltf.meshes[node.mesh], part = mesh.primitives[0], material = gltf.materials[part.material], [r, g, b] = material.pbrMetallicRoughness.baseColorFactor, green = r <= g * 1.12 && b < g * 0.6;   // model.js's isGrass
    if (/^line_/.test(material.name)) continue;
    const pos = read(part.attributes.POSITION), nor = read(part.attributes.NORMAL), idx = part.indices == null ? null : read(part.indices), ranges = mesh.extras?.ranges ?? [-1, 0, (idx?.length ?? pos.length / 3) / 3];
    for (let q = 0; q < ranges.length; q += 3) for (let t = ranges[q + 1] * 3; t < (ranges[q + 1] + ranges[q + 2]) * 3; t += 3) {
      if (nor[(idx ? idx[t] : t) * 3 + 1] < 0.3) continue;
      for (let k = 0; k < 9; k++) T[k] = pos[(idx ? idx[t + ((k / 3) | 0)] : t + ((k / 3) | 0)) * 3 + (k % 3)];
      each(T, ranges[q], green);
    }
  }
}
/** What lies on the ground, and from where to where: [{ kind, center, box }], as the web walk's birds ask for it (public/sparrow/birds.js). */
export function grounds(land) {
  const { fields, strings, elements } = land.gltf.nodes[0].extras.streetSmarts, word = fields.indexOf("kind"), all = new Map();
  facingUp(land, (t, who) => {
    if (t[1] > 1) return;
    let e = all.get(who); if (!e) all.set(who, e = { kind: strings[elements[who]?.[word]] ?? "", center: true, box: { min: { x: Infinity, z: Infinity }, max: { x: -Infinity, z: -Infinity }, isEmpty: () => false } });
    for (let i = 0; i < 9; i += 3) { e.box.min.x = Math.min(e.box.min.x, t[i]); e.box.max.x = Math.max(e.box.max.x, t[i]); e.box.min.z = Math.min(e.box.min.z, t[i + 2]); e.box.max.z = Math.max(e.box.max.z, t[i + 2]); }
  });
  return [...all.values()];
}
/** What's on top at a spot, by a lookup made once: { y, kind (the plan's word for it), green }, or null where there's only the plain land. Roofs count, so whoever asks can tell it's under one. */
export function above(land) {
  const { fields, strings, elements } = land.gltf.nodes[0].extras.streetSmarts, word = fields.indexOf("kind");
  const CELL = 6, cells = new Map(), P = [], of = [];           // nine numbers a triangle, and whose it is
  facingUp(land, (t, who, green) => {
    const n = of.length, [ax, , az, bx, , bz, cx, , cz] = t; P.push(...t); of.push(who * 2 + (green ? 1 : 0));
    for (let x = Math.floor(Math.min(ax, bx, cx) / CELL); x <= Math.floor(Math.max(ax, bx, cx) / CELL); x++) for (let z = Math.floor(Math.min(az, bz, cz) / CELL); z <= Math.floor(Math.max(az, bz, cz) / CELL); z++) {
      const at = x * 65536 + z, here = cells.get(at); if (here) here.push(n); else cells.set(at, [n]);
    }
  });
  return (x, z) => {
    let top = -Infinity, best = -1;
    for (const n of cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []) {
      const o = n * 9, ax = P[o], az = P[o + 2], ux = P[o + 3] - ax, uz = P[o + 5] - az, vx = P[o + 6] - ax, vz = P[o + 8] - az, d = ux * vz - uz * vx; if (!d) continue;
      const u = ((x - ax) * vz - (z - az) * vx) / d, v = (ux * (z - az) - uz * (x - ax)) / d; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = P[o + 1] * (1 - u - v) + P[o + 4] * u + P[o + 7] * v; if (y > top) { top = y; best = n; }
    }
    return best < 0 ? null : { y: top, kind: strings[elements[of[best] >> 1]?.[word]] ?? "", green: (of[best] & 1) === 1 };
  };
}
/** A walking mask's bits, without the ones that lie on grass, planting or bare land. about: { cell, x0, y0, w, h }, its rows south to north. */
export function paved(bits, land, { cell, x0, y0, w, h }) {
  const top = new Uint8Array(w * h), out = Uint8Array.from(bits);   // how high the ground is there, in cm and a bit, doubled, and one more if it's green
  facingUp(land, ([ax, ay, az, bx, by, bz, cx, cy, cz], who, green) => {
    const y = (ay + by + cy) / 3; if (y > 0.6 || y < 0) return;
    const code = (1 + Math.round(y * 100)) * 2 + (green ? 1 : 0), X = [ax, bx, cx].map((x) => (x - x0) / cell - 0.5), Z = [az, bz, cz].map((z) => (-z - y0) / cell - 0.5);
    for (let r = Math.max(0, Math.ceil(Math.min(...Z))); r <= Math.min(h - 1, Math.floor(Math.max(...Z))); r++) {
      let lo = Infinity, hi = -Infinity;                    // where the triangle starts and ends along this row
      for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; if (Z[i] === Z[j] || r < Math.min(Z[i], Z[j]) || r > Math.max(Z[i], Z[j])) continue; const at = X[i] + ((X[j] - X[i]) * (r - Z[i])) / (Z[j] - Z[i]); lo = Math.min(lo, at); hi = Math.max(hi, at); }
      for (let c = Math.max(0, Math.ceil(lo)); c <= Math.min(w - 1, Math.floor(hi)); c++) if (code > top[r * w + c]) top[r * w + c] = code;
    }
  });
  for (let i = 0; i < top.length; i++) if (!top[i] || top[i] & 1) out[i >> 3] &= ~(128 >> (i & 7));
  return out;
}

export function* packLand(land, name) {
  const { gltf } = land, read = reader(land), squares = new Map();                                  // "x_z" -> { who -> [ [kind, color, nine numbers, normal] ] }
  for (const node of gltf.nodes) {
    if (node.mesh == null || node.extensions?.EXT_mesh_gpu_instancing) continue;
    const mesh = gltf.meshes[node.mesh], part = mesh.primitives[0], material = gltf.materials[part.material], [r, g, b] = material.pbrMetallicRoughness.baseColorFactor;
    const pos = read(part.attributes.POSITION), nor = read(part.attributes.NORMAL), idx = part.indices == null ? Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) : read(part.indices);
    if (LEFT_OUT.test(material.name)) continue;
    const ranges = mesh.extras?.ranges ?? [-1, 0, idx.length / 3];
    for (let q = 0; q < ranges.length; q += 3) for (let t = ranges[q + 1]; t < ranges[q + 1] + ranges[q + 2]; t++) {
      const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], middle = (a) => (pos[v[0] * 3 + a] + pos[v[1] * 3 + a] + pos[v[2] * 3 + a]) / 3;
      const key = `${Math.floor(middle(0) / TILE)}_${Math.floor(middle(2) / TILE)}`, who = ranges[q];
      const square = squares.get(key) ?? squares.set(key, new Map()).get(key), mine = square.get(who) ?? square.set(who, []).get(who);
      mine.push([material.name === "water" ? "water" : "ground", { r, g, b }, v.map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]), [nor[v[0] * 3], nor[v[0] * 3 + 1], nor[v[0] * 3 + 2]]]);
    }
  }
  for (const [key, square] of [...squares].sort()) {
    const middle = key.split("_").map((n) => (Number(n) + 0.5) * TILE), owners = [...square.keys()];
    const lay = owners.map((who) => (B) => { for (const [kind, color, points, up] of square.get(who)) B[kind].poly(points, up, color, points.map((p) => [p[0], p[2]])); });
    yield { key: `ground_${key}`, bytes: pack({ key: `ground_${key}`, middle, who: owners.map(name) }, [{ B: { ground: new Buf(), water: new Buf() }, draw: lay }]) };
  }

  // Plain land under the gaps, open where the water is. It's cut into squares because depth goes wrong across a triangle kilometres long: whole, it showed up on top of the street 9 cm above it.
  const ring = (r) => Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[2 * i], r[2 * i + 1])), edge = ring([-FAR, -FAR, FAR, -FAR, FAR, FAR, -FAR, FAR]);
  const holes = (gltf.nodes[0].extras.streetSmarts.water?.rings ?? []).map(ring).filter((r) => r.length > 2), points = [edge, ...holes].flat().map((p) => [p.x, p.y]);
  const plain = (B) => { for (const corners of ShapeUtils.triangulateShape(edge, holes)) for (const piece of squared(corners.map((i) => points[i]), TILE))
    B.ground.poly(piece.map(([x, z]) => [x, -0.07, z]), [0, 1, 0], { r: 0.17, g: 0.2, b: 0.09 }, piece); };
  yield { key: "land", bytes: pack({ key: "land", middle: [0, 0], who: [""] }, [{ B: { ground: new Buf() }, draw: [plain] }]) };
}
