// The web walk's code, for Node. It asks for "three" by name, which a page looks up in its import map, so this looks it up too.
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const three = pathToFileURL(path.join(PUBLIC, "lib/three-0.185.1/three.module.min.js")).href, load = (file) => import(pathToFileURL(path.join(PUBLIC, file)).href);
registerHooks({ resolve: (name, from, next) => (name === "three" ? { url: three, shortCircuit: true } : next(name, from)) });
export const { cut } = await load("place/cut.js");
export const { addBuilding, buffers } = await load("sparrow/buildings.js");
export const { KINDS } = await load("place/pack.js");
export const { growTree, unpackClumps } = await load("sparrow/grove.js");
export const { treeOf } = await load("sparrow/treeform.js");
