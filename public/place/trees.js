// The trees, grown by the web walk's own code (public/sparrow/grove.js): each clump of branches where the laser survey found it, or by its kind's habit where it didn't.
// A square of them is four things: trunks, which are solid; limbs, only drawn from near enough to see them; the crowns, which nobody sees, so that a touch knows whose leaves it met; and the leaves,
// which are one spray standing in many places. The spray is the same for every tree, so it comes once, in a tile of its own.
import { Color } from "three";
import { Buf } from "../sparrow/buildings.js";
import { clumpColour, clumpGeometry, growTree, limbsInto, sprays, unpackClumps } from "../sparrow/grove.js";
import { treeOf } from "../sparrow/treeform.js";
import { reader } from "./land.js";
import { pack } from "./pack.js";

const SPRAY = "spray", LEVELS = [[3], [1, 0.13], [0, 0.03]];   // grove.js's shapes, finest first, and the part of the picture's height a spray fills when the next one takes over: about 35 m away, and then 150
const PALEST = 1.2;       // grove.js paints some leaves brighter than white, and a pack can't. So a spray's own shades are that much darker, and each tree's green that much brighter
const TOUCH = 0.88;       // trees.js's HOLD: how far into a clump its leaves are thick enough to land on
const TRUNKS_UNTIL = 500, LIMBS_UNTIL = 300;  // metres, from the middle of a square. Farther off they're thinner than a pixel, and leaves hide them

/** The spray, as a tile. */
export function packSpray() {
  const levels = LEVELS.map(([level, below]) => {
    const g = clumpGeometry(level).attributes, p = g.position.array, n = g.normal.array, c = g.color.array, corner = new Map();
    return { below, B: { leaf: new Buf() }, draw: [({ leaf: b }) => { for (let i = 0; i < p.length; i += 3) {
      // Up close every face is flat, so it has corners of its own. The coarsest stands in a hundred thousand places at once, too far off to tell, so its faces share theirs: 6 corners each and not 24.
      const where = level ? i : `${p[i]} ${p[i + 1]} ${p[i + 2]}`; let v = corner.get(where);
      if (v == null) { corner.set(where, v = b.pos.length / 3); b.pos.push(p[i], p[i + 1], p[i + 2]); b.nor.push(0, 0, 0); b.col.push(c[i] / PALEST, c[i + 1] / PALEST, c[i + 2] / PALEST); }
      for (let k = 0; k < 3; k++) b.nor[v * 3 + k] += n[i + k];
      b.idx.push(v);
    } }] };
  });
  return pack({ key: SPRAY, middle: [0, 0], who: [""] }, [{ shape: SPRAY, levels }]);
}

const crownsOf = ({ nodes, meshes, materials }) => nodes.find((n) => n.extensions?.EXT_mesh_gpu_instancing && /crown/.test(materials[meshes[n.mesh].primitives[0].material].name));
/** The squares that have trees, from a site's model and its crowns file (or null): [{ key, x, z, from(), grow() }]. from() is everything its trees grow from, written down, and grow() is the tile. */
export function woods(land, crowns, name, size) {
  const { nodes, meshes, materials } = land.gltf, about = nodes[0].extras.streetSmarts, read = reader(land), node = crownsOf(land.gltf);
  if (!node) return [];
  const stand = node.extensions.EXT_mesh_gpu_instancing.attributes, mesh = meshes[node.mesh], base = node.extras?.elementBase ?? mesh.extras?.elementBase ?? -1;
  const at = read(stand.TRANSLATION), half = read(stand.SCALE), tint = stand._COLOR_0 == null ? null : read(stand._COLOR_0), plain = materials[mesh.primitives[0].material].pbrMetallicRoughness.baseColorFactor;
  let shapes = []; try { shapes = crowns ? unpackClumps(crowns) : []; } catch { /* not a crowns file */ }
  if (shapes.length !== at.length / 3) shapes = [];         // somebody else's crowns: better none, as in the web walk
  const says = (e, field) => { const v = about.elements[e]?.[about.fields.indexOf(field)]; return typeof v === "number" && v >= 0 ? about.strings[v] : null; }, three = (from, i) => [...from.subarray(i * 3, i * 3 + 3)];

  const squares = new Map();
  for (let i = 0; i < at.length / 3; i++) {
    const [x, z] = [at[i * 3], at[i * 3 + 2]].map((v) => Math.floor(v / size)), key = `trees_${x}_${z}`, e = base < 0 ? -1 : base + i;
    if (!squares.has(key)) squares.set(key, { key, x: x * size, z: z * size, trees: [] });
    squares.get(key).trees.push({ who: e < 0 ? "" : name(e), at: three(at, i), half: three(half, i), kind: says(e, "kind"), species: says(e, "typology"), dbh: about.elements[e]?.[about.fields.indexOf("floors")] ?? null, clumps: shapes[i] ?? null, leaf: tint ? three(tint, i) : plain.slice(0, 3) });
  }
  return [...squares.values()].map(({ key, x, z, trees }) => ({ key, x, z, from: () => JSON.stringify(trees), grow: () => packTrees(key, [x + size / 2, z + size / 2], trees), stand: () => grownFrom(trees) }));
}

