# Local patterns

A pattern language belongs to a place. Alexander's patterns are where this one started,
and Eastside Commons is in Norfolk, Virginia, so some of its patterns should come from
Norfolk.

These three come from **Ghent**, five miles from the site. They're lettered (G1, G2, G3)
so nobody mistakes them for Alexander's.

Every local pattern here says four things: what was measured, what it tells the plan to
do, which parts are our choice and not the evidence's, and where it argues with Alexander.

## What was measured

948 buildings in the Ghent Neighborhood League's area, garages left out. Footprints are
Norfolk's building outlines; heights and roof shapes are from the 2024 USGS laser survey;
stories, materials, colors, doors and porches were read off the city assessor's street
photos by Claude, one front at a time. 806 of the 869 homes have a front that could be
read.

"Homes" means houses and apartment buildings. Counts below say which group they're from.
Only totals are published here, never one address's reading.

| | Ghent |
|---|---|
| Fronts of homes with three or more stories (153 buildings of three or four) | median 15.9 m; the middle 80% run from 6.1 to 39.6 m |
| Homes under 200 m² of ground (570 read) | 534 have one or two stories, 36 have three, none has four |
| Doors along the front | one every 10.3 m on houses, 8.1 m on apartment buildings |
| Neighbors within 3 m (367 pairs) | 21% differ in stories; eaves differ by 1.0 m (median) |
| Walls of homes with three or more stories (123 fronts) | 99 brick, 16 painted brick, 7 stone or plain, 1 siding |
| Next-door walls | half the pairs share a material; 6% are close enough in color to pass for the same wall |
| Roof mostly flat (homes read) | one story: 1 of 61; two: 97 of 622; three: 87 of 105; four: 16 of 16 |
| Porches on homes with three or more stories | 56 of 123, and 38 of those are stacked two or more high |

## G1. A front of its own

**The problem.** Eastside's plan cut each block into about fourteen lots, then joined the
lots that touched, and what came out was one building: one roof, one height, walls up to
149 m long. Alexander saw it coming. Row houses, he says in P38, are "essential" at these
densities, "but typical row houses are dark inside, and stamped from an identical mould."

**Therefore:** keep connected buildings connected, and give each its own front, its own
door and its own height. Widths are drawn from Ghent's fronts. Height goes with width, so
a narrow house stands a story below its block. One house in a block may be the tall
exception, never the whole block.

**Ours, not Ghent's.** How high it goes. Ghent is mostly two stories, and Eastside is
planned at four at the edge and six inside. Ghent sets how height *varies*. The 15 m depth
of a house is P107's.

**With Alexander:** P38, P95, P96, P108, P110 all score the same or better.

## G2. Brick, no two alike

**The problem.** A long street in one material and one color reads as one building, however
many doors it has.

**Therefore:** mostly brick, some painted, now and then stone, in the colors Ghent's tall
homes have, and never the wall next door's.

**Ours, not Ghent's.** Which house gets which wall is chance. Ghent has a few neighbors
that match; this has none.

**With Alexander:** he has no pattern for this one. It answers the other half of P38's
sentence.

## G3. A flat roof behind a cornice

**The problem.** P117 slopes every roof. On a building of five or six stories nobody on the
street can see the slope, and from three stories up Ghent mostly didn't build one.

**Therefore:** from three stories up, make the roof flat and finish the front with a
cornice.

**Ours, not Ghent's.** The cornice's size. Ghent's are real, but nobody has measured them.

**Against Alexander, and we've left it that way.** P117 Sheltering Roof wants a roof you
can see, and P162 North Face wants it low to the north. Both score 0 on this plan, down
from 0.95. P116 Cascade of Roofs has nothing left to say. None of those detectors was
changed to soften it.

**What it buys** is P118 Roof Garden: "Place the roof gardens at various stories, and
always make it possible to walk directly out onto the roof garden from some lived-in part
of the building." A flat roof one story below the house next door is level with that
house's upper floor. So every such roof is now a garden: 41 of them, in 14 of the 39
blocks. The doors onto them aren't drawn, and whose garden each one is isn't decided.

To have the sloped roofs back, take G3 out of `pipeline.rs`. Most of the gardens go with it.

## What it does to the plan

Both columns are scored by the same detectors, today's.

| | Before | With G1 to G3 |
|---|---|---|
| Buildings | 39 | 277, in the same 39 blocks |
| Floor area | 441,700 m² | 378,600 m² (−14%) |
| Homes, about, by the page's sums | 2,400 | 2,200 |
| Desks, about | 9,400 | 8,100 |
| Shop fronts | 740 | 532 |
| Sales the shops need from outside the site, a year | $80M | $40M |
| Typical stories | 6 | 6 inside, 4 at the edge |
| P107 Wings of Light | 0.15 | 0.58 |
| P102 Family of Entrances | 0.60 | 1.00 |
| P112 Entrance Transition | 0.44 | 0.97 |
| P118 Roof Garden | 0.05 | 0.36 |
| P117 Sheltering Roof, P162 North Face | 0.95 | 0 |
| P122 Building Fronts | 0.97 | 0.55 |
| P41 Work Community | 1.00 | 0.76 |

**Why the floor area fell.** Two reasons, about half each. Houses cost 33,300 m²: narrow
ones stand a story lower, and a block's tall exception is now one house. The other
29,800 m² is a bug fixed. The plan was meant to step down to four stories at its edge and
never did, because the rings were measured to the site's one far corner and every block
landed inside them (`reach_frac` in P29).

**Why P122 fell.** It asks for walls right up to a street, path or square. Asked of 39
whole blocks, nearly all had one somewhere. Asked of each house, 55% do. Looking straight
out from the front door's wall, 200 of the 277 houses face a street or a square, some of
them set back from it; 46 face the park; and 31 face another block across a gap, usually
about 20 m, that the plan never gave a name. The gaps were there before. Now they show.

## Detectors that changed

Some detectors took "a building" to mean "a block". They were corrected to the text of
their pattern, and the old plan was scored again with the corrected ones. Only one of its
scores moved: P122, from 0.72 to 0.97.

- **P122 Building Fronts** looks straight out from each wall for a street or an open
  square. It used to compare centers, which flatters big buildings.
- **P59 Quiet Backs** counts a court walled by its row: "protected from noise by walls and
  distance and buildings."
- **P118 Roof Garden** counts a block's joined roofs as one: "parts of almost every roof
  system."
- **P38, P41, P107, P110, P115, P159, P192** know a wall shared with a neighbor from an
  outside one, and a court shared by a row from a hole in one building.

## Seen in Ghent, not built yet

- **A few steps up.** Ghent's houses stand 0.8 m off the sidewalk (median). It gives the
  front room privacy, and it's a sensible height in a city that floods. It's also a
  barrier: whatever we build needs a way in without steps.
- **Shops where people cross.** Eastside puts a shop on 170 of its 277 ground floors. In
  Ghent, 39 of 948 buildings are shops.
- **The gaps between blocks.** A third of the ground the plan calls "squares" is under
  buildings, and some gaps between blocks have no name at all. Those should become lanes,
  or close up.
