# The behavioral model: Ghent as a system

**Status:** proposal, not yet implemented. Draft of 2026-11-29, for Jason, after #55 (the first two changes to the
baseline) merged.
**Where it starts:** Graydon Avenue, and the stretch of Colley Avenue it walks to.

## 1. What it's for, in Jason's words

> A dynamical behavioral model. Every individual's daily routines modeled, embedded in the neighborhood; most
> importantly, tying financials to this model. This model allows us to model changes to the neighborhood as a system:
> what can we do with our everyday actions? What if we made this building a co-op? Is it better to invite businesses
> from elsewhere to open locations on Graydon (e.g. coffee shops) or start our own? How many coffee shops can the
> neighborhood really support?

> We can think of the behavioral model as a particle system for a fire. Tracing an individual path and making
> judgements about it is clearly hallucination. But using the overall picture to gut test and reason about the future
> of the neighborhood is transformative. The use I see is this: I show a video of Graydon, or Blow, or Stockley
> Gardens, transformed according to precise parameters; and rather than debating the parameters we can start from the
> gestalt. It's a radically different conversation.

> I think Graydon. We should also add car traffic because it has a huge effect, especially now.

> No, it's that we're in a walkable neighborhood and nobody walks because there's nothing to walk to.

> People mostly jog for exercise. They'll walk to Stella's on Colonial and 21st, and they'll walk to Colley, but it's
> not many.

> Colley is weird: there are a bunch of night out spots, but they're for specific people. It's the best walking
> street we have.... And still sees 6000-14000 cars per day. That might be our first Pedestrianization target.

> We just biked through Ghent on a sunday afternoon and found 4 walkers vs at least 100 cars, not counting people
> walking from their car to their house or parking and walking into a restaurant. My theory is that this car
> dependency is actually killing the neighborhood but everyone here moved from strip mall country so they can't even
> see it.

> When I walk here I read the architecture as being built for pedestrians. ... It's like having one person living in
> a mansion by themselves - the space is very nice but it's going to waste.

## 2. What it claims, and what it doesn't

- **It claims the crowd:** how many people are on a block at an hour, how many cars pass, how many seats are filled,
  a shop's visits and revenue as a range, whether a shop can last.
- **It doesn't claim any single person's path.** The people are synthetic. Each person's path is only how the picture
  gets drawn, never a finding. No panel, caption or test ever reasons from one agent.
- **It answers with a picture first:** a video of a place. The recipe (parameters, sources, which rules are ours) sits
  under it, one tap away.
- **It is an opinion in the chorus, not an oracle.** The README says "This is not a measurement tool… Anyone selling
  you a number is selling you a deck." A video persuades more than a number does, so the rules in §3 carry more
  weight here than anywhere else in the project.

## 3. Rules

1. **Today first.** The same machine renders today's Graydon, and it must pass the checks in §6 before it renders a
   change. People who know the street judge the picture by eye. If they say it isn't Graydon, it's wrong.
2. **The run shown is chosen by rule, never the prettiest one.** Every figure is a range across many seeded runs.
   The video is the run whose headline aggregate is the median, and the caption says so.
3. **The recipe travels with the picture.** Every video carries its parameters and their sources.
4. **Every behavior rule cites a source or says it's ours,** as the lane widths do now.
5. **No real individuals.** The people are invented, true to their census tracts in aggregate. We read no owner,
   reporter or requester fields. Norfolk's speed studies are cited by block, not by the house number they carry.

## 4. The machine

### 4.1 People

Households built from the Census's American Community Survey tables by tract: household size, ages, income, tenure,
vehicles and workers. The tables are fitted to individual Public Use Microdata Sample records for Norfolk's PUMA, so
each household is internally coherent. Households are placed in the survey's homes, lot by lot.
*Candidates, to check: what each table gives at tract level, and how far the League's tracts fall outside its
boundary.*

### 4.2 Days

- **Schedules:** activity sequences by age, work status and day of the week, from the American Time Use Survey.
  The survey is national, so this is a labelled assumption about Ghent.
- **Work:** where residents work and who comes into Ghent to work, from the Census's LODES origin-destination data
  (block level).
