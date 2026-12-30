# Street Smarts in Unreal

The walks, in Unreal. Started 2026-12-30 with Ghent. The web walks stay as they are.

**The game doesn't know any place.** It's a player: it's given tiles while it runs, stands them up, and watches for new ones. So a change to the plan needs no Unreal build, and nobody
edits anything in Unreal. The plan stays the one source.

    the plan (data/ghent, tools/ghent/build.py)
      -> public/place/cut.js: 120 m squares, drawn by the web walk's own code (public/sparrow/buildings.js), each named for what's in it
      -> the running game: reads the list, rebuilds only the squares whose names changed

The same code cuts the tiles either way. On a desktop, `tools/place.mjs` writes them to a folder and the game watches it. In a browser there's no folder, so the page cuts them and hands them to the game.

| | |
|---|---|
| `../public/place/cut.js` | a site into tiles, only what changed. `pack.js` is the tile format, `land.js` the ground, water and trees |
| `../public/place/page.js` | the browser's half: cuts, hands over, and with `?watch` looks for a new plan every second |
| `tools/place.mjs OUT [SITE]` | the desktop's half: writes a place to a folder |
| `tools/truth.mjs OUT.json [SITE]` | an answer key: 600 touches worked out without Unreal, for the test |
| `Source/StreetSmarts/PlacePack` | reads a tile, on any thread, and refuses a broken one |
| `Source/StreetSmarts/PlaceGiven` | where a page leaves tiles for the game, and the few lines of JavaScript it's called by |
| `Source/StreetSmarts/StreetPlace` | stands tiles up, and knows whose wall you touched |
| `Source/StreetSmarts/StreetGameMode` | sun, ground, someone to walk as. Its header lists the switches (`-Place`, `-Watch`, `-At`, `-Pictures`) |
| `Content/Python/make.py` | makes the two materials and the empty level. The assets themselves aren't kept here |
| `test.sh` | compiles, makes the assets, runs every test |
| `web/build.sh OUT`, `web/serve.mjs OUT/Wasm` | builds the game for a browser, and tries it on this computer |

`Plugins/Expertise` holds two pieces copied unchanged from our own private library, tests and all: someone to walk as (Visitor), and the real sun for a place, date and hour (Daylight). Change them there first, then copy
them here again.

## Running it

It needs Unreal 5.9, and the web walk's Ghent built first (`tools/ghent/build.py`), because the ground and trees come from it. On Linux, not as root:

    UE_ROOT=/path/to/UnrealEngine unreal/test.sh

That copies the project to `.cache/unreal` (or `WORK`), compiles it, makes the materials and the level, cuts Ghent, and runs the tests. `node scripts/test.mjs` runs the same thing as part of everything, so after a
change in here, or to `public/sparrow/buildings.js`, that's the way (Tests, in the repo's README). Then, to walk around, with full paths:

    $UE_ROOT/Engine/Binaries/Linux/UnrealEditor $WORK/StreetSmarts/StreetSmarts.uproject -game -Place=$WORK/place -Watch

With `-Watch`, run `tools/place.mjs $WORK/place` again after a change to the plan and the game picks it up. WASD and the mouse to walk, Shift to hurry, Q and E to turn the day.

## In a browser

    UE_ROOT=... WASM_EMSDK_ROOT=... unreal/web/build.sh OUT     # an Unreal built from source, with its Wasm platform
    node unreal/web/serve.mjs OUT/Wasm                          # then open the address it prints

The place isn't in the build. `serve.mjs` puts two lines into the game's page on its way out, and they load `public/place/page.js`, which cuts the plan and hands it over. Change the plan
(`tools/ghent/build.py`) with the page open on `?watch`, and the street changes around you. How long each step took is in the browser's console, and in `window.streetSmarts`.

**It hasn't been built for a browser yet.** What has been tried without that: the page's half in real Chromium, against a stand-in for the game (`tools/place.test.mjs`), and the game's half in Unreal on Linux, with another
thread handing it Ghent the way a page does. The JavaScript between the two was compiled with Emscripten and handed a tile in Chromium, by hand, once. And one picture was taken with the simpler renderer that browsers get: paint, windows and railings are right,
and sunlit ground is too bright.

## Not here yet

The trees are plain far-off shapes, not the crowns the web walk grows. There are no birds, no people, and nothing to read when you touch a house.

## Measured, 2026-12-30, on a 4-core cloud machine with no graphics card

- All of Ghent (1,882 buildings, the ground, 7,193 trees; 727 tiles) stands in 0.6 s and is solid by 1.7 s.
- 600 touches on 476 buildings: all within 0.01 cm of the answer key, all given to the right building.
- One building painted, from saving the plan to solid in the running game: 26 s. The plan's own build is 24.7 of them (65 to 89 before `tools/ghent/remember.py`, and the web walk waits for it too), cutting the tile 1.0, Unreal 0.2.

- In Chromium, without Unreal: all of Ghent cut in 2.7 s and handed over in 0.1 (151 MB). One changed square: 0.15 s.

Not measured: the game in a browser, and a change that moves a building's outline (the plan's walking step runs again then).

## Things that cost time to find out

- A mesh made while the game runs can only be made solid if its owner has a world, so the meshes belong to the actor.
- Unreal's triangles stop you from one side only. `bDoubleSidedGeometry` makes them stop you from both.
- Registering a component makes it solid on the spot, on the game thread. Give it the `NoCollision` profile first (by name: the switch alone is forgotten), cook on other threads, then turn it on.
- A made-up test world has `bEnableTraceCollision` on, which hides that saving.
- Until a new square is solid, the old one stays solid and unseen. Otherwise you'd fall through a roof someone was repainting.
- The game holds its materials from the moment it starts, so a script can't take one apart to remake it: Unreal stops on the spot. Make them where there are none.
- `-es31` draws with the renderer a browser gets, on a desktop. On Linux, Unreal 5.9 then stops on its own check as it reads the sky's light back, unless you add `-dpcvars=r.SkyLight.RealTimeReflectionCapture=0`
  (which darkens the shade). The web's graphics code asks for the right number of bytes, so it shouldn't happen there.
- Sunlight in real lux needs `ExtendDefaultLuminanceRange`, or everything is white.
