"""
build.py: Downtown, Unsprawled's model and site files, from the survey (facts) and the massing (choices).

Writes, in the contract every street-smarts site shares (public/sites/README.md):
  public/sites/downtown-2100/model.glb     the ground (streets, lots, courtyards, lanes, groves, marsh), the water, every
                                           new building (a perimeter block and its mews, four floors, five on a few
                                           downtown, over a raised ground floor), the buildings that stay as the City maps them, the
                                           groves' oaks and pecans, facts for every block, the tour's waypoints, and
                                           the windows and doors on every new building's street side (the engine's
                                           frontage detail, drawn near the sparrow)
  public/sites/downtown-2100/site.json     the bundle
  public/sites/downtown-2100/numbers.json  the massing's counts (tools/downtown/mass.py)

Data inferred where not provided (ours): every new building's form (mass.py's rules); wall colours (Tidewater brick,
a draw per block); the windows and doors (a bay every BAY metres on the street side, a door every few bays); the
groves' rows, spacing and the trees' sizes; the marsh's colour; the bank's depth.

Run:  tools/vibe-render/.venv/bin/python3 tools/downtown/build.py [--check]
      --check: rebuild the model and fail if the committed site.json or numbers.json differ (no network).
"""

import json
import math
import os
import sys

import numpy as np
from shapely.geometry import Point, Polygon, box as sbox
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

import importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../vibe-render"))
import pack_glb    # noqa: E402
_spec = importlib.util.spec_from_file_location("ghent_build", os.path.join(HERE, "../ghent/build.py"))
G = importlib.util.module_from_spec(_spec)  # Ghent's Unpacked, Geo, gl, h01, Y and its colour table
_spec.loader.exec_module(G)
_spec = importlib.util.spec_from_file_location("downtown_mass", os.path.join(HERE, "mass.py"))
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)

ROOT = M.ROOT
SITE_DIR = os.path.join(ROOT, "public/sites/downtown-2100")
WATER_Y = -0.9
CAMERA_YFOV = 1.0

G.COLORS.update({
    "dt_street": "#5b5852", "dt_lot": "#8d8a7d", "dt_lane": "#7a7b7d", "dt_green": "#7f9551", "dt_grove": "#6f6a40",
    "dt_marsh": "#a39462", "dt_kept": "#8a8579", "dt_park": "#76904c", "dt_plinth": "#8e8576", "dt_shop": "#5e4c40",
    "dt_roof": "#6d6760", "dt_mews_roof": "#5f5b55", "dt_kept_wall": "#b5afa2", "dt_kept_roof": "#8b867c",
    "dt_brick1": "#8f4c37", "dt_brick2": "#a0603f", "dt_brick3": "#7a3b2c", "dt_buff": "#c2a27a", "dt_cream": "#d9ccb0",
    "dt_mews1": "#b07a5a", "dt_mews2": "#c9a982", "dt_mews3": "#9c6a4e",
})
BRICKS = ["dt_brick1", "dt_brick1", "dt_brick2", "dt_brick3", "dt_buff", "dt_cream"]
MEWS = ["dt_mews1", "dt_mews2", "dt_mews3"]
BAY = 3.6           # a window bay on a street wall, metres (ours)
WIN_W, WIN_H, SILL = 1.3, 1.8, 0.85
SHOP_W, SHOP_H = 2.6, 2.5   # a shopfront's display glass
DOOR_W, DOOR_H = 1.15, 2.4
HAGUE = os.path.join(ROOT, "data/ghent/water.json")       # tools/ghent/water.py: the body it names the Hague
GHENT_SURVEY = os.path.join(ROOT, "data/ghent/survey.json")  # its frame's affine to latitude and longitude
TREE_COLORS = {"oak": "#55663a", "pecan": "#6b7a3e"}  # crowns turning, a shade apart (ours)


def polys(g):
    return M.polys(g)


def flat(geo, g, y):
    for q in polys(g):
        if q.area > 0.5:
            geo.flat(orient(q, 1.0), y)


