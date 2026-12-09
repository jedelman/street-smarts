"""
mass.py: the Downtown, Unsprawled massing, by adaptive reuse. Who lives on each block, and in which rooms: the
buildings that stand first, and new building only where they can't hold everyone.

Inputs:
  data/downtown/survey.json    the City's parcels, buildings, streets and water, OSM's parks, and the assessor's floor
                               areas (tools/downtown/survey.py)
  data/downtown/squares.json   the Unsprawled model's 100 m squares: people after, people today, ground, class after
                               (jason-edelman.org upcycle-suburbs/data/scripts/unsprawl.py, by tools/downtown/squares.py)

The rules (all ours, from Jason's briefs. 2026-12-08: "If we increase FAR we can get density without too much height.
I'm aiming for 4 stories max." 2026-12-09: "remodel the downtown massing assuming adaptive reuse ... alter the script
to prefer densifying existing blocks rather than building new ones and losing old ones. Entropy minimization might be
the way"):
  1. A block is what the parcels make between the streets (their union), less open water.
  2. Each square's people go to the blocks it covers, by area.
  3. A block is city where most of it lies on squares the model chose, grove where most lies on squares it gave back
     (marsh if its ground is below the model's 2100 line), and kept otherwise (the port, industry, the rest).
  4. Of the blocks the model gives back above that line, the ones whose buildings hold the most stay city; the rest go
     back to grove, the emptiest first (the least floor space a hectare), as many as leave the city room for everyone
     by these rules with 2% to spare. Least change both ways: what's lost is what held least (Jason's choice, 12-09).
  5. Some city blocks stay as they are and send their people on: a park (OSM) over half of it, or a campus,
     hospital, school or public building over a fifth of it.
  6. Every building on a city block stays. Its floor space is the assessor's (finished living area plus commercial
     building area); where the assessor records none, it's the footprint times its floors, a floor for every 3.4 m of
     the City's recorded height. A church, school or other public building keeps its use. Every other building's
     floor space holds homes, except a ground floor within 26 m of an arterial or collector, which stays shops and work.
  7. Floor space: 40 m² of rooms a person, and 85% of a building is rooms.
  8. Each person takes the room that changes the city least, within a ten-minute walk (800 m) of where the model put
     them, in this order:
       a. a spare room in a building that stands;
       b. a new building two floors high on open ground: on an empty lot or parking lot, along the street (a ring 15 m
          deep round the block's edge); or at the back of any lot, on a lane inside the block (mews houses 10 m deep, a
          floor lower). Never in front of a building that stands, and at least 2 m from one;
       c. the same, three or four floors high;
       d. the same, on ground where a garage or shed (under 80 m²) stands;
       e. a floor added to a building that stands, one floor at a time across the block, the largest roofs first, up
          to four floors (never a church, school or public building, or one over 15 m).
     Only then do they go further: to the nearest block with any room, the least-changing room first. And only if
     there is still no room is a block rebuilt as a perimeter block (v2: a ring of homes round a courtyard), the ones
     that lose the least floor space for the homes they gain first, round their towers and public buildings.
  9. Any the box can't hold at four floors take a fifth floor on a new building: on the downtown civic league's blocks
     first, those with the most room for it first, then elsewhere (Jason, 2026-12-08: "Five floors is okay, especially
     downtown!"). Any left after that are counted as unplaced, not drawn.
 10. A new building takes the fewest floors, from two, that hold the people it's for, and only as much open ground as
     it needs: the street side first, the biggest pieces first. Floors are 3.2 m over a ground floor raised 1 m, as
     Norfolk's coastal overlay asks ("at least three feet"); along an arterial its ground floor is shops and work.

On entropy: the 2100 city least surprising given today's, in the strict sense (least relative entropy of 2100's floor
space against 2026's, block by block), never puts anyone on a block where nothing stands, so every parking lot would
stay empty while the buildings round it took everyone. Rule 8 measures change directly instead: what's lost (nothing,
until a garage or shed), then what's added, the smallest step first.

Run:  python3 tools/downtown/mass.py [--compare]   Out: data/downtown/massing.json
      --compare: also print the two choices Jason didn't take (not written): every block the model gives back above the
      line stays city; or the model's groves exactly, reuse first and rebuilding what's short
"""

