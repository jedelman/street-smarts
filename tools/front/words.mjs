#!/usr/bin/env node
// Holds the front page to the plan: every number it marks with data-n has to be what the plan, or its arithmetic, gives today.
// Usage: node tools/front/words.mjs [numbers.json]   (scripts/vibe-render.sh makes target/vibe-render/clean_baseline_numbers.json)
//   data-n="homes:100"            the count, to the nearest hundred       data-n="floor.homes:%"   a share, as a whole percent
//   data-n="cost_b:.1"            to one decimal                          data-n="near_a_square~5/6"  words: within 5% of this
//   data-n="corner.buildings=9"   words: exactly this
import { readFileSync } from "node:fs";
import { A, SF, whole } from "../../public/sites/eastside-commons/economics.js";
import { fileURLToPath, pathToFileURL } from "node:url";

const at = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

/** What the page can say: the counts plan.py made (plan.json's `facts`), and the money on `n`, plan_numbers.py's measurements. */
export function factsOf(plan, n) {
  const w = whole(n), c = A.capital.public, psf = A.buildPsf * (1 + A.softShare) + A.landPaid / w.floorSf;
  // What a shop has to sell in a year to pay public money's rent, its running costs and a living wage; and how many of those the people here can feed.
  const rent = (psf * c.rate) / (1 - (1 + c.rate) ** -c.years), sells = ((rent + A.runPsf) * w.shopSf + A.livingWage) / A.margin;
  const few = w.workSf / 500, outside = n.shop_fronts - (w.spend + w.deskSpend) / sells;
  return { ...plan.facts, grants: w.freeNeed, cost_b: w.cost.total / 1e9, ground_low_m: w.site.total[0] / 1e6, ground_high_m: w.site.total[1] / 1e6,
    open_residents: w.spend / sells, open_full: (w.spend + w.deskSpend) / sells, open_few: (w.spend + few * A.deskWeek * A.deskWeeks) / sells, few_workers: few,
    open_outside: outside, outside_m: (outside * sells) / 1e6, granby: (outside * sells) / A.granby };
}

/** Every marked number that doesn't match, in words. Empty if they all do. */
export function wrong(html, facts) {
  const out = [];
  let n = 0;
  for (const [, rule, inner] of html.matchAll(/data-n="([^"]+)"[^>]*>([^<]*)</g)) {
    n++;
    const [, key, how, arg] = rule.match(/^([\w.]+)([:~=])(.+)$/) || [], v = key && key.split(".").reduce((o, k) => o?.[k], facts), says = inner.trim();
    if (typeof v !== "number") { out.push(`${rule}: there's no such count`); continue; }
    if (how === ":") {
      const want = arg === "%" ? `${Math.round(v * 100)}%` : arg === ".1" ? v.toFixed(1) : (Math.round(v / +arg) * +arg).toLocaleString("en-US");
      if (says !== want) out.push(`${rule}: the page says ${says}, the plan gives ${want}`);
    } else {
      const [a, b = 1] = arg.split("/").map(Number), t = a / b;
      if (how === "=" ? v !== t : Math.abs(v / t - 1) > 0.05) out.push(`${rule}: the page says “${says}”, the plan gives ${v}`);
    }
  }
  return { n, out };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const facts = factsOf(JSON.parse(readFileSync(at("public/front/plan.json"))), JSON.parse(readFileSync(process.argv[2] ?? at("target/vibe-render/clean_baseline_numbers.json"))));
  const { n, out } = wrong(readFileSync(at("public/index.html"), "utf8"), facts);
  if (out.length || !n) { console.error(`The front page and the plan disagree:\n${out.map((o) => `  - ${o}`).join("\n")}`); process.exit(1); }
  console.log(`${n} numbers on the front page, all as the plan gives them`);
}