- **Where people go:** a choice among destinations by walking time on the walk graph and by what's there. The
  functional form is ours; its parameters are calibrated (§6).
- **Exercise is its own activity.** Jason: "People mostly jog for exercise." A run or a walk for exercise is a loop
  from home, not a trip to somewhere. Runners are on the street but spend nothing, and they're most of the people
  on foot in today's picture.
- **How they get there:** walking, driving, cycling or transit, by distance and the household's vehicles. Fitted to
  the tracts' commute mode shares (ACS), and to the National Household Travel Survey for trips other than to work.

### 4.3 Cars: the loop at the heart of it

Jason: "we're in a walkable neighborhood and nobody walks because there's nothing to walk to."

So the cars that matter most aren't the ones passing through. They are the neighbors' own, leaving for every errand.
That makes a loop:

- there's nothing to walk to;
- so each errand is a drive out of Ghent;
- so the spending leaves with it;
- so nothing near can last;
- so there's still nothing to walk to.

What "killing" means here (Jason, 2026-11-30): not decline by the market's measures, but waste. The streets, the
porches and the grid were built for people on foot, and they carry cars. The claim the model can test is that gap:
how much of daily life the place could hold within a walk, against how much it does. One measure of it is how much a
Ghent household drives in a week, against a household in the suburbs around it. If the two are close, Ghent delivers
suburban days in a walking neighborhood's buildings.

The proposal's ground floors are an attempt to turn this loop the other way: something to walk to, so errands go on
foot, so the spending stays, so the shops last. **The model's central question is whether, and where, the loop
turns:** how many places, how close, before an errand switches from the car to the foot and enough spending stays for
those places to survive. "How many coffee shops can the neighborhood support" is that question asked of one kind of
shop. The answer moves with the walking, and the walking moves with the answer.

- **The choice that drives it:** for each errand, walk to something near or drive to something farther. The odds fall
  with walking time and rise with what's there. *Source to read: Iacono, Krizek and El-Geneidy's distance-decay
  functions by mode and trip purpose (Minnesota, 2008). Until it's read, the curve is ours and swept as a range.*
- **Network:** the City's street centerlines, which the build already reads, with their class. Capacity comes from
  class and from #55's treatment of each street.
- **Demand:** residents' car trips come from §4.2: mostly the errands they leave Ghent for. Through traffic, the cars
  that cross Ghent without stopping, is what the counts carry beyond the modelled internal trips (our method,
  labelled). It matters on the collectors, much less on Graydon.
- **Routing:** hour by hour, each trip takes the quickest route given congestion.
- **What cars do to people:** traffic volume and speed on a block make it less attractive to walk along and to sit
  beside. Route and destination choice feel that, and so does the picture. *Source to read: Donald Appleyard,
  Livable Streets (1981), on street life under heavy, moderate and light traffic. Until it's read, the rule is ours.*
- **#55's streets:**
  - walking streets close to through traffic;
  - partial walking streets keep local access;
  - collectors and arterials become one-way, or give their parking to planting.

  The model says where the displaced traffic goes. Some of it reroutes. Some may not happen at all, which the
  literature calls traffic evaporation. *Source to read: Cairns, Atkins and Goodwin, "Disappearing traffic? The story
  so far" (2002).* Until it's read, the share that evaporates is a parameter swept from 0, never asserted.
- **A finding it must be free to make:** #55's maximal rule takes capacity off every street. The model may show it
  jamming Colley, Llewellyn or Princess Anne Road. That would be a result, not a bug, and it would go to Jason as one.

### 4.4 Money: the ledger

- **Households:** income (ACS); rent (tract medians, already in `everyday.json`); spending by category and income
  (the Consumer Expenditure Survey).
- **Businesses:**
  - which ones: today's places (Overture) and the proposal's ground floors;
  - revenue: visits × the average ticket;
  - costs: rent (`shoprents.json`), wages and cost of goods;
  - a break-even each must meet.
- **Where each dollar goes:** each kind of business has a profile:
  - local wages;
  - local suppliers;
  - the owner's profit, local or not;
  - franchise fees and head-office margin.

  The profiles are labelled assumptions, and the ledger computes what stays in the neighborhood from them. It
  doesn't quote anyone's multiplier. Who owns a building is a parameter and a lever, never a lookup.
