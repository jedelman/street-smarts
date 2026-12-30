#!/bin/bash
# Everything Unreal can test about the walk: compile it, make its assets, stand Ghent up, touch it in 600 places. scripts/test.mjs runs this when UE_ROOT names an Unreal 5.9.
# ready.sh says what it needs. It leaves its logs, and a build, in WORK.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); . "$here/ready.sh"

echo "== cut Ghent, and work out the answers"
node "$here/tools/place.mjs" "$work/place"
node "$here/tools/truth.mjs" "$work/truth.json"

echo "== test"
"${editor[@]}" -nullrhi "-Place=$work/place" "-Truth=$work/truth.json" -ExecCmds="Automation RunTests StreetSmarts+Expertise; Quit" > "$work/test.log" 2>&1 || true
grep -a -E "Test Completed|spots:|spot:|Error:|tiles in|Fatal|Assert|TEST COMPLETE" "$work/test.log" | grep -v PlacementMode || true
# Unreal's exit code doesn't say how the tests went, so count them against how many are written.
wrote=$(grep -rhE "^IMPLEMENT_[A-Z_]*AUTOMATION_TEST" "$here/Source" "$here/Plugins" --include='*.cpp' | wc -l)
passed=$(grep -a -c "Test Completed. Result={Success}" "$work/test.log" || true)
echo "$passed of $wrote tests passed"
[ "$passed" = "$wrote" ]
