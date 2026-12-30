// The gate itself: real commits in a throwaway repo, pushed to a throwaway remote.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
Object.assign(env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" });

test("a push goes through only when the results are green and about those very files", (t) => {
  const box = mkdtempSync(path.join(tmpdir(), "gate-")), repo = path.join(box, "repo"); t.after(() => rmSync(box, { recursive: true }));
  const run = (cmd, ...args) => { const r = spawnSync(cmd, args, { cwd: repo, env, encoding: "utf8" }); return { ok: r.status === 0, said: r.stdout + r.stderr }; };
  const git = (...args) => { const r = run("git", ...args); assert.ok(r.ok, r.said); return r.said; };
  const put = (file, text) => { mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); writeFileSync(path.join(repo, file), text); };
  const commit = () => { git("add", "-A"); git("commit", "-qm", "x"); };
  // what test.mjs writes, with the suites passing or not as told
  const results = (change = () => {}) => {
    const code = `import("./scripts/results.mjs").then((r)=>{const t=r.here();console.log(JSON.stringify({files:r.fingerprint(t),suites:Object.fromEntries(r.SUITES.map((s)=>[s,{passed:true,tests:1,...(s==="unreal"?{files:r.unreal(t)}:{})}]))}))})`;
    const made = JSON.parse(run("node", "-e", code).said); change(made); put("test-results.json", JSON.stringify(made));
  };
  const push = () => run("git", "push", "-q", "origin", "HEAD:refs/heads/main");
  const refused = (why) => { const r = push(); assert.ok(!r.ok, "it was pushed"); assert.match(r.said, why); };

  mkdirSync(repo); git("init", "-q"); spawnSync("git", ["init", "-q", "--bare", path.join(box, "remote")], { env }); git("remote", "add", "origin", path.join(box, "remote"));
  cpSync("scripts/results.mjs", path.join(repo, "scripts/results.mjs")); cpSync(".githooks", path.join(repo, ".githooks"), { recursive: true }); git("config", "core.hooksPath", ".githooks");
  put("plan.txt", "a house"); put("unreal/game.txt", "a player"); commit();

  refused(/no test-results\.json/);
  results(); commit(); assert.ok(push().ok, "tested before committing, all in one commit");
  put("note.md", "hello"); refusedAfterCommit(/aren't the ones that were tested/);
  results(); refused(/aren't the ones that were tested/);                        // right, but not committed
  commit(); assert.ok(push().ok, "results in a commit of their own");
  results((r) => { r.suites.rust = { passed: false, why: "2 failed" }; }); commit(); refused(/rust failed: 2 failed/);
  results((r) => { delete r.suites.walk; }); commit(); refused(/walk wasn't run/);
  results((r) => { r.green = true; r.suites.walk.passed = "yes"; }); commit(); refused(/walk failed/);
  results((r) => { r.suites.unreal.files = "an older one"; }); commit(); refused(/unreal\/ has changed/);
  results(); commit(); assert.ok(push().ok, "green again");
  put("plan.txt", "a taller house"); git("add", "plan.txt"); const staged = git("diff", "--cached", "--name-only"); put("plan.txt", "taller still"); results();
  assert.equal(git("diff", "--cached", "--name-only"), staged, "looking doesn't touch what's staged"); assert.equal(readFileSync(path.join(repo, "plan.txt"), "utf8"), "taller still");

  function refusedAfterCommit(why) { commit(); refused(why); }
});
