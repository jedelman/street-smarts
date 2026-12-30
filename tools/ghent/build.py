"""
build.py: Ghent Streets' model and site files, from the survey (facts) and the proposal (choices).

Writes, in the contract every street-smarts site shares (public/sites/README.md):
  public/sites/ghent-streets/model.glb     packed by tools/vibe-render/pack_glb.py's own pack(): the ground (lots,
                                           streets, sidewalks, the HC-G2 and League lines), every building, the
                                           City's inventory trees, the detail table (walls, windows, doors, and
                                           each converted ground floor), facts for every place, and the tour's
                                           waypoints as glTF camera nodes
  public/sites/ghent-streets/site.json     the bundle: model, numbers, tours, panels
  public/sites/ghent-streets/numbers.json  the proposal's counts, for the panels

What stands and what grows, and where each comes from (data/ghent/buildings.json and plants.json, made in
jason-edelman.org's ghent-streets/data/scripts/buildings, whose README says how):
  - buildings: each roof, eave, porch and dormer as the USGS 3DEP laser survey (flown 19 February 2024) measured it, and
    each front's windows, doors, walls and porch columns as an AI read them from the City assessor's street photograph,
    where there's one that shows them. The rest is laid out by the kind and age of the building. standing.py turns the
    records into what this model needs: each building as a plain mass (model.glb, seen first and from far off), its walls
    and openings (the detail table, for the converted ground floors), and its door. The walk draws the buildings
    themselves from the records, streamed as tiles (public/sparrow/measured.js);
  - "doors and windows stay where they are" means the proposal adds nothing to and takes nothing from them, with one
    exception of ours: a converted building beside a courtyard passage gets a door onto it, in its middle bay;
  - the car-free change's new buildings: dressed by dress.mjs and newbuild.mjs from carfree.py's footprints. Ours;
  - sidewalks: a strip along each street;
  - trees: each crown the laser saw, as tall and as wide as it is, its branches starting where the survey's returns start
    under it; the City's inventory gives its species and trunk where the two match. An inventory tree with no crown over
    it, or that falls on a roof, is left out; a young tree the laser can't tell from what's round it keeps the size its
    trunk's diameter gives (the explorer's allometry). Each crown is drawn as the clumps of branches the laser saw in it,
    bare, in February (trees.bin); the trunk, limbs, twigs and leaves that join them are drawn (public/sparrow/grove.js), as
    is the whole shape of a young or new tree, by its kind's habit. Coloured for late November (ours);
  - the ground: measured where tools/ghent/surfaces.py measured it, from the LiDAR and USDA's NAIP photograph (flown
    20 June 2025). A lot is a lawn but for its paving, asphalt or concrete, where the two agree it isn't grass (and,
    under and near the trees, where the paving they found runs on into what the laser alone reads as asphalt); under
    the other trees and past the laser's tiles, a lawn. Each street's asphalt is drawn in one of three tones by how dark
    the laser reads it (the darkest third of the measured streets, the middle, the lightest), or as concrete where it
    reads as concrete: Jason, 2026-12-05, "main roads are repaved more often, and the courts and mews are typically
    concrete." The courtyard passages are Belgian block, as Ghent paves (Jason, the same day).

Run:  tools/vibe-render/.venv/bin/python tools/ghent/build.py [--check]
      --check: rebuild in memory and fail if the committed site.json or numbers.json differ.
"""

import base64
import copy
import hashlib
import json
import math
import os
import sys
import zlib
from collections import deque

import numpy as np
import shapely
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
sys.path.insert(0, os.path.join(ROOT, "tools/vibe-render"))
import pack_glb  # noqa: E402

sys.path.insert(0, os.path.dirname(__file__))
import chorus as ghent_chorus  # noqa: E402
import courtyards  # noqa: E402
import standing  # noqa: E402
from remember import remember  # noqa: E402

SURVEY = os.path.join(ROOT, "data/ghent/survey.json")
PROPOSAL = os.path.join(ROOT, "data/ghent/proposal.json")
EVERYDAY = os.path.join(ROOT, "data/ghent/everyday.json")
LIGHTS = os.path.join(ROOT, "data/ghent/lights.json")
WATER = os.path.join(ROOT, "data/ghent/water.json")  # tools/ghent/water.py
STREETS_PLAN = os.path.join(ROOT, "data/ghent/streets_plan.json")  # tools/ghent/streets.py: the first change to the baseline
SURFACES = os.path.join(ROOT, "data/ghent/surfaces.json")  # tools/ghent/surfaces.py: the lots' paving and the streets' asphalt
CARFREE = os.path.join(ROOT, "data/ghent/carfree.json")  # tools/ghent/carfree.py: the third change to the baseline, car-free
BUILDINGS = os.path.join(ROOT, "data/ghent/buildings.json")  # tools/ghent/standing.py: the standing buildings, as measured and read
PLANTS = os.path.join(ROOT, "data/ghent/plants.json")  # what the same laser survey saw growing
SITE_DIR = os.path.join(ROOT, "public/sites/ghent-streets")
TILE_M = 120  # half the tiles weigh under 14 KB compressed at this size, the largest 62
SQFT = 10.7639

HOUSE_USES = ("Single Family", "Duplex", "Triplex", "Fourplex")
STREET_HALF = {"arterial/collector": 6.0, "residential": 4.5}   # half a carriageway, metres (ours)
SIDEWALK_W = 2.1
Y = {"street": 0.02, "lot": 0.08, "sidewalk": 0.14, "line": 0.15, "water": -0.9,  # the water a metre down, behind a bank (ours)
     "pavers": 0.04, "soft": 0.05, "planting": 0.09,  # the streets this change remakes
     "court": 0.11}  # the courtyard passages, a step above the lawns they cross
FIRST_FLOOR = 0.85    # a Ghent house's first floor stands above the ground: about five steps up (tools/ghent/yard-photos.md)
FLOOR_M = 3.1

COLORS = {
    "lawn": "#8b995c", "lawn_converted": "#a9a55e", "street": "#57544f", "sidewalk": "#cdc6b6",
    # The streets' asphalt in three tones, as the laser reads it (surfaces.py): the darkest third of the measured streets,
    # the middle third (and the streets it couldn't read), the lightest third; and the streets it reads as concrete.
    "street_fresh": "#42403c", "street_worn": "#6c6861", "street_concrete": "#aaa599",
    # The lots' paving, where the laser and the summer photo agree it isn't grass (surfaces.py).
    "paved_asphalt": "#615d57", "paved_concrete": "#b6b0a4",
    "water": "#4d6f7c", "bank": "#7f7668", "deck": "#bdb5a6",
    # The courtyard passages ("court"): Belgian block, granite setts. Jason, 2026-12-05: "I can't remember the last time I
    # saw brick pavers in Ghent; that's more downtown. In this neighborhood we use Belgian block."
    "pavers": "#8f857a", "soft": "#cdbd93", "planting": "#5f7d3c", "court": "#77787a",
    "line_hcg2": "#c99a3e", "line_league": "#efe9da",
    "roof_slate": "#4b4f53", "roof_brown": "#5d4f45", "roof_red": "#6e3d30", "roof_flat": "#6f6a62",
    "wall_brick": "#8f4c37", "wall_brick2": "#a0603f", "wall_cream": "#e6dbc0", "wall_white": "#efeadf",
    "wall_blue": "#9eabb1", "wall_sage": "#a8ae8d", "wall_yellow": "#d8c38a",
    "wall_stone": "#cdc1a6", "wall_context": "#b3ad9f", "roof_context": "#8b867c",
    "wall_brick_dark": "#7a3b2c", "wall_buff": "#c2a27a", "wall_painted": "#ece6d8", "wall_grey": "#b9b8b1",
    "shingle_brown": "#6e5340", "shingle_olive": "#6f6b4a", "shingle_cream": "#d9ccb0", "shingle_grey": "#8c8b84",
    "stucco_tan": "#c9b38e",
    # The third change (car-free): the new buildings, their yards held in common, the bus lanes' asphalt
    # (the streets' own tone), and the bus shelters. Ours.
    "wall_new": "#c7a98a", "commons": "#7fa055", "shelter": "#39505c", "shelter_glass": "#9fb4bb",
}
# The City's inventory forms (survey.tree_form), for late November in Norfolk (ours): oaks bronze, maples and
# sweetgums turned, crape myrtles and dogwoods red, conifers and magnolias green.
TREE_COLORS = {"oak": "#7d6a3c", "plane": "#a38c4c", "maple": "#b65a2f", "round": "#6f7d42", "crape": "#a2583a",
               "small": "#9c4f3a", "pine": "#3f5e45", "cone": "#3d5a41", "evergreen": "#41613f",
               "new": "#5f8a3a"}  # the street trees this change plants: a younger green
TREE_FORMS = {  # the explorer's: height and crown radius = min(a + b·cm, cap)
    "oak": ((4.9, 0.23, 24), (1.2, 0.105, 10)), "plane": ((5, 0.24, 26), (1.2, 0.1, 10)),
    "maple": ((4, 0.25, 20), (1.1, 0.11, 8)), "round": ((4, 0.24, 18), (1.1, 0.1, 7.5)),
    "crape": ((2.5, 0.22, 9), (0.9, 0.1, 4)), "small": ((2.5, 0.17, 9), (1, 0.1, 5)),
    "pine": ((5, 0.33, 28), (1, 0.06, 5)), "cone": ((3, 0.24, 15), (0.8, 0.05, 3)),
    "evergreen": ((3.5, 0.2, 16), (1.2, 0.13, 11)),
}
TREE_UNKNOWN_DBH = 7
CAMERA_YFOV = 1.08


# The yard grammar's forms, from the assessor's use (the walk's yards.js reads them).
YARD_FORM = {"Single Family - Detached": "house", "Duplex": "house", "Triplex": "house", "Fourplex": "house",
             "Single Family - Attached": "row", "Apartment": "apartment", "Condominium": "apartment", "Co-op": "apartment"}


def survey_lines(g):
    """A geometry's line pieces (an intersection can be empty, a line, or several)."""
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    return [q for q in getattr(g, "geoms", []) if q.geom_type == "LineString"]


def h01(*key):
    return int(hashlib.sha1(":".join(map(str, key)).encode()).hexdigest()[:12], 16) / 16 ** 12


def srgb_linear(hexc):
    c = np.array([int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def gl(x, y, up=0.0):
    """Survey metres (east, north) to glTF axes (x east, y up, z south)."""
    return (x, up, -y)


def dollars(v):
    """Short dollars, as the panels write them (public/sites/ghent-streets/streetcost.js): $5,000, $239k, $1.2M."""
    k = round(v / 1e3)
    if v >= 1e4 and k < 1000:
        return f"${k}k"
    if v >= 1e4:
        return f"${v / 1e6:.{0 if v >= 1e8 else 1}f}".removesuffix(".0") + "M"
    return f"${round(v):,}"


def polys(g):
    return [g] if isinstance(g, Polygon) else [q for q in getattr(g, "geoms", []) if isinstance(q, Polygon)]


def ring_area(pts):
    return 0.5 * sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))


class Unpacked:
    """An unpacked glTF in memory, one node per element, for pack_glb.pack() to pack."""

    def __init__(self):
        self.gltf = {"asset": {"version": "2.0", "generator": "street-smarts tools/ghent/build.py"}, "scene": 0,
                     "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "accessors": [],
                     "bufferViews": [], "buffers": [{"byteLength": 0}]}
        self.blob = bytearray()
        self.mats = {}
        self.records = {}

    def material(self, name):
        if name not in self.mats:
            rgb = srgb_linear(COLORS[name])
            self.gltf["materials"].append({"name": name, "pbrMetallicRoughness": {
                "baseColorFactor": [float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0], "metallicFactor": 0.0, "roughnessFactor": 1.0}})
            self.mats[name] = len(self.gltf["materials"]) - 1
        return self.mats[name]

    def _acc(self, arr, ctype, atype, target, minmax=False):
        self.blob.extend(b"\0" * (-len(self.blob) % 4))
        self.gltf["bufferViews"].append({"buffer": 0, "byteOffset": len(self.blob), "byteLength": arr.nbytes, "target": target})
        self.blob.extend(arr.tobytes())
        acc = {"bufferView": len(self.gltf["bufferViews"]) - 1, "componentType": ctype, "count": len(arr), "type": atype}
        if minmax:
            acc["min"], acc["max"] = arr.min(axis=0).tolist(), arr.max(axis=0).tolist()
        self.gltf["accessors"].append(acc)
        return len(self.gltf["accessors"]) - 1

    def node(self, name, record, prims):
        """prims: {material name: Geo}. record: the element's group, kind, source, typology, floors."""
        out = []
        for mat, geo in prims.items():
            if not geo.idx:
                continue
            pos = np.array(geo.pos, np.float32)
            nrm = np.array(geo.nrm, np.float32)
            idx = np.array(geo.idx, np.uint32)
            out.append({"attributes": {"POSITION": self._acc(pos, 5126, "VEC3", 34962, True),
                                       "NORMAL": self._acc(nrm, 5126, "VEC3", 34962)},
                        "indices": self._acc(idx, 5125, "SCALAR", 34963), "material": self.material(mat), "mode": 4})
        if not out:
            return
        self.gltf["meshes"].append({"primitives": out})
        self.gltf["nodes"].append({"name": name, "mesh": len(self.gltf["meshes"]) - 1})
        self.gltf["scenes"][0]["nodes"].append(len(self.gltf["nodes"]) - 1)
        self.records[name] = record

    def packed(self):
        self.gltf["buffers"][0]["byteLength"] = len(self.blob)
        return pack_glb.pack(self.gltf, bytes(self.blob), self.records)


