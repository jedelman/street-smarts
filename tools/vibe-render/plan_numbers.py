#!/usr/bin/env python3
"""Measure what a rendered plan adds up to, for the landing page's numbers.

Reads the pipeline's own output (the neighborhood JSON) and the packed GLB
it was rendered into (for the shop fronts render.py found), and writes a
small JSON of plain measurements: buildings, floor area, upper-floor area,
floor area by use (P9 Scattered Work's live / work / play),
shop fronts, their frontage and the floor behind them, trees, open space, the light rail's station.
No assumptions live here. The landing page's rough economics (homes per
square foot, spending per household, sales per square foot) are stated and
sourced where they're used, in public/index.html, so that every number this
script writes is measured and every number it doesn't is labeled.

    python plan_numbers.py target/vibe-render/clean_baseline.json \\
        target/vibe-render/clean_baseline.glb > target/vibe-render/clean_baseline_numbers.json
    python plan_numbers.py --check   # the shop floor, on buildings measured by hand
"""

import json
import math
import statistics
import sys

import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

from pack_glb import read_glb

LEAST_SHOP_M2 = 150 / 10.7639  # behind a front: less than this and nobody could trade there (sparrow/roomplan.js, STARTER)


def ring_area_m2(ring):
    """Area of a closed WGS84 ring in square metres (local equirectangular; fine at a site's scale)."""
    if len(ring) < 3:
        return 0.0
    lat0 = math.radians(sum(p["lat"] for p in ring) / len(ring))
    xs = [p["lng"] * 111_320.0 * math.cos(lat0) for p in ring]
    ys = [p["lat"] * 110_540.0 for p in ring]
    return abs(sum(xs[i] * ys[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * ys[i] for i in range(len(xs)))) / 2.0


def polygon_area_m2(poly):
    return max(0.0, ring_area_m2(poly["outer"]) - sum(ring_area_m2(h) for h in poly.get("holes") or []))


def line_length_m(points):
    lat0 = math.radians(points[0]["lat"])
    return sum(
        math.hypot((b["lng"] - a["lng"]) * 111_320.0 * math.cos(lat0), (b["lat"] - a["lat"]) * 110_540.0)
        for a, b in zip(points, points[1:])
    )


def site_parcels(n):  # as render.py has it; importing that would bring the whole renderer
    return [p for p in n["parcels"] if (p.get("spec") or "").startswith(("BLOCK_", "P95_"))]


def floor_behind(fronts, rings):
    """The floor shops could rent, in square metres: behind each front, as wide as it is, straight back to the nearest wall.
    Floor that two fronts share, as they do on a corner, counts once.
    `fronts`: (start, along, inward, width, building), and `rings`: each building's walls, as closed loops of points."""
    rooms = []
    for start, u, back, wide, b in fronts:
        start, u, back = np.asarray(start, float), np.asarray(u, float), np.asarray(back, float)
        a = np.concatenate([np.asarray(r, float) for r in rings[b]])
        e = np.concatenate([np.roll(np.asarray(r, float), -1, axis=0) for r in rings[b]]) - a
        cross = back[0] * e[:, 1] - back[1] * e[:, 0]
        deep = math.inf
        for f in (0.04, 0.27, 0.5, 0.73, 0.96):
            q = a - (start + u * wide * f + back * 0.25)  # from just inside the front
            with np.errstate(divide="ignore", invalid="ignore"):
                t = (q[:, 0] * e[:, 1] - q[:, 1] * e[:, 0]) / cross
                s = (q[:, 0] * back[1] - q[:, 1] * back[0]) / cross
            hit = t[(np.abs(cross) > 1e-9) & (t > 0) & (s >= 0) & (s <= 1)]
            if len(hit):
                deep = min(deep, float(hit.min()) + 0.25)
        if math.isfinite(deep) and deep * wide >= LEAST_SHOP_M2:
            p, q = start, start + u * wide
            rooms.append(Polygon([p, q, q + back * deep, p + back * deep]))
    return unary_union(rooms).area


def shop_floor_m2(n, gltf, blob):
    extras = (gltf.get("nodes") or [{}])[0].get("extras", {}).get("streetSmarts") or {}
    detail = extras.get("detail") or {}
    table, rows = detail.get("walls") or {}, (detail.get("shops") or {}).get("rows") or []
    if not table or not rows:
        return 0.0
    view, wide = gltf["bufferViews"][table["bufferView"]], len(table["fields"])
    walls = np.frombuffer(blob, np.float32, table["count"] * wide, view.get("byteOffset", 0)).reshape(-1, wide).astype(float)
    # The model is in metres from the middle of the site's parcels, east and south (render.py, project).
    parcels = [p for q in site_parcels(n) for p in q["polygon"]["outer"]]
    lng0, lat0 = sum(p["lng"] for p in parcels) / len(parcels), sum(p["lat"] for p in parcels) / len(parcels)
    kx, ky = 111_320.0 * math.cos(math.radians(lat0)), 110_540.0
    rings = {b["id"]: [[((p["lng"] - lng0) * kx, (lat0 - p["lat"]) * ky) for p in r] for r in [b["polygon"]["outer"], *(b["polygon"].get("holes") or [])]]
             for b in n["buildings"]}
    fronts = []
    for w, lo, hi, *_ in rows:
        ax, az, dx, dz, nx, nz, _long, _flags, name = walls[int(w)]
        fronts.append(((ax + dx * lo, az + dz * lo), (dx, dz), (-nx, -nz), hi - lo, extras["strings"][int(name)]))
    return floor_behind(fronts, rings)


def check():
    """A shop 10 m wide and 6 deep, and the front round its corner, 6 by 10, are one floor of 60. A lean-to 1 m deep is nobody's shop."""
    rings = {"shed": [[(0, 0), (10, 0), (10, 6), (0, 6)]], "lean-to": [[(0, 0), (10, 0), (10, 1), (0, 1)]],
             "court": [[(0, 0), (20, 0), (20, 20), (0, 20)], [(5, 5), (15, 5), (15, 15), (5, 15)]]}
    south = lambda x, wide, b: ((x, 0), (1, 0), (0, 1), wide, b)
    east = ((10, 0), (0, 1), (-1, 0), 6, "shed")
    for fronts, want in (([south(0, 10, "shed")], 60), ([south(0, 10, "shed"), east], 60), ([south(0, 4, "shed"), south(6, 4, "shed")], 48),
                         ([south(0, 10, "lean-to")], 0), ([south(6, 8, "court")], 40), ([], 0)):
        got = floor_behind(fronts, rings)
        assert abs(got - want) < 1e-6, f"{fronts}: {got}, not {want}"
    print("The floor behind the fronts adds up, on buildings measured by hand.")


def main(nbhd_path, glb_path):
    n = json.load(open(nbhd_path))
    gltf, blob = read_glb(glb_path)
    table = (gltf.get("nodes") or [{}])[0].get("extras", {}).get("streetSmarts") or {}
    shops = ((table.get("detail") or {}).get("shops") or {}).get("rows") or []

    footprint = floor_area = 0.0
    floors = []
    by_use = {"live": 0.0, "work": 0.0, "play": 0.0}
    for b in n["buildings"]:
        a = polygon_area_m2(b["polygon"])
        f = int(b.get("floors") or 1)
        footprint += a
        floor_area += a * f
        floors.append(f)
        # P9's floor uses; without them, the old reading: shops at street level, homes above.
        uses = b.get("floor_uses") or (["play"] + ["live"] * (f - 1))
        for u in uses:
            by_use[u] = by_use.get(u, 0.0) + a
    widths = [row[2] - row[1] for row in shops]  # hi - lo, metres along the wall
    open_space = sum(polygon_area_m2(o["polygon"]) for o in n.get("open_space") or [])
    # P64's wetland: open water (ponds and streams) and the marsh round it.
    cover = n.get("ground_cover") or []
    water = sum(polygon_area_m2(g["polygon"]) for g in cover if g.get("kind") in ("pond", "stream"))
    marsh = sum(polygon_area_m2(g["polygon"]) for g in cover if g.get("kind") == "marsh")
    link = next((s for s in n.get("streets") or [] if s["id"].endswith("_p34_link")), None)
    stations = sum(len(t.get("stations") or []) for t in n.get("transit") or [])

    out = {
        "version": 1,
        "buildings": len(n["buildings"]),
        "floors_median": statistics.median(floors) if floors else 0,
        "floors_max": max(floors) if floors else 0,
        "footprint_m2": round(footprint),
        "floor_area_m2": round(floor_area),
        "upper_floor_area_m2": round(floor_area - footprint),
        "live_m2": round(by_use["live"]),
        "work_m2": round(by_use["work"]),
        "play_m2": round(by_use["play"]),
        "uses_assigned": any(b.get("floor_uses") for b in n["buildings"]),
        "shop_fronts": len(shops),
        "p87_shop_fronts": sum(1 for row in shops if len(row) > 7 and row[7]),  # rows before P87 had no flag
        "shop_floor_m2": round(shop_floor_m2(n, gltf, blob)),
        "frontage_m": round(sum(widths)),
        "shop_front_median_m": round(statistics.median(widths), 2) if widths else 0,
        "trees": len(n.get("trees") or []),
        "open_space_m2": round(open_space),
        "ponds": sum(1 for g in cover if g.get("kind") == "pond"),
        "water_m2": round(water),
        "marsh_m2": round(marsh),
        "cypress": sum(1 for t in n.get("trees") or [] if t.get("form") == "cypress"),
        "transit_stations": stations,
        # P34 adds a path only when its platform isn't already on a street; 0 is "on one".
        "station_path_m": round(line_length_m(link["centerline"])) if link else 0 if stations else None,
    }
    json.dump(out, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    check() if sys.argv[1:] == ["--check"] else main(*sys.argv[1:3])
