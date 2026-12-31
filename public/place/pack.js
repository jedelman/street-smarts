// A piece of the plan, laid out for Unreal to take as it is: a 120 m tile of buildings, drawn by the web walk's own code
// (public/sparrow/buildings.js), or of ground, or of trees.
// Nothing here needs Node, so a page can run it too.
//
// A pack is "PLCE", a length, that much JSON (padded with spaces to 4 bytes), then the numbers. Every number is little-endian:
//   place   3 floats a vertex, centimetres from the tile's middle: east, south, up (Unreal's x, y, z)
//   uv      2 floats, metres along and up the wall. Left out where nothing has any (trees)
//   way     4 signed bytes, the direction it faces and a spare
//   paint   4 bytes, linear red, green, blue, and what it's made of (KINDS)
//   index   3 whole numbers a triangle, 2 bytes each, because no mesh has more corners than that can count
//   copies  13 floats for each place a shape stands (leaves): where, which way (a quaternion), how big, and its color
export const KINDS = ["plain", "brick", "siding", "shingle", "stone", "roof", "glass", "lit", "rail", "ground", "water", "leaf", "bark", "worn", "feather"];
const LOOKS = { rail: 1, leaf: 2, worn: 3, feather: 3 };      // what needs a material of its own: 1 is a picture with holes, 2 lets light through and moves in the wind, 3 walks and flies. Everything else is 0
const lookOf = (slice) => LOOKS[KINDS[slice.k]] ?? 0;
const MOST = 30000;                      // vertices a mesh. A cloud session's software renderer draws anything bigger black.

export const packTile = ({ key, middle, recs, who }, { addBuilding, buffers }) =>
  pack({ key, middle, who }, [{ B: buffers(), draw: recs.map((r) => (B) => addBuilding(B, { E: [], J: [], O: [], C: [], P: [], K: [], ...r }, false, { plain: false })) }]);

/** What a tile is made of, in parts. A part is one of these:
 *    { B, draw }              B is a buffer for each kind. draw[i] adds what belongs to who[i] to them, never looking back past its own start, so any run of triangles owns a run of vertices.
 *      solid: "touch"           you can touch it and still walk through it. "no": you can't do either
 *      unseen: true             it's only there to be touched
 *      until: metres            it isn't drawn from farther away than this
 *    { shape, levels }        a shape that stands in many places, for other tiles to use by this name. levels: [{ B, draw, below }], finest first; each takes over when the shape fills less than `below` of the picture's height
 *    { shape, copies }        that shape, in all these places. Its tile has to come before this one. */
export function pack({ key, middle, who, life, flocks }, parts) {
  const heads = [], blocks = []; let size = 0;
  const block = (array) => { const at = size; blocks.push(array); size += array.byteLength; return at; };
  for (const { B, draw, shape, levels, copies, solid, unseen, until } of parts) {
    if (copies) { if (copies.length) heads.push({ shape, standing: copies.length, copies: block(Float32Array.from(copies.flat())) }); }
    else if (levels) heads.push({ shape, levels: levels.map(({ B, draw, below }) => { const [one, more] = lay([0, 0], B, draw, block); if (more) throw new Error(`${shape} is too big for one mesh`); return { below, ...one }; }) });
    else for (const mesh of lay(middle, B, draw, block)) heads.push({ solid, unseen, until, ...mesh });
  }

  const text = new TextEncoder().encode(JSON.stringify({ version: 2, key, middle, who, meshes: heads, life, flocks }));
  const pad = (4 - (text.length % 4)) % 4, out = new Uint8Array(8 + text.length + pad + size);
  out.set([0x50, 0x4c, 0x43, 0x45]); new DataView(out.buffer).setUint32(4, text.length + pad, true);
  out.set(text, 8); out.fill(32, 8 + text.length, 8 + text.length + pad);
  let at = 8 + text.length + pad;
  for (const b of blocks) { out.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), at); at += b.byteLength; }
  return out;
}

