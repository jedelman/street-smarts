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
  const plan = JSON.parse(readFileSync(path.join(site, "buildings.json"))), built = /^-?\d+_-?\d+$/; let named = 0;
  for (const { key, file } of list.tiles) {
    const b = Buffer.from(tiles.get(file)), long = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + long)), at = 8 + long;
    assert.equal(b.toString("latin1", 0, 4), "PLCE"); assert.equal(head.version, 1); assert.equal(head.key, key); assert.equal(at % 4, 0);
    if (built.test(key)) { assert.ok(head.who.every(Boolean), `${key}: a building with no name`); named += head.who.length; }
    for (const m of head.meshes) {
      const fits = (from, each) => assert.ok(from >= 0 && at + from + each <= b.length, `${key} is cut short`);
      fits(m.place, m.vertices * 12); fits(m.uv, m.vertices * 8); fits(m.way, m.vertices * 4); fits(m.paint, m.vertices * 4); fits(m.index, m.corners * 4);
      if (m.standing) { fits(m.copies, m.standing * 52); assert.equal(m.standing, head.who.length); }
      for (let i = 0; i < m.corners; i++) if (b.readUInt32LE(at + m.index + i * 4) >= m.vertices) assert.fail(`${key}: a triangle points outside its mesh`);
      for (let v = 0; v < m.vertices; v++) { if (b[at + m.paint + v * 4 + 3] >= KINDS.length) assert.fail(`${key}: paint of no known kind`); }
      for (let v = 0; v < m.vertices * 3; v++) if (!Number.isFinite(b.readFloatLE(at + m.place + v * 4))) assert.fail(`${key}: a corner that's nowhere`);
      if (key === "land") for (let i = 0; i < m.corners; i += 3) {             // a triangle kilometres long shows through the street above it
        const [p, q, r] = [0, 1, 2].map((k) => { const v = at + m.place + b.readUInt32LE(at + m.index + (i + k) * 4) * 12; return [b.readFloatLE(v) / 100, b.readFloatLE(v + 4) / 100]; });
        for (const [s, t] of [[p, q], [q, r], [r, p]]) assert.ok(Math.hypot(s[0] - t[0], s[1] - t[1]) < 171, "the plain land isn't cut into squares");
      }
      let next = 0;                                                          // every triangle belongs to one part, and to one name
      for (const s of m.sections) { assert.equal(s.first, next); next += s.triangles; let own = 0; for (const [who, first, count] of s.owners) { assert.equal(first, own); own += count; assert.ok(who < head.who.length); } assert.equal(own, s.triangles); }
      assert.equal(next * 3, m.corners);
    }
  }
  const drawn = plan.tiles.flatMap((t) => JSON.parse(readFileSync(path.join(site, t.file))).recs ?? []).length;
  assert.equal(named, drawn, "a building is missing");
});

test("a browser cuts the same place, hands it over once, and then only what changed", async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), "place-")), copy = path.join(box, "site"), stage = path.join(box, "game"); mkdirSync(stage);
  cpSync(site, copy, { recursive: true });
  // Stands in for the game: slow to wake, as the real one is, and it copies what it's given, as the real one does.
  writeFileSync(path.join(stage, "index.html"), `<!doctype html><html><head><title>stand-in</title></head><body><script>
    window.got = []; setTimeout(() => { window.streetSmartsGive = (name, bytes) => { got.push([name, bytes.slice()]); if (name === "place.json") setTimeout(() => dispatchEvent(new Event("street-smarts-solid")), 20); return true; }; dispatchEvent(new Event("street-smarts-ready")); }, 1500);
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

  const first = await taken(0); assert.equal(first.at(-1)[0], "place.json", "the list came before what it names"); assert.deepEqual(JSON.parse(first.at(-1)[2]), JSON.parse(JSON.stringify(list)));
  assert.equal(first.length, tiles.size + 1, "something came twice, or not at all"); for (const [name, sum] of first.slice(0, -1)) assert.equal(sum, hash(tiles.get(name)), `${name} came out different in a browser`);
  const steps = await page.evaluate(() => [streetSmarts[0], long]);
  t.diagnostic(`a browser cut ${steps[0].cut} tiles in ${steps[0].cutting} ms and handed over ${(steps[0].bytes / 1e6).toFixed(0)} MB in ${steps[0].handing} ms. The longest it held up a frame was ${Math.round(steps[1])} ms`);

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
  assert.deepEqual(said.filter((l) => /uncaught|error/i.test(l)), []);
});
