// The web walk's code, for Node. It asks for "three" by name, which a page looks up in its import map, so this looks it up too.
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const three = pathToFileURL(path.join(PUBLIC, "lib/three-0.185.1/three.module.min.js")).href, load = (file) => import(pathToFileURL(path.join(PUBLIC, file)).href);
const addons = "three/addons/", at = (name) => (name === "three" ? three : name.startsWith(addons) ? pathToFileURL(path.join(PUBLIC, "lib/three-0.185.1/addons", name.slice(addons.length))).href : null);
const used = new Set(), home = pathToFileURL(PUBLIC + path.sep).href;
registerHooks({ resolve: (name, from, next) => { const to = at(name) ? { url: at(name), shortCircuit: true } : next(name, from); if (to.url.startsWith(home)) used.add(fileURLToPath(to.url)); return to; } });
export const { cut } = await load("place/cut.js");
/** Every file that cuts a place, however deep it's asked for: when one of them changes, the place is drawn again. */
export const CODE = [...used].sort();
export const { addBuilding, buffers } = await load("sparrow/buildings.js");
export const { KINDS } = await load("place/pack.js");
export const { growTree, unpackClumps } = await load("sparrow/grove.js");
export const { treeOf } = await load("sparrow/treeform.js");
