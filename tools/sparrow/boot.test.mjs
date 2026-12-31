// What the walk needs to start: the page's watch for a script that never arrives, and every file it loads.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import worker from "../../worker/index.js";

const PUBLIC = new URL("../../public/", import.meta.url).pathname;
const PAGES = ["eastside-commons/index.html", "ghent/index.html", "downtown/index.html", "carriage-house/index.html"].map((f) => fs.readFileSync(path.join(PUBLIC, f), "utf8"));
const watchOf = (s) => s.match(/<script>\n(\/\/ A script that never arrives[\s\S]*?)<\/script>/)[1];
const mapOf = (s) => JSON.parse(s.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;

test("all the walks keep the same watch, before anything that can fail", () => {
  for (const s of PAGES) {
    assert.equal(watchOf(s), watchOf(PAGES[0]));
    assert.deepEqual(mapOf(s), mapOf(PAGES[0]));
    assert.ok(s.indexOf("A script that never arrives") < s.indexOf('rel="stylesheet"'));
    assert.match(s, /<p id="loading-msg">.*<button type="button" id="loading-again" onclick="location\.reload\(\)" hidden>/);
  }
});

test("everything the walk imports is served from here", () => {
  const map = mapOf(PAGES[0]), seen = new Set(), todo = ["/sparrow/main.js"];
  const at = (spec, from) => {
    if (/^\.{0,2}\//.test(spec)) return path.posix.resolve(path.posix.dirname(from), spec);
    if (map[spec]) return map[spec];
    const dir = Object.keys(map).find((k) => k.endsWith("/") && spec.startsWith(k));
    return dir && map[dir] + spec.slice(dir.length);
  };
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    assert.ok(fs.existsSync(path.join(PUBLIC, f)), `${f} is missing`);
    const code = fs.readFileSync(path.join(PUBLIC, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, spec] of code.matchAll(/^(?:import\s+(?:[^"';]*?\bfrom\s*)?|export\s[^"';]*?\bfrom\s*)["']([^"'\n]+)["']/gm)) {
      const to = at(spec, f);
      assert.ok(to && to.startsWith("/"), `${f} imports ${spec} from another site`);
      todo.push(to);
    }
  }
  for (const f of ["/lib/three-0.185.1/three.module.min.js", "/lib/three-0.185.1/addons/loaders/GLTFLoader.js", "/lib/three-mesh-bvh-0.9.18/index.module.js", "/sparrow/birdpicker.js"]) assert.ok(seen.has(f), f);
  assert.ok(fs.existsSync(path.join(PUBLIC, "lib/three-0.185.1/three.core.min.js"))); // (minified: its import isn't at the start of a line)
});

/** The watch, in a page of its own: `say(event)` hands it an error, `later(ms)` runs its clocks. */
function page(store = {}, broken = false) {
  let now = 1e12;
  const clocks = [], ticks = new Set(), heard = [], p = { textContent: "Laying the streets…", className: "", setAttribute(k, v) { this[k] = v; } }, b = { hidden: true };
  const loading = { classList: { contains: () => loading.gone }, gone: false }, out = { files: 3, reloads: 0, p, b, loading, store };
  const nope = () => { throw new Error("blocked"); };
  const w = {
    document: { getElementById: (id) => ({ loading, "loading-msg": p, "loading-again": b })[id] },
    sessionStorage: broken ? { getItem: nope, setItem: nope } : { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    location: { origin: "https://here", reload: () => { out.reloads++; } },
    setInterval: (f) => { ticks.add(f); return f; }, clearInterval: (f) => ticks.delete(f),
    performance: { getEntriesByType: () => ({ length: out.files }) },
    setTimeout: (f, ms) => { clocks.push([now + ms, f]); }, addEventListener: (k, f) => { if (k === "error") heard.push(f); }, Date: { now: () => now },
  };
  const win = w.window = {}; // (its own object: node's vm hands back something else for the sandbox itself)
  vm.runInNewContext(watchOf(PAGES[0]), w);
  out.window = win;
  out.hear = (e) => heard.forEach((f) => f({ target: win, ...e }));
  out.later = (ms, arriving = false) => {
    for (; ms > 0; ms -= 1000) {
      now += Math.min(ms, 1000);
      if (arriving) out.files++;
      if (ms >= 1000) for (const f of [...ticks]) f();
      for (const c of clocks.splice(0)) { if (c[0] <= now) c[1](); else clocks.push(c); }
    }
  };
  return out;
}
const LOST = { target: { tagName: "SCRIPT" } };

test("a file that isn't there yet is never remembered as missing", async () => {
  // While a new version spreads, a server still on the old one answers "not found" for a new file; public/_headers
  // would have a browser keep that answer for a year.
  const ask = (status) => worker.fetch(new Request("https://here/lib/three-9/three.module.min.js"), { ASSETS: { fetch: async () => new Response("x", { status, headers: { "cache-control": "public, max-age=31536000, immutable", "x-kept": "1" } }) } });
  const gone = await ask(404);
  assert.equal(gone.status, 404);
  assert.equal(gone.headers.get("cache-control"), "no-store");
  assert.equal(gone.headers.get("x-kept"), "1");
  assert.match((await ask(200)).headers.get("cache-control"), /immutable/);
});

test("a lost script: once more by itself, then a word and a button", () => {
  const store = {}, one = page(store);
  one.hear(LOST); one.hear(LOST); one.later(1500);
  assert.equal(one.reloads, 1);
  assert.equal(one.b.hidden, true, "nothing to say yet");
  const two = page(store);
  two.hear(LOST); two.later(1500);
  assert.equal(two.reloads, 0, "never round and round");
  assert.match(two.p.textContent, /didn’t arrive/);
  assert.equal(two.b.hidden, false);
});

test("files that don't fit each other count as lost; other people's scripts and pictures don't", () => {
  const mixed = page(); mixed.hear({ filename: "https://here/sparrow/main.js" }); mixed.later(1500);
  assert.equal(mixed.reloads, 1);
  for (const e of [{ filename: "chrome-extension://x/y.js" }, { filename: "" }, { target: { tagName: "IMG" } }]) {
    const p = page(); p.hear(e); p.later(1500);
    assert.equal(p.reloads, 0);
  }
});

test("a slow page says so and keeps going; one that has started is left alone", () => {
  const slow = page(); slow.later(19000, true);
  assert.equal(slow.b.hidden, true);
  slow.later(2000, true);
  assert.equal(slow.b.hidden, false);
  assert.equal(slow.reloads, 0);
  const up = page(); up.window.walkStarted = true; up.hear(LOST); up.later(30000);
  assert.equal(up.reloads, 0);
  assert.equal(up.b.hidden, true);
});

test("a file that starts and never finishes counts as lost, after twelve quiet seconds", () => {
  const store = {}, one = page(store);
  one.later(8000, true); one.later(11000);
  assert.equal(one.reloads, 0);
  one.later(3000);
  assert.equal(one.reloads, 1);
  const two = page(store); two.later(16000);
  assert.equal(two.reloads, 0);
  assert.match(two.p.textContent, /didn’t arrive/);
});

test("a lost stylesheet is asked for again, once, without a reload", () => {
  const p = page(), put = [];
  const link = (again) => ({ tagName: "LINK", rel: "stylesheet", dataset: again ? { again } : {}, cloneNode: () => link(), parentNode: { replaceChild: (to) => put.push(to) } });
  p.window.walkStarted = true;
  p.hear({ target: link() }); p.later(1500);
  assert.equal(put.length, 1);
  p.hear({ target: put[0] }); p.later(1500);
  assert.equal(put.length, 1);
  assert.equal(p.reloads, 0);
});

test("with no memory of having tried, it never reloads by itself", () => {
  const p = page({}, true); p.hear(LOST); p.later(1500);
  assert.equal(p.reloads, 0);
  assert.equal(p.b.hidden, false);
});
