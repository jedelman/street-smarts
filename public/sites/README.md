# Sites

street-smarts is one walk and as many ways of making a place as a project needs. Each place is a **site**, and
each site is a bundle: a page, a `site.json`, and the modules that render its own panels.

| Site | Page | Pipeline | Money |
|---|---|---|---|
| Eastside Commons (Military Circle) | `/` (`public/index.html`) | patterns: the Rust pipeline invents the plan; `tools/vibe-render` renders it | greenfield: who pays to build it (`eastside-commons/economics.js`) |
| Ghent Streets (the Ghent Neighborhood League's area) | `/ghent/` | adaptive reuse: `tools/ghent` surveys the City's GIS (`survey.py`), takes the buildings and plants as measured and read in jason-edelman.org's `ghent-streets/data/scripts/buildings` (`standing.py`), measures the ground's paving from the USGS LiDAR and USDA's summer photograph (`surfaces.py`), proposes which ground floors open and what they hold (`propose.py`), and builds the model (`build.py`) | reuse: what opening ground floors brings the city (`ghent-streets/money.js`, quoting Policy Brief No. 2) |
| Downtown, Unsprawled (downtown Norfolk, Ghent and the blocks round them, by 2100) | `/downtown/` | massing: `tools/downtown` surveys the City's GIS and OpenStreetMap's parks (`survey.py`), takes where Upcycle the Suburbs' Unsprawled model puts people (`squares.py` writes `data/downtown/squares.json` from the model's own code), takes the assessor's floor areas (`survey.py`), fills every block by adaptive reuse, the least-changing room first, up to four floors (`mass.py`), and builds the model in two eras, 2100 and today (`build.py`) | none yet |
| A carriage house (one room in Ghent, among its neighbors, on an August evening) | `/carriage-house/` | light: `tools/carriage-house` stands a finished room in its street (`street.mjs` takes the street from the Ghent walk, `street.py` sorts it), follows the light of a real evening's sky and the room's lamps round it (`light.py`), and paints what arrives onto the model (`paint.py`) | none |

The carriage house's `model.glb` and its two skies are committed, not built on deploy: following the light takes about twenty minutes, and the room itself isn't in this repo.

## The contract

**The model** (`.glb`) holds what belongs to places in the world, so any glTF viewer keeps it:
- geometry, packed one mesh per material (`tools/vibe-render/pack_glb.py`);
- the root node's `extras.streetSmarts`: every element (`group`, `kind`, `source`, `typology`, `floors`, `uses`,
  `area`), and the detail (walls, openings, shop fronts), trees and transit a pipeline adds;
- `facts`: the words attached to a place, by source id (`"parcel:<gpin>": { name, prompt, answer: [lines],
  arrival, photo, card, streetview, case }`), or a group's template (`"group:trees"`, filled from the element's
  fields: `{typology|fallback}`, `{floors?text with #}`). The walk shows whatever facts an element carries;
- waypoints as glTF camera nodes (`extras: { waypoint, source, title, look }`), so a tour's stops travel with the
  model and any glTF viewer can show them as viewpoints;
- shop rows a pipeline typed (`typology`, `business`): a `storefront` replaces the ground floor's openings, any
  other typology keeps the building's own doors and windows and lights them with the new use;
- `water` (Ghent): `{ version, level, rings }`, open water's outlines as glTF `[x, z, ...]` rings, so the walk's
  ground disc stays at the land's level and leaves the water open below it. Elements of kind `water` take the
  walk's water material; `bank` is the edge down to it; `bridge` decks cross it;
- an element's era (Downtown): an eighth field in its row, `"2100"` or `"2026"`, and no field where it stands in
  both. Every mesh holds one era (a pipeline keeps them apart by material); a tree may carry `era` too. The model
  may be packed without normals (`pack_glb.pack(..., normals=False)`): the walk computes them, flat, from each
  face's own vertices;
- `yards` (Ghent): one row per house front, `[front wall, door along, yard depth, lot from, lot to, form, first
  floor, floors, built, converted, gpin, two-tone, porch, steps]`: its porch, `[from, to, out, top, storeys]`, and its
  steps, `[along, out, width]`, as measured, or null. The walk lays the path from the steps to the sidewalk. In an
  archived build, whose rows stop at two-tone, the yard grammar (`public/sparrow/yards.js`) grows each front's porch,
  steps, walk, beds, edge and tree, with weights from `tools/ghent/yard-photos.md`.

**`site.json`** holds what the walk reads but isn't a place:
- `model`, and what's published beside it: `numbers` (a pipeline's measurements), `chorus`, `archive`;
- `buildings` (optional): the index of the buildings the walk streams, for a site whose model holds them only as plain
  masses. `{ tile_m, tiles: [{ file, box, els, bytes }] }`: each tile a square of the site, its `box` in survey metres
  (x0, y0, x1, y1), `els` the model's elements it draws. The walk (`public/sparrow/measured.js`) fetches tiles nearest
  first and ahead of where you're going, draws each in place of its masses, and gives it frames, railings and steps
  close up. A tile's file name carries its contents' hash, so it can be cached for good (`public/_headers`). A tile
  that won't load leaves its masses standing;
