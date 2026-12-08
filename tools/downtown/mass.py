"""
mass.py: the Downtown, Unsprawled massing. Who lives on each block, and the building that holds them, four floors at most,
and a fifth downtown for the people four floors can't hold.

Inputs:
  data/downtown/survey.json    the City's parcels, buildings, streets and water, OSM's parks (tools/downtown/survey.py)
  data/downtown/squares.json   the Unsprawled model's 100 m squares: people after, people today, ground, class after
                               (jason-edelman.org upcycle-suburbs/data/scripts/unsprawl.py, by tools/downtown/squares.py)

The rules (all ours, from Jason's brief, 2026-12-08: "If we increase FAR we can get density without too much height.
I'm aiming for 4 stories max."):
  1. A block is what the parcels make between the streets (their union), less open water.
  2. Each square's people go to the blocks it covers, by area.
  3. A block is city where most of it lies on squares the model chose, grove where most lies on squares it gave back
     (marsh if its ground is below the model's 2100 line), and kept otherwise (the port, industry, the rest).
  4. Some city blocks stay as they are and send their people on: a park (OSM) over half of it, or a campus,
     hospital, school or public building over a fifth of it. Buildings over 15 m stay where they stand (towers stay,
     none are added), and the new building goes round them, 4 m clear.
  5. A city block is built as a perimeter block: a ring 15 m deep along its lot lines round a courtyard (the whole
     block, where it's too narrow for one). Where the courtyard is big enough, a lane 9 m wide runs round inside the
     ring and a second, lower ring of mews houses 10 m deep faces it, round a smaller green: that's how the block
     fills without going up. Floors are 3.2 m over a ground floor raised 1 m, as Norfolk's coastal overlay asks ("at
     least three feet") and Portsmouth's Olde Towne shows. Along an arterial or collector the ground floor is shops
     and work, not homes.
  6. Floor space: 40 m² a person, of which 85% is rooms (the rest walls, stairs and halls). The building takes as few
     floors as hold its people, at least two and at most four; the mews houses, one floor fewer (at most three).
  7. People a block can't hold at four floors go to the nearest city blocks with room, nearest first.
  8. Any the box can't hold at four floors take a fifth floor: on the downtown civic league's blocks first, those
     with the most room for it first, so as few blocks as hold them go up; then the same elsewhere (Jason,
     2026-12-08: "Five floors is okay, especially downtown!"). Any left after that are counted as unplaced, not drawn.

Run:  python3 tools/downtown/mass.py      Out: data/downtown/massing.json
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
INSTITUTIONS = {"university", "hospital", "school", "public safety", "library", "rail station", "water tower", "storage tank"}
SHOP_REACH = 26.0      # from an arterial's centre line: half its right of way and the ring's depth (ours)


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


def plan(S=None, Q=None):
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

    # Buildings and parks, by block.
    bpolys = [(b, P(b["rings"])) for b in S["buildings"]]
    btree = STRtree([g for _, g in bpolys])
    parks = unary_union([P(r) for p in S["parks"] for r in p["rings"]]) if S["parks"] else Polygon()
    arterials = unary_union([LineString(s["line"]) for s in S["streets"] if s["row"] == "arterial/collector" and len(s["line"]) > 1])
    shop_zone = arterials.buffer(SHOP_REACH)
    leagues = [(lg["name"], unary_union([P(r) for r in lg["rings"]])) for lg in S["leagues"]]
    ltree = STRtree([g for _, g in leagues])

    out = []
    for i, blk in enumerate(blocks):
        ca = cls_area[i]
        tot = sum(ca.values()) or 1
        main = max(ca, key=ca.get) if ca else "open"
        city = ca.get("residential", 0) / tot > 0.5 and main == "residential"
        status = "city" if city else ("grove" if main == "given back" else "kept")
        inside = [(b, g) for j in btree.query(blk) for b, g in [bpolys[j]] if blk.contains(g.representative_point())]
        foot = blk.area
        why = None
        if status == "city":
            if parks.intersection(blk).area > 0.5 * foot:
                why = "a park"
            elif sum(g.area for b, g in inside if b["type"] in INSTITUTIONS) > 0.2 * foot:
                why = "a campus or public building stays"
            if why:
                status = "kept"
        if status == "grove" and not math.isnan(elev[i]) and elev[i] < Q["dry_m"]:
            status = "marsh"
        pt = blk.representative_point()
        lg = next((leagues[j][0] for j in ltree.query(pt) if leagues[j][1].contains(pt)), None)
        rec = {"id": i, "status": status, "why": why, "league": lg, "people0": float(people[i]), "today": float(today[i]),
               "elev": None if math.isnan(elev[i]) else round(float(elev[i]), 2), "area": round(foot, 1)}
        if status == "city":
            towers = unary_union([g for b, g in inside if (b["h"] or 0) > TALL_M])
            core = blk.buffer(-DEPTH, join_style=2)
            court = max(polys(core), key=lambda q: q.area) if not core.is_empty else Polygon()
            if court.is_empty or court.area < 80:
                ring, court = blk, Polygon()
            else:
                ring = blk.difference(court)
            mews, green = Polygon(), court
            inner = court.buffer(-LANE, join_style=2) if not court.is_empty else Polygon()
            if not inner.is_empty:
                inner = max(polys(inner), key=lambda q: q.area)
                mid = inner.buffer(-MEWS_DEPTH, join_style=2)
                mid = max(polys(mid), key=lambda q: q.area) if not mid.is_empty else Polygon()
                if inner.area > 300 and (mid.is_empty or mid.area >= MIN_GREEN or inner.area < 2 * MIN_GREEN):
                    mews = inner.difference(mid) if not mid.is_empty and mid.area >= MIN_GREEN else inner
                    green = mid if not mid.is_empty and mid.area >= MIN_GREEN else Polygon()
            if not towers.is_empty:
                clear = towers.buffer(TOWER_CLEAR)
                ring, mews = ring.difference(clear), mews.difference(clear)
            shop = ring.intersection(shop_zone)
            rec.update(ring=ring, court=court, mews=mews, green=green, towers=towers, shop=shop,
                       ring_area=ring.area, mews_area=mews.area, shop_area=shop.area)
        out.append(rec)

    def cap(r, f):
        return max(0.0, (r["ring_area"] * f + r["mews_area"] * max(0, f - 1) - r["shop_area"]) * ROOMS / M2_PER_PERSON)

    # Assign: each block's people, then what doesn't fit goes to the nearest city blocks with room.
    city = [r for r in out if r["status"] == "city"]
    for r in out:
        r["people"] = r["people0"] if r["status"] == "city" else 0.0
        r["sent"] = 0.0 if r["status"] == "city" else r["people0"]
        r["got"] = 0.0
    for r in city:
        over = r["people"] - cap(r, MAX_FLOORS)
        if over > 0:
            r["people"] -= over
            r["sent"] += over
    cxy = np.array([[b.centroid.x, b.centroid.y] for b in blocks])
    cid = np.array([r["id"] for r in city])
    moved_m = []  # (people, metres)
    unplaced = 0.0
    over4 = []  # (block, people) four floors can't hold anywhere
    cc = cxy[cid]
    for r in sorted((r for r in out if r["sent"] > 0.5), key=lambda r: -r["sent"]):
        left = r["sent"]
        d = np.hypot(cc[:, 0] - cxy[r["id"], 0], cc[:, 1] - cxy[r["id"], 1])
        for jj in np.argsort(d, kind="stable"):  # nearest first
            t = out[cid[jj]]
            if t["id"] == r["id"]:
                continue
            room = cap(t, MAX_FLOORS) - t["people"]
            if room <= 0.5:
                continue
            take = min(room, left)
            t["people"] += take
            t["got"] += take
            left -= take
            moved_m.append((take, float(d[jj])))
            if left <= 0.5:
                break
        if left > 0.5:
            over4.append((r, left))
    # Who four floors can't hold anywhere in the box takes a fifth floor: downtown's blocks first, and among them the
    # ones with the most room for it, so as few blocks as hold them go up.
    downtown = np.array([out[i]["league"] != FIFTH_FIRST for i in cid])
    extra5 = np.array([cap(out[i], FIFTH) - cap(out[i], MAX_FLOORS) for i in cid])
    for r, left in over4:
        d = np.hypot(cc[:, 0] - cxy[r["id"], 0], cc[:, 1] - cxy[r["id"], 1])
        for jj in np.lexsort((-extra5, downtown)):
            t = out[cid[jj]]
            if t["id"] == r["id"]:
                continue
            room = cap(t, FIFTH) - t["people"]
            if room <= 0.5:
                continue
            take = min(room, left)
            t["people"] += take
            t["got"] += take
            t["fifth"] = t.get("fifth", 0.0) + take
            left -= take
            moved_m.append((take, float(d[jj])))
            if left <= 0.5:
                break
        if left > 0.5:
            unplaced += left
    for r in city:
        f = MIN_FLOORS
        while f < FIFTH and cap(r, f) < r["people"]:
            f += 1
        r["floors"] = f
        r["gfa"] = r["ring_area"] * f + r["mews_area"] * max(0, f - 1)
    return blocks, out, {"unplaced": unplaced, "moved": moved_m}, water


def summary(out, extra):
    city = [r for r in out if r["status"] == "city"]
    ppl = sum(r["people"] for r in city)
    total_people = sum(r["people0"] for r in out)
    mv = extra["moved"]
    moved = sum(p for p, _ in mv)
    def wq(q):
        if not mv:
            return 0
        a = sorted(mv, key=lambda t: t[1]); c = np.cumsum([p for p, _ in a]) / moved
        return round(a[int(np.searchsorted(c, q))][1])
    by_floors = {f: round(sum(r["people"] for r in city if r["floors"] == f)) for f in range(MIN_FLOORS, FIFTH + 1)}
    blocks_floors = {f: sum(1 for r in city if r["floors"] == f) for f in range(MIN_FLOORS, FIFTH + 1)}
    lot = sum(r["area"] for r in city)
    foot = sum(r["ring_area"] + (r["mews_area"] if r["floors"] > 1 else 0) for r in city)
    gfa = sum(r["gfa"] for r in city)
    status = {}
    for r in out:
        status.setdefault(r["status"], [0, 0.0])
        status[r["status"]][0] += 1
        status[r["status"]][1] += r["area"] / 1e6
    return {
        "rules": {"m2_per_person": M2_PER_PERSON, "rooms_share": ROOMS, "ring_depth_m": DEPTH, "floor_h_m": FLOOR_H,
                  "plinth_m": PLINTH, "floors": [MIN_FLOORS, MAX_FLOORS], "fifth_floor": FIFTH_FIRST + " first", "tall_m": TALL_M},
        "people_on_fifth_floors": round(sum(r.get("fifth", 0.0) for r in city)),
        "people_in_box": round(total_people), "people_housed": round(ppl), "unplaced": round(extra["unplaced"]),
        "people_moved": round(moved), "moved_share": round(moved / max(total_people, 1), 3),
        "moved_m_median": wq(0.5), "moved_m_p90": wq(0.9),
        "people_by_floors": by_floors, "city_blocks_by_floors": blocks_floors,
        "city_lot_km2": round(lot / 1e6, 2), "coverage": round(foot / max(lot, 1), 3), "far_on_lots": round(gfa / max(lot, 1), 2),
        "people_per_ha_of_city_lots": round(ppl / max(lot / 1e4, 1e-9)),
        "blocks_with_mews": sum(1 for r in city if r["mews_area"] > 0), "blocks_round_towers": sum(1 for r in city if not r["towers"].is_empty) if city and "towers" in city[0] else 0,
        "blocks_by_status": {k: {"blocks": v[0], "km2": round(v[1], 2)} for k, v in sorted(status.items())},
        "kept_city_blocks_why": {w: sum(1 for r in out if r.get("why") == w) for w in sorted({r["why"] for r in out if r.get("why")})},
    }


def main():
    blocks, out, extra, _ = plan()
    s = summary(out, extra)
    rows = [{k: (round(v, 1) if isinstance(v, float) else v) for k, v in r.items() if k not in ("ring", "court", "shop", "mews", "green", "towers")} for r in out]
    json.dump({"version": 1, "summary": s, "blocks": rows}, open(OUT, "w"), separators=(",", ":"))
    print(json.dumps(s, indent=1))


if __name__ == "__main__":
    main()
