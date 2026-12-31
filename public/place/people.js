// People on the sidewalks, made of the web walk's own parts and dressed from its palettes (public/sparrow/person.js). Not data: who they are and where they go is ours, as it is there.
// The game doesn't decide anything about them. It's told who there is and which stretch of sidewalk each walks up and down, and works out from the clock where they are on it, so everybody is somewhere
// whether or not anyone is looking, and nobody has to be moved who can't be seen (unreal/Source/StreetSmarts/StreetLife.h).
import { BOTTOMS, H, HAIRS, HIP, LEG, NECK, SHOULDER, SKINS, SLOTS, TOPS, TORSO, limbs, pick, sizeOf } from "../sparrow/person.js";
import { rngOf } from "../sparrow/bedplan.js";
import { makeMask } from "../sparrow/walkmask.js";
import { Buf } from "../sparrow/buildings.js";
import { paved } from "./land.js";
import { pack } from "./pack.js";
import { trunks } from "./trees.js";

const PERSON = "person";
const THICK = 17 / 1000;             // people to a square metre of sidewalk: as many as the web walk keeps around you
const SEEN = 160, STEP = 1.5, TRUNK = 0.7;   // metres. Farther off a person is a few pixels; how often the ground is asked how high it is; and how close to the middle of a tree anyone goes
const CAFE = /^(coffee|bistro|bakery)$/, TALKING = 0.35;   // the web walk's: a few stand and talk outside about a third of the cafes

/** A site's walking mask, from its file, only where it's paved and there's no tree. The file lets you cut across the grass, and so may you, but a whole crowd doing it looks lost. */
export async function maskOf(bytes, about, land) {
  const bits = paved(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer()), land, about), { cell, x0, y0, w, h } = about, at = trunks(land), R = Math.ceil(TRUNK / cell);
  for (let i = 0; i < at.length; i += 3) {
    const x = (at[i] - x0) / cell - 0.5, r = (-at[i + 2] - y0) / cell - 0.5, c0 = Math.round(x), r0 = Math.round(r);
    for (let c = Math.max(0, c0 - R); c <= Math.min(w - 1, c0 + R); c++) for (let k = Math.max(0, r0 - R); k <= Math.min(h - 1, r0 + R); k++) if (Math.hypot(c - x, k - r) * cell < TRUNK) bits[(k * w + c) >> 3] &= ~(128 >> ((k * w + c) & 7));
  }
  return makeMask(bits, about);
}

/** What moves, in the paint and the uv of what's drawn: which of someone's four colors a part wears, which joint it hangs from, and how high that is. The material does the moving (Content/Python/make.py). */
const WORN = { top: 0, bottom: 1, skin: 2, hair: 3 }, JOINT = { body: 0, thighs: [1, 2], shins: [3, 4], arms: [5, 6], head: 7 };
/** Adds a three.js shape to a buffer. joint and height go in its uv, which pack.js turns over, so the height goes in upside down. */
export function add(b, geometry, color, joint, height) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position.array, n = g.attributes.normal.array, from = b.pos.length / 3;
  for (let i = 0; i < p.length / 3; i++) {
    b.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); b.nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); b.idx.push(from + i);
    b.col.push(...(typeof color === "function" ? color(i) : color)); b.uv.push(typeof joint === "function" ? joint(i) : joint, -(typeof height === "function" ? height(i) : height));
  }
}
/** Someone 1.7 m tall, standing: the shape everybody is a copy of. */
export const person = () => ({ shape: PERSON, levels: [{ below: 1, B: { worn: new Buf() }, draw: [({ worn: b }) => {
  const of = (slot) => [WORN[slot] / 255, 0, 0], parts = limbs();
  for (const k of [0, 1]) {
    const side = k ? 1 : -1;
    add(b, parts.thigh.clone().translate(side * HIP[0], LEG * 0.75, 0), of("bottom"), JOINT.thighs[k], LEG); add(b, parts.shin.clone().translate(side * HIP[0], LEG * 0.25, 0), of("bottom"), JOINT.shins[k], LEG / 2);
    add(b, parts.arm.clone().translate(side * SHOULDER[0], LEG + SHOULDER[1] - H * 0.16, 0), of("top"), JOINT.arms[k], LEG + SHOULDER[1]);
  }
  add(b, parts.torso.clone().translate(0, LEG + TORSO / 2, 0), of("top"), JOINT.body, 0);
  add(b, parts.head.clone().translate(0, LEG + NECK[1], 0), of("skin"), JOINT.head, 0); add(b, parts.hair.clone().rotateX(-0.25).translate(0, LEG + NECK[1], 0), of("hair"), JOINT.head, 0);
}] }] });

