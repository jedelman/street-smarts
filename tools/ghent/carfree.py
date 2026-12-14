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
           and sidewalks, and 1 m round every building). On it, a courtyard building five floors high on half the ground,
           round a courtyard held in common (ghent_aerial.py's rule), opened to the nearest street by a gate 4 m wide
           (ours), with a tree at the courtyard's heart where there's room (ours).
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
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points, unary_union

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
MIN_BUILDING_M2 = 15.0            # a sliver of the ring smaller than this is left as courtyard
FLOORS = 5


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
        lo_d, hi_d = 0.0, math.sqrt(ground.area)
        for _ in range(30):
            d = (lo_d + hi_d) / 2
            if layout(ground, d, street_ground)[2] < target:
                lo_d = d
            else:
                hi_d = d
        parts, courts, foot = layout(ground, hi_d, street_ground)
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


def layout(ground, d, street_ground):
    """A ring d deep round the ground's edge, the courtyard inside, cut open by a gate 4 m wide from each courtyard to
    the nearest street (and, where a cut leaves a ring whole, from each hole that's left): the buildings (simple
    polygons, anticlockwise), the courtyards, and the buildings' footprint."""
    inner = ground.buffer(-d)
    bldg = ground.difference(inner)
    far = math.sqrt(ground.area) * 2 + 10

    def gate(p, away=False):
        _, near = nearest_points(p, street_ground)
        dx, dy = near.x - p.x, near.y - p.y
        n = math.hypot(dx, dy) or 1.0
        ux, uy = (dx / n, dy / n) if not away else (-dx / n, -dy / n)
        return LineString([(p.x, p.y), (p.x + ux * far, p.y + uy * far)]).buffer(GATE_M / 2, cap_style="flat")
    for c in polys(inner):
        if c.area >= 1.0:
            bldg = bldg.difference(gate(c.representative_point()))
    for away in (False, True, True):
        holes = [h for h in (Polygon(r).buffer(0) for q in polys(bldg) for r in q.interiors) if h.area >= 4.0]  # smaller: filled
        if not holes:
            break
        for h in holes:
            bldg = bldg.difference(gate(h.representative_point(), away))
    parts = [orient_ccw(Polygon(q.exterior).simplify(0.15)) for q in polys(bldg) if q.area >= MIN_BUILDING_M2]
    parts = [q for q in parts if q.is_valid and not q.is_empty]
    courts = [c for c in polys(ground.difference(unary_union(parts)) if parts else ground) if c.area >= 1.0]
    return parts, courts, sum(q.area for q in parts)


def orient_ccw(q):
    return shapely.geometry.polygon.orient(q, 1.0)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else EXPORT)
