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
| `../public/place/cut.js` | a site into tiles, only what changed. `pack.js` is the tile format, `land.js` the ground and water, `trees.js` the trees, `people.js` and `birds.js` whoever is about |
| `../public/place/page.js` | the browser's half: cuts, hands over what's near the start first, and with `?watch` looks for a new plan every second |
| `../public/place/words.js` | what there is to read about whatever you look at, and the card and prompt it comes in |
| `tools/place.mjs OUT [SITE]` | the desktop's half: writes a place to a folder, all of it at once |
| `tools/truth.mjs OUT.json [SITE]` | an answer key: 900 touches, on walls, roofs and crowns, worked out without Unreal, for the test |
| `Source/StreetSmarts/PlacePack` | reads a tile, on any thread, and refuses a broken one |
| `Source/StreetSmarts/PlaceGiven` | where a page leaves tiles for the game, and the few lines of JavaScript it's called by |
| `Source/StreetSmarts/StreetPlace` | stands tiles up, and knows whose wall, or whose tree, you touched |
| `Source/StreetSmarts/StreetLife`, `StreetBirds` | where every person and bird is at this moment, and draws the ones near you |
| `Source/StreetSmarts/StreetVisitor` | someone to walk as, who knows what they're looking at and standing on, and can touch it |
| `Source/StreetSmarts/StreetGameMode` | sun, ground, someone to walk as. Its header lists the switches (`-Place`, `-Watch`, `-At`, `-Pictures`) |
| `Content/Python/make.py` | makes the four materials and the empty level. The assets themselves aren't kept here |
| `test.sh` | compiles, makes the assets, runs every test, then packs the game and opens it |
| `web/build.sh OUT`, `web/serve.mjs OUT/Wasm` | builds the game for a browser, and tries it on this computer |

`Plugins/Expertise` holds two pieces copied unchanged from our own private library, tests and all: someone to walk as (Visitor), and the real sun for a place, date and hour (Daylight). Change them there first, then copy
them here again.

## Running it

It needs Unreal 5.9, and the web walk's Ghent built first (`tools/ghent/build.py`), because the ground and trees come from it. On Linux, not as root:

    UE_ROOT=/path/to/UnrealEngine unreal/test.sh

That copies the project to `.cache/unreal` (or `WORK`), compiles it, makes the materials and the level, cuts Ghent, and runs the tests. `node scripts/test.mjs` runs the same thing as part of everything, so after a
change in here, or to `public/sparrow/buildings.js`, that's the way (Tests, in the repo's README). Then, to walk around, with full paths:

    $UE_ROOT/Engine/Binaries/Linux/UnrealEditor $WORK/StreetSmarts/StreetSmarts.uproject -game -Place=$WORK/place -Watch

With `-Watch`, run `tools/place.mjs $WORK/place` again after a change to the plan and the game picks it up. WASD and the mouse to walk, Shift to hurry, E to
touch, and the wheel, or the comma and the full stop, to turn the day. The words need a page, so here a touch is only a line in the log (`-LogCmds="LogVisitor Verbose"`).

## In a browser

    UE_ROOT=... WASM_EMSDK_ROOT=... unreal/web/build.sh OUT     # an Unreal built from source, with its Wasm platform
    node unreal/web/serve.mjs OUT/Wasm                          # then open the address it prints

The place isn't in the build. `serve.mjs` puts two lines into the game's page on its way out, and they load `public/place/page.js`, which cuts the plan and hands it over. Change the plan
(`tools/ghent/build.py`) with the page open on `?watch`, and the street changes around you. How long each step took is in the browser's console, and in `window.streetSmarts`.

Nobody waits for all of it. The land comes first, with the buildings within 150 m of where the walk starts, and once those are solid you're let in. The rest arrives while you walk, outward from the
start, as much at a time as the game can stand up without a jolt. It says after each step how long that took, and how long a picture takes.

What somebody downloads before they can walk is mostly Unreal, not the place. Unreal packs things a game never uses, because its own classes mention them: a 10 MB sky full of clouds, import tools, the editor's
icons. `Config/DefaultGame.ini` and `Config/DefaultPakFileRules.ini` leave those out, a line for each, so any of them can come back.

**It has run in a real browser,** on 2026-12-30, as a guest inside another project's already compiled web engine, so `web/build.sh` itself hasn't been run as it's written. Software drawing, 4 cores, no
graphics card. Not tried: a graphics card, a phone, a slow connection.

