"""
lidar.py: measured roof and tree heights for Ghent, from the USGS LiDAR flown over it on 19 February 2024.

survey.py gives each building the City's "Elevation" field as a height (approximate), and build.py draws each tree's
height from its trunk diameter. This adds what the LiDAR measured to data/ghent/survey.json, in place, and build.py
uses it where it's there:

  buildings  "lidar_h": the roof's height in metres, the median over the footprint's 5-ft cells of each cell's highest
             return, less the ground there. The median keeps a tree over a roof, a chimney or a parapet from raising
             it; on a pitched roof it falls about halfway up the slope. Only cells wholly inside the footprint count
             (their centres inside it shrunk by half a cell), so a bay or a shed doesn't take its neighbour's roof.
             Cells under a crown are left out too: most of their returns are ones the pulse went on past, which a bare
             roof almost never gives (a whole roof cell's median is 0% such returns, a crown cell's 93%). No
             "lidar_h" where a footprint has fewer than 3 cells left (small, or under a crown), is under 450 sq ft (a
             shed: too few cells to tell a roof from the tree over it), measures under 6 ft (nothing standing there in
             February 2024), or lies past the tiles. "h" stays the City's: build.py still uses it to join a row's
             slices, and propose.py to count stories.
  trees      a sixth field, the tree's height in metres: the highest return within 10 ft of the trunk, in crown cells
             outside any footprint (a crown cell holds 8 or more returns standing 8 ft or more over the ground, so a
             wire or a pole beside the tree doesn't count), less the ground. Null where that's under 8 ft (a young
             tree, or one the inventory places off its crown), and for a tree in a stack: the inventory records some
             trees in tight rings, 5 or more within 2.5 m of the next, which isn't where they stand. build.py uses a
             measurement only where it's no more than 1.8 times the height the trunk's diameter gives: above that,
             it's most likely a neighbour's crown over a young tree.

The LiDAR is USGS 3DEP, project VA_HamptonRoads_B23, flown by a RIEGL VQ-1560i (the USGS project report) on 19
February 2024 over Ghent (the points' GPS times; the tiles' creation dates, June to December 2025, are when they were
processed). The trees were bare: a crown is found from its branches, which return a pulse several times over, as
leaves do. The survey classifies only ground, water and noise, so roofs and trees are both "unclassified" and the
footprints tell them apart. Same state plane grid as the City's layers (NAD83 / Virginia South, US ft).

The tiles aren't kept here. jason-edelman.org's upcycle-suburbs/data/scripts/fetch_lidar.py fetches them from
rockyweb.usgs.gov and reduces each to 5-ft rasters (ground, highest return, returns standing 8 ft up, and how many
of those a pulse went on past); its 20 tiles cover all but 18 of this survey's 1,716 footprints, all in the ring of
neighbours. The Ghent Streets explorer reads the same rasters, the same way (ghent-streets/data/scripts/lidar_heights.py).

Run:  python3 tools/ghent/lidar.py [--tiles DIR]     (DIR defaults to ../jason-edelman.org/upcycle-suburbs/data/raw/lidar)
      then tools/ghent/build.py. Re-running survey.py drops these fields: run this again after it.
"""

import glob
import json
import os
import sys

import numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import Polygon

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
SURVEY = os.path.join(ROOT, "data/ghent/survey.json")
TILES = os.path.normpath(os.path.join(ROOT, "../jason-edelman.org/upcycle-suburbs/data/raw/lidar"))
FT = 0.3048
CELL = 5                 # ft, the rasters' cell
STANDING_FT = 6
TREE_MIN_FT = 8
SHED_FT2 = 450
TREE_REACH_FT = 10
STACK_M, STACK_N = 2.5, 5


