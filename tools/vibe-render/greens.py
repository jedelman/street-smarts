"""The long greens, sunk below their streets to hold a foot of rain (rain.py says how far), with hard channels bringing it in.

Each park (local pattern G4) keeps a level edge a metre wide, where its avenue trees stand; then a grass bank, one down for
every four along, gentle enough to mow and to sit on; then a level lawn, with P64's ponds and marsh in it. Where rain.py
finds the water coming in, a stone channel comes from the street, cuts through the bank and runs on to the nearest
water. Two stone ramps go down to each lawn. A path that crosses a green stays level, on a low bridge, and a stream that
runs on to the next green goes under the street between them, through a stone culvert.

How far down each floor goes and how wide each channel is come from rain.py. The edge, the slopes, the ramps and the
bridges' piers are ours.
"""

import math

import cadquery as cq
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.polygon import orient

EDGE_M, SLOPE = 1.0, 4.0          # the level edge; metres along for each metre down
RAMP_RUN, RAMP_WIDE = 20.0, 1.8   # metres along for each metre down: any steeper than 1 in 20 and federal rules want handrails
EARTH_M = 0.32                    # the meadow's ground follows the green down, this far beneath it: below the channels, marsh and water
UNDER_M = 0.17                    # under the lawn, as far as it is where the land is level
KERB_M, LIP_M = 0.18, 0.06        # a channel's stone sides, and how far they stand over the lawn
PIER_EVERY_M = 4.0


def polygons(g):
    return [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 0.02]


def face(*points):
    return cq.Face.makeFromWires(cq.Wire.makePolygon([cq.Vector(*p) for p in points], close=True))


def slab(g, bottom, top):
    """Level ground over a shapely area: its top, and its sides down to `bottom`. Cut into triangles here, because the CAD
    kernel's own triangles leave slivers of a long thin piece out."""
    out = []
    for q in polygons(g):
        q = shapely.remove_repeated_points(q.simplify(0.01), 0.02)
        if q.is_empty or q.area < 0.02:
            continue
        q = orient(q if q.is_valid else max(polygons(q.buffer(0)), key=lambda r: r.area))
        out += drape(q, lambda x, y: top)
        for ring in (q.exterior, *q.interiors):
            pts = list(ring.coords)
            out += [face((*a, bottom), (*b, bottom), (*b, top), (*a, top)) for a, b in zip(pts, pts[1:])]
    return out


def drape(g, height):
    """A thin skin over a shapely area, facing up, each corner at height(x, y)."""
    out = []
    for q in polygons(g):
        for t in shapely.constrained_delaunay_triangles(q).geoms:
            pts = list(t.exterior.coords)[:3]
            if t.area < 1e-4:
                continue
            if not Polygon(pts).exterior.is_ccw:
                pts.reverse()
            out.append(face(*((x, y, height(x, y)) for x, y in pts)))
    return out


def one(shapes):
    return cq.Workplane(obj=cq.Compound.makeCompound(shapes)) if shapes else None