import json
import math
import os
import sys

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, Polygon, box as sbox
from shapely.ops import unary_union

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
SURVEY = os.path.join(ROOT, "data/downtown/survey.json")
SQUARES = os.path.join(ROOT, "data/downtown/squares.json")
OUT = os.path.join(ROOT, "data/downtown/massing.json")

M2_PER_PERSON = 40.0
ROOMS = 0.85
DEPTH = 15.0
FLOOR_H = 3.2
PLINTH = 1.0
MAX_FLOORS, MIN_FLOORS = 4, 2
FIFTH = 5              # Jason, 2026-12-08: "Five floors is okay, especially downtown!"
FIFTH_FIRST = "Downtown Norfolk Civic League"
TALL_M = 15.0
LANE = 9.0             # the mews lane, wall to wall (ours)
MEWS_DEPTH = 10.0      # a mews house, front to back (ours)
MIN_GREEN = 250.0      # m²: the smallest green worth keeping in the middle (ours)
TOWER_CLEAR = 4.0
GAP = 2.0              # a new building stands at least this far from one that stands (ours)
MIN_PIECE = 60.0       # m²: the smallest piece of open ground worth a building (ours)
SLIVER = 2.5           # open ground narrower than twice this stays open (ours)
SHED_M2 = 80.0         # a garage or shed this small may give its ground to homes (ours)
STOREY_M = 3.4         # a floor for every 3.4 m of a standing building's recorded height (ours)
WALK = 800.0           # a ten-minute walk
INSTITUTIONS = {"university", "hospital", "school", "public safety", "library", "rail station", "water tower", "storage tank"}
SHOP_REACH = 26.0      # from an arterial's centre line: half its right of way and the ring's depth (ours)
TIERS = ("rooms", "new2", "new4", "sheds", "roof1", "roof2", "roof3")
NEW = ("new2", "new4", "sheds")
ROOF = ("roof1", "roof2", "roof3")

# What a building is used for today, from the City's footprint type and the assessor's property use.
USES = {"house": "a house", "flats": "flats", "work": "shops and offices", "industry": "industry or a warehouse",
        "civic": "a church, school or public building", "shed": "a garage or shed"}
FLATS = {"Duplex", "Triplex", "Fourplex", "Apartment", "Condominium", "Co-op"}
CIVIC_TYPES = INSTITUTIONS - {"storage tank"} | {"institutional", "recreation"}


def polys(g):
    return [g] if g.geom_type == "Polygon" else [q for q in getattr(g, "geoms", []) if q.geom_type == "Polygon"]


def P(rings):
    return Polygon(rings[0], rings[1:]).buffer(0)


def load():
    S = json.load(open(SURVEY))
    Q = json.load(open(SQUARES))
    return S, Q


def blocks_of(S):
    water = unary_union([P(r) for r in S["water"]]) if S["water"] else Polygon()
    lots = unary_union([P(p["rings"]).buffer(0.6, join_style=2) for p in S["parcels"]]).buffer(-0.6, join_style=2)
    lots = lots.difference(water)
    return [q for q in polys(lots) if q.area >= 150], water


def use_of(btype, area, assess_use):
    if btype == "garage" or (btype == "other" and area < SHED_M2) or assess_use == "Residential Outbuilding":
        return "shed"
    if btype == "storage tank":
        return "industry"
    if btype in CIVIC_TYPES:
        return "civic"
    u = assess_use or ""
    if u.startswith("Single Family"):
        return "house"
    if u in FLATS:
        return "flats"
    if u == "Commercial":
        return "work"
    if u == "Industrial":
        return "industry"
    if u == "Non-Taxable":  # a church or public building, unless it's homes (the housing authority's are non-taxable)
        return "flats" if btype == "residential" else "civic"
    return "house" if btype == "residential" else "work"


