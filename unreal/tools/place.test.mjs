// A place, checked without Unreal: that every tile is one the game will read, and that a browser cuts and hands over the very same ones. It needs Ghent built (tools/ghent/build.py), and Playwright's Chromium.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { CODE, KINDS, PUBLIC, cut } from "./three.mjs";
import { serve } from "../web/serve.mjs";
import { answerOf, readElements } from "../../public/sparrow/answers.js";
import { BIRDS } from "../../public/sparrow/birdlist.js";
const { BOTTOMS, HAIRS, SKINS, TOPS } = await import("../../public/sparrow/person.js"), { above, heading } = await import("../../public/place/land.js"), { trunks } = await import("../../public/place/trees.js");   // after three.mjs, which finds them "three"

const site = path.join(PUBLIC, "sites/ghent-streets"), hash = (b) => createHash("sha256").update(b).digest("hex");
const tiles = new Map(), list = await cut({ read: (f) => readFileSync(path.join(site, f)), has: (f) => tiles.has(f), give: (f, b) => tiles.set(f, b) });

// Stands in for the game: slow to wake, as the real one is, and it copies what it's given, as the real one does.
const STAND_IN = `<!doctype html><html><head><title>stand-in</title></head><body style="margin:0"><canvas id="canvas" tabindex="0" style="width:100vw;height:100vh;display:block"></canvas><script>
  window.got = []; window.picture = 16; let came = 0;                       // ms a picture takes, and the bytes since the last list. Tiles stand up at 400 kB a ms, near what the game does on a desktop
  setTimeout(() => {
    window.streetSmartsGive = (name, bytes) => {
      got.push([name, bytes.slice()]); if (name !== "place.json") { came += bytes.length; return true; }
      const detail = { held: came / 4e5, picture }; came = 0; setTimeout(() => dispatchEvent(new CustomEvent("street-smarts-solid", { detail })), picture); return true;
    };
    dispatchEvent(new Event("street-smarts-ready"));
  }, 1500);
  window.long = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.long = Math.max(window.long, e.duration); }).observe({ entryTypes: ["longtask"] });
</script></body></html>`;
/** Every name in the place, and which tile it came from. */
const names = new Map([...tiles].flatMap(([file, bytes]) => { const b = Buffer.from(bytes); return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4))).who.map((who) => [who, file]); }));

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

/** What a tile says, and the numbers of its shapes. */
const opened = (bytes) => { const b = Buffer.from(bytes), long = b.readUInt32LE(4); return { b, at: 8 + long, ...JSON.parse(b.subarray(8, 8 + long)) }; }, tileOf = (key) => opened(tiles.get(list.tiles.find((t) => t.key === key).file));
const land = heading(readFileSync(path.join(site, "model.glb"))), look = above(land);
/** Which joints a shape hangs from, and what it's painted with. */
const corners = ({ b, at }, { levels: [m] }) => { const joints = new Set(), kinds = new Set(), colors = new Set(); for (let v = 0; v < m.vertices; v++) { joints.add(b.readFloatLE(at + m.uv + v * 8)); kinds.add(KINDS[b[at + m.paint + v * 4 + 3]]); colors.add(b[at + m.paint + v * 4]); } return { joints: [...joints].sort(), kinds: [...kinds], colors: [...colors].sort() }; };