- **Years:**
  - The ledger runs monthly.
  - A business below break-even for too long closes.
  - New ones open in empty ground floors at the metro's rates: Census Business Dynamics Statistics, already in
    `everyday.json`. Food service, for example, has an entry rate of 0.090 and an exit rate of 0.077 a year
    (2019–2023).
  - The closing threshold is calibrated to the exit rates.
- **Who pays** (a lever, and the first question anyone outside Ghent will ask). Jason (2026-11-30): "Ghent is a
  walkable island in the middle of a pretty fragmented, underinvested, segregated metro. It beats by the values around
  it being pushed down (cf: Arbitrary Lines, Segregation by Design). Because of that, only Ghent can afford to make
  these improvements!" #55's Money card has the city paying, which spreads one neighborhood's streets over every
  Norfolk taxpayer. The ledger should show at least two ways to pay:
  - the city's budget;
  - Ghent itself, through a service district, as Downtown Norfolk has done since 1999.

  For each, it shows what a Ghent household pays, and what everyone else in Norfolk pays.

  Jason (2026-11-30): "Ghent should pay its own way first because the City's first pushback will be on equity. But
  Ghent gets to prove the model with a special tax district ... and if it works other neighborhoods (East Beach!
  Freemason! Lambert's Point! Berkeley!) can do it their own way!"

  **The law** (read on LIS, 2026-11-30):
  - § 15.2-2400: a district is created by ordinance after a public hearing.
  - § 15.2-2403(1): its powers include "beautification and landscaping" and sidewalks. Street construction needs a
    "petition of over 50 percent of the property owners who own not less than 50 percent of the property to be
    served".
  - § 15.2-2403(2) separately allows transportation improvements to existing roads. How the two fit is a question for
    a lawyer.
  - § 15.2-2403(3) lets the district acquire real estate (the courtyards).
  - § 15.2-2403(6): the levy is spent only in the district, and "a locality creating a service district may contribute
    from its general fund any amount of funds it deems appropriate".
  - § 15.2-2403(7) lets it accept contributions from any source.

  **The precedent:** Downtown's district was ordained in 1999 and renewed in 2009, 2014, 2019 and 2026 (Downtown
  Norfolk Council). Norfolk's FY2026 budget ordinance appropriates its taxes to the Council under § 15.2-2400. Its rate
  isn't read yet.

  **The arithmetic** (ours, from the FY26 assessments in the build): the League's 960 taxable lots are assessed at
  $792M, so a levy of 1 cent per $100 raises about $79,000 a year. Paying #55's $31M–$57M over 20 to 30 years at 4%
  (our assumption) takes 23 to 53 cents per $100 on top of the city's own rate: about $1,100 to $2,600 a year on a
  $500,000 house. The lots the League's tax-exempt owners hold (the medical campus, churches, the City's own) are
  assessed at $2.6B, three-quarters of the area's value, and pay no levy.

  **The levers this gives:**
  - phasing (one street first);
  - crediting the city's avoided repaving;
  - a city match, which the statute allows;
  - contributions from the tax-exempt owners;
  - grants.

  The same rate raises less where values are lower, so the match is what makes "their own way" possible in Lambert's
  Point or Berkley.
- **A co-op:** a building's own finances. Acquisition at the City's FY26 assessment (already in the build) is a
  labelled proxy for price; the financing terms are parameters. It compares today's rents with the co-op's carrying
  cost and shows the equity that stays local. What owning changes about people's behavior is the weakest evidence in
  this whole design: it starts as a parameter at zero.

### 4.5 Graydon, first

- **In #55:** Graydon Avenue is four pieces of walking street and three of partial walking street. Three courtyard
  passages open onto it: to Westover Avenue, to Hampton Boulevard and to W Princess Anne Road.
- **Today's cars** (Norfolk's speed studies, June 2023; read 2026-11-29):

  | Block | Vehicles a day | 85th-percentile speed |
  |---|---|---|
  | Manteo to Colley (two counts) | about 330 and 346 | 23–24 mph |
  | Hampton to Colley | about 451 | 25.7 mph |

  The limit is 25 mph. If a tenth of the day's traffic comes in its busiest hour (our assumption), that's a car
  every minute or two. Volumes this low look like the neighbors' own comings and goings rather than through traffic.
  That is our reading of them, not something the counts tell us.
