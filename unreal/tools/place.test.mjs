// A place, checked without Unreal: that every tile is one the game will read, and that a browser cuts and hands over the very same ones. It needs Ghent built (tools/ghent/build.py), and Playwright's Chromium.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { KINDS, PUBLIC, cut } from "./three.mjs";
import { serve } from "../web/serve.mjs";

const site = path.join(PUBLIC, "sites/ghent-streets"), hash = (b) => createHash("sha256").update(b).digest("hex");
const tiles = new Map(), list = await cut({ read: (f) => readFileSync(path.join(site, f)), has: (f) => tiles.has(f), give: (f, b) => tiles.set(f, b) });

test("the game can read every tile", () => {
  assert.ok(list.tiles.length > 100); assert.equal(new Set(list.tiles.map((t) => t.key)).size, list.tiles.length, "two tiles in one square");
  const plan = JSON.parse(readFileSync(path.join(site, "buildings.json"))), built = /^-?\d+_-?\d+$/, shapes = new Set(), trees = new Set(); let named = 0, planted = 0;
  for (const { key, file } of list.tiles) {
    const b = Buffer.from(tiles.get(file)), long = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + long)), at = 8 + long;
    assert.equal(b.toString("latin1", 0, 4), "PLCE"); assert.equal(head.version, 2); assert.equal(head.key, key); assert.equal(at % 4, 0);
    if (built.test(key)) { assert.ok(head.who.every(Boolean), `${key}: a building with no name`); named += head.who.length; }
    if (key.startsWith("trees")) { planted += head.who.length; for (const w of head.who) trees.add(w); assert.deepEqual(head.meshes.map((m) => [m.solid, m.unseen ?? false, m.standing > 0]), [[undefined, false, false], ["no", false, false], ["touch", true, false], [undefined, false, true]].filter((_, i) => i !== 1 || head.meshes.length === 4), `${key} isn't trunks, limbs, crowns and leaves`); }
    const fits = (from, each) => assert.ok(from >= 0 && at + from + each <= b.length, `${key} is cut short`);
    for (const m of head.meshes.flatMap((m) => m.levels ?? [m])) {
      if (m.standing) {
        fits(m.copies, m.standing * 52); assert.ok(shapes.has(m.shape), `${key} wears ${m.shape} before it's come`);
        for (let i = 0; i < m.standing * 13; i++) { const v = b.readFloatLE(at + m.copies + i * 4); assert.ok(Number.isFinite(v) && (i % 13 < 7 || v > 0), `${key}: leaves with no size or no color`); }
        continue;
      }
      fits(m.place, m.vertices * 12); if (m.uv != null) fits(m.uv, m.vertices * 8); fits(m.way, m.vertices * 4); fits(m.paint, m.vertices * 4); fits(m.index, m.corners * 2);
      for (let i = 0; i < m.corners; i++) if (b.readUInt16LE(at + m.index + i * 2) >= m.vertices) assert.fail(`${key}: a triangle points outside its mesh`);
      for (let v = 0; v < m.vertices; v++) { if (b[at + m.paint + v * 4 + 3] >= KINDS.length) assert.fail(`${key}: paint of no known kind`); }
      for (let v = 0; v < m.vertices * 3; v++) if (!Number.isFinite(b.readFloatLE(at + m.place + v * 4))) assert.fail(`${key}: a corner that's nowhere`);
      if (key === "land") for (let i = 0; i < m.corners; i += 3) {             // a triangle kilometres long shows through the street above it
        const [p, q, r] = [0, 1, 2].map((k) => { const v = at + m.place + b.readUInt16LE(at + m.index + (i + k) * 2) * 12; return [b.readFloatLE(v) / 100, b.readFloatLE(v + 4) / 100]; });
        for (const [s, t] of [[p, q], [q, r], [r, p]]) assert.ok(Math.hypot(s[0] - t[0], s[1] - t[1]) < 171, "the plain land isn't cut into squares");
      }
      let next = 0;                                                          // every triangle belongs to one part, and to one name
      for (const s of m.sections) { assert.equal(s.first, next); next += s.triangles; let own = 0; for (const [who, first, count] of s.owners) { assert.equal(first, own); own += count; assert.ok(who < head.who.length); } assert.equal(own, s.triangles); }
      assert.equal(next * 3, m.corners);
    }
    for (const m of head.meshes) if (m.levels) { shapes.add(m.shape); for (const [i, l] of m.levels.entries()) if (i) assert.ok(l.below < (m.levels[i - 1].below ?? 1) && l.corners < m.levels[i - 1].corners, `${m.shape} doesn't get simpler with distance`); }
  }
  const model = readFileSync(path.join(site, "model.glb")), about = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12))).nodes[0].extras.streetSmarts, group = about.strings.indexOf("trees");
  const survey = about.elements.filter((e) => e[about.fields.indexOf("group")] === group).map((e) => about.strings[e[about.fields.indexOf("source")]]); assert.ok(survey.length > 7000); assert.equal(planted, survey.length, "a tree is missing"); assert.deepEqual([...trees].sort(), [...new Set(survey)].sort());
  const drawn = plan.tiles.flatMap((t) => JSON.parse(readFileSync(path.join(site, t.file))).recs ?? []).length;
  assert.equal(named, drawn, "a building is missing");
});