def mosaic(tiles, x0, y0, w, h):
    """The tiles' rasters on one grid: row 0 at y0 (south), column 0 at x0 (west)."""
    keys = ("ground", "other", "bldg", "high_n", "multi_n")
    out = {k: np.full((h, w), np.nan, np.float32) for k in keys}
    covered = np.zeros((h, w), bool)
    paths = [p for p in sorted(glob.glob(os.path.join(tiles, "*.npz"))) if not p.endswith(".part.npz")]
    if not paths:
        raise SystemExit(f"no 5-ft rasters in {tiles}: see this file's docstring for where they come from")
    for path in paths:
        t = np.load(path)
        n = t["ground"].shape[0]
        tx, ty = float(t["x0"]), float(t["y0"])
        if tx > x0 + w * CELL or tx + n * CELL < x0 or ty > y0 + h * CELL or ty + n * CELL < y0:
            continue
        gx = np.arange(w) * CELL + x0 + CELL / 2
        gy = np.arange(h) * CELL + y0 + CELL / 2
        ix = ((gx - tx) // CELL).astype(int)
        iy = ((gy - ty) // CELL).astype(int)
        IX, IY = np.meshgrid(ix, iy)
        m = (IX >= 0) & (IY >= 0) & (IX < n - 1) & (IY < n - 1) & ~covered
        for k in keys:
            out[k][m] = t[k][IY[m], IX[m]]
        covered |= m
    top = np.fmax(out["other"], out["bldg"])
    hn, mn = np.nan_to_num(out["high_n"]), np.nan_to_num(out["multi_n"])
    leafy = (hn > 0) & (mn >= 0.5 * hn)      # under a crown: most high returns are ones a pulse went on past
    ground = out["ground"]
    if np.isfinite(ground).any():            # under roofs there's no ground return: take the nearest
        idx = distance_transform_edt(~np.isfinite(ground), return_distances=False, return_indices=True)
        ground = ground[tuple(idx)]
    return top, ground, covered, hn >= 8, leafy


def main():
    tiles = sys.argv[sys.argv.index("--tiles") + 1] if "--tiles" in sys.argv else TILES
    raw = open(SURVEY, "rb").read()
    S = json.loads(raw)
    cx, cy = S["meta"]["centre_ft"]

    def ft(p):
        return cx + p[0] / FT, cy + p[1] / FT

    polys = [Polygon([ft(p) for p in b["poly"]]) if len(b["poly"]) >= 3 else Polygon() for b in S["buildings"]]
    xs = [c for P in polys if not P.is_empty for c in P.bounds[0::2]] + [ft(t)[0] for t in S["trees"]]
    ys = [c for P in polys if not P.is_empty for c in P.bounds[1::2]] + [ft(t)[1] for t in S["trees"]]
    x0, y0 = min(xs) - 20, min(ys) - 20
    w, h = int((max(xs) + 20 - x0) // CELL) + 1, int((max(ys) + 20 - y0) // CELL) + 1
    top, ground, covered, crown, leafy = mosaic(tiles, x0, y0, w, h)
    GX, GY = np.meshgrid(np.arange(w) * CELL + x0 + CELL / 2, np.arange(h) * CELL + y0 + CELL / 2)
    inside_any = np.zeros((h, w), bool)

    n = dict(buildings=len(polys), measured=0, small=0, under_a_crown=0, not_standing=0, no_lidar=0)
    for b, P in zip(S["buildings"], polys):
        b.pop("lidar_h", None)
        if P.is_empty:
            n["small"] += 1
            continue
        bx0, by0, bx1, by1 = P.bounds
        c0, c1 = max(int((bx0 - x0) // CELL), 0), min(int((bx1 - x0) // CELL) + 1, w)
        r0, r1 = max(int((by0 - y0) // CELL), 0), min(int((by1 - y0) // CELL) + 1, h)
        sub = contains_xy(P, GX[r0:r1, c0:c1], GY[r0:r1, c0:c1])
        inside_any[r0:r1, c0:c1] |= sub
        if not sub.any():
            n["small"] += 1
            continue
        if not covered[r0:r1, c0:c1][sub].all():
            n["no_lidar"] += 1
            continue
        if P.area < SHED_FT2:
            n["small"] += 1
            continue
        inner = P.buffer(-CELL / 2)
        whole = contains_xy(inner, GX[r0:r1, c0:c1], GY[r0:r1, c0:c1]) if not inner.is_empty else np.zeros_like(sub)
        tz = top[r0:r1, c0:c1][whole & ~leafy[r0:r1, c0:c1]]
        tz = tz[np.isfinite(tz)]
        if len(tz) < 3:
            n["under_a_crown" if whole.sum() >= 3 else "small"] += 1
            continue
        roof = float(np.median(tz) - np.median(ground[r0:r1, c0:c1][sub]))
        if roof < STANDING_FT:
            n["not_standing"] += 1
            continue
        b["lidar_h"] = round(roof * FT, 1)
        n["measured"] += 1

    # Trees: stacks first (union-find over pairs within STACK_M), then the highest crown return near each trunk.
    pts = np.array([t[:2] for t in S["trees"]], float)
    group = list(range(len(pts)))

    def find(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i
    for i, j in cKDTree(pts).query_pairs(STACK_M):
        group[find(i)] = find(j)
    size = {}
    for i in range(len(pts)):
        size[find(i)] = size.get(find(i), 0) + 1
    trees = dict(trees=len(pts), measured=0, stacked=0)
    crown_out = crown & ~inside_any
    reach = int(np.ceil(TREE_REACH_FT / CELL))
    for i, t in enumerate(S["trees"]):
        del t[5:]
        if size[find(i)] >= STACK_N:
            t.append(None)
            trees["stacked"] += 1
            continue
        x, y = ft(t)
        c, r = int((x - x0) // CELL), int((y - y0) // CELL)
        r0, r1, c0, c1 = max(r - reach, 0), min(r + reach + 1, h), max(c - reach, 0), min(c + reach + 1, w)
        near = (GX[r0:r1, c0:c1] - x) ** 2 + (GY[r0:r1, c0:c1] - y) ** 2 <= TREE_REACH_FT ** 2
        sel = near & crown_out[r0:r1, c0:c1] & np.isfinite(top[r0:r1, c0:c1])
        hgt = float(np.max(top[r0:r1, c0:c1][sel] - ground[r0:r1, c0:c1][sel])) if sel.any() else 0.0
        if hgt >= TREE_MIN_FT:
            t.append(round(hgt * FT, 1))
            trees["measured"] += 1
        else:
            t.append(None)

    S["meta"]["lidar"] = {
        "source": "USGS 3DEP lidar, VA_HamptonRoads_B23 (RIEGL VQ-1560i), flown 19 February 2024, the trees bare",
        "buildings": n, "trees": trees,
        "method": "tools/ghent/lidar.py: a roof is the median of each whole 5-ft cell's highest return, less the ground, "
                  "cells under a crown left out; a tree is the highest crown return within 10 ft of its trunk"}
    text = json.dumps(S, separators=(",", ":"))
    with open(SURVEY, "w") as f:
        f.write(text)
    print(json.dumps(S["meta"]["lidar"]["buildings"]), json.dumps(trees))


if __name__ == "__main__":
    main()