- **Where people walk to now** (Jason): Stella's, at Colonial Avenue and W 21st Street, and Colley Avenue, "but it's
  not many." On the walk graph at the bundle's 3 miles an hour (our pace), from points every 20 m along Graydon:

  | To | Nearest | Median | Farthest |
  |---|---|---|---|
  | Stella's corner (Colonial and W 21st) | 9 min | 13 min | 21 min |
  | The nearest point of Colley | 0 min | 4 min | 11 min |

  Colley is a four-minute walk from the middle of Graydon, and still few walk there. So distance isn't what stops
  them: it's what Colley offers, what the walk there is like (Colley carries 6,100–14,000 cars a day), or both. The
  model has to reproduce that, and has to say which of those it's leaning on.

  Jason, on what Colley offers: "a bunch of night out spots, but they're for specific people. It's the best walking
  street we have." So Colley is for evenings out, for some, and not for errands. That fits the loop in §4.3: the
  everyday errands that would put neighbors on foot have nowhere near to go.
- **Around it** (VDOT, daily volumes; the service dates them 2022-01-01):

  | Street | Vehicles a day |
  |---|---|
  | Colley Avenue | 6,100–14,000 by segment |
  | Llewellyn Avenue | 6,000–12,000 |
  | Princess Anne Road W | 5,100–11,000 |
  | Olney Road | 1,400–9,000 |
  | Colonial Avenue | 2,100–5,800 |
  | Mowbray Arch | 440 |

### 4.6 Colley without cars: the first lever

Jason: "That might be our first Pedestrianization target."

- **What #55 does with Colley:** it doesn't make it a walking street. #55's rule keeps collectors and arterials open to
  cars. Colley's 18 undivided pieces go one-way, keeping one travel lane. Its divided stretch (each carriageway coded
  "divided oneway" by the City) is left as it is (Jason, 2026-11-29: "Leave them alone"). Closing Colley to cars is a
  step past #55, so it's tested here as a lever, not added to #55.
- **What it carries** (VDOT): 11,000–14,000 cars a day from Brambleton Avenue to W 21st Street, and 6,100 from 21st to
  27th Street. That's 13 to 40 times what Graydon's counted blocks carry.
- **Where they'd go is the car layer's first real job.** Some would reroute onto parallel streets, some onto Graydon
  and the other streets that cross Colley, and some trips might not happen at all (evaporation, §4.3, swept from 0).
  If closing Colley sends its cars down the residential streets, the model has to show that.
- **Fire access isn't the obstacle:** every street #55 remakes keeps 20 ft clear and paved for fire engines (IFC 2021
  §503.2.1), and a walking Colley would too.
- **Colley separates the two causes better than Graydon can.** It has the walking street and the places already; what
  it lacks is quiet and an offer for errands. So it gets its own two-by-two:

  |  | Today's offer | An everyday offer too |
  |---|---|---|
  | **With cars** | today | shops only |
  | **Without cars** | quiet only | both |

  Each cell is shot twice: a Saturday morning (errands) and a Friday evening (its night-out spots). If "quiet only"
  fills Friday evening and leaves Saturday morning empty, closing the street helps the places Colley already has and
  does little for everyday walking. That's a finding worth having before anyone asks the City for a closure.
- **The night-out spots' customers:** if many of them drive in from outside Ghent, closing Colley changes how they
  arrive, and that's the first thing the spots' owners will ask about. How many walk in and how many drive is unknown
  (§8); the evening count (§6) is how to find out.

### 4.7 Ghent beside the neighborhoods Jason named

Jason (2026-11-30) named the places Ghent could be like: "West Side of NYC, the single family homes around Greenwich
Village! Alberta neighborhood in Portland, Fremont, Wallingford, Ballard, Greenlake, in Seattle! Old Town Alexandria,
downtown Charlottesville, the Fan in Richmond". By ZIP code, which is coarse (a ZIP isn't a neighborhood):

