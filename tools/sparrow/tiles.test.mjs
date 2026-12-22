// The buildings the walk streams (public/sparrow/measured.js): which tile is worked on next, and Ghent's index as built.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { nextTile } from "../../public/sparrow/tiles.js";

const SITE = new URL("../../public/sites/ghent-streets/", import.meta.url);
const index = JSON.parse(readFileSync(new URL("buildings.json", SITE), "utf8"));
const site = JSON.parse(readFileSync(new URL("site.json", SITE), "utf8"));
const built = existsSync(new URL("tiles/", SITE));

test("Ghent's building tiles: named by their contents, each building in one tile, none too big to fetch on a phone", () => {
  assert.equal(site.buildings, "buildings.json");
  assert.ok(index.tiles.length > 100);
  const seen = new Set();
  for (const t of index.tiles) {
    assert.match(t.file, /^tiles\/-?\d+_-?\d+\.[0-9a-f]{10}\.json$/);
    const [x0, y0, x1, y1] = t.box;
    assert.ok(x0 <= x1 && y0 <= y1 && x1 - x0 < 4 * index.tile_m && y1 - y0 < 4 * index.tile_m, `${t.file}: a box near its square`);
    assert.ok(t.bytes < 400 * 1024, `${t.file}: ${t.bytes} bytes before compression`);
    for (const e of t.els) { assert.ok(!seen.has(e), `element ${e} is in one tile`); seen.add(e); }
  }
  assert.ok(seen.size > 1700, `${seen.size} buildings drawn from their records`);
});

test("the tiles on disk are the index's, whole, and name no lot", { skip: !built && "built on deploy (tools/ghent/build.py)" }, () => {
  assert.deepEqual(readdirSync(new URL("tiles/", SITE)).sort(), index.tiles.map((t) => t.file.slice(6)).sort());
  for (const t of index.tiles) {
    const text = readFileSync(new URL(t.file, SITE), "utf8"), d = JSON.parse(text);
    assert.equal(createHash("sha256").update(text).digest("hex").slice(0, 10), t.file.split(".")[1]);
    assert.equal((d.recs || []).length, (d.of || []).length, "each record says which element it draws");
    assert.deepEqual([...new Set(d.of || [])].sort((a, b) => a - b), t.els);
    assert.ok(!/gpin|parcel|\b1[45]\d{8}\b/.test(text), `${t.file}: no lot numbers`);
  }
});

test("the next tile is the nearest to where you are or will be, within reach, and never one already asked for", () => {
  const tile = (x, state = "idle") => ({ flat: [x, 0, x + 100, 100], state });
  const here = { x: 50, z: 50 }, still = here, row = [tile(0, "up"), tile(100), tile(200), tile(-300)];
  assert.equal(nextTile(row, here, still), row[1]);
  assert.equal(nextTile(row, here, { x: -250, z: 50 }), row[3], "you're flying that way");
  assert.equal(nextTile([tile(400)], here, still, 300), null, "too far for a phone");
  assert.equal(nextTile([tile(0, "failed")], here, still), null);
});
