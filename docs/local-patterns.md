# Local patterns

A pattern language belongs to a place. Alexander's patterns are where this one started,
and Eastside Commons is in Norfolk, Virginia, so some of its patterns should come from
Norfolk.

These five come from **Ghent**, five miles from the site. They're lettered (G1 to G5)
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
| Trees on a block (108 blocks with eight or more identified, in the [city's tree inventory](https://data.norfolk.gov/d/cmvv-agyb)) | the commonest kind is 40% of them, among six kinds (medians); on 38 blocks one kind is more than half |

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

There are ten panels in three runs: 4.3 hectares, 11% of the site. The first run is on the
line the light rail comes in on. P64 puts a pond, marsh and bald cypress down eight of them.

**Then three of them swell.** Ghent's parks are about 100 feet across, and Alexander's P60
Accessible Green asks for more: "Build one open public green within three minutes' walk,
about 750 feet, of every house and workplace", "at least 150 feet across, and at least
60,000 square feet in area." So three pairs of panels are joined and widen to 50 m in the
middle, easing out and back so the street beside them bends. 86% of the houses are now
within 750 feet of the middle of a green, and 96% within 750 feet of its edge. Before this,
none were, and P60 scored 0. It scores 0.86 now.

**Why three.** A fourth would reach only three or four houses more in every hundred, and it
would take the ground of about another block.

**Ours, not Ghent's.** Which way the runs go, how many there are, and which ones swell.
Ghent's follow filled creeks and streetcar boulevards.

## G5. A tree for its place

**The problem.** P171 Tree Places says to plant trees "according to their nature" and names no
species, so ours had none. A plan with no species can't say what the birds will eat, what November
looks like, or whether a tree will stand in ground as wet as this.

**Therefore:** give each street, and the ring round each square, a kind of its own for half its
trees, and mix the rest. The next street gets another kind. Plant only natives on
[Norfolk's own list](https://norfolk.gov/DocumentCenter/View/77572/Plant-List). Along streets and
near water, plant only what stands wet ground.

| Where | What |
|---|---|
| Streets | Willow oak, swamp white oak, hackberry, blackgum, river birch, bald cypress |
| Round a square | Redbud, holly, dogwood, sweetbay, hornbeam, serviceberry |
| The one spreading tree in a square | Live oak |
| Groves on open ground | Loblolly pine, southern red oak, holly, persimmon, redcedar, southern magnolia |
| Within 14 m of water | River birch, sweetbay, blackgum, loblolly pine |
| In the shallows | Bald cypress |

The plan's 2,167 trees come out as 18 kinds. The most common, bald cypress, is 9% of them, and oaks
together are 18%, so one pest or disease can't take most of the canopy.

**Ours, not Ghent's.** Half, where Ghent's median is 40%, so that an avenue reads as one. Which kinds go
in which place. Two trees the city plants a lot of are left out on purpose. Crape myrtle comes from Asia
and is already 39,728 of the city's 92,039 trees. Water oak is its most common tree after that, and
with it in the mix oaks went over a fifth.

**Not checked.** The sizes are still P171's, not what each kind grows to. Nobody has tested the soil.

## Walking streets and a chain of squares

**The problem.** The blocks had gaps between them, usually about 20 m wide, that the plan
never named. The streets it did draw ran through the houses.

**Therefore:** fill the site with blocks, each one a ring of houses round a court, and make
every gap a street. The blocks are about 70 m across, and inside the site the houses start
10 m apart across a street. About half the street length is for walking only, paved in stone
from wall to wall. The rest has a 20-foot roadway in grass pavers, for the few wheels that
need one. Along the walking streets runs a chain of 22 small squares, so a walk goes street,
square, street. Each square is one floor from wall to wall, level with the street, with no
curb between them.

The size and spacing of the squares were checked against El Born, measured on
OpenStreetMap (© OpenStreetMap contributors, ODbL, read 2026-12-22):

| | El Born, 18 squares | Here, 22 squares |
|---|---|---|
| Area (median) | 641 m² | 394 m² |
| Short side (median) | 24 m | 18.4 m |
| Long side (median) | 41.5 m | 32.8 m |
| Nearest other square (median) | 73 m | 73 m |

They're narrower than El Born's because P61 says a square should be "never more than 70
feet across" its short way. We used his 60.

## Streets that bend, and open in the middle

**The problem.** Every street ran straight at one width. P121 Path Shape: "Make a bulge in the
middle of a public path, and make the ends narrower, so that the path forms an enclosure which
is a place to stay, not just a place to pass through."

**Therefore,** two things, from two places.

*The plan bends, like El Born's.* We measured how far a street strays from a straight line over
any 150 m of it:

| | Median | Upper quarter |
|---|---|---|
| El Born | 3.5 m | 5.6 m or more |
| The Gothic Quarter | 1.6 m | 3.6 m or more |
| Gràcia, laid out as a grid | 0.6 m | 1.0 m or more |

So one long wave runs through the whole plan, eight meters to each side every 300 m. By the same
measure it makes a straight street stray 5.7 m at the median: one of El Born's curvier streets,
not its typical one. It moves the ground, not the buildings one by one, so neighbors still
share their wall. It fades out toward the edge of the site, which has
a shape of its own.

*Walking streets open in the middle, like Alexander's.* The fronts on each side step back a
house at a time, most in the middle and not at all at the corners. 22 streets are now at least
a fifth wider in the middle than at their ends, typically 16 m against 11. El Born's streets
don't do this: they're no wider in the middle than at the ends. The houses keep their depth, so
the extra width comes out of the courts behind, and a block with no court to spare keeps its
fronts where they were.

**Against Alexander, still.** He asks this of every path. Here 28% open into something, a wider
middle or a square, so P121 scores 0.28, up from 0.21. The rest are short, or have a park or
the edge of the site on one side.

**Ours.** How much a street opens. He gives no figure for it here.

**Not checked.** Fire access. The streets leave 20 feet clear, the width the International
Fire Code asks for. Nobody has asked Norfolk's fire marshal.

## The street itself, after El Born's

**The problem.** The shop fronts had awnings, signs, planters and tables, and stood on one flat
brown sheet. Barcelona gave us the shape of the streets. What's underfoot and on the walls was
still missing.

**What we looked at.** Twenty photographs of twelve streets and squares in El Born, from
Wikimedia Commons, all openly licensed. Most are from 2010 and 2011, a few from 2017 to 2024.
This is reading by eye, from a small set. Then two counts to check it against: the city's own
inventory of its benches and bollards (Open Data BCN, CC BY 4.0), and OpenStreetMap for the
length and paving of the walking lanes (© OpenStreetMap contributors, ODbL).

| | Read by eye | Counted |
|---|---|---|
| Floor | Stone slabs in rows across the lane, wall to wall, no curb | 68% of El Born's lane length is mapped as paving stones, 10% asphalt, 5% setts, and 16% isn't recorded |
| Water | The middle is the low line, with iron grates and covers along it | |
| Light | Iron lanterns on brackets, about as high as the first balcony. Posts only in squares and on the Passeig del Born | |
| Doors | A worn stone at the sill | |
| Seats | In the squares | 44 benches: 27 in squares, 3 in lanes |
| Posts | A few across the mouth of a lane, or a row down one side | 1,116 bollards, 552 of them in lanes. A third of those stand within 12 m of a street with cars |
| Trees | In the squares, or one big pot where a lane widens. None in the narrow lanes | |

**Therefore,** in the walk (`public/sparrow/streetfloor.js`):

- **Walking streets** are stone slabs in rows across the way you walk, wall to wall. The low
  line runs down the middle with a grate every 16 m.
- **Squares** have smaller stones, laid along their longest walls. The seats are here, and two
  lamp posts where they fit.
- **Lanterns** hang on the walls of the walking streets, on one side and then the other. One goes
  up only where there's a real wall with no window, door or porch in its way.
- **Every door** at the ground has a stone in front of it, level with the street.
- **Iron posts** stand across a walking street only where it meets one that wheels use, 1.4 to
  1.5 m apart on a 10 m street: room for a wheelchair, not for a car.
- **The slots** in the stone lids and the grates are half an inch, the most a small wheel can cross.
- **Green streets** are P51's: grass over the whole street, with stones set into it, and
  [a smooth path](#the-smooth-path) down the middle.
- **Beds** run beside the green streets, in the two metres of rough grass between the lane and
  whatever is next to it, and along blank walls. The walk
  plants 393 of them beside the lanes, 2.5 km (1.6 miles) in all, and 56 at walls: about 6,600
  plants. They're nine kinds native to [southeast Virginia](https://www.plantvirginianatives.org/native-plants-for-southeast-virginia):
  inkberry, wax myrtle, sweetspire, sweet pepperbush, winterberry, beautyberry, switchgrass, little
  bluestem and Christmas fern. Each bed has two kinds, chosen by whether it gets sun. Nothing is
  planted in the lane, on the way to a door, in front of a shop window, or round a trunk.

**Ours.** The size and color of every stone, and the spacing of the lanterns, grates and posts.
We read the photographs for what's there, not for measurements.

**The birds** are for company, and no score counts them. They're nineteen of the kinds
[Dawn Chorus](https://jason-edelman.org/dawn-chorus/) lists for Norfolk: the ones that live here all
year, and three that come for the winter. Each is where it would be. White-throated sparrows are at the
foot of the beds, waxwings in the winterberries, goldfinches on the switchgrass, a kingfisher in a
tree over the pond, house sparrows by the benches and the shop doors. How many of each there are is
ours. You can be any of them, and the ones of your own kind answer when you sing.

**Where we differ from El Born.** Half its bollards stand along its lanes, holding cars to one
side. Ours stand only at the mouths, because cars aren't let in.

**Not worked out.** The streets are drawn flat. Their low line is a stone channel now, with a
lid of long stones and a slot down it, sized in "Where the rain goes". A fire engine
has to get past the posts, so some must lift out or fold down. That's another question for the
fire marshal.

## Nobody parks a car here

The whole neighborhood is car free (Jason, December 2026). Nobody who lives, works or shops here
has a place to keep a car in it. The plan already draws no parking. This makes that a rule, not
something the pipeline just hasn't got to.

**Alexander** allows some: P22 caps parking at 9 percent of the land in any area. **Ours** is none.

**What still comes in on wheels.** Buses and deliveries use the wide streets. The green streets'
grass roadway is for whatever has to reach a door: fire engines, ambulances, a moving van. Small
electric carts could use [the smooth path](#the-smooth-path) on them, at walking pace.

**What it asks for.** The homes are the easy part. Most of the people at the 16,100 desks would live
somewhere else, and about 4,500 of them would arrive in the busiest hour. Our estimate, at 40 open
places on a bus:

| | Desks that could fill |
|---|---|
| The four bus routes as they run now, 15 buses arriving an hour | about 1 in 5 |
| The same four routes every ten minutes, 48 an hour | about half |
| Those buses, plus a two-car train every ten minutes | nearly all |

So the ten-minute buses come with the first homes and shops, and most of the offices wait for the
train. HRT's study of that line has been paused since August 2023.

**If you can't walk far.** Accessible transit is the plan's answer (Jason, December 2026). About 7% of
Norfolk's people have serious trouble walking or climbing stairs
([Census Bureau, 2020-24](https://www.census.gov/programs-surveys/acs/microdata.html)), which would be
about 600 people here. The buses and the train do most of the work, since a wheelchair can ride them.
For the rest, a small accessible van that comes the same day. HRT's paratransit
[has to be booked the day before](https://gohrt.com/paratransit/faqs/). Two vans running 18 hours a day
would cost about $1.1 million a year at what HRT's paratransit costs an hour, or about $275 a household.

We measured the plan against that, from every building's walls to where a van could stop:

| | |
|---|---|
| Homes within 200 feet of a street a van can use | 81% |
| The farthest | about 470 feet |
| Homes that open only onto a green street | 24% |
| Homes on the ground floor | none |

So three things in the plan have to change before this works. The first is drawn.

1. **[A smooth path](#the-smooth-path) down every green street**, and a level way from it to the doors.
   Drawn, December 2026.
2. **A lift to the homes.** They're all upstairs, over shops and workshops, and a building with four or
   more homes needs a step-free way to at least one floor of them. Neighbors could share one. Or some
   ground-floor workshops, not shops, could be homes: Amsterdam's
   [GWL Terrein](https://itdp.org/wp-content/uploads/2025/04/2011_ITDP_Europes-New-Low-Carbon-Communities_EnglishSmall.pdf)
   keeps many of its ground-floor homes for older and disabled people, with ramps.
3. **A few parking spaces at the edge.** For some people their own van is their mobility aid. Fair
   housing law makes landlords bend a rule when someone's disability requires it, and
   [its own example](https://www.ecfr.gov/current/title-24/section-100.204) is a parking space. That's
   our reading, not a lawyer's.

**Not worked out.** How the rule is written down (Culdesac, in Tempe, puts it in the lease), and how
the streets next door are kept from filling with parked cars. Others own parts of the site, with
parking of their own, and this plan can't decide that for them.

## The smooth path

A smooth stone path runs down the middle of every green street, 3.5 miles of it, and joins the
walking streets, which are stone already. So one piece of level ground reaches every street in the
neighborhood.

It started as the way in for a wheelchair, but it helps anyone with wheels or tired feet: a stroller,
a suitcase, someone delivering a sofa, [a shop on wheels](#shops-on-wheels). "Accessibility has compounding positive
effects on walkability" (Jason, December 2026). There's a name for this, the
[curb-cut effect](https://ssir.org/articles/entry/the_curb_cut_effect). Curb ramps were cut for
wheelchairs, and then nearly everybody used them.

| | Drawn | Why |
|---|---|---|
| The path | 6 feet wide | Two wheelchairs can pass, which takes [5 feet](https://www.access-board.gov/ada/chapter/ch04/). A golf cart, [about 4 feet wide](https://www.clubcar.com/en-us/personal/golf-carts/onward-2-passenger/specifications), fits with a foot to spare on each side |
| Grass left on each side | 7 feet | |
| The way to a door | 4 feet wide, no step | The [rule for sidewalks](https://www.access-board.gov/prowag/technical.html) |
| Slots and grates in the stone streets | half an inch | The [same rule](https://www.access-board.gov/prowag/technical.html): any wider and a small wheel can drop in |

It doesn't change [the rain](../tools/vibe-render/rain.py). That model already counted the green
streets as if they were paved from edge to edge.

**The doors.** 2,808 doors open at the ground.

| | Doors |
|---|---|
| Open straight onto stone | 1,812 |
| Get a way to the path or a stone street | 857 |
| Still don't have one | 139 |

Of the 139, 75 open onto a wall less than four feet away, 48 onto ground with nothing smooth nearby,
and 16 have a gallery's post standing in the way. The 75 are a fault in the plan, not in the path.

**Electric carts.** The walk has five small electric carts on the green streets. Some have a low deck a
wheelchair can roll onto, and some carry parcels. They go at walking pace, pull over onto the grass for
people and stop at doors. The streets are for playing in first, so a cart is a guest.

A real golf cart on a public street here would need the city's say. Virginia lets them only on
[streets the city has picked](https://law.lis.virginia.gov/vacode/title46.2/chapter8/section46.2-916.2/),
[posted at 25 mph or less](https://law.lis.virginia.gov/vacode/title46.2/chapter8/section46.2-916.3/),
with a licensed driver, and lights after dark. We haven't checked whether Norfolk has picked any.
Peachtree City, Georgia, has [more than 100 miles of paths](https://www.peachtree-city.org/286/Multi-Use-Paths)
that people share with carts.

**Not worked out.** The soft strip along the walls sits about a foot lower than the street, so in the
model each way crosses it like a small bridge. A real one would need the strip raised or an edge to
stop a wheel. The carts don't fit comfortably between the iron posts, so they stay off the stone
streets. And nobody has priced the path.

**Ours.** The color and size of the slabs, the look and number of the carts, and how many people in
the walk have a trolley or a stroller. About 2 in 100 use a wheelchair, close to the 1.7% of US adults
who use a wheelchair or a scooter ([National Household Travel Survey, 2017](https://nhts.ornl.gov/)).

## Shops on wheels

Small shops that roll. They sell in one square for a while, then someone pushes them down
[the smooth path](#the-smooth-path) to the next. "That gives us maximum retail flexibility" (Jason,
December 2026). A cart is the smallest shop there is, and it can go where the people are that day.

**Alexander** has food stands in P93: "Concentrate food stands where cars and paths meet -- either
portable stands or small huts, or built into the fronts of buildings, half-open to the street." **Ours**
sell more than food, and stand where the walking streets meet, because there are no cars.

The walk has ten carts, or six on a phone, in eight trades: coffee, flowers, hot peanuts, books, bread,
repairs, soup and fruit. Each is 4 feet wide and 7 feet long, the largest pushcart Norfolk allows. The
counter faces the square, and someone in a wheelchair can come right up to it.

**Is there room?** We counted how many could stand on the 22 squares at once, on bare stone, with 20 feet
down the middle of each street left open for a fire engine.

| Kept clear | Carts at once |
|---|---|
| 20 feet from every door and every other cart, as in [Norfolk's vendor rules](https://www.norfolk.gov/DocumentCenter/View/1524) | about 60, and at least one on every square |
| 10 feet from every door, wall and other cart, as drawn | about 135 |

So the walk's spacing is closer than Norfolk's. Those rules are dated 2015 and may have changed. The
city's [vendor page](https://www.norfolk.gov/2259/Food-Truck-Vendor-Program) says there are no sidewalk
spots for new pushcarts right now, but that one can sell on private property if the owner agrees. So it matters
who owns the squares.

**The next step up.** Portland, Oregon, [studied its food carts in 2008](https://www.pdxgreenloop.org/wp-content/uploads/2020/12/usp_food_cartology.pdf).
Just over half of the owners planned to move into a storefront. The study found one that had done it, with several
more on the way. Money was the biggest worry. It was also hard to find a storefront of the right size at the
right time.

A cart is 28 square feet. Our numbers assume 900 for a shopfront, at about $24,300 a year in rent. The rooms in between
are the starter shops, below: a typical one is about 210 square feet, or $5,800 a year at the same rent per foot, though
small rooms usually cost more per foot.

**Not worked out.** Norfolk has food carts work out of a [shared licensed kitchen](https://www.norfolk.gov/2259/Food-Truck-Vendor-Program),
and the plan doesn't have one. It needs somewhere to keep carts overnight, and more trash cans: too few was the main harm the
Portland study found. Someone also has to decide who gets which spot.

**Ours.** The trades, the look, how many there are, how long they stay and where they stop.

## Inside the shops

In the walk, come up to a shopfront and it opens: go in at the door, tap the window, or use the menu's "Go inside".

**The plan's.** Where the front and its door are, how wide it is, and how deep the building goes behind it. We measured all
1,601 fronts. The typical one has a rectangle of about 910 square feet behind it, which is close to the 900 our money numbers
assume for a shop. That's before anything is taken out for stairs, lifts or bins.

**The floor doesn't add up to 1,601 shops of 900 square feet.** Behind a corner, two fronts often look onto the same floor.
Counted once, there are about 1.2 million square feet behind all the fronts. Our money numbers charge rent on 1.44 million, so
they count too much shop rent. We haven't corrected them yet.

**Starter shops.** 198 fronts have another wall of the building less than 14 feet behind them. We first wrote that this was too
close for a shop to work. It's too close for a big one. 116 of them have at least 150 square feet, the size of room a cart
owner might move up to, so they open as starter shops, one counter deep:

| | Smallest | Typical | Largest |
|---|---|---|---|
| Floor behind the front | 150 sq ft | 210 sq ft | 420 sq ft |
| Rent, at the $27 a square foot our numbers use | $340 a month | $480 a month | $950 a month |

Where two of them share a corner, only one could trade, so that's about 104 shops at once. Nobody has priced rooms
this small here. The other 82 fronts stay shut. Most likely each would be one shop with the front next door.

**Ours.** The rooms: 1,519 of them, up to 30 feet deep, laid out by trade, with the shelves, the counter, the goods, the lamps and
the people. A bigger shop would also have a back room, and the door for it is there. 150 square feet as the least a shop can use is
our guess too.

The rooms aren't in the model file. The walk builds the nearest one as you come up to it (`public/sparrow/roomplan.js`,
`public/sparrow/rooms.js`), so they add nothing to the download but the code.

## Framed in wood

The buildings are framed in wood (Jason, December 2026), the same way a standard
American five-over-one is. Virginia's code
([Tables 504.3 and 504.4](https://up.codes/viewer/virginia/ibc-2021/chapter/5/general-building-heights-and-areas))
allows it at these heights, with sprinklers:

| Floors | Buildings | How |
|---|---|---|
| 3 or 4 | 307 | Wood from the ground up |
| 5 | 38 | Wood from the ground up, with outside walls that don't burn |
| 6 | 260 | Five floors of wood [over a concrete first floor](https://www.woodworks.org/resources/code-path-and-requirements-for-podium-projects/) |
| 8 and 9 | 2 | Heavy timber, or concrete |

It matters for the climate: a concrete frame would add roughly 8 to 20 tons of carbon dioxide a home.
The brick is a skin over the frame, so nothing drawn changes.

**Not worked out.** The roofs hold three inches of rain and 95 of them are gardens, which is a lot of
weight for wood. An engineer has to size that. How fire is stopped between neighbors who share a wall
is a question for the fire marshal.

## Porches where they fit

A house gets a porch if it can be six feet deep (P167: "less than six feet deep are hardly
ever used"), if 20 feet stay clear in front of it, and if it looks south or onto a park or a
square. On a walking street the ground floor stays clear for the shops. So 335 of 607
houses have one, 55%, against Ghent's 46%, and 136 have one at the ground. It was 61% before
the streets bent: where a bend narrows one, two facing porches no longer fit.

P119 Arcades and P166 Gallery Surround want them on every building, and drop from 0.49 to 0.22.

## What it does to the plan

Both columns are scored by the same detectors, today's. "Before" is the plan as it stood
without any local pattern.

| | Before | Now |
|---|---|---|
| Blocks | 39 | 50 |
| Buildings | 39 | 607 |
| Floor area | 441,700 m² | 754,300 m² (+71%) |
| Homes, about, by the page's sums | 2,400 | 3,900 |
| People, about | 5,500 | 8,900 |
| Desks, about | 9,400 | 16,100 |
| Shop fronts | 740 | 1,601 |
| Shops the homes and desks could keep open, about | 410 | 680 |
| Sales the rest need from outside the site, a year | $80M | $220M |
| Cost to build | $1.8B | $3.1B |
| Ponds, streams and marsh | 3.1 ha | 0.9 ha |
| Typical stories | 6 | 6 inside, 4 at the edge |
| P61 Small Public Squares | 0.36 | 1.00 |
| P118 Roof Garden | 0.05 | 0.78 |
| P95 Building Complex | 0.64 | 0.90 |
| P59 Quiet Backs | 0.67 | 1.00 |
| P52 Network of Paths and Cars | 0.32 | 0.64 |
| P107 Wings of Light | 0.15 | 0.53 |
| P102 Family of Entrances | 0.60 | 1.00 |
| P112 Entrance Transition | 0.44 | 0.97 |
| P122 Building Fronts | 0.97 | 0.74 |
| P165 Opening to the Street | 0.95 | 0.72 |
| P41 Work Community | 1.00 | 0.73 |
| P49 Looped Local Roads | 1.00 | 0.80 |
| P121 Path Shape | 1.00 | 0.28 |
| P60 Accessible Green | 0.95 | 0.86 |
| P117 Sheltering Roof, P162 North Face | 0.95 | 0 |

**The shops are maxed out on purpose.** Every ground floor that can hold a shop has one.
The people upstairs and the desks could keep about 680 of the 1,601 open. The other 920 or so
need about $220M a year from people who come here from somewhere else, four times
what downtown's Granby sub-district sold in FY2023.

**The wetland is what the houses cost.** Most of the old plan's ponds stood on the ground
the new blocks fill. What's left is a pond down each of eight parks, under a third of the
wet ground there was. It isn't enough on its own: see "Where the rain goes".

**Why P165 fell.** The old score counted overlapping glass twice. No window crosses a door
or another window now, and 0.72 is what's really open.

## Where the rain goes
`tools/vibe-render/rain.py` runs NOAA's storms over the plan on every deploy, on the ground the
2024 laser survey measured. The long read shows the results (`read.html#rain`). In short, for a
ten-year storm with a fifth more rain, let out no faster than a meadow would:

- **The ponds and marsh alone hold a fifth of it.** They have room for 2,700 of the 13,700 cubic
  metres that would be left standing.
- **No block has to move.** Every piece of ground reaches a green within 360 m, along the streets.
- **G4's greens have to sit low.** Each needs to hold a foot of water, low enough that the
  streets can drain into it.
- **Hard channels carry the rain, not swales.** Norfolk's design manual discourages soaking rain
  into the ground, "due to the presence of a high ground water table and poor soils", and a swale
  the groundwater has come up into is already full. Stone channels a foot deep need less fall than
  grass (2 in 1,000 against 3), and the soil dug from each green raises the lowest streets around
  it. So the floors sit 1.2 to 2.5 feet below today's ground. With swales it would be 2.4 to 4.3.
- **G3's flat roofs have a job.** Three inches of rain held behind the cornice and let out over a
  day, on three quarters of each roof, takes nearly half the load off the greens.
- **Together, 99% fits.** The two smallest catchments' greens, D and E, run 3% to 7% over.

**In the model.** `tools/vibe-render/greens.py` draws each green below the street beside it, by
the depth `rain.py` works out (1.5 to 2.4 feet): a level edge, a bank at one in four, stone
channels in from the street, a stone path down at one in twenty (any steeper and federal rules want handrails), and culverts where a stream
passes under a street. The tram's track and platform cross on level ground, and the channels go
under them. Drawn that way the greens hold 10,800 cubic metres, against the 10,400 `rain.py`
counts on. The slopes and sizes of the edge, bank and path are ours. The streets
stay flat, so the soil that raises some of them is counted but not drawn.

**What could break it.** How high the water table comes matters most. With it a foot down, the
greens hold about half of that storm; two feet down, 94%. Nobody has published a boring. Nor do
we know how the 49 closed courts drain, or what the city's pipes can take. The channels are also
flat enough to need sweeping.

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
  the middle of it, and so does a street whose walls stand a fifth farther apart in the middle
  than at the ends. It used to look only at the street's own line.
- **P60** scores what the pattern asks: the share of buildings within 750 feet of a real green.
  It used to give half the marks for the share of all open spaces that are big greens, so every
  private court counted against it, and it measured width with a north-south box. A green now
  has to be 150 feet across on the ground, for 60,000 square feet of it. This raised both
  plans: under the old rule the plan before scored 0.50 and this one would score about 0.43.
- **P122** takes a walking street's own paving as the street, now that streets change width.
- **P51** doesn't ask for grass on a street no wheels use. The beds beside the green streets are drawn in the walk only,
  so no score counts them.

## Seen in Ghent, not built yet

- **A few steps up.** Ghent's houses stand 0.8 m off the sidewalk (median). It gives the
  front room privacy, and it's a sensible height in a city that floods. It's also a
  barrier: whatever we build needs a way in without steps.
- **Trees along the streets.** Ghent's residential streets have about 4 big trees per 100 m,
  with crowns about 10 m across. A crown that size doesn't fit a 10 m street, so ours stand in
  the squares, parks and courts, and along the edge.