test("a browser cuts the same place, hands it over once, and then only what changed", async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), "place-")), copy = path.join(box, "site"), stage = path.join(box, "game"); mkdirSync(stage);
  cpSync(site, copy, { recursive: true });
  // Stands in for the game: slow to wake, as the real one is, and it copies what it's given, as the real one does.
  writeFileSync(path.join(stage, "index.html"), `<!doctype html><html><head><title>stand-in</title></head><body><script>
    window.got = []; window.picture = 16; let came = 0;                       // ms a picture takes, and the bytes since the last list. Tiles stand up at 400 kB a ms, near what the game does on a desktop
    setTimeout(() => {
      window.streetSmartsGive = (name, bytes) => {
        got.push([name, bytes.slice()]); if (name !== "place.json") { came += bytes.length; return true; }
        const detail = { held: came / 4e5, picture }; came = 0; setTimeout(() => dispatchEvent(new CustomEvent("street-smarts-solid", { detail })), picture); return true;
      };
      dispatchEvent(new Event("street-smarts-ready"));
    }, 1500);
    window.long = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.long = Math.max(window.long, e.duration); }).observe({ entryTypes: ["longtask"] });
  </script></body></html>`);
  const host = await serve({ "/game/": stage, "/sites/ghent-streets/": copy }), { chromium } = createRequire(import.meta.url)("playwright"), browser = await chromium.launch();
  t.after(async () => { await browser.close(); host.close(); rmSync(box, { recursive: true }); });
  const page = await browser.newPage(), said = []; page.on("console", (m) => said.push(m.text())); page.on("pageerror", (e) => said.push(`uncaught: ${e.message}`));
  await page.goto(`${host.url}/game/?watch`);
  assert.ok(await page.evaluate(() => crossOriginIsolated), "the game couldn't have threads here");
  const taken = async (n) => {                                                // what arrived with the nth list
    await page.waitForFunction((n) => window.streetSmarts?.[n]?.solid != null, n, { timeout: 60000 }).catch((e) => { throw new Error(`${e.message}\n${said.join("\n")}`); });
    return page.evaluate(async () => { const out = []; for (const [name, b] of got) out.push([name, [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join(""), name === "place.json" ? new TextDecoder().decode(b) : ""]); got.length = 0; return out; });
  };

  // It comes in steps, and every list names only what has come. Anything a list leaves out is taken away, so once a square is named it stays named.
  const lists = (came) => { const here = new Set(), out = []; for (const [name, , text] of came) { if (name !== "place.json") { here.add(name); continue; } out.push(JSON.parse(text)); out.at(-1).came = new Set(here); } return out; };
  const first = await taken(0), grown = lists(first), start = list.views[0].at, whole = JSON.parse(JSON.stringify(list)); assert.equal(first.at(-1)[0], "place.json", "the list came before what it names");
  for (const [i, now] of grown.entries()) { const names = new Set(now.tiles.map((x) => x.file)); for (const n of names) assert.ok(now.came.has(n), `${n} was named before it came`); for (const { file } of grown[i - 1]?.tiles ?? []) assert.ok(names.has(file), `${file} was taken away again`); }
  const { came, ...last } = grown.at(-1); assert.deepEqual(last, whole); assert.ok(grown.length > 5, `all of it came in ${grown.length} steps`);
  const near = new Set(grown[0].tiles.map((x) => x.key)); assert.deepEqual(grown[0].views, whole.views); assert.ok(near.size < list.tiles.length - 100, "nobody gets in before it's all there");
  for (const { key } of list.tiles) { const [x, z] = key.replace("trees_", "").split("_").map(Number); if (/^(ground|land|spray)/.test(key)) assert.ok(near.has(key), `no ${key} to stand on`); else if (Math.abs(x * 120 + 60 - start[0]) < 120 && Math.abs(z * 120 + 60 - start[2]) < 120) assert.ok(near.has(key), `${key} is next to the start, and came late`); }
  assert.equal(first.length, tiles.size + grown.length, "something came twice, or not at all"); for (const [name, sum] of first) if (name !== "place.json") assert.equal(sum, hash(tiles.get(name)), `${name} came out different in a browser`);
  const steps = await page.evaluate(() => [streetSmarts[0], long]);
  t.diagnostic(`a browser had somewhere to stand after ${steps[0].near} ms and everything after ${steps[0].solid}: ${steps[0].cut} tiles cut in ${steps[0].cutting} ms, ${(steps[0].bytes / 1e6).toFixed(0)} MB in ${steps[0].steps} steps. The longest it held up a frame was ${Math.round(steps[1])} ms`);

  // One house painted: its tile gets a new name, as tools/ghent/build.py gives it, and the list of tiles says so.
  const plan = JSON.parse(readFileSync(path.join(copy, "buildings.json"))), one = plan.tiles.find((x) => (JSON.parse(readFileSync(path.join(copy, x.file))).recs ?? []).length > 3), key = path.basename(one.file).split(".")[0];
  const record = JSON.parse(readFileSync(path.join(copy, one.file))); record.recs[0].c[0] = "#2244cc"; one.file = `tiles/${key}.0123456789.json`;
  writeFileSync(path.join(copy, one.file), JSON.stringify(record)); writeFileSync(path.join(box, "next.json"), JSON.stringify(plan)); renameSync(path.join(box, "next.json"), path.join(copy, "buildings.json"));
  const second = await taken(1); assert.deepEqual(second.map(([n]) => n.split(".")[0]), [key, "place"], "only the one square, and then the list");
  assert.deepEqual(JSON.parse(second[1][2]).tiles.filter((x, i) => x.file !== list.tiles[i].file).map((x) => x.key), [key]);
  const again = await page.evaluate(() => streetSmarts[1]); t.diagnostic(`one square changed: ${again.cutting} ms to cut it, ${again.handing} ms to hand it over`);

  // A plan caught halfway through being saved changes nothing, and the walk goes on looking.
  writeFileSync(path.join(copy, "buildings.json"), JSON.stringify(plan).slice(0, 5000)); await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => got.length), 0); assert.ok(said.some((l) => /Looking again/.test(l)), said.join("\n"));
  writeFileSync(path.join(copy, "buildings.json"), JSON.stringify(plan)); await taken(2);

  // Every square changed at once is too much for one step. What hasn't been redrawn yet has to stay up meanwhile.
  for (const x of plan.tiles) { const now = x.file.replace(/\.[^.]+\.json$/, ".9876543210.json"); renameSync(path.join(copy, x.file), path.join(copy, now)); x.file = now; }
  writeFileSync(path.join(box, "next.json"), JSON.stringify(plan)); renameSync(path.join(box, "next.json"), path.join(copy, "buildings.json"));
  const all = lists(await taken(3)); assert.ok(all.length > 5); for (const now of all) assert.deepEqual(now.tiles.map((x) => x.key).sort(), whole.tiles.map((x) => x.key).sort(), "part of the place went away while it was redrawn");
  assert.deepEqual(said.filter((l) => /uncaught|error/i.test(l)), []);

  // Where a picture takes long, many small steps would take forever. The game says so, and gets bigger ones.
  const slow = await browser.newPage(); await slow.addInitScript(() => Object.defineProperty(window, "picture", { get: () => 700, set: () => {} }));
  await slow.goto(`${host.url}/game/`); await slow.waitForFunction(() => window.streetSmarts?.[0]?.solid != null, null, { timeout: 60000 });
  const few = await slow.evaluate(() => streetSmarts[0]); assert.ok(few.steps <= 8, `${few.steps} steps where a picture takes 700 ms`); assert.equal(few.cut, tiles.size);
  t.diagnostic(`where a picture takes 700 ms: ${few.steps} steps, everything after ${few.solid} ms`);
});

