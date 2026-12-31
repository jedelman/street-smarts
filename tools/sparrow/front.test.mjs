// The front page: old links to the walk still arrive, everything it points at is here, and its numbers are held to the plan.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { factsOf, wrong } from "../front/words.mjs";

const PUBLIC = new URL("../../public/", import.meta.url).pathname, read = (f) => fs.readFileSync(path.join(PUBLIC, f), "utf8");
const PAGE = read("index.html"), DRAWING = read("front/village.js"), CSS = read("front/front.css");
const here = (u) => { const p = u.split(/[?#]/)[0]; return fs.existsSync(path.join(PUBLIC, p.endsWith("/") ? `${p}index.html` : p)); };

/** Where the page sends you from this address, or null if you stay. */
function sent(address) {
  const u = new URL(address, "https://here"); let to = null;
  vm.runInNewContext(PAGE.match(/<script>([\s\S]*?)<\/script>/)[1], { URLSearchParams, location: { search: u.search, hash: u.hash, replace: (a) => { to = a; } } });
  return to;
}

test("a link to the walk from when it was the front page still opens the walk, with all it asked for", () => {
  for (const q of ["?glb=/archive/2026-12-01/clean_baseline.glb&chorus=/archive/2026-12-01/chorus.json", "?iteration=2026-12-01", "?bird=wren", "?debug", "?hero", "?stats", "#at=1,2,3", "?bird=wren#at=1,2,3", "#p=88"]) assert.equal(sent(`/${q}`), `/eastside-commons/${q}`);
  for (const q of ["", "?utm_source=substack", "#places", "?fbclid=x#places"]) assert.equal(sent(`/${q}`), null, q);
  assert.ok(PAGE.indexOf("location.replace") < PAGE.indexOf("<link"), "before anything loads");
  assert.match(read("walk.html"), /\/eastside-commons\//);
});

test("everything the front page points at is here", () => {
  const links = [...PAGE.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).concat([...PAGE.matchAll(/srcset="([^"]+)"/g)].flatMap((m) => m[1].split(",").map((s) => s.trim().split(" ")[0])));
  for (const l of links.filter((l) => l.startsWith("/"))) assert.ok(here(l), l);
  for (const [, id] of PAGE.matchAll(/href="#([^"]+)"/g)) assert.ok(PAGE.includes(`id="${id}"`), id);
  for (const [, f] of CSS.matchAll(/url\(([^)]+)\)/g)) assert.ok(here(`/front/${f}`), f);
  for (const [, f] of DRAWING.matchAll(/'(\/front\/[^']+)'/g)) assert.ok(here(f), f);
  const long = read("read.html"); for (const [, id] of PAGE.matchAll(/href="\/read\.html#([^"]+)"/g)) assert.ok(long.includes(`id="${id}"`), id);
  assert.ok(here(new URL(PAGE.match(/og:image" content="([^"]+)"/)[1]).pathname));
  for (const w of ["/eastside-commons/", "/ghent/", "/downtown/", "/carriage-house/", "/read.html"]) { assert.ok(links.includes(w), `no way to ${w}`); assert.match(read(w.endsWith("/") ? `${w}index.html` : w), /href="\/"/, `no way back from ${w}`); }
});

test("nothing on the front page comes from another site", () => {
  for (const [, u] of PAGE.matchAll(/<(?:script|link|img)[^>]*(?:src|href)="(https?:[^"]+)"/g)) assert.fail(u);
  assert.doesNotMatch(CSS, /url\(["']?https?:|@import/);
  assert.doesNotMatch(DRAWING, /https?:/);
});

test("every step has a view, and every control the drawing uses is on the page", () => {
  const steps = [...PAGE.matchAll(/data-v="(\w+)"/g)].map((m) => m[1]);
  assert.equal(steps[0], "hero"); assert.equal(steps.length, 12);
  for (const s of steps) assert.match(DRAWING, new RegExp(`^  ${s}: +\\{`, "m"), s);
  for (const [, id] of DRAWING.matchAll(/\$\('#(\w+)'\)/g)) assert.ok(PAGE.includes(`id="${id}"`), id);
});

test("a number that drifts from the plan is caught", () => {
  const facts = { homes: 3900.4, share: 0.46, near: 0.842, two: 2, corner: { shops: 30 } };
  assert.deepEqual(wrong('<b data-n="homes:100">3,900</b> <b data-n="share:%">46%</b> <b data-n="near~5/6">Five in six</b> <b data-n="two=2">Two</b> <b data-n="corner.shops:1">30</b>', facts), { n: 5, out: [] });
  for (const bad of ['homes:100">4,000', 'share:%">43%', 'near~3/4">Three in four', 'two=3">Three', 'corner.shops:1">29', 'gone:1">1']) assert.equal(wrong(`<b data-n="${bad}</b>`, facts).out.length, 1, bad);
  assert.ok(wrong(PAGE, {}).n > 50, "the page's numbers are marked");
  assert.equal(typeof factsOf, "function");
});