class Geo:
    """Triangles with flat normals, indexed per planar face."""

    def __init__(self):
        self.pos, self.nrm, self.idx = [], [], []

    def face(self, pts, normal):
        """A convex planar polygon (glTF coordinates), wound to face `normal`."""
        pts = [np.asarray(p, float) for p in pts]
        n = np.asarray(normal, float)
        n = n / (np.linalg.norm(n) or 1)
        cross = np.cross(pts[1] - pts[0], pts[2] - pts[0])
        if np.dot(cross, n) < 0:
            pts = pts[::-1]
        base = len(self.pos)
        for p in pts:
            self.pos.append(p.tolist())
            self.nrm.append(n.tolist())
        for k in range(1, len(pts) - 1):
            self.idx += [base, base + k, base + k + 1]

    def flat(self, poly, y):
        """A horizontal polygon (survey metres, holes allowed) at height y, facing up."""
        if poly.is_empty or poly.area < 0.05:
            return
        tris = shapely.constrained_delaunay_triangles(poly)
        verts = {}
        # Every triangle's corners at once. Asking shapely for them one at a time is slow.
        corners = shapely.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
        (ax, ay), (bx, by), (cx, cy) = corners[:, 0].T, corners[:, 1].T, corners[:, 2].T
        for cs in corners[np.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2 >= 1e-4].tolist():
            ids = []
            for x, yy in cs:
                key = (round(x, 3), round(yy, 3))
                if key not in verts:
                    verts[key] = len(self.pos)
                    self.pos.append([x, y, -yy])
                    self.nrm.append([0.0, 1.0, 0.0])
                ids.append(verts[key])
            # Wound counter-clockwise seen from above (glTF: +y up, z south).
            (ax, _, az), (bx, _, bz), (cx, _, cz) = (self.pos[i] for i in ids)
            if (bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0:
                ids = [ids[0], ids[2], ids[1]]
            self.idx += ids


def walls(geo, pts, y0, y1):
    """Vertical walls round a ring (survey metres), from y0 to y1, each facing out."""
    ccw = ring_area(pts) > 0
    for i in range(len(pts)):
        a, c = pts[i], pts[(i + 1) % len(pts)]
        dx, dy = c[0] - a[0], c[1] - a[1]
        L = math.hypot(dx, dy)
        if L < 0.05:
            continue
        nx, ny = (dy / L, -dx / L) if ccw else (-dy / L, dx / L)
        geo.face([gl(*a, y0), gl(*c, y0), gl(*c, y1), gl(*a, y1)], (nx, 0, -ny))


# How the first change to the baseline remakes each street (tools/ghent/streets.py chose which), in metres across the
# carriageway. All ours: the City's data has each street's class and one-way status, not its lanes or its parking.
# Every remade street keeps a path 20 ft (6.1 m) wide, unobstructed and load-bearing: Jason's choice (2026-11-29), the
# width the International Fire Code (2021, §503.2.1, as Virginia adopts it) sets for a fire apparatus access road. Jason:
# "Since we're pedestrianizing or traffic calming existing streets the infrastructure should already be there and
# compliant." Whether §503 governs an existing street the city remakes is open. The City's own trees and Dominion's
# streetlights stay where their data puts them, some of them in that path.
# Each street is laid out at the width it's drawn (the width of its name's first line, as main() draws the asphalt).
FIRE_CLEAR = 6.1
PATH_OFF_DRAWN_M2 = 0.05  # the most of a line's 20 ft path that may lie off the drawn street (a sliver where it's simplified)
FIRE_CHECK = 3.048       # half of 20 ft exactly: what the checks below hold every path to
TRAVEL_LANE = 3.5        # a one-way street keeps one travel lane (asphalt); pavers beside it make up its 20 ft
CURB_GAP = 0.25          # a one-way street's lane and path keep this far off the curb (the drawn edge is simplified by up to it)
PARKING_LANE = 2.4       # a street giving its curb lane to planting gives this much along each curb (7.2 m stays clear)
NEW_TREE_SPACING = {"walking": 12.0, "partial": 14.0, "oneway": 13.0, "parking": 14.0, "bus": 12.0}
BUS_LANE = 12 * 0.3048   # the third change (car-free): a bus lane 12 ft wide, two on a two-way street, one on a one-way street
                         # or a divided road's carriageway (the Upcycle model's rule, ghent_aerial.py)
TREE_BED_LEN = 5.0       # on the walking and partial streets each new tree stands in a planted bed this long, as wide as
BED_MARGIN = 0.1         # the ground between the 20 ft path and the curb allows (at most 1.8 m), this far from each
TREE_CLEAR = {"crosswalk": 1.5, "light": 2.0, "other_new": 2.0, "gap": 1.0, "building": 1.0}  # a new tree keeps this far off each (ours)


def street_ends(lines):
    """Where street lines end, to 0.1 m: {(x, y): [(line index, 0 or -1)]}."""
    ends = {}
    for i, ln in enumerate(lines):
        cs = list(ln.coords)
        for end, c in ((0, cs[0]), (-1, cs[-1])):
            ends.setdefault((round(c[0], 1), round(c[1], 1)), []).append((i, end))
    return ends


def crosswalks(lines, half_at):
    """
    The crosswalks: 2.5 m wide on each leg of every intersection of three or more streets, just clear of the cross
    street's curb (ours: there's no data on crosswalks here). The walk mask opens them, and the remade streets leave a gap
    in their planting at each. `half_at(i)` is line i's drawn half-width.
    """
    cross = []
    for legs in street_ends(lines).values():
        if len(legs) < 3:
            continue
        for i, end in legs:
            ln = lines[i]
            d0 = max(half_at(j) for j, _ in legs if j != i) + 1.5
            if ln.length < d0 + 2:
                continue
            c = ln.interpolate(d0 if end == 0 else ln.length - d0)
            c2 = ln.interpolate(d0 + 0.5 if end == 0 else ln.length - d0 - 0.5)
            ux, uy = c2.x - c.x, c2.y - c.y
            ul = math.hypot(ux, uy) or 1.0
            nx, ny, span = -uy / ul, ux / ul, half_at(i) + 1.2
            cross.append(LineString([(c.x + nx * span, c.y + ny * span), (c.x - nx * span, c.y - ny * span)]).buffer(1.25, cap_style="flat"))
    return cross


@remember
def street_treatments(S, plan, league, half_at, water=None, lights=(), cross=()):
    """
    Each treated street line's new surfaces (survey metres): {i: {"pavers", "soft", "planting": polygons, "trees":
    [(x, y)], "treatment", "path": its 20 ft path or None}}, and the paved corners. A corner stays asphalt where traffic
    still crosses; where every street meeting there has gone car-free or shared, it's pavers. A median crossover (streets.py's
    "corner") goes with the corners it joins: pavers when both are paved, asphalt otherwise, never planted.
    In two passes: first every line's carriage and what it keeps clear (the 20 ft path on walking, partial and one-way
    lines, the kept lanes on the rest), then each line's surfaces, in a fixed order, from the part of its carriage no line
    before it has laid out, never planting what any line keeps clear. Nothing is planted over water (the bridges keep their
    asphalt), in a crosswalk, or across a driveway's mouth.
    """
    by_i = {seg["i"]: seg for seg in plan["segments"]}
    drive_polys = [Polygon(d).buffer(0) for d in plan.get("driveways", []) if len(d) >= 3]
    drives = unary_union(drive_polys) if drive_polys else Polygon()
    dtree = shapely.STRtree(drive_polys)
    reach = league.buffer(7.0)
    water = water if water is not None else Polygon()
    xtree = shapely.STRtree(list(cross))
    xwalk = unary_union(list(cross)) if cross else Polygon()
    lines = [LineString(st["line"]) for st in S["streets"]]
    lane = lambda line, c, hw: (line.offset_curve(c) if abs(c) > 1e-6 else line).buffer(hw, quad_segs=3, cap_style="flat")
    dry = lambda g: g.difference(water) if not water.is_empty else g

    def areal(g):
        """Only g's polygons (an overlay can leave slivers of line beside them), as one geometry."""
        out, todo = [], [g]
        while todo:
            h = todo.pop()
            if h.is_empty:
                continue
            if isinstance(h, Polygon):
                out.append(h)
            elif hasattr(h, "geoms"):
                todo.extend(h.geoms)
        return MultiPolygon(out) if out else Polygon()

    corners, paved_corners, node_paved = [], [], {}
    for key, legs in street_ends(lines).items():
        if len(legs) < 3:
            continue
        idx = [i for i, _ in legs]
        disc = dry(Point(key).buffer(max(half_at(i) for i in idx) + 1.0, quad_segs=4))
        corners.append(disc)
        real = [i for i in idx if by_i.get(i, {}).get("treatment") != "corner"]
        if real and all(by_i.get(i, {}).get("treatment") in ("walking", "partial") for i in real):
            paved_corners.append(disc)
            node_paved[key] = True
    for i, seg in by_i.items():
        if seg["treatment"] != "corner":
            continue
        g = dry(lines[i].buffer(half_at(i), quad_segs=3, cap_style="flat").intersection(reach))
        corners.append(g)
        cs = S["streets"][i]["line"]
        if all(node_paved.get((round(c[0], 1), round(c[1], 1))) for c in (cs[0], cs[-1])):
            paved_corners.append(g)
    corner_zone = unary_union(corners) if corners else Polygon()

    # Pass 1: each line's carriage (never under a building: a footprint drawn over the street keeps what's under it) and
    # what it keeps clear.
    foot = [Polygon(b["poly"]).buffer(0) for b in S["buildings"] if len(b["poly"]) >= 3]
    foot_tree = shapely.STRtree(foot)
    first = {}
    for i, seg in by_i.items():
        t = seg["treatment"]
        if t == "corner":
            continue
        line, half = lines[i], half_at(i)
        carriage = areal(dry(line.buffer(half, quad_segs=3, cap_style="flat").intersection(reach).difference(corner_zone)))
        under = [foot[k] for k in foot_tree.query(carriage, predicate="intersects")]
        if under:
            carriage = areal(carriage.difference(unary_union(under)))
        if carriage.area < 4:
            continue
        f = {"t": t, "line": line, "half": half, "carriage": carriage, "path": None, "check": None, "travel": None, "keep": None}
        if t in ("walking", "partial"):
            f["c"] = 0.0
        elif t == "bus":
            # The bus keeps its lanes down the middle (asphalt); pavers make up the 20 ft path where they're narrower.
            f["c"] = 0.0
            f["travel"] = areal(lane(line, 0.0, seg.get("bus_lanes", 2) * BUS_LANE / 2).intersection(carriage))
            f["clear_half"] = max(FIRE_CLEAR / 2, seg.get("bus_lanes", 2) * BUS_LANE / 2)
        elif t == "oneway":
            f["c"] = -(half - CURB_GAP - FIRE_CLEAR / 2)
            f["travel"] = areal(lane(line, -(half - CURB_GAP - TRAVEL_LANE / 2), TRAVEL_LANE / 2).intersection(carriage))
        else:
            f["keep"] = areal(line.buffer(half - PARKING_LANE, quad_segs=3, cap_style="flat").intersection(carriage))
        if "c" in f:
            f["path"] = areal(lane(line, f["c"], FIRE_CLEAR / 2).intersection(carriage))
            f["check"] = areal(lane(line, f["c"], FIRE_CHECK).intersection(carriage))
        first[i] = f
    path_all = unary_union([f["path"] for f in first.values() if f["path"] is not None])
    travel_all = unary_union([f["travel"] for f in first.values() if f["travel"] is not None])
    kept_all = unary_union([path_all, travel_all] + [f["keep"] for f in first.values() if f["keep"] is not None])
    check_all = unary_union([f["check"] for f in first.values() if f["check"] is not None] + [travel_all]
                            + [f["keep"] for f in first.values() if f["keep"] is not None])
    shapely.prepare(kept_all)

    city_trees = shapely.STRtree([Point(t[0], t[1]) for t in S["trees"]])
    light_tree = shapely.STRtree([Point(l[0], l[1]) for l in lights])
    new_trees = {}  # (cell x, cell y) -> [(x, y, line)]

    def clear_of_others(p, i):
        cx, cy = int(p.x // 4), int(p.y // 4)
        return not any(j != i and math.hypot(x - p.x, y - p.y) < TREE_CLEAR["other_new"]
                       for dx in (-1, 0, 1) for dy in (-1, 0, 1) for x, y, j in new_trees.get((cx + dx, cy + dy), ()))

    def tree_row(line, offset, spacing, inside, i, avoid=None):
        pts = []
        try:
            row = line.offset_curve(offset) if abs(offset) > 1e-6 else line
        except Exception:
            return pts
        if row.is_empty or row.geom_type != "LineString":
            return pts
        shapely.prepare(inside)
        d = spacing / 2
        while d < row.length:
            p = row.interpolate(d)
            if (inside.contains(p) and not kept_all.contains(p) and (drives.is_empty or drives.distance(p) > 2.0)
                    and not city_trees.query(p.buffer(4.0)).size
                    and not xtree.query(p.buffer(TREE_CLEAR["crosswalk"]), predicate="intersects").size
                    and not light_tree.query(p.buffer(TREE_CLEAR["light"]), predicate="intersects").size
                    and not foot_tree.query(p.buffer(TREE_CLEAR["building"]), predicate="intersects").size
                    and (avoid is None or not avoid.contains(p)) and clear_of_others(p, i)):
                pts.append((round(p.x, 2), round(p.y, 2)))
            d += spacing
        return pts

    def driveway_gaps(line, half, area):
        """Bands across a curb-side strip where a driveway opens: from the curb in, the driveway's span plus 0.5 m."""
        gaps = []
        for k in dtree.query(line.buffer(half + 1.0)):
            d = drive_polys[k]
            if d.distance(line) > half + 1.0 or d.is_empty:
                continue
            ds = [line.project(Point(c)) for c in d.exterior.coords]
            a, b = max(0.0, min(ds) - 0.5), min(line.length, max(ds) + 0.5)
            if b - a < 0.5:
                continue
            c = d.centroid
            m = line.project(c)
            p0, p1 = line.interpolate(max(0.0, m - 0.5)), line.interpolate(min(line.length, m + 0.5))
            left = (p1.x - p0.x) * (c.y - p0.y) - (p1.y - p0.y) * (c.x - p0.x) > 0
            sub = shapely.ops.substring(line, a, b)
            if sub.length < 0.5:
                continue
            band = sub.buffer((half + 0.5) * (1 if left else -1), single_sided=True)
            if band.intersects(area):
                gaps.append(band)
        return unary_union(gaps) if gaps else Polygon()

    # Pass 2: each line's surfaces, arterials first, then by name and line.
    out, claimed = {}, Polygon()
    for i in sorted(first, key=lambda i: (by_i[i]["row"] != "arterial/collector", by_i[i]["name"], i)):
        f = first[i]
        line, half, t, sp = f["line"], f["half"], f["t"], NEW_TREE_SPACING[f["t"]]
        own = areal(shapely.difference(f["carriage"], claimed, grid_size=0.001))  # (on a 1 mm grid: a plain overlay misses slivers)
        claimed = areal(shapely.union(claimed, f["carriage"], grid_size=0.001))
        free = own.difference(kept_all)
        rec = {"treatment": t, "pavers": Polygon(), "soft": Polygon(), "planting": Polygon(), "trees": [], "path": f["path"]}
        if t in ("walking", "partial", "oneway", "bus"):
            # The 20 ft path, and any part of another line's that falls in this line's ground: pavers (a travel lane stays asphalt).
            rec["pavers"] = own.intersection(path_all).difference(travel_all)
        if t in ("walking", "partial", "bus"):
            # A soft surface between the path (or the bus lanes) and each curb, the trees' beds in it, a gap at each
            # crossing and driveway.
            rec["soft"] = free
            clear = f.get("clear_half", FIRE_CLEAR / 2)
            bed_w = min(1.8, half - clear - 2 * BED_MARGIN)
            off = clear + BED_MARGIN + bed_w / 2
            room = free.difference(xwalk.buffer(0.3)).difference(drives.buffer(0.5))
            if bed_w >= 0.9:
                rec["trees"] = tree_row(line, off, sp, room, i) + tree_row(line, -off, sp, room, i)
            beds = []
            for x, y in rec["trees"]:
                d = line.project(Point(x, y))
                a, b = line.interpolate(max(0.0, d - 0.5)), line.interpolate(min(line.length, d + 0.5))
                ux, uy = b.x - a.x, b.y - a.y
                ul = math.hypot(ux, uy) or 1.0
                ux, uy = ux / ul, uy / ul
                L2, W2 = TREE_BED_LEN / 2, bed_w / 2
                beds.append(Polygon([(x + ux * L2 - uy * W2, y + uy * L2 + ux * W2), (x - ux * L2 - uy * W2, y - uy * L2 + ux * W2),
                                     (x - ux * L2 + uy * W2, y - uy * L2 - ux * W2), (x + ux * L2 + uy * W2, y + uy * L2 - ux * W2)]))
            if beds:
                # (a bed cut down by a crossing or a driveway's gap to under 40 cm round its tree loses the tree)
                keep = [k for k, b in enumerate(beds) if b.intersection(room).contains(Point(rec["trees"][k]).buffer(0.4, quad_segs=4))]
                rec["trees"], beds = [rec["trees"][k] for k in keep], [beds[k] for k in keep]
            if beds:
                rec["planting"] = unary_union(beds).intersection(room)
                rec["soft"] = rec["soft"].difference(rec["planting"])
        else:
            # A planted strip: the ground the street no longer keeps, broken at each crossing and driveway (asphalt there).
            gaps = driveway_gaps(line, half, free)
            rec["planting"] = free.difference(xwalk.buffer(0.3)).difference(gaps)
            avoid = gaps.buffer(TREE_CLEAR["gap"]) if not gaps.is_empty else None
            if t == "oneway":
                width = 2 * half - FIRE_CLEAR - CURB_GAP
                c = (FIRE_CLEAR + CURB_GAP) / 2
                offs = [c - width / 4, c + width / 4] if width >= 5 else [c]
            else:
                offs = [half - PARKING_LANE / 2, -(half - PARKING_LANE / 2)]
            rec["trees"] = [p for o in offs for p in tree_row(line, o, sp, rec["planting"], i, avoid)]
        for k in ("pavers", "soft", "planting"):
            rec[k] = rec[k].buffer(0) if not rec[k].is_empty else rec[k]
        for x, y in rec["trees"]:
            new_trees.setdefault((int(x // 4), int(y // 4)), []).append((x, y, i))
        if not any(not rec[k].is_empty for k in ("pavers", "soft", "planting")):
            continue
        out[i] = rec
    paved = unary_union(paved_corners) if paved_corners else Polygon()

    # The checks (build.py --check runs them in CI). No bed and no new tree in any street's 20 ft path (held at exactly
    # 20 ft), its travel lane or its kept lanes; and no ground counted twice.
    planting = unary_union([r["planting"] for r in out.values()])
    over = shapely.intersection(planting, check_all, grid_size=0.001).area
    assert over < 0.05, f"{over:.2f} m² of planting inside a street's 20 ft path or kept lanes"
    shapely.prepare(check_all)
    bad = [(x, y) for r in out.values() for x, y in r["trees"] if check_all.contains(Point(x, y))]
    assert not bad, f"new trees inside a street's 20 ft path or kept lanes: {bad[:5]}"
    parts = [r[k] for r in out.values() for k in ("pavers", "soft", "planting") if not r[k].is_empty] + [paved]
    total = sum(g.area for g in parts)
    union = shapely.union_all(parts, grid_size=0.001).area
    assert abs(total - union) < 1.0, f"remade ground counted twice: {total:.1f} m² summed, {union:.1f} m² in all"
    return out, paved


WALK_CELL = 0.5  # the walking mask's cell, metres
# Half the width of a bridge's deck, by Overture's class (ours: the data has the line, not the width). Wide enough that
# the streetlights Dominion's records put on each bridge stand on its deck: a footway's within 0.6 m of its line, a
# cycleway's 2.4 m out, at its rail.
BRIDGE_HALF = {"footway": 1.5, "path": 2.0, "cycleway": 2.8, "pedestrian": 2.0}
ROAD_BRIDGE_HALF = 4.5


@remember
def walk_mask(league, parcels, cross, carriage, walks, buildings, water=None, decks=None, open_streets=None):
    """
    Where people walk: the sidewalks, as a raster the walk's people route on (Jason: "people here generally keep to the
    sidewalks"). From the parcels: the public right of way is what no parcel covers inside the League's area. People
    keep to it, and to the sidewalk strip the model draws, out of the carriageway, within 7.5 m of a curb (so not out
    over open water or a park's middle), never on the water itself (water.py), and never inside a building. They cross the street at corners, at the crosswalks
    (crosswalks() above), and walk anywhere across the walking and shared streets and the courtyards (open_streets), but
    not through their beds. Only the largest connected network is kept, so nobody is stranded on a sliver.
    Returns (meta, bytes): cells WALK_CELL square from (x0, y0), rows south to north, packed a bit a cell (high bit
    first) and zlib-compressed.
    """
    row_of_way = league.difference(unary_union([Polygon(p["poly"]).buffer(0) for p in parcels.values()]))
    side = row_of_way.union(walks).difference(carriage).intersection(carriage.buffer(7.5)).intersection(league)
    walk = side.union(unary_union(cross).intersection(league)).difference(unary_union(buildings).buffer(0.3))
    if water is not None and not water.is_empty:
        walk = walk.difference(water.buffer(0.3))
    if decks is not None and not decks.is_empty:
        walk = walk.union(decks.buffer(-0.2))  # across the footbridges
    if open_streets is not None and not open_streets.is_empty:
        walk = walk.union(open_streets.intersection(league.buffer(7.0)))  # the walking and shared streets, kerb to kerb
        walk = walk.difference(unary_union(buildings).buffer(0.3))        # and still never inside a building
    walk = walk.buffer(0)
    minx, miny, maxx, maxy = league.bounds
    x0, y0 = math.floor(minx), math.floor(miny)
    w, h = int(math.ceil((maxx - x0) / WALK_CELL)), int(math.ceil((maxy - y0) / WALK_CELL))
    xs = x0 + (np.arange(w) + 0.5) * WALK_CELL
    ys = y0 + (np.arange(h) + 0.5) * WALK_CELL
    shapely.prepare(walk)
    mask = np.zeros((h, w), bool)
    for r0 in range(0, h, 256):
        X, Y = np.meshgrid(xs, ys[r0:r0 + 256])
        mask[r0:r0 + 256] = shapely.contains_xy(walk, X, Y)
    # The largest network of cells touching (eight ways), found breadth first.
    flat = mask.ravel()
    seen = np.zeros(flat.size, bool)
    best = None
    for s in np.flatnonzero(flat):
        if seen[s]:
            continue
        seen[s] = True
        comp, q = [s], deque([s])
        while q:
            v = q.popleft()
            r, c = divmod(int(v), w)
            for dr in (-1, 0, 1):
                rr = r + dr
                if 0 <= rr < h:
                    for dc in (-1, 0, 1):
                        cc = c + dc
                        if (dr or dc) and 0 <= cc < w:
                            u = rr * w + cc
                            if flat[u] and not seen[u]:
                                seen[u] = True
                                comp.append(u)
                                q.append(u)
        if best is None or len(comp) > len(best):
            best = comp
    keep = np.zeros(flat.size, bool)
    keep[np.array(best or [], dtype=np.int64)] = True
    meta = {"cell": WALK_CELL, "x0": x0, "y0": y0, "w": w, "h": h, "walkable": int(keep.sum()),
            "note": "Rows south to north (survey y; the walk's z is -y), a bit a cell, high bit first, zlib."}
    return meta, zlib.compress(np.packbits(keep).tobytes(), 9)


def everyday_bundle(parcels, plan, detail, doors):
    """The "Day to day" panel's data: the walk network (from everyday.py), the places open today, the proposal's
    ground floors at their doors, where each lot is on the network and which tract it's in, what has opened, rent,
    and the metro's rates of new places."""
    E = json.load(open(EVERYDAY))
    nodes, edges = E["graph"]["nodes"], E["graph"]["edges"]
    lines = [LineString([nodes[i], nodes[j]]) for i, j, _ in edges]
    tree = shapely.STRtree(lines)

    def snap(x, y):
        p = Point(x, y)
        k = int(tree.nearest(p))
        return [k, round(lines[k].project(p), 1), round(lines[k].distance(p), 1)]
    kinds = [k["id"] for k in E["kinds"]]
    kind_of = {b: k["id"] for k in E["kinds"] for b in k["businesses"]}
    proposed = []
    for sh in detail["shops"]:
        if sh.get("court"):
            continue  # a business's second front, onto a courtyard: counted once, at its street door
        w = detail["walls"][sh["wall"]]
        x, y = w["ax"] + w["dx"] * sh["door"] + w["nx"] * 1.6, w["ay"] + w["dy"] * sh["door"] + w["ny"] * 1.6
        k = kind_of.get(sh["business"])
        g = sh["source"].split(":", 1)[1]
        sector = {"food": "food", "retail": "shop"}.get(plan[g]["kind"], "service")
        proposed.append(snap(x, y) + [kinds.index(k) if k else -1, g, sector])
    tracts = [(Polygon(t["rings"][0]).buffer(0), i) for i, t in enumerate(E["tracts"])]
    lots = {}
    for g, p in parcels.items():
        if g in doors:
            x, y = doors[g]
        else:
            c = Polygon(p["poly"]).buffer(0).representative_point()
            x, y = c.x, c.y
        tract = next((i for poly, i in tracts if poly.contains(Point(x, y))), -1)
        lots[g] = snap(x, y) + [tract]
    keep = ("median_rent", "median_rent_moe", "homes", "renting", "rent_burdened", "geoid", "name", "rings")
    return {
        "version": 1,
        "speed_mps": E["walk"]["speed_mps"], "note": E["walk"]["note"], "retrieved": E["retrieved"],
        "kinds": E["kinds"],
        "nodes": nodes, "edges": edges,
        # [edge, along, offset, kind index]
        "today": [[e, a, o, kinds.index(k)] for e, a, o, k in E["places"]],
        # [edge, along, offset, kind index (-1: an office, not a kind a neighbour walks to), gpin, sector]
        "proposed": proposed,
        # gpin -> [edge, along, offset, tract index]
        "lots": lots,
        # gpin -> the converted ground floor's floor area (sq ft), for what it would rent for
        "units": {g: r["unit_sqft"] for g, r in plan.items() if r.get("status") == "converted"},
        "opened": E["opened"],
        "tracts": [{k: t[k] for k in keep} for t in E["tracts"]],
        "bds": E["bds"],
        # Brief 2's pace: of HC-G2's ground floors, 15 to 40 open at its steady state; the map opens them all.
        "pace": {"lo": 15, "hi": 40, "of": sum(1 for r in plan.values() if r.get("status") == "converted" and r["amendment"]),
                 "says": next(c["says"] for c in ghent_chorus.CITED if c["name"] == "pace"), "source": ghent_chorus.BRIEF2[0]},
        "sources": E["sources"],
    }


def clumps_from(shape, dx, dy):
    """A tree's clumps (a count, then five bytes each, the first two metres east and north of its trunk in 0.2 m), its trunk
    moved so that what stood at the old one is dx, dy from the new."""
    out = bytearray(shape)
    for i in range(1, len(out), 5):
        for j, d in ((i, dx), (i + 1, dy)):
            v = (out[j] - 256 if out[j] > 127 else out[j]) + round(d / 0.2)
            assert -128 <= v <= 127, "a clump too far from its trunk"
            out[j] = v & 255
    return bytes(out)


def main(check=False, baseline=None):
    S = json.load(open(SURVEY))
    PR = json.load(open(PROPOSAL))
    parcels = {p["gpin"]: p for p in S["parcels"]}
    plan = PR["parcels"]
    U = Unpacked()
    facts = {}
    REC = json.load(open(BUILDINGS))
    # The City's inventory, checked against the laser survey (plants.json): a tree whose crown the laser saw takes its height
    # and spread from it; one with no crown there, or that falls on a roof or on another tree's point, is left out; and
    # the trees the inventory doesn't have join it, no species given. Each: x, y, form, trunk (inches), species, top, crown,
    # and the height its branches start at (None where the laser's returns under its crown don't say).
    # Last, the clumps of branches it found in the crown: a count, then five bytes each (plants.json's "about" says which).
    PL = json.load(open(PLANTS))
    packed, clumps, at = base64.b64decode(PL["clumps"]), [], 0
    while at < len(packed):
        clumps.append(packed[at:at + 1 + 5 * packed[at]])
        at += len(clumps[-1])
    assert len(clumps) == len(PL["trees"]) + len(PL["more"]), "plants.json's clumps don't match its trees"
    gone, seen = set(PL["gone"]), {t[0]: (*t[1:5], t[5] if len(t) > 5 else None, c) for t, c in zip(PL["trees"], clumps)}
    n_listed, listed = len(S["trees"]), []
    for k, (x, y, form, dbh, name, *measured) in enumerate(S["trees"]):
        if k in seen:
            x, y, r, h, base, shape = seen[k]
            listed.append((x, y, form, dbh, name, h, r or None, base, shape))
        elif k not in gone:
            listed.append((x, y, form, dbh, name, measured[0] if measured else None, None, None, b"\0"))
    carriage_mid = unary_union([LineString(st["line"]).buffer(STREET_HALF.get(st["row"], 4.5) - 0.3, cap_style="flat") for st in S["streets"] if len(st["line"]) >= 2])
    shapely.prepare(carriage_mid)
    found = []
    for (x, y, r, h, *base), shape in zip(PL["more"], clumps[len(PL["trees"]):]):
        q = Point(x, y)
        if carriage_mid.contains(q):  # the laser saw a crown, not a trunk: one whose middle hangs over a street stands at its side
            e = min((g.exterior for g in polys(carriage_mid)), key=q.distance)
            e = e.interpolate(e.project(q))
            d = e.distance(q) or 1.0
            if d > r:
                continue
            x, y = round(e.x + (e.x - x) / d * 0.6, 2), round(e.y + (e.y - y) / d * 0.6, 2)
            shape = clumps_from(shape, q.x - x, q.y - y)  # its branches stay where the laser saw them
        found.append((x, y, "found", None, None, h, r, base[0] if base else None, shape))
    S["trees"] = listed + found
    # The third change to the baseline (carfree.py): car-free, as the Upcycle the Suburbs model draws it. Its new
    # buildings join the survey's after them, so every building index the proposal holds still points where it did.
    CF = json.load(open(CARFREE)) if os.path.exists(CARFREE) and not baseline else None
    n_standing = len(S["buildings"])
    cf_on = {}  # gpin -> the car-free lots on it
    if CF:
        for k, lot in enumerate(CF["lots"]):
            for g in lot["parcels"]:
                cf_on.setdefault(g, []).append(lot)
            for poly in lot["buildings"]:
                S["buildings"].append({"parcel": next(iter(lot["parcels"])), "type": "residential", "h": lot["height_m"],
                                       "in_area": True, "poly": poly, "new": True, "source": f"carfree:lot:{k}"})

    def addr_title(a):
        return " ".join(w.capitalize() if not w[:1].isdigit() else w for w in (a or "").split()) or None

    league = unary_union([Polygon(r) for r in S["league"]])
    hcg2 = unary_union([Polygon(r).buffer(0) for r in S["hcg2"]])

    # --- the ground: streets (each name its own element), sidewalks, lots, the two lines
    by_name = {}
    for s in S["streets"]:
        by_name.setdefault(s["name"], {"row": s["row"], "lines": []})["lines"].append(LineString(s["line"]))
    # The first change to the baseline (streets.py): each street's new surfaces, cut out of its asphalt below.
    SP = json.load(open(STREETS_PLAN)) if os.path.exists(STREETS_PLAN) and not baseline else {"segments": []}
    if CF:
        # Car-free takes the place of the first change's streets: every street the model remakes is walked, but for the
        # bus's lanes where a bus runs; the median crossovers stay corners; no driveway is left to keep open.
        SP = {"source": CF["source"] + "; " + CF["sources"]["streets"] + "; " + CF["sources"]["buses"],
              "rule": CF["rules"]["streets"] + " " + CF["rules"]["buses"], "driveways": [],
              "segments": [seg for seg in SP["segments"] if seg["treatment"] == "corner"]
                          + [{"i": int(i), **v, "matched": True} for i, v in CF["streets"].items()]}
    # Each line is laid out at the width its name is drawn (its first line's class), and the crosswalks are shared with
    # the walk mask. Open water (water.py, from the City's Water layer): sidewalks and lots stop at its edge; streets cross
    # it (bridges), and keep their asphalt there.
    drawn_row = {}
    for st in S["streets"]:
        drawn_row.setdefault(st["name"], st["row"])
    half_at = [STREET_HALF.get(drawn_row[st["name"]], 4.5) for st in S["streets"]].__getitem__
    cross = crosswalks([LineString(s["line"]) for s in S["streets"]], half_at)
    W = json.load(open(WATER)) if os.path.exists(WATER) else {"bodies": []}
    water_bodies = [(b, unary_union([Polygon(p[0], p[1:]).buffer(0) for p in b["polygons"]])) for b in W["bodies"]]
    water = unary_union([g for _, g in water_bodies]) if water_bodies else Polygon()
    remade, paved_corners = street_treatments(S, SP, league, half_at, water, json.load(open(LIGHTS))["lights"], cross)
    unpaved = unary_union([r[k] for r in remade.values() for k in ("pavers", "soft", "planting") if not r[k].is_empty] + [paved_corners])
    # The ground as measured (surfaces.py): each street's asphalt by its tone, the lots' paving.
    SF = json.load(open(SURFACES)) if os.path.exists(SURFACES) else {"meta": {}, "paved": {}, "streets": {}}
    tone, tone_n = {}, 0
    if SF["streets"]:
        cut_ac = SF["meta"]["cuts"]["asphalt|concrete"]
        asph = sorted(v["median"] for v in SF["streets"].values() if v["median"] < cut_ac)
        tone_n = len(asph)
        t1, t2 = asph[len(asph) // 3], asph[2 * len(asph) // 3]
        for n, v in SF["streets"].items():
            tone[n] = ("street_concrete" if v["median"] >= cut_ac else "street_fresh" if v["median"] < t1
                       else "street" if v["median"] < t2 else "street_worn")
    LASER = "the U.S. Geological Survey's LiDAR, flown 19 February 2024"
    TONE = {
        "street_concrete": f"Today it reads as concrete to {LASER}, not asphalt. Jason, 2026-12-05: \"the courts and mews are typically concrete.\"",
        "street_fresh": f"Today its asphalt reads among the darkest third of the League's {{n}} measured asphalt streets to {LASER}. Fresh "
                        "asphalt is near black and greys as it weathers, so it was most likely repaved more recently than most.",
        "street": f"Today its asphalt reads in the middle third of the League's {{n}} measured asphalt streets to {LASER}.",
        "street_worn": f"Today its asphalt reads among the lightest third of the League's {{n}} measured asphalt streets to {LASER}: "
                       "fresh asphalt is near black and greys as it weathers, so its paving is most likely older than most.",
    }
    covered = Polygon()
    street_polys = []
    for name in sorted(by_name, key=lambda n: (by_name[n]["row"] != "arterial/collector", n)):
        st = by_name[name]
        half = STREET_HALF.get(st["row"], 4.5)
        g = unary_union([ln.buffer(half, quad_segs=3, cap_style="flat") for ln in st["lines"]]).simplify(0.25).difference(covered)
        covered = covered.union(g)
        street_polys.append((name, st["row"], g))
        geo = Geo()
        for q in polys(g.difference(unpaved).buffer(0)):  # the asphalt this change leaves
            geo.flat(q, Y["street"])
        src = f"street:{name}"
        U.node(f"street_{len(street_polys)}", {"group": "streets", "kind": "street_arterial" if st["row"] == "arterial/collector" else "street_residential", "source": src}, {tone.get(name, "street"): geo})
        nice = addr_title(name)
        facts[src] = {"name": nice, "arrival": f"Onto {nice}{', an arterial or collector street' if st['row'] == 'arterial/collector' else ''}.", "answer": [
            f"{nice}: {'an arterial or collector street' if st['row'] == 'arterial/collector' else 'a residential street'}, in the City's classification."
            + (" NFK2050 points a neighborhood's shops toward streets like this one (p. 69)." if st["row"] == "arterial/collector" else "")
            + (" Jason's maximal proposal opens its whole frontage." if name in ("GRAYDON AVENUE", "BLOW STREET") else "")]}
        if name in tone:
            said = TONE[tone[name]].format(n=tone_n)
            if tone[name] == "street_fresh" and st["row"] == "arterial/collector":
                said += " Jason, 2026-12-05: \"main roads are repaved more often.\""
            facts[src]["answer"].append(said)
    walks = unary_union([ln.buffer(STREET_HALF.get(by_name[n]["row"], 4.5) + SIDEWALK_W, quad_segs=3, cap_style="flat")
                         for n in by_name for ln in by_name[n]["lines"]]).simplify(0.25).difference(covered).difference(water).buffer(0)
    # Every 20 ft path lies on the street as drawn (its asphalt or pavers), never under a sidewalk (build.py --check).
    drawn = unary_union([g for _, _, g in street_polys])
    for i, rec in remade.items():
        if rec["path"] is not None:
            miss = rec["path"].difference(drawn).area
            assert miss < PATH_OFF_DRAWN_M2, f"street line {i}: {miss:.2f} m² of its 20 ft path off the drawn street"
    geo = Geo()
    for q in polys(walks):
        geo.flat(q, Y["sidewalk"])
    U.node("sidewalks", {"group": "sidewalks", "kind": "sidewalk", "source": "sidewalks"}, {"sidewalk": geo})
    facts["sidewalks"] = {"name": "the sidewalk", "answer": ["A sidewalk, drawn along every street: the City maps its sidewalks as lines, and this model infers their width."]}
    # The remade streets: each treated line's soft surface, pavers and planting, with what changed and why.
    NOUN = {"walking": "a walking street", "partial": "a partial walking street", "oneway": "one-way", "parking": "its curb lane given to planting",
            "bus": "a bus street"}
    WHAT = {
        "walking": "car-free, with a paved path 20 ft (6.1 m) wide down the middle kept clear for fire engines, deliveries and the few driveways, and a soft surface with a row of trees along each curb",
        "partial": "one shared lane kept at walking pace for the cars that need it, on a paved path 20 ft (6.1 m) wide kept clear for fire engines; a soft surface with a row of trees along each curb",
        "oneway": "one travel lane, with pavers beside it so that 20 ft (6.1 m) stays clear for fire engines; the rest, its parking included where it has any, is a planted strip with trees, broken at driveways and crossings",
        "parking": "its travel lanes stay; its curb lane (parking, where it has any; the City's data doesn't map parking) becomes a planted strip with trees along each curb, broken at driveways and crossings",
        "bus": "car-free but for the bus: its bus lanes (12 ft each, two on a two-way street, one on a one-way street or a divided road's carriageway) stay asphalt down the middle, pavers make up a 20 ft (6.1 m) clear path where one lane alone is narrower, and a soft surface with a row of trees runs along each curb where there's room",
    }
    FIRE = ("The rule and the lane widths are ours. Keeping 20 ft clear on every street is Jason's choice: the width the "
            "International Fire Code (2021, §503.2.1, as Virginia adopts it) sets for a fire apparatus access road. Whether "
            "that section governs an existing street the city remakes is open. The City's trees and Dominion's streetlights "
            "are drawn where their data puts them: on some streets they stand in the 20 ft path, and the City's trees aren't "
            "pruned to 13 ft 6 in.")
    seg_of = {seg["i"]: seg for seg in SP["segments"]}
    CHANGE3 = ("The third change to the baseline: car-free, as the Upcycle the Suburbs model draws Ghent (Jason, 2026-12-13: "
               "\"We're trying to go car free - lets focus on the goal\"). It takes the place of the first change's streets.")
    planted = []  # the trees this change plants: (x, y, street line)
    for i, rec in sorted(remade.items()):
        seg = seg_of[i]
        nice = addr_title(seg["name"])
        src = f"street:{seg['name']}:{i}"
        for kind, mat, y in (("walkway", "soft", Y["soft"]), ("shared_lane", "pavers", Y["pavers"]), ("planting", "planting", Y["planting"])):
            g = rec[mat]
            if g.is_empty:
                continue
            geo = Geo()
            for q in polys(g):
                geo.flat(q, y)
            U.node(f"remade_{i}_{kind}", {"group": "streets", "kind": kind, "source": src}, {mat: geo})
        planted += [(x, yy, i) for x, yy in rec["trees"]]
        facts[src] = {"name": f"{nice}, {NOUN[rec['treatment']]}", "arrival": f"Onto {nice}: {NOUN[rec['treatment']]}.", "answer": [
            f"{nice}, in this change: {WHAT[rec['treatment']]}.",
            f"Why: {seg['why']}.",
            (CHANGE3 + " " + FIRE + " The street's class and one-way status are the City's; the bus routes are HRT's." if CF else
             "The first change to the baseline proposal, pedestrianization at its fullest (Jason's choice). " + FIRE
             + " The street's class, one-way status and driveways are the City's.")
            + (" Which way it would run is for a traffic study." if rec["treatment"] == "oneway" else "")]}
    if paved_corners and not paved_corners.is_empty:
        geo = Geo()
        for q in polys(paved_corners):
            geo.flat(q, Y["pavers"])
        U.node("remade_corners", {"group": "streets", "kind": "shared_lane", "source": "street:corners"}, {"pavers": geo})
        facts["street:corners"] = {"name": "a paved corner", "answer": [
            "A corner where every street meeting it has gone car-free or shared, paved over in this change (ours)."],
            "arrival": "Onto a paved corner."}
    open_streets = unary_union([r[k] for r in remade.values() for k in ("pavers", "soft") if r["treatment"] in ("walking", "partial", "bus") and not r[k].is_empty]
                               + [paved_corners])
    # The courtyards, the second change to the baseline (courtyards.py's rule): passages the city buys through blocks' back
    # yards, next to buildings the baseline converts, each opening into a courtyard where there's room; Belgian block, with a
    # planted bed and a tree at the courtyard's heart.
    courts = courtyards.find(S, plan, [Polygon(b["poly"]).buffer(0) if len(b["poly"]) >= 3 else Polygon() for b in S["buildings"][:n_standing]],
                             [(LineString(s["line"]), s["name"]) for s in S["streets"]]) if not baseline else []
    # Car-free (the third change) comes after the courtyards (the second): a new building keeps 1 m clear of every passage,
    # and where one runs through its lot, the building is cut and the passage runs through it.
    if CF and courts:
        clear = unary_union([c["passage"].union(c["court"]) if c["court"] is not None else c["passage"] for c in courts]).buffer(1.0)
        extra = []
        for b in S["buildings"][n_standing:]:
            q = Polygon(b["poly"]).buffer(0)
            if not q.intersects(clear):
                continue
            pieces = [orient(Polygon(g.exterior), 1.0) for g in polys(q.difference(clear)) if g.area >= 15.0]
            b["poly"] = [[round(x, 2), round(y, 2)] for x, y in pieces[0].exterior.coords] if pieces else []
            extra += [{**b, "poly": [[round(x, 2), round(y, 2)] for x, y in g.exterior.coords]} for g in pieces[1:]]
        S["buildings"] += extra
    cf_foot = {}  # each car-free lot's footprint as drawn (after the passages)
    for b in S["buildings"][n_standing:]:
        if len(b["poly"]) >= 3:
            cf_foot[b["source"]] = cf_foot.get(b["source"], 0.0) + Polygon(b["poly"]).area
    if CF:
        for k, lot in enumerate(CF["lots"]):
            drawn = cf_foot.get(f"carfree:lot:{k}", 0.0)
            if abs(drawn - lot["footprint_m2"]) > 0.5:
                f = drawn / lot["footprint_m2"]
                lot["people"], lot["homes"], lot["footprint_m2"] = round(lot["people"] * f, 2), round(lot["homes"] * f, 1), round(drawn, 1)
    court_all = unary_union([c["passage"].union(c["court"]) if c["court"] is not None else c["passage"] for c in courts]) if courts else Polygon()
    court_shop_buildings = {bi for c in courts for bi in c["converted"]}
    court_bed_m2, court_beds = [], []
    court_near = [(c["passage"].union(c["court"]) if c["court"] is not None else c["passage"]).buffer(1.5) for c in courts]
    court_shops = [0] * len(courts)  # the shopfronts the buildings loop opens onto each courtyard
    for k, c in enumerate(courts):
        whole = c["passage"].union(c["court"]) if c["court"] is not None else c["passage"]
        bed = Polygon()
        if c["court"] is not None:
            mid = c["court"].centroid
            bed = mid.buffer(2.2, quad_segs=6).intersection(c["court"])
            planted.append((round(mid.x, 2), round(mid.y, 2), -1))
        court_bed_m2.append(bed.area)
        court_beds.append(bed)
        geo, pg = Geo(), Geo()
        for q in polys(whole.difference(bed).buffer(0)):
            geo.flat(q, Y["court"])
        for q in polys(bed):
            pg.flat(q, Y["court"] + 0.06)
        src = f"courtyard:{k}"
        U.node(f"courtyard_{k}", {"group": "streets", "kind": "walkway", "source": src}, {"court": geo, **({"planting": pg} if not bed.is_empty else {})})
        a, b = (addr_title(n) for n in c["streets"])
        n_lots, m2 = len(c["lots"]), sum(c["lots"].values())
        facts[src] = {"name": "a courtyard passage", "arrival": f"Into a courtyard passage between {a} and {b}.", "answer": [
            f"A passage through this block's back yards, joining {a} and {b}{', opening into a courtyard' if c['court'] is not None else ''}: "
            f"about {m2:,.0f} m² the city would buy, from {n_lots} lot{'s' if n_lots != 1 else ''}.",
            f"Shops open onto it from {len(c['converted'])} building{'s' if len(c['converted']) != 1 else ''} the baseline converts.",
            "The second change to the baseline. Where it runs is our rule: a passage 4 m wide whose centre line keeps about 2 m from "
            "every building, through the back yards between two streets, past a converted building, round the places the proposal "
            "keeps and the City's parks. On each converted building beside it, the middle ground-floor window facing the passage "
            "becomes a door (ours: the one exception to keeping doors and windows where they are). The lots and buildings are the City's.",
            "It's paved in Belgian block, granite setts, as Ghent paves: Jason, 2026-12-05: \"I can't remember the last time I saw "
            "brick pavers in Ghent; that's more downtown. In this neighborhood we use Belgian block.\""]}
    # People walk the passages and courtyards, but not through the courtyard's bed and its tree.
    open_streets = open_streets.union(court_all.difference(unary_union(court_beds)) if court_beds else court_all)
    taken = covered.union(walks).union(water).union(court_all)
    # The water itself, a metre down (ours), and a bank from it up to the street wherever it meets land: not where the
    # City's polygon was cut off at the edge of what's drawn.
    edge_of_drawing = league.buffer(400 * 0.3048).boundary  # survey.py's ring of neighbours, 400 ft
    for wi, (b, g) in enumerate(water_bodies):
        src = f"water:{b['id']}" + ("" if b["name"] else f":{wi}")
        surface, bank = Geo(), Geo()
        for q in polys(g):
            surface.flat(q, Y["water"])
            q = orient(q, 1.0)  # exterior anticlockwise, holes clockwise: the water lies to the left of every ring
            for r in [q.exterior, *q.interiors]:
                cs = list(r.coords)
                for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
                    d = math.hypot(x2 - x1, y2 - y1)
                    if d < 0.05 or edge_of_drawing.distance(Point((x1 + x2) / 2, (y1 + y2) / 2)) < 0.8:
                        continue
                    nx, ny = -(y2 - y1) / d, (x2 - x1) / d
                    bank.face([[x1, Y["water"], -y1], [x2, Y["water"], -y2], [x2, Y["street"], -y2], [x1, Y["street"], -y1]], [nx, 0.0, -ny])
        U.node(f"water_{wi}", {"group": "water", "kind": "water", "source": src}, {"water": surface})
        U.node(f"bank_{wi}", {"group": "water", "kind": "bank", "source": src}, {"bank": bank})
        nm = b["name"]
        facts[src] = {"name": nm or "the water", "arrival": f"Over {nm}." if nm else "Over open water.", "answer": [
            f"{nm[0].upper() + nm[1:] if nm else 'Open water'}, where the City's GIS maps it (its Water layer). "
            "The bank is drawn about a metre above the water: that height is ours."]}
    # Bridges over the water (water.py: Overture's lines flagged is_bridge): a deck at the sidewalk's height for a path,
    # the street's for a road, with its slab's edge showing over the water. Their widths are ours (BRIDGE_HALF).
    foot_decks = []
    hague = next((b["name"] for b, _ in water_bodies if b["name"]), None) or "the water"
    for bi, br in enumerate(W.get("bridges", [])):
        line = LineString(br["line"])
        road = br["class"] not in BRIDGE_HALF
        deck = line.buffer(ROAD_BRIDGE_HALF if road else BRIDGE_HALF[br["class"]], cap_style="flat").difference(covered)
        if not road:
            deck = deck.difference(walks)
        deck = deck.buffer(0)
        if deck.area < 2:
            continue
        top = Y["street"] + 0.01 if road else Y["sidewalk"]
        geo = Geo()
        for q in polys(deck):
            geo.flat(q, top)
            for r in [orient(q, 1.0).exterior, *orient(q, 1.0).interiors]:
                cs = list(r.coords)
                for (x1, y1), (x2, y2) in zip(cs, cs[1:]):
                    d = math.hypot(x2 - x1, y2 - y1)
                    if d < 0.05 or not water.contains(Point((x1 + x2) / 2, (y1 + y2) / 2)):
                        continue
                    nx, ny = (y2 - y1) / d, -(x2 - x1) / d  # right of the ring: outward
                    geo.face([[x1, top, -y1], [x2, top, -y2], [x2, top - 0.55, -y2], [x1, top - 0.55, -y1]], [nx, 0.0, -ny])
        if not road:
            foot_decks.append(deck)
        src = f"bridge:{bi}"
        U.node(f"bridge_{bi}", {"group": "bridges", "kind": "bridge", "source": src}, {"street" if road else "deck": geo})
        what = {"footway": "a footway", "path": "a path", "cycleway": "a cycleway", "pedestrian": "a walkway"}.get(br["class"], "a road")
        name = br["name"] or what
        facts[src] = {"name": f"{name}'s bridge" if br["name"] else f"{what}'s bridge", "arrival": f"Onto the bridge over {hague}.", "answer": [
            f"{name[0].upper() + name[1:]}, on a bridge over {hague}, where OpenStreetMap maps it (via Overture Maps). How wide it's drawn is ours."]}
    foot_decks = unary_union(foot_decks) if foot_decks else Polygon()

    # Each lot is a lawn but for its paving, where the laser and the summer photo agree it isn't grass (surfaces.py).
    paved_src = {k: [Polygon(q[0], q[1:]).buffer(0) for q in SF["paved"].get(k, [])] for k in ("asphalt", "concrete")}
    paved_tree = {k: shapely.STRtree(v) for k, v in paved_src.items() if v}
    lot_of, lot_paved = {}, {}
    # Car-free: the City's parking lots and driveways go to yard, where nothing is built on them.
    yard = unary_union([Polygon(q[0], q[1:]).buffer(0) for q in CF["parking"] + CF["driveways"]]).buffer(0.5) if CF else Polygon()
    # What the photo reads as paving at a parking lot's ragged edge, past the City's line round it, goes with the lot.
    yard_near = yard.buffer(3.0)
    shapely.prepare(yard_near)

    # And a small patch in the grass that no building or street comes near leads nowhere once the cars are gone.
    leads_from = shapely.STRtree([Polygon(b["poly"]).buffer(0) for b in S["buildings"] if len(b["poly"]) >= 3] + polys(taken))

    def scrap(q):
        if yard_near.intersects(q):
            return q.area < 60 or q.buffer(-1.0).is_empty
        return q.area < 60 and not len(leads_from.query(q, predicate="dwithin", distance=1.5))

    for gpin, p in parcels.items():
        lot = Polygon(p["poly"]).buffer(0).difference(taken)
        if lot.is_empty:
            continue
        lot_of[gpin] = lot
        r = plan.get(gpin, {})
        prims, rest = {}, lot
        for k, tree in paved_tree.items():
            near = [paved_src[k][i] for i in tree.query(lot, predicate="intersects")]
            pv = unary_union(near).intersection(lot).buffer(0) if near else Polygon()
            if not yard.is_empty:
                pv = unary_union([q for q in polys(pv.difference(yard).buffer(0)) if not scrap(q)])
            if pv.area < 1.0:
                continue
            geo = Geo()
            for q in polys(pv):
                geo.flat(q, Y["lot"])
            prims["paved_" + k] = geo
            lot_paved.setdefault(gpin, {})[k] = pv.area
            rest = rest.difference(pv)
        geo = Geo()
        for q in polys(rest.buffer(0)):
            geo.flat(q, Y["lot"])
        U.node(f"lot_{gpin}", {"group": "lots", "kind": "lot_converted" if r.get("status") == "converted" else "lot",
                               "source": f"parcel:{gpin}"}, {"lawn_converted" if r.get("status") == "converted" else "lawn": geo, **prims})

    # Car-free: the yard the new buildings leave on each lot, held in common, a lawn with a tree at its heart where there's
    # room; people walk across it, but not through the tree's bed.
    cf_beds, cf_courts, cf_trees, cf_court_m2 = [], [], 0, 0.0
    for k, lot in enumerate(CF["lots"] if CF else []):
        # (where one of the second change's passages runs through it, the passage is the passage, and no tree's bed
        # comes within 2.5 m of it)
        courts_k = [q for c in lot["courts"] for q in polys(Polygon(c[0], c[1:]).buffer(0).difference(court_all))]
        # (and where a tree already stands near the heart, that's the courtyard's tree)
        lot["trees"] = [(x, y) for x, y in lot["trees"] if (court_all.is_empty or court_all.distance(Point(x, y)) > 2.5)
                        and not any(math.hypot(t[0] - x, t[1] - y) < 4.0 for t in S["trees"])]
        cf_trees += len(lot["trees"])
        cf_court_m2 += sum(q.area for q in courts_k)
        beds = [Point(x, y).buffer(2.2, quad_segs=6) for x, y in lot["trees"]]
        bed = unary_union(beds).intersection(unary_union(courts_k)) if beds else Polygon()
        geo, pg = Geo(), Geo()
        for c in courts_k:
            for q in polys(c.difference(bed).buffer(0)):
                geo.flat(q, Y["lot"] + 0.03)
        for q in polys(bed):
            pg.flat(q, Y["lot"] + 0.09)
        src = f"carfree:court:{k}"
        U.node(f"carfree_court_{k}", {"group": "lots", "kind": "walkway", "source": src},
               {"commons": geo, **({"planting": pg} if not bed.is_empty else {})})
        planted += [(x, y, -2) for x, y in lot["trees"]]
        cf_beds.append(bed)
        cf_courts += courts_k
        facts[src] = {"name": "a courtyard held in common", "arrival": "Into a new courtyard.", "answer": [
            f"The courtyard of a new building on what is a parking lot today: about {lot['court_m2'] * 10.7639:,.0f} sq ft, "
            "held in common, open to the street through its gate.",
            CHANGE3 + " Where the building stands, and that its courtyard is a lawn with a tree at its heart, are ours."]}
    if cf_courts:
        open_streets = open_streets.union(unary_union(cf_courts)).difference(unary_union(cf_beds + court_beds))

    for key, area, color, width, label in (("boundary_hcg2", hcg2, "line_hcg2", 0.8,
                                            "The edge of HC-G2, Ghent's historic district, whose use table (Table 3.6.11) the amendment would change."),
                                           ("boundary_league", league, "line_league", 0.5,
                                            "The edge of the Ghent Neighborhood League's area (the City's civic-league map): the proposal's reach.")):
        geo = Geo()
        for q in polys(area):
            band = q.exterior.buffer(width / 2, cap_style="flat")
            for b in polys(band):
                geo.flat(b, Y["line"])
        U.node(key, {"group": "boundaries", "kind": key, "source": key}, {color: geo})
        facts[key] = {"name": "this line", "answer": [label], "arrival": label}

    # --- the buildings
    detail = {"walls": [], "openings": [], "shops": []}
    doors = {}  # gpin -> the main building's front door, a step out
    yards = []  # one per house front: what the walk's yard and porch grammar grows from
    # Every footprint, to keep a front door from opening into a neighbour's wall.
    all_polys = [Polygon(b["poly"]).buffer(0) if len(b["poly"]) >= 3 else Polygon() for b in S["buildings"]]
    # Where people walk (the sidewalks and corner crossings), from the parcels: walk_mask above.
    mask_meta, mask_bytes = walk_mask(league, parcels, cross, covered, walks,
                                      [q for q in all_polys if not q.is_empty], water, foot_decks, open_streets)
    # Every courtyard is on the walk's network at both ends (build.py --check): a passage nobody can reach isn't a street.
    mw, mh = mask_meta["w"], mask_meta["h"]
    cells = np.unpackbits(np.frombuffer(zlib.decompress(mask_bytes), np.uint8))[:mw * mh].reshape(mh, mw).astype(bool)

    def walkable_near(x, y, r):
        c0, r0 = int((x - mask_meta["x0"]) / WALK_CELL), int((y - mask_meta["y0"]) / WALK_CELL)
        k = int(math.ceil(r / WALK_CELL))
        sub = cells[max(0, r0 - k):r0 + k + 1, max(0, c0 - k):c0 + k + 1]
        return bool(sub.any())
    for k, c in enumerate(courts):
        ends = [c["path"].coords[0], c["path"].coords[-1]]
        assert all(walkable_near(x, y, 1.5) for x, y in ends), f"courtyard {k}: a passage end off the walk's network"
    # And nobody walks through a new tree: every one this change plants stands off the network.
    def walkable_at(x, y):
        c0, r0 = int((x - mask_meta["x0"]) / WALK_CELL), int((y - mask_meta["y0"]) / WALK_CELL)
        return 0 <= r0 < mh and 0 <= c0 < mw and bool(cells[r0, c0])
    on = [(x, y, i) for x, y, i in planted if walkable_at(x, y)]
    assert not on, f"{len(on)} new trees on the walk's network, e.g. {on[:3]}"
    # The survey cuts a row's footprint at each lot line; a slice past every lot line (a bay or stoop drawn over the
    # right-of-way) belongs to no parcel. Where it overlaps a parcel's building and shares its City height (so it was
    # one footprint), it goes back into that building, so the facade is its outer face.
    owned = [i for i, b in enumerate(S["buildings"]) if b["parcel"] and not all_polys[i].is_empty]
    otree = shapely.STRtree([all_polys[i] for i in owned])
    merged_into = {}
    for i, b in enumerate(S["buildings"]):
        pg = all_polys[i]
        if b["parcel"] or not b["in_area"] or pg.is_empty:
            continue
        grown, best = pg.buffer(0.3), None
        for k in otree.query(grown):
            j = owned[k]
            shared = grown.intersection(all_polys[j]).area
            if shared > 0.5 and S["buildings"][j]["h"] == b["h"] and (best is None or shared > best[0]):
                best = (shared, j)
        if best:
            j = best[1]
            u = all_polys[j].union(pg.buffer(0.05)).buffer(-0.05)
            if isinstance(u, MultiPolygon):
                u = max(u.geoms, key=lambda q: q.area)
            all_polys[j] = u.simplify(0.1)
            all_polys[i] = Polygon()
            merged_into[i] = j
    btree = shapely.STRtree(all_polys)

    def blocked(bi, a, c, n):
        """True when the ground 2 m out from the middle of wall a-c lies inside another building."""
        probe = Point((a[0] + c[0]) / 2 + n[0] * 2.0, (a[1] + c[1]) / 2 + n[1] * 2.0)
        return any(j != bi and all_polys[j].contains(probe) for j in btree.query(probe))
    bstats = {"roofs_measured": 0, "fronts_read": 0, "buildings": 0}
    WALL_NAMES = [k for k in COLORS if k.startswith(("wall_", "shingle_", "stucco_")) and k not in ("wall_context", "wall_new")]
    ROOF_NAMES = ["roof_slate", "roof_brown", "roof_red"]
    records = REC["recs"]
    drawn_records, element_of, n_elements = [], [], 0  # what the walk draws, and which of the model's buildings each belongs to
    measured_of, read_of = {}, {}  # gpin -> its main building's roof was measured; its front was read
    # The third change's new buildings, dressed (standing.dress): each side a street front, the court side its galleries run
    # along, a yard, or blind (within 3 m of a neighbour's lot line or a standing building: no windows).
    jobs, job_of = [], {}
    if CF:
        lot_areas = [unary_union([Polygon(parcels[g]["poly"]).buffer(0) for g in lot["parcels"] if len(parcels[g]["poly"]) >= 3]) for lot in CF["lots"]]
        lot_courts = [unary_union([Polygon(c[0], c[1:]).buffer(0) for c in lot["courts"]]) for lot in CF["lots"]]
        for bi in range(n_standing, len(S["buildings"])):
            pg = all_polys[bi]
            if pg.is_empty or pg.area < 15:
                continue
            k = int(S["buildings"][bi]["source"].rsplit(":", 1)[1])
            ring = [list(q) for q in orient(pg.simplify(0.2), 1.0).exterior.coords[:-1]]
            sides = []
            for i, q0 in enumerate(ring):
                q1 = ring[(i + 1) % len(ring)]
                L = math.dist(q0, q1)
                n = ((q1[1] - q0[1]) / L, -(q1[0] - q0[0]) / L)
                mid = ((q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2)
                out = lambda d: Point(mid[0] + n[0] * d, mid[1] + n[1] * d)
                near = next((d for d in (0.7, 1.5, 2.2, 3.0) for h in btree.query(out(d)) if h != bi and all_polys[h].contains(out(d))), None)
                street = next((d for d in range(1, 26) if covered.contains(out(d))), None)
                hidden = street and any(h != bi and all_polys[h].intersects(LineString([out(0.5), out(street)])) for h in btree.query(LineString([out(0.5), out(street)])))
                over = next((d for d in (0.7, 1.5, 2.2, 3.0) if not lot_areas[k].buffer(0.1).contains(out(d))), None)
                kind = "blind" if near else "street" if street and not hidden else "blind" if over else "yard"
                sides.append([kind, L, sum(lot_courts[k].contains(out(d)) for d in (2, 5, 8, 11)), street or 99])
            # Its galleries run along one long side, the one with the most court before it; its front door is on the other.
            long = max(q[1] for q in sides)
            inner = [i for i, q in enumerate(sides) if q[1] > 0.6 * long and q[0] != "blind"]
            if len(inner) > 1:
                g = max(inner, key=lambda i: (sides[i][0] != "street", sides[i][2], sides[i][3]))
                sides[g][0] = "court"
            if not any(q[0] == "street" for q in sides):
                rest = [i for i in inner if sides[i][0] == "yard"]
                if rest:
                    sides[max(rest, key=lambda i: sides[i][1])][0] = "street"
            job_of[bi] = len(jobs)
            jobs.append({"ring": ring, "sides": [q[0] for q in sides]})
    dressed = standing.dress(jobs) if jobs else []
    for bi, b in enumerate(S["buildings"]):
        new = b.get("new", False)
        p = parcels.get(b["parcel"]) if b["parcel"] else None
        r = plan.get(b["parcel"], {}) if b["parcel"] else {}
        main_b = r.get("building") == bi
        poly = all_polys[bi] if bi not in merged_into else Polygon(b["poly"]).buffer(0)
        recs = dressed[job_of[bi]] if bi in job_of else [] if new else [records[i] for i in REC["of"][bi]]
        if r.get("status") == "converted" and main_b:
            recs = [copy.deepcopy(q) for q in recs]  # it may gain a door
        if not recs or poly.is_empty:
            continue
        bstats["buildings"] += 1
        bstats["roofs_measured"] += any(q["m"] & 1 for q in recs)
        bstats["fronts_read"] += any(q["m"] & 2 for q in recs)
        if main_b or (b["parcel"] and b["parcel"] not in measured_of):
            measured_of[b["parcel"]], read_of[b["parcel"]] = any(q["m"] & 1 for q in recs), any(q["m"] & 2 for q in recs)
        context = not b["in_area"]
        # A slice of a footprint past every lot line is drawn as its own piece, but it's its neighbour's building (above).
        of = S["buildings"][merged_into[bi]] if bi in merged_into else b
        src = of.get("source") or (f"parcel:{of['parcel']}" if of["parcel"] else f"building:{merged_into.get(bi, bi)}")
        # --- its converted ground floor, its front and its doors: worked out before the shell, as a door may be new
        if not (context or b["type"] in ("garage", "water tower", "storage tank") or poly.area < 25 or bi in merged_into):
            converted = main_b and r.get("status") == "converted"
            typ = r.get("typology") if converted else None
            opens_court = converted and bi in court_shop_buildings
            wall_ids, court_face = [], {}  # court_face: walls that face a courtyard passage (-> which): a second shop opens there
            for q in recs:
                for w in standing.ground_walls(q):
                    if w["L"] < 1.0:
                        continue
                    a, c, n = w["a"], w["c"], w["n"]
                    mid = Point((a[0] + c[0]) / 2 + n[0] * 3, (a[1] + c[1]) / 2 + n[1] * 3)
                    hidden = blocked(bi, a, c, n)
                    public = covered.distance(mid) < 22 and not hidden
                    faces_court = opens_court and not hidden and court_all.buffer(1.5).contains(mid)
                    wid = len(detail["walls"])
                    detail["walls"].append({"ax": a[0], "ay": a[1], "dx": w["d"][0], "dy": w["d"][1], "nx": n[0], "ny": n[1], "length": w["L"],
                                            "public": public or faces_court, "on_hole": False, "building": src})
                    wall_ids.append((wid, w["L"], public, w, q))
                    if faces_court and w["L"] >= 2.2:
                        court_face[wid] = next((k for k, g in enumerate(court_near) if g.contains(mid)), 0)
            # The front: where the City's photo shows the front door ("doors and windows stay where they are"). Where the photo
            # doesn't show one, and for a store, which fronts its shopping street: the wall nearest the proposal's front edge,
            # else the longest that faces a street.
            front_w = door_at = None
            q = recs[0]
            o = standing.front_door(q)
            if o and typ != "storefront" and (q["m"] & 2 or not (main_b and r.get("front"))):
                front_w = next((w for w in wall_ids if w[4] is q and standing.on_wall(q, w[3], o) is not None), None)
                door_at = standing.on_wall(q, front_w[3], o) if front_w else None
            own_door = door_at is not None
            front = r.get("front") if main_b else None
            if not front_w and front:
                fm = ((front["a"][0] + front["c"][0]) / 2, (front["a"][1] + front["c"][1]) / 2)
                ok = [w for w in wall_ids if w[2] and w[1] >= 1.8 and w[3]["n"][0] * front["n"][0] + w[3]["n"][1] * front["n"][1] > 0.85]
                near = lambda w: LineString([w[3]["a"], w[3]["c"]]).distance(Point(fm))
                front_w = min((w for w in ok if near(w) < 5), key=lambda w: (round(near(w)), -w[1]), default=None)
            if not front_w:
                front_w = max((w for w in wall_ids if w[2] and w[1] >= 1.8), key=lambda w: w[1], default=None)
            if front_w and door_at is None:
                here = [t for t in (standing.on_wall(front_w[4], front_w[3], o) for o in front_w[4]["O"] if o[6] in standing.DOOR
                                    and standing.floor_of(front_w[4], o) == 0) if t is not None]
                door_at = min(here, key=lambda t: abs(t - front_w[1] / 2)) if here else front_w[1] / 2
                if converted and not here:
                    door_at = standing.make_door(front_w[4], front_w[3], door_at)
            # The courtyard front: the longest wall facing a passage that isn't the street front, its middle window a door.
            court_w = max((w for w in wall_ids if w[0] in court_face and (not front_w or w[0] != front_w[0])), key=lambda w: w[1], default=None) if front_w else None
            court_door = standing.make_door(court_w[4], court_w[3], court_w[1] / 2) if court_w else None
            # A store's new shopfront takes the place of the ground-floor windows it has on that wall.
            if typ == "storefront" and front_w:
                q, L = front_w[4], front_w[1]
                span = max(1.8, min(L - 0.6, 12.5))
                lo = max(0.3, min(door_at - span / 2, L - 0.3 - span))
                q["O"] = [o for o in q["O"] if not (standing.floor_of(q, o) == 0 and (t := standing.on_wall(q, front_w[3], o)) is not None and lo - 0.2 < t < lo + span + 0.2)]
                q["c"] = q["c"][:6] + [0]
            for wid, L, public, w, q in wall_ids:
                for o in q["O"]:
                    if o[6] not in standing.DOOR + standing.WINDOW:
                        continue
                    t = standing.on_wall(q, w, o)
                    if t is not None:
                        detail["openings"].append({"wall": wid, "kind": "door" if o[6] in standing.DOOR else "window", "floor": standing.floor_of(q, o),
                                                   "along": max(0.0, t), "z": o[3] / 100, "width": o[4] / 100, "height": o[5] / 100})
            if front_w:
                wid, L, public, w, q = front_w
                porch, foot, first = standing.porch_on(q, w, door_at), standing.steps_foot(q, w), q["b"] / 100
                # Where the lot's front door is, a step out (the everyday panel walks from it).
                if main_b:
                    doors[b["parcel"]] = (w["a"][0] + w["d"][0] * door_at + w["n"][0] * 1.6, w["a"][1] + w["d"][1] * door_at + w["n"][1] * 1.6)
                # The front yard: how deep it is from the wall to the lot's front line (out from the door), how far the lot runs
                # along the wall, and what the record already has there: its porch and where its steps end.
                lot = lot_of.get(b["parcel"]) if main_b else None
                form = YARD_FORM.get(p["use"]) if p else None
                if lot is not None and form and b["type"] == "residential":
                    d0 = (w["a"][0] + w["d"][0] * door_at, w["a"][1] + w["d"][1] * door_at)
                    ray = LineString([(d0[0] + w["n"][0] * 0.05, d0[1] + w["n"][1] * 0.05), (d0[0] + w["n"][0] * 30, d0[1] + w["n"][1] * 30)])
                    first_piece = min(survey_lines(ray.intersection(lot)), key=lambda g: Point(d0).distance(g), default=None)
                    depth = 0.0 if first_piece is None or Point(d0).distance(first_piece) > 0.5 else \
                        max(Point(d0).distance(Point(c)) for c in first_piece.coords)
                    along = [(x - w["a"][0]) * w["d"][0] + (y - w["a"][1]) * w["d"][1] for g in polys(lot) for x, y in g.exterior.coords]
                    r2 = lambda v: round(v, 2)
                    yards.append([wid, r2(door_at), r2(min(depth, 14.0)), r2(max(min(along), -3.0)), r2(min(max(along), L + 3.0)), form, r2(first),
                                  q["fl"], p["built"] or 0, 1 if converted else 0, b["parcel"], 1 if q["g"][0] < 2 <= q["g"][1] else 0,
                                  [r2(porch["lo"]), r2(porch["hi"]), r2(porch["out"]), r2(porch["top"]), porch["levels"]] if porch else None,
                                  [r2(foot["along"]), r2(foot["out"]), r2(foot["w"])] if foot and own_door else None])
                # The converted ground floor.
                if converted:
                    span = {"house": L - 0.6, "flats": 9.0, "institution": 12.0, "storefront": min(L - 0.6, 12.5)}[typ]
                    span = max(1.2, min(span, L - 0.6, 12.5))
                    lo = max(0.3, min(door_at - span / 2, L - 0.3 - span))
                    inside = max(lo + 0.2, min(door_at, lo + span - 0.2))  # a door at a wall's very corner: the shop's stays within its front
                    detail["shops"].append({"wall": wid, "lo": lo, "hi": lo + span, "door": inside, "door_width": 1.0, "door_height": 2.2,
                                            "typology": typ, "business": r["business"], "source": src, "first": first})
                    # And its second front, onto the courtyard passage behind it.
                    if court_w:
                        cw, cL = court_w[0], court_w[1]
                        cspan = max(1.2, min(cL - 0.6, 9.0))
                        clo = max(0.3, min(court_door - cspan / 2, cL - 0.3 - cspan))
                        detail["shops"].append({"wall": cw, "lo": clo, "hi": clo + cspan, "door": max(clo + 0.2, min(court_door, clo + cspan - 0.2)), "door_width": 1.0, "door_height": 2.2,
                                                "typology": typ if typ != "storefront" else "house", "business": r["business"], "source": src,
                                                "first": first, "court": True})
                        court_shops[court_face[cw]] += 1
        # --- its mass, in the record's colours: the footprint raised to the eave. The walk puts the record in its place.
        q, wg, rg = max(recs, key=lambda q: len(q["W"])), Geo(), Geo()
        eave = max(2.2, q["H"] / 100)
        walls(wg, list(poly.exterior.coords)[:-1], 0.0, eave)
        rg.flat(poly, eave)
        for rec in recs:
            element_of.append(n_elements)
        n_elements += 1
        U.node(f"building_{bi}", {"group": "buildings", "kind": "building_shaped" if not context else "context", "source": src,
                                  "typology": b["type"], "floors": max(q["fl"] for q in recs), "area": round(poly.area, 1)},
               {standing.nearest(q["c"][0], WALL_NAMES, COLORS): wg, standing.nearest(q["c"][3], ROOF_NAMES, COLORS): rg})
        drawn_records += [standing.trim(rec) if context else rec for rec in recs]

    # Each courtyard's answer says how many shopfronts the loop above actually opened onto it.
    for k, n_sh in enumerate(court_shops):
        facts[f"courtyard:{k}"]["answer"][1] = (
            f"{n_sh} shop{'s open' if n_sh != 1 else ' opens'} onto it, each a second front of a building the baseline converts "
            f"(its own door to the street counted once, there)." if n_sh
            else "The converted buildings beside it don't face it squarely enough, in this model, to open a shop onto it.")
    # --- the trees
    trees = []
    crown_low = float(pack_glb.unit_crown()[0][:, 1].min()) * pack_glb.CROWN_SQUASH  # the crown's lowest point, per unit radius
    new_foot = unary_union([all_polys[bi] for bi in job_of]).buffer(0.5) if job_of else Polygon()
    passages = unary_union([c["passage"] for c in courts]).buffer(-0.3) if courts else Polygon()
    tcount = {"listed": 0, "found": 0, "for_buildings": 0, "for_passages": 0}
    for k, (x, y, form, dbh, name, top, crown, base, shape) in enumerate(S["trees"]):
        # A tree where a new building or a passage's paving would go comes down in this change, and is counted.
        for key, area in (("for_buildings", new_foot), ("for_passages", passages)):
            if area.contains(Point(x, y)):
                tcount[key] += 1
                break
        else:
            (ha, hb, hc), (ra, rb, rc) = TREE_FORMS.get(form, TREE_FORMS["round"])
            cm = (dbh or TREE_UNKNOWN_DBH) * 2.54
            th = top or round(min(ha + hb * cm, hc) * (0.9 + 0.2 * h01(x, y, "j")), 2)
            cr = crown or min(ra + rb * cm, rc) * (0.9 + 0.2 * h01(x, y, "r"))
            if base is None:
                # A crown under its top: no lower than 2.2 m off the ground, where people walk under it (0.6 m for a small tree),
                # and shallower than it is wide rather than narrower than the laser saw it.
                low = 2.2 if th > 5 else 0.6
                if crown:
                    base = max(low, th - (pack_glb.CROWN_SQUASH - crown_low) * cr)
                else:
                    cr = min(cr, max(0.6, (th - low) / (pack_glb.CROWN_SQUASH - crown_low)))
            tcount["found" if form == "found" else "listed"] += 1
            trees.append({"x": x, "y": y, "form": form, "id": f"tree:{k}", "height_m": th,
                          "crown_radius_m": round(cr, 2), "typology": name or None, "floors": dbh or None, "clumps": shape,
                          **({"crown_base_m": base} if base is not None else {})})
    # And the trees this change plants along its streets: drawn at about ten years' growth, species not chosen (ours), each
    # pruned up so that its crown clears the street by 13 ft 6 in (4.115 m), the vertical clearance IFC 2021 §503.2.1 sets
    # over a fire apparatus access road. pack_glb's crown hangs about 1.58 crown radii below the tree's top.
    # A courtyard's tree (street line -1) stands in its bed, over no street: about ten years' growth, not pruned up.
    for k, (x, y, i) in enumerate(planted):
        if i in (-1, -2):
            h, r = round(7.0 + 2.0 * h01(x, y, "j"), 2), 2.4 + 0.8 * h01(x, y, "r")
            facts[f"tree:new:{k}"] = {"name": "a new courtyard tree", "answer": [
                "A tree this change would plant at the heart of a courtyard the city buys. Where it stands, and its size (about "
                "ten years' growth), are ours; the species isn't chosen." if i == -1 else
                "A tree the car-free change plants at the heart of the yard round its new buildings, held in common. Where it stands, "
                "and its size (about ten years' growth), are ours; the species isn't chosen."]}
        else:
            r = 2.2 + 0.6 * h01(x, y, "r")
            h = round(4.4 + 1.6 * r + 0.4 * h01(x, y, "j"), 2)
            assert h - pack_glb.CROWN_SQUASH * r + crown_low * r >= 4.115, f"new tree {k}: its crown hangs below 13 ft 6 in"
        trees.append({"x": x, "y": y, "form": "new", "id": f"tree:new:{k}", "height_m": h, "crown_radius_m": round(r, 2),
                      "typology": None, "floors": None})
    facts["group:trees:new"] = {"name": "a new street tree", "answer": [
        "A tree this change would plant along the remade street. Where it stands, and its size (about ten years' growth), are ours; "
        "the species isn't chosen. It's pruned up so its crown stays 13 ft 6 in above the street, the clearance the fire code "
        "(IFC 2021 §503.2.1) sets over a fire apparatus access road. The City's own trees are drawn where its inventory puts "
        "them and aren't pruned to that height; some stand in the 20 ft path."]}
    # One sentence for every tree, filled from its element (typology: the species; floors: the trunk's diameter).
    facts["group:trees"] = {"name": "{typology|a tree}", "answer": [
        "{typology|A tree}{floors?, # inches across the trunk}: in the City's tree inventory, with a crown the laser survey of "
        f"February 2024 saw standing over it. Its height is the survey's, and so are its spread and how low its branches hang, "
        f"where its crown stands clear of its neighbours'. Its leaves are drawn in clumps where the laser found its branches, and its "
        f"limbs, bark and colour are drawn to suit its kind. Of the inventory's {n_listed:,} trees here, {len(gone):,} are left out: they fall on a roof, "
        "share one point with other trees, or have no crown over them."]}
    facts["group:trees:found"] = {"name": "a tree", "answer": [
        "A tree the laser survey of February 2024 saw and the City's inventory doesn't list, most often because it stands in a "
        "private yard. Its height, its spread and how low its branches hang are the survey's, and so are the clumps of branches its leaves are "
        "drawn on; its species isn't known, and its trunk and limbs are drawn."]}

    # --- facts for every parcel
    rules = PR["rules"]
    noun = {"Single Family - Detached": "a house", "Single Family - Attached": "a row house", "Duplex": "a duplex",
            "Triplex": "a triplex", "Fourplex": "a fourplex", "Apartment": "an apartment building", "Condominium": "condominiums",
            "Co-op": "a co-op", "Commercial": "a commercial building", "Non-Taxable": "a tax-exempt property",
            "Vacant Land": "vacant land", "Residential Outbuilding": "an outbuilding"}
    biz_noun = {"coffee": "a coffee shop", "bistro": "a bistro", "bakery": "a bakery", "books": "a bookshop",
                "greengrocer": "a greengrocer's", "florist": "a florist's", "hardware": "a hardware store", "bikes": "a bike shop",
                "records": "a record shop", "hairdresser": "a hairdresser's", "accountant": "an accountant's office",
                "architect": "an architects' studio", "design": "a design studio", "tailor": "a tailor's",
                "dentist": "a dentist's office", "gallery": "an art gallery", "yoga": "a yoga studio", "barber": "a barbershop",
                "cleaners": "a dry cleaner's"}
    # What the courtyards take from each lot, and which converted buildings open a second front onto one.
    def land_rate(g):
        """The lot's FY26 assessed land value per square foot of its mapped outline (ours: see the courtyards' export)."""
        q = parcels[g]
        return round(q["land_value"] / (Polygon(q["poly"]).area * 10.7639104), 2) if q.get("land_value") and len(q["poly"]) >= 3 else None
    taken_from = {}
    for c in courts:
        for g, m2 in c["lots"].items():
            taken_from.setdefault(g, []).append((c, m2))
    court_front = {sh["source"].split(":", 1)[1] for sh in detail["shops"] if sh.get("court")}
    for gpin, p in parcels.items():
        r = plan.get(gpin, {})
        name = addr_title(p["address"]) or "This lot"
        what = noun.get(p["use"], "a lot")
        built = f", built {p['built']}" if p["built"] and p["built"] > 1700 else ""
        lines = [f"{name}: {what}{built}."]
        why = "; ".join(rules[k]["label"] for k in r.get("reasons", []))
        st = r.get("status")
        if st == "converted":
            lines.append(f"In the proposal, its ground floor holds {biz_noun[r['business']]} ({r['use']}), up to "
                         f"{r['unit_sqft']:,} sq ft, behind the doors and windows it has now"
                         + ("; and, onto the courtyard passage beside it, a second front through a new door (ours: the one "
                            "exception to keeping doors and windows where they are)." if gpin in court_front else "."))
            lines.append(f"Why it may: {why}.")
            lines.append("Today HC-G2's use table (Norfolk Zoning Ordinance, Table 3.6.11) leaves this use blank: prohibited."
                         if r["amendment"] else f"It's zoned {p['zone']}, not HC-G2, so the HC-G2 amendment alone wouldn't reach it.")
        elif st == "kept":
            lines.append(f"It's {r['why']}: the proposal leaves it as it is.")
        elif st == "existing":
            lines.append(f"Already commercial (the assessor's class: {p['cls']}).")
        elif st == "nothing-to-adapt":
            lines.append(f"The proposal would allow it ({why}), but there's no building here to adapt.")
        else:
            lines.append("Not in the baseline proposal: NFK2050 keeps neighborhood interiors residential (p. 69).")
        for c, m2 in taken_from.get(gpin, []):
            ca, cb = (addr_title(n) for n in c["streets"])
            rate = land_rate(gpin)
            lines.append(f"A courtyard passage between {ca} and {cb} would take about {m2:,.0f} m² of this lot (our rule): "
                         + (f"{dollars(m2 * 10.7639104 * rate)} at the City's FY26 assessed land value, not a price." if rate
                            else "the City's FY26 assessment gives the lot no land value to price it by."))
        for lot in cf_on.get(gpin, []):
            lines.append(f"Car-free, the third change: a new building of {lot['floors']} floors stands on this lot's parking, about "
                         f"{lot['homes']:,.0f} homes round a courtyard held in common (the Upcycle model's rule).")
        pv = lot_paved.get(gpin)
        if pv and gpin in lot_of:
            a, c = pv.get("asphalt", 0), pv.get("concrete", 0)
            share = (a + c) / lot_of[gpin].area
            kinds = " and ".join(f"{k} ({m2 * 10.7639104:,.0f} sq ft)" for k, m2 in (("asphalt", a), ("concrete", c)) if m2 >= 1)
            lines.append(f"{'About ' + format(share, '.0%') if share >= 0.01 else 'Under 1%'} of the lot is paved, {kinds}: where {LASER}, and USDA's summer "
                         "photograph (NAIP, 20 June 2025) agree it isn't grass, and, under and near the trees, where that paving runs "
                         "on into ground the laser alone reads as asphalt. The laser tells asphalt from concrete. The rest is drawn "
                         "as a lawn.")
        if gpin in measured_of:
            roof = "Its roof is the shape the laser survey of February 2024 measured" if measured_of[gpin] else "Its roof's shape is a guess: the laser survey couldn't measure it"
            lines.append(roof + ("; its front was read from the City assessor's photo by an AI model, which will have made mistakes." if read_of[gpin]
                                 else "; its front is drawn in the manner of its neighbours, because no photo shows it."))
        rec = {"name": name, "prompt": f"Read {name}", "answer": lines, "status": st}
        if p.get("photo"):
            rec["photo"] = p["photo"]
        if p.get("sv"):
            lat, lng, hd = p["sv"]
            rec["streetview"] = f"https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={lat},{lng}&heading={hd}"
        if p.get("pid"):
            rec["card"] = f"https://air.norfolk.gov/#/property/{p['pid']}"
        if p.get("case") and p["case"] != "801":
            rec["case"] = f"https://jason-edelman.org/ghent-streets/case-studies/{p['case']}.html"
        if st == "converted":
            rec["business"] = r["business"]
            rec["typology"] = r["typology"]
        facts[f"parcel:{gpin}"] = rec
    facts["group:buildings"] = {"name": "a building", "prompt": "Look at the building", "answer": [
        "A building (the City's type: {typology|not given}). Its roof is the shape the USGS laser survey measured in February 2024 "
        "(all but a few); its front is read from the City assessor's photo where there is one, and drawn like its neighbours' where "
        "there isn't."]}

    # --- car-free: the new buildings' facts, and a shelter at each bus stop
    stop_xy = []
    if CF:
        ppl, hm = CF["params"]["m2_a_person"], CF["params"]["people_a_home"]
        for k, lot in enumerate(CF["lots"]):
            nb = len(lot["buildings"])
            facts[f"carfree:lot:{k}"] = {"name": "a new building", "arrival": "Beside a new building.", "answer": [
                f"New building{'s' if nb > 1 else ''} where a parking lot is today: {nb if nb > 1 else 'one'}, {lot['floors']} floors "
                f"high on {lot['footprint_m2'] / lot['lot_m2']:.0%} of the lot, the rest a yard held in common. About "
                f"{lot['homes']:,.0f} homes for {lot['people']:,.0f} people, at the Upcycle model's {ppl:.0f} m² "
                f"({ppl * 10.7639:.0f} sq ft) of floor a person and {hm:g} people a home; the model's rule puts "
                f"{lot['model_people']:,.0f} people here.",
                "Which lots get one is the model's rule: " + CF["rules"]["lots"],
                CHANGE3 + " How the buildings stand on the lot is ours: square to the street, a courtyard block where a clean "
                "rectangle of the lot is wide enough and a bar along the street where it isn't, 12 m apart, none under 120 m² "
                "or narrower than 8 m."]}
        street_lines = [LineString(st["line"]) for st in S["streets"]]
        stree_all = shapely.STRtree(street_lines)
        for st in CF["stops"]:
            p0 = Point(st["x"], st["y"])
            j = stree_all.nearest(p0)
            ln = street_lines[j]
            t = ln.project(p0)
            a, c = ln.interpolate(max(0.0, t - 1.0)), ln.interpolate(min(ln.length, t + 1.0))
            ux, uy = c.x - a.x, c.y - a.y
            ul = math.hypot(ux, uy) or 1.0
            ux, uy = ux / ul, uy / ul
            q = ln.interpolate(t)
            side = 1.0 if ux * (p0.y - q.y) - uy * (p0.x - q.x) >= 0 else -1.0
            nx, ny = -uy * side, ux * side  # out from the street, toward the stop
            off = STREET_HALF.get(drawn_row[S["streets"][j]["name"]], 4.5) + SIDEWALK_W / 2
            cx, cy = q.x + nx * off, q.y + ny * off
            L2, D2 = 1.5, 0.65
            corner = lambda u, v: (cx + ux * u + nx * v, cy + uy * u + ny * v)
            roof_ring = [corner(-L2, -D2), corner(L2, -D2), corner(L2, D2), corner(-L2, D2)]
            sg, gg = Geo(), Geo()
            sg.flat(Polygon(roof_ring), 2.6)
            walls(sg, roof_ring, 2.5, 2.6)
            sg.face([gl(*pt, 2.5) for pt in roof_ring], (0, -1, 0))
            for u in (-L2 + 0.05, L2 - 0.05):
                post = [corner(u - 0.04, -D2 + 0.05), corner(u + 0.04, -D2 + 0.05), corner(u + 0.04, -D2 + 0.13), corner(u - 0.04, -D2 + 0.13)]
                walls(sg, post, 0.0, 2.5)
            back = [corner(-L2 + 0.1, D2 - 0.06), corner(L2 - 0.1, D2 - 0.06), corner(L2 - 0.1, D2 - 0.02), corner(-L2 + 0.1, D2 - 0.02)]
            walls(gg, back, 0.15, 2.4)
            src = f"stop:{st['id']}"
            U.node(f"stop_{st['id']}", {"group": "buses", "kind": "bus_stop", "source": src}, {"shelter": sg, "shelter_glass": gg})
            rts = st["routes"]
            facts[src] = {"name": "a bus stop", "arrival": "At a bus stop.", "answer": [
                f"A bus stop, route{'s' if len(rts) > 1 else ''} {', '.join(rts[:-1]) + ' and ' + rts[-1] if len(rts) > 1 else rts[0]}. "
                f"At midday on a weekday, {st['today_an_hour']:g} bus{'es' if st['today_an_hour'] != 1 else ''} an hour stop here today "
                f"(both directions counted); car-free, {st['car_free_an_hour']:g}, with routes 2, 4, 11, 23 and 44 every 10 minutes.",
                "Where it stands, and today's buses, are HRT's (its GTFS feed, fall 2026). The shelter is ours. " + CHANGE3]}
            stop_xy.append((round(cx, 1), round(-cy, 1)))

    gltf, binc = U.packed()
    gltf, binc = pack_glb.add_trees(gltf, binc, trees, colors=TREE_COLORS)
    # Each tree's clumps of branches, in the model's order; none for a tree the laser couldn't shape or this change plants,
    # which grows by its kind's habit (public/sparrow/grove.js).
    crowns = b"".join(t.get("clumps", b"\0") for t in trees)
    # The page's own table of walls and windows is only those a shop or a front walk needs: the buildings' windows come with
    # their records (tiles, below).
    assert all(sh["lo"] < sh["door"] < sh["hi"] for sh in detail["shops"]), "a shop's door outside its front"  # check_packed.py stops the deploy on it
    shop_walls = {sh["wall"] for sh in detail["shops"]}
    renumber = {w: k for k, w in enumerate(sorted(shop_walls | {y[0] for y in yards}))}
    gltf, binc = pack_glb.add_detail(gltf, binc, {
        "walls": [detail["walls"][w] for w in renumber],
        "openings": [{**o, "wall": renumber[o["wall"]]} for o in detail["openings"] if o["wall"] in shop_walls],
        "shops": [{**sh, "wall": renumber[sh["wall"]]} for sh in detail["shops"]]})
    yards = [[renumber[y[0]], *y[1:]] for y in yards]
    table = gltf["nodes"][0]["extras"]["streetSmarts"]
    if baseline:  # the proposal before the changes to its streets, on the same survey: what diorama.mjs sets this build beside
        os.makedirs(os.path.dirname(os.path.abspath(baseline)), exist_ok=True)
        pack_glb.write_glb(baseline, gltf, binc)
        json.dump({"recs": drawn_records}, open(baseline.replace(".glb", "") + "-buildings.json", "w"), separators=(",", ":"))
        open(baseline.replace(".glb", "") + "-trees.bin", "wb").write(crowns)
        return
    table["facts"] = facts
    # [front wall, door along, yard depth, lot from, lot to (along the wall), form, first floor, floors, built, converted, gpin,
    #  two-tone walls, its porch [from, to (along the wall), out from it, the underside of its roof, storeys] or null, where its
    #  front steps end [along, out, width] or null]
    table["yards"] = {"version": 1, "rows": yards}
    # The streetlights, where Dominion's data puts them (tools/ghent/lights.py): [x, z (glTF), family, pole, yaw]. A light
    # that falls inside a footprint (a geocoding slip) steps out of it; an arm-mounted head faces its nearest street.
    L = json.load(open(LIGHTS))
    street_lines = [LineString(st["line"]) for st in S["streets"] if len(st["line"]) >= 2]
    stree = shapely.STRtree(street_lines)
    light_rows = []
    for x, y, fam, pole, code in L["lights"]:
        p0 = Point(x, y)
        for j in btree.query(p0):
            if all_polys[j].contains(p0):
                edge = all_polys[j].exterior
                q = edge.interpolate(edge.project(p0))
                dx, dy = q.x - x, q.y - y
                d = math.hypot(dx, dy) or 1.0
                x, y = q.x + dx / d * 0.6, q.y + dy / d * 0.6
                p0 = Point(x, y)
                break
        k = stree.nearest(p0)
        near = street_lines[k].interpolate(street_lines[k].project(p0))
        yaw = math.atan2(near.x - x, -(near.y - y))  # glTF: toward +x is yaw pi/2; the street lies at (near.x, -near.y)
        light_rows.append([round(x, 2), round(-y, 2), fam, pole, round(yaw, 3)])
    table["lights"] = {"version": 1, "source": L["source"], "families": L["families"], "rows": light_rows}
    # The water's outlines (glTF x, z pairs), so the walk's ground disc leaves a hole where the water lies below it.
    table["water"] = {"version": 1, "level": Y["water"], "rings": [
        [c for x, y in list(orient(q, 1.0).exterior.coords)[:-1] for c in (round(x, 2), round(-y, 2))]
        for _, g in water_bodies for q in polys(g)]}
    table["site"] = {"id": "ghent-streets", "pipeline": "adaptive reuse (tools/ghent)", "inferred": [
        "the roofs the laser survey couldn't measure", "the sides and backs of buildings, and the fronts no photo shows", "sidewalks",
        "front walks", "the species and trunks of trees the City's inventory doesn't list"]}

    # What the map draws over the plan, at map scale (a line 0.8 m wide on the ground is lost at 1.7 m a pixel):
    # glTF x/z, so the walk needs no conversion.
    ring_xz = lambda q: [[round(x, 1), round(-y, 1)] for x, y in list(q.exterior.simplify(1.0).coords)]
    main_of = {g: r["building"] for g, r in plan.items() if r.get("status") == "converted" and r.get("building") is not None}
    dots = []
    for g, bi in main_of.items():
        q = all_polys[bi] if not all_polys[bi].is_empty else Polygon(S["buildings"][bi]["poly"])
        c = q.representative_point()
        dots.append([round(c.x, 1), round(-c.y, 1)])
    table["overlays"] = [
        {"id": "converted", "label": f"Ground floors that open ({len(dots)})", "color": "#ff8a4c", "radius": 2.4, "points": dots},
        {"id": "hcg2", "label": "HC-G2, the district the amendment covers", "color": "#f2c14e", "width": 2.2,
         "rings": [ring_xz(q) for q in polys(hcg2)]},
        {"id": "league", "label": "The Ghent Neighborhood League's area", "color": "#ffffff", "width": 1.6, "dash": [5, 4],
         "rings": [ring_xz(q) for q in polys(league)]},
        *([{"id": "carfree_homes", "label": f"New buildings on today's parking ({sum(1 for b in S['buildings'][n_standing:] if len(b['poly']) >= 3)})",
            "color": "#e0582c", "width": 1.6, "rings": [ring_xz(Polygon(b["poly"])) for b in S["buildings"][n_standing:] if len(b["poly"]) >= 3]},
           {"id": "stops", "label": f"Bus stops ({len(stop_xy)})", "color": "#2f7fd6", "radius": 2.2, "points": [list(xz) for xz in stop_xy]}]
          if CF else []),
        {"id": "tour", "label": "The tour's stops", "color": "#2a2116", "fill": "#fbf6ec",
         "labels": [{"at": [round(w["look"][0], 1), round(-w["look"][1], 1)], "text": str(k + 1)} for k, w in enumerate(PR["waypoints"])]},
    ]

    # The tour's waypoints, as glTF camera nodes: where to stand (a sparrow's eye, 2.2 m up) and what to look at.
    gltf["cameras"] = [{"type": "perspective", "perspective": {"yfov": CAMERA_YFOV, "znear": 0.1, "zfar": 3000}}]
    for w in PR["waypoints"]:
        p = parcels[w["gpin"]]
        eye = np.array(gl(*w["stand"], 2.2))
        look = np.array(gl(*w["look"], 2.0))
        f = look - eye
        f /= np.linalg.norm(f)
        rgt = np.cross(f, [0, 1, 0])
        rgt /= np.linalg.norm(rgt)
        upv = np.cross(rgt, f)
        m = np.column_stack([rgt, upv, -f])
        qw = math.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
        qx = math.copysign(math.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
        qy = math.copysign(math.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
        qz = math.copysign(math.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
        gltf["nodes"].append({"name": f"waypoint:{w['id']}", "camera": 0, "translation": [round(float(v), 3) for v in eye],
                              "rotation": [round(qx, 6), round(qy, 6), round(qz, 6), round(qw, 6)],
                              "extras": {"waypoint": w["id"], "source": f"parcel:{w['gpin']}", "title": addr_title(p["address"]),
                                         "look": [round(float(v), 3) for v in look]}})
        gltf["nodes"][0]["children"].append(len(gltf["nodes"]) - 1)

    # --- numbers and the bundle
    def corner_entry(g):
        p, r = parcels[g], plan.get(g, {})
        on = addr_title(p["streets"][0][0]) if p["streets"] else None
        label = addr_title(p["address"]) or (f"A lot on {on}" if on else "A lot")
        street = label.split(" ", 1)[1] if p["address"] and " " in label else on
        note = {"converted": f"opens as {biz_noun[r['business']]}" if r.get("business") else "opens",
                "existing": "already commercial", "nothing-to-adapt": "no building to adapt",
                "kept": f"{r.get('why', 'kept')}, left as it is"}.get(r.get("status"), "not in the proposal")
        return {"element": f"parcel:{g}", "label": label, "street": street, "note": note}

    conv = [r for r in plan.values() if r["status"] == "converted"]
    # What the walk draws (public/sparrow/measured.js): the buildings, and the shrubs and hedges where the laser saw them,
    # but for those where this change builds, paves or plants.
    built_on = unary_union([new_foot, court_all, open_streets] + cf_beds + court_beds)
    shapely.prepare(built_on)
    shrubs = [q for q in PL["shrubs"] if not built_on.contains(Point(q[0], q[1]))]
    hedges = [q for q in PL["hedges"] if not built_on.intersects(LineString([q[:2], q[2:4]]))]
    # The tiles the walk streams (public/sparrow/measured.js): each a square of the survey, TILE_M on a side, holding the records of
    # the buildings that start in it and what grows there. buildings.json is their index, with the model's elements each one
    # draws; a tile's name carries its contents' hash, so a browser can keep it for good.
    els = [k for k, e in enumerate(table["elements"]) if table["strings"][e[0]] == "buildings"]
    assert len(els) == n_elements, (len(els), n_elements)
    tiles, tile_of = {}, {}
    tile_at = lambda x, y: tiles.setdefault((math.floor(x / TILE_M), math.floor(y / TILE_M)), {"recs": [], "of": [], "shrubs": [], "hedges": []})
    for rec, e in zip(drawn_records, element_of):
        t = tile_of.setdefault(e, rec["o"])  # every part of a building goes where its first part does
        t = tile_at(*t)
        t["recs"].append({k: v for k, v in rec.items() if k not in ("i", "m") and v not in ([], None)})
        t["of"].append(els[e])
    for q in shrubs:
        tile_at(q[0], q[1])["shrubs"].append(q)
    for q in hedges:
        tile_at(q[0], q[1])["hedges"].append(q)
    tile_files, index = {}, []
    for (tx, ty), t in sorted(tiles.items()):
        text = json.dumps({k: v for k, v in t.items() if v}, separators=(",", ":"))
        name = f"{tx}_{ty}.{hashlib.sha256(text.encode()).hexdigest()[:10]}.json"
        tile_files[name] = text
        xs = [r["o"][0] + v / 100 for r in t["recs"] for w in r["W"] for v in (w[0], w[2])] + [q[0] for q in t["shrubs"] + t["hedges"]]
        ys = [r["o"][1] + v / 100 for r in t["recs"] for w in r["W"] for v in (w[1], w[3])] + [q[1] for q in t["shrubs"] + t["hedges"]]
        index.append({"file": f"tiles/{name}", "box": [round(v, 1) for v in (min(xs), min(ys), max(xs), max(ys))],
                      "els": sorted(set(t["of"])), "bytes": len(text)})
    buildings_text = json.dumps({"version": 1, "source": REC["source"], "tile_m": TILE_M, "tiles": index}, separators=(",", ":")) + "\n"
    numbers = {
        "version": 1,
        "parcels": len(parcels),
        "status": {k: sum(r["status"] == k for r in plan.values()) for k in ("converted", "existing", "kept", "nothing-to-adapt", "not-eligible")},
        "converted_in_hcg2": sum(r["amendment"] for r in conv),
        "converted_by_rule": {k: sum(k in r["reasons"] for r in conv) for k in rules},
        "converted_by_kind": {k: sum(r["kind"] == k for r in conv) for k in ("food", "retail", "services")},
        "converted_by_typology": {k: sum(r["typology"] == k for r in conv) for k in ("house", "flats", "institution", "storefront")},
        "converted_by_business": {k: sum(r["business"] == k for r in conv) for k in sorted({r["business"] for r in conv})},
        "unit_sqft_total": sum(r["unit_sqft"] for r in conv),
        "buildings": bstats["buildings"], "roofs_measured": bstats["roofs_measured"], "fronts_read": bstats["fronts_read"],
        "trees": len(trees), "trees_inventory": tcount["listed"], "trees_inventory_left_out": len(gone), "trees_found": tcount["found"],
        "trees_down_for_buildings": tcount["for_buildings"], "trees_down_for_passages": tcount["for_passages"],
        "shrubs": len(shrubs), "hedges": len(hedges), "corners": len(PR["corners"]),
        # The first change to the baseline (streets.py's rule): each treatment's street length, and what it remakes.
        "streets": {
            # (the lines drawn, each measured as far as it's drawn: within 7 m of the League)
            "km": {t: round(sum(LineString(S["streets"][i]["line"]).intersection(league.buffer(7.0)).length
                                for i, r in remade.items() if r["treatment"] == t) / 1000, 2) for t in ("walking", "partial", "oneway", "parking", "bus")},
            "lines": {t: sum(1 for r in remade.values() if r["treatment"] == t) for t in ("walking", "partial", "oneway", "parking", "bus")},
            "depaved_m2": round(sum(r[k].area for r in remade.values() for k in ("soft", "planting"))),
            "repaved_m2": round(sum(r["pavers"].area for r in remade.values()) + (paved_corners.area if paved_corners else 0)),
            "planted_m2": round(sum(r["planting"].area for r in remade.values())),
            "new_trees": sum(len(r["trees"]) for r in remade.values()),
            # every street surface and paved corner once: the pieces above add up to it
            "union_m2": round(shapely.union_all([r[k] for r in remade.values() for k in ("pavers", "soft", "planting") if not r[k].is_empty]
                                                + [paved_corners], grid_size=0.001).area),
        },
        "courtyards": {"count": len(courts), "with_court": sum(1 for c in courts if c["court"] is not None),
                       "trees": sum(1 for p in planted if p[2] == -1),
                       "land_m2": round(sum(sum(c["lots"].values()) for c in courts)),
                       "lots": len({g for c in courts for g in c["lots"]}),
                       "shops_onto_them": sum(1 for sh in detail["shops"] if sh.get("court"))},
        "built": S["meta"]["built"],
    }
    if CF:
        Ls = CF["lots"]
        numbers["carfree"] = {
            "lots": len(Ls), "parcels": len(cf_on), "lot_m2": round(sum(l["lot_m2"] for l in Ls)),
            "buildings": sum(1 for b in S["buildings"][n_standing:] if len(b["poly"]) >= 3), "floors": 5,
            "footprint_m2": round(sum(l["footprint_m2"] for l in Ls)),
            "people": round(sum(l["people"] for l in Ls)), "model_people": round(sum(l["model_people"] for l in Ls)),
            "homes": round(sum(l["homes"] for l in Ls)), "courtyards_m2": round(cf_court_m2),
            "courtyard_trees": cf_trees,
            "to_yard_m2": round(yard.intersection(unary_union(list(lot_of.values()))).area) if not yard.is_empty else 0,
            "stops": len(CF["stops"]), "buses_an_hour_today": round(sum(s["today_an_hour"] for s in CF["stops"]), 1),
            "buses_an_hour_car_free": round(sum(s["car_free_an_hour"] for s in CF["stops"]), 1),
            "bus_lanes_km": round(sum(LineString(S["streets"][i]["line"]).intersection(league.buffer(7.0)).length * seg_of[i].get("bus_lanes", 0)
                                      for i, r in remade.items() if r["treatment"] == "bus") / 1000, 2),
        }
    site = {
        "version": 1,
        "id": "ghent-streets",
        "title": "Ghent Streets",
        "place": "the Ghent Neighborhood League's area, Norfolk, Virginia",
        "pipeline": "adaptive reuse",
        "model": "model.glb",
        "buildings": "buildings.json",
        "crowns": "trees.bin",
        "numbers": "numbers.json",
        "renderers": {"money": "money.js", "corners": "corners.js", "place": "place.js", "everyday": "everyday.js",
                      "gallery": "/sparrow/gallery.js", "closeup": "closeup.js"},
        # This build's showcase shots (tools/ghent/showcase.mjs chooses and photographs them).
        "showcase": "showcase.json",
        "live": ["place", "everyday", "money"],
        # The panels that may offer themselves in context (each module's peek()), most telling first.
        "surface": ["gallery", "money", "closeup", "place", "everyday"],
        "views": False,
        # Earlier builds, for a before and after (tools/sparrow/archive_site.py uploads them; the Worker serves them).
        "archive": "/archive/ghent-streets/index.json",
        "tours": [{**t, "max": len(t["stops"])} for t in PR["tours"]],
        "corners": [corner_entry(g) for g in PR["corners"]],
        "spawn": {"waypoint": PR["waypoints"][0]["id"]},
        # Where people walk: the sidewalks and corner crossings, from the parcels (walk_mask).
        "walkmask": {"url": "walkmask.bin", **mask_meta},
    }
    # Who says what, where: the chorus's places, from the proposal.
    src = lambda gs: {f"parcel:{g}" for g in gs}
    conv = {g: r for g, r in plan.items() if r.get("status") == "converted"}
    sets = {
        "converted": src(conv),
        "converted_houses": src(g for g, r in conv.items() if r["typology"] == "house"),
        "converted_flats": src(g for g, r in conv.items() if r["typology"] == "flats"),
        "food": src(g for g, r in conv.items() if r["kind"] == "food"),
        "hcg2": src(g for g, r in conv.items() if r["amendment"]),
        "colley": src(g for g, p in parcels.items() if any(n == "COLLEY AVENUE" for n, _ in p["streets"])),
        "corners": src(PR["corners"]),
        "beyond_plan": src(g for g, r in conv.items() if not any(k.startswith("nfk2050") for k in r["reasons"])),
    }
    chorus_text = json.dumps(ghent_chorus.build(sets), indent=1, ensure_ascii=False) + "\n"
    site["chorus"] = "chorus.json"
    everyday_text = json.dumps(everyday_bundle(parcels, plan, detail, doors), separators=(",", ":"), ensure_ascii=False) + "\n"
    # The first two changes to the baseline, for the panels (Money) and the tests: each courtyard's lots (with the City's FY26
    # assessed land value per square foot, the basis of its price), and the streets' areas by surface.
    changes = {
        "version": 1,
        "streets": {**numbers["streets"], "rule": SP.get("rule"),
                    # Each remade street line's surfaces, keyed as its facts are (street:NAME:i), and the paved corners.
                    "pieces": {**{f"street:{seg_of[i]['name']}:{i}": {"name": addr_title(seg_of[i]["name"]), "treatment": r["treatment"],
                                                                      **{f"{k}_m2": round(r[k].area, 1) for k in ("pavers", "soft", "planting")},
                                                                      "trees": len(r["trees"])} for i, r in sorted(remade.items())},
                               "street:corners": {"name": "the paved corners", "treatment": "corners", "pavers_m2": round(paved_corners.area, 1) if paved_corners else 0,
                                                  "soft_m2": 0, "planting_m2": 0, "trees": 0}}},
        "courtyards": [{"streets": list(c["streets"]), "court": c["court"] is not None,
                        # Per square foot of the parcel's own outline: a condominium's cards each give one unit's share of
                        # the lot's area but the survey adds up all their land values (for single-card lots the City's area
                        # and the outline's agree to 0.1%).
                        "lots": {g: {"m2": a, "land_per_sqft": land_rate(g)} for g, a in sorted(c["lots"].items())},
                        "paved_m2": round((c["passage"].union(c["court"]) if c["court"] is not None else c["passage"]).area - court_bed_m2[k], 1),
                        "planting_m2": round(court_bed_m2[k], 1), "trees": 1 if c["court"] is not None else 0,
                        "shops": court_shops[k],
                        # Survey metres: the passage's line, and the courtyard's heart (its bed and tree), for the showcase.
                        "path": [[round(x, 2), round(y, 2)] for x, y in c["path"].coords],
                        "centre": [round(c["court"].centroid.x, 2), round(c["court"].centroid.y, 2)] if c["court"] is not None else None}
                       for k, c in enumerate(courts)],
        **({"carfree": {**numbers["carfree"], "rules": CF["rules"], "params": CF["params"], "jason": CF["jason"],
                        "routes": sorted(CF["routes"], key=lambda r: (len(r), r))}} if CF else {}),
        "sources": {"streets": SP.get("source"), "land": "City of Norfolk, Real Estate Assessment FY26 (data.norfolk.gov m5ya-5grb): "
                    "land value and lot area, as the survey read them"},
    }
    changes_text = json.dumps(changes, indent=1, ensure_ascii=False) + "\n"
    site_text = json.dumps(site, indent=1, ensure_ascii=False) + "\n"
    numbers_text = json.dumps(numbers, indent=1) + "\n"
    if check:
        bad = []
        for fn, text in (("site.json", site_text), ("numbers.json", numbers_text), ("chorus.json", chorus_text),
                         ("everyday.json", everyday_text), ("changes.json", changes_text), ("buildings.json", buildings_text)):
            path = os.path.join(SITE_DIR, fn)
            if not os.path.exists(path) or open(path).read() != text:
                bad.append(fn)
        mpath = os.path.join(SITE_DIR, "walkmask.bin")
        if not os.path.exists(mpath) or open(mpath, "rb").read() != mask_bytes:
            bad.append("walkmask.bin")
        if bad:
            sys.exit(f"stale: {', '.join(bad)} (run tools/ghent/build.py and commit)")
        print("site.json, numbers.json, chorus.json, everyday.json, changes.json, buildings.json and walkmask.bin are current")
    os.makedirs(SITE_DIR, exist_ok=True)
    pack_glb.write_glb(os.path.join(SITE_DIR, "model.glb"), gltf, binc)
    tile_dir = os.path.join(SITE_DIR, "tiles")
    os.makedirs(tile_dir, exist_ok=True)
    for name in os.listdir(tile_dir):
        if name.endswith(".json") and name not in tile_files:
            os.remove(os.path.join(tile_dir, name))
    for name, text in tile_files.items():
        open(os.path.join(tile_dir, name), "w").write(text)
    open(os.path.join(SITE_DIR, "trees.bin"), "wb").write(crowns)
    if not check:
        open(os.path.join(SITE_DIR, "site.json"), "w").write(site_text)
        open(os.path.join(SITE_DIR, "numbers.json"), "w").write(numbers_text)
        open(os.path.join(SITE_DIR, "chorus.json"), "w").write(chorus_text)
        open(os.path.join(SITE_DIR, "everyday.json"), "w").write(everyday_text)
        open(os.path.join(SITE_DIR, "changes.json"), "w").write(changes_text)
        open(os.path.join(SITE_DIR, "buildings.json"), "w").write(buildings_text)
        open(os.path.join(SITE_DIR, "walkmask.bin"), "wb").write(mask_bytes)
    size = os.path.getsize(os.path.join(SITE_DIR, "model.glb"))
    print(f"model.glb {size / 1e6:.2f} MB: {len(table['elements'])} elements, {len(gltf['meshes'])} meshes, "
          f"{len(renumber)} of {len(detail['walls'])} walls, {len(detail['openings'])} openings, {len(detail['shops'])} shops, {len(trees)} trees, "
          f"{len(PR['waypoints'])} waypoints; {bstats['roofs_measured']} of {bstats['buildings']} roofs measured, "
          f"{bstats['fronts_read']} fronts read, {sum(len(q) for q in dressed)} new fronts; trees {tcount}; {len(tile_files)} tiles, {sum(map(len, tile_files.values())) / 1e6:.1f} MB")


if __name__ == "__main__":
    # --baseline out.glb: only that file (and its buildings' records beside it), the proposal without the changes to its streets
    main(check="--check" in sys.argv, baseline=sys.argv[sys.argv.index("--baseline") + 1] if "--baseline" in sys.argv else None)
