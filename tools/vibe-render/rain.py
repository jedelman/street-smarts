#!/usr/bin/env python3
"""Rain on the plan: how much runs off, which green each block drains to, and whether it all fits.

Reads the pipeline's output (the neighborhood JSON), the surveyed ground and the rainfall table in data/, and
  - adds a "site" block to the plan's numbers file (streets, squares, courts, greens and roofs, measured), which the
    money page prices;
  - writes the storm results as JSON; and
  - draws the map of which green serves which ground.

    python rain.py target/vibe-render/clean_baseline.json target/vibe-render/clean_baseline_numbers.json \\
        target/vibe-render/clean_baseline_rain_numbers.json target/vibe-render/clean_baseline_rain.png

The method is the ordinary one for a first look, and only that:
  - Rain: NOAA Atlas 14, a day long, every duration's worst burst nested in the middle, 5-minute steps; and the same with
    a fifth more, the allowance the region's planning commission recommends for Norfolk (HRPDC, October 2024).
  - What runs off: the federal curve numbers (TR-55, table 2-2): 98 for anything hard, 80 for lawns on wet, slow soil
    (group D), 78 for a meadow on the same soil. The soil survey calls most of this ground D unless it's drained.
  - How fast: a unit hydrograph with the flat-coast peak factor (about 285, against the standard 484), 10 minutes from the
    farthest roof to a green, 45 minutes for the meadow, 15 for the mall.
  - Where it goes: each piece of open ground to the nearest green, walking around the buildings, never through one; each
    roof to the ground beside it.
  - What's let out: no faster than a meadow this size would shed today's ten-year storm. That's our bar, not the law's:
    Norfolk asks that a ten-year storm leave no faster than it does today ("city_rule" in the output).
  - How deep the greens have to be: a channel has to fall on its way, so the farther the water walks, the lower the green
    that catches it. A swale stops working when the water table comes up into it, so depth is the thing to save. Three
    ways to get the water there are compared ("water_table" in the output): grass channels; hard ones, of smooth stone or
    concrete, which need less fall; and hard ones with the soil dug from each green spread over the low streets and lots
    around it, so none is hauled away. The third is the plan's.
What isn't here: pipes (the city doesn't publish them), where the water table is (nobody has published a boring, so the
output says how much still fits at each depth it might be), soaking in below the greens (counted as none), and water
arriving from next door.
"""

import heapq
import json
import math
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

DATA = pathlib.Path(__file__).resolve().parents[2] / "data"
IN, FT = 0.0254, 0.3048
PX = 2            # raster cells to a metre, for areas and the map
STEP = 3          # metres to a cell, for walking the water to a green
DT = 5            # minutes
HARD, LAWN, MEADOW = 98, 80, 78
ROOF_IN, ROOF_SHARE, ROOF_HOURS = 3.0, 0.75, 24   # ours: 3 inches on three quarters of each roof, let out over a day
SINK, LEVEL_SHARE = 1.0 * FT, 0.75                # ours: a foot of water on three quarters of each lawn
BANKED = 0.9                                      # ours: the share of a green's box that's dug, its banks left sloping
RISE = 1.0 * FT                                   # ponds and marsh rise a foot: Delaware's draft standard, 2026
GRASS_FALL = 0.003                                # a grass channel, 3 mm in every metre: the least FHWA allows a gutter (HEC-22, 2024)
STONE_FALL = 0.002                                # ours: a hard channel, 2 mm in every metre
LINED_SY, HAUL_CY = 101, 47                       # Fairfax County's 2026 schedule: a paved ditch, 4 in. of concrete, a sq yd; soil hauled off and dumped, a cu yd
STONE_N, ROUGH_N = 0.015, 0.032                   # Manning's n: concrete floated smooth is 0.014, stone masonry 0.032 (HEC-22)
CHANNEL_DEEP = 0.3                                # ours: a foot deep, under a stone lid in the lanes
KINDS = {"open": 1, "lane": 2, "stone": 3, "asphalt": 4, "square": 5, "court": 6, "yard": 7, "lawn": 8, "roof": 9, "marsh": 10, "water": 11}


