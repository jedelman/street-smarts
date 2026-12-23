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
What isn't here: pipes (the city doesn't publish them), the water table (nobody has published a boring), soaking in below
the greens (counted as none), and water arriving from next door.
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
RISE = 1.0 * FT                                   # ponds and marsh rise a foot: Delaware's draft standard, 2026
GUTTER = 0.003                                    # ours: a channel falling 3 mm in every metre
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
        inside = [LineString(self.xy(s["centerline"])).intersection(self.site).length for s in n["streets"] if s.get("surface") != "grass_pavers"]
        self.main_street_m = sum(inside)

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
                    dist[a, b], own[a, b] = d + s * STEP, own[i, j]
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
        inlet = np.percentile(z[me].mean() - (z[m] - GUTTER * dist[m]), 95)
        out.append({
            "roof": area(m, "roof"), "hard": area(m, "lane", "stone", "asphalt", "square", "court"),
            "soft": area(m, "open", "yard", "lawn"), "wet": area(m, "marsh", "water"),
            "lawn_m2": area(me, "lawn"), "pond_m2": area(me, "marsh", "water"),
            "at": [float(np.nonzero(me)[1].mean() / lab.shape[1]), float(np.nonzero(me)[0].mean() / lab.shape[0])],
            "farthest_m": float(dist[m].max()), "inlet_below_m": float(max(0, inlet)), "ground_m": float(z[me].mean()), "id": p,
        })
    out.sort(key=lambda c: -(c["roof"] + c["hard"] + c["soft"] + c["wet"]))
    return out, own, dist, z, on, shut_m2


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


def main(nbhd_path, numbers_path, out_path, map_path):
    n = json.loads(pathlib.Path(nbhd_path).read_text())
    plan = Plan(n)
    a = plan.areas()
    site = sum(a.values())
    cats, own, dist, z, on, shut_m2 = catchments(plan)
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
    greens = [{
        "letter": chr(65 + k), "serves_m2": round(c["roof"] + c["hard"] + c["soft"] + c["wet"]), "lawn_m2": round(c["lawn_m2"]), "pond_m2": round(c["pond_m2"]),
        "full": round(r["need"] / r["room"], 2), "farthest_m": round(c["farthest_m"]), "ground_ft": round(c["ground_m"] / FT, 1),
        "floor_below_ft": round((c["inlet_below_m"] + SINK) / FT, 1),
        "at": [round(v, 3) for v in c["at"]],
    } for k, (c, r) in enumerate(zip(cats, design))]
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
    }
    pathlib.Path(out_path).write_text(json.dumps(out) + "\n")
    draw(plan, own, cats, map_path)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:5])
