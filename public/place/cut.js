// A site's plan, cut into the tiles a running Unreal walk takes. The same code runs in a page (page.js) and in Node (unreal/tools/place.mjs),
// so a place is the same bytes wherever it's cut, and its buildings are drawn by the web walk's own code.
import { addBuilding, buffers } from "../sparrow/buildings.js";
import { heading, packLand } from "./land.js";
import { packTile } from "./pack.js";

const mark = async (...parts) => {
  const joined = new Uint8Array(await new Blob(parts.flatMap((p) => [p, "\0"])).arrayBuffer());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", joined))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
};

/** Reads the plan and answers with the list of tiles it's made of: { version, tiles: [{ key, file }], views, land }. A tile's name changes when what's in it does.
 *  read(name) gives one of the site's files, as bytes. has(file) says a tile is already there, and give(file, bytes) gets each one that isn't.
 *  last is the list from the time before, if there was one. code marks the drawing code, so a change to it draws everything again. rest() is called between tiles, for a page with frames to draw. */
export async function cut({ read, has, give, last = null, code = "", rest = () => {} }) {
  const [planned, model] = await Promise.all([read("buildings.json"), read("model.glb")]);
  const plan = JSON.parse(new TextDecoder().decode(planned)), land = heading(model), about = land.gltf.nodes[0].extras.streetSmarts;
  const source = about.fields.indexOf("source"), name = (i) => about.strings[about.elements[i]?.[source]] ?? "", tiles = [];

  for (const tile of plan.tiles) {
    // The plan names a tile's file for what's in it, and the model names its buildings, so both together say whether it has changed.
    const key = tile.file.split("/").at(-1).split(".")[0], file = `${key}.${await mark(code, tile.file, tile.els.map(name).join())}.place`;
    if (!has(file)) {
      const { recs = [], of = [] } = JSON.parse(new TextDecoder().decode(await read(tile.file)));
      if (!recs.length) continue;
      const middle = key.split("_").map((n) => (Number(n) + 0.5) * plan.tile_m), who = of.map((own) => name([own].flat()[0]));
      give(file, packTile({ key, middle, recs, who }, { addBuilding, buffers })); await rest();
    }
    tiles.push({ key, file });
  }

  // The ground and the trees come out of one file. When it changes they're all cut again, but only the squares that came out different get a new name.
  const landMark = await mark(code, model), before = last?.land === landMark ? last.tiles.filter((t) => /^(ground|trees|land)/.test(t.key)) : [];
  if (before.length && before.every((t) => has(t.file))) tiles.push(...before);
  else for (const { key, bytes } of packLand(land, name)) {
    const file = `${key}.${await mark(bytes)}.place`;
    if (!has(file)) give(file, bytes);
    tiles.push({ key, file }); await rest();
  }
  const views = land.gltf.nodes.filter((n) => n.extras?.waypoint && n.extras.look).map((n) => ({ title: n.extras.title, at: n.translation, look: n.extras.look }));
  return { version: 1, tiles, views, land: landMark };
}