/** Where the shop doors are, from the model's table of walls: { x, z, business }, a step out from each. */
export function doorsOf({ gltf, numbers }) {
  const { detail } = gltf.nodes[0].extras.streetSmarts; if (!detail) return [];
  const view = gltf.bufferViews[detail.walls.bufferView], at = numbers.byteOffset + (view.byteOffset || 0), W = new Float32Array(numbers.buffer.slice(at, at + detail.walls.count * 36));
  return detail.shops.rows.map(([wall, , , door, , , , , , business]) => { const [ax, az, dx, dz, nx, nz] = W.subarray(wall * 9, wall * 9 + 6); return { x: ax + dx * door + nx * 1.6, z: az + dz * door + nz * 1.6, business }; });
}

const cm = (v) => Math.round(v * 100) / 100;
/** Chance that's the same every time for a square, whatever happens in the others. */
export function seeded(x, z) { const rnd = rngOf(1 + (((x * 73856093) ^ (z * 19349663)) >>> 0) % 2147483646); for (let i = 0; i < 4; i++) rnd(); return rnd; }
/** The squares that have sidewalks: [{ key, x, z, grow() }], and grow() is the tile. look(x, z) is land.js's above(). */
export function crowds(mask, about, doors, look, size) {
  const squares = new Map(), { x0, y0, cell, w, h } = about;
  const road = (p) => /^street/.test(look(p.x, p.z)?.kind);   // you cross one, you don't stop in it
  for (let x = Math.floor(x0 / size); x * size < x0 + w * cell; x++) for (let z = Math.floor(-(y0 + h * cell) / size); z * size < -y0; z++) squares.set(`people_${x}_${z}`, { x: x * size, z: z * size });
  return [...squares].map(([key, { x, z }]) => ({ key, x, z, grow: () => fill(key, x, z) })).filter(({ x, z }) => { for (let i = cell; i < size; i += 2) for (let k = cell; k < size; k += 2) if (mask.walkable(x + i, z + k)) return true; return false; });

  function fill(key, x, z) {
    const rnd = seeded(x / size, z / size), here = [], life = []; let many = 0;
    for (let i = cell / 2; i < size; i += cell) for (let k = cell / 2; k < size; k += cell) if (mask.walkable(x + i, z + k)) here.push({ x: x + i, z: z + k });
    const want = here.length * cell * cell * THICK, mine = (d) => d.x >= x && d.x < x + size && d.z >= z && d.z < z + size;
    const dressed = () => [pick(rnd, TOPS), pick(rnd, BOTTOMS), pick(rnd, SKINS), pick(rnd, HAIRS)], tall = (child) => cm((child ? 1.05 + rnd() * 0.3 : 1.6 + rnd() * 0.25) / H), high = (p, or) => cm(look(p.x, p.z)?.y ?? or);

    // A few standing and talking, on the sidewalk outside a cafe
    for (const d of doors) {
      if (!mine(d) || !CAFE.test(d.business) || rnd() >= TALKING) continue;
      const at = mask.nearest(d.x, d.z, 12); if (!at) continue;
      const n = 2 + (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.2 ? 1 : 0), child = n > 2 && rnd() < 0.3; let ring = null, mid;
      for (let tries = 0; tries < 30 && !ring; tries++) {           // a little further along, if somebody would be on the grass
        const turn = rnd() * 6.283, off = tries / 8, way = rnd() * 6.283; mid = { x: at.x + Math.sin(way) * off, z: at.z + Math.cos(way) * off };
        ring = Array.from({ length: n }, (_, k) => { const a = turn + (k / n) * 6.283 + rnd() * 0.6, r = 0.55 + rnd() * 0.25; return { x: mid.x + Math.sin(a) * r, z: mid.z + Math.cos(a) * r }; });
        if (!ring.every((p) => mask.walkable(p.x, p.z) && !road(p))) ring = null;
      }
      if (!ring) continue;
      life.push({ shape: PERSON, does: "talk", seen: SEEN, start: cm(rnd() * 60), who: ring.map((p, k) => ({ tall: tall(child && k === n - 1), wears: dressed(), at: [cm(p.x), cm(p.z), high(p, 0)], faces: cm(Math.atan2(mid.x - p.x, mid.z - p.z) + (rnd() - 0.5) * 0.5) })) }); many += n;
    }
    // Everyone else is on their way somewhere, alone or together. Two parties to a stretch, half a round apart.
    const taken = [], lonely = () => { let best, far = -1; for (let i = 0; i < 4; i++) { const p = pick(rnd, here), d = Math.min(1e9, ...taken.map((q) => Math.hypot(p.x - q.x, p.z - q.z))); if (d > far) { best = p; far = d; } } return best; };   // so they don't all end up on one block
    for (let tries = 0; many < want && tries < 60; tries++) {
      const from = lonely(); if (road(from)) continue;
      const shops = rnd() < 0.3 ? doors.filter((d) => { const far = Math.hypot(d.x - from.x, d.z - from.z); return far > 15 && far < 70; }) : [], a = rnd() * 6.283, r = 25 + rnd() * 45;
      const to = shops.length ? pick(rnd, shops) : { x: from.x + Math.sin(a) * r, z: from.z + Math.cos(a) * r }, end = mask.nearest(to.x, to.z, 12), found = end && mask.path(from, end, { margin: 25 });
      if (!found || found.length < 2 || road(end)) continue;
      const way = trodden(found), long = way.at(-1).far; if (long < 15) continue;
      taken.push(...way.filter((p, i) => i % 6 === 0));
      const pace = cm(1.15 + rnd() * 0.35), rest = [cm(3 + rnd() * 16), cm(3 + rnd() * 16)], round = (2 * long) / pace + rest[0] + rest[1]; let start = rnd() * round;
      for (let party = 0; party < 2 && many < want; party++, start = (start + round * (0.4 + rnd() * 0.2)) % round) {
        const n = sizeOf(rnd), family = n > 2 && rnd() < 0.4, slots = [[0, 0], ...(SLOTS[n] ?? [])], middle = (Math.min(...slots.map((s) => s[0])) + Math.max(...slots.map((s) => s[0]))) / 2;
        // Side by side if there's room for all of them the whole way, keeping to one edge if that helps. Or they go in single file.
        const shift = [0, 0.35, -0.35, 0.7, -0.7].find((s) => way.every((p) => slots.every(([side]) => mask.walkable(p.x + p.across[0] * (side - middle + s), p.z + p.across[1] * (side - middle + s)))));
        life.push({ shape: PERSON, does: "walk", seen: SEEN, start: cm(start), pace, rest, way: way.filter((p) => p.turn).map((p) => [cm(p.x), cm(p.z), p.y]),
          who: slots.map(([side, ahead], k) => ({ tall: tall(family && k === n - 1), wears: dressed(), side: shift == null ? 0 : cm(side - middle + shift), behind: shift == null ? cm(k * 0.95) : cm(-ahead) })) });
        many += n;
      }
    }
    return pack({ key, middle: [x + size / 2, z + size / 2], who: [], life }, []);
  }

  /** A way with the ground under it: a point every step or so. turn marks the ones that matter, where it bends or the ground steps up or down. */
  function trodden(points) {
    const out = [{ ...points[0], far: 0, corner: true }];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], long = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(long / STEP)), across = [(b.z - a.z) / (long || 1), -(b.x - a.x) / (long || 1)];
      out.at(-1).across ??= across;
      for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, far: out.at(-1).far + long / n, across, corner: k === n });
    }
    let y = 0; for (const p of out) p.y = y = cm(look(p.x, p.z)?.y ?? y);
    out.forEach((p, i) => { p.turn = p.corner || p.y !== out[i - 1].y || p.y !== out[i + 1].y; });
    return out;
  }
}
