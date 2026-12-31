#!/usr/bin/env node
// Every test there is, and a file that says how they went. A push is refused unless that file is green and about the files being pushed (scripts/results.mjs).
// Usage: node scripts/test.mjs             everything, then writes test-results.json. Commit it with your change
//        node scripts/test.mjs walk place  only these, while you work. Writes nothing
// Logs are in .cache/tests/. UE_ROOT is an Unreal 5.9, if there is one here (unreal/test.sh); UNREAL_TEST is a command to run in its place.
import { spawn, execFileSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { FILE, SUITES, carried, fingerprint, here, unreal } from "./results.mjs";

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
execFileSync("git", ["config", "core.hooksPath", ".githooks"]);   // so this clone asks before it pushes
const PY = "tools/vibe-render/.venv/bin/python3", BUDGET = 1_000_000, logs = ".cache/tests";
const sum = (text, pattern) => [...text.matchAll(pattern)].reduce((n, m) => n + Number(m[1]), 0);
const need = (files) => { for (const f of files) statSync(f); return files.length; };
const glbs = (dir) => readdirSync(dir).filter((f) => f.endsWith(".glb")).map((f) => path.join(dir, f));
const sites = (name) => `public/sites/${name}/model.glb`;

// What the renders and models are built with, made once and only if it's missing.
let prepared; const python = (sh) => (prepared ??= (async () => { if (!existsSync(PY)) await sh("python3", "-m", "venv", path.resolve(PY, "../..")); await sh(PY, "-m", "pip", "install", "-q", "-r", "tools/vibe-render/requirements.txt"); })());

const RUN = {
  async rust(sh) { return sum(await sh("cargo", "test", "--workspace", "--release"), /^test result: ok\. (\d+) passed/gm); },
  // The app is built off to one side, because public/pkg is committed and a test shouldn't change what it's testing.
  async app(sh) {
    await sh("wasm-pack", "build", "crates/street-smarts-web", "--target", "web", "--release", "--out-dir", "../../target/pkg");
    const size = gzipSync(readFileSync("target/pkg/street_smarts_web_bg.wasm")).length;
    // Seeded from its real size and raised to a million by Jason's call. If it's ever hit, ask why it grew before raising it again.
    if (size > BUDGET) throw new Error(`the app is ${size} bytes compressed, over its ${BUDGET}`);
    return 1 + need(["index.html", "eastside-commons/index.html", "read.html", "pkg/street_smarts_web.js", "pkg/street_smarts_web_bg.wasm", "data/eastside-baseline.json", "data/eastside-proposal.json"].map((f) => `public/${f}`));
  },
  async gallery(sh) {
    await python(sh); await sh("env", "PUBLISH_DIR=target/gallery", "bash", "scripts/vibe-render.sh");   // not public/, or a test would leave files to commit
    const made = need(["clean_baseline_isometric.png", "clean_baseline.glb", "clean_baseline_floorplan_ground.svg", "clean_baseline_floorplan_largest_building.svg", "cluster_interior_isometric.png", "cluster_interior.glb", "cluster_interior_interior_views.json"].map((f) => `target/gallery/${f}`));
    const all = glbs("target/gallery"); await sh(PY, "tools/vibe-render/check_packed.py", ...all);
    // A change that's meant to look different updates the baseline first: tools/vibe-render/perceptual_hash.py update-baseline
    await sh(PY, "tools/vibe-render/perceptual_hash.py", "check", "tools/vibe-render/baselines/isometric.json", "target/vibe-render");
    await sh(PY, "tools/vibe-render/plan_numbers.py", "--check");
    // The front page: its drawing is this plan, and so is every number it says.
    await sh(PY, "tools/front/plan.py", "--check"); await sh("node", "tools/front/words.mjs");
    return made + all.length + 4;
  },
  async downtown(sh) { await python(sh); await sh(PY, "tools/downtown/build.py", "--check"); await sh(PY, "tools/vibe-render/check_packed.py", sites("downtown-2100")); return 2; },
  async ghent(sh) { await python(sh); await sh(PY, "tools/ghent/build.py", "--check"); await sh(PY, "tools/vibe-render/check_packed.py", sites("ghent-streets")); return 2; },
  walk: (sh) => node(sh, "tools/sparrow/*.test.mjs", "scripts/*.test.mjs"),
  place: (sh) => node(sh, "unreal/tools/*.test.mjs"),
  // Not every machine has Unreal. One that doesn't may keep the last result, as long as nothing in unreal/ has changed since.
  async unreal(sh, tree) {
    const run = process.env.UNREAL_TEST ?? (process.env.UE_ROOT && "unreal/test.sh");
    if (!run) {
      const last = carried("HEAD")?.suites?.unreal;
      if (last?.passed && last.files === unreal(tree)) return { ...last, kept: true };
      throw new Error("unreal/ has changed, and there's no Unreal here to test it with. Set UE_ROOT, or ask a session that has one");
    }
    const text = await sh("bash", run);
    if (!/spots: 0 missed, 0 more than 2 cm off, 0 given to the wrong building/.test(text)) throw new Error("nobody touched the buildings");
    return (text.match(/Test Completed\. Result=\{Success\}/g)?.length ?? 0) + (/The packed game opens/.test(text) ? 1 : 0);
  },
};
async function node(sh, ...globs) { return sum(await sh("node", "--test", "--test-reporter=tap", ...globs), /^# pass (\d+)/gm); }
// Side by side, for four cores. Within a lane, each may lean on what the one before it built: place cuts the model that ghent makes.
const LANES = [["rust", "gallery"], ["app"], ["walk", "ghent", "place", "downtown", "unreal"]];

const asked = process.argv.slice(2), odd = asked.filter((a) => !SUITES.includes(a));
if (odd.length) { console.error(`There's no ${odd.join(" or ")}. There's ${SUITES.join(", ")}.`); process.exit(2); }
mkdirSync(logs, { recursive: true });
const tree = here(), began = Date.now(), suites = {};

async function suite(name) {
  const log = createWriteStream(`${logs}/${name}.log`), start = Date.now(); let tail = "";
  const sh = (command, ...args) => new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] }); let text = "";
    for (const out of [child.stdout, child.stderr]) out.on("data", (d) => { text += d; tail = (tail + d).slice(-4000); log.write(d); });
    child.on("error", fail); child.on("close", (code) => (code === 0 ? done(text) : fail(new Error(`${[command, ...args.slice(0, 2)].join(" ")} ended with ${code}`))));
  });
  let made;
  try { made = await RUN[name](sh, tree); if (made === 0) throw new Error("no tests ran"); } catch (e) { made = { passed: false, why: e.message }; }
  suites[name] = typeof made === "object" ? made : { passed: true, tests: made, seconds: Math.round((Date.now() - start) / 1000), ...(name === "unreal" ? { files: unreal(tree), ran: new Date().toISOString().slice(0, 10) } : {}) };
  const { kept, ...said } = suites[name]; suites[name] = said; log.end();
  console.log(said.passed ? `  ok      ${name}, ${said.tests} tests, ${kept ? `kept from ${said.ran}` : `${said.seconds} s`}` : `  FAILED  ${name}: ${said.why}\n${tail.trimEnd().split("\n").slice(-25).map((l) => `          ${l}`).join("\n")}\n          all of it: ${logs}/${name}.log`);
}
await Promise.all(LANES.map(async (lane) => { for (const name of lane) if (!asked.length || asked.includes(name)) await suite(name); }));

