#!/bin/bash
# Build the walk for a browser. The place isn't in it: the page brings that (public/place/page.js), so this only runs again when the game itself changes.
# It needs more than test.sh does: an Unreal 5.9 built from source with its Wasm platform (UE_ROOT), and the Emscripten that goes with it (WASM_EMSDK_ROOT).
# The first run compiles all of Unreal for the web, trimmed to what a browser can use: hours, and a lot of disk. After that it's only our own code, the link and the packing.
# Usage: web/build.sh OUT      then: node web/serve.mjs OUT/Wasm, and open the address it prints
# QUICK=1 links in much less time. The download comes out about the same size. Whether it runs slower hasn't been measured.
set -euo pipefail
out=${1:?usage: web/build.sh OUT}; mkdir -p "$out"; out=$(cd "$out" && pwd)
: "${WASM_EMSDK_ROOT:?set WASM_EMSDK_ROOT to the Emscripten this Unreal wants}"
here=$(cd "$(dirname "$0")/.." && pwd); . "$here/ready.sh"

echo "== compile for the web"
"$engine/Build/BatchFiles/Linux/Build.sh" StreetSmarts Wasm Shipping "-project=$game/StreetSmarts.uproject" ${QUICK:+-WasmLinkOpt=-O1} ${UBT_ARGS:-}
echo "== pack"
"$engine/Build/BatchFiles/RunUAT.sh" BuildCookRun "-project=$game/StreetSmarts.uproject" -platform=Wasm -clientconfig=Shipping -skipbuild -map=/Game/Street \
  -cook -stage -pak -iostore -package -archive "-archivedirectory=$out" -unattended -utf8output -nop4 "-AdditionalCookerOptions=${UE_DDC:+${UE_DDC%%=*}=\"${UE_DDC#*=}\"} -unattended -nosplash -nosound -nullrhi"
[ -f "$out/Wasm/index.html" ] || { echo "There's no page in $out/Wasm. What there is:"; find "$out" -maxdepth 2; exit 1; }
du -sh "$out/Wasm"
