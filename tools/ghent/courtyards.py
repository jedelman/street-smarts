"""
courtyards.py: the second half of the first change to the baseline (Jason, 2026-11-28): "courtyards interior to blocks,
purchased by the city and used as pedestrian streets, with commercial frontage." By rule (Jason's choice): where a
block's rear yards can join into a passage between two streets, next to buildings the baseline converts.

The rule (all ours):
  - A block is a run of parcels that touch (the parcels' union); only blocks of 3,000 m2 or more, and only blocks no
    street runs through (more than 1 m of a street's centre line inside it).
  - Open ground is the block less every building grown by CLEAR_M, so a passage's centre line keeps about CLEAR_M from
    every building (a pedestrian street, not a gap), and less the lots it mustn't take: the places of worship and the
    other buildings the proposal keeps as they are, the City's park lots (the assessor's class 615), and lots under
    MIN_LOT_M2 (an outbuilding's own lot).
  - Entries are where open ground meets the block's outer edge (gaps between houses at the sidewalk), grouped by the
    street they face. A passage is the shortest way through the open ground between entries on two different streets:
    at least MIN_LENGTH long and no longer than MAX_DETOUR times the straight line, passing within NEAR_CONVERTED of at
    least one building the baseline converts, and running through the block's back yards: no more than EDGE_MAX of its
    length (less 8 m at each end) within EDGE_BAND of the block's edge. One passage per block: the one that passes the
    most such buildings. It is 2 x PASSAGE_HALF wide, cut back where it would come within 0.3 m of a building.
  - The courtyard is the passage's roomiest point, measured to the buildings and to the block's edge, opened out to
    that room (up to COURT_MAX_R), if that's at least COURT_MIN_R.
  - The city buys what the passage and courtyard cover, lot by lot; nothing else.
Pure: build.py calls find() with the survey, the proposal and the footprints, and draws what comes back.
"""

import heapq
import math

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring, unary_union

CELL = 1.5            # metres, the grid the passages are found on
CLEAR_M = 2.0         # clearance from every building: a passage about 4 m wide
MIN_BLOCK_M2 = 3000
MIN_LENGTH = 35.0
MAX_DETOUR = 1.5
NEAR_CONVERTED = 6.0
COURT_MIN_R, COURT_MAX_R = 5.0, 10.0
PASSAGE_HALF = 2.0
EDGE_BAND, EDGE_MAX = 6.0, 0.4   # a passage keeps to the back yards: at most 40% of it within 6 m of the block's edge
MIN_LOT_M2 = 30.0                # a lot smaller than this (an outbuilding's own) is routed round, never bought
STREET_INSIDE_M = 1.0            # a block with more of a street than this inside it isn't one block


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
    # The lots a passage never takes: kept as they are by the proposal, the City's parks, and outbuildings' own lots.
    spared = unary_union([parcels[p["gpin"]] for p in S["parcels"]
                          if plan.get(p["gpin"], {}).get("status") == "kept" or str(p.get("cls") or "").startswith("615")
                          or parcels[p["gpin"]].area < MIN_LOT_M2] or [Polygon()])
    blocks = [b for b in _polys(unary_union(list(parcels.values()))) if b.area >= MIN_BLOCK_M2]
    fp_tree = shapely.STRtree(footprints)
    conv = {r["building"]: g for g, r in plan.items() if r.get("status") == "converted" and r.get("building") is not None}
    st_tree = shapely.STRtree([ln for ln, _ in street_lines])
    out = []
    for block in blocks:
        if any(ln.intersection(block).length > STREET_INSIDE_M for k in st_tree.query(block) for ln in [street_lines[k][0]]):
            continue  # a street runs through it: not one block's back yards
        bld = [footprints[k] for k in fp_tree.query(block) if not footprints[k].is_empty and footprints[k].intersects(block)]
        if not bld:
            continue
        obstacles = unary_union(bld)
        conv_here = [k for k in fp_tree.query(block) if k in conv and footprints[k].intersects(block)]
        if not conv_here:
            continue
        found = _passage(block, obstacles, spared, conv_here, footprints, street_lines, st_tree)
        if not found:
            continue
        path, names, near = found
        # Each end runs on to the block's edge, so the passage meets the sidewalk.
        cs = list(path.coords)
        for at in (0, -1):
            q = block.exterior.interpolate(block.exterior.project(Point(cs[at])))
            if 0.05 < q.distance(Point(cs[at])) < 3.0:
                cs.insert(0, (q.x, q.y)) if at == 0 else cs.append((q.x, q.y))
        path = LineString(cs)
        keep_off = obstacles.buffer(0.3).union(spared)
        passage = path.buffer(PASSAGE_HALF, quad_segs=3).intersection(block).difference(keep_off)
        court = _court(path, block, obstacles)
        if court is not None:
            court = court.difference(keep_off)
            court = court if court.area > 1.0 else None
        whole = passage.union(court) if court is not None else passage
        lots = {}
        for g, pg in parcels.items():
            if pg.intersects(whole):
                a = pg.intersection(whole).area
                if a > 0.5:
                    lots[g] = round(a, 1)
        out.append({"path": path, "passage": passage, "court": court, "lots": lots, "converted": near, "streets": names})
    return out


def _passage(block, obstacles, spared, conv_here, footprints, street_lines, st_tree):
    minx, miny, maxx, maxy = block.bounds
    w, h = int(math.ceil((maxx - minx) / CELL)) + 1, int(math.ceil((maxy - miny) / CELL)) + 1
    xs = minx + (np.arange(w) + 0.5) * CELL
    ys = miny + (np.arange(h) + 0.5) * CELL
    X, Y = np.meshgrid(xs, ys)
    open_ = block.difference(obstacles.buffer(CLEAR_M)).difference(spared)
    if open_.is_empty:
        return None
    shapely.prepare(open_)
    grid = shapely.contains_xy(open_, X, Y)
    edge = block.exterior  # the outer edge only: not the slivers between lot lines deep inside the block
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
            if path.length > 16 + CELL:
                inner = substring(path, 8.0, path.length - 8.0)
                if inner.intersection(edge.buffer(EDGE_BAND)).length > EDGE_MAX * inner.length:
                    continue  # along the frontage, not through the back yards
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
    """Pulled straight wherever a straight line stays in the open ground."""
    pts = list(path.coords)
    room = open_
    shapely.prepare(room)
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
    """The passage's roomiest point (to the buildings and to the block's edge), opened out to that room; or None if it's
    too tight for a courtyard."""
    best = None
    d = 0.0
    while d <= path.length:
        p = path.interpolate(d)
        clear = min(obstacles.distance(p), block.exterior.distance(p))
        if best is None or clear > best[0]:
            best = (clear, p)
        d += 1.0
    if not best or best[0] < COURT_MIN_R:
        return None
    r = min(best[0] - 0.5, COURT_MAX_R)
    return best[1].buffer(r, quad_segs=6).intersection(block).difference(obstacles.buffer(1.0))
