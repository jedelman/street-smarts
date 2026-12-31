// A site's plan, cut into the tiles a running Unreal walk takes. The same code runs in a page (page.js) and in Node (unreal/tools/place.mjs),
// so a place is the same bytes wherever it's cut, and its buildings are drawn by the web walk's own code.
import { addBuilding, buffers } from "../sparrow/buildings.js";
import { heading, packLand } from "./land.js";
import { packTile } from "./pack.js";

const mark = async (...parts) => {
  const joined = new Uint8Array(await new Blob(parts.flatMap((p) => [p, "\0"])).arrayBuffer());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", joined))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const NEAR = 150;    // metres from where the walk starts. The buildings that have to be there before anyone stands in it
const AHEAD = 8;     // files asked for before they're needed, so a page isn't waiting on its connection once for every square

/** Reads the plan and answers with the list of tiles it's made of: { version, tiles: [{ key, file }], views, land }. A tile's name changes when what's in it does.
 *  The land comes first, and then the buildings, outward from where the walk starts.
 *  read(name) gives one of the site's files, as bytes. has(file) says a tile is already there, and give(file, bytes) gets each one that isn't. near(list) is called once, when
 *  there's enough to stand in, with the list so far. last is the list from the time before, if there was one. code marks the drawing code, so a change to it draws everything again.
 *  rest() is called between tiles, for a page with frames to draw. */
export async function cut({ read, has, give, last = null, code = "", near = () => {}, rest = () => {} }) {
  const [planned, model] = await Promise.all([read("buildings.json"), read("model.glb")]);
  const plan = JSON.parse(new TextDecoder().decode(planned)), land = heading(model), about = land.gltf.nodes[0].extras.streetSmarts;
  const source = about.fields.indexOf("source"), name = (i) => about.strings[about.elements[i]?.[source]] ?? "", tiles = [];
  const views = land.gltf.nodes.filter((n) => n.extras?.waypoint && n.extras.look).map((n) => ({ title: n.extras.title, at: n.translation, look: n.extras.look }));
  const start = views[0]?.at ?? [0, 0, 0], landMark = await mark(code, model), list = () => ({ version: 1, tiles: [...tiles], views, land: landMark });

  // The plan names a tile's file for what's in it, and the model names its buildings, so both together say whether it has changed.
  const squares = await Promise.all(plan.tiles.map(async (tile) => {
    const key = tile.file.split("/").at(-1).split(".")[0], corner = key.split("_").map((n) => Number(n) * plan.tile_m), off = [start[0], start[2]].map((s, i) => Math.max(corner[i] - s, 0, s - corner[i] - plan.tile_m));
    return { key, tile, corner, far: Math.hypot(...off), file: `${key}.${await mark(code, tile.file, tile.els.map(name).join())}.place` };
  }));
  squares.sort((a, b) => a.far - b.far);
  const wanted = squares.filter((s) => !has(s.file)), coming = new Map(); let asked = 0;
  const ask = () => { while (asked < wanted.length && coming.size < AHEAD) { const s = wanted[asked++], file = read(s.tile.file); coming.set(s, file); Promise.resolve(file).catch(() => {}); } };   // it's heard about where it's used
  ask();

  // The ground and the trees come out of one file. When it changes they're all cut again, but only the squares that came out different get a new name.
  const before = last?.land === landMark ? last.tiles.filter((t) => /^(ground|trees|land)/.test(t.key)) : [];
  if (before.length && before.every((t) => has(t.file))) tiles.push(...before);
  else for (const { key, bytes } of packLand(land, name)) {
    const file = `${key}.${await mark(bytes)}.place`;
    if (!has(file)) give(file, bytes);
    tiles.push({ key, file }); await rest();
  }

  let enough = false;
  for (const s of squares) {
    if (!enough && s.far > NEAR) { enough = true; near(list()); }
    if (coming.has(s)) {
      const { recs = [], of = [] } = JSON.parse(new TextDecoder().decode(await coming.get(s))); coming.delete(s); ask();
      if (!recs.length) continue;
      give(s.file, packTile({ key: s.key, middle: s.corner.map((c) => c + plan.tile_m / 2), recs, who: of.map((own) => name([own].flat()[0])) }, { addBuilding, buffers })); await rest();
    }
    tiles.push({ key: s.key, file: s.file });
  }
  if (!enough) near(list());
  return list();
}
