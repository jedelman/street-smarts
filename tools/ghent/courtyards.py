"""
courtyards.py: the second half of the first change to the baseline (Jason, 2026-11-28): "courtyards interior to blocks,
purchased by the city and used as pedestrian streets, with commercial frontage." By rule (Jason's choice): where a
block's rear yards can join into a passage between two streets, next to buildings the baseline converts.

The rule (all ours):
  - A block is a run of parcels that touch (the parcels' union); only blocks of 3,000 m2 or more.
  - Open ground is the block less every building grown by CLEAR_M, so whatever path runs through it has about
    2 x CLEAR_M clear (a pedestrian street, not a gap).
  - Entries are where open ground meets the block's edge (gaps between houses at the sidewalk), grouped by the street
    they face. A passage is the shortest way through the open ground between entries on two different streets: at
    least MIN_LENGTH long and no longer than MAX_DETOUR times the straight line, passing within NEAR_CONVERTED of at
    least one building the baseline converts. One passage per block: the one that passes the most such buildings.
  - The courtyard is the passage's widest point, opened out to the clearance there (up to COURT_MAX_R), if that's at
    least COURT_MIN_R.
  - The city buys what the passage and courtyard cover, lot by lot; nothing else.
Pure: build.py calls find() with the survey, the proposal and the footprints, and draws what comes back.
"""

import heapq
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

CELL = 1.5            # metres, the grid the passages are found on
CLEAR_M = 2.0         # clearance from every building: a passage about 4 m wide
MIN_BLOCK_M2 = 3000
MIN_LENGTH = 35.0
MAX_DETOUR = 1.5
NEAR_CONVERTED = 6.0
COURT_MIN_R, COURT_MAX_R = 5.0, 10.0
PASSAGE_HALF = 2.0


def _polys(g):
    return [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))


def find(S, plan, footprints, street_lines):
    """
    S: the survey; plan: the proposal's parcels (gpin -> record with status and building); footprints: shapely polygons
    by building index (the build's, merged); street_lines: [(LineString, name)]. Returns a list of courtyards:
    {"path": LineString, "passage": Polygon, "court": Polygon or None, "lots": {gpin: m2}, "converted": [building
    indices], "streets": (name, name)}.
    """
    parcels = {p["gpin"]: Polygon(p["poly"]).buffer(0) for p in S["parcels"]}
    blocks = [b for b in _polys(unary_union(list(parcels.values()))) if b.area >= MIN_BLOCK_M2]
    fp_tree = shapely.STRtree(footprints)
    conv = {r["building"]: g for g, r in plan.items() if r.get("status") == "converted" and r.get("building") is not None}
    st_tree = shapely.STRtree([ln for ln, _ in street_lines])
    out = []
    for block in blocks:
        bld = [footprints[k] for k in fp_tree.query(block) if not footprints[k].is_empty and footprints[k].intersects(block)]
        if not bld:
            continue
        obstacles = unary_union(bld)
        conv_here = [k for k in fp_tree.query(block) if k in conv and footprints[k].intersects(block)]
        if not conv_here:
            continue
        found = _passage(block, obstacles, conv_here, footprints, street_lines, st_tree)
        if not found:
            continue
        path, names, near = found
        passage = path.buffer(PASSAGE_HALF, quad_segs=3).intersection(block)
        court = _court(path, block, obstacles)
        whole = passage.union(court) if court is not None else passage
        lots = {}
        for g, pg in parcels.items():
            if pg.intersects(whole):
                a = pg.intersection(whole).area
                if a > 0.5:
                    lots[g] = round(a, 1)
        out.append({"path": path, "passage": passage, "court": court, "lots": lots, "converted": near, "streets": names})
    return out


