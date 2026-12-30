// Put the words on the room: what each piece says when you touch it, and where the tour stands.
//
//   node words.mjs [model.glb]          write words.json into the model
//   node words.mjs [model.glb] --check  say whether they're already there, and change nothing
//
// paint.py names every piece of the model and leaves it there. This reads those names, finds each one's entry in
// words.json (the first whose `of` fits; * stands for anything), and rewrites the model's own table. The light and the
// shapes aren't touched, so a sentence can change without the twenty minutes of light.py, or the files it needs.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const NAME = 3; // the column of an element that holds its name (the walk reads it as its typology)
const fits = (glob, name) => new RegExp(`^${glob.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(name);
export const entryOf = (words, name) => words.words.find((w) => w.of.some((g) => fits(g, name))) || null;

/** The model's JSON with `words` in it. */
export function tell(gltf, words) {
  const out = structuredClone(gltf);
  const root = out.nodes.find((n) => n.extras && n.extras.streetSmarts), table = root.extras.streetSmarts;
  const names = table.elements.map((e) => table.strings[e[NAME]]);
  const strings = [], index = new Map();
  const s = (text) => {
    if (text == null) return null;
    if (!index.has(text)) index.set(text, strings.push(text) - 1);
    return index.get(text);
  };
  table.elements = names.map((name) => {
    const w = entryOf(words, name) || {};
    return [s(w.group || "room"), s(w.kind || "thing"), s(w.id), s(name), null, null, null, null];
  });
  table.strings = strings;
  table.facts = Object.fromEntries(words.words.map(({ id, name, prompt, arrival, answer, street }) =>
    [id, { ...(answer && !street ? { touch: true } : {}), name, prompt, arrival, answer }]));
  // Waypoints are camera nodes. Take the old ones out and put these in, under the room.
  const kept = out.nodes.filter((n) => !(n.extras && n.extras.waypoint) && n !== root);
  const at = words.waypoints.map(({ waypoint, at: translation, look, title }) => ({ name: waypoint, translation, camera: 0, extras: { waypoint, title, look } }));
  out.nodes = [...kept, ...at, { ...root, children: [...kept, ...at].map((_, i) => i) }];
  out.scenes[0].nodes = [out.nodes.length - 1];
  out.cameras = [{ type: "perspective", perspective: { yfov: 1, znear: 0.05 } }];
  return JSON.parse(JSON.stringify(out));
}

export function readGlb(b) {
  const n = b.readUInt32LE(12);
  return { gltf: JSON.parse(b.subarray(20, 20 + n).toString()), rest: b.subarray(20 + n) };
}
export function writeGlb(gltf, rest) {
  let text = Buffer.from(JSON.stringify(gltf));
  text = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]);
  const head = Buffer.alloc(20);
  head.write("glTF"); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12); head.write("JSON", 16);
  return Buffer.concat([head, text, rest]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv.slice(2).find((a) => !a.startsWith("--")) || fileURLToPath(new URL("../../public/sites/carriage-house/model.glb", import.meta.url));
  const words = JSON.parse(readFileSync(new URL("./words.json", import.meta.url), "utf8"));
  const { gltf, rest } = readGlb(readFileSync(path)), next = tell(gltf, words);
  const table = gltf.nodes.find((n) => n.extras && n.extras.streetSmarts).extras.streetSmarts;
  const dumb = table.elements.map((e) => table.strings[e[NAME]]).filter((n) => !entryOf(words, n));
  if (dumb.length) console.log(`No words for: ${dumb.join(", ")}`);
  const same = JSON.stringify(next) === JSON.stringify(gltf);
  if (process.argv.includes("--check")) { console.log(same ? "The model has these words." : "The model's words are out of date: run words.mjs."); process.exit(same && !dumb.length ? 0 : 1); }
  if (!same) writeFileSync(path, writeGlb(next, rest));
  console.log(`${table.elements.length} pieces, ${words.words.length} things to say, ${words.waypoints.length} places to stand${same ? " (already there)" : ""}`);
}