- `crowns` (optional): each tree's clumps of branches, one entry for each of the model's trees, in its order: a count,
  then for each clump five bytes, east and north of the trunk (signed) and up, in 0.2 m, and half its width and height,
  in 0.05 m. The walk grows each tree's trunk and limbs out to them (`public/sparrow/grove.js`, the same file as the
  Ghent Streets explorer's); a tree with none grows by its kind's habit. A site without `crowns` has round ones, unless
  it asks for grown ones;
- `trees` (optional): `"grown"` grows every tree by its kind's habit, for a site nobody has scanned because it isn't built.
  Archived iterations keep the round trees they were made with;
- `tours`: each a title, a note and stops. A stop is `{ "pattern": n }` (the nearest place that pattern made, for
  a generated plan whose elements change every render), `{ "element": "<source id>" }`, or
  `{ "waypoint": "<id>" }` (a waypoint the model carries: where to stand, what to look at), which may add a
  `note`, said after the waypoint's title, and an `era` to cross to on arrival. One tour starts from
  the button; several open a list;
- `renderers`: `{ "<panel>": "<module>" }`. The walk imports the module the first time that panel opens and calls
  `render(el, { numbers, site, elements, flyTo, goToElement })` into `#<panel>-body`. A panel listed in `live`
  renders afresh each time it opens and when you touch something while it's open, and also gets `place` (the
  element last touched that has a card), `lot` (the parcel last touched) and `here` (where the sparrow stands, glTF
  x/z). A module may fetch its own data beside it: Ghent's "Day to day" (`everyday.js`) reads `everyday.json` (the
  walk network, places, rent and rates; `tools/ghent/everyday.py`, then `build.py`);
- `walkmask` (optional): where people walk, `{ url, cell, x0, y0, w, h }`: a raster of cells `cell` metres square
  from survey (x0, y0), rows south to north (the walk's z is -y), a bit a cell, high bit first, zlib-compressed.
  People route along it (`/sparrow/walkmask.js`: A* in a window round the trip, pulled straight) and each shop door
  gets a front walk to it; without one they walk straight. Ghent's is the sidewalks and corner crossings, from the
  parcels (`tools/ghent/build.py` `walk_mask`);
- `eras` (optional): `{ key, start, trees, detail, list: [{ id, label, note }] }`. The walk shows `start`'s
  elements and hides the others; `key` (and the page's `#era` button, if it has one) swaps to the next era and
  logs its `note`. Trees and the frontage detail show only in the eras named by `trees` and `detail`. Each era gets
  its own collider, so the sparrow lands on what's there;
- `surface`: panels that may offer themselves in context, most telling first. Each module may export
  `peek(ctx)`: the live context plus `touched` (the element just touched, `reason: "touch"`) or `reason: "near"`
  (checked as you go), returning `{ key, text, open? }` or null. The first to answer leads a small card and the rest
  follow as chips; tapping opens the panel. A touch always asks; a place you walk past offers itself once.

- `light` (optional): the skies behind a model whose light is painted on, `{ skies: { <hour>: file }, bottom, turn, sun, far,
  bird }`: a picture of the whole sky for each hour (north in its middle, `bottom` the height in degrees of its lowest row),
  how far the model's own south lies west of true south, where the sun is (bearing and height, degrees), how far off the
  ground starts and finishes going into the sky, and how brightly the bird is lit in each hour. The model says which hours
  it holds: `extras.streetSmarts.light`, `{ version, hours, ground }`, with each hour's finished colours in the vertex
  attributes `_LIGHT_0` and `_LIGHT_1`. `eras` with the same ids cross slowly from one to the other
  (`public/sparrow/bakedlight.js`);
- `birds` (optional): what the bird chooser says about the season, in place of "They all spend November in Norfolk."
- `room` (optional): for a site you go into, `{ box, doorstep, opening }`. Inside `box` (two corners, metres) the walk finds its
  way through the open air, round furniture and in at the doors (`public/sparrow/openair.js`), and the camera comes in
  close under a roof; `doorstep` is where it goes first on the way in or out; `opening` is where the first look is from.
- `rooms` (optional): `true` puts a room behind every shopfront with space for one. The front, its door and how deep the
  building goes are the model's; the furnishings are ours, laid out by trade (`public/sparrow/roomplan.js`). A front with
  less than 14 feet behind it gets a starter shop, one counter deep, if there are 150 square feet for one. The nearest
  room is built as you walk up and dropped as you leave (`public/sparrow/rooms.js`), and the wall is cut away at its panes
  and doorway (`seethrough.js`). The menu's "Go inside" and a tour's `views` then go to the nearest shops. Only for a plan:
  Ghent's shops belong to real people, and we don't make up what's in them.

**The page** holds the site's words: its intro, its panels' prose, its help. It names its bundle with
`<meta name="street-smarts-site" content="/sites/<id>/site.json">`, links `/sparrow/walk.css`, and loads
`/sparrow/main.js`. Prose stays in HTML so people can read, edit and check it.

Interactions are the walk's verbs (touch, follow, fly to, go inside); a site says which apply to what, and never
carries behaviour in the model.
