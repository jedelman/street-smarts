#!/usr/bin/env python3
"""What the front page's drawing is made from: the plan, as the pipeline makes it, in metres east and north of the site's middle.

    python tools/front/plan.py            writes public/front/plan.json
    python tools/front/plan.py --check    fails if that file isn't what the plan would give today

It reads target/vibe-render/clean_baseline.json and .glb (scripts/vibe-render.sh makes them), for the shops the render opens,
and data/front/today.json, for whose land each block is on and what stands there. `facts` holds every count the page says out
loud; tools/front/words.mjs holds the page to them.

Homes are the floors given to living x 85% usable / 900 sq ft, desks the floors given to work x 85% / 12 m2: the walk's own rules
(public/sparrow/flows.js)."""
import collections, json, math, random, struct, sys
from pathlib import Path
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/front/plan.json"
LNG0, LAT0 = -76.2057, 36.8526
KX, KY = 111320.0 * math.cos(math.radians(LAT0)), 110540.0
SF, ACRE = 10.7639, 4046.86
TREES = {"Baldcypress": 1, "Loblolly Pine": 2, "Eastern Redcedar": 2, "Eastern Redbud": 3, "Flowering Dogwood": 4, "Downy Serviceberry": 4,
         "Southern Live Oak": 5, "Southern Magnolia": 5, "American Holly": 5}
r1 = lambda v: round(v, 1)
xy = lambda p: ((p["lng"] - LNG0) * KX, (p["lat"] - LAT0) * KY)


def poly(p):
    parts = [Polygon([xy(a) for a in q["outer"]], [[xy(a) for a in h] for h in q.get("holes") or [] if len(h) > 2]).buffer(0)
             for q in p.get("parts") or [p] if len(q["outer"]) > 2]
    return unary_union([g for g in parts if not g.is_empty]) if parts else Polygon()


def flat(rs):
    return unary_union([Polygon(list(zip(r[0][::2], r[0][1::2])), [list(zip(h[::2], h[1::2])) for h in r[1:]]).buffer(0) for r in rs])


def rings(g, tol, smallest=15):
    out = []
    for q in g.geoms if hasattr(g, "geoms") else [g]:
        if q.geom_type != "Polygon" or q.area < smallest:
            continue
        q = q.simplify(tol)
        if not q.is_empty:
            out.append([[c for p in r.coords[:-1] for c in (r1(p[0]), r1(p[1]))] for r in [q.exterior, *(h for h in q.interiors if Polygon(h).area > 40)]])
    return out


def shops_by_building(glb):
    raw = glb.read_bytes()
    n = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20:20 + n])
    t = g["nodes"][0]["extras"]["streetSmarts"]
    w = t["detail"]["walls"]
    v, nf = g["bufferViews"][w["bufferView"]], len(w["fields"])
    vals = struct.unpack_from(f"<{w['count'] * nf}f", raw, 20 + n + 8 + v.get("byteOffset", 0))
    return collections.Counter(t["strings"][int(vals[row[0] * nf + 8])] for row in t["detail"]["shops"]["rows"])