/** Draws everything and lays it out around `zero`, in as few meshes as it fits in: the heading of each, with its numbers handed to `block`, which says where they went. */
function lay(zero, B, draw, block) {
  const slices = [], kinds = KINDS.map((k, i) => [k, i]).filter(([k]) => B[k]);
  draw.forEach((add, owner) => {
    const before = kinds.map(([k]) => B[k].idx.length);
    add(B);
    kinds.forEach(([kind, k], q) => {
      const b = B[kind], end = b.idx.length;
      for (let from = before[q]; from < end;) {
        let low = Infinity, high = -1, to = from;
        while (to < end) {
          const lo = Math.min(low, b.idx[to], b.idx[to + 1], b.idx[to + 2]), hi = Math.max(high, b.idx[to], b.idx[to + 1], b.idx[to + 2]);
          if (hi - lo >= MOST) break;
          low = lo; high = hi; to += 3;
        }
        slices.push({ owner, k, from, to, low, count: high - low + 1 }); from = to;
      }
    });
  });

  const meshes = []; let open = null;
  for (const s of slices) {
    if (!open || open.count + s.count > MOST) meshes.push(open = { count: 0, slices: [] });
    open.slices.push(s); open.count += s.count;
  }

  return meshes.map((m) => {
    const n = m.count, corners = m.slices.reduce((s, x) => s + x.to - x.from, 0);
    const place = new Float32Array(n * 3), flat = m.slices.some((s) => B[KINDS[s.k]].uv.length), uv = new Float32Array(flat ? n * 2 : 0), way = new Int8Array(n * 4), paint = new Uint8Array(n * 4), index = new Uint16Array(corners);
    const sections = [], ordered = [...m.slices].sort((a, b) => lookOf(a) - lookOf(b));   // stable: owners stay in order
    let v = 0, c = 0;
    for (const s of ordered) {
      const b = B[KINDS[s.k]], look = lookOf(s);
      let section = sections.at(-1);
      if (!section || section.look !== look) sections.push(section = { look, first: c / 3, triangles: 0, owners: [] });
      for (let i = 0; i < s.count; i++) {
        const from = s.low + i, to = v + i;
        place[to * 3] = (b.pos[from * 3] - zero[0]) * 100; place[to * 3 + 1] = (b.pos[from * 3 + 2] - zero[1]) * 100; place[to * 3 + 2] = b.pos[from * 3 + 1] * 100;
        const x = b.nor[from * 3], y = b.nor[from * 3 + 1], z = b.nor[from * 3 + 2], l = Math.hypot(x, y, z) || 1;
        way[to * 4] = Math.round(x / l * 127); way[to * 4 + 1] = Math.round(z / l * 127); way[to * 4 + 2] = Math.round(y / l * 127);
        if (flat) { uv[to * 2] = b.uv[from * 2] ?? 0; uv[to * 2 + 1] = -(b.uv[from * 2 + 1] ?? 0); }
        for (let q = 0; q < 3; q++) paint[to * 4 + q] = Math.round(Math.min(1, Math.max(0, b.col[from * 3 + q])) * 255);
        paint[to * 4 + 3] = s.k;
      }
      const start = c, P = b.pos, N = b.nor;
      for (let t = s.from; t < s.to; t += 3) {
        const i = b.idx[t], j = b.idx[t + 1], k = b.idx[t + 2];
        const ux = P[j * 3] - P[i * 3], uy = P[j * 3 + 1] - P[i * 3 + 1], uz = P[j * 3 + 2] - P[i * 3 + 2], wx = P[k * 3] - P[i * 3], wy = P[k * 3 + 1] - P[i * 3 + 1], wz = P[k * 3 + 2] - P[i * 3 + 2];
        // wound to face the way it says it faces
        const right = (uy * wz - uz * wy) * N[i * 3] + (uz * wx - ux * wz) * N[i * 3 + 1] + (ux * wy - uy * wx) * N[i * 3 + 2] >= 0;
        index[c++] = v + i - s.low; index[c++] = v + (right ? j : k) - s.low; index[c++] = v + (right ? k : j) - s.low;
      }
      const triangles = (c - start) / 3, last = section.owners.at(-1);
      if (last && last[0] === s.owner) last[2] += triangles; else section.owners.push([s.owner, start / 3 - section.first, triangles]);
      section.triangles += triangles; v += s.count;
    }
    return { vertices: n, corners, sections, place: block(place), uv: flat ? block(uv) : undefined, way: block(way), paint: block(paint), index: block(index) };
  });
}
