// Trees grown by habit (treeform.js): every kind the pipeline plants has a habit of its own, and a tree keeps the
// place, height and reach the model gave it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { treeOf } from "../../public/sparrow/treeform.js";
import { TREES } from "../../public/sparrow/species.js";
import { answerOf, nounOf, patternsOf } from "../../public/sparrow/answers.js";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const habits = [...read("public/sparrow/grove.js").match(/export const HABITS = \{([\s\S]*?)\n\};/)[1].matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]);
const planted = [...new Set(["p171_tree_places", "p64_pools_and_streams"].flatMap((f) => {
  const s = read(`crates/street-smarts-patterns/src/${f}.rs`);
  return [...s.matchAll(/planting\.plant\([^;]*?"(\w+)"\)/g), ...s.matchAll(/pub const CYPRESS: &str = "(\w+)"/g)].map((m) => m[1]);
}))];
const at = [120, 7, -40], half = [3.2, 3, 3.2];

test("every tree the patterns plant, or find there, grows by a habit grove.js has, and not by the default", () => {
  assert.ok(habits.length >= 10, "read the habits");
  assert.deepEqual([...planted].sort(), ["avenue", "cypress", "existing", "grove", "square", "umbrella"]);
  for (const kind of planted) assert.ok(habits.includes(treeOf({ at, half, kind }).spec.form), `${kind}: ${treeOf({ at, half, kind }).spec.form}`);
});

test("a tree keeps its place, height and reach, and grows the same each time", () => {
  for (const kind of [...planted, "oak", "new", "found", undefined]) {
    const { spec, bark } = treeOf({ at, half, kind });
    assert.deepEqual([spec.x, spec.y, spec.H, spec.R], [120, 40, 10, 3.2], `${kind}`);
    assert.ok(spec.base >= 0.4 && spec.base < spec.H, `${kind}: its crown starts above the ground`);
    assert.ok(spec.T > 0.05 && spec.T < 0.4, `${kind}: a trunk ${spec.T}`);
    assert.match(bark, /^#[0-9a-f]{6}$/);
    assert.equal(spec.seed, treeOf({ at, half, kind }).spec.seed);
  }
});

test("a site grows its trees from a scan or by habit, not both", () => {
  for (const id of ["eastside-commons", "ghent-streets"]) {
    const site = JSON.parse(read(`public/sites/${id}/site.json`));
    assert.ok(site.trees === undefined || site.trees === "grown", `${id}: ${site.trees}`);
    assert.ok(!(site.trees && site.crowns), `${id}: one or the other`);
  }
});

// Local pattern G5's kinds: the pattern names them, the model colors them, and the walk grows and describes them.
const named = [...read("crates/street-smarts-patterns/src/g05_a_tree_for_its_place.rs").split("#[cfg(test)]")[0].matchAll(/\("([A-Z][A-Za-z ]+)", "[A-Z][a-z]+"\)/g)].map((m) => m[1]);
test("every kind the plan plants is known to the walk and to the model, and nothing else is", () => {
  const kinds = [...new Set(named)].sort();
  assert.ok(kinds.length >= 15, `read the kinds: ${kinds}`);
  assert.deepEqual(Object.keys(TREES).sort(), kinds);
  const colored = [...read("tools/vibe-render/pack_glb.py").match(/^SPECIES = \{([\s\S]*?)^\}/m)[1].matchAll(/^ {4}"([^"]+)": \("#/gm)].map((m) => m[1]);
  assert.deepEqual(colored.sort(), kinds);
  for (const [name, t] of Object.entries(TREES)) assert.ok(habits.includes(t.form) && /^#[0-9a-f]{6}$/.test(t.bark) && t.line.length < 110, name);
});

test("a tree of a known kind grows and answers as its kind; a surveyed one keeps the form its survey gave", () => {
  assert.equal(treeOf({ at, half, kind: "avenue", species: "River Birch" }).spec.form, TREES["River Birch"].form);
  assert.equal(treeOf({ at, half, kind: "crape", species: "Willow Oak" }).spec.form, "crape");
  const el = { group: "trees", kind: "avenue", source: "p171_avenue_0007", typology: "American Holly", facts: null };
  assert.equal(nounOf(el), "American holly");
  assert.deepEqual(answerOf(el).slice(0, 2), ["An American holly, in an avenue.", TREES["American Holly"].line]);
  assert.deepEqual(patternsOf(el), ["G5", 171]);
  assert.equal(nounOf({ ...el, typology: null }), "tree in an avenue", "an older model, with no kinds");
});