def floors_now(b):
    if b["h"]:
        return max(1, round(b["h"] / STOREY_M))
    return 1 if b["type"] in ("garage", "other") else 2


def clean(g):
    """Open ground worth building on: no slivers, no scraps."""
    if g.is_empty:
        return []
    g = g.buffer(-SLIVER, join_style=2).buffer(SLIVER, join_style=2)
    return [q for q in polys(g) if q.area >= MIN_PIECE]


def envelope(blk):
    """v2's perimeter block, as the envelope new building may take: the ring along the street, the mews inside the lane."""
    core = blk.buffer(-DEPTH, join_style=2)
    court = max(polys(core), key=lambda q: q.area) if not core.is_empty else Polygon()
    if court.is_empty or court.area < 80:
        return blk, Polygon(), Polygon()
    ring = blk.difference(court)
    mews, green = Polygon(), court
    inner = court.buffer(-LANE, join_style=2)
    if not inner.is_empty:
        inner = max(polys(inner), key=lambda q: q.area)
        mid = inner.buffer(-MEWS_DEPTH, join_style=2)
        mid = max(polys(mid), key=lambda q: q.area) if not mid.is_empty else Polygon()
        if inner.area > 300 and (mid.is_empty or mid.area >= MIN_GREEN or inner.area < 2 * MIN_GREEN):
            mews = inner.difference(mid) if not mid.is_empty and mid.area >= MIN_GREEN else inner
            green = mid if not mid.is_empty and mid.area >= MIN_GREEN else Polygon()
    return ring, mews, green


def cap_of(pieces, f):
    """People a set of new-building pieces holds at f floors: [(polygon, 'ring'|'mews', shop m²)]."""
    gfa = sum(q.area * (f if k == "ring" else max(0, f - 1)) - s for q, k, s in pieces)
    return max(0.0, gfa * ROOMS / M2_PER_PERSON)