test("a place without its crowns file still has every tree, and one that only failed to load isn't taken for missing", async () => {
  const without = (error) => ({ read: (f) => { if (f === "trees.bin") throw error; return readFileSync(path.join(site, f)); }, has: (f) => !f.startsWith("trees_"), give: (f, b) => grown.set(f, b) }), grown = new Map();   // only the trees are cut
  const so = await cut(without(Object.assign(new Error("404"), { missing: true }))), many = (from) => [...from].filter(([f]) => f.startsWith("trees_")).map(([, bytes]) => Buffer.from(bytes)).reduce((sum, b) => sum + JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4))).who.length, 0);
  assert.equal(many(grown), many(tiles)); const squares = (l) => l.tiles.map((t) => t.key).filter((k) => k.startsWith("trees_")); assert.deepEqual(squares(so), squares(list));
  await assert.rejects(cut(without(new Error("the network went away"))), /went away/);
});

test("nothing a packed game points at is left out behind the packer's back", () => {
  // DefaultPakFileRules.ini is read after Unreal has checked what points at what. An asset taken out there stops the packed game as it opens, and nothing says so before.
  const rules = readFileSync(new URL("../Config/DefaultPakFileRules.ini", import.meta.url), "utf8").match(/^\+Files=.*$/gm); assert.ok(rules?.length);
  for (const r of rules) assert.match(r, /\.(ttf|ufont|otf|png|txt)"$/, `${r} could take out an asset. DefaultGame.ini is the place for that`);
});
