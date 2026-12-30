# Street Smarts in Unreal

The walks, in Unreal. Started 2026-12-30 with Ghent. The web walks stay as they are.

**The game doesn't know any place.** It's a player: it reads a folder of tiles while it runs, stands them up, and watches for new ones. So a change to the plan needs no Unreal build, and nobody
edits anything in Unreal. The plan stays the one source.

    the plan (data/ghent, tools/ghent/build.py)
      -> tools/place.mjs: 120 m squares, drawn by the web walk's own code (public/sparrow/buildings.js), each named for what's in it
      -> the running game: reads the list, rebuilds only the squares whose names changed

| | |
|---|---|
| `tools/pack.mjs` | the tile format, and how a list of buildings becomes one. No Node in it, so a page can run it |
| `tools/land.mjs` | ground, water and trees, from the site's `model.glb` |
| `tools/place.mjs OUT [SITE]` | writes a place, only what changed |
| `tools/truth.mjs OUT.json [SITE]` | an answer key: 600 touches worked out without Unreal, for the test |
| `Source/StreetSmarts/PlacePack` | reads a tile, on any thread, and refuses a broken one |
| `Source/StreetSmarts/StreetPlace` | stands tiles up, and knows whose wall you touched |
| `Source/StreetSmarts/StreetGameMode` | sun, ground, someone to walk as. Its header lists the switches (`-Place`, `-Watch`, `-At`, `-Pictures`) |
| `Content/Python/make.py` | makes the two materials and the empty level. The assets themselves aren't kept here |

`Plugins/Expertise` holds two pieces copied unchanged from our own private library, tests and all: someone to walk as (Visitor), and the real sun for a place, date and hour (Daylight). Change them there first, then copy
them here again.

## Running it

It needs Unreal 5.9, and the web walk's Ghent built first (`tools/ghent/build.py`), because the ground and trees come from it. Use full paths. On Linux, with `UE` as the engine's folder and `HERE` as this one:

    $UE/Engine/Build/BatchFiles/Linux/Build.sh StreetSmartsEditor Linux Development -project=$HERE/StreetSmarts.uproject
    $UE/Engine/Binaries/Linux/UnrealEditor-Cmd $HERE/StreetSmarts.uproject -unattended -ExecutePythonScript=$HERE/Content/Python/make.py     # once: the materials and the level
    node $HERE/tools/place.mjs /somewhere/place
    $UE/Engine/Binaries/Linux/UnrealEditor $HERE/StreetSmarts.uproject -game -Place=/somewhere/place -Watch

With `-Watch`, run `place.mjs` again after a change to the plan and the game picks it up. WASD and the mouse to walk, Shift to hurry, Q and E to turn the day.

The tests need an answer key as well as the place:

    node $HERE/tools/truth.mjs /somewhere/truth.json
    $UE/Engine/Binaries/Linux/UnrealEditor-Cmd $HERE/StreetSmarts.uproject -unattended -nullrhi -Place=/somewhere/place -Truth=/somewhere/truth.json -ExecCmds="Automation RunTests StreetSmarts+Expertise; Quit"

The repo's own checks don't cover this folder, because they have no Unreal. After a change to `public/sparrow/buildings.js`, run these by hand.

## Not here yet

It hasn't been run in a browser. The trees are plain far-off shapes, not the crowns the web walk grows. There are no birds, no people, and nothing to read when you touch a house.

## Measured, 2026-12-30, on a 4-core cloud machine with no graphics card

- All of Ghent (1,882 buildings, the ground, 7,193 trees; 727 tiles) stands in 0.6 s and is solid by 1.7 s.
- 600 touches on 476 buildings: all within 0.01 cm of the answer key, all given to the right building.
- One building painted, from saving the plan to solid in the running game: 26 s. The plan's own build is 24.7 of them (65 to 89 before `tools/ghent/remember.py`, and the web walk waits for it too), cutting the tile 1.0, Unreal 0.2.

Not measured: anything in a browser, and a change that moves a building's outline (the plan's walking step runs again then).

## Things that cost time to find out

- A mesh made while the game runs can only be made solid if its owner has a world, so the meshes belong to the actor.
- Unreal's triangles stop you from one side only. `bDoubleSidedGeometry` makes them stop you from both.
- Registering a component makes it solid on the spot, on the game thread. Give it the `NoCollision` profile first (by name: the switch alone is forgotten), cook on other threads, then turn it on.
- A made-up test world has `bEnableTraceCollision` on, which hides that saving.
- Until a new square is solid, the old one stays solid and unseen. Otherwise you'd fall through a roof someone was repainting.
- Sunlight in real lux needs `ExtendDefaultLuminanceRange`, or everything is white.