| ZIP (roughly) | People per km² | Commuters by car | On foot | By transit | Homes with no car | Home value against its own metro |
|---|---|---|---|---|---|---|
| Ghent (23507) | 2,826 | 84% | 12% | 0% | 8% | 1.30x |
| Ghent (23517) | 2,305 | 91% | 6% | 1% | 13% | 0.89x |
| The Fan (23220) | 2,768 | 79% | 12% | 4% | 18% | 1.14x |
| Old Town Alexandria (22314) | 3,819 | 71% | 7% | 20% | 11% | 1.53x |
| Alberta, Portland (97211) | 1,827 | 78% | 6% | 7% | 7% | 1.03x |
| Fremont, Wallingford, Green Lake (98103) | 4,431 | 68% | 7% | 19% | 11% | 1.22x |
| Ballard (98107) | 5,093 | 62% | 7% | 19% | 13% | 1.14x |
| West Village (10014) | 23,275 | 4% | 26% | 56% | 82% | 2.68x |

- **Sources:** the Census Bureau's ACS 2020–2024 5-year estimates via Census Reporter (B01003 population, B08301 means
  of transportation to work, B25044 vehicles available), with land area from TIGER 2023; read 2026-11-30.
  Commuter shares leave out people who work from home. Home value is Zillow's ZHVI (mid-tier, single-family and
  condo, smoothed, October 2026) for the ZIP, divided by its metro's. Our arithmetic throughout.
- **Left out:** downtown Charlottesville's ZIP (22902) is mostly rural (141 people per km²), so it says nothing about
  the downtown; it needs tracts.
- **What it shows:**
  - On density, walking to work and its premium over its own metro, Ghent's main ZIP looks like the Fan and like the
    Seattle neighborhoods, not behind them.
  - The gap in absolute home value is mostly the metro's: Hampton Roads is cheaper than Seattle, Washington or New York.
  - Where Ghent differs is transit (0% against 4–20%) and households without a car (8% against 11–18% outside
    Portland).
  - The West Village is another kind of place: eight times the density, and four in five homes without a car.
- **What it can't show:** errands. Commuting is the only trip the ACS counts, and hospital and university workers who
  walk to work lift both Ghent's figure and the Fan's. Jason's claim is about the rest of the day, which is what the
  counting morning and the model are for.
- **The comparison that would settle it:** the same count of places within a ten-minute walk (Overture, the source
  Day to day uses) in Ghent and in each of these.

## 5. The video

- **The walk already draws a crowd:** `people.js`, instanced, six draw calls for everyone. Its header says "Not
  data: the pipeline places no people." The model makes the crowd data.
- **The walk draws no cars.** They need building, both to draw and to drive.
- **Capture:** frames from the walk in a headless browser, as `showcase.mjs` already does for stills, encoded with
  ffmpeg (installed in this environment).
- **The shots:** four Saturday mornings on Graydon, then the years.

  |  | No new shops | The proposal's shops |
  |---|---|---|
  | **Today's streets** | today | shops only |
  | **#55's streets** | streets only | both |

  Then the last of the four in year 1, 5 and 10. A shop the ledger says couldn't last is dark by then.
- **A prediction to test, not a conclusion:** if Jason is right that nobody walks because there's nothing to walk
  to, "streets only" will look almost like today: a quiet, pretty street, still empty. The model must be free to show
  that, as it must be free to show jams (§4.3).
- **The recipe card** goes under each shot: the parameters, the ranges across runs, and the sources.

## 6. What it has to reproduce before it speaks about a change

Calibration targets and held-out checks are kept apart: a model tuned on everything validates nothing.

| Check | Data | Role |
|---|---|---|
| Car volumes on counted segments | VDOT daily volumes; Norfolk's speed studies | Calibrate on some segments, test on the rest |
| Commute mode share by tract | ACS | Calibration target |
| Errands on foot today: few | National Household Travel Survey (national; a Virginia add-on sample, if there is one); Ghent's own places where people do walk now (§8) | Calibrate the walking curve on some places, test on others |
| How many of each kind of place today's demand sustains | Overture places, today | Held-out test: the one that matters most |
| Openings and closings | BDS rates; the City's business licences since 2019 | Held-out test |
| Today's Graydon, by eye | Jason, then neighbors | The test the whole design rests on |
| Who is on foot, and why | A counting morning (below) | Held-out test; it's also the "before" for any change |

