// Draw a place's tiles into packs a running walk can take. Only tiles whose plan or drawing code changed are drawn again.
// Usage: node place.mjs OUT [SITE]      SITE is a folder like public/sites/ghent-streets
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "../..");
const out = path.resolve(process.argv[2] ?? (console.error("usage: place.mjs OUT [SITE]"), process.exit(2))), site = path.resolve(process.argv[3] ?? path.join(root, "public/sites/ghent-streets"));
const three = path.join(root, "public/lib/three-0.185.1/three.module.min.js"), drawing = path.join(root, "public/sparrow/buildings.js");
registerHooks({ resolve: (s, c, next) => (s === "three" ? { url: pathToFileURL(three).href, shortCircuit: true } : next(s, c)) });
const began = performance.now(), mark = (...parts) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 12);

const model = fs.readFileSync(path.join(site, "model.glb")), about = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12))).nodes[0].extras.streetSmarts;
const source = about.fields.indexOf("source"), name = (i) => about.strings[about.elements[i]?.[source]] ?? "";
const plan = JSON.parse(fs.readFileSync(path.join(site, "buildings.json")));
fs.mkdirSync(out, { recursive: true });

const code = mark(...[drawing, three, path.join(here, "pack.mjs"), path.join(here, "land.mjs")].map((f) => fs.readFileSync(f)));
let drawn = 0, tools = null; const tiles = [];
const load = async () => (tools ??= { ...(await import(pathToFileURL(path.join(here, "pack.mjs")).href)), ...(await import(pathToFileURL(drawing).href)), ...(await import(pathToFileURL(path.join(here, "land.mjs")).href)) });
const save = (file, bytes) => { fs.writeFileSync(path.join(out, `.${file}`), bytes); fs.renameSync(path.join(out, `.${file}`), path.join(out, file)); drawn++; };

for (const tile of plan.tiles) {
  const text = fs.readFileSync(path.join(site, tile.file), "utf8"), key = path.basename(tile.file).split(".")[0], record = JSON.parse(text), recs = record.recs || [];
  if (!recs.length) continue;
  const who = recs.map((_, i) => { const own = record.of[i]; return name((Array.isArray(own) ? own : [own])[0]); });
  const file = `${key}.${mark(code, text, who.join())}.place`, middle = key.split("_").map((n) => (Number(n) + 0.5) * plan.tile_m);
  tiles.push({ key, file });
  if (!fs.existsSync(path.join(out, file))) save(file, (await load()).packTile({ key, middle, recs, who }, tools));
}

// Ground and trees come out of one file, so when it changes all of it is cut again, but only the squares that came out different get a new name.
const land = path.join(out, `land-${mark(code, model)}.json`);
if (!fs.existsSync(land)) {
  await load();
  const list = [];
  for (const { key, bytes } of tools.packLand(model, name)) { const file = `${key}.${mark(bytes)}.place`; if (!fs.existsSync(path.join(out, file))) save(file, bytes); list.push({ key, file }); }
  for (const f of fs.readdirSync(out)) if (f.startsWith("land-")) fs.rmSync(path.join(out, f));
  fs.writeFileSync(land, JSON.stringify(list));
}
tiles.push(...JSON.parse(fs.readFileSync(land)));
const views = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12))).nodes.filter((n) => n.extras?.waypoint && n.extras.look).map((n) => ({ title: n.extras.title, at: n.translation, look: n.extras.look }));
// The list goes last, in one step, so a walk that's watching never reads half a change.
fs.writeFileSync(path.join(out, ".place.json"), JSON.stringify({ version: 1, tiles, views })); fs.renameSync(path.join(out, ".place.json"), path.join(out, "place.json"));
const kept = new Set(tiles.map((t) => t.file));
for (const f of fs.readdirSync(out)) if (f.endsWith(".place") && !kept.has(f)) fs.rmSync(path.join(out, f));
console.log(`${tiles.length} tiles, ${drawn} drawn, ${Math.round(performance.now() - began)} ms`);
