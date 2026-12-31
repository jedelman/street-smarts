// The page's half of a walk in Unreal. The game doesn't know any place: this reads the plan, cuts it into tiles and hands them over, so a change to the plan needs no Unreal build.
// The game's page loads it as a module (unreal/web/serve.mjs shows how), with "three" in its import map.
//
//   ?site=NAME   which place, a folder in sites/. Ghent if it isn't said
//   ?watch       look for a new plan every second, and rebuild what changed around whoever is walking
//
// The game sets window.streetSmartsGive(name, bytes) when it can take tiles, and fires "street-smarts-ready". When everything it was given holds a person up, it fires
// "street-smarts-solid", and says how long the game stopped to stand it up, and how long a picture takes. (unreal/Source/StreetSmarts/PlaceGiven.cpp.) How long each step took is in window.streetSmarts, newest last, and in the console.
import { cut } from "./cut.js";
import { learn } from "./words.js";

const asked = new URLSearchParams(location.search), site = new URL(`../sites/${asked.get("site") ?? "ghent-streets"}/`, import.meta.url);
const seen = (window.streetSmarts = []), waiting = new Map(), standing = new Map(), keyOf = (file) => file.split(".")[0];   // tiles cut and not handed over yet, and what the game was last told to stand up: key -> file
const ready = new Promise((go) => { if (window.streetSmartsGive) go(); else window.addEventListener("street-smarts-ready", go, { once: true }); });
const fetched = async (url, how) => { const r = await fetch(url, how); if (!r.ok) throw Object.assign(new Error(`${r.status} for ${url.pathname}`), { missing: r.status === 404 }); return r; };
// The plan and the model keep their names when they change, so ask whether they have. A tile's name changes with it, so what's kept is always right.
const ALWAYS = ["buildings.json", "model.glb"], read = async (name) => new Uint8Array(await (await fetched(new URL(name, site), { cache: name.startsWith("tiles/") ? "default" : "no-cache" })).arrayBuffer());
// The game draws from this thread, so stop for it between tiles, but not for longer than it takes. A page nobody is looking at gets no frames.
let since = performance.now();
const rest = async () => { if (performance.now() - since < 8) return; await new Promise((go) => { const c = new MessageChannel(); c.port1.onmessage = go; c.port2.postMessage(0); }); since = performance.now(); };

// Bytes of tiles at a time. The game stands them up between two pictures, so too many are a jolt to whoever is walking. But each step waits for a picture, so where pictures are slow, small steps take forever and spare
// nobody anything. So: as much as the game stands up in 20 ms, or in a quarter of a picture if that's longer, going by how the last step went.
const LEAST = 2e6, MOST = 64e6; let room = 8e6;
const pace = (bytes, { held, picture } = {}) => { if (held > 0 && bytes >= LEAST / 2) room = Math.min(MOST, Math.max(LEAST, (bytes / held) * Math.max(20, picture / 4))); };
let last = null;
/** Cuts the plan and hands over what's new. The first time, what's near the start goes as soon as it's cut, and the rest a step at a time, each when the step before is solid. */
async function bring() {
  const began = performance.now(), step = { tiles: 0, cut: 0, bytes: 0, steps: 0, cutting: 0, near: null, handing: 0, solid: null, at: began }, first = !standing.size, took = () => Math.round(performance.now() - began);
  let list = null, wrong = null, enough = null, wake = () => {};         // enough: how many tiles are waiting when there's enough to stand in
  const cutting = cut({ read, rest, last, tell: learn, has: (file) => standing.get(keyOf(file)) === file || waiting.has(file),
    give: (file, bytes) => { waiting.set(file, bytes); step.cut++; wake(); },
    near: (so) => { if (first) { enough = { many: waiting.size, so }; wake(); } },
  }).then((l) => { list = l; step.tiles = l.tiles.length; step.cutting = took(); }, (e) => { wrong = e; }).then(() => wake());
  const until = async (so) => { while (!wrong && !so()) await new Promise((go) => { wake = go; }); if (wrong) throw wrong; };
  const give = (name, what) => { const at = performance.now(); if (!window.streetSmartsGive(name, what)) throw new Error(`the game wouldn't take ${name}`); step.handing += performance.now() - at; };   // only the handing: tiles are still being cut in between

  try {
    await until(() => list || enough); await ready;
    for (let done = false; !done;) {
      const nearby = step.steps === 0 && enough ? enough.many : 0; let many = 0, bytes = 0;
      for (const [file, what] of waiting) {
        if (many && many >= nearby && bytes + what.length > room) break;
        if (!list || list.tiles.some((t) => t.file === file)) { give(file, what); standing.set(keyOf(file), file); many++; bytes += what.length; }
        waiting.delete(file); await rest();
      }
      done = list != null && !waiting.size;
      const solid = new Promise((go) => window.addEventListener("street-smarts-solid", go, { once: true })).then((e) => pace(bytes, e.detail ?? {}));
      // The list goes last, when the game has everything it names. What it doesn't name is taken away, so until all of it has come it names what's standing.
      give("place.json", new TextEncoder().encode(JSON.stringify(done ? list : { ...(list ?? enough.so), tiles: [...standing].map(([key, file]) => ({ key, file })) })));
      step.steps++; step.bytes += bytes;
      if (step.near == null && first) solid.then(() => { step.near = took(); console.log(`[place] somewhere to stand after ${step.near} ms`); });
      if (done) solid.then(() => { step.solid = took(); console.log(`[place] all of it solid after ${step.solid} ms`); });
      else { await solid; await until(() => list || [...waiting.values()].reduce((sum, what) => sum + what.length, 0) >= LEAST); }
    }
  } finally { await cutting; }
  standing.clear(); for (const t of list.tiles) standing.set(t.key, t.file);   // the game forgets what's left the list
  last = list; step.handing = Math.round(step.handing); seen.push(step);
  console.log(`[place] ${step.cut} of ${step.tiles} tiles cut in ${step.cutting} ms, ${(step.bytes / 1e6).toFixed(1)} MB handed over in ${step.steps} steps`);
}

/** What the site says its plan is now, without downloading it. */
const version = async () => (await Promise.all(ALWAYS.map(async (name) => { const h = (await fetched(new URL(name, site), { method: "HEAD", cache: "no-store" })).headers; return h.get("ETag") ?? `${h.get("Last-Modified")} ${h.get("Content-Length")}`; }))).join();

const watch = asked.has("watch"); let now = watch ? await version() : "";
await bring().catch((e) => { console.error(`[place] ${e.message}`); if (!watch) throw e; now = ""; });
while (watch) {
  await new Promise((go) => setTimeout(go, 1000));
  // Halfway through being saved, or the site is away for a moment: leave the street as it is, and look again.
  try { const next = await version(); if (next !== now) { await bring(); now = next; } } catch (e) { console.warn(`[place] ${e.message}. Looking again`); }
}