test("whoever is out walking stays on the sidewalk, and is dressed", () => {
  const wood = trunks(land), figures = tileOf("figures"), said = corners(figures, figures.meshes[0]); assert.deepEqual(said, { joints: [0, 1, 2, 3, 4, 5, 6, 7], kinds: ["worn"], colors: [0, 1, 2, 3] });
  const near = new Map(); for (let i = 0; i < wood.length; i += 3) { const k = `${Math.floor(wood[i] / 8)} ${Math.floor(wood[i + 2] / 8)}`; near.set(k, [...(near.get(k) ?? []), [wood[i], wood[i + 2]]]); }
  const bump = (x, z) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => (near.get(`${Math.floor(x / 8) + i} ${Math.floor(z / 8) + k}`) ?? []).some(([a, c]) => Math.hypot(a - x, c - z) < 0.4)));
  let walk = 0, talk = 0, bumps = 0, spots = 0; const palettes = [TOPS, BOTTOMS, SKINS, HAIRS];
  for (const { key, file } of list.tiles) if (key.startsWith("people_")) for (const p of opened(tiles.get(file)).life) {
    assert.equal(p.shape, "person"); assert.ok(p.who.length); for (const { wears, tall } of p.who) { assert.ok(tall > 0.6 && tall < 1.2, `somebody ${tall} times as tall`); wears.forEach((c, i) => assert.ok(palettes[i].includes(c), `${c} isn't in the web walk's palette`)); }
    if (p.does === "talk") { talk += p.who.length; assert.ok(p.who.length > 1, "somebody is talking to nobody"); for (const { at: [x, z] } of p.who) { spots++; bumps += bump(x, z); assert.doesNotMatch(look(x, z)?.kind ?? "", /^street/); } continue; }
    walk += p.who.length; assert.equal(p.does, "walk"); assert.ok(p.pace > 0.6 && p.pace < 2, `${p.pace} m a second`); let far = 0; for (const [i, [x, z]] of p.way.entries()) { spots++; bumps += bump(x, z); if (i) far += Math.hypot(x - p.way[i - 1][0], z - p.way[i - 1][1]); }
    assert.ok(far >= 15, `a walk of ${far} m`); for (const [x, z] of [p.way[0], p.way.at(-1)]) assert.doesNotMatch(look(x, z)?.kind ?? "", /^street/, "somebody stops in the road");
  }
  assert.ok(walk > 2000 && talk > 50, `${walk} walk and ${talk} talk`); assert.equal(bumps, 0, `${bumps} of ${spots} spots are in a tree`);
});

test("every bird is where its kind belongs, has room for its flock, and has somewhere else to go", () => {
  const shapes = new Map(list.tiles.filter((t) => t.key.startsWith("bird-")).map((t) => opened(tiles.get(t.file))).flatMap((drawn) => drawn.meshes.map((m) => [m.shape, corners(drawn, m)]))), found = new Map(); let ducks = 0;
  for (const [shape, { joints, kinds }] of shapes) { assert.deepEqual(kinds, ["feather"]); assert.deepEqual(joints, shape.endsWith(", flying") ? [8, 9] : [9], `${shape} has the wrong wings`); }
  for (const { key, file } of list.tiles) if (key.startsWith("birds_")) for (const f of opened(tiles.get(file)).flocks) {
    const B = BIRDS[f.kind]; assert.ok(B, f.kind); assert.equal(f.does, B.habit); assert.ok(f.who.length <= B.size); assert.ok(f.places.length > 1, `${f.kind} has nowhere to go`); found.set(f.kind, (found.get(f.kind) ?? 0) + f.who.length);
    for (const w of f.who) assert.ok(shapes.has(w) && shapes.has(`${w}, flying`), `nobody has drawn a ${w}`);
    for (const place of f.places) { assert.equal(place.length, f.who.length); for (const spot of place) { assert.equal(spot.length, f.does === "cling" ? 6 : 4); assert.ok(spot.every(Number.isFinite)); if (B.at === "water") { ducks++; assert.equal(look(spot[0], spot[1])?.kind, "water", `${f.kind} is swimming on land`); } } }
  }
  assert.ok(found.size > 10 && ducks, [...found].join("; ")); assert.ok(!found.has("Red-winged Blackbird"), "there are no cattails here"); assert.ok([...found.values()].reduce((a, b) => a + b) > 400);
});