| from opening the page | all of Ghent at once | what's near first |
|---|---|---|
| somewhere to stand | not measured | 13 to 14 s |
| ready for a click | 19.5 s | 16 to 17.5 s |
| all of it solid | 18.5 s | 27 to 35 s |
| a changed plan, from saved to standing | 3.8 s | 2.1 to 4.1 s |
| the game's download | 61.9 MB | 40.4 MB |

One run before, three after. Holding W walks. The other keys and the mouse were tried a day later (see The words).

**With the trees, 2026-12-31.** The same browser on the same kind of machine, but it was slower that day, so #80 ran again beside it, two runs each in a 960 by 540 window. Somewhere to stand: 11 and 13 s (10.6 and 11.5 without the trees).
Ready for a click: 14 and 17 (13 and 15). All of it solid: 28 and 33 (19 and 28). Once it's all there, a picture takes 4.1 and 4.3 s (1.8 and 3.1), and the long one after the last step 12 and 7 (5 and 6). So in software the trees cost a
lot to draw. On our own desktop build, also in software, the leaves are only about a tenth of a picture, so we don't know what a graphics card will say. The leaves have their colors, and they sway.

The place is another 19 MB as `serve.mjs` sends it, or about 5.4 zipped, as a real site would. The program is 26.7 of the 40.4, and that was squeezed lightly, to save time. Squeezed fully it's 15.7, so the game would be
about 29 MB. That's a sum, not a measurement.

All of it gets solid later because every step waits for a picture, and one takes 1 to 3.5 s there. With steps of a fixed 8 MB it took 35 to 71 s, in 18 steps. Going by the game's pace it's 5 or 6. The price is one long picture just after the
last step, 4 to 6 s there. And a changed plan took 1.0 to 2.6 s with the fixed steps. We don't know why that got slower: a change goes over in one step either way.

In the first run sunlit ground was nearly white. Browsers get Unreal's simpler renderer, which never paints the sky itself, so nothing lit the shade and the camera opened up too far. `Daylight` brings a sky dome now. With
the same renderer on a desktop, the sky is within 4% of the full renderer's, and the street looks the same in both. A second browser run, the same day, showed lit shade and
ground that's bright but no longer white.

## The trees

They're the web walk's own, grown by the same code (`../public/sparrow/grove.js`) from the same survey: 7,193 of them, and for 4,173 the laser saw where each clump of leaves is. A 120 m square of trees is four things.
Trunks are solid, and drawn from within 500 m. Limbs are only drawn, and only from within 300 m. Crowns are never drawn: they're there so a touch knows whose leaves it met, and you can walk through them. And the leaves are one spray, standing in
135,838 places, each its own green or gold. It comes in three levels: 355 triangles up close, 47 from about 25 m, and 8 from about 100 m. A tree square's name comes from what its trees grow from, so painting a house doesn't grow a single tree again.

The web walk draws whole clumps beyond 36 m. Here it's sprays at every distance, so the crowns look fuller. They cast real shadows, light comes through the leaves, and they move in the web walk's breeze. Twigs are left out: there are
201,465 of them, and they'd weigh more than the rest of the trees.

## The words

Look at a house and a prompt offers to read it. E opens a card, E again reads on or puts it away, and it goes by itself once you've walked 25 m off. Step onto a street and it says its name. Everything within 40 m can be asked, which reaches the
houses across a wide street: houses, trees, streets, water, bridges and bus stops, 9,214 names in Ghent, and a test asks about every one.

The game has none of these words. It says what's in front of whoever is walking, by the plan's name for it, only when that changes (`PlaceGiven::Met`). The page looks the name up in the model it has already read and writes the answer with the web
walk's own `../public/sparrow/answers.js`. So there's one place to change a word, and with `?watch` a card you're reading changes with the plan.

E used to turn the day here. In the web walks it touches, so now it does here too.

**The words have run in a real browser,** on 2026-12-31: Chrome without a window, software drawing. The dot and the prompt are there right after the click, E opens a card and closes it, W and the mouse work with one up, the comma and the full stop turn the day, and the
words are drawn over the game when only it fills the screen. Not tried: a graphics card, a phone, a pad, clicking the prompt, reading on through a long card, and walking off from one. Going full screen turned the view to the sky there, perhaps only
because that browser has no real mouse. The list of keys along the top is `KeyHint` in `Config/DefaultEngine.ini`, and a test holds it to the keys the game uses.

If the game's canvas has the whole screen, the words are still drawn over it, but a browser lets nobody click them there. With keys that's no matter. A phone would need the whole page full screen, and not just the game.

