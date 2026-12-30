// The ground, the water and the trees, from the site's model.glb. The buildings in it are plain masses the records replace, so they're left out.
import { ShapeUtils, Vector2 } from "three";
import { pack } from "./pack.js";
import { Buf } from "../sparrow/buildings.js";

const TILE = 120, FAR = 2600;                                 // metres: a square, and from the middle to the edge of the plain land under everything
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

export function* packLand({ gltf, numbers }, name) {
  const read = (i) => {
    const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView], T = ARRAY[a.componentType], at = numbers.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0);
    return new T(numbers.buffer.slice(at, at + a.count * WIDTH[a.type] * T.BYTES_PER_ELEMENT));
  };
  const squares = new Map();                                  // "x_z" -> { who -> [ [kind, color, nine numbers, normal] ] }
  const trees = [];
  for (const node of gltf.nodes) {
    if (node.mesh == null) continue;
    const mesh = gltf.meshes[node.mesh], part = mesh.primitives[0], material = gltf.materials[part.material], [r, g, b] = material.pbrMetallicRoughness.baseColorFactor;
    const pos = read(part.attributes.POSITION), nor = read(part.attributes.NORMAL), idx = part.indices == null ? Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) : read(part.indices);
    const stand = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    if (stand) { trees.push({ kind: /crown/.test(material.name) ? "leaf" : "bark", pos, nor, idx, color: { r, g, b }, place: read(stand.TRANSLATION), turn: read(stand.ROTATION), size: read(stand.SCALE), tint: stand._COLOR_0 == null ? null : read(stand._COLOR_0), base: node.extras?.elementBase ?? mesh.extras?.elementBase }); continue; }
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
    yield { key: `ground_${key}`, bytes: pack({ key: `ground_${key}`, middle, who: owners.map(name) }, { ground: new Buf(), water: new Buf() }, lay) };
  }

  // Plain land under the gaps, open where the water is. It's cut into squares because depth goes wrong across a triangle kilometres long: whole, it showed up on top of the street 9 cm above it.
  const ring = (r) => Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[2 * i], r[2 * i + 1])), edge = ring([-FAR, -FAR, FAR, -FAR, FAR, FAR, -FAR, FAR]);
  const holes = (gltf.nodes[0].extras.streetSmarts.water?.rings ?? []).map(ring).filter((r) => r.length > 2), points = [edge, ...holes].flat().map((p) => [p.x, p.y]);
  const plain = (B) => { for (const corners of ShapeUtils.triangulateShape(edge, holes)) for (const piece of squared(corners.map((i) => points[i]), TILE))
    B.ground.poly(piece.map(([x, z]) => [x, -0.07, z]), [0, 1, 0], { r: 0.17, g: 0.2, b: 0.09 }, piece); };
  yield { key: "land", bytes: pack({ key: "land", middle: [0, 0], who: [""] }, { ground: new Buf() }, [plain]) };

  for (const t of trees) {
    const many = t.place.length / 3, base = t.base ?? trees.find((o) => o.base != null)?.base ?? -1, stands = new Map();
    for (let i = 0; i < many; i++) { const key = `${Math.floor(t.place[i * 3] / TILE)}_${Math.floor(t.place[i * 3 + 2] / TILE)}`; (stands.get(key) ?? stands.set(key, []).get(key)).push(i); }
    const shape = (B) => { for (let q = 0; q < t.idx.length; q += 3) { const v = [t.idx[q], t.idx[q + 1], t.idx[q + 2]], n = v.map((i) => t.nor.subarray(i * 3, i * 3 + 3));
      B[t.kind].poly(v.map((i) => [...t.pos.subarray(i * 3, i * 3 + 3)]), n[0].map((x, a) => (x + n[1][a] + n[2][a]) / 3), { r: 1, g: 1, b: 1 }); } };
    for (const [key, which] of [...stands].sort()) {
      const middle = key.split("_").map((n) => (Number(n) + 0.5) * TILE);
      // Unreal's up is z, and swapping two axes turns a turn around
      const copies = which.map((i) => [(t.place[i * 3] - middle[0]) * 100, (t.place[i * 3 + 2] - middle[1]) * 100, t.place[i * 3 + 1] * 100, -t.turn[i * 4], -t.turn[i * 4 + 2], -t.turn[i * 4 + 1], t.turn[i * 4 + 3],
        t.size[i * 3], t.size[i * 3 + 2], t.size[i * 3 + 1], ...(t.tint ? t.tint.subarray(i * 3, i * 3 + 3) : [t.color.r, t.color.g, t.color.b])]);
      yield { key: `trees_${t.kind}_${key}`, bytes: pack({ key: `trees_${t.kind}_${key}`, middle, who: which.map((i) => (base < 0 ? "" : name(base + i))), copies }, { [t.kind]: new Buf() }, [shape]) };
    }
  }
}
