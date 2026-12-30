// The page's half of a walk in Unreal. The game doesn't know any place: this reads the plan, cuts it into tiles and hands them over, so a change to the plan needs no Unreal build.
// The game's page loads it as a module (unreal/web/serve.mjs shows how), with "three" in its import map.
//
//   ?site=NAME   which place, a folder in sites/. Ghent if it isn't said
//   ?watch       look for a new plan every second, and rebuild what changed around whoever is walking
//
// The game sets window.streetSmartsGive(name, bytes) when it can take tiles, and fires "street-smarts-ready". When everything it was given holds a person up, it fires
// "street-smarts-solid". (unreal/Source/StreetSmarts/PlaceGiven.cpp.) How long each step took is in window.streetSmarts, newest last, and in the console.
import { cut } from "./cut.js";

const asked = new URLSearchParams(location.search), site = new URL(`../sites/${asked.get("site") ?? "ghent-streets"}/`, import.meta.url);
const seen = (window.streetSmarts = []), given = new Set(), waiting = new Map();
const ready = new Promise((go) => { if (window.streetSmartsGive) go(); else window.addEventListener("street-smarts-ready", go, { once: true }); });
const fetched = async (url, how) => { const r = await fetch(url, how); if (!r.ok) throw new Error(`${r.status} for ${url.pathname}`); return r; };
// The plan and the model keep their names when they change, so ask whether they have. A tile's name changes with it, so what's kept is always right.
const ALWAYS = ["buildings.json", "model.glb"], read = async (name) => new Uint8Array(await (await fetched(new URL(name, site), { cache: ALWAYS.includes(name) ? "no-cache" : "default" })).arrayBuffer());
// The game draws from this thread, so stop for it between tiles, but not for longer than it takes. A page nobody is looking at gets no frames.
let since = performance.now();
const rest = async () => { if (performance.now() - since < 8) return; await new Promise((go) => { const c = new MessageChannel(); c.port1.onmessage = go; c.port2.postMessage(0); }); since = performance.now(); };

let last = null;
async function bring() {
  const began = performance.now(); let cutting = 0;
  const list = await cut({ read, rest, last, has: (file) => given.has(file) || waiting.has(file), give: (file, bytes) => { waiting.set(file, bytes); cutting++; } });
  const done = performance.now(); await ready;
  const handing = performance.now(), wanted = new Set(list.tiles.map((t) => t.file)); let bytes = 0;
  const give = (name, what) => { if (!window.streetSmartsGive(name, what)) throw new Error(`the game wouldn't take ${name}`); };
  for (const [file, what] of waiting) { if (wanted.has(file)) { give(file, what); given.add(file); bytes += what.length; } waiting.delete(file); await rest(); }
  const step = { tiles: list.tiles.length, cut: cutting, bytes, cutting: Math.round(done - began), handing: 0, solid: null, at: began };
  window.addEventListener("street-smarts-solid", () => { step.solid = Math.round(performance.now() - began); console.log(`[place] solid ${step.solid} ms after it was asked for`); }, { once: true });
  give("place.json", new TextEncoder().encode(JSON.stringify(list)));    // last, when the game has everything it names
  for (const file of given) if (!wanted.has(file)) given.delete(file);   // the game forgets what's left the list
  last = list; step.handing = Math.round(performance.now() - handing); seen.push(step);
  console.log(`[place] ${cutting} of ${list.tiles.length} tiles cut in ${step.cutting} ms, ${(bytes / 1e6).toFixed(1)} MB handed over in ${step.handing} ms`);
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
