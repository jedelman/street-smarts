// What the first two changes to the baseline cost (public/sites/ghent-streets/streetcost.js): unit conversions, a street
// line and a courtyard by hand, and the real bundle's prices, sources and quantities.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perUnit, streetCost, courtyardCost, totals, sum, span, dollars, SQFT_PER_M2 } from "../../public/sites/ghent-streets/streetcost.js";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test("unit prices per square metre", () => {
  close(perUnit({ low: 9, high: 9, unit: "sq yd" })[0], 9 * 1.19599005);
  close(perUnit({ low: 1, high: 2, unit: "sq ft" })[1], 2 * SQFT_PER_M2);
  close(perUnit({ low: 0.15, high: 0.15, unit: "sq ft a year" })[0], 0.15 * SQFT_PER_M2);
  assert.deepEqual(perUnit({ low: 500, high: 900, unit: "tree" }), [500, 900]);
});

const PRICES = { prices: {
  remove: { low: 1, high: 2, unit: "sq yd" }, pavers: { low: 10, high: 20, unit: "sq ft" }, soft: { low: 4, high: 16, unit: "sq ft" },
  planting: { low: 7, high: 16, unit: "sq ft" }, trees: { low: 500, high: 3000, unit: "tree" },
  upkeep_pavers: { low: 0.15, high: 0.15, unit: "sq ft a year" }, upkeep_planting: { low: 0.16, high: 0.16, unit: "sq ft a year" },
} };

test("a street line: its asphalt up wherever a new surface goes, then each surface, then its trees", () => {
  const c = streetCost({ pavers_m2: 10, soft_m2: 20, planting_m2: 5, trees: 2 }, PRICES);
  close(c.remove[0], 35 * 1.19599005);
  close(c.pavers[1], 10 * 20 * SQFT_PER_M2);
  close(c.soft[0], 20 * 4 * SQFT_PER_M2);
  close(c.planting[1], 5 * 16 * SQFT_PER_M2);
  assert.deepEqual(c.trees, [1000, 6000]);
  const [lo, hi] = sum(c);
  assert.ok(lo < hi);
});

test("a courtyard: land at its assessment, pro rata; a lot with none is counted, not guessed", () => {
  const r = courtyardCost({ lots: { a: { m2: 100, land_per_sqft: 30 }, b: { m2: 50, land_per_sqft: null } }, paved_m2: 140, planting_m2: 10, trees: 1 }, PRICES);
  close(r.parts.land[0], 100 * SQFT_PER_M2 * 30);
  assert.equal(r.parts.land[0], r.parts.land[1]);
  assert.equal(r.unassessed, 1);
  assert.deepEqual(r.parts.trees, [500, 3000]);
});

test("short dollars", () => {
  assert.equal(dollars(23_400_000), "$23.4M");
  assert.equal(dollars(239_000), "$239k");
  assert.equal(dollars(5_000), "$5,000");
  assert.equal(dollars(999_600), "$1M");
  assert.equal(span([5.2e6, 5.2e6]), "$5.2M");
  assert.equal(span([2.9e6, 6.9e6]), "$2.9M&ndash;$6.9M");
});

test("Ghent's bundle: every price sourced and quoted, quantities that add up, land values that make sense", () => {
  const prices = json("../../public/sites/ghent-streets/streetprices.json");
  const changes = json("../../public/sites/ghent-streets/changes.json");
  const numbers = json("../../public/sites/ghent-streets/numbers.json");
  for (const [k, p] of Object.entries(prices.prices)) {
    assert.ok(p.low > 0 && p.high >= p.low, `${k}: a range`);
    assert.ok(/^(sq yd|sq ft|tree)/.test(p.unit), `${k}: a unit we convert`);
    assert.ok(p.sources.length && p.sources.every((s) => /^https:\/\//.test(s.url) && s.quote && s.cite), `${k}: sourced and quoted`);
  }
  assert.ok(prices.not_priced.length >= 3, "what isn't priced is said");
  const T = totals(changes, prices);
  // The pieces add up to the numbers the build reports (to rounding).
  const q = T.quantities;
  assert.ok(Math.abs(q.pavers_m2 - numbers.streets.repaved_m2) < 5, `pavers ${q.pavers_m2} vs ${numbers.streets.repaved_m2}`);
  assert.ok(Math.abs(q.soft_m2 + q.planting_m2 - numbers.streets.depaved_m2) < 5);
  assert.ok(Math.abs(q.planting_m2 - numbers.streets.planted_m2) < 5);
  assert.equal(q.trees, numbers.streets.new_trees);
  assert.equal(q.court_trees, numbers.courtyards.trees);
  // Each piece of ground is counted once: the pieces and the paved corners add up to the remade ground as a whole.
  assert.ok(Math.abs(q.pavers_m2 + q.soft_m2 + q.planting_m2 - numbers.streets.union_m2) < 5,
    `pieces ${q.pavers_m2 + q.soft_m2 + q.planting_m2} vs the whole ${numbers.streets.union_m2}`);
  assert.equal(changes.courtyards.length, numbers.courtyards.count);
  assert.equal(changes.courtyards.reduce((a, c) => a + c.shops, 0), numbers.courtyards.shops_onto_them, "each shopfront counted to its courtyard");
  for (const part of [...Object.values(T.streets), ...Object.values(T.courts), T.upkeep]) assert.ok(part[0] >= 0 && part[1] >= part[0]);
  // A condominium's cards each carry one unit's share of its lot's area: per square foot of the outline, Ghent's land
  // stays well under $200 a square foot (the bug this guards against put some at over $1,000).
  const per = changes.courtyards.flatMap((c) => Object.values(c.lots).map((l) => l.land_per_sqft)).filter((v) => v != null);
  assert.ok(per.length > 0 && per.every((v) => v > 1 && v < 200), `land per sq ft: ${Math.min(...per)} to ${Math.max(...per)}`);
});
