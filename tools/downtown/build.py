"""
build.py: Downtown, Unsprawled's model and site files, from the survey (facts) and the massing (choices).

Writes, in the contract every street-smarts site shares (public/sites/README.md):
  public/sites/downtown-2100/model.glb     in two eras, swapped by R (site.json "eras"; element row index 7):
                                           both: the ground, the water, and every building that stands in 2100, as
                                           the City maps it, in the colour of its use today (the assessor's);
                                           2026 only: the buildings that go (garages and sheds the new homes need,
                                           and everything on the ground given back), and today's lots there;
                                           2100 only: the new buildings and added floors (brick), the groves' oaks
                                           and pecans, marsh, and the windows and doors on every new street side
                                           (the engine's frontage detail, drawn near the sparrow);
                                           facts for every block and the tour's waypoints. Packed without normals
                                           (pack_glb normals=False): the loader computes them, flat, from each
                                           face's own vertices, which roughly halves the file
  public/sites/downtown-2100/site.json     the bundle
  public/sites/downtown-2100/numbers.json  the massing's counts (tools/downtown/mass.py)

Data inferred where not provided (ours): who takes which room, every new building and added floor (mass.py's rules);
the use colours; wall colours (Tidewater brick, a draw per block); the windows and doors (a bay every BAY metres on the street side, a door every few bays); the
groves' rows, spacing and the trees' sizes; the marsh's colour; the bank's depth.

Run:  tools/vibe-render/.venv/bin/python3 tools/downtown/build.py [--check]
      --check: rebuild the model and fail if the committed site.json or numbers.json differ (no network).
"""

import json
import math
import os
import sys

import numpy as np
from shapely import STRtree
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
# What each building is used for today (mass.py's USES), the same in both years; a lost building's material is its own
# (`_now`), so it's drawn only in 2026. Ours.
USE_COLORS = {"house": "#ddd0b3", "flats": "#cfb087", "work": "#93a8b5", "industry": "#8d877a", "civic": "#bba9c8",
              "shed": "#a39d92", "roof": "#7e786f"}
for _u, _c in USE_COLORS.items():
    G.COLORS[f"use_{_u}"] = G.COLORS[f"use_{_u}_now"] = _c
