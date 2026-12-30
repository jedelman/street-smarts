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
| `../public/place/page.js` | the browser's half: cuts, hands over what's near the start first, and with `?watch` looks for a new plan every second |
| `tools/place.mjs OUT [SITE]` | the desktop's half: writes a place to a folder, all of it at once |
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

Nobody waits for all of it. The land comes first, with the buildings within 150 m of where the walk starts, and once those are solid you're let in. The rest arrives while you walk, about 8 MB of tiles
at a time, outward from the start.

What somebody downloads before they can walk is mostly Unreal, not the place. Unreal packs things a game never uses, because its own classes mention them: a 10 MB sky full of clouds, import tools, the editor's
icons. `Config/DefaultGame.ini` and `Config/DefaultPakFileRules.ini` leave those out, a line for each, so any of them can come back.

**It has run in a real browser,** on 2026-12-30, as a guest inside another project's already compiled web engine, so `web/build.sh` itself hasn't been run as it's written. Software drawing, 4 cores, no
graphics card: it opened in 20 to 22 s, about 76 MB came down on the first visit, and a changed plan was on the street 3.6 s after it was saved. Not tried: a graphics card, a phone, a slow connection.
That was with the whole place handed over at once, and before anything was left out of the download. The change since then hasn't been timed in a browser yet.

In the first run sunlit ground was nearly white. Browsers get Unreal's simpler renderer, which never paints the sky itself, so nothing lit the shade and the camera opened up too far. `Daylight` brings a sky dome now. With
the same renderer on a desktop, the sky is within 4% of the full renderer's, and the street looks the same in both. A second browser run, the same day, showed lit shade and
ground that's bright but no longer white.

## Not here yet

The trees are plain far-off shapes, not the crowns the web walk grows. There are no birds, no people, and nothing to read when you touch a house.

## Measured, 2026-12-30, on a 4-core cloud machine with no graphics card

- All of Ghent (1,882 buildings, the ground, 7,193 trees; 727 tiles) stands in 0.6 s and is solid by 1.7 s.
- 600 touches on 476 buildings: all within 0.01 cm of the answer key, all given to the right building.
- One building painted, from saving the plan to solid in the running game: 26 s. The plan's own build is 24.7 of them (65 to 89 before `tools/ghent/remember.py`, and the web walk waits for it too), cutting the tile 1.0, Unreal 0.2.

- In Chromium, without Unreal: enough to stand in is cut and ready to hand over within 1.5 s, and all of Ghent within 3 (151 MB, in about 20 steps). One changed square: 0.1 s.

Not measured: a change that moves a building's outline (the plan's walking step runs again then).

## Things that cost time to find out

- Leaving a folder out of the packing (`DirectoriesToNeverCook`) stops the packing with an error if anything that's still packed points into it. The log names both ends. Leave the one that points out as well.
- A mesh made while the game runs can only be made solid if its owner has a world, so the meshes belong to the actor.
- Unreal's triangles stop you from one side only. `bDoubleSidedGeometry` makes them stop you from both.
- Registering a component makes it solid on the spot, on the game thread. Give it the `NoCollision` profile first (by name: the switch alone is forgotten), cook on other threads, then turn it on.
- A made-up test world has `bEnableTraceCollision` on, which hides that saving.
- Until a new square is solid, the old one stays solid and unseen. Otherwise you'd fall through a roof someone was repainting.
- The game holds its materials from the moment it starts, so a script can't take one apart to remake it: Unreal stops on the spot. Make them where there are none.
- `-es31` draws with the renderer a browser gets, on a desktop. On Linux, Unreal 5.9 then stops on its own check as it reads the sky's light back, unless you add `-dpcvars=r.SkyLight.RealTimeReflectionCapture=0`
  (`Daylight` then looks at the sky again itself each time the sun moves). The web's graphics code asks for the right number of bytes, so it shouldn't happen there.
- That renderer needs a dome with a sky material on it, or the sky sends down no light. Unreal's warning about it is left out of finished builds. Epic's own dome has a 41 m radius and has to be scaled up 400
  times. At its own size there was still something sky-colored up there, at about an eighth of the brightness.
- One triangle kilometres long, under the street, showed through it in places, from 9 cm below. The plain land is cut into 120 m squares now.
- To compare the light in two renderers, don't compare pictures: the camera adjusts itself to each. `"meter"` in a `-Pictures` list reads the light in nits, before the camera.
- Sunlight in real lux needs `ExtendDefaultLuminanceRange`, or everything is white.
