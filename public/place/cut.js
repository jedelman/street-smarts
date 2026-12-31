// A site's plan, cut into the tiles a running Unreal walk takes. The same code runs in a page (page.js) and in Node (unreal/tools/place.mjs),
// so a place is the same bytes wherever it's cut, and its buildings are drawn by the web walk's own code.
import { addBuilding, buffers } from "../sparrow/buildings.js";
import { TILE, heading, packLand } from "./land.js";
import { packTile } from "./pack.js";
import { packSpray, woods } from "./trees.js";

const mark = async (...parts) => {
  const joined = new Uint8Array(await new Blob(parts.flatMap((p) => [p, "\0"])).arrayBuffer());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", joined))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
};

const NEAR = 150;    // metres from where the walk starts. The buildings and trees that have to be there before anyone stands in it
const AHEAD = 8;     // files asked for before they're needed, so a page isn't waiting on its connection once for every square

/** Reads the plan and answers with the list of tiles it's made of: { version, tiles: [{ key, file }], views, land }. A tile's name changes when what's in it does.
 *  The land comes first, and then the buildings and the trees, outward from where the walk starts.
 *  read(name) gives one of the site's files, as bytes. has(file) says a tile is already there, and give(file, bytes) gets each one that isn't. near(list) is called once, when
 *  there's enough to stand in, with the list so far. last is the list from the time before, if there was one. code marks the drawing code, so a change to it draws everything again.
 *  rest() is called between tiles, for a page with frames to draw. tell(about) gets what the model says of everything in it, by name: its words, for a page that shows them. */
export async function cut({ read, has, give, last = null, code = "", near = () => {}, rest = () => {}, tell = () => {} }) {
  // Without its crowns file a site still has trees, grown by their habits, as in the web walk. But only if the file isn't there: if it just didn't come this time, every tree would change its shape.
  const shapes = async () => {
    const { crowns } = JSON.parse(new TextDecoder().decode(await read("site.json"))); if (!crowns) return null;
    try { return await read(crowns); } catch (e) { if (!e.missing && e.code !== "ENOENT") throw e; console.warn(`[place] ${e.message}. Growing the trees by their habits`); return null; }
  };
  const [planned, model, crowns] = await Promise.all([read("buildings.json"), read("model.glb"), shapes()]);
  const plan = JSON.parse(new TextDecoder().decode(planned)), land = heading(model), about = land.gltf.nodes[0].extras.streetSmarts;
  const source = about.fields.indexOf("source"), name = (i) => about.strings[about.elements[i]?.[source]] ?? "", tiles = [];
  tell(about);
  const views = land.gltf.nodes.filter((n) => n.extras?.waypoint && n.extras.look).map((n) => ({ title: n.extras.title, at: n.translation, look: n.extras.look }));
  const start = views[0]?.at ?? [0, 0, 0], landMark = await mark(code, model, crowns ?? ""), away = (corner, size) => Math.hypot(...[start[0], start[2]].map((s, i) => Math.max(corner[i] - s, 0, s - corner[i] - size))), list = () => ({ version: 1, tiles: [...tiles], views, land: landMark });

  // The plan names a tile's file for what's in it, and the model names its buildings, so both together say whether it has changed.
  const squares = await Promise.all(plan.tiles.map(async (tile) => {
    const key = tile.file.split("/").at(-1).split(".")[0], corner = key.split("_").map((n) => Number(n) * plan.tile_m);
    return { key, tile, corner, far: away(corner, plan.tile_m), file: `${key}.${await mark(code, tile.file, tile.els.map(name).join())}.place` };
  }));
  squares.sort((a, b) => a.far - b.far);
  const wanted = squares.filter((s) => !has(s.file)), coming = new Map(); let asked = 0;
  const ask = () => { while (asked < wanted.length && coming.size < AHEAD) { const s = wanted[asked++], file = read(s.tile.file); coming.set(s, file); Promise.resolve(file).catch(() => {}); } };   // it's heard about where it's used
  ask();

  // The ground and the trees come out of the model and its crowns. If those are the same as last time, so is everything made from them.
  const before = last?.land === landMark && last.tiles.length && last.tiles.every((t) => has(t.file) || /^-?\d/.test(t.key)) ? last.tiles.filter((t) => /^[a-z]/.test(t.key)) : null;
  await rest();
  let trees;
  if (before) {
    tiles.push(...before.filter((t) => !t.key.startsWith("trees")));
    trees = before.filter((t) => t.key.startsWith("trees")).map((t) => ({ ...t, far: away(t.key.split("_").slice(1).map((n) => Number(n) * TILE), TILE) }));
  } else {
    // When they've changed, the ground is all cut again, but only the squares that came out different get a new name.
    for (const { key, bytes } of packLand(land, name)) {
      const file = `${key}.${await mark(bytes)}.place`;
      if (!has(file)) give(file, bytes);
      tiles.push({ key, file }); await rest();
    }
    // Trees take the longest to draw, so their names come from what they grow from, and only the ones that aren't there yet are grown.
    trees = woods(land, crowns, name, TILE).map((t) => ({ ...t, far: away([t.x, t.z], TILE) })); await rest();
    if (trees.length) { const spray = packSpray(), file = `spray.${await mark(spray)}.place`; if (!has(file)) give(file, spray); tiles.push({ key: "spray", file }); await rest(); }   // before any tree that wears it
  }

  let enough = false;
  for (const s of [...squares, ...trees].sort((a, b) => a.far - b.far)) {
    if (!enough && s.far > NEAR) { enough = true; near(list()); }
    if (s.grow) { s.file = `${s.key}.${await mark(code, s.from())}.place`; if (!has(s.file)) give(s.file, s.grow()); await rest(); }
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