## The people

About 4,900 of them on Ghent's sidewalks, 60 or so within a block of where you start. **They aren't data.** Who they are, how many and where they go is ours, as in the web walk, and they're made from its shapes and its palettes
(`../public/sparrow/person.js`). Most walk up and down a stretch of sidewalk, alone, side by side or in single file where it's narrow. A few stand and talk outside a cafe, taking turns.

Nobody is simulated. The page writes down each party's stretch, pace and rests, and the game works out from the clock where that puts them now. So everybody is somewhere all the time, nobody has to be brought in or taken away where you can't
see it, and only the ones within 160 m cost anything. All of them are copies of one shape. Eight numbers go with each copy (four colors, how far through a step, how much of a step, which way the head is turned, how much they say with their hands)
and `MA_Alive` bends the legs and arms from those, on the graphics card.

They keep to the paving, out of the trees and out of the road, except to cross it. Somebody who's resting looks at you when you come up. You can walk through them.

Not here: benches and people sitting on them, wheelchairs and strollers, all of which the web walk has. About one pair of feet in 200 is more than 10 cm off the ground, where a house's own steps or porch reach over the sidewalk.

## The birds

868 birds of 17 kinds in Ghent, about as many round you as in the web walk, by its own rules for where each kind belongs (`../public/sparrow/birds.js`). Which kinds live here is from its list; how many and where is ours. They're life size, because
here you're a person. The web walk's are 1.3 times that, because there you're a bird.

At rest they go by the clock, like the people: they look about, hop and scratch, run and stop, hitch up a trunk, dive. Come too close and the whole flock goes: within 2.5 m if you stand still, 4 if you walk, 7 if you run. Each flock knows up to
four places. It picks one well away from you, goes round the houses if there's a clear way and over the roofs if there isn't, and stays there. A flock with nowhere else to go isn't put here at all.

Not here: their songs, being one of them, and the red-winged blackbirds, because nobody draws cattails here.

## Not here yet

Street markings, lamps, hedges and benches. The assessor's photos and Street View links the web walk shows for a house, and its log of patterns met.

## Measured, 2026-12-30, on a 4-core cloud machine with no graphics card

- All of Ghent (1,882 buildings, the ground, 7,193 trees; 566 tiles) stands in 0.5 to 0.7 s and is solid by 1.4 s. (With the trees, 2026-12-31.)
- 900 touches on 771 buildings and trees: all within 0.01 cm of the answer key, all given to the right one.
- One building painted, from saving the plan to solid in the running game: 26 s. The plan's own build is 24.7 of them (65 to 89 before `tools/ghent/remember.py`, and the web walk waits for it too), cutting the tile 1.0, Unreal 0.2.

- In Chromium, without Unreal: enough to stand in is cut and ready to hand over within 1.5 to 1.7 s, and all of Ghent within 5.4 to 6.6 (180 MB, in about 60 steps, 993 tiles; before the people and birds 3.5 s, and before the trees 2.3).
  One changed square: 0.1 s. (2026-12-31.)
- Where every person and bird near you is: 0.10 ms a picture to work out, 0.27 at most, with up to 498 of them drawn. How long the drawing takes isn't measured. (2026-12-31.)

Not measured: a change that moves a building's outline (the plan's walking step runs again then).

## Things that cost time to find out

- The editor forgives a lot. The first time we opened a packed game it stopped at once: we'd taken out a font's `.uasset`, and the packing had said nothing. After that it showed three more faults the editor never had, so
  `test.sh` packs the game for this computer and stands in it, whenever something in `unreal/` that goes into it has changed.
- Leaving a folder out of the packing (`DirectoriesToNeverCook`) stops the packing with an error if anything that's still packed points into it. The log names both ends. Leave the one that points out as well.
- In the editor, `InitResources` thinks a mesh made by hand has lost its settings. It guesses which material each part wears (by the part's place in the list) and how far off each level of detail takes over. Our leaves came out in
  the walls' material, which became Unreal's gray stand-in, and always at their coarsest. `StreetPlace` puts both back. A packed game doesn't do it.
- A mesh made while the game runs can only be made solid if its owner has a world, so the meshes belong to the actor.
- `UInstancedStaticMeshComponent` knows which copies have moved. Tell it to mark its render state as well and the whole crowd is made again, every picture.
- `tools/place.mjs` used to have a list of the files that draw a place, kept by hand, and it had fallen behind: a change to a bird didn't draw anything again. Now it's whatever `cut.js` asks for, however deep.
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