def plan(S=None, Q=None, groves="least"):
    """groves: "least" (rule 4), "reuse" (every block the model gives back above the line stays city), "model"."""
    if S is None:
        S, Q = load()
    lon0, lat0 = S["centre"]
    kx, ky = S["k"]
    blocks, water = blocks_of(S)
    tree = STRtree(blocks)
    n = len(blocks)
    people, today = np.zeros(n), np.zeros(n)
    cls_area = [dict() for _ in range(n)]
    elev_w, area_w = np.zeros(n), np.zeros(n)
    half = Q["cell_km"] * 500
    for lon, lat, new, now, elev, chosen, cls in Q["rows"]:
        x, y = (lon - lon0) * kx, (lat - lat0) * ky
        sq = sbox(x - half, y - half, x + half, y + half)
        hits = [(i, blocks[i].intersection(sq).area) for i in tree.query(sq)]
        hits = [(i, a) for i, a in hits if a > 1]
        tot = sum(a for _, a in hits)
        if not hits:
            if new > 0:  # a square of water or street only: its people go to the nearest block
                i = int(tree.nearest(sq.centroid))
                people[i] += new
            continue
        for i, a in hits:
            people[i] += new * a / tot
            today[i] += now * a / tot
            cls_area[i][cls] = cls_area[i].get(cls, 0) + a
            if elev > -9:
                elev_w[i] += elev * a
                area_w[i] += a
    elev = np.where(area_w > 0, elev_w / np.maximum(area_w, 1), np.nan)

    # Parcels (with the assessor's floor areas) and buildings, by block; each building on its parcel.
    assess = S.get("assessor", {})
    parcels = [(p["gpin"], P(p["rings"])) for p in S["parcels"]]
    ptree = STRtree([g for _, g in parcels])
    bpolys = [(b, P(b["rings"])) for b in S["buildings"]]
    btree = STRtree([g for _, g in bpolys])
    bparcel = []
    for b, g in bpolys:
        pt = g.representative_point()
        hit = next((j for j in ptree.query(pt) if parcels[j][1].contains(pt)), None)
        bparcel.append(parcels[hit][0] if hit is not None else None)
    buse = [use_of(b["type"], g.area, assess.get(bparcel[k], [0, 0, None, None])[3]) for k, (b, g) in enumerate(bpolys)]
    parks = unary_union([P(r) for p in S["parks"] for r in p["rings"]]) if S["parks"] else Polygon()
    arterials = unary_union([LineString(s["line"]) for s in S["streets"] if s["row"] == "arterial/collector" and len(s["line"]) > 1])
    shop_zone = arterials.buffer(SHOP_REACH)
    leagues = [(lg["name"], unary_union([P(r) for r in lg["rings"]])) for lg in S["leagues"]]
    ltree = STRtree([g for _, g in leagues])

    out = []
    fate = ["" for _ in bpolys]   # per building: stays, raised, cleared, given back, kept
    raise_by = np.zeros(len(bpolys), int)
    for i, blk in enumerate(blocks):
        ca = cls_area[i]
        tot = sum(ca.values()) or 1
        main = max(ca, key=ca.get) if ca else "open"
        city = ca.get("residential", 0) / tot > 0.5 and main == "residential"
        status = "city" if city else ("grove" if main == "given back" else "kept")
        inside = [j for j in btree.query(blk) if blk.contains(bpolys[j][1].representative_point())]
        foot = blk.area
        why = None
        if status == "grove" and not math.isnan(elev[i]) and elev[i] < Q["dry_m"]:
            status = "marsh"
        origin = status
        if status == "grove" and groves in ("reuse", "least"):
            status = "city"
        if status == "city":
            if parks.intersection(blk).area > 0.5 * foot:
                why = "a park"
            elif sum(bpolys[j][1].area for j in inside if bpolys[j][0]["type"] in INSTITUTIONS) > 0.2 * foot:
                why = "a campus or public building stays"
            if why:
                status = "kept"
        pt = blk.representative_point()
        lg = next((leagues[j][0] for j in ltree.query(pt) if leagues[j][1].contains(pt)), None)
        uses_today = {}
        for j in inside:
            uses_today[buse[j]] = uses_today.get(buse[j], 0) + 1
        rec = {"id": i, "status": status, "why": why, "league": lg, "people0": float(people[i]), "today": float(today[i]),
               "elev": None if math.isnan(elev[i]) else round(float(elev[i]), 2), "area": round(foot, 1),
               "buildings": inside, "uses_today": uses_today, "origin": origin}
        for j in inside:
            fate[j] = {"grove": "given back", "marsh": "given back", "kept": "kept", "city": "stays"}[status]
        if status == "city":
            # Floor space that stands, by parcel: the assessor's, or footprint times floors; homes, but for public uses
            # and the ground floor along an arterial.
            by_parcel = {}
            for j in inside:
                by_parcel.setdefault(bparcel[j], []).append(j)
            rooms_gfa, standing_gfa = 0.0, 0.0
            for gp, js in by_parcel.items():
                a = assess.get(gp) if gp else None
                est = sum(bpolys[j][1].area * floors_now(bpolys[j][0]) for j in js if buse[j] != "shed")
                gfa = (a[0] + a[1]) if a and (a[0] + a[1]) > 0 else est
                standing_gfa += gfa
                main_j = max(js, key=lambda j: bpolys[j][1].area)
                if buse[main_j] == "civic":
                    continue
                shop = sum(bpolys[j][1].intersection(shop_zone).area for j in js if buse[j] != "shed")
                rooms_gfa += max(0.0, gfa - shop)
            # Open ground: along the street only on lots nothing (but a garage or shed) stands on; at the back, any lot.
            ring, mews, green = envelope(blk)
            pin = [k for k in ptree.query(blk) if blk.contains(parcels[k][1].representative_point())]
            built_lots = {bparcel[j] for j in inside if buse[j] != "shed" and bpolys[j][1].area >= 40}
            empty = unary_union([parcels[k][1] for k in pin if parcels[k][0] not in built_lots]) if pin else Polygon()
            towers = unary_union([bpolys[j][1] for j in inside if (bpolys[j][0]["h"] or 0) > TALL_M])
            stand_all = unary_union([bpolys[j][1] for j in inside]).buffer(GAP, join_style=2)
            stand_big = unary_union([bpolys[j][1] for j in inside if buse[j] != "shed"]).buffer(GAP, join_style=2)
            if not towers.is_empty:
                stand_all = stand_all.union(towers.buffer(TOWER_CLEAR))
                stand_big = stand_big.union(towers.buffer(TOWER_CLEAR))
            street = ring.intersection(empty) if not empty.is_empty else Polygon()

            def pieces(stand):
                ps = [(q, "ring") for q in clean(street.difference(stand))] + [(q, "mews") for q in clean(mews.difference(stand))]
                return [(q, k, q.intersection(shop_zone).area if k == "ring" else 0.0) for q, k in ps]

            zA, zB = pieces(stand_all), pieces(stand_big)
            # Roofs: a floor at a time, the largest roofs first, up to four floors.
            roofable = sorted((j for j in inside if buse[j] not in ("civic", "shed") and (bpolys[j][0]["h"] or 0) <= TALL_M
                               and bpolys[j][1].area >= 40), key=lambda j: -bpolys[j][1].area)
            roof = [sum(bpolys[j][1].area for j in roofable if floors_now(bpolys[j][0]) + k <= MAX_FLOORS) * ROOMS / M2_PER_PERSON
                    for k in (1, 2, 3)]
            capA2, capA4, capB4 = cap_of(zA, 2), cap_of(zA, MAX_FLOORS), cap_of(zB, MAX_FLOORS)
            tiers = {"rooms": rooms_gfa * ROOMS / M2_PER_PERSON, "new2": capA2, "new4": capA4 - capA2,
                     "sheds": max(0.0, capB4 - capA4), "roof1": roof[0], "roof2": roof[1], "roof3": roof[2]}
            # The last resort: the whole block rebuilt as a perimeter block (v2), round its towers and public buildings.
            keep = unary_union([bpolys[j][1] for j in inside if (bpolys[j][0]["h"] or 0) > TALL_M or buse[j] == "civic"])
            rring, rmews = ring, mews
            if not keep.is_empty:
                clear = keep.buffer(TOWER_CLEAR)
                rring, rmews = ring.difference(clear), mews.difference(clear)
            rshop = rring.intersection(shop_zone)
            rp = [(rring, "ring", rshop.area), (rmews, "mews", 0.0)]
            lost = sum(bpolys[j][1].area * floors_now(bpolys[j][0]) for j in inside
                       if buse[j] not in ("civic", "shed") and (bpolys[j][0]["h"] or 0) <= TALL_M)
            rb = {"pieces": rp, "ring": rring, "mews": rmews, "green": green.difference(keep.buffer(TOWER_CLEAR)) if not keep.is_empty else green,
                  "shop": rshop, "keep": keep, "cap4": cap_of(rp, MAX_FLOORS), "lost_gfa": lost}
            rb["gain"] = rb["cap4"] - sum(tiers.values())
            rec.update(zA=zA, zB=zB, roofable=roofable, cap=tiers, fifth_room=max(0.0, cap_of(zB, FIFTH) - capB4),
                       standing_gfa=standing_gfa, rooms_gfa=rooms_gfa, towers=towers, rb=rb, rebuilt=False)
        out.append(rec)

    if groves == "least":
        total = sum(r["people0"] for r in out)
        room = sum(sum(r["cap"].values()) for r in out if r["status"] == "city")
        for r in sorted((r for r in out if r["status"] == "city" and r["origin"] == "grove"), key=lambda r: r["standing_gfa"] / r["area"]):
            c = sum(r["cap"].values())
            if room - c < total * 1.02:
                continue
            room -= c
            r["status"] = "grove"
            for j in r["buildings"]:
                fate[j] = "given back"

    # Assign. Each tier in turn: a block's own people first, then its neighbours' within a walk, the most to place first.
    city = [r for r in out if r["status"] == "city"]
    for r in out:
        r["left"] = r["people0"]
        r["used"] = {t: 0.0 for t in TIERS}
        r["used"]["rebuild"] = 0.0
        r["used"]["fifth"] = 0.0
        r["got"], r["sent"] = 0.0, 0.0
    cxy = np.array([[b.centroid.x, b.centroid.y] for b in blocks])
    cid = np.array([r["id"] for r in city])
    cc = cxy[cid]
    moved = []  # (people, metres, within a walk)

    def give(src, dst, t, d, near):
        if t == "fifth":
            room = dst["fifth_room"] - dst["used"]["fifth"]
        elif t == "rebuild":
            room = dst["rb"]["cap4"] - sum(dst["used"].values()) if dst["rebuilt"] else 0.0
        else:
            room = dst["cap"][t] - dst["used"][t]
        take = min(room, src["left"])
        if take <= 0.5:
            return
        dst["used"][t] += take
        src["left"] -= take
        if dst is not src:
            dst["got"] += take
            src["sent"] += take
            moved.append((take, d, near))

    near = {}
    for r in out:
        if r["people0"] > 0.5:
            d = np.hypot(cc[:, 0] - cxy[r["id"], 0], cc[:, 1] - cxy[r["id"], 1])
            order = np.argsort(d, kind="stable")
            near[r["id"]] = (order, d)
    for t in TIERS:
        for r in city:
            give(r, r, t, 0.0, True)
        for r in sorted((r for r in out if r["left"] > 0.5), key=lambda r: -r["left"]):
            order, d = near[r["id"]]
            for jj in order:
                if d[jj] > WALK or r["left"] <= 0.5:
                    break
                if cid[jj] != r["id"]:
                    give(r, out[cid[jj]], t, float(d[jj]), True)
    # Beyond a walk: the nearest block with any room, the least-changing room first.
    for r in sorted((r for r in out if r["left"] > 0.5), key=lambda r: -r["left"]):
        order, d = near[r["id"]]
        for jj in order:
            if r["left"] <= 0.5:
                break
            for t in TIERS:
                give(r, out[cid[jj]], t, float(d[jj]), False)
    # Only then is a block rebuilt: the ones that lose the least floor space for the homes they gain, first, until
    # there's room for everyone left; and everyone left goes to the nearest of them.
    left = sum(r["left"] for r in out if r["left"] > 0.5)
    spare = 0.0
    for r in sorted((r for r in city if r["rb"]["gain"] > 1), key=lambda r: r["rb"]["lost_gfa"] / r["rb"]["gain"]):
        if spare >= left - 0.5:
            break
        r["rebuilt"] = True
        r["fifth_room"] = max(0.0, cap_of(r["rb"]["pieces"], FIFTH) - r["rb"]["cap4"])
        spare += r["rb"]["cap4"] - sum(r["used"].values())
    for r in sorted((r for r in out if r["left"] > 0.5), key=lambda r: -r["left"]):
        order, d = near[r["id"]]
        for jj in order:
            if r["left"] <= 0.5:
                break
            give(r, out[cid[jj]], "rebuild", float(d[jj]), d[jj] <= WALK)
    # A fifth floor: downtown first, the blocks with the most room for it first.
    not_downtown = np.array([out[i]["league"] != FIFTH_FIRST for i in cid])
    room5 = np.array([out[i]["fifth_room"] for i in cid])
    unplaced = 0.0
    for r in sorted((r for r in out if r["left"] > 0.5), key=lambda r: -r["left"]):
        order, d = near[r["id"]]
        for jj in np.lexsort((-room5, not_downtown)):
            if r["left"] <= 0.5:
                break
            give(r, out[cid[jj]], "fifth", float(d[jj]), d[jj] <= WALK)
        unplaced += max(0.0, r["left"])

    # What gets built: the fewest floors, the least ground; then the roofs, a floor at a time.
    for r in city:
        u = r["used"]
        r["people"] = sum(u.values())
        if r["rebuilt"]:
            rb = r["rb"]
            f = MIN_FLOORS
            while f < FIFTH and cap_of(rb["pieces"], f) < r["people"] - 0.5:
                f += 1
            r["floors"] = r["floors_new"] = f
            r["new"], r["raised"], r["cleared"], r["roof_gfa"] = [], 0, 0, 0.0
            r["new_gfa"] = rb["ring"].area * f + rb["mews"].area * max(0, f - 1)
            for j in r["buildings"]:
                fate[j] = "stays" if (bpolys[j][0]["h"] or 0) > TALL_M or buse[j] == "civic" else "rebuilt"
            continue
        need = sum(u[t] for t in NEW) + u["fifth"]
        zone = r["zB"] if (u["sheds"] > 0.5 or u["fifth"] > 0.5) else r["zA"]
        r["new"], r["floors_new"] = [], 0
        if need > 0.5:
            top = FIFTH if u["fifth"] > 0.5 else MAX_FLOORS
            f = MIN_FLOORS
            while f < top and cap_of(zone, f) < need - 0.5:
                f += 1
            order = sorted(zone, key=lambda p: (p[1] != "ring", -p[0].area))
            chosen = []
            for p in order:
                chosen.append(p)
                if cap_of(chosen, f) >= need - 0.5:
                    break
            r["new"], r["floors_new"] = chosen, f
        roof_need = sum(u[t] for t in ROOF)
        for k in (1, 2, 3):
            for j in r["roofable"]:
                if roof_need <= 0.5:
                    break
                if floors_now(bpolys[j][0]) + k <= MAX_FLOORS and raise_by[j] == k - 1:
                    raise_by[j] = k
                    roof_need -= bpolys[j][1].area * ROOMS / M2_PER_PERSON
        built = unary_union([p[0] for p in r["new"]]) if r["new"] else Polygon()
        for j in r["buildings"]:
            if raise_by[j]:
                fate[j] = "raised"
            elif buse[j] == "shed" and not built.is_empty and bpolys[j][1].intersects(built):
                fate[j] = "cleared"
        r["new_gfa"] = sum(q.area * (r["floors_new"] if k == "ring" else max(0, r["floors_new"] - 1)) for q, k, s in r["new"])
        r["roof_gfa"] = sum(bpolys[j][1].area * raise_by[j] for j in r["buildings"])
        r["raised"] = int(sum(1 for j in r["buildings"] if raise_by[j]))
        r["cleared"] = sum(1 for j in r["buildings"] if fate[j] == "cleared")
        r["floors"] = int(max([r["floors_new"]] + [floors_now(bpolys[j][0]) + int(raise_by[j]) for j in r["buildings"]
                                                    if buse[j] != "shed" and (bpolys[j][0]["h"] or 0) <= TALL_M] or [0]))
    for r in out:
        if r["status"] != "city":
            r["people"] = 0.0
            r["floors"] = 0
    bld = {"poly": [g for _, g in bpolys], "rec": [b for b, _ in bpolys], "use": buse, "fate": fate,
           "raise": raise_by, "floors_now": [floors_now(b) for b, _ in bpolys], "parcel": bparcel}
    return blocks, out, {"unplaced": unplaced, "moved": moved, "buildings": bld, "shop_zone": shop_zone}, water