G.COLORS["dt_lot_now"] = G.COLORS["dt_lot"]
BRICKS = ["dt_brick1", "dt_brick1", "dt_brick2", "dt_brick3"]  # new building is brick red, so it reads apart from what stands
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
    B = extra["buildings"]

    def foot(g):
        """A footprint, light: a near-rectangle as its rectangle, anything else simplified a little."""
        if g.area < 900:
            rr = g.minimum_rotated_rectangle
            if rr.area > 0 and g.area / rr.area > 0.75:
                return rr
        return g.simplify(0.6)

    def height(j):
        b = B["rec"][j]
        return b["h"] or (3.0 if b["type"] in ("garage", "other") else 7.0)

    def street_side(pieces, blk, f, shop, src):
        """The windows and doors on new building's street walls (an edge whose outside lies off the block), floor by
        floor; walls that face into the block are left plain."""
        shop = shop.buffer(0.6) if shop is not None and not shop.is_empty else None
        for q in pieces:
            q = q.simplify(0.15)
            if q.is_empty or q.area < 2 or q.geom_type != "Polygon":
                continue
            cs = list(orient(q, 1.0).exterior.coords)
            for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
                L = math.hypot(x2 - x1, y2 - y1)
                if L < 2.6:
                    continue
                ux, uy = (x2 - x1) / L, (y2 - y1) / L
                nx, ny = uy, -ux  # right of the ring: outside
                mx, my = (x1 + x2) / 2, (y1 + y2) / 2
                if blk.contains(Point(mx + nx * 1.5, my + ny * 1.5)):
                    continue
                is_shop = shop is not None and shop.contains(Point(mx - nx * 1.0, my - ny * 1.0))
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

    def new_building(prims, pieces, f, brick):
        """Pieces of new building, (polygon, 'ring'|'mews', shop m²): a raised ground floor, shops along an arterial,
        f floors (the mews one fewer), a flat roof."""
        top = M.PLINTH + f * M.FLOOR_H
        for q, kind, _ in pieces:
            ff = f if kind == "ring" else f - 1
            if ff < 1:
                continue
            shop = q.intersection(extra["shop_zone"]) if kind == "ring" else Polygon()
            homes = q.difference(shop) if not shop.is_empty else q
            wall = brick if kind == "ring" else MEWS[int(G.h01(q.centroid.x, "mews") * 3) % 3]
            roof = prims.setdefault("dt_roof" if kind == "ring" else "dt_mews_roof", G.Geo())
            # One prism a piece where it can be (the model is big): the shops' ground floor apart, in its own colour.
            if shop.is_empty or shop.area < 1:
                prism(prims.setdefault(wall, G.Geo()), q, 0.0, top if kind == "ring" else M.PLINTH + ff * M.FLOOR_H, roof)
                continue
            prism(prims.setdefault("dt_shop", G.Geo()), shop, 0.0, M.PLINTH + M.FLOOR_H, roof if ff == 1 else None)
            if not homes.is_empty:
                prism(prims.setdefault(wall, G.Geo()), homes, 0.0, M.PLINTH + M.FLOOR_H, roof if ff == 1 else None)
            if ff > 1:
                prism(prims.setdefault(wall, G.Geo()), q, M.PLINTH + M.FLOOR_H, M.PLINTH + ff * M.FLOOR_H, roof)

    def counted(uses):
        names = {"house": ("a house", "houses"), "flats": ("a building of flats", "buildings of flats"),
                 "work": ("a shop or office building", "shop and office buildings"),
                 "industry": ("an industrial building or warehouse", "industrial buildings and warehouses"),
                 "civic": ("a church, school or public building", "churches, schools and public buildings"),
                 "shed": ("a garage or shed", "garages and sheds")}
        bits = [(names[u][0] if n == 1 else f"{n} {names[u][1]}") for u, n in sorted(uses.items(), key=lambda kv: -kv[1])]
        return ", ".join(bits[:-1]) + (" and " if len(bits) > 1 else "") + bits[-1] if bits else "no buildings"

    for r in out:
        blk = blocks[r["id"]]
        st = r["status"]
        src = f"block:{r['id']}"
        where = f" in {r['league']}" if r["league"] else ""
        # The buildings that stand: those that stay (both years) and those lost (today only), in their use's colour.
        stay, lost = {}, {}
        for j in r["buildings"]:
            fate, u, g, h = B["fate"][j], B["use"][j], foot(B["poly"][j]), height(j)
            if fate in ("stays", "raised", "kept"):
                prism(stay.setdefault(f"use_{u}", G.Geo()), g, 0.0, h, stay.setdefault("use_roof", G.Geo()))
            else:
                prism(lost.setdefault(f"use_{u}_now", G.Geo()), g, 0.0, h, lost.setdefault("use_roof_now", G.Geo()))
        if stay:
            U.node(f"{src}:stands", {"group": "buildings", "kind": "building", "source": src, "typology": "stands"}, stay)
        if lost:
            U.node(f"{src}:lost", {"group": "buildings", "kind": "building", "source": src, "typology": "lost", "era": "2026"}, lost)
        today = f"Today: {counted(r['uses_today'])}; about {round(r['today'], -1):,.0f} people live on its ground (the model's squares, shared by area)."
        if st == "city":
            ground = G.Geo(); flat(ground, blk, G.Y["lot"])
            prims, f = {}, r["floors_new"]
            brick = BRICKS[int(G.h01(r["id"], "brick") * len(BRICKS)) % len(BRICKS)]
            if r["rebuilt"]:
                rb = r["rb"]
                U.node(f"{src}:ground:2026", {"group": "ground", "kind": "lot", "source": src, "era": "2026"}, {"dt_lot_now": ground})
                g2, green = G.Geo(), G.Geo()
                flat(g2, blk, G.Y["lot"]); flat(green, rb["green"], G.Y["lot"] + 0.03)
                U.node(f"{src}:ground", {"group": "ground", "kind": "courtyard", "source": src, "era": "2100"}, {"dt_lane": g2, "dt_green": green})
                new_building(prims, [(q, "ring", 0) for q in polys(rb["ring"])] + [(q, "mews", 0) for q in polys(rb["mews"])], f, brick)
                street_side(polys(rb["ring"]), blk, f, rb["shop"], src)
            else:
                U.node(f"{src}:ground", {"group": "ground", "kind": "lot", "source": src}, {"dt_lot": ground})
                if r["new"]:
                    new_building(prims, r["new"], f, brick)
                    street_side([q for q, k, _ in r["new"] if k == "ring"], blk, f,
                                unary_union([q.intersection(extra["shop_zone"]) for q, k, _ in r["new"] if k == "ring"]), src)
                for j in r["buildings"]:
                    k = int(B["raise"][j])
                    if k:
                        h = height(j)
                        prism(prims.setdefault(brick, G.Geo()), foot(B["poly"][j]), h, h + k * M.FLOOR_H, prims.setdefault("dt_roof", G.Geo()))
            if prims:
                uses = ("p" if any(s > 1 for _, _, s in r["new"]) else "l") + "l" * max(0, f - 1) if f else None
                U.node(src, {"group": "buildings", "kind": "building", "source": src, "era": "2100", "floors": r["floors"],
                             "typology": "perimeter block" if r["rebuilt"] else "adaptive reuse", "uses": uses,
                             "area": round(r["new_gfa"] + r["roof_gfa"])}, prims)
            u = r["used"]
            lines = [today, f"Here, about {round(r['people'], -1):,.0f} live on it."]
            if r["rebuilt"]:
                lines.append(f"Its buildings can't hold enough, even with every floor added, so it's rebuilt as a ring of homes round "
                             f"a courtyard, {f} floors over a ground floor raised 1 m (its towers and public buildings stay).")
            else:
                lines.append("Every building on it stays" + (f", but for {r['cleared']} garages or sheds whose ground the new homes need" if r["cleared"] else "")
                             + ", in the colour of its use today.")
                if u["rooms"] > 0.5:
                    lines.append(f"Their rooms hold about {round(u['rooms'], -1):,.0f} of its people, at 40 m² of rooms each: big houses divided "
                                 "into flats, offices and shops above the ground floor turned into homes.")
                n_new = sum(u[t] for t in M.NEW) + u.get("fifth", 0)
                if n_new > 0.5:
                    on = []
                    if any(k == "ring" for _, k, _ in r["new"]):
                        on.append("on its open lots along the street")
                    if any(k == "mews" for _, k, _ in r["new"]):
                        on.append("at the backs of its lots, on a lane")
                    lines.append(f"New building, in brick, {' and '.join(on)}: {f} floors over a ground floor raised 1 m, for about "
                                 f"{round(n_new, -1):,.0f} people.")
                n_roof = sum(u[t] for t in M.ROOF)
                if r["raised"]:
                    lines.append(f"{r['raised']} of its buildings gain a floor or more, the largest roofs first, up to four floors: about "
                                 f"{round(n_roof, -1):,.0f} people.")
                if r["origin"] == "grove":
                    lines.append("The model gives this block back to grove. Its buildings hold more than most, so it stays city, and an emptier "
                                 "block goes back instead: least change both ways.")
            if r["got"] > 0.5:
                lines.append(f"About {round(r['got'], -1):,.0f} of its people come from other blocks, most within a ten-minute walk.")
            if r["sent"] > 0.5:
                lines.append(f"About {round(r['sent'], -1):,.0f} people the model put here live on other blocks.")
            facts[src] = {"name": f"a block{where}", "arrival": f"A block{where}, up to {r['floors']} floors.", "answer": lines}
        elif st in ("grove", "marsh"):
            g26 = G.Geo(); flat(g26, blk, G.Y["lot"])
            U.node(f"{src}:ground:2026", {"group": "ground", "kind": "lot", "source": src, "era": "2026"}, {"dt_lot_now": g26})
            ground = G.Geo()
            flat(ground, blk, G.Y["lot"] - (0.25 if st == "marsh" else 0))
            U.node(f"{src}:ground", {"group": "ground", "kind": st, "source": src, "era": "2100"},
                   {"dt_grove" if st == "grove" else "dt_marsh": ground})
            if st == "grove":
                why = ("Of the blocks the model gives back, this is one whose buildings hold the least floor space for its ground, "
                       "so it goes back first.") if r["origin"] == "grove" else ""
                facts[src] = {"name": "a grove", "arrival": "Into the groves.", "answer": [x for x in [
                    "Given back to grove: oak and pecan, planted in rows (Jason: \"Dryland should be oak and pecan agroforestry\"); "
                    "the rows, 13 m apart with a tree every 11 m, are ours.", why, today] if x]}
                minx, miny, maxx, maxy = blk.bounds
                inner = blk.buffer(-3)
                for yy in np.arange(miny + 6, maxy, 13.0):
                    for xx in np.arange(minx + 5 + (6 if int(yy / 13) % 2 else 0), maxx, 11.0):
                        jx, jy = (G.h01(xx, yy, "jx") - 0.5) * 2.5, (G.h01(xx, yy, "jy") - 0.5) * 2.5
                        if not inner.contains(Point(xx + jx, yy + jy)):
                            continue
                        form = "pecan" if G.h01(xx, yy, "sp") < 0.4 else "oak"
                        uu = G.h01(xx, yy, "h")
                        h = (15 + 6 * uu) if form == "pecan" else (13 + 6 * uu)
                        cr = 5.0 + 1.5 * G.h01(xx, yy, "r")
                        btrees.append({"x": round(xx + jx, 2), "y": round(yy + jy, 2), "form": form, "id": f"tree:{len(btrees)}",
                                       "height_m": round(h, 1), "crown_radius_m": round(cr, 2), "era": "2100",
                                       "typology": "a pecan" if form == "pecan" else "an oak", "floors": None})
            else:
                facts[src] = {"name": "marsh", "arrival": "Onto the marsh.", "answer": [
                    "Given back, and below the model's 2100 line (2.10 m above the datum): the tide's ground, left to the marsh.", today]}
        else:
            park = r.get("why") == "a park"
            ground = G.Geo(); flat(ground, blk, G.Y["lot"])
            U.node(f"{src}:ground", {"group": "ground", "kind": "park" if park else "lot", "source": src},
                   {"dt_park" if park else "dt_lot": ground})
            why = r.get("why")
            facts[src] = {"name": "a park" if park else f"a block that stays{where}", "answer": [
                ("A park, as OpenStreetMap maps it; the people the model put here live on the blocks round it." if park else
                 f"Left as it stands{': ' + why if why else ''}. Its buildings are the City's footprints at their recorded heights "
                 "(7 m where none is recorded), in the colour of their use today."), today]}

    U.gltf["buffers"][0]["byteLength"] = len(U.blob)
    gltf, binc = pack_glb.pack(U.gltf, bytes(U.blob), U.records, normals=False)  # the walk works normals out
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
             ("ghent", "Ghent", busiest(r for r in city if r["league"] == "Ghent Neighborhood League")),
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
        "eras": {"key": "KeyR", "start": "2100", "trees": "2100", "detail": "2100", "list": [
            {"id": "2100", "label": "2100", "note": "2100: the buildings that stand, in the colour of their use today, and what's added to them, in brick. R for today."},
            {"id": "2026", "label": "Today", "note": "Today, as the City maps it: every building in the colour of its use. R for 2100."}]},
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
