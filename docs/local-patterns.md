# Local patterns

A pattern language belongs to a place. Alexander's patterns are where this one started,
and Eastside Commons is in Norfolk, Virginia, so some of its patterns should come from
Norfolk.

These four come from **Ghent**, five miles from the site. They're lettered (G1 to G4)
so nobody mistakes them for Alexander's. Two more things on this page aren't from Ghent:
the walking streets and squares, which learn from El Born in Barcelona.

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
| Long park panels (9, the assessor's "Norfolk Parks" class) | median 30 m wide, 65 to 155 m long; on 8 of the 9, houses line 56 to 90% of the length |
| House front to house front across a park | median 73.5 m |
| Tree crowns over the parks | median 36% of the ground, about 11 trees per 100 m of park |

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
house's upper floor, so every such roof is a garden. Four blocks in five have one. The
doors onto them aren't drawn, and whose garden each one is isn't decided.

To have the sloped roofs back, take G3 out of `pipeline.rs`. Most of the gardens go with it.

## G4. A long park with houses on both sides

**The problem.** Eastside's green sat in blobs in the middle of blocks. No house faced it
and no street passed it.

**Therefore:** lay the park out long and thin, as Ghent does, with a street down each side
and houses facing it from both. Reserve it before any block is cut. A panel 30 by 80 m has
160 m of house front on its long sides; a square of the same area has 98 m on two.

There are 13 panels in three runs: 3.3 hectares, 8% of the site. The first run is on the
line the light rail comes in on. P64 puts a pond, marsh and bald cypress down eight of them.

**Ours, not Ghent's.** Which way the runs go, and how many. Ghent's follow filled creeks and
streetcar boulevards.

**Against Alexander.** P60 Accessible Green wants greens "at least 150 feet across, and at
least 60,000 square feet in area". Ghent's are about 100 feet across, so P60 scores 0, down
from 0.50. A bigger green would score. It would also take the ground of a whole block.

## Walking streets and a chain of squares

**The problem.** The blocks had gaps between them, usually about 20 m wide, that the plan
never named. The streets it did draw ran through the houses.

**Therefore:** fill the site with blocks, each one a ring of houses round a court, and make
every gap a street. The blocks are about 70 m across, and inside the site the houses stand
10 m apart across a street. About half the street length is for walking only, paved in stone
from wall to wall. The rest has a 20-foot roadway in grass pavers, for the few wheels that
need one. Along the walking streets runs a chain of 24 small squares, so a walk goes street,
square, street. Each square is one floor from wall to wall, level with the street, with no
curb between them.

The size and spacing of the squares were checked against El Born, measured on
OpenStreetMap (© OpenStreetMap contributors, ODbL, read 2026-12-22):

| | El Born, 18 squares | Here, 24 squares |
|---|---|---|
| Area (median) | 641 m² | 438 m² |
| Short side (median) | 24 m | 18.3 m |
| Long side (median) | 41.5 m | 35.5 m |
| Nearest other square (median) | 73 m | 74 m |

They're narrower than El Born's because P61 says a square should be "never more than 70
feet across" its short way. We used his 60.

**Against Alexander.** P121 Path Shape wants a street to bulge in the middle, "a place to
stay, not just a place to pass through." About one street in five opens into a square. The
rest run straight, and P121 scores 0.21.

**Not checked.** Fire access. The streets leave 20 feet clear, the width the International
Fire Code asks for. Nobody has asked Norfolk's fire marshal.

## Porches where they fit

A house gets a porch if it can be six feet deep (P167: "less than six feet deep are hardly
ever used"), if 20 feet stay clear in front of it, and if it looks south or onto a park or a
square. On a walking street the ground floor stays clear for the shops. So 380 of 619
houses have one, 61%, against Ghent's 46%, and 156 have one at the ground.

P119 Arcades and P166 Gallery Surround want them on every building, and drop from 0.49 to 0.25.

## What it does to the plan

Both columns are scored by the same detectors, today's. "Before" is the plan as it stood
without any local pattern.

| | Before | Now |
|---|---|---|
| Blocks | 39 | 50 |
| Buildings | 39 | 619 |
| Floor area | 441,700 m² | 787,000 m² (+78%) |
| Homes, about, by the page's sums | 2,400 | 4,100 |
| People, about | 5,500 | 9,300 |
| Desks, about | 9,400 | 16,700 |
| Shop fronts | 740 | 1,615 |
| Shops the homes and desks could keep open, about | 410 | 710 |
| Sales the rest need from outside the site, a year | $80M | $210M |
| Cost to build | $1.8B | $3.3B |
| Ponds, streams and marsh | 3.1 ha | 0.6 ha |
| Typical stories | 6 | 6 inside, 4 at the edge |
| P61 Small Public Squares | 0.36 | 1.00 |
| P118 Roof Garden | 0.05 | 0.82 |
| P95 Building Complex | 0.64 | 0.90 |
| P59 Quiet Backs | 0.67 | 1.00 |
| P52 Network of Paths and Cars | 0.32 | 0.70 |
| P107 Wings of Light | 0.15 | 0.53 |
| P102 Family of Entrances | 0.60 | 1.00 |
| P112 Entrance Transition | 0.44 | 0.98 |
| P122 Building Fronts | 0.97 | 0.73 |
| P165 Opening to the Street | 0.95 | 0.74 |
| P41 Work Community | 1.00 | 0.82 |
| P121 Path Shape | 1.00 | 0.21 |
| P60 Accessible Green | 0.50 | 0 |
| P117 Sheltering Roof, P162 North Face | 0.95 | 0 |

**The shops are maxed out on purpose.** Every ground floor that can hold a shop has one.
The people upstairs and the desks could keep about 710 of the 1,615 open. The other 910 or so
need about $210M a year from people who come here from somewhere else, nearly four times
what downtown's Granby sub-district sold in FY2023.

**The wetland is what the houses cost.** Most of the old plan's ponds stood on the ground
the new blocks fill. What's left is a pond down each of eight parks, a fifth of the wet
ground there was. How much rain the site has to hold, and whether this is enough, isn't
modeled.

**Why P165 fell.** The old score counted overlapping glass twice. No window crosses a door
or another window now, and 0.74 is what's really open.

## Detectors that changed

Some detectors took "a building" to mean "a block". They were corrected to the text of
their pattern, and every plan was scored again with the corrected ones.

- **P122 Building Fronts** looks straight out from each wall for a street or an open
  square. It used to compare centers, which flatters big buildings.
- **P59 Quiet Backs** counts a court walled by its row: "protected from noise by walls and
  distance and buildings."
- **P118 Roof Garden** counts a block's joined roofs as one: "parts of almost every roof
  system."
- **P38, P41, P107, P110, P115, P159, P192** know a wall shared with a neighbor from an
  outside one, and a court shared by a row from a hole in one building.
- **P32, P33, P88, P89, P93** look for shops where the shop doors are. They used to put
  every shop at the middle of its block.
- **P41 and P120** measure to the edge of a square, not its center.
- **P61** scores the public squares, by their width the short way, as the pattern says. It
  used to count the courts inside blocks too, and took the square root of the area for a width.
- **P121** counts a square opening off the street as the bulge he asks for, anywhere along
  the middle of it.
- **P51** doesn't ask for grass on a street no wheels use.

## Seen in Ghent, not built yet

- **A few steps up.** Ghent's houses stand 0.8 m off the sidewalk (median). It gives the
  front room privacy, and it's a sensible height in a city that floods. It's also a
  barrier: whatever we build needs a way in without steps.
- **Trees along the streets.** Ghent's residential streets have about 4 big trees per 100 m,
  with crowns about 10 m across. A crown that size doesn't fit a 10 m street, so ours stand in
  the squares, parks and courts, and along the edge.