# ---- the plan as surfaces -------------------------------------------------------------------------------------------
class Plan:
    def __init__(self, n):
        ring = n["boundaries"][0]["centerline"]
        self.lat0 = sum(p["lat"] for p in ring) / len(ring)
        self.kx, self.ky = 111_320.0 * math.cos(math.radians(self.lat0)), 110_975.0  # metres to a degree, at this latitude
        self.lng_w, self.lat_n = min(p["lng"] for p in ring) - 2e-4, max(p["lat"] for p in ring) + 2e-4
        xy = self.xy(ring)
        self.site = Polygon(xy).buffer(0)
        x1, y1 = max(x for x, _ in xy) + 15, max(y for _, y in xy) + 15
        self.w, self.h = int(x1) // STEP * STEP, int(y1) // STEP * STEP
        self.lab = np.zeros((self.h * PX, self.w * PX), np.uint8)
        self.on = self.burn([self.site])
        self.lab[self.on] = KINDS["open"]
        space = lambda want: [self.poly(o["polygon"]) for o in n["open_space"] if want(o)]
        cover = lambda k: [self.poly(g["polygon"]) for g in n["ground_cover"] if g["kind"] == k]
        self.put(space(lambda o: o["kind"] == "common"), "yard")
        self.put(space(lambda o: o["kind"] == "park"), "lawn")
        for surface, k in (("grass_pavers", "lane"), ("asphalt", "asphalt"), ("paving_stones", "stone")):
            self.put([LineString(self.xy(s["centerline"])).buffer(s["row_width_m"] / 2, cap_style="flat") for s in n["streets"] if s.get("surface") == surface], k)
        self.put(cover("paving"), "stone")
        self.put(space(lambda o: o["kind"] == "plaza" and "square" not in o["id"]), "court")
        self.put(space(lambda o: o["kind"] == "plaza" and "square" in o["id"]), "square")
        self.put(cover("marsh"), "marsh")
        self.put(cover("pond") + cover("stream"), "water")
        self.put([self.poly(b["polygon"]) for b in n["buildings"]], "roof")
        length = lambda lane: sum(LineString(self.xy(s["centerline"])).intersection(self.site).length for s in n["streets"] if (s.get("surface") == "grass_pavers") == lane)
        self.main_street_m, self.lane_m = length(False), length(True)

    def xy(self, ring):
        return [((p["lng"] - self.lng_w) * self.kx, (self.lat_n - p["lat"]) * self.ky) for p in ring]

    def poly(self, p):
        parts = p.get("parts") or [p]
        return unary_union([Polygon(self.xy(q["outer"]), [self.xy(h) for h in q.get("holes") or [] if len(h) > 3]).buffer(0) for q in parts if len(q["outer"]) > 3])

    def burn(self, shapes):
        im = Image.new("L", (self.w * PX, self.h * PX), 0)
        d = ImageDraw.Draw(im)
        for g in shapes:
            for q in getattr(g, "geoms", [g]):
                if q.is_empty or q.geom_type != "Polygon":
                    continue
                d.polygon([(x * PX, y * PX) for x, y in q.exterior.coords], fill=1)
                for hole in q.interiors:
                    d.polygon([(x * PX, y * PX) for x, y in hole.coords], fill=0)
        return np.array(im) > 0

    def put(self, shapes, kind):
        self.lab[self.burn(shapes) & self.on] = KINDS[kind]

    def areas(self):
        c = np.bincount(self.lab.ravel(), minlength=len(KINDS) + 1) / PX**2
        return {k: float(c[v]) for k, v in KINDS.items()}


def ground_under(plan, cells_y, cells_x):
    """The surveyed ground at the middle of each walking cell, metres above NAVD88."""
    g = json.loads((DATA / "military-circle-ground.json").read_text())
    z = np.array(g["cm"], float).reshape(g["rows"], g["cols"]) / 100
    lng = plan.lng_w + (cells_x + 0.5) * STEP / plan.kx
    lat = plan.lat_n - (cells_y + 0.5) * STEP / plan.ky
    return nd.map_coordinates(z, [(lat - g["lat0"]) / g["dlat"], (lng - g["lng0"]) / g["dlng"]], order=1, mode="nearest")


