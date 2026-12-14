"""
carfree.py: the third change to Ghent's baseline, car-free, as the Upcycle the Suburbs model draws it.

Jason, 2026-12-13: "We're trying to go car free - lets focus on the goal." And 2026-12-14: "Next up we should update
the street-smarts explorer with the Car Free model."

Reads the model's export (jason-edelman.org, upcycle-suburbs/data/output/ghent_carfree_plan.json, written by
upcycle-suburbs/data/scripts/ghent_aerial.py from the City's and HRT's data) and puts it on the survey's ground (metres
east and north of the League's centre):

  streets  each survey street line within 7 m of the League that the model remakes, matched to the City centerline the
           model drew it from (the most of the line within 3 m of one, at least 60%): "bus" where the model runs a bus
           along it (one 12 ft lane on a one-way street or a divided road's carriageway, two on a two-way street), else
           "walking". The model leaves interstates, private roads and median crossovers (the City's CLASS 1, 6 and 7) as
           they are, and so does this; a line streets.py makes a median crossover ("corner") stays one.
  lots     each lot the infill model counts whose centre lies in the League's area: the parcels under it, its people (the
           model's: infill_norfolk.PEOPLE_M2 a square metre of lot), and its ground here (the lot less the drawn streets
           and sidewalks, and 1 m round every building). On it, buildings five floors high on about half the lot (no
           more than 70% of its ground), with the rest a yard held in common (ghent_aerial.py's rule). How they stand is
           ours: on a grid square to the street the lot fronts, in the largest clean rectangles of its ground, each a
           courtyard block (buildings 10 to 14 m deep round a courtyard at least 12 m across, opened to the street by a
           gate 4 m wide) where the rectangle is wide enough, else a bar along its street side; no building under 120 m²
           or narrower than 8 m, and 12 m between two on a lot. A tree at the heart of each yard where there's room.
  parking  the City's parking lots and driveways in the League's area: where nothing is built, yard.
  buses    each stop within 30 m of the League, with its departures an hour at midday (10 am to 3 pm, a weekday) today
           and with routes 2, 4, 11, 23 and 44 every 10 minutes; each route's line.

Writes data/ghent/carfree.json, which build.py draws as the third change.
Run:  tools/vibe-render/.venv/bin/python tools/ghent/carfree.py [the export's path]
"""

import json
import math
import os
import sys

import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
SURVEY = os.path.join(ROOT, "data/ghent/survey.json")
STREETS_PLAN = os.path.join(ROOT, "data/ghent/streets_plan.json")
OUT = os.path.join(ROOT, "data/ghent/carfree.json")
EXPORT = os.path.normpath(os.path.join(ROOT, "../jason-edelman.org/upcycle-suburbs/data/output/ghent_carfree_plan.json"))
sys.path.insert(0, os.path.dirname(__file__))
from build import FLOOR_M, SIDEWALK_W, STREET_HALF, polys  # noqa: E402

MATCH_M, MATCH_SHARE = 3.0, 0.6   # a survey line is the City centerline it lies along: this share of it within this (ours)
CLEAR_OF_BUILDINGS = 1.0          # a new building keeps this far off every building standing (ours)
GATE_M = 4.0                      # the gate from the street into the courtyard (ours)
BED_R, TREE_ROOM = 2.2, 60.0      # the courtyard tree's bed, and the least courtyard that gets one (m², ours)
MIN_BUILDING_M2 = 120.0           # a building with a smaller footprint is left as yard (ours)
FLOORS = 5
CELL = 1.0                        # the lot is laid out on a grid this fine, square to its street (m)
DEPTHS = (10, 12, 14, 16)             # a building's depth front to back, chosen to reach the target footprint (m, ours)
COURT_MIN = 12.0                  # the least courtyard across, inside a courtyard block (m, ours)
NARROWEST = 8.0                   # no building narrower than this (m, ours)
APART = 12.0                      # two new buildings on a lot stand at least this far apart (m, ours)