def make():
    random.seed(42)
    b = json.loads((ROOT / "target/vibe-render/clean_baseline.json").read_text())
    today = json.loads((ROOT / "data/front/today.json").read_text())
    city, standing = flat(today["city_land"]), flat(today["standing"])
    # The site, whole: the pipeline cuts it into blocks, and the survey it starts from keeps the outline.
    first = json.loads((ROOT / "data/eastside-baseline.json").read_text())
    site = next(poly(p["polygon"]) for p in first["parcels"] if p["id"] == "MILITARY_CIRCLE_ASSEMBLED")
    shops = shops_by_building(ROOT / "target/vibe-render/clean_baseline.glb")
    block = lambda s: int(s.split("BLOCK_")[1].split("_")[0])
    spaces = [(o, poly(o["polygon"])) for o in b["open_space"]]
    court = {block(o["id"]): g for o, g in spaces if "P107_courtyard" in o["id"]}
    squares = [g for o, g in spaces if o["id"].startswith("chain_square")]
    greens = [g for o, g in spaces if o["kind"] == "park"]
    cover = lambda *kinds: unary_union([poly(g["polygon"]) for g in b["ground_cover"] if g["kind"] in kinds])

    B, K = [], {}
    for q in b["buildings"]:
        g, k = poly(q["polygon"]), block(q["parcel_id"])
        ring = [xy(p) for p in q["polygon"]["outer"]]
        ring = ring[:-1] if ring[0] == ring[-1] else ring
        use = "".join({"play": "s", "work": "w", "live": "l"}[u] for u in q["floor_uses"])
        row = q["row"]
        B.append(dict(k=k, a=g.area, g=g, u=use, f=q["floors"], out=[k, q["floors"], [r1(c) for p in ring for c in p], row["front"] if row["front"] is not None else -1,
                                                                     row["court_walls"], row["party_walls"], q["finish"]["wall"], q["finish"]["trim"], use, q["id"][-3:]]))
        t = K.setdefault(k, dict(home=0, desk=0, shops=0, n=0, top=0, g=[]))
        t["home"] += use.count("l") * g.area * .85 * SF / 900
        t["desk"] += use.count("w") * g.area * .85 / 12
        t["shops"] += shops[q["id"]]
        t["n"] += 1
        t["top"] = max(t["top"], q["floors"])
        t["g"].append(g)
    for k, t in K.items():
        u = unary_union(t["g"] + ([court[k]] if k in court else [])).buffer(3).buffer(-3)
        ours, built = u.intersection(city).area / u.area, u.intersection(standing).area / u.area
        road = Polygon(list(zip(today["ring"][::2], today["ring"][1::2])))
        # 1: empty pavement on city land outside the old ring road. 2: other empty pavement on city land. 3: city land with the mall on it. 4: somebody else's, in part or whole.
        t["stage"] = 4 if ours <= .94 else 3 if not (ours > .995 and built < .01) else 1 if u.intersection(road).area / u.area < .05 else 2
        t["at"] = u.centroid

    folk = []
    def people(g, n):
        x0, y0, x1, y1 = g.bounds
        got = 0
        while got < n:
            p = Point(random.uniform(x0, x1), random.uniform(y0, y1))
            if g.contains(p):
                folk.extend((r1(p.x), r1(p.y)))
                got += 1
    for k in sorted(court):
        if not (g := court[k].buffer(-3.2)).is_empty:
            people(g, max(3, int(court[k].area / 70)))
    for g in squares:
        people(g.buffer(-1.5), max(4, int(g.area / 55)))

    homes, desks = sum(t["home"] for t in K.values()), sum(t["desk"] for t in K.values())
    floor = collections.Counter()
    for y in B:
        for c in y["u"]:
            floor[c] += y["a"]
    near = unary_union(squares)
    live = lambda ys: sum(y["u"].count("l") * y["a"] for y in ys)
    stage = lambda s: [t for t in K.values() if t["stage"] == s]
    corner = K[42]
    facts = dict(
        acres=site.area / ACRE, city_acres=city.intersection(site).area / ACRE, parking_acres=today["parking_acres"],
        buildings=len(B), blocks=len(K), courts=len(court), squares=len(squares), greens=len(greens),
        homes=homes, desks=desks, shops=sum(t["shops"] for t in K.values()), people=homes * 2.27, homes_a_court=homes / len(court),
        court_acres=sorted(g.area for g in court.values())[len(court) // 2] / ACRE,
        four_to_six=sum(4 <= y["f"] <= 6 for y in B) / len(B), shops_below=sum(y["u"][0] == "s" for y in B) / len(B),
        near_a_square=live([y for y in B if y["g"].centroid.distance(near) <= 100]) / live(B), low_enough=live([y for y in B if y["f"] <= 4]) / live(B),
        floor={k: floor[c] / sum(floor.values()) for k, c in (("homes", "l"), ("work", "w"), ("shops", "s"))},
        corner=dict(buildings=corner["n"], shops=corner["shops"], desks=corner["desk"], homes=corner["home"]),
        stages=[dict(blocks=len(stage(s)), homes=sum(t["home"] for t in stage(s)), desks=sum(t["desk"] for t in stage(s))) for s in (1, 2, 3, 4)])
    tidy = lambda v: {k: tidy(x) for k, x in v.items()} if isinstance(v, dict) else [tidy(x) for x in v] if isinstance(v, list) else round(v, 3) if isinstance(v, float) else v

    return dict(
        facts=tidy(facts), site=rings(site, .4), squares=rings(unary_union(squares), .3), greens=rings(unary_union(greens), .4), marsh=rings(cover("marsh"), .4), water=rings(cover("pond", "stream"), .3),
        courts={str(k): rings(court[k], .3)[0][0] for k in sorted(court)},
        lanes=[[{"paving_stones": 1, "asphalt": 2}.get(s["surface"], 0), s["row_width_m"], [r1(c) for a in s["centerline"] for c in xy(a)]] for s in b["streets"]],
        trees=[v for t in b["trees"] for v in (*map(r1, xy(t["location"])), r1(t["crown_radius_m"]), r1(t["height_m"]), TREES.get(t.get("species"), 0))],
        folk=folk, ring=today["ring"],
        blocks=[[k, t["stage"], [round(t["home"]), round(t["desk"]), t["shops"]], t["n"], round(court[k].area) if k in court else 0, t["top"], r1(t["at"].x), r1(t["at"].y)] for k, t in sorted(K.items())],
        buildings=[y["out"] for y in sorted(B, key=lambda y: y["k"])])


if __name__ == "__main__":
    line = lambda v: json.dumps(v, separators=(",", ":"))
    d = make()
    text = "{\n" + ",\n".join(f"{line(k)}:{line(v)}" for k, v in d.items() if k != "buildings") + ',\n"buildings":[\n' + ",\n".join(map(line, d["buildings"])) + "\n]}\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit("public/front/plan.json isn't today's plan. Run tools/front/plan.py, look at the front page, and commit it.")
        print("the front page draws today's plan")
    else:
        OUT.write_text(text)
        print(json.dumps(d["facts"], indent=1), len(text), "bytes")