# ---- which green each piece of ground drains to ---------------------------------------------------------------------
def catchments(plan):
    lab = plan.lab[STEP * PX // 2 :: STEP * PX, STEP * PX // 2 :: STEP * PX]
    on, roof = lab > 0, lab == KINDS["roof"]
    green = nd.binary_opening(np.isin(lab, (KINDS["lawn"], KINDS["marsh"], KINDS["water"])))
    ids, count = nd.label(nd.binary_closing(green, iterations=2) & on)
    size = nd.sum(ids > 0, ids, range(1, count + 1)) * STEP**2
    dist, own = np.full(lab.shape, np.inf), np.zeros(lab.shape, int)
    down = np.full(lab.shape, -1)   # the cell each one's water goes to next
    queue = []
    for i, j in zip(*np.nonzero(ids)):
        if size[ids[i, j] - 1] >= 800:
            dist[i, j], own[i, j] = 0, ids[i, j]
            queue.append((0.0, i, j))

    def spread(ok):
        heapq.heapify(queue)
        while queue:
            d, i, j = heapq.heappop(queue)
            if d > dist[i, j]:
                continue
            for di, dj, s in ((1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1), (1, 1, 1.4142), (-1, -1, 1.4142), (1, -1, 1.4142), (-1, 1, 1.4142)):
                a, b = i + di, j + dj
                if 0 <= a < lab.shape[0] and 0 <= b < lab.shape[1] and ok[a, b] and d + s * STEP < dist[a, b]:
                    dist[a, b], own[a, b], down[a, b] = d + s * STEP, own[i, j], i * lab.shape[1] + j
                    heapq.heappush(queue, (dist[a, b], a, b))

    spread(on & ~roof)
    open_reached = np.isfinite(dist) & ~roof
    shut, rings = nd.label(on & ~roof & ~open_reached)   # courts with buildings all the way round
    shut_m2 = nd.sum(shut > 0, shut, range(1, rings + 1)) * STEP**2
    shut_m2 = shut_m2[shut_m2 >= 100] if rings else np.zeros(0)
    queue = [(dist[i, j], i, j) for i, j in zip(*np.nonzero(open_reached))]
    spread(on)   # roofs, and any court with no way out at ground level, by the ground beside them
    assert np.isfinite(dist[on]).all(), "some of the site drains to no green"
    yy, xx = np.mgrid[0 : lab.shape[0], 0 : lab.shape[1]]
    z = ground_under(plan, yy, xx)
    cell = STEP**2 * (plan.on.sum() / PX**2) / (on.sum() * STEP**2)
    out = []
    for p in sorted({int(v) for v in np.unique(own) if v}):
        m, me = own == p, ids == p
        area = lambda where, *ks: float((where & np.isin(lab, [KINDS[k] for k in ks])).sum() * cell)
        out.append({
            "roof": area(m, "roof"), "hard": area(m, "lane", "stone", "asphalt", "square", "court"),
            "soft": area(m, "open", "yard", "lawn"), "wet": area(m, "marsh", "water"),
            "lawn_m2": area(me, "lawn"), "pond_m2": area(me, "marsh", "water"),
            "at": [float(np.nonzero(me)[1].mean() / lab.shape[1]), float(np.nonzero(me)[0].mean() / lab.shape[0])],
            "farthest_m": float(dist[m].max()), "ground_m": float(z[me].mean()), "id": p,
        })
    out.sort(key=lambda c: -(c["roof"] + c["hard"] + c["soft"] + c["wet"]))
    return out, own, dist, z, on, shut_m2, down


# ---- how deep each green has to be ----------------------------------------------------------------------------------
def dug(cats, own, dist, z, fall):
    """Each green's floor, metres below today's ground, low enough for 95% of what drains to it to reach a foot above it."""
    out = []
    for c in cats:
        m = own == c["id"]
        out.append(SINK + max(0.0, float(np.percentile(c["ground_m"] - (z[m] - fall * dist[m]), 95))))
    return out


def balanced(cats, own, dist, z, fall):
    """The same, when the soil dug from each green raises the ground around it that's too low to drain: the shallowest floor
    whose own soil is enough. Returns (floors, how far each cell of the site is raised, cubic metres moved)."""
    floors, lift, moved = [], np.zeros(z.shape), 0.0
    for c in cats:
        m = (own == c["id"]) & (dist > 0)
        need = lambda d: np.maximum(0, c["ground_m"] - (d - SINK) + fall * dist[m] - z[m])
        lo, hi = 0.0, 3.0
        for _ in range(40):
            d = (lo + hi) / 2
            lo, hi = (d, hi) if need(d).sum() * STEP**2 > (c["lawn_m2"] + c["pond_m2"]) * d * BANKED else (lo, d)
        floors.append(hi)
        lift[m] = need(hi)
        moved += float(lift[m].sum() * STEP**2)
    return floors, lift, moved


def flows(plan, own, dist, on, down):
    """The rush through each cell in the design storm, cubic metres a second, the roofs holding their share back."""
    lab = plan.lab[STEP * PX // 2 :: STEP * PX, STEP * PX // 2 :: STEP * PX]
    rain = storm(10, RAIN["future_factor"])
    peak = lambda q: spread_out(q, 10).max() / (DT * 60)
    hard, lawn, held = peak(runoff(rain, HARD)), peak(runoff(rain, LAWN)), peak(through_a_roof(rain, ROOF_IN, ROOF_HOURS)[0])
    rate = np.where(np.isin(lab, [KINDS[k] for k in ("open", "yard", "lawn")]), lawn, hard)
    rate = np.where(lab == KINDS["roof"], (1 - ROOF_SHARE) * hard + ROOF_SHARE * held, rate) * on * STEP**2
    q, to = rate.ravel().copy(), down.ravel()
    for k in np.argsort(-np.where(np.isfinite(dist), dist, -1), axis=None, kind="stable"):
        if to[k] >= 0:
            q[to[k]] += q[k]
    q = q.reshape(own.shape)
    assert abs(q[(dist == 0) & on].sum() - rate.sum()) < 0.01 * rate.sum(), "some of the rain got lost on its way to a green"
    return q


def channel_width(q, n=STONE_N):
    """How wide a channel CHANNEL_DEEP deep has to be to carry q brim full (Manning), a foot at least."""
    w = 0.3
    while w < 9:
        area = w * CHANNEL_DEEP
        if area * (area / (w + 2 * CHANNEL_DEEP)) ** (2 / 3) * STONE_FALL**0.5 / n >= q:
            break
        w += 0.05
    return w


def mouths(cats, own, dist, on, q, apart=26.0):
    """Where the channels come into each green: the cells just outside it that carry the most, those within `apart` metres
    of a bigger one joined to it. Site metres (x east from the west edge, y south from the north), the rush and the width."""
    out = []
    for k, c in enumerate(cats):
        at = [(q[i, j], (j + 0.5) * STEP, (i + 0.5) * STEP) for i, j in zip(*np.nonzero((own == c["id"]) & (dist > 0) & (dist < 1.5 * STEP)))]
        near = []
        for f, x, y in sorted(at, reverse=True):
            joined = next((g for g in near if math.hypot(g["x"] - x, g["y"] - y) < apart), None)
            if joined:
                joined["q"] += f
            elif f > 0.012:
                near.append({"green": k, "x": x, "y": y, "q": f})
        out += [{**g, "width_m": channel_width(g["q"])} for g in near if g["q"] > 0.05]
    return out


def still_fits(cats, floors, rows, table):
    """How much of a storm's water (rows, from one()) the greens still hold with the water table `table` metres below today's
    ground: whatever of the foot above a floor is already under water holds nothing."""
    fits = 0.0
    for c, d, r in zip(cats, floors, rows):
        left = min(SINK, max(0.0, SINK - (d - table)))
        fits += min(r["need"], c["pond_m2"] * left + c["lawn_m2"] * left * LEVEL_SHARE)
    return round(fits / sum(r["need"] for r in rows), 3)


# ---- storms ---------------------------------------------------------------------------------------------------------
RAIN = json.loads((DATA / "military-circle-rain.json").read_text())


def storm(years, more=1.0):
    """Metres of rain in each 5 minutes of a day, every duration's worst burst nested around noon."""
    i = RAIN["years"].index(years)
    depth = np.array([r[i] for r in RAIN["inches"]]) * more
    t = np.arange(DT, 1441, DT)
    total = np.exp(np.interp(np.log(t), np.log(RAIN["minutes"]), np.log(depth)))
    burst = np.sort(np.diff(np.r_[0, total]))[::-1]
    n, order = len(burst), [len(burst) // 2]
    for k in range(1, n):
        order += [j for j in (n // 2 - k, n // 2 + k) if 0 <= j < n]
    out = np.zeros(n)
    out[order[:n]] = burst
    return out * IN


def runoff(rain, curve):
    s = (1000 / curve - 10) * IN
    p = np.cumsum(rain)
    return np.diff(np.r_[0, np.where(p > 0.2 * s, (p - 0.2 * s) ** 2 / (p + 0.8 * s), 0)])


def spread_out(q, minutes, steps=1200):
    """A unit hydrograph: the curved SCS shape with a peak factor near 285, for flat coastal ground."""
    t = np.arange(DT, 2880, DT) / (DT / 2 + 0.6 * minutes)
    u = (t * np.exp(1 - t)) ** 1.4
    return np.convolve(np.r_[q, np.zeros(max(0, steps - len(q)))], u / u.sum())[:steps]


def to_hold(q, cap):
    """The most water standing at once if no more than `cap` a step gets out, and hours after noon until it's gone."""
    s = most = last = 0
    for i, x in enumerate(q):
        s = max(0, s + x - cap)
        most = max(most, s)
        if s > 1:
            last = i
    return most, last * DT / 60 - 12


def meadow_peak(years):
    return spread_out(runoff(storm(years), MEADOW), 45).max()


def through_a_roof(rain, inches, hours):
    held, out, most = 0.0, np.zeros(864), 0.0
    let, full = inches * IN / (hours * 60 / DT), inches * IN
    for i, x in enumerate(np.r_[runoff(rain, HARD), np.zeros(576)]):
        held += x
        o = min(held, let)
        held -= o
        if held > full:
            o, held = o + held - full, full
        most, out[i] = max(most, held), o
    return out, most


def one(cats, rain, cap, roofs, sunk):
    """Every green's share of a storm: what it must hold, the room it has, and how long it stays wet."""
    rows = []
    for c in cats:
        slow = c["roof"] * ROOF_SHARE if roofs else 0.0
        q = np.zeros(864)
        q[:288] = (c["roof"] - slow + c["hard"]) * runoff(rain, HARD) + c["soft"] * runoff(rain, LAWN) + c["wet"] * rain
        if slow:
            q += slow * through_a_roof(rain, ROOF_IN, ROOF_HOURS)[0]
        area = c["roof"] + c["hard"] + c["soft"] + c["wet"]
        need, dry = to_hold(spread_out(q, 10), cap * area)
        room = c["pond_m2"] * RISE + (c["lawn_m2"] * SINK * LEVEL_SHARE if sunk else 0)
        rows.append({"need": need, "room": room, "dry_h": max(0, dry)})
    return rows


def tally(rows):
    need, fits = sum(r["need"] for r in rows), sum(min(r["need"], r["room"]) for r in rows)
    return {"hold_m3": round(need), "room_m3": round(sum(r["room"] for r in rows)), "over_m3": round(need - fits),
            "fits": round(fits / need, 3) if need else 1.0, "dry_h": round(max(r["dry_h"] for r in rows), 1)}


# ---- the map --------------------------------------------------------------------------------------------------------
TINT = [(222, 203, 164), (205, 214, 186), (226, 197, 184), (197, 209, 217), (214, 201, 220), (232, 219, 178), (199, 217, 205), (222, 210, 200)]


def draw(plan, own, cats, path):
    big = np.kron(own, np.ones((STEP * PX, STEP * PX), int))[: plan.lab.shape[0], : plan.lab.shape[1]]
    rgb = np.full((*plan.lab.shape, 3), 255, np.uint8)
    for k, c in enumerate(cats):
        rgb[big == c["id"]] = TINT[k % len(TINT)]
    roof = plan.lab == KINDS["roof"]
    rgb[roof] = (rgb[roof] * 0.72).astype(np.uint8)
    rgb[plan.lab == KINDS["lawn"]] = (104, 140, 88)
    rgb[plan.lab == KINDS["marsh"]] = (78, 112, 88)
    rgb[plan.lab == KINDS["water"]] = (61, 109, 134)
    alpha = np.where(plan.on, 255, 0).astype(np.uint8)
    Image.fromarray(np.dstack([rgb, alpha]), "RGBA").resize((plan.w * PX * 3 // 4, plan.h * PX * 3 // 4), Image.LANCZOS).save(path, optimize=True)


def greens_for(n):
    """What the 3D model needs: how far each park's floor lies below the street beside it, metres, by the park's id; and where
    the channels come in, as (lng, lat, width, green's own id list)."""
    plan = Plan(n)
    cats, own, dist, z, on, _, down = catchments(plan)
    floors, lift, _ = balanced(cats, own, dist, z, STONE_FALL)
    below = {}
    for c, d in zip(cats, floors):
        beside = (own == c["id"]) & (dist > 0) & (dist <= 3 * STEP)
        below[c["id"]] = float(np.median((z + lift)[beside]) - (c["ground_m"] - d))
    parks = {}
    for o in n["open_space"]:
        if o["kind"] != "park":
            continue
        p = plan.poly(o["polygon"]).representative_point()
        i, j = int(p.y / STEP), int(p.x / STEP)
        if dist[i, j] == 0:
            parks[o["id"]] = below[own[i, j]]
    ins = [(plan.lng_w + g["x"] / plan.kx, plan.lat_n - g["y"] / plan.ky, g["width_m"]) for g in mouths(cats, own, dist, on, flows(plan, own, dist, on, down))]
    return parks, ins


def main(nbhd_path, numbers_path, out_path, map_path):
    n = json.loads(pathlib.Path(nbhd_path).read_text())
    plan = Plan(n)
    a = plan.areas()
    site = sum(a.values())
    cats, own, dist, z, on, shut_m2, down = catchments(plan)
    today = RAIN["today"]
    storms = [(1, 1.0), (10, 1.0), (10, RAIN["future_factor"]), (100, 1.0), (100, RAIN["future_factor"])]
    cap = meadow_peak(10)
    to_cms = site / (DT * 60)
    results = []
    for years, more in storms:
        rain = storm(years, more)
        assert abs(rain.sum() / IN - RAIN["inches"][-1][RAIN["years"].index(years)] * more) < 0.01, "a storm lost some of its rain"
        mall = spread_out(today["green_share"] * runoff(rain, LAWN) + (1 - today["green_share"]) * runoff(rain, HARD), 15)
        drawn, sunk, both = (one(cats, rain, cap, r, s) for r, s in ((False, False), (False, True), (True, True)))
        spare = sum(c["hard"] + c["soft"] for c in cats) - sum(c["lawn_m2"] for c in cats)
        results.append({
            "years": years, "more": more, "inches": round(rain.sum() / IN, 2), "rain_m3": round(rain.sum() * site),
            "mall_cms": round(mall.max() * to_cms, 1), "meadow_cms": round(meadow_peak(years) * to_cms, 1), "out_cms": round(cap * to_cms, 1),
            "as_drawn": tally(drawn), "greens_sunk": tally(sunk), "greens_and_roofs": tally(both),
            "street_in": round(tally(both)["over_m3"] / spare / IN, 1),
        })
    mall10 = spread_out(today["green_share"] * runoff(storm(10), LAWN) + (1 - today["green_share"]) * runoff(storm(10), HARD), 15).max()
    rule = tally(one(cats, storm(10), mall10, False, False))   # Norfolk's own test: a ten-year storm, let out no faster than today's
    design = one(cats, storm(10, RAIN["future_factor"]), cap, True, True)
    grass, stone = dug(cats, own, dist, z, GRASS_FALL), dug(cats, own, dist, z, STONE_FALL)
    floors, lift, soil_m3 = balanced(cats, own, dist, z, STONE_FALL)
    grass_soil = balanced(cats, own, dist, z, GRASS_FALL)[0]
    q = flows(plan, own, dist, on, down)
    ins = mouths(cats, own, dist, on, q)
    big = max(ins, key=lambda g: g["q"])
    lanes = np.isin(plan.lab[STEP * PX // 2 :: STEP * PX, STEP * PX // 2 :: STEP * PX], [KINDS[k] for k in ("lane", "stone", "asphalt", "square")]) & (q > 0.01)
    typical = float(np.median([channel_width(v) for v in q[lanes]]))
    greens = [{
        "letter": chr(65 + k), "serves_m2": round(c["roof"] + c["hard"] + c["soft"] + c["wet"]), "lawn_m2": round(c["lawn_m2"]), "pond_m2": round(c["pond_m2"]),
        "full": round(r["need"] / r["room"], 2), "farthest_m": round(c["farthest_m"]), "ground_ft": round(c["ground_m"] / FT, 1),
        "floor_below_ft": round(f / FT, 1), "floor_grass_ft": round(g / FT, 1), "channels": sum(m["green"] == k for m in ins),
        "at": [round(v, 3) for v in c["at"]],
    } for k, (c, r, f, g) in enumerate(zip(cats, design, floors, grass))]
    numbers = json.loads(pathlib.Path(numbers_path).read_text())
    numbers["site"] = {
        "area_m2": round(site), "main_street_m": round(plan.main_street_m), "lane_m2": round(a["lane"]), "square_m2": round(a["square"]), "court_m2": round(a["court"]),
        "green_m2": round(a["lawn"] + a["marsh"] + a["water"]), "edge_m2": round(a["open"] + a["yard"]), "roof_m2": round(a["roof"]), "held_roof_m2": round(a["roof"] * ROOF_SHARE),
        "paving_today_m2": round(site * (1 - today["green_share"] - today["roof_share"])),
    }
    pathlib.Path(numbers_path).write_text(json.dumps(numbers) + "\n")
    out = {
        "version": 1, "site_m2": round(site), "hard_share": round(1 - (a["open"] + a["yard"] + a["lawn"]) / site, 3), "hard_share_today": round(1 - today["green_share"], 3),
        "roof_share": round(a["roof"] / site, 3), "wet_m2": round(a["marsh"] + a["water"]), "green_m2": round(a["lawn"] + a["marsh"] + a["water"]),
        "ground_ft": [round(float(v) / FT, 1) for v in np.percentile(z[on], [5, 50, 95])], "walk_m": [round(float(v)) for v in np.percentile(dist[on], [50, 100])],
        "shut_courts": len(shut_m2), "shut_courts_m2": round(float(shut_m2.sum())),
        "roof_in": round(through_a_roof(storm(10, RAIN["future_factor"]), ROOF_IN, ROOF_HOURS)[1] / IN, 1), "roof_psf": round(ROOF_IN * 5.2, 1),
        "city_rule": rule, "storms": results, "greens": greens,
        "water_table": [{"ft": t, "grass": still_fits(cats, grass, design, t * FT), "grass_and_soil": still_fits(cats, grass_soil, design, t * FT), "stone": still_fits(cats, stone, design, t * FT),
                         "stone_and_soil": still_fits(cats, floors, design, t * FT)} for t in (1, 2, 3, 4)],
        "channels": {"count": len(ins), "deep_in": round(CHANNEL_DEEP / IN), "typical_in": round(typical / IN),
                     "widest_ft": round(big["width_m"] / FT, 1), "rough_ft": round(channel_width(big["q"], ROUGH_N) / FT, 1),
                     "fps": round(big["q"] / (big["width_m"] * CHANNEL_DEEP) / FT, 1),
                     "small_fps": round((typical * CHANNEL_DEEP / (typical + 2 * CHANNEL_DEEP)) ** (2 / 3) * STONE_FALL**0.5 / STONE_N / FT, 1),
                     "lane_ft": round(plan.lane_m / FT), "lining_usd": round(plan.lane_m * (typical + 2 * CHANNEL_DEEP) / (3 * FT) ** 2 * LINED_SY, -4)},
        "soil": {"m3": round(soil_m3), "haul_usd": round(soil_m3 / (3 * FT) ** 3 * HAUL_CY, -4), "raised_share": round(float((lift[on] > 0.02).mean()), 2), "most_in": round(float(np.percentile(lift[lift > 0.02], 95)) / IN)},
    }
    pathlib.Path(out_path).write_text(json.dumps(out) + "\n")
    draw(plan, own, cats, map_path)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:5])
