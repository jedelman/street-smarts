#!/bin/bash
# Everything Unreal can test about the walk: compile it, make its assets, stand Ghent up, touch it in 900 places. scripts/test.mjs runs this when UE_ROOT names an Unreal 5.9.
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

# Everything above runs in the editor, which has all of Unreal at hand. A packed game has only what was packed, and can stop as it opens without a word from the packing. So pack one, for this computer, and stand in it.
# Some copies of Unreal can't make games, only edit them. test.mjs counts this as a test, so one fewer means nobody opened it.
if [ ! -f "$engine/Binaries/Linux/UnrealGame.target" ]; then echo "This Unreal can't make a game, so nobody has opened a packed one"; exit 0; fi
now=$(cd "$here" && xargs -d '\n' sha256sum ./test.sh < "$work/files" | sha256sum)   # from here and not from the copy, where Unreal writes a new token into a settings file on every run
if [ "$now" != "$(cat "$work/opened" 2>/dev/null)" ]; then
  echo "== pack it"
  "$engine/Build/BatchFiles/Linux/Build.sh" StreetSmarts Linux Development "-project=$game/StreetSmarts.uproject" -NoDebugInfo ${UBT_ARGS:-} > "$work/pack.log" 2>&1 || { tail -30 "$work/pack.log"; exit 1; }
  # UE_DDC goes first: the packing takes the last quotation mark off whatever comes last.
  "$engine/Build/BatchFiles/RunUAT.sh" BuildCookRun "-project=$game/StreetSmarts.uproject" -platform=Linux -clientconfig=Development -skipbuild -map=/Game/Street \
    -cook -stage -pak -iostore -unattended -utf8output -nop4 -nodebuginfo "-AdditionalCookerOptions=${UE_DDC:+${UE_DDC%%=*}=\"${UE_DDC#*=}\"} -unattended -nosplash -nosound -nullrhi -SkipZenStore" >> "$work/pack.log" 2>&1 \
    || { grep -a -E "Error:|Fatal|Referenced object" "$work/pack.log" | sort -u | head -20; exit 1; }
  echo "== open it"   # drawing, off screen: a packed game won't make a mesh without it
  packed=$game/Saved/StagedBuilds/Linux; ls -l "$packed/StreetSmarts/Content/Paks" | awk 'NR > 1 { n += $5 } END { printf "%.0f MB packed\n", n / 1e6 }'
  "$packed/StreetSmarts/Binaries/Linux/StreetSmarts" StreetSmarts -unattended -nosound -ResX=320 -ResY=180 ${UE_DRAW:--RenderOffscreen} -stdout -FullStdOutLogOutput -LogCmds="LogVisitor Verbose" "-Place=$work/place" > "$work/open.log" 2>&1 & running=$!
  for _ in $(seq 90); do sleep 1; grep -a -q "someone is standing in it" "$work/open.log" && break; kill -0 $running 2>/dev/null || break; done
  sleep 3; alive=; kill -9 $running 2>/dev/null && alive=1; wait $running 2>/dev/null || true
  # What it says when something it wants wasn't packed, or our own code asks for something wrong. A material that isn't ready for what wears it is only a warning, and gets drawn in Unreal's gray. It doesn't know a graphics card that's only software, and that's no fault of ours.
  wrong=$(grep -a -E "Fatal error|Ensure condition failed|missing usage flag|Default Material will be used|Log(Streaming|UObjectGlobals|Place|Walk|Material|Linker): Error" "$work/open.log" | grep -v EGpuVendorId | cut -c1-300 | sort -u | head -12 || true)
  if [ -z "$alive" ] || [ -n "$wrong" ] || ! grep -a -q "someone is standing in it" "$work/open.log"; then echo "$wrong"; tail -3 "$work/open.log"; echo "the packed game didn't open as it should"; exit 1; fi
  # Whoever stands in it knows whose house they're looking at. That takes the walls' own triangles, which a packed game could have left out.
  if ! grep -a -m1 -o -E "look: [a-z]+:.+" "$work/open.log"; then echo "whoever stands in the packed game doesn't know what they're looking at"; exit 1; fi
  echo "$now" > "$work/opened"; rm -rf "${game:?}/Saved/StagedBuilds" "${game:?}/Saved/Cooked"   # over a gigabyte
fi
echo "The packed game opens, and there's somewhere to stand"