test("a change to anything that draws a place draws it again", () => {
  for (const f of ["place/cut.js", "place/birds.js", "sparrow/birds.js", "sparrow/birdbody.js", "sparrow/buildings.js", "sparrow/bedplan.js", "sparrow/person.js"]) assert.ok(CODE.some((c) => c.endsWith(f)), `${f} could change and nobody would know`);
});

test("a browser cuts the same place, hands it over once, and then only what changed", async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), "place-")), copy = path.join(box, "site"), stage = path.join(box, "game"); mkdirSync(stage);
  cpSync(site, copy, { recursive: true });
  writeFileSync(path.join(stage, "index.html"), STAND_IN);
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
  for (const { key } of list.tiles) { const [x, z] = key.replace(/^(trees|people|birds)_/, "").split("_").map(Number); if (/^(ground|land|spray|figures|bird-)/.test(key)) assert.ok(near.has(key), `no ${key} to stand on`); else if (Math.abs(x * 120 + 60 - start[0]) < 120 && Math.abs(z * 120 + 60 - start[2]) < 120) assert.ok(near.has(key), `${key} is next to the start, and came late`); }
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
  const few = await slow.evaluate(() => streetSmarts[0]); const most = Math.ceil(few.cutting / 700) + 4; assert.ok(few.steps <= most && most < 20, `${few.steps} steps where a picture takes 700 ms, and ${few.cutting} ms of cutting`);   // one for each picture while it's being cut, and a few to finish. Of 8 MB each, there'd be 23 assert.equal(few.cut, tiles.size);
  t.diagnostic(`where a picture takes 700 ms: ${few.steps} steps, everything after ${few.solid} ms`);
});