def summary(out, extra):
    city = [r for r in out if r["status"] == "city"]
    ppl = sum(r["people"] for r in city)
    total_people = sum(r["people0"] for r in out)
    mv = extra["moved"]
    moved = sum(p for p, _, _ in mv)

    def wq(q):
        if not mv:
            return 0
        a = sorted(mv, key=lambda t: t[1])
        c = np.cumsum([p for p, _, _ in a]) / moved
        return round(a[int(np.searchsorted(c, q))][1])

    B = extra["buildings"]
    fates = {}
    for k, f in enumerate(B["fate"]):
        if f:
            fates.setdefault(f, {"buildings": 0, "sheds": 0})
            fates[f]["buildings"] += 1
            if B["use"][k] == "shed":
                fates[f]["sheds"] += 1
    by_tier = {t: round(sum(r["used"][t] for r in city)) for t in TIERS + ("rebuild", "fifth")}
    lot = sum(r["area"] for r in city)
    standing = sum(r["standing_gfa"] for r in city)
    new_gfa = sum(r["new_gfa"] for r in city)
    roof_gfa = sum(r["roof_gfa"] for r in city)
    status = {}
    for r in out:
        status.setdefault(r["status"], [0, 0.0])
        status[r["status"]][0] += 1
        status[r["status"]][1] += r["area"] / 1e6
    return {
        "rules": {"m2_rooms_per_person": M2_PER_PERSON, "rooms_share": ROOMS, "ring_depth_m": DEPTH, "floor_h_m": FLOOR_H,
                  "plinth_m": PLINTH, "floors": [MIN_FLOORS, MAX_FLOORS], "fifth_floor": FIFTH_FIRST + " first",
                  "tall_m": TALL_M, "walk_m": WALK, "gap_m": GAP, "shed_m2": SHED_M2, "storey_m": STOREY_M,
                  "order": list(TIERS) + ["further", "fifth"]},
        "people_in_box": round(total_people), "people_housed": round(ppl), "unplaced": round(extra["unplaced"]),
        "people_by_room": by_tier,
        "people_moved": round(moved), "moved_share": round(moved / max(total_people, 1), 3),
        "moved_within_walk": round(sum(p for p, _, w in mv if w)), "moved_m_median": wq(0.5), "moved_m_p90": wq(0.9),
        "buildings_by_fate": dict(sorted(fates.items())),
        "city_floor_area_standing_m2": round(standing), "city_floor_area_new_m2": round(new_gfa),
        "city_floor_area_roofs_m2": round(roof_gfa),
        "city_blocks": len(city), "city_blocks_with_new_building": sum(1 for r in city if r["new"]),
        "city_blocks_with_raised_roofs": sum(1 for r in city if r["raised"]),
        "city_blocks_rebuilt": sum(1 for r in city if r["rebuilt"]),
        "city_blocks_unchanged": sum(1 for r in city if not r["new"] and not r["raised"] and not r["rebuilt"]),
        "new_buildings_by_floors": {f: sum(1 for r in city if (r["new"] or r["rebuilt"]) and r["floors_new"] == f) for f in range(MIN_FLOORS, FIFTH + 1)},
        "city_lot_km2": round(lot / 1e6, 2), "far_on_lots": round((standing + new_gfa + roof_gfa) / max(lot, 1), 2),
        "people_per_ha_of_city_lots": round(ppl / max(lot / 1e4, 1e-9)),
        "blocks_by_status": {k: {"blocks": v[0], "km2": round(v[1], 2)} for k, v in sorted(status.items())},
        "kept_city_blocks_why": {w: sum(1 for r in out if r.get("why") == w) for w in sorted({r["why"] for r in out if r.get("why")})},
    }


SKIP = ("zA", "zB", "roofable", "towers", "new", "buildings", "cap", "used", "left", "rb")


def main():
    blocks, out, extra, _ = plan()
    s = summary(out, extra)
    rows = []
    for r in out:
        row = {k: (round(v, 1) if isinstance(v, float) else v) for k, v in r.items() if k not in SKIP}
        if r["status"] == "city":
            row["by_room"] = {t: round(v, 1) for t, v in r["used"].items() if v > 0.05}
        rows.append(row)
    json.dump({"version": 2, "summary": s, "blocks": rows}, open(OUT, "w"), separators=(",", ":"))
    print(json.dumps(s, indent=1))
    for g in (("reuse", "model") if "--compare" in sys.argv else ()):
        _, out2, extra2, _ = plan(groves=g)
        s2 = summary(out2, extra2)
        print(f"\ngroves={g}:")
        print(json.dumps({k: s2[k] for k in ("people_housed", "unplaced", "people_by_room", "moved_share", "moved_m_median",
                                             "buildings_by_fate", "city_blocks_rebuilt", "city_floor_area_new_m2", "city_floor_area_roofs_m2",
                                             "new_buildings_by_floors", "blocks_by_status")}, indent=1))


if __name__ == "__main__":
    main()