def prism(geo, g, y0, y1, roof_geo=None):
    """Walls round every ring of g from y0 to y1, each facing away from the solid (so a courtyard's walls face into
    the courtyard), and (if roof_geo) a flat roof at y1."""
    for q in polys(g):
        q = q.simplify(0.15)
        if q.is_empty or q.area < 2 or q.geom_type != "Polygon":
            continue
        q = orient(q, 1.0)  # exterior anticlockwise, holes clockwise: the solid lies to the left of every ring
        for r in [q.exterior, *q.interiors]:
            cs = list(r.coords)
            for (x1, z1), (x2, z2) in zip(cs, cs[1:]):
                d = math.hypot(x2 - x1, z2 - z1)
                if d < 0.05:
                    continue
                nx, ny = (z2 - z1) / d, -(x2 - x1) / d  # right of the ring: away from the solid
                geo.face([[x1, y0, -z1], [x2, y0, -z2], [x2, y1, -z2], [x1, y1, -z1]], [nx, 0.0, -ny])
        if roof_geo is not None:
            roof_geo.flat(q, y1)


def look_quat(eye, look):
    f = np.array(look, float) - np.array(eye, float)
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    m = np.column_stack([r, u, -f])
    qw = math.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    qx = math.copysign(math.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
    qy = math.copysign(math.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
    qz = math.copysign(math.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
    return [round(qx, 6), round(qy, 6), round(qz, 6), round(qw, 6)]


def main(check=False):
    S, Q = M.load()
    blocks, out, extra, water = M.plan(S, Q)
    summ = M.summary(out, extra)
    lon0, lat0 = S["centre"]
    kx, ky = S["k"]
    b = S["box"]
    frame = sbox((b["w"] - lon0) * kx, (b["s"] - lat0) * ky, (b["e"] - lon0) * kx, (b["n"] - lat0) * ky)
    U = G.Unpacked()
    U.gltf["asset"]["generator"] = "street-smarts tools/downtown/build.py"
    facts = {}

    # The ground: streets everywhere but the water, then each block's lot by what it becomes.
    g = G.Geo(); flat(g, frame.difference(water), G.Y["street"])
    U.node("street:all", {"group": "streets", "kind": "street", "source": "streets"}, {"dt_street": g})
    facts["streets"] = {"name": "a street", "answer": ["A street, where the City's parcels leave room between them. "
                        "Its width is the City's; what it carries in the Unsprawled city isn't drawn yet."]}
    w = G.Geo(); flat(w, water.intersection(frame), WATER_Y)
    U.node("water:all", {"group": "water", "kind": "water", "source": "water"}, {"water": w})
    facts["water"] = {"name": "the water", "answer": ["Open water, where the City's GIS maps it today (its Water layer)."]}

    btrees = []
    dwalls, dopen = [], []

    def street_side(r, src):
        """The windows and doors on a city block's street walls (each exterior edge of its ring), floor by floor."""
        f = r["floors"]
        shop = r["shop"].buffer(0.6) if not r["shop"].is_empty else None
        for q in polys(r["ring"]):
            q = q.simplify(0.15)
            if q.is_empty or q.area < 2 or q.geom_type != "Polygon":
                continue
            cs = list(orient(q, 1.0).exterior.coords)
            for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
                L = math.hypot(x2 - x1, y2 - y1)
                if L < 2.6:
                    continue
                ux, uy = (x2 - x1) / L, (y2 - y1) / L
                nx, ny = uy, -ux  # right of the ring: the street side
                mid_in = Point((x1 + x2) / 2 - nx * 1.0, (y1 + y2) / 2 - ny * 1.0)
                is_shop = shop is not None and shop.contains(mid_in)
                wi = len(dwalls)
                dwalls.append({"ax": x1, "ay": y1, "dx": ux, "dy": uy, "nx": nx, "ny": ny, "length": L,
                               "public": True, "on_hole": False, "building": src})
                n = max(1, int((L - 1.2) // BAY))
                off = (L - n * BAY) / 2
                for k in range(n):
                    at = off + BAY * (k + 0.5)
                    for fl in range(f):
                        base = M.PLINTH + fl * M.FLOOR_H
                        if fl == 0 and is_shop:
                            if k % 3 == 1:
                                dopen.append({"wall": wi, "kind": "door", "floor": 0, "along": at, "z": base, "width": DOOR_W + 0.2, "height": DOOR_H + 0.2})
                            else:
                                dopen.append({"wall": wi, "kind": "window", "floor": 0, "along": at, "z": base + 0.35, "width": SHOP_W, "height": SHOP_H})
                        elif fl == 0 and k % 4 == 2:
                            dopen.append({"wall": wi, "kind": "door", "floor": 0, "along": at, "z": base, "width": DOOR_W, "height": DOOR_H})
                        else:
                            dopen.append({"wall": wi, "kind": "window", "floor": fl, "along": at, "z": base + SILL, "width": WIN_W, "height": WIN_H})

    bpolys = [(bb, M.P(bb["rings"])) for bb in S["buildings"]]
    from shapely import STRtree
    btree = STRtree([q for _, q in bpolys])
    for r in out:
        blk = blocks[r["id"]]
        st = r["status"]
        src = f"block:{r['id']}"
        where = f" in {r['league']}" if r["league"] else ""
        ground = G.Geo()
        if st == "city":
            prims = {}
            flat(ground, blk, G.Y["lot"])
            green = G.Geo(); flat(green, r["green"], G.Y["lot"] + 0.03)
            U.node(f"{src}:ground", {"group": "ground", "kind": "courtyard", "source": src}, {"dt_lane": ground, "dt_green": green})
            f = r["floors"]
            top = M.PLINTH + f * M.FLOOR_H
            brick = BRICKS[int(G.h01(r["id"], "brick") * len(BRICKS)) % len(BRICKS)]
            walls_b, walls_p, walls_s, roof = G.Geo(), G.Geo(), G.Geo(), G.Geo()
            ring, shop = r["ring"], r["shop"]
            homes = ring.difference(shop) if not shop.is_empty else ring
            prism(walls_p, ring, 0.0, M.PLINTH)
            prism(walls_s, shop, M.PLINTH, M.PLINTH + M.FLOOR_H)
            prism(walls_b, homes, M.PLINTH, M.PLINTH + M.FLOOR_H)
            prism(walls_b, ring, M.PLINTH + M.FLOOR_H, top, roof)
            prims = {"dt_plinth": walls_p, "dt_shop": walls_s, brick: walls_b, "dt_roof": roof}
            if not r["mews"].is_empty and f > 1:
                mw, mr = G.Geo(), G.Geo()
                prism(mw, r["mews"], 0.0, M.PLINTH, None)
                prism(mw, r["mews"], M.PLINTH, M.PLINTH + (f - 1) * M.FLOOR_H, mr)
                prims[MEWS[int(G.h01(r["id"], "mews") * 3) % 3]] = mw
                prims["dt_mews_roof"] = mr
            uses = ("p" if r["shop_area"] > 1 else "l") + "l" * (f - 1)
            U.node(src, {"group": "buildings", "kind": "building", "source": src, "typology": "perimeter block",
                         "floors": f, "uses": uses, "area": round(r["gfa"])}, prims)
            lines = [f"About {round(r['people'], -1):,.0f} people live on this block in the Unsprawled model; about "
                     f"{round(r['today'], -1):,.0f} live on its ground today (the model's squares, shared by area).",
                     f"{f} floors over a ground floor raised 1 m, round a courtyard" +
                     (", with a second, lower ring of mews houses on a lane inside it." if not r["mews"].is_empty else "."),
                     f"Floor area {round(r['gfa']):,} m² on a lot of {round(r['area']):,} m² (FAR {r['gfa'] / r['area']:.1f})."]
            if r["shop_area"] > 1:
                lines.append("Along the arterial its ground floor is shops and work, not homes.")
            if r["got"] > 0.5:
                lines.append(f"About {round(r['got'], -1):,.0f} of its people came from blocks that would otherwise have gone over four floors.")
            if r.get("fifth", 0) > 0.5:
                lines.append(f"Its fifth floor holds about {round(r['fifth'], -1):,.0f} people four floors couldn't fit "
                             "anywhere in the box (Jason: \"Five floors is okay, especially downtown!\").")
            if r["sent"] > 0.5:
                lines.append(f"About {round(r['sent'], -1):,.0f} people the model put here live on other blocks: four floors couldn't hold them.")
            if not r["towers"].is_empty:
                lines.append("Its tall buildings stay as they stand, and the new building goes round them.")
            facts[src] = {"name": f"a block{where}", "arrival": f"A {f}-floor block{where}.", "answer": lines}
            street_side(r, src)
            towers = [q for j in btree.query(blk) for bb, q in [bpolys[j]] if (bb["h"] or 0) > M.TALL_M and blk.contains(q.representative_point())]
            if towers:
                kw, kr = G.Geo(), G.Geo()
                for q, bb in ((q, bb) for j in btree.query(blk) for bb, q in [bpolys[j]] if (bb["h"] or 0) > M.TALL_M and blk.contains(q.representative_point())):
                    prism(kw, q, 0.0, bb["h"], kr)
                U.node(f"{src}:towers", {"group": "kept", "kind": "building", "source": f"{src}:towers", "typology": "stays"},
                       {"dt_kept_wall": kw, "dt_kept_roof": kr})
                facts[f"{src}:towers"] = {"name": "a tower that stays", "answer": ["A building over 15 m, as the City maps it "
                                          "(its footprint and recorded height). The Unsprawled city keeps its towers and adds none."]}
        elif st in ("grove", "marsh"):
            flat(ground, blk, G.Y["lot"] - (0.25 if st == "marsh" else 0))
            U.node(f"{src}:ground", {"group": "ground", "kind": st, "source": src}, {"dt_grove" if st == "grove" else "dt_marsh": ground})
            if st == "grove":
                facts[src] = {"name": "a grove", "arrival": "Into the groves.", "answer": [
                    "Given back: the Unsprawled model returns this ground when its people move closer in. Oak and pecan, "
                    "planted in rows (Jason: \"Dryland should be oak and pecan agroforestry\"); the rows, 13 m apart with a tree "
                    "every 11 m, are ours.", f"About {round(r['today'], -1):,.0f} people live on this ground today."]}
                # Rows 12 m apart, a tree every 10 m along them, a little jitter (ours).
                minx, miny, maxx, maxy = blk.bounds
                inner = blk.buffer(-3)
                for yy in np.arange(miny + 6, maxy, 13.0):
                    for xx in np.arange(minx + 5 + (6 if int(yy / 13) % 2 else 0), maxx, 11.0):
                        jx, jy = (G.h01(xx, yy, "jx") - 0.5) * 2.5, (G.h01(xx, yy, "jy") - 0.5) * 2.5
                        if not inner.contains(Point(xx + jx, yy + jy)):
                            continue
                        form = "pecan" if G.h01(xx, yy, "sp") < 0.4 else "oak"
                        u = G.h01(xx, yy, "h")
                        h = (15 + 6 * u) if form == "pecan" else (13 + 6 * u)
                        cr = 5.0 + 1.5 * G.h01(xx, yy, "r")
                        btrees.append({"x": round(xx + jx, 2), "y": round(yy + jy, 2), "form": form, "id": f"tree:{len(btrees)}",
                                       "height_m": round(h, 1), "crown_radius_m": round(cr, 2),
                                       "typology": "a pecan" if form == "pecan" else "an oak", "floors": None})
            else:
                facts[src] = {"name": "marsh", "arrival": "Onto the marsh.", "answer": [
                    "Given back, and below the model's 2100 line (2.10 m above the datum): the tide's ground, left to the "
                    "marsh.", f"About {round(r['today'], -1):,.0f} people live on this ground today."]}
        else:
            park = r.get("why") == "a park"
            flat(ground, blk, G.Y["lot"])
            U.node(f"{src}:ground", {"group": "ground", "kind": "park" if park else "lot", "source": src},
                   {"dt_park" if park else "dt_kept": ground})
            kw, kr = G.Geo(), G.Geo()
            n = 0
            for j in btree.query(blk):
                bb, q = bpolys[j]
                if blk.contains(q.representative_point()):
                    h = bb["h"] or (3.0 if bb["type"] == "garage" else 7.0)
                    prism(kw, q, 0.0, h, kr)
                    n += 1
            if n:
                U.node(f"{src}:kept", {"group": "kept", "kind": "building", "source": src, "typology": "stays"},
                       {"dt_kept_wall": kw, "dt_kept_roof": kr})
            why = r.get("why")
            facts[src] = {"name": "a park" if park else f"a block that stays{where}", "answer": [
                ("A park, as OpenStreetMap maps it; the people the model put here live on the blocks round it." if park else
                 f"Left as it stands{': ' + why if why else ''}. Its buildings are the City's footprints at their recorded heights "
                 "(7 m where none is recorded).")]}

    gltf, binc = U.packed()
    gltf, binc = pack_glb.add_trees(gltf, binc, btrees, colors=TREE_COLORS)
    gltf, binc = pack_glb.add_detail(gltf, binc, {"walls": dwalls, "openings": dopen, "shops": []})
    table = gltf["nodes"][0]["extras"]["streetSmarts"]
    facts["group:trees"] = {"name": "{typology|a tree}", "answer": ["Oak or pecan, in the groves on the given-back ground: "
                            "Jason's choice of trees; the rows, spacing and sizes (about a lifetime's growth) are ours."]}
    table["facts"] = facts
    table["water"] = {"version": 1, "level": WATER_Y, "rings": [
        [c for x, y in list(orient(q, 1.0).exterior.coords)[:-1] for c in (round(x, 2), round(-y, 2))]
        for q in polys(water.intersection(frame))]}
    table["site"] = {"id": "downtown-2100", "pipeline": "massing (tools/downtown)", "inferred": [
        "every new building's form", "wall colours", "windows and doors", "the groves' rows and trees", "the marsh's colour"]}

    # Waypoints: where to stand (a sparrow's eye, 2.2 m up, on the street) and what to look at.
    from shapely.geometry import LineString
    street_lines = [LineString(st["line"]) for st in S["streets"] if len(st["line"]) > 1]
    stree = STRtree(street_lines)

    def stand_for(r, back=28.0, ahead=14.0):
        """A sparrow's stand on the centre line of the street nearest the block, `back` metres along it from the
        point nearest the block's middle, looking `ahead` metres past that point and a few metres in toward the block:
        the street in perspective with the block along one side."""
        blk = blocks[r["id"]]
        c = blk.centroid
        line = street_lines[int(stree.nearest(blk))]
        s0 = line.project(c)
        p = line.interpolate(s0)
        a, b2 = line.interpolate(max(0, s0 - 4)), line.interpolate(min(line.length, s0 + 4))
        tx, ty = b2.x - a.x, b2.y - a.y
        d = math.hypot(tx, ty) or 1
        tx, ty = tx / d, ty / d
        if s0 - back < 0 and s0 + back <= line.length:
            tx, ty = -tx, -ty  # stand where the line runs on
        sx, sy = p.x - tx * back, p.y - ty * back
        ox, oy = c.x - p.x, c.y - p.y
        od = math.hypot(ox, oy) or 1
        lx, ly = p.x + tx * ahead + ox / od * 8, p.y + ty * ahead + oy / od * 8
        return (sx, sy), (lx, ly)

    def local(lon, lat):
        return ((lon - lon0) * kx, (lat - lat0) * ky)
    # The Hague: the body tools/ghent/water.py names, from Ghent's frame (its affine to latitude and longitude) to ours.
    hague = Polygon()
    try:
        GW, GS = json.load(open(HAGUE)), json.load(open(GHENT_SURVEY))
        A, B = GS["meta"]["to_latlng"]["lat"], GS["meta"]["to_latlng"]["lng"]
        to_ours = lambda x, y: local(B[0] * x + B[1] * y + B[2], A[0] * x + A[1] * y + A[2])
        hague = unary_union([Polygon([to_ours(*xy) for xy in poly[0]]) for bd in GW["bodies"] if bd["name"] == "the Hague"
                             for poly in bd["polygons"]])
    except (OSError, KeyError):
        pass
    city = [r for r in out if r["status"] == "city"]
    def busiest(rows):
        rows = list(rows)
        return max(rows, key=lambda r: r["people"]) if rows else None
    stops = []
    picks = [("hague", "By the Hague", busiest(r for r in city if not hague.is_empty and blocks[r["id"]].distance(hague) < 120)),
             ("ghent", "Ghent", busiest(r for r in city if r["league"] == "Ghent Neighborhood League" and not r["mews"].is_empty)),
             ("stpauls", "St. Paul's", busiest(r for r in city if r["league"] in ("Tidewater Gardens", "Young Terrace", "Calvert Square"))),
             ("downtown", "Downtown", busiest(r for r in city if r["league"] == "Downtown Norfolk Civic League")),
             ("grove", "The groves", max((r for r in out if r["status"] == "grove"), key=lambda r: blocks[r["id"]].area, default=None))]
    gltf["cameras"] = [{"type": "perspective", "perspective": {"yfov": CAMERA_YFOV, "znear": 0.1, "zfar": 4000}}]
    for wid, title, r in picks:
        if r is None:
            continue
        (sx, sy), (lx, ly) = stand_for(r)
        eye, look = G.gl(sx, sy, 2.2), G.gl(lx, ly, 5.0 if r["status"] == "city" else 3.0)
        gltf["nodes"].append({"name": f"waypoint:{wid}", "camera": 0, "translation": [round(float(v), 3) for v in eye],
                              "rotation": look_quat(eye, look),
                              "extras": {"waypoint": wid, "source": f"block:{r['id']}", "title": title,
                                         "look": [round(float(v), 3) for v in look]}})
        gltf["nodes"][0]["children"].append(len(gltf["nodes"]) - 1)
        stops.append({"waypoint": wid})

    numbers = {"version": 1, **summ}
    site = {
        "version": 1, "id": "downtown-2100", "title": "Downtown, Unsprawled",
        "place": "downtown Norfolk, Ghent and the blocks round them, as the Unsprawled model builds them, four floors, five on a few blocks downtown",
        "pipeline": "massing", "model": "model.glb", "numbers": "numbers.json",
        "renderers": {}, "live": [], "surface": [], "views": False,
        "tours": [{"id": "downtown", "title": "Show me around", "note": "The Hague, Ghent, St. Paul's, downtown and the groves.",
                   "stops": stops, "max": len(stops)}],
        "spawn": {"waypoint": stops[0]["waypoint"]} if stops else None,
    }
    site_text = json.dumps(site, indent=1, ensure_ascii=False) + "\n"
    numbers_text = json.dumps(numbers, indent=1) + "\n"
    if check:
        bad = [fn for fn, text in (("site.json", site_text), ("numbers.json", numbers_text))
               if not os.path.exists(os.path.join(SITE_DIR, fn)) or open(os.path.join(SITE_DIR, fn)).read() != text]
        if bad:
            sys.exit(f"stale: {', '.join(bad)} (run tools/downtown/build.py and commit)")
        print("site.json and numbers.json are current")
    os.makedirs(SITE_DIR, exist_ok=True)
    pack_glb.write_glb(os.path.join(SITE_DIR, "model.glb"), gltf, binc)
    if not check:
        open(os.path.join(SITE_DIR, "site.json"), "w").write(site_text)
        open(os.path.join(SITE_DIR, "numbers.json"), "w").write(numbers_text)
    size = os.path.getsize(os.path.join(SITE_DIR, "model.glb"))
    print(f"model.glb {size / 1e6:.2f} MB: {len(table['elements'])} elements, {len(gltf['meshes'])} meshes, "
          f"{len(btrees)} trees, {len(dwalls)} street walls, {len(dopen)} windows and doors, {len(stops)} waypoints:",
          [(w["title"], w["source"]) for w in (n["extras"] for n in gltf["nodes"] if n.get("extras", {}).get("waypoint"))])


if __name__ == "__main__":
    main(check="--check" in sys.argv)