test("there's something to read about everything you can touch, and E does what it says it will", async (t) => {
  const box = mkdtempSync(path.join(tmpdir(), "words-")); writeFileSync(path.join(box, "index.html"), STAND_IN);
  const host = await serve({ "/game/": box }), { chromium } = createRequire(import.meta.url)("playwright"), browser = await chromium.launch();
  t.after(async () => { await browser.close(); host.close(); rmSync(box, { recursive: true }); });
  const page = await browser.newPage({ viewport: { width: 1100, height: 620 } }), said = []; page.on("console", (m) => said.push(m.text())); page.on("pageerror", (e) => said.push(`uncaught: ${e.message}`));
  await page.goto(`${host.url}/game/`); await page.waitForFunction(() => window.streetSmarts?.[0]?.solid != null, null, { timeout: 60000 }).catch((e) => { throw new Error(`${e.message}\n${said.join("\n")}`); });
  const met = (what, who = "") => page.evaluate(([what, who]) => { dispatchEvent(new CustomEvent("street-smarts-met", { detail: { what, who } })); }, [what, who]);
  const seen = () => page.evaluate(() => { const all = document.querySelector("#street-words"), $ = (c) => { const it = all.querySelector(c); return !it || it.closest("[hidden]") ? null : it.innerText.trim(); }; return { prompt: $(".prompt")?.replace(/^E\s*/, "") ?? null, card: $(".card"), title: $(".card h2"), dot: all.querySelector(".dot").classList.contains("on"), arrival: all.querySelector(".arrival.old") ? null : $(".arrival") }; });

  // Every name the game could ever say, against the model's own table.
  const model = readFileSync(path.join(site, "model.glb")), about = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12))).nodes[0].extras.streetSmarts, all = new Map(readElements(about).reverse().map((el) => [el.source, el]));
  const read = await page.evaluate(async (names) => { const { wordsFor } = await import("/place/words.js"); return names.map((n) => [n, wordsFor(n)]); }, [...names.keys()].filter(Boolean)); assert.ok(read.length > 9000);
  for (const [name, words] of read) {
    const el = all.get(name); assert.ok(words, `nothing to say about ${name}`); assert.equal(words.prompt === null, el.group === "sidewalks", name); assert.ok(words.title.length <= 90, words.title); assert.doesNotMatch(words.prompt ?? "", /undefined|null|[Pp]erch|the a /);
    const letters = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), told = letters(answerOf(el).join("")), ours = letters([words.title, ...words.lines].join("")); assert.ok(ours.endsWith(told), `${name} lost some of its words`);
  }
  const some = (which) => read.filter(([n, w]) => which(all.get(n), w)).sort((a, b) => a[1].lines.join().length - b[1].lines.join().length), lots = some((el) => el.group === "lots" && el.facts.prompt);
  const [short, brief] = lots[0], [long, much] = lots.at(-1), [tree] = some((el) => el.kind === "oak")[0], [street, road] = some((el) => el.kind === "street_residential")[0], [walk] = some((el) => el.group === "sidewalks")[0];

  assert.equal(await page.evaluate(() => document.querySelector("#street-words")), null, "there's something over the game before anybody is in it");
  await met("look", short); assert.deepEqual(await seen(), { prompt: brief.prompt, card: null, title: null, dot: true, arrival: null });
  await met("touch", short); let now = await seen(); assert.equal(now.title, brief.title); assert.equal(now.prompt, "Close"); for (const l of brief.lines) assert.ok(now.card.includes(l));
  await met("look", tree); assert.equal((await seen()).prompt, "Look at this tree"); await met("touch", tree); assert.notEqual((await seen()).title, brief.title);
  await met("look", walk); assert.deepEqual(await seen().then(({ prompt, dot }) => [prompt, dot]), ["Close", false]); await met("touch", walk); assert.equal((await seen()).card, null, "it said Close");
  await met("look", ""); assert.equal((await seen()).prompt, null); await met("touch", ""); await met("look", "no such house"); await met("touch", "no such house"); assert.deepEqual(await seen(), { prompt: null, card: null, title: null, dot: false, arrival: null });

  // More to read than there's room for: E reads on, and puts it away only when the last line has been on the screen.
  await page.setViewportSize({ width: 800, height: 420 }); await met("look", long); await met("touch", long); assert.equal((await seen()).title, much.title); let turns = 0;
  const last = () => page.evaluate(() => { const card = document.querySelector("#street-words .card"), end = card.lastElementChild.getBoundingClientRect(), edge = card.getBoundingClientRect(); return end.bottom <= edge.bottom + 1 && edge.top >= 0 && edge.bottom <= innerHeight; });
  while ((await seen()).prompt === "Read on") { assert.equal(await last(), false); await met("touch", long); assert.ok(++turns < 30); } assert.ok(turns > 0); assert.ok(await last(), "it can be put away before it's been read");
  await met("touch", long); assert.equal((await seen()).card, null); await met("touch", long); assert.equal((await seen()).prompt, "Read on", "it opens again at the top"); await met("leave"); assert.equal((await seen()).card, null, "it stays up when you've walked away");

  // A street says its name once you've stepped onto it, and not again for every piece of it.
  const arrival = () => seen().then((s) => s.arrival); await met("stand", street); assert.equal(await arrival(), null); await page.waitForTimeout(500); assert.equal(await arrival(), road.arrival);
  await met("stand", walk); await met("stand", street); await page.waitForTimeout(6000); assert.equal(await arrival(), null, "it's still up, or it said it again");

  // The game has the keys, and sometimes the whole screen.
  await page.setViewportSize({ width: 1100, height: 620 }); await met("look", short); await page.focus("#canvas"); await page.click("#street-words .prompt"); assert.equal((await seen()).title, brief.title); assert.equal(await page.evaluate(() => document.activeElement.id), "canvas");
  // Full screen, a browser lets nobody click anything but the game, so ask what's drawn there and not what's clicked.
  const drawn = async () => { const at = await page.evaluate(() => { const r = document.querySelector("#street-words .prompt").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }), look = () => page.screenshot({ clip: at }), hide = (how) => page.evaluate((how) => { document.querySelector("#street-words .prompt").style.visibility = how; }, how); const one = await look(); await hide("hidden"); const other = await look(); await hide(""); return !one.equals(other); };
  assert.ok(await drawn()); await page.evaluate(() => { const c = document.querySelector("#canvas"); c.onclick = () => c.requestFullscreen(); }); await page.click("#canvas", { position: { x: 5, y: 5 } }); await page.waitForFunction(() => document.fullscreenElement); await page.waitForTimeout(200); assert.ok(await drawn(), "the words are behind the game"); await page.evaluate(() => document.exitFullscreen());

  // A changed plan changes what's in front of whoever is reading it.
  await page.evaluate(async ([about, name]) => { const { learn } = await import("/place/words.js"); about.facts[name].answer[0] = "A house with a new story."; learn(about); }, [about, short]); assert.equal((await seen()).title, "A house with a new story.");
  assert.deepEqual(said.filter((l) => /uncaught|error/i.test(l)), []);
  if (process.env.SHOTS) { await page.setViewportSize({ width: 1280, height: 720 }); await met("leave"); await met("look", lots[Math.floor(lots.length * 0.8)][0]); await page.screenshot({ path: `${process.env.SHOTS}/words-1.png` }); await met("touch", lots[Math.floor(lots.length * 0.8)][0]); await page.screenshot({ path: `${process.env.SHOTS}/words-2.png` }); }
  t.diagnostic(`${read.length} names, all with something to say. The longest is ${much.lines.length + 1} lines, and takes ${turns + 1} presses of E in a small window`);
});