const green = Object.values(suites).every((s) => s.passed), after = here();
if (asked.length) { console.log(`${green ? "Green" : "Red"}. Only part of it, so nothing's written down.`); process.exit(green ? 0 : 1); }
if (fingerprint(after) !== fingerprint(tree)) {
  const changed = execFileSync("git", ["diff", "--name-only", tree, after, "--", ".", `:!${FILE}`], { encoding: "utf8" }).trim().split("\n");
  console.error(`These changed while the tests ran, so the results aren't about what's here now:\n${changed.map((f) => `  ${f}`).join("\n")}\nIf a build rewrote them, commit them as they are. Then run this again.`); process.exit(1);
}
writeFileSync(FILE, JSON.stringify({
  note: "Written by scripts/test.mjs, never by hand. A push is refused unless every suite here passed on exactly the files being pushed. See Tests in the README.",
  green, ran: new Date(began).toISOString().slice(0, 16) + "Z", files: fingerprint(tree), suites: Object.fromEntries(SUITES.map((s) => [s, suites[s]])),
}, null, 2) + "\n");
console.log(`${green ? "Green" : "Red"}, in ${Math.round((Date.now() - began) / 1000)} s. ${green ? `Commit ${FILE} with your change, then push.` : `Until it's green, pushes are refused.`}`);
process.exit(green ? 0 : 1);
