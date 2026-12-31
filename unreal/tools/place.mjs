// Cut a place into a folder a running walk can read. Only tiles whose plan or drawing code changed are written again.
// Usage: node place.mjs OUT [SITE]      SITE is a folder like public/sites/ghent-streets
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { PUBLIC, cut } from "./three.mjs";

const out = path.resolve(process.argv[2] ?? (console.error("usage: place.mjs OUT [SITE]"), process.exit(2))), site = path.resolve(process.argv[3] ?? path.join(PUBLIC, "sites/ghent-streets"));
const began = performance.now(), code = createHash("sha256"), at = (file) => path.join(out, file); let drawn = 0;
for (const f of ["lib/three-0.185.1/three.module.min.js", "sparrow/buildings.js", "sparrow/grove.js", "sparrow/treeform.js", "sparrow/species.js", "sparrow/person.js", "sparrow/walkmask.js", "place/pack.js", "place/land.js", "place/trees.js", "place/people.js", "place/cut.js"]) code.update(fs.readFileSync(path.join(PUBLIC, f)));
const save = (file, what) => { fs.writeFileSync(at(`.${file}`), what); fs.renameSync(at(`.${file}`), at(file)); };   // in one step, so a walk that's watching never reads half of one

fs.mkdirSync(out, { recursive: true });
let last = null; try { last = JSON.parse(fs.readFileSync(at("place.json"))); } catch { /* the first time */ }
const list = await cut({ read: (f) => fs.readFileSync(path.join(site, f)), has: (f) => fs.existsSync(at(f)), give: (f, bytes) => { save(f, bytes); drawn++; }, last, code: code.digest("hex") });
save("place.json", JSON.stringify(list));   // last, when everything it names is there
const kept = new Set(list.tiles.map((t) => t.file));
for (const f of fs.readdirSync(out)) if (f.endsWith(".place") && !kept.has(f)) fs.rmSync(at(f));
console.log(`${list.tiles.length} tiles, ${drawn} drawn, ${Math.round(performance.now() - began)} ms`);