test("a place without its crowns file still has every tree, and one that only failed to load isn't taken for missing", async () => {
  const without = (error) => ({ read: (f) => { if (f === "trees.bin") throw error; return readFileSync(path.join(site, f)); }, has: (f) => !f.startsWith("trees_"), give: (f, b) => grown.set(f, b) }), grown = new Map();   // only the trees are cut
  const so = await cut(without(Object.assign(new Error("404"), { missing: true }))), many = (from) => [...from].filter(([f]) => f.startsWith("trees_")).map(([, bytes]) => Buffer.from(bytes)).reduce((sum, b) => sum + JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4))).who.length, 0);
  assert.equal(many(grown), many(tiles)); const squares = (l) => l.tiles.map((t) => t.key).filter((k) => k.startsWith("trees_")); assert.deepEqual(squares(so), squares(list));
  await assert.rejects(cut(without(new Error("the network went away"))), /went away/);
});

test("a place without its walking mask has nobody out walking, and one that only failed to load isn't taken for missing", async () => {
  const mask = JSON.parse(readFileSync(path.join(site, "site.json"))).walkmask.url, without = (error) => ({ read: (f) => { if (f === mask) throw error; return readFileSync(path.join(site, f)); }, has: (f) => /^(trees|birds)_|^-?\d/.test(f), give: () => {} });
  const keys = (await cut(without(Object.assign(new Error("404"), { missing: true })))).tiles.map((t) => t.key); assert.deepEqual(keys.filter((k) => /^(people_|figures)/.test(k)), []); const grown = (all) => all.filter((k) => /^[a-z]/.test(k) && !/^(people_|figures)/.test(k)); assert.deepEqual(grown(keys), grown(list.tiles.map((t) => t.key)), "something else went with them");
  await assert.rejects(cut(without(new Error("the network went away"))), /went away/);
});

test("nothing a packed game points at is left out behind the packer's back", () => {
  // DefaultPakFileRules.ini is read after Unreal has checked what points at what. An asset taken out there stops the packed game as it opens, and nothing says so before.
  const rules = readFileSync(new URL("../Config/DefaultPakFileRules.ini", import.meta.url), "utf8").match(/^\+Files=.*$/gm); assert.ok(rules?.length);
  for (const r of rules) assert.match(r, /\.(ttf|ufont|otf|png|txt)"$/, `${r} could take out an asset. DefaultGame.ini is the place for that`);
});