def frame(meta):
    """Longitude and latitude to survey metres: the inverse of the survey's affine fit (meta.to_latlng)."""
    la, lo = meta["to_latlng"]["lat"], meta["to_latlng"]["lng"]
    A = np.array([[la[0], la[1]], [lo[0], lo[1]]])
    Ai = np.linalg.inv(A)

    def xy(lon, lat):
        x, y = Ai @ np.array([lat - la[2], lon - lo[2]])
        return float(x), float(y)
    return xy


def main(export=EXPORT):
    S = json.load(open(SURVEY))
    SP = json.load(open(STREETS_PLAN))
    E = json.load(open(export))
    xy = frame(S["meta"])
    line_of = lambda cs: LineString([xy(lo, la) for lo, la in cs])
    poly_of = lambda rings: Polygon([xy(lo, la) for lo, la in rings[0]], [[xy(lo, la) for lo, la in r] for r in rings[1:]]).buffer(0)
    league = unary_union([Polygon(r) for r in S["league"]])
    reach = league.buffer(7.0)

    # --- streets
    lines = [LineString(s["line"]) for s in S["streets"]]
    ex = [(line_of(s["line"]), s) for s in E["streets"]]
    etree = shapely.STRtree([g for g, _ in ex])
    corner = {seg["i"] for seg in SP["segments"] if seg["treatment"] == "corner"}
    drawn_row = {}
    for st in S["streets"]:
        drawn_row.setdefault(st["name"], st["row"])
    streets, unmatched = {}, []
    for i, (L, st) in enumerate(zip(lines, S["streets"])):
        if L.length < 1 or not L.intersects(reach) or i in corner:
            continue
        best, share = None, 0.0
        for k in etree.query(L.buffer(MATCH_M)):
            sh = L.intersection(ex[k][0].buffer(MATCH_M)).length / L.length
            if sh > share:
                best, share = ex[k][1], sh
        if best is None or share < MATCH_SHARE:
            unmatched.append(i)
            continue
        bus = bool(best["bus"])
        lanes = int(best["bus_lanes"]) if bus else 0
        why = ((f"a bus runs along it ({'a one-way street' if best['oneway'] == 1 else 'a carriageway of a divided road' if best['oneway'] == 2 else 'a two-way street'}): "
                f"{'one 12 ft bus lane' if lanes == 1 else 'two 12 ft bus lanes'} stay, and nothing else drives it")
               if bus else "no bus runs along it: it keeps a 20 ft path for fire engines, deliveries and moving day, and nothing else drives it")
        streets[str(i)] = {"name": st["name"], "row": drawn_row[st["name"]], "city_class": best["class"], "oneway_code": best["oneway"],
                           "treatment": "bus" if bus else "walking", "bus_lanes": lanes, "why": why, "matched_share": round(share, 2)}

    # --- the drawn street and sidewalk ground (as build.py draws it), and the buildings standing
    by_name = {}
    for s in S["streets"]:
        by_name.setdefault(s["name"], []).append(LineString(s["line"]))
    street_ground = unary_union([ln.buffer(STREET_HALF.get(drawn_row[n], 4.5) + SIDEWALK_W, quad_segs=3, cap_style="flat")
                                 for n, lns in by_name.items() for ln in lns])
    carriage = unary_union([ln.buffer(STREET_HALF.get(drawn_row[n], 4.5), quad_segs=3, cap_style="flat")
                            for n, lns in by_name.items() for ln in lns])
    standing = unary_union([Polygon(b["poly"]).buffer(0) for b in S["buildings"] if len(b["poly"]) >= 3])
    parcels = [(p["gpin"], Polygon(p["poly"]).buffer(0)) for p in S["parcels"] if len(p["poly"]) >= 3]
    ptree = shapely.STRtree([g for _, g in parcels])

    # --- lots: a courtyard building on half of each counted lot
    lots = []
    for lot in E["lots"]:
        raw = poly_of(lot["poly"])
        if raw.is_empty or not league.contains(raw.representative_point()):
            continue
        under = {}
        for k in ptree.query(raw, predicate="intersects"):
            a = parcels[k][1].intersection(raw).area
            if a > 1.0:
                under[parcels[k][0]] = under.get(parcels[k][0], 0.0) + a
        if not under:
            continue
        own = unary_union([g for gp, g in parcels if gp in under])
        ground = raw.intersection(own).difference(street_ground).difference(standing.buffer(CLEAR_OF_BUILDINGS)).buffer(-0.05).buffer(0.05)
        ground = max(polys(ground), key=lambda q: q.area, default=Polygon())
        if ground.area < 50:
            continue
        # The model's floor area on the ground we have: its footprint is half the lot it counted, so where the drawn
        # ground is smaller (the sidewalk, the metre round each building) the ring takes a larger share of it, up to 70%.
        target = min(0.5 * lot["m2"], 0.7 * ground.area)
        grid = lot_grid(ground, street_ground, S["streets"])
        tries = [layout(grid, d, target) for d in DEPTHS]
        parts, courts, foot = min(tries, key=lambda t: abs(t[2] - target))
        if not parts:
            continue
        trees = []
        for c in courts:
            if c.area >= TREE_ROOM:
                h = c.buffer(-BED_R)
                if not h.is_empty:
                    q = max(polys(h), key=lambda g: g.area).representative_point()
                    trees.append((round(q.x, 2), round(q.y, 2)))
        people = lot["people"] * foot / (0.5 * lot["m2"])
        lots.append({
            "parcels": {g: round(a, 1) for g, a in sorted(under.items(), key=lambda kv: -kv[1])},
            "lot_m2": lot["m2"], "model_people": lot["people"], "people": round(people, 2),
            "homes": round(people / E["params"]["people_a_home"], 1),
            "ground_m2": round(ground.area, 1),
            "floors": FLOORS, "height_m": round(FLOORS * FLOOR_M + 0.3, 2),
            "buildings": [[[round(x, 2), round(y, 2)] for x, y in q.exterior.coords] for q in parts],
            "footprint_m2": round(foot, 1),
            "courts": [[[[round(x, 2), round(y, 2)] for x, y in r.coords] for r in [c.exterior, *c.interiors]] for c in courts],
            "court_m2": round(sum(c.area for c in courts), 1),
            "trees": trees,
        })

    # --- parking and driveways in the League: to yard where nothing's built
    def clipped(rings_list):
        out = []
        for rings in rings_list:
            g = poly_of(rings).intersection(league)
            out += [q for q in polys(g) if q.area >= 1.0]
        return out
    parking, drives = clipped(E["parking"]), clipped(E["driveways"])
    ring_xy = lambda q: [[[round(x, 2), round(y, 2)] for x, y in r.coords] for r in [q.exterior, *q.interiors]]

    # --- buses
    near_league = league.buffer(30.0)
    stops = []
    for s in E["stops"]:
        x, y = xy(s["lon"], s["lat"])
        if near_league.contains(Point(x, y)):
            stops.append({"id": s["id"], "x": round(x, 2), "y": round(y, 2), "today_an_hour": s["today_an_hour"],
                          "car_free_an_hour": s["car_free_an_hour"], "routes": s["routes"]})
    view = league.buffer(150.0)
    routes = {}
    for rn, ls in E["routes"].items():
        segs = [[[round(x, 1), round(y, 1)] for x, y in q.coords] for cs in ls
                for q in shapely.get_parts(line_of(cs).intersection(view)) if q.geom_type == "LineString" and q.length > 5]
        if segs:
            routes[rn] = segs

    out = {
        "version": 1,
        "what": "The third change to the baseline: car-free, as the Upcycle the Suburbs model draws it (tools/ghent/carfree.py).",
        "jason": E["jason"],
        "rules": {**E["rules"], "here": " ".join(("streets " + __doc__.split("  streets  ", 1)[1].split("Writes data/ghent")[0]).split())},
        "params": E["params"],
        "source": "jason-edelman.org, upcycle-suburbs/data/output/ghent_carfree_plan.json (upcycle-suburbs/data/scripts/ghent_aerial.py)",
        "sources": E["sources"],
        "streets": streets,
        "unmatched_lines": unmatched,
        "lots": lots,
        "parking": [ring_xy(q) for q in parking],
        "driveways": [ring_xy(q) for q in drives],
        "stops": stops,
        "routes": routes,
    }
    open(OUT, "w").write(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n")
    tr = {}
    for v in streets.values():
        tr[v["treatment"]] = tr.get(v["treatment"], 0) + 1
    print(f"carfree.json: {len(streets)} street lines {tr} ({len(unmatched)} in reach unmatched); {len(lots)} lots, "
          f"{sum(l['people'] for l in lots):,.0f} people (the model's {sum(l['model_people'] for l in lots):,.0f}), {sum(l['homes'] for l in lots):,.0f} homes, "
          f"{sum(len(l['buildings']) for l in lots)} buildings ({sum(l['footprint_m2'] for l in lots):,.0f} m²), "
          f"{sum(len(l['trees']) for l in lots)} courtyard trees; {len(parking)} parking pieces "
          f"({sum(q.area for q in parking):,.0f} m²), {len(drives)} driveways ({sum(q.area for q in drives):,.0f} m²); "
          f"{len(stops)} stops; routes {sorted(routes, key=lambda r: (len(r), r))}")


def lot_grid(ground, street_ground, streets):
    """The lot on a 1 m grid square to the street it fronts (the length-weighted direction of the street lines within
    30 m of it; its least rotated rectangle if none): which of its cells are ground."""
    near = [LineString(st["line"]) for st in streets if LineString(st["line"]).distance(ground) < 30]
    cs = sn = 0.0
    for ln in near:
        xy = list(ln.coords)
        for (ax, ay), (bx, by) in zip(xy, xy[1:]):
            L = math.hypot(bx - ax, by - ay)
            t = math.atan2(by - ay, bx - ax) * 4          # a street's direction, the same every quarter turn
            cs += L * math.cos(t); sn += L * math.sin(t)
    if cs or sn:
        ang = math.degrees(math.atan2(sn, cs) / 4)
    else:
        xy = list(ground.minimum_rotated_rectangle.exterior.coords)
        e = max(((xy[i], xy[i + 1]) for i in range(4)), key=lambda ab: math.dist(*ab))
        ang = math.degrees(math.atan2(e[1][1] - e[0][1], e[1][0] - e[0][0]))
    c0 = ground.centroid
    g = shapely.affinity.rotate(ground, -ang, origin=c0)
    x0, y0, x1, y1 = g.bounds
    nx, ny = int(math.ceil((x1 - x0) / CELL)), int(math.ceil((y1 - y0) / CELL))
    cx = x0 + (np.arange(nx) + 0.5) * CELL
    cy = y0 + (np.arange(ny) + 0.5) * CELL
    gx, gy = np.meshgrid(cx, cy)
    free = shapely.contains_xy(g, gx, gy)
    return {"ground": ground, "street_ground": street_ground, "ang": ang, "c0": c0, "x0": x0, "y0": y0, "free": free}


def max_rect(A):
    """The largest rectangle of True cells in A, as (first row, last row, first column, last column), or None."""
    h = np.zeros(A.shape[1], int)
    best, at = 0, None
    for j in range(A.shape[0]):
        h = np.where(A[j], h + 1, 0)
        stack = []
        for i in range(len(h) + 1):
            cur = h[i] if i < len(h) else 0
            start = i
            while stack and stack[-1][1] >= cur:
                si, sh = stack.pop()
                if sh * (i - si) > best:
                    best, at = sh * (i - si), (j - sh + 1, j, si, i - 1)
                start = si
            stack.append((start, cur))
    return at


def layout(grid, d, target):
    """Buildings in the largest clean rectangle of ground left, one at a time, until the footprint reaches the target or
    no rectangle NARROWEST across is left: in a rectangle wide enough for a courtyard COURT_MIN across inside buildings
    d deep, a courtyard block, opened by a gate GATE_M wide in the middle of the side nearest a street; in a narrower
    one, a bar d deep along its long side nearest a street (the whole rectangle, where it's no wider than d +
    NARROWEST). Each building takes its ground and APART round it from what's left. Every wall straight, every corner
    square. Returns the buildings (simple polygons, anticlockwise), the courtyards (the ground the buildings leave), and
    the footprint."""
    ground, street_ground, ang, c0 = grid["ground"], grid["street_ground"], grid["ang"], grid["c0"]
    X0, Y0, free = grid["x0"], grid["y0"], grid["free"].copy()
    world = lambda q: shapely.affinity.rotate(q, ang, origin=c0)      # noqa: E731
    n_min, m = int(round(NARROWEST / CELL)), int(round(APART / CELL))
    parts, foot = [], 0.0
    while foot < target:
        at = max_rect(free)
        if at is None or min(at[1] - at[0] + 1, at[3] - at[2] + 1) < n_min:
            break
        j0, j1, i0, i1 = at
        x0, y0, x1, y1 = X0 + i0 * CELL, Y0 + j0 * CELL, X0 + (i1 + 1) * CELL, Y0 + (j1 + 1) * CELL
        r = shapely.box(x0, y0, x1, y1)
        w, h = x1 - x0, y1 - y0
        sides = {"s": shapely.box(x0, y0, x1, y0 + d), "n": shapely.box(x0, y1 - d, x1, y1),
                 "w": shapely.box(x0, y0, x0 + d, y1), "e": shapely.box(x1 - d, y0, x1, y1)}
        street_side = min(sides, key=lambda k: world(sides[k]).centroid.distance(street_ground))
        if min(w, h) >= 2 * d + COURT_MIN:
            b = r.difference(shapely.box(x0 + d, y0 + d, x1 - d, y1 - d))
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            gate = {"s": shapely.box(mx - GATE_M / 2, y0 - 1, mx + GATE_M / 2, y0 + d + 1),
                    "n": shapely.box(mx - GATE_M / 2, y1 - d - 1, mx + GATE_M / 2, y1 + 1),
                    "w": shapely.box(x0 - 1, my - GATE_M / 2, x0 + d + 1, my + GATE_M / 2),
                    "e": shapely.box(x1 - d - 1, my - GATE_M / 2, x1 + 1, my + GATE_M / 2)}[street_side]
            b = b.difference(gate)
        elif min(w, h) <= d + NARROWEST:
            b = r
        else:
            long_sides = ("s", "n") if w >= h else ("w", "e")
            b = sides[min(long_sides, key=lambda k: world(sides[k]).centroid.distance(street_ground))]
        bx0, by0, bx1, by1 = b.bounds                    # the building's cells and APART round them are taken
        free[max(0, int(round((by0 - Y0) / CELL)) - m): int(round((by1 - Y0) / CELL)) + m,
             max(0, int(round((bx0 - X0) / CELL)) - m): int(round((bx1 - X0) / CELL)) + m] = False
        for q in polys(world(b)):
            if q.area >= MIN_BUILDING_M2:
                q = orient_ccw(Polygon([(round(x, 3), round(y, 3)) for x, y in q.exterior.coords]))
                if q.is_valid:
                    parts.append(q)
                    foot += q.area
    courts = [c for c in polys(ground.difference(unary_union(parts)) if parts else ground) if c.area >= 1.0]
    return parts, courts, foot


def orient_ccw(q):
    return shapely.geometry.polygon.orient(q, 1.0)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else EXPORT)
