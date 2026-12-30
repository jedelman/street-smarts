#!/usr/bin/env node
// Is this commit tested? scripts/test.mjs writes test-results.json, and this says whether it's green and about exactly these files.
// The pre-push hook asks before every push, and GitHub asks again (.github/workflows/tested.yml). Neither runs a test.
// Usage: node scripts/results.mjs [COMMIT]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const FILE = "test-results.json";
export const SUITES = ["rust", "app", "gallery", "downtown", "walk", "ghent", "place", "unreal"];
const git = (args, env = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });

/** One fingerprint for every file a commit holds. It leaves out the results, because a file can't hold its own. */
export const fingerprint = (tree) => createHash("sha256").update(git(["ls-tree", "-r", "-z", tree]).split("\0").filter((l) => !l.endsWith(`\t${FILE}`)).join("\0")).digest("hex");
/** The same for unreal/ alone, which not every machine can test. */
export const unreal = (tree) => git(["rev-parse", `${tree}:unreal`]).trim();
/** The folder as it would be if you committed all of it now. Your own staging is left alone. */
export function here() {
  const dir = mkdtempSync(path.join(tmpdir(), "results-")), index = path.join(dir, "index"), mine = path.resolve(git(["rev-parse", "--git-path", "index"]).trim());
  try {
    if (existsSync(mine)) copyFileSync(mine, index);
    git(["add", "-A"], { GIT_INDEX_FILE: index });
    return git(["write-tree"], { GIT_INDEX_FILE: index }).trim();
  } finally { rmSync(dir, { recursive: true }); }
}
/** The results a commit carries, or null. */
export function carried(commit) { try { return JSON.parse(git(["show", `${commit}:${FILE}`])); } catch { return null; } }
/** What's wrong with these results for this tree. Nothing, if it's tested. */
export function wrong(results, tree) {
  if (!results?.suites) return [`it has no ${FILE}`];
  const out = [];
  if (results.files !== fingerprint(tree)) out.push("its files aren't the ones that were tested");
  for (const name of SUITES) if (results.suites[name]?.passed !== true) out.push(results.suites[name] ? `${name} failed${results.suites[name].why ? `: ${results.suites[name].why}` : ""}` : `${name} wasn't run`);
  if (results.suites.unreal && results.suites.unreal.files !== unreal(tree)) out.push("unreal/ has changed since its tests ran");
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const commit = git(["rev-parse", "--verify", `${process.argv[2] ?? "HEAD"}^{commit}`]).trim(), why = wrong(carried(commit), commit);
  if (!why.length) { console.log(`${commit.slice(0, 7)} is tested, and green.`); process.exit(0); }
  console.error(`${commit.slice(0, 7)} isn't ready to push:\n${why.map((w) => `  - ${w}`).join("\n")}\nRun \`node scripts/test.mjs\`, and commit ${FILE} with your change.`);
  process.exit(1);
}
