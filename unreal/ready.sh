#!/bin/bash
# The start of test.sh and web/build.sh: copy the project to WORK, compile its editor there, and make its assets if make.py has changed. Source it with $here set to this folder.
# A copy, because Unreal won't run as root and writes into the project it opens. WORK is .cache/unreal unless you say, and it's kept, so what hasn't changed isn't built again.
# UE_ROOT is an Unreal 5.9. These are only for machines that need them: UBT_ARGS for Unreal's build tool, UE_DDC (one flag) for where it keeps its cache, UE_DRAW to draw off screen.
: "${UE_ROOT:?set UE_ROOT to an Unreal 5.9}"; engine=$UE_ROOT/Engine
work=${WORK:-$here/../.cache/unreal}; mkdir -p "$work"; work=$(cd "$work" && pwd); game=$work/StreetSmarts; mkdir -p "$game"

# Source that's gone from here is moved out of the copy, or it would still be compiled.
code() { (cd "$1" && find . -type f \( -path './Source/*' -o -path './Config/*' -o -path './Plugins/*' -o -path './Content/Python/*' -o -name '*.uproject' \) -not -path '*/Binaries/*' -not -path '*/Intermediate/*' | sort); }
code "$here" > "$work/files"
while read -r f; do cmp -s "$here/$f" "$game/$f" || { mkdir -p "$game/$(dirname "$f")"; cp "$here/$f" "$game/$f"; }; done < "$work/files"
code "$game" | comm -13 "$work/files" - | while read -r f; do mkdir -p "$work/gone"; mv "$game/$f" "$work/gone/"; done

echo "== compile"
"$engine/Build/BatchFiles/Linux/Build.sh" StreetSmartsEditor Linux Development "-project=$game/StreetSmarts.uproject" -NoDebugInfo ${UBT_ARGS:-}
editor=("$engine/Binaries/Linux/UnrealEditor-Cmd" "$game/StreetSmarts.uproject" -unattended -nosplash -nosound -stdout -FullStdOutLogOutput)
[ -z "${UE_DDC:-}" ] || editor+=("$UE_DDC")

if ! cmp -s "$game/Content/Python/make.py" "$work/made.py" || [ ! -f "$game/Content/Street.umap" ]; then
  echo "== make the assets"   # materials can't be made with -nullrhi, so this draws, off screen. make.py says why the old ones go first
  mkdir -p "$work/gone"; find "$game/Content" -maxdepth 1 -type f \( -name '*.uasset' -o -name '*.umap' \) -exec mv -f -t "$work/gone" {} +
  "${editor[@]}" ${UE_DRAW:--RenderOffscreen} "-ExecutePythonScript=$game/Content/Python/make.py" > "$work/make.log" 2>&1 || true
  if grep -a -E "LogPython.*Error|Failed to compile|error X[0-9]" "$work/make.log"; then exit 1; fi
  grep -a -q "made: .*MA_Alive.*MA_Leaf.*MA_Rails.*MA_Street.*Street" "$work/make.log" || { tail -40 "$work/make.log"; echo "make.py didn't finish"; exit 1; }
  cp "$game/Content/Python/make.py" "$work/made.py"
fi
