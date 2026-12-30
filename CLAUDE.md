# CLAUDE.md: street-smarts

## Tests before every push

Jason, 2026-12-30: "let's have our test suite create a test-results file and gate each push against that file being green and matching the current commit instead of having CI run the tests."

- At the start of a session: `git config core.hooksPath .githooks`. (Running the tests does it too.)
- Before every push: finish the change, run `node scripts/test.mjs`, commit `test-results.json` with it, push. Any later edit, even to a readme, needs another run.
- Never write `test-results.json` by hand, never push with `--no-verify`, and never skip or loosen a test to turn it green. If it can't be made green, say so and leave it unpushed.
- After merging `main` into a branch, run it again. If the merge conflicts on `test-results.json`, take either side: the run rewrites it.
- GitHub runs no tests. Its one check (`.github/workflows/tested.yml`) reads the same file. Cloudflare still builds everything from nothing for each PR and each deploy.
- A change in `unreal/` needs a machine with Unreal 5.9. If yours hasn't one, leave `unreal/` alone or ask a session that has.

The details are under Tests in the README. `unreal/README.md` covers the Unreal walk.