class Green:
    """One park's ground: `park` its outline less the paving around it, `below` how far its floor is under the street, `dry`
    what has to stay level across it (a tram's track, a station), on a causeway with banks of its own."""

    def __init__(self, park, below, street_top, edge_top, dry):
        # One clean outline: slivers left between a lane and the lawn go back to the lane.
        self.area = max(polygons(park.buffer(-0.6, join_style="mitre").buffer(0.6, join_style="mitre").intersection(park)), key=lambda q: q.area).simplify(0.05)
        self.top, self.floor = edge_top, street_top - below
        self.run = SLOPE * (self.top - self.floor)
        self.dry = dry.intersection(self.area)
        inner = self.area.buffer(-EDGE_M)
        if not self.dry.is_empty:   # and no hollow too narrow to have a floor is left beside it
            r = self.run + 1.5
            inner = inner.difference(self.dry.buffer(0.4)).buffer(-r).buffer(r).simplify(0.03)
        self.inner = inner
        self.lawn = self.inner.buffer(-self.run)

    def height(self, x, y):
        """The ground at a place in the green (its trees stand on it), or None outside it."""
        return self._ground(x, y) if self.area.contains(Point(x, y)) else None

    def _ground(self, x, y):
        p = Point(x, y)
        d = self.inner.boundary.distance(p) if self.inner.contains(p) else 0.0
        return self.top - min(1.0, d / self.run) * (self.top - self.floor)

    def ground(self, wet, cuts, holes, earth_thick):
        """(the grass, the earth under it): the edge, the bank and the lawn, less the water and the channels' cuts. The earth
        runs on under both, so nothing shows through at their edges; only the culverts (`holes`) go through it."""
        edge = self.area.difference(self.inner).difference(cuts)
        bank = self.inner.difference(self.lawn).difference(cuts)
        lawn = self.lawn.difference(wet).difference(cuts)
        grass = slab(edge, -0.12, self.top) + drape(bank, self._ground) + slab(lawn, self.floor - 0.16, self.floor)
        under = slab(self.area.difference(self.inner), self.top - EARTH_M - earth_thick, self.top - EARTH_M) + drape(self.inner.difference(self.lawn).difference(holes), lambda x, y: self._ground(x, y) - EARTH_M) + slab(self.lawn, self.floor - UNDER_M - earth_thick, self.floor - UNDER_M)
        return grass, under

    def channel(self, x, y, width, water, clear, paved):
        """A stone channel from the street to the nearest open water in this green, coming in at the edge nearest (x, y) or as
        near as there's room, missing what's in `clear` (trees, bridges, boardwalks). Returns (its centerline, how far along
        it the green begins, its footprint) or None."""
        ring = self.area.exterior
        k = ring.project(Point(x, y))
        for reach in (True, False):   # one that comes straight from the street, if there is one
            for aside in (0, 3, -3, 6, -6, 9, -9):
                found = self._channel(ring.interpolate((k + aside) % ring.length), width, water, clear, paved, reach)
                if found:
                    return found
        return None

    def _channel(self, at, width, water, clear, paved, reach):
        half = width / 2 + KERB_M
        goals = []
        for w in polygons(water.intersection(self.lawn)) if not water.is_empty else []:
            ring = w.exterior
            goals += [ring.interpolate(k * 2.0) for k in range(int(ring.length // 2.0) + 1)]
        goals = sorted((g for g in goals if g.distance(at) < 45), key=lambda q: q.distance(at))
        # With no water in reach, or no clear way to it: straight in from the edge, to a stone apron on the lawn.
        for short in (EDGE_M + self.run + 3, EDGE_M + self.run + 9, EDGE_M + self.run + 15):   # farther where a track is in the way
            about = [Point(at.x + math.cos(a) * short, at.y + math.sin(a) * short) for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
            goals += sorted((q for q in about if self.lawn.contains(q)), key=lambda q: -self.area.exterior.distance(q))
        within = self.area.buffer(0.6)
        for goal in goals:
            line = LineString([at, goal])
            foot = line.buffer(half, cap_style="flat")
            if line.length > EDGE_M + self.run and not clear.intersects(foot) and foot.difference(within).area < 0.1 * foot.area:
                # Back to the street it comes from, across the verge.
                L = line.length
                back = LineString([at, (at.x - (goal.x - at.x) / L * 9, at.y - (goal.y - at.y) / L * 9)])
                met = back.intersection(paved)
                before = 0.0 if met.is_empty else at.distance(met)
                start = back.interpolate(before)
                if met.is_empty or before > 0 and clear.intersects(LineString([start, at]).buffer(half, cap_style="flat")):
                    if reach:
                        continue
                    before, start = 0.0, at
                whole = LineString([start, goal])
                # The cut runs a little past the green's outline: cut exactly to it, a curtain of the edge's grass is left standing there.
                return whole, before, whole.buffer(half, cap_style="flat").intersection(self.area.buffer(0.05)).difference(self.dry)
        return None

    def channel_stone(self, line, before, width, deep, street_top, ends_dry):
        """The channel's stone: a floor that starts `deep` below the street and drops to the lawn's, between two sides that
        follow the bank down; and an apron where it ends on grass. It ducks under a track. Returns (the stone, the dark
        where it goes under or None)."""
        (x0, y0), (x1, y1) = line.coords[0], line.coords[-1]
        L = line.length
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        nx, ny = -uy, ux
        cross = lambda ring: sorted(line.project(Point(p)) for p in shapely.get_coordinates(line.intersection(ring)))
        falls = [s for a, b in zip([0.0, *cross(self.inner.boundary)], [*cross(self.inner.boundary), L]) for s in np.linspace(a, min(b, a + 3 * self.run), 7)]
        unders = [(line.project(Point(q.coords[0])), line.project(Point(q.coords[-1]))) for q in shapely.get_parts(line.intersection(self.dry)) if q.length > 0.1] if not self.dry.is_empty else []
        steps = sorted({0.0, L, *(round(float(s), 3) for s in [*falls, *cross(self.lawn.boundary), *(e for u in unders for e in u)] if 0 < s < L)})
        open_at = lambda i: not any(a < (steps[i] + steps[i + 1]) / 2 < b for a, b in unders)
        top = [self._ground(x0 + ux * s, y0 + uy * s) + LIP_M for s in steps]
        start = min(self.top, street_top - deep)
        bed = [min(start, h - LIP_M - 0.12) for h in top]
        out = []

        def wall(offset, thick, upper, lower):
            """An upright strip along the line, `offset` to its left, with its own top and bottom at each step."""
            a, b = offset - thick / 2, offset + thick / 2
            side = lambda o: [(x0 + ux * s + nx * o, y0 + uy * s + ny * o) for s in steps]
            A, B = side(a), side(b)
            faces = []
            quad = lambda *p: faces.append(face(*p))
            for i in filter(open_at, range(len(steps) - 1)):
                (ax, ay), (cx, cy), (bx, by), (dx, dy) = A[i], A[i + 1], B[i], B[i + 1]
                quad((ax, ay, upper[i]), (cx, cy, upper[i + 1]), (dx, dy, upper[i + 1])); quad((ax, ay, upper[i]), (dx, dy, upper[i + 1]), (bx, by, upper[i]))
                quad((ax, ay, lower[i]), (cx, cy, lower[i + 1]), (cx, cy, upper[i + 1]), (ax, ay, upper[i]))
                quad((bx, by, upper[i]), (dx, dy, upper[i + 1]), (dx, dy, lower[i + 1]), (bx, by, lower[i]))
            for i in range(len(steps)):
                (ax, ay), (bx, by) = A[i], B[i]
                here, last = i + 1 < len(steps) and open_at(i), i > 0 and open_at(i - 1)
                if here and not last:
                    quad((ax, ay, lower[i]), (ax, ay, upper[i]), (bx, by, upper[i]), (bx, by, lower[i]))
                if last and not here:
                    quad((bx, by, lower[i]), (bx, by, upper[i]), (ax, ay, upper[i]), (ax, ay, lower[i]))
            return faces

        deepest = [self.floor - 0.25] * len(steps)
        for s in (-1, 1):
            out += wall(s * (width / 2 + KERB_M / 2), KERB_M, top, deepest)
        out += wall(0, width, bed, deepest)
        if ends_dry:
            out += slab(Point(x1, y1).buffer(width / 2 + 1.0, quad_segs=6).intersection(self.lawn), self.floor - 0.1, self.floor + 0.02)
        dark = []
        for a, b in unders:
            for s, way in ((a, 0.02), (b, -0.02)):   # just inside each mouth
                x, y = x0 + ux * (s - way), y0 + uy * (s - way)
                dark.append(face(*((x + nx * o, y + ny * o, z) for o, z in ((-width / 2, start), (width / 2, start), (width / 2, self.top - 0.06), (-width / 2, self.top - 0.06)))))
        return one(out), one(dark)

    def culverts(self, stream):
        """The stone mouths a stream goes in and out by, at the foot of the bank: two sides, a lintel and a dark throat behind.
        Returns ([stone], [the dark behind], the ground they take out of the bank, how far the water runs in)."""
        out, dark, cuts, water = [], [], [], []
        for hit in polygons(stream.intersection(self.lawn.boundary.buffer(0.4))):
            at = self.lawn.boundary.interpolate(self.lawn.boundary.project(hit.centroid))
            on = self.area.exterior.interpolate(self.area.exterior.project(at))
            t = at.distance(on)
            ux, uy = (on.x - at.x) / t, (on.y - at.y) / t   # into the bank
            half = max(0.7, min(1.6, stream.intersection(LineString([(at.x - uy * 6, at.y + ux * 6), (at.x + uy * 6, at.y - ux * 6)])).length / 2))
            deep = min(self.run * 0.9, t - 0.3)
            strip = lambda a, b, lo, hi: Polygon([(at.x + ux * f - uy * s, at.y + uy * f + ux * s) for f, s in ((lo, a), (lo, b), (hi, b), (hi, a))])
            roof = self.top + 0.02
            for a, b in ((-half - 0.3, -half), (half, half + 0.3)):
                out += slab(strip(a, b, -0.15, deep), self.floor - 0.3, roof)
            out += slab(strip(-half, half, -0.15, deep), roof - 0.16, roof)
            dark += slab(strip(-half, half, deep - 0.1, deep), self.floor - 0.3, roof - 0.16)
            water.append(strip(-half, half, -0.2, deep))
            cuts.append(strip(-half - 0.3, half + 0.3, -0.15, deep))
        return out, dark, cuts, water

    def ramps(self, clear, count=2):
        """Stone ramps down to the lawn, each a wedge from the edge's inner side: placed far apart, clear of trees and water."""
        down = self.top - self.floor
        run = RAMP_RUN * down
        ring = max(polygons(self.inner), key=lambda q: q.area).exterior
        spots, within = [], self.inner.buffer(0.3)
        shapely.prepare(clear)
        shapely.prepare(within)
        for k in range(int(ring.length // 2.0)):
            p, q = ring.interpolate(k * 2.0), ring.interpolate(k * 2.0 + 0.2)
            tx, ty = q.x - p.x, q.y - p.y
            t = math.hypot(tx, ty) or 1
            for sign in (-1, 1):
                for turn in (90, 60, 120, 40, 140):   # straight in, or slanting down the bank
                    a = math.radians(turn) * sign
                    dx, dy = (tx * math.cos(a) - ty * math.sin(a)) / t, (tx * math.sin(a) + ty * math.cos(a)) / t
                    line = LineString([(p.x, p.y), (p.x + dx * run, p.y + dy * run)])
                    foot = line.buffer(RAMP_WIDE / 2, cap_style="flat")
                    if within.contains(foot) and not clear.intersects(foot):
                        spots.append((k * 2.0, line, foot))
                        break
        out = []
        while spots and len(out) < count:
            far = lambda s: min((min(abs(s[0] - o[0]), ring.length - abs(s[0] - o[0])) for o in out), default=0)
            best = max(spots, key=far) if out else spots[0]
            if out and far(best) < 0.2 * ring.length:
                break
            out.append(best)
        made = []
        for _, line, foot in out:
            (x0, y0), (x1, y1) = line.coords
            ux, uy = (x1 - x0) / run, (y1 - y0) / run
            wedge = (cq.Workplane(cq.Plane(origin=(x0, y0, 0), xDir=(ux, uy, 0), normal=(uy, -ux, 0)))
                     .polyline([(-0.3, self.top + 0.01), (0, self.top + 0.01), (run, self.floor + 0.01), (run, self.floor - 0.1), (-0.3, self.floor - 0.1)]).close().extrude(RAMP_WIDE / 2, both=True))
            made.append((wedge, foot))
        return made

    def piers(self, line, width):
        """What holds a level path up across the lawn: two rows of short stone piers."""
        inside = line.intersection(self.inner)
        out = []
        for part in getattr(inside, "geoms", [inside]):
            if part.is_empty or part.length < 2:
                continue
            for k in range(int(part.length // PIER_EVERY_M) + 1):
                p = part.interpolate(min(part.length, (k + 0.5) * PIER_EVERY_M))
                q = part.interpolate(min(part.length, (k + 0.5) * PIER_EVERY_M + 0.1))
                tx, ty = q.x - p.x, q.y - p.y
                t = math.hypot(tx, ty)
                if t < 1e-6:
                    continue
                out += slab(LineString([(p.x - ty / t * width * 0.42, p.y + tx / t * width * 0.42), (p.x + ty / t * width * 0.42, p.y - tx / t * width * 0.42)]).buffer(0.2, cap_style="flat"),
                            self.floor - 0.4, 0.0)
        return one(out)