def _passage(block, obstacles, conv_here, footprints, street_lines, st_tree):
    minx, miny, maxx, maxy = block.bounds
    w, h = int(math.ceil((maxx - minx) / CELL)) + 1, int(math.ceil((maxy - miny) / CELL)) + 1
    xs = minx + (np.arange(w) + 0.5) * CELL
    ys = miny + (np.arange(h) + 0.5) * CELL
    X, Y = np.meshgrid(xs, ys)
    open_ = block.difference(obstacles.buffer(CLEAR_M))
    if open_.is_empty:
        return None
    shapely.prepare(open_)
    grid = shapely.contains_xy(open_, X, Y)
    edge = block.boundary
    near_edge = shapely.distance(shapely.points(X.ravel(), Y.ravel()), edge).reshape(X.shape) < 1.6 * CELL
    entries = grid & near_edge
    # Entry clusters: touching entry cells, each named for the street it faces.
    seen = np.zeros_like(entries)
    clusters = []
    for r0, c0 in zip(*np.nonzero(entries)):
        if seen[r0, c0]:
            continue
        stack, cells = [(r0, c0)], []
        seen[r0, c0] = True
        while stack:
            r, c = stack.pop()
            cells.append((r, c))
            for dr in (-1, 0, 1):
                for dc in (-1, 0, 1):
                    rr, cc = r + dr, c + dc
                    if 0 <= rr < h and 0 <= cc < w and entries[rr, cc] and not seen[rr, cc]:
                        seen[rr, cc] = True
                        stack.append((rr, cc))
        mr, mc = cells[len(cells) // 2]
        pt = Point(xs[mc], ys[mr])
        k = st_tree.nearest(pt)
        if street_lines[k][0].distance(pt) > 25:
            continue
        clusters.append({"cell": (mr, mc), "pt": pt, "street": street_lines[k][1]})
    if len(clusters) < 2:
        return None
    best = None
    for i, a in enumerate(clusters):
        dist, prev = _dijkstra(grid, a["cell"])
        for b in clusters[i + 1:]:
            if b["street"] == a["street"]:
                continue
            d = dist.get(b["cell"])
            if d is None:
                continue
            length, straight = d * CELL, a["pt"].distance(b["pt"])
            if length < MIN_LENGTH or length > MAX_DETOUR * max(straight, 1.0):
                continue
            cells = [b["cell"]]
            while cells[-1] != a["cell"]:
                cells.append(prev[cells[-1]])
            pts = [(xs[c], ys[r]) for r, c in reversed(cells)]
            path = _straighten(LineString(pts), open_)
            near = [k for k in conv_here if footprints[k].distance(path) < NEAR_CONVERTED]
            if not near:
                continue
            score = (len(near), -length / max(straight, 1.0))
            if best is None or score > best[0]:
                best = (score, path, (a["street"], b["street"]), near)
    return best[1:] if best else None


def _dijkstra(grid, start):
    h, w = grid.shape
    dist, prev = {start: 0.0}, {}
    heap = [(0.0, start)]
    steps = [(dr, dc, math.hypot(dr, dc)) for dr in (-1, 0, 1) for dc in (-1, 0, 1) if dr or dc]
    while heap:
        d, (r, c) = heapq.heappop(heap)
        if d > dist.get((r, c), 1e18):
            continue
        for dr, dc, cost in steps:
            rr, cc = r + dr, c + dc
            if 0 <= rr < h and 0 <= cc < w and grid[rr, cc]:
                nd = d + cost
                if nd < dist.get((rr, cc), 1e18):
                    dist[(rr, cc)] = nd
                    prev[(rr, cc)] = (r, c)
                    heapq.heappush(heap, (nd, (rr, cc)))
    return dist, prev


def _straighten(path, open_):
    """Pulled straight wherever a straight line stays in the open ground (slightly grown, as cells sit inside it)."""
    pts = list(path.coords)
    room = open_.buffer(CELL * 0.75)
    out = [pts[0]]
    i = 0
    while i < len(pts) - 1:
        j = len(pts) - 1
        while j > i + 1 and not room.contains(LineString([pts[i], pts[j]])):
            j -= 1
        out.append(pts[j])
        i = j
    return LineString(out)


def _court(path, block, obstacles):
    """The passage's widest point, opened out to the clearance there; or None if it's too tight for a courtyard."""
    best = None
    d = 0.0
    while d <= path.length:
        p = path.interpolate(d)
        clear = obstacles.distance(p)
        if best is None or clear > best[0]:
            best = (clear, p)
        d += 1.0
    if not best or best[0] < COURT_MIN_R:
        return None
    r = min(best[0] - 0.5, COURT_MAX_R)
    return best[1].buffer(r, quad_segs=6).intersection(block).difference(obstacles.buffer(1.0))