**A counting morning.** The cheapest ground truth there is: neighbors counting their own streets. Spend an hour on a
Saturday morning at three or four corners: Graydon at Colley, a quiet block of Graydon, Colonial at W 21st near
Stella's, and one more on Colley. Tally five things:
- people walking to something;
- people running;
- people walking a dog;
- people cycling;
- cars.

One hour is a thin sample. Repeat it on a few Saturdays and on one weekday evening. The counts are the neighbors' own
record, in the spirit of the decision ledger, and they're the "before" against which any change can later be
checked.

Jason will do the count ("I can do the count," 2026-11-29).

**A first observation** (Jason, Sunday 2026-11-29, afternoon, by bike): 4 people walking against at least 100 cars,
leaving out the short walks between a parked car and a door. It's a moving count over one route, in late November, so
it isn't comparable with a fixed corner's hour. It is the first record, and the counting morning should test whether
the ratio holds where one person stands still for an hour.

**Add a Colley evening.** Colley's offer is its evenings, so count one Friday or Saturday evening hour on the stretch
with the night-out spots, and add a sixth tally: people getting out of cars parked on or near Colley. That splits the
evening crowd into those who walked and those who drove in, which is the number §4.6 needs.

## 7. Build order

1. **Today's Graydon:** people and cars, a Saturday morning, a 30-second video. No money yet. Jason's eye.
2. **The four mornings of §5:** #55's streets and the proposal's shops, apart and together. The shops' visits come
   from the walking curve; the ledger isn't needed yet.
3. **Colley without cars (§4.6):** its two-by-two, each morning and evening. Where Colley's cars go comes first,
   before any picture of the quiet street.
4. **The ledger:** shops, their years, the dark storefronts.
5. **The other levers:**
   - a co-op;
   - local or chain;
   - "what can we do with our everyday actions": shifts in where neighbors spend.

   The panel says which levers are in neighbors' hands and which need the city or capital.

## 8. Unknowns

- **Who walks today, and to what:** Jason's account (§4.5) and, once it's done, the counting morning (§6). No
  published source yet.
- **What Colley offers:** answered by Jason, evenings out "for specific people," not errands (§4.5). Who those
  people are, and how many walk in rather than drive, is still unknown. The evening count (§6) gets the second.
- **What else Colley carries:** whether it's a bus route or a designated emergency route is unchecked. Either would
  shape a closure.
- **Graydon's counts** are from June 2023.
- **ATUS** schedules are national, not Norfolk's.
- **Coffee spending by income:** no public source known for coffee-shop spending in particular.
- **Pedestrian counts in Ghent:** Norfolk publishes bike and pedestrian counts; whether any counter is in Ghent is
  unchecked.
- **VDOT's quality code "G"** is read from a search snippet as factored short-term counts with a growth element, not
  yet from VDOT's documentation.
- **The size of the population, and so where it runs:** in the browser in WASM, or as precomputed runs the video is
  cut from. The video doesn't need the browser; steering it live in a meeting would.
- **The effects of behavior change** (traffic on street life, tenure on spending) have the thinnest evidence of
  anything here.

## 9. Sources

**Read this session (2026-11-29):**
- VDOT, Traffic Volume ADT feature service (services.arcgis.com/p5v98VHDX9Atv3l7, VDOTTrafficVolume, layer 0),
  queried for a box round Ghent.
- City of Norfolk, Speed Studies (data.norfolk.gov, dataset t9wi-yikh), queried for Graydon and Ghent's civic
  leagues.

**Candidates, not yet read:**
- ACS 5-year and PUMS;
- the American Time Use Survey;
- LODES;
- the National Household Travel Survey;
- the Consumer Expenditure Survey;
- Appleyard, *Livable Streets* (1981);
- Iacono, Krizek and El-Geneidy, distance decay by mode and purpose (Minnesota, 2008);
- Cairns, Atkins and Goodwin (2002);
- studies of how shopkeepers' estimates of how their customers travel compare with surveys of the customers (for
  example, Sustrans in Bristol, 2003, and Bent and Singa in San Francisco, 2009). These are named from memory, so the
  details have to be confirmed when they're found.