/** Trees, grown. The birds that sit in them come straight after they're drawn, so the last square's are kept for that. */
let last = null;
function grownFrom(trees) {
  if (last?.trees !== trees) last = { trees, grown: trees.map((t) => { const { spec, bark } = treeOf(t); return { t, g: growTree(spec), bark }; }) };
  return last.grown;
}

/** Where every trunk is: x, height, z, one after another. */
export function trunks(land) { const node = crownsOf(land.gltf); return node ? reader(land)(node.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION) : []; }

function packTrees(key, middle, trees) {
  const grown = grownFrom(trees).map(({ t, g, bark }) => ({ g, limbs: g.limbs, bark: new Color(bark), leaf: new Color().setRGB(...t.leaf) }));
  const tubes = (limbs, stems, sides) => ({ g, limbs: all, bark }) => (B) => {
    limbsInto(B.bark, { limbs: limbs(all, g.stems), twigs: [], stems: stems ? g.stems : 0, T: g.T }, bark, false, sides);
  };
  const round = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0]];   // six corners and eight sides are round enough for a clump nobody sees
  const crown = ({ g }) => ({ leaf: b }) => { for (const c of g.clumps) {
    const from = b.pos.length / 3;
    for (const [x, y, z] of round) { b.pos.push(c.x + x * c.w * TOUCH, c.z + y * c.v * TOUCH, -c.y + z * c.w * TOUCH); b.nor.push(x, y, z); b.col.push(0, 0, 0); }
    for (let i = 0; i < 4; i++) for (const end of [4, 5]) b.idx.push(from + i, from + ((i + 1) % 4), from + end);
  } };
  // Unreal's up is z, and swapping two axes turns a turn around
  const leaves = grown.flatMap(({ g, leaf }) => g.clumps.flatMap((u) => sprays(u)).map((c) => { const green = clumpColour(leaf, c);
    return [(c.x - middle[0]) * 100, (-c.y - middle[1]) * 100, c.z * 100, 0, 0, -Math.sin(c.yaw / 2), Math.cos(c.yaw / 2), c.w, c.w, c.v, green.r * PALEST, green.g * PALEST, green.b * PALEST]; }));
  return pack({ key, middle, who: trees.map((t) => t.who) }, [
    { B: { bark: new Buf() }, draw: grown.map(tubes((all, stems) => all.slice(0, stems), true, 5)), until: TRUNKS_UNTIL },
    { B: { bark: new Buf() }, draw: grown.map(tubes((all, stems) => all.slice(stems), false, 4)), solid: "no", until: LIMBS_UNTIL },
    { B: { leaf: new Buf() }, draw: grown.map(crown), solid: "touch", unseen: true },
    { shape: SPRAY, copies: leaves },
  ]);
}
