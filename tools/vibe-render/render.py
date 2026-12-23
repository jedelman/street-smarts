#!/usr/bin/env python3
"""Extrude a street-smarts Neighborhood JSON into real 3D solids (via
cadquery/OpenCascade -- the same B-rep kernel FreeCAD is built on; FreeCAD
itself isn't installable in this environment) and render floor-plan and
isometric views, plus a `.glb` for interactive viewing. Still a gut check
on scale and density, not a finished architectural rendering.

Window/door openings (`opening_records`/`opening_placement`, driven by
`p221_natural_doors_and_windows`'s real pattern-derived placement) are
FLAT DECALS now for the isometric PNG, not a real OpenCascade boolean cut
-- a real, measured architecture change, not a cosmetic one. The original
version cut a deep box out of each building's solid mass per opening
(`punch_openings`, removed); measured directly on the real
`clean_baseline` scenario, that boolean work was 61.93s of a 103.9s total
render (~60%) -- by a wide margin the single most expensive thing this
file did, for detail that only ever reached the flat isometric PNG anyway
(the GLB always had to throw punched solids away and fall back to plain
massing to stay under Cloudflare Workers' 25 MiB per-asset limit: 145,344
triangles / ~25.4 MiB punched vs 956 triangles / 0.17 MiB unpunched, on
the same 24 buildings). Replacing the cut with a thin, separately-colored
QUAD (window/courtyard-window/door, matching
`render_largest_building_floors`'s own 2D convention), drawn with plain
numpy/matplotlib rather than a cadquery/OCC solid, removes the boolean
entirely and collapses the isometric path's triangle count to roughly the
unpunched number.

The GLB stays exactly what it was before this change -- plain massing, no
window/door detail -- on purpose, not by oversight: giving it the SAME
decal detail was tried and measured (see `export_glb`'s own docstring),
and even a thin box per opening, merged into one compound per color to
rule out per-node overhead, still produced a ~28.5 MiB file (over budget
again) at this fixture's real 7,765-opening count. Real per-opening 3D
geometry is too much data for a 25 MiB budget regardless of how it's
packaged; a flat quad is only free because the isometric path never turns
it into a cadquery mesh at all. What's still NOT here: real wall
thickness on the exterior walls (a decal sits proud of a zero-thickness
wall, not in a real reveal).

Roof forms exist now for real, for the P117 Sheltering Roof / P162 North
Face slice specifically: `roof_cap_solid` builds a real triangular-wedge
shed roof over each building with a real `Building.roof` (a plain
EXTRUSION of a 2D triangular cross-section, not a boolean -- see its own
docstring for why that's the cheap primitive here, the mirror image of
the openings lesson above). Measured directly on the real `clean_baseline`
scenario: +0.18s of build_scene's own ~1.0s (real, bounded, not
per-opening-scaled), total render time 3.8s -> 4.6s, `.glb` size
694,724 -> 795,004 bytes -- still far under the 25 MiB budget. P116
Cascade of Roofs' own real per-wing cascade, P118 Roof Garden, and P119
Arcades/P166 Gallery Surround's own canopy geometry are NOT built here --
see `p117_sheltering_roof.rs`'s own module doc for why those stay
deferred, real gaps.

Massing is still, by default, one footprint swept straight up by one
height per building -- a real EXTRUSION, not per-floor VOLUMES. The one
exception is P124 Activity Pockets: `build_scene`'s own per-building
cutback step (see its comment there and `find_pocket_refill`'s own
docstring) cuts the bump's own footprint back out above ground level so
a pocket reads as a ground-floor nook projecting from the building, not
a floor-to-roof bay window -- a targeted fix for one real feature, not a
general per-floor footprint model.

Interior rooms are a separate, 2D concern: `render_floor_plan` draws each
building's `interior_cells` polygons directly (`p127_intimacy_gradient` /
`p129_common_areas_at_the_heart` / `p131_the_flow_through_rooms`'s cell
graph) as plain line art, with a door-width gap wherever two cells
connect -- see that function's own module doc for why this isn't built
into the 3D solid (a first attempt unioning wall slabs into the extruded
mass turned out to be geometrically inert: the mass has no room voids to
divide). Ground floor only, since no staircase pattern exists yet to reach
an upper one.

Also exports a single `.glb` (binary glTF) per scenario, colored the same
as the isometric render's building massing (no window/door decals -- see
above) -- drop it into any standard glTF viewer (web three.js/
`<model-viewer>`, Blender, VS Code's 3D preview, an online glTF viewer)
directly, without re-running this pipeline just to look at the model
again.

Input is the JSON a pattern pipeline run produces -- see
`crates/street-smarts-patterns/examples/dump_pipeline.rs`, or
`scripts/vibe-render.sh` for the end-to-end orchestration (Rust dump ->
this script) across both baseline scenarios.
"""
import json
import math
import struct
import sys
import time
import warnings

import cadquery as cq
import matplotlib.colors as mcolors
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
from mpl_toolkits.mplot3d.art3d import Poly3DCollection
import numpy as np
from shapely.geometry import LineString as ShapelyLine, Point as ShapelyPoint, Polygon as ShapelyPolygon
from shapely.ops import unary_union

import greens
import pack_glb
import rain

M_PER_DEG_LAT = 110_540.0
M_PER_DEG_LNG = 111_320.0

DEFAULT_BUILDING_HEIGHT_M = 9.0  # ~3 stories, for pads P107 didn't shape
STREET_THICKNESS_M = 0.3
PLAZA_THICKNESS_M = 0.15
TRACK_BED_HALF_M = 1.7  # P34's track bed: grass between and beside the rails ("green track")
RAIL_GAUGE_M = 1.435  # standard gauge, as the Tide's
PLATFORM_HEIGHT_M = 0.35  # a low-floor light rail platform (plausible, not HRT's figure)
CANOPY_HEIGHT_M = 3.4
MEADOW_TOP_M = -0.02  # P172's meadow lies just below grade: it is the ground
MEADOW_THICKNESS_M = 0.08  # everything else stands on, and shows only where nothing does
# P64's wetland sits on the meadow: the marsh at grade, open water a little
# above it (so neither fights the meadow for the same depth), all under the
# streets (0.3 m) a stream passes beneath.
GROUND_TOP_M = {"meadow": MEADOW_TOP_M, "marsh": 0.0, "pond": 0.03, "stream": 0.03, "boardwalk": 0.45}
# P64's boardwalks stand on the marsh and the shallows: a deck that reaches the ground, not a slab in the air.
GROUND_THICKNESS_M = {"boardwalk": 0.47}
DOOR_KINDS = ("door", "shop_door")  # a building's own door, and a P87 shop's (OpeningKind::ShopDoor)
FLOOR_TO_FLOOR_M = 3.5  # must match p221_natural_doors_and_windows's own default
OPENING_DECAL_OFFSET_M = 0.03  # how far a window/door decal sits proud of
# the wall's own outward face -- enough to avoid z-fighting the wall's own
# coplanar surface at render/tessellation precision, small enough to still
# read as flush, not a separate floating panel. See opening_placement's
# own docstring for why this replaced a real OpenCascade boolean cut, and
# export_glb's own docstring for why this decal is isometric-PNG-only (a
# numpy quad, no cadquery/OCC solid involved) -- real per-opening 3D
# geometry, even just a thin box, is too much data for the GLB's 25 MiB
# budget at this fixture's real opening density (measured: 7,765 openings
# -> ~28.5 MiB either way).
OPENING_PUNCH_DEPTH_M = 3.0  # generous -- pierces any real wall thickness
# this massing model doesn't carve as an actual cavity (P197's own
# wall_thickness_m is a uniform SCALAR, not real carved geometry -- see
# its own module doc). Only used by `punch_openings`, the opt-in real-
# boolean path gated behind `build_scene`'s own `punch_real_openings`
# (see its docstring for why a real cluster-scale scenario can afford
# what the whole-site scenario measurably can't).
INTERIOR_DOOR_WIDTH_M = 0.9  # floor-plan door-gap width, drawn in-plane -- no wall thickness/height in a 2D plan
INTERIOR_WALL_MIN_LENGTH_M = 1.2  # shorter than this + a door gap leaves no real wall -- skip it
DEFAULT_CONTEXT_HEIGHT_M = 6.0  # ~2 stories, for context buildings Overture has no height for
CONTEXT_MIN_AREA_M2 = 8.0  # drop slivers/artifacts smaller than a garden shed
POCKET_MATCH_EPS_M = 0.05  # vertex-join tolerance for find_pocket_refill --
# generous vs float noise from two independent local->lnglat conversions of
# the SAME Rust f64s (the join is exact in principle, see that function's
# own docstring), tiny vs any real building dimension.
ACTIVITY_MARKER_RADIUS_M = 0.6  # a small post, not a building -- real
# ActivityNode data has a point location and a kind, nothing else
# geometric (no footprint, no height); this is a rendering-layer choice
# of HOW to show a point, not a value read from the pipeline.
ACTIVITY_MARKER_HEIGHT_M = 2.5
ACTIVITY_GLOW_RADIUS_M = 2.2  # a soft ground-level "puddle of light" around
# a real ActivityNode marker -- wider than the marker's own real
# ACTIVITY_MARKER_RADIUS_M footprint (a post isn't a light source, but a
# real place with real human activity reads as one at this render's
# scale), tight enough on a real fixture's own node spacing not to
# visually merge two distinct nearby nodes into one blob.
ACTIVITY_GLOW_HEIGHT_M = 0.05  # a near-flat disc at grade, not a second
# post -- the glow is a ground-plane halo, not more marker geometry.

# Window/door colors -- defined here (not just down by render_largest_building_floors,
# where they originated) so build_scene's own opening-decal path and the 2D
# floor-plan path share the SAME real colors instead of two independently
# maintained hex literals drifting apart.
WINDOW_COLOR = "#4f7d96"
COURTYARD_WINDOW_COLOR = "#7bafc4"
DOOR_COLOR = "#b8602a"


def project(lng, lat, origin_lng, origin_lat):
    x = (lng - origin_lng) * M_PER_DEG_LNG * math.cos(math.radians(origin_lat))
    y = (lat - origin_lat) * M_PER_DEG_LAT
    return x, y


def ring_to_xy(ring, origin_lng, origin_lat):
    pts = [project(p["lng"], p["lat"], origin_lng, origin_lat) for p in ring]
    # Drop duplicate closing point if present.
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


ROOF_CAP_SEAT_M = 0.15  # how far a shed cap reaches down into the wall top, so its
# low (north) edge has some thickness instead of a zero-height sliver face.


def roof_cap_solid(outer_ring, eave_height_m, ridge_height_m, origin_lng, origin_lat, holes=()):
    """A shed-roof cap for `p117_sheltering_roof`'s own `RoofForm`
    (`crates/street-smarts-core/src/nir.rs`) -- always `slope_azimuth_deg
    == 0.0` (true north) today, so this only ever builds a north-low,
    south-high slope.

    Follows the footprint's own outline exactly. The slope is one plane
    (ridge at the footprint's south edge, eave at its north edge, the same
    plane the old bounding-box wedge used), so the top face of any
    footprint, convex or not, is a planar polygon: a ruled loft from the
    footprint at the eave to the same footprint lifted onto that plane is
    an exact cap, no boolean needed.

    Until 2026-11-25 this capped the footprint's bounding box instead, on
    the belief that a non-rectangular outline needed a non-planar surface.
    It doesn't, and the bounding boxes lidded courtyards and the squares
    between wings: 29 of `clean_baseline`'s 112 open spaces and 25 of its
    87 markers sat under a roof. Holes (a whole-building roof over a
    courtyard; P116's segments never have any) are cut out with one
    boolean each, the only boolean here. `None` if the footprint or the
    eave-to-ridge rise is degenerate.
    """
    pts = ring_to_xy(outer_ring, origin_lng, origin_lat)
    if len(pts) < 3:
        return None
    ys = [p[1] for p in pts]
    y_min, y_max = min(ys), max(ys)  # true north = +y; y_min = south (ridge), y_max = north (eave)
    if y_max - y_min < 1e-6 or ridge_height_m <= eave_height_m:
        return None
    rise = ridge_height_m - eave_height_m
    try:
        bottom = cq.Wire.makePolygon([cq.Vector(x, y, eave_height_m - ROOF_CAP_SEAT_M) for x, y in pts], close=True)
        top = cq.Wire.makePolygon(
            [cq.Vector(x, y, ridge_height_m - rise * (y - y_min) / (y_max - y_min)) for x, y in pts], close=True
        )
        cap = cq.Workplane("XY").newObject([cq.Solid.makeLoft([bottom, top], ruled=True)])
        for hole in holes:
            void = extrude_polygon(hole, [], rise + 2 * ROOF_CAP_SEAT_M, origin_lng, origin_lat)
            if void is not None:
                cap = cap.cut(void.translate((0, 0, eave_height_m - 1.5 * ROOF_CAP_SEAT_M)))
        return cap
    except Exception as e:
        print(f"  ! skipped a roof cap (loft failed: {e})", file=sys.stderr)
        return None


FLAT_ROOF_CAP_THICKNESS_M = 0.2  # a plausible real slab depth for a flat,
# occupiable roof (P118 Roof Garden) -- same "plausible, honestly labeled,
# not a cited figure" category as FLOOR_PLATE_THICKNESS_M below.


def flat_roof_cap_solid(outer_ring, height_m, origin_lng, origin_lat, holes=()):
    """A flat roof cap for P118 Roof Garden's own occupiable `RoofForm`
    (`RoofShape.Flat`, `ridge_height_m == eave_height_m` by `p118_roof_
    garden`'s own construction). `roof_cap_solid` above needs a real rise;
    this is the footprint itself (holes and all) extruded into a slab at
    `height_m`. Like `roof_cap_solid`, it capped the bounding box until
    2026-11-25. `None` if the footprint is degenerate."""
    solid = extrude_polygon(outer_ring, list(holes), FLAT_ROOF_CAP_THICKNESS_M, origin_lng, origin_lat)
    return solid.translate((0, 0, height_m)) if solid is not None else None


# The cornice along the top of a flat-roofed house in a row (local pattern G3).
# Its size is ours: Ghent's are real, but nobody has measured them.
CORNICE_OUT_M = 0.4
CORNICE_BELOW_M = 0.45
CORNICE_ABOVE_M = 0.3


def cornice_solid(building, height_m, origin_lng, origin_lat):
    """One box along the top of each street-side wall of a house in a row, or
    `None`. It stands a little above the roof, so from the street the roof is a
    line. Walls shared with a neighbor or facing the court get none."""
    row = building.get("row") or {}
    ring = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    sign = 1.0 if polygon_signed_area2_m2(ring) >= 0 else -1.0
    other = set(row.get("party_walls") or []) | set(row.get("court_walls") or [])
    boxes = []
    for i, ((ax, ay), (bx, by)) in enumerate(zip(ring, ring[1:])):
        length = math.hypot(bx - ax, by - ay)
        if i in other or length < 0.5:
            continue
        nx, ny = (by - ay) / length * sign, -(bx - ax) / length * sign
        inner = 0.15  # overlaps the wall, so no seam shows
        cx = (ax + bx) / 2 + nx * (CORNICE_OUT_M - inner) / 2
        cy = (ay + by) / 2 + ny * (CORNICE_OUT_M - inner) / 2
        boxes.append(
            cq.Workplane("XY").box(length, CORNICE_OUT_M + inner, CORNICE_BELOW_M + CORNICE_ABOVE_M)
            .rotate((0, 0, 0), (0, 0, 1), math.degrees(math.atan2(by - ay, bx - ax)))
            .translate((cx, cy, height_m + (CORNICE_ABOVE_M - CORNICE_BELOW_M) / 2)).val())
    return cq.Workplane(obj=cq.Compound.makeCompound(boxes)) if boxes else None


INTERIOR_WALL_HEIGHT_M = 2.7  # a plausible real interior ceiling height --
# NOT Alexander's own literal figure (p127_intimacy_gradient's own cells
# carry no height data at all), deliberately well under FLOOR_TO_FLOOR_M
# (3.5m) so a partition wall reads as an interior wall, not a second
# full-height exterior wall -- same "plausible, honestly labeled, not a
# cited number" category as p95_building_complex's own pad_inset_m.
MIN_INTERIOR_WALL_THICKNESS_M = 0.12  # only used as a fallback -- see
# interior_wall_thickness_for's own docstring for the real, preferred path.
FLOOR_PLATE_THICKNESS_M = 0.2  # a plausible real floor/ceiling slab depth
# (thin, no waffle/beam detail modeled) -- same "plausible, honestly
# labeled" category as the constants above, not a cited figure.


def interior_wall_thickness_for(building):
    """Real interior partition thickness for one building -- half its own
    real P197 `wall_thickness_m` (a plausible architectural convention: an
    interior partition doesn't carry the insulation/weatherproofing layers
    a full exterior wall assembly does, so roughly half that assembly's
    depth is a reasonable real figure -- p197_thick_walls' own module doc
    already says the same thing about ITS number: a plausible construction
    figure, not Alexander's own cited dimension either way). Falls back to
    `MIN_INTERIOR_WALL_THICKNESS_M` only when `p197_thick_walls` never ran
    on this real building (`wall_thickness_m` is `None`) -- real per-
    building data always wins when it exists.
    """
    wt = building.get("wall_thickness_m")
    if wt:
        return max(MIN_INTERIOR_WALL_THICKNESS_M, wt * 0.5)
    return MIN_INTERIOR_WALL_THICKNESS_M


def interior_partition_solids(cell_ring_xy, wall_height_m=INTERIOR_WALL_HEIGHT_M,
                               wall_thickness_m=MIN_INTERIOR_WALL_THICKNESS_M, z_offset_m=0.0):
    """Real, additive thin wall slabs along ONE `InteriorCell`'s own real
    polygon boundary (`p127_intimacy_gradient`'s own real depth-ordered
    partition) -- one real EXTRUSION per edge, no boolean, the same
    additive technique already used for the roof cap and (in the Rust
    generator itself) P124's bump.

    `InteriorCell.floor` is hard-coded 0 everywhere in this schema (see
    its own doc comment) -- there's no real per-floor room program to
    read, only this one real ground-floor layout. `z_offset_m` is how
    `build_scene` repeats this SAME real layout at every real floor level
    of the building it belongs to (see `build_scene`'s own docstring for
    why that's the honest treatment of a real gap, not fabrication): a
    non-zero value here doesn't mean a different real floor plan exists at
    that height, just that this call is placing the one real layout there.

    Adjacent cells sharing a real boundary edge each draw their own wall
    there -- a real, honest double-wall simplification for a first slice,
    not a hidden approximation: deduplicating shared edges would need a
    real adjacency reconciliation (`InteriorCell.connects_to` says WHICH
    cells are adjacent, not which specific edge they share), a separate,
    larger lift not attempted here.
    """
    solids = []
    n = len(cell_ring_xy)
    for i in range(n):
        ax, ay = cell_ring_xy[i]
        bx, by = cell_ring_xy[(i + 1) % n]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        nx, ny = -dy / length, dx / length  # unit perpendicular to the edge
        hw = wall_thickness_m / 2
        quad = [
            (ax + nx * hw, ay + ny * hw), (bx + nx * hw, by + ny * hw),
            (bx - nx * hw, by - ny * hw), (ax - nx * hw, ay - ny * hw),
        ]
        try:
            solid = cq.Workplane("XY").polyline(quad).close().extrude(wall_height_m)
            if z_offset_m:
                solid = solid.translate((0, 0, z_offset_m))
            solids.append(solid)
        except Exception as e:
            print(f"  ! skipped an interior wall segment (extrude failed: {e})", file=sys.stderr)
    return solids


def footprint_slab_solid(outer_xy, holes_xy, thickness_m, z_offset_m=0.0):
    """A thin horizontal slab across one real footprint (already local XY
    meters) -- the same multi-wire-on-one-workplane hole technique
    `extrude_polygon` uses, just taking XY directly since every caller
    here already has it computed. Used for `include_interior_walls`'s real
    per-floor floor plates -- see `build_scene`'s own docstring for why
    those exist. Reuses the building's own real OUTER ring for every
    floor's plate -- this schema has no per-floor footprint field either
    (the same real gap `roof_cap_solid`'s own docstring notes at the
    roof), so a real footprint that doesn't change floor to floor is the
    honest, not fabricated, choice."""
    if len(outer_xy) < 3:
        return None
    wp = cq.Workplane("XY").polyline(outer_xy).close()
    for hole_xy in holes_xy:
        if len(hole_xy) >= 3:
            wp = wp.polyline(hole_xy).close()
    try:
        solid = wp.extrude(thickness_m)
        if z_offset_m:
            solid = solid.translate((0, 0, z_offset_m))
        return solid
    except Exception as e:
        print(f"  ! skipped a floor plate (extrude failed: {e})", file=sys.stderr)
        return None


def load(path):
    with open(path) as f:
        return json.load(f)


def site_parcels(nbhd):
    """Only parcels descended from our pipeline (BLOCK_/P95_ specs) --
    excludes the surrounding neighborhood context the baseline fixture
    ships with, which would otherwise swamp the render."""
    return [p for p in nbhd["parcels"] if (p.get("spec") or "").startswith(("BLOCK_", "P95_"))]


def extrude_polygon(outer_ring, holes, height, origin_lng, origin_lat):
    pts = ring_to_xy(outer_ring, origin_lng, origin_lat)
    if len(pts) < 3:
        return None
    wp = cq.Workplane("XY").polyline(pts).close()
    for hole in holes:
        hpts = ring_to_xy(hole, origin_lng, origin_lat)
        if len(hpts) >= 3:
            wp = wp.polyline(hpts).close()  # additional wire on same workplane -- treated as a hole/face by extrude when nested
    try:
        solid = wp.extrude(height)
        return solid
    except Exception as e:
        print(f"  ! skipped a polygon (extrude failed: {e})", file=sys.stderr)
        return None


def lawn_without_water(part, water):
    """A park's ground with P64's ponds, marsh and streams cut out of it: a park
    slab is drawn above the ground cover, so it would hide them. Returns parts
    ({"outer", "holes"}, lng/lat rings) for `extrude_polygon`; the park as it
    was if no water reaches it."""
    ring = lambda r: [(p["lng"], p["lat"]) for p in r]
    park = ShapelyPolygon(ring(part["outer"]), [ring(h) for h in part.get("holes", [])]).buffer(0)
    wet = [w for w in water if w.intersects(park)]
    if not wet:
        return [part]
    left = park.difference(unary_union(wet))
    back = lambda r: [{"lng": x, "lat": y} for x, y in r.coords]
    pieces = [g for g in getattr(left, "geoms", [left]) if g.geom_type == "Polygon" and g.area > park.area * 1e-3]
    return [{"outer": back(g.exterior), "holes": [back(h) for h in g.interiors]} for g in pieces]


def sunken_greens(nbhd, origin_lng, origin_lat):
    """Eastside's long greens, sunk to hold rain (greens.py), as deep as rain.py works out from the surveyed ground, with
    its channels coming in. {} for any other plan: there's no surveyed ground to work from."""
    parks = [o for o in nbhd.get("open_space", []) if o.get("kind") == "park"]
    if not parks or not parks[0]["id"].startswith("MILITARY_CIRCLE_ASSEMBLED"):
        return {}
    area = lambda ring: ShapelyPolygon(ring_to_xy(ring, origin_lng, origin_lat)).buffer(0)
    below, mouths = rain.greens_for(nbhd)
    lawns = {o["id"]: area(o["polygon"]["outer"]) for o in parks if o["id"] in below}
    all_lawn = unary_union(list(lawns.values()))
    cover = lambda *kinds: unary_union([area(g["polygon"]["outer"]) for g in nbhd.get("ground_cover", []) if g.get("kind") in kinds])
    lines = {s["id"]: (ShapelyLine([project(p["lng"], p["lat"], origin_lng, origin_lat) for p in s["centerline"]]), s.get("row_width_m") or 4.0)
             for s in nbhd.get("streets", []) if len(s.get("centerline", [])) > 1}
    # A narrow path that goes right across a green stays level, on a bridge; any other paving that reaches in is taken off the green's edge.
    over = {k: v for k, v in lines.items() if v[1] <= 4.0 and v[0].intersection(all_lawn).length > 20}
    paved = unary_union([line.buffer(w / 2, cap_style="flat") for k, (line, w) in lines.items() if k not in over]
                        + [area(g["polygon"]["outer"]) for g in nbhd.get("ground_cover", []) if g.get("kind") == "paving" and g["id"].removesuffix("_floor") not in over])
    street = unary_union([line.buffer(w / 2, cap_style="flat") for k, (line, w) in lines.items() if k not in over])
    bridges = unary_union([line.buffer(w / 2 + 0.3, cap_style="flat") for line, w in over.values()])
    streams, wet, walks = cover("stream"), cover("marsh", "pond", "stream"), cover("boardwalk")
    trunks = [ShapelyPoint(*project(t["location"]["lng"], t["location"]["lat"], origin_lng, origin_lat)) for t in nbhd.get("trees", [])]
    dry = unary_union([p for t in nbhd.get("transit", []) for p in (
        ShapelyLine([project(q["lng"], q["lat"], origin_lng, origin_lat) for q in t["centerline"]]).buffer(TRACK_BED_HALF_M + 0.3, cap_style="flat"),
        *(area(s["platform"]["outer"]).buffer(0.6) for s in t.get("stations", []) if s.get("platform")))])
    out = {k: greens.Green(lawn.difference(paved), below[k], STREET_THICKNESS_M, PLAZA_THICKNESS_M, dry) for k, lawn in lawns.items()}
    ins = [(*project(lng, lat, origin_lng, origin_lat), w) for lng, lat, w in mouths]
    lost = short = 0
    for g in out.values():
        g.stone, cuts = [], []
        taken = unary_union([*(t.buffer(0.55) for t in trunks if g.area.distance(t) < 10), bridges, walks])
        for x, y, w in sorted((m for m in ins if min(out.values(), key=lambda h: h.area.distance(ShapelyPoint(m[0], m[1]))) is g), key=lambda m: -m[2]):
            cut = g.channel(x, y, w, wet, taken, street)
            if cut is None:
                lost += 1
                continue
            line, before, foot = cut
            short += street.distance(ShapelyPoint(line.coords[0])) > 0.1
            stone, under = g.channel_stone(line, before, w, rain.CHANNEL_DEEP, STREET_THICKNESS_M, wet.distance(ShapelyPoint(line.coords[-1])) > 0.5)
            g.stone += [(stone, "channel")] + ([(under, "throat")] if under is not None else [])
            cuts.append(foot)
            taken = unary_union([taken, foot.buffer(0.5)])
        mouths_out, dark, holes, g.throats = g.culverts(streams)
        if mouths_out:
            g.stone += [(greens.one(mouths_out), "culvert"), (greens.one(dark), "throat")]
            cuts += holes
            taken = unary_union([taken, *holes])
        for wedge, foot in g.ramps(unary_union([taken, wet])):
            g.stone.append((wedge, "ramp"))
        for line, w in over.values():
            if line.intersects(g.area) and (piers := g.piers(line, w)) is not None:
                g.stone.append((piers, "pier"))
        grass, under = g.ground(wet, unary_union(cuts), unary_union(holes), MEADOW_THICKNESS_M)
        g.grass, g.under = greens.one(grass), greens.one(under)
    print(f"sank {len(out)} greens {min(below.values()):.2f} to {max(below.values()):.2f} m below their streets, with "
          f"{sum(k == 'channel' for g in out.values() for _, k in g.stone)} stone channels ({short} of them short of a street, {lost} with no clear way in), "
          f"{sum(k == 'ramp' for g in out.values() for _, k in g.stone)} ramps and {len(over)} bridges")
    return out


def sunken_cover(g, parts, sunk, origin_lng, origin_lat):
    """One ground-cover record where the greens are sunk: the meadow bends down under each lawn, and P64's water, marsh and
    boardwalks go down with it. Yields (solid, kind)."""
    kind = g.get("kind") or "meadow"
    top, thick = GROUND_TOP_M.get(kind, MEADOW_TOP_M), GROUND_THICKNESS_M.get(kind, MEADOW_THICKNESS_M)
    whole = unary_union([ShapelyPolygon(ring_to_xy(p["outer"], origin_lng, origin_lat), [ring_to_xy(h, origin_lng, origin_lat) for h in p.get("holes", []) if len(h) > 3]).buffer(0) for p in parts])
    level = greens.one(greens.slab(whole.difference(unary_union([q.area for q in sunk])), top - thick, top))
    if level is not None and kind != "stream":   # between the greens a stream runs under the street
        yield level, kind
    for q in sunk:
        if kind == "meadow":
            yield q.under, kind
            continue
        # Water and marsh lie on the lawn's floor, the bank standing over their edges; a boardwalk runs on into the bank.
        here = whole.intersection(q.area if kind == "boardwalk" else q.lawn)
        if kind == "stream" and not here.is_empty:
            here = unary_union([here, *(t for t in q.throats if t.intersects(here))])
        here = greens.one(greens.slab(here, top - thick + q.floor - PLAZA_THICKNESS_M, top + q.floor - PLAZA_THICKNESS_M))
        if here is not None:
            yield here, kind


def street_ground(line, width, floor, built, squares):
    """A street's ground: a ribbon `width` wide along `line` (x/y points), or its whole
    floor from wall to wall where the plan has one (P121's "paving"). Less the
    buildings, and less the public squares it runs through: a square is one floor from
    wall to wall, not a lane with a strip beside it. Returns (outer, holes) x/y rings."""
    street = ShapelyLine(line).buffer(width / 2.0, cap_style="flat", join_style="mitre", mitre_limit=2.0)
    if floor is not None:
        street = street.union(floor)
    met = [q for q in (*built, *squares) if q.intersects(street)]
    left = street.difference(unary_union(met)) if met else street
    return [(list(g.exterior.coords)[:-1], [list(h.coords)[:-1] for h in g.interiors])
            for g in getattr(left, "geoms", [left]) if g.geom_type == "Polygon" and g.area > 0.05]


def find_pocket_refill(building_outer_xy, pocket_outer_xy):
    """Join a P124 Activity Pockets `open_space` entry (`kind: "pocket"`)
    back to the real building it bumps out from -- purely from geometry
    this scene already has, no Rust schema change needed.

    `p124_activity_pockets` (crates/street-smarts-patterns) splices the
    pocket's own 4 corners directly into its parent building's outer ring
    at the bump site, and the SAME 4 points (run through the SAME
    local<->lnglat conversion, same origin) become the Pocket's own
    `open_space` polygon -- so at least 3 of the pocket's 4 vertices are,
    bit-for-bit, real vertices of the FINAL (post-bump) building ring this
    scene already has. Requiring 3+ (not just 1) is what makes this safe
    against a party-wall neighbor (P108-merged buildings can share one or
    two incidental ring vertices, never a run of 3+) -- confirmed on the
    real eastside-baseline fixture back when the generator produced real
    pockets (17/17 matched exactly one real building each, zero ambiguous
    matches); the matching logic itself is unchanged by the later
    notch-to-bump rewrite, since the splice technique is the same either
    direction.

    Returns the set of `ring_index` values (edge-start indices into
    `building_outer_xy`) for the short bump edges (the nook's own
    side/front walls) -- used both by `build_scene`'s own cutback step and
    to tell `opening_records` which edges don't exist above ground floor
    once the bump is cut back out. Empty set if `pocket_outer_xy` isn't
    this building's own pocket.
    """
    idxs = []
    for pp in pocket_outer_xy:
        for i, bp in enumerate(building_outer_xy):
            if math.hypot(pp[0] - bp[0], pp[1] - bp[1]) < POCKET_MATCH_EPS_M:
                idxs.append(i)
                break
    if len(idxs) < 3:
        return set()
    idxs_sorted = sorted(idxs)
    n = len(building_outer_xy)
    return {
        idxs_sorted[i]
        for i in range(len(idxs_sorted) - 1)
        if (idxs_sorted[i + 1] - idxs_sorted[i]) % n == 1
    }


def _point_to_segment_dist(px, py, ax, ay, bx, by):
    """Real Euclidean distance from point `(px, py)` to segment `(a, b)`
    (already local meters) -- standard clamped-projection formula, used by
    `_min_dist_point_to_ring` to find a real InteriorCell's own exterior-
    facing edge without requiring exact vertex coincidence."""
    dx, dy = bx - ax, by - ay
    length2 = dx * dx + dy * dy
    if length2 < 1e-12:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy)


def _min_dist_point_to_ring(px, py, ring_xy):
    """Real minimum distance from `(px, py)` to any edge of `ring_xy`
    (already local meters, closed implicitly like every other ring in
    this file)."""
    n = len(ring_xy)
    return min(
        _point_to_segment_dist(px, py, ring_xy[i][0], ring_xy[i][1], ring_xy[(i + 1) % n][0], ring_xy[(i + 1) % n][1])
        for i in range(n)
    )


def _ray_exit_distance(cx, cy, dirx, diry, ring_xy, max_dist=60.0):
    """Real distance from `(cx, cy)` to where a ray in direction `(dirx,
    diry)` (unit vector) first exits the closed polygon `ring_xy` --
    standard ray/segment intersection against every real edge, smallest
    positive `t` wins. `max_dist` if the ray never exits within that
    range (degenerate ring). Used by `_best_interior_view_direction` to
    find how much real open room space lies in a given direction."""
    best = max_dist
    n = len(ring_xy)
    for i in range(n):
        ax, ay = ring_xy[i]
        bx, by = ring_xy[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        denom = dirx * ey - diry * ex
        if abs(denom) < 1e-9:
            continue
        t = ((ax - cx) * ey - (ay - cy) * ex) / denom
        s = ((ax - cx) * diry - (ay - cy) * dirx) / denom
        if t > 1e-6 and 0.0 <= s <= 1.0:
            best = min(best, t)
    return best


def _best_interior_view_direction(cx, cy, cell_xy, outward_xy, window_dirs=(), n_samples=24):
    """The real direction from a room's own centroid `(cx, cy)` that gives
    an "inside looking out" camera the most legible composition -- swept
    over `n_samples` directions around the compass, scored by how much
    real open room space (`_ray_exit_distance`, against the room's OWN
    real polygon) lies that way, biased toward directions that also point
    somewhat toward the room's own real exterior wall (`outward_xy`, from
    `interior_view_candidates`'s own edge-normal calculation).

    Exists because the raw wall normal alone produced a bad shot on the
    real fixture: an InteriorCell's own real depth band can be shallow
    (confirmed: as little as ~5m) relative to how far a camera needs to
    pull back to read as "inside a room" rather than "pressed against a
    wall" -- facing that normal directly put the camera behind or inside
    the real exterior wall solid. The room's own real LONG axis (an
    elongated p127_intimacy_gradient band, common along a building's
    public-facing side) has real open depth a camera can actually sit
    inside; empirically confirmed (real screenshots, not assumed) to read
    as a legible interior corridor/room shot where the raw wall-normal
    direction read as a flat close-up of a single wall face. The
    `outward_xy` bias keeps the choice from swinging a full 180 degrees
    into a direction that faces away from any real window entirely.

    `window_dirs`: real unit directions (from this same centroid) toward
    each real `p221_natural_doors_and_windows` window opening on this
    room's own exterior wall (`interior_view_candidates`'s own
    computation, via the SAME `opening_placement` numbers `punch_openings`
    uses) -- a direction that points close to an ACTUAL real window gets
    a real multiplicative bonus (up to 2x at a perfect match), so the
    camera favors a real window over merely-open room space with no
    window in it. Doors are deliberately excluded by the caller: a "look
    out" shot aimed at a door doesn't show the outside the way a window
    does.

    Returns `(direction_xy, ray_distance_m)` -- the real open-space depth
    in the chosen direction, so a caller can size a camera radius that
    stays inside that real room instead of pulling back into whatever's
    beyond it.
    """
    best_dir, best_dist, best_score = outward_xy, 0.0, -1.0
    for i in range(n_samples):
        angle = 2 * math.pi * i / n_samples
        dirx, diry = math.cos(angle), math.sin(angle)
        dist = _ray_exit_distance(cx, cy, dirx, diry, cell_xy)
        alignment = dirx * outward_xy[0] + diry * outward_xy[1]
        window_alignment = max(
            (dirx * wx + diry * wy for wx, wy in window_dirs), default=0.0
        )
        score = dist * (0.5 + 0.5 * max(0.0, alignment)) * (1.0 + max(0.0, window_alignment))
        if score > best_score:
            best_score = score
            best_dir = (dirx, diry)
            best_dist = dist
    return best_dir, best_dist


def polygon_signed_area2_m2(ring_xy):
    """Signed shoelace sum (twice the real area) of a ring already in
    local meters -- positive iff `ring_xy` winds counter-clockwise. Used
    only to derive a ring's own real outward-normal direction generically
    (`opening_placement`'s own docstring) -- this file doesn't itself
    enforce one winding convention for a hole ring vs its building's own
    outer ring, so deriving it per-ring from the real data beats assuming
    one."""
    n = len(ring_xy)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        x1, y1 = ring_xy[i]
        x2, y2 = ring_xy[(i + 1) % n]
        total += x1 * y2 - x2 * y1
    return total


SHOP_MAX_M = 12.5  # the longest single storefront run, after the Ghent Streets explorer's own cap
SHOP_MIN_M = 3.0  # shorter than this and a door's share of a wall isn't a shop front
HOUSE_DOOR_CLEAR_M = 0.6  # wall left either side of a row house's own door before a shop front starts
MIN_WINDOW_M = 0.6  # a window cut back to less than this isn't drawn (P87's own figure)
WINDOW_CLEAR_M = 0.15  # wall between a shop front and the window beside it
SHOP_END_MARGIN_M = 0.35  # a storefront stops this short of a wall's corner (the explorer's margin)
FRONTAGE_PROBE_M = (1.5, 3.0, 4.5, 6.0, 8.0, 10.0, 12.0)  # how far out a wall looks for a street or square


def _in_ring(x, y, ring):
    inside = False
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def frontage_detail(nbhd, origin_lng, origin_lat):
    """The walk's street-level detail, as data: every wall that carries an
    opening, every opening on it (all floors), and the shop fronts.

    A wall is *public* when, looking straight out from its middle, a street's
    right-of-way or a square comes within 12 m before another building does.
    A *shop front* is a public outer wall's share around one of its
    ground-floor doors: half way to the next door each side, at most
    `SHOP_MAX_M` (12.5 m, the Ghent Streets explorer's cap on a storefront
    run), at least `SHOP_MIN_M`. So where shops open is the pipeline's
    (P221 places doors, P110 moves the main entrance to the street side,
    P100 adds doors on pedestrian streets, and P87 Individually Owned Shops
    divides the rest into small shops with doors of their own); what kind of shop each is, and
    how it's painted, is the walk's own seeded choice, not data.

    A house in a row (`row`, local pattern G1) changes two things. Its walls on
    the court it shares count as court walls, the way a courtyard building's
    hole does. And its own front door is the way in to the homes and
    workrooms above, never a shop: the shops either side of it stop
    `HOUSE_DOOR_CLEAR_M` short of it.

    Returns {"walls": [...], "openings": [...], "shops": [...], "doors": {...}},
    local metres (x east, y north, z up); pack_glb.add_detail writes it into the
    GLB. `doors` is each house's own door color, where a pattern gave it one.
    """
    def ring_xy(r):
        return ring_to_xy(r, origin_lng, origin_lat)

    def with_bbox(ring):
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return ring, (min(xs), min(ys), max(xs), max(ys))

    footprints = []
    for b in nbhd.get("buildings", []):
        holes = [ring_xy(h) for h in b["polygon"].get("holes") or []]
        footprints.append((with_bbox(ring_xy(b["polygon"]["outer"])), holes))
    squares = [with_bbox(ring_xy(o["polygon"]["outer"])) for o in nbhd.get("open_space", [])
               if o.get("kind") in ("plaza", "common", "pocket", "park") and len(o["polygon"]["outer"]) >= 4]
    squares += [with_bbox(ring_xy(g["polygon"]["outer"])) for g in nbhd.get("ground_cover", []) if g.get("kind") == "paving"]
    streets = []
    for st in nbhd.get("streets", []):
        pts = [project(p["lng"], p["lat"], origin_lng, origin_lat) for p in st.get("centerline", [])]
        if len(pts) >= 2:
            streets.append((pts, (st.get("row_width_m") or 4.0) / 2.0))

    def inside(pt, ringbox):
        ring, (x0, y0, x1, y1) = ringbox
        return x0 <= pt[0] <= x1 and y0 <= pt[1] <= y1 and _in_ring(pt[0], pt[1], ring)

    def public(mx, my, nx, ny):
        for d in FRONTAGE_PROBE_M:
            pt = (mx + nx * d, my + ny * d)
            if any(inside(pt, outer) and not any(_in_ring(pt[0], pt[1], h) for h in holes) for outer, holes in footprints):
                return False  # another building (or this one, round a corner) comes first
            if any(inside(pt, sq) for sq in squares):
                return True
            for pts, half in streets:
                if any(_seg_dist(pt[0], pt[1], *a, *b) <= half + 0.5 for a, b in zip(pts, pts[1:])):
                    return True
        return False

    walls, openings, shops = [], [], []
    for b in nbhd.get("buildings", []):
        ops = b.get("openings") or []
        if not ops:
            continue
        rings = {False: ring_xy(b["polygon"]["outer"])}
        holes = b["polygon"].get("holes") or []
        if holes:
            rings[True] = ring_xy(holes[0])
        row = b.get("row") or {}
        court_walls = set(row.get("court_walls") or [])
        wall_of = {}
        for o in sorted(ops, key=lambda o: (bool(o.get("on_hole")), o["ring_index"], o["floor"], o["t"])):
            on_hole = bool(o.get("on_hole"))
            ring = rings.get(on_hole)
            if not ring or o["ring_index"] >= len(ring):
                continue
            key = (on_hole, o["ring_index"])
            if key not in wall_of:
                i = o["ring_index"]
                (ax, ay), (bx, by) = ring[i], ring[(i + 1) % len(ring)]
                length = math.hypot(bx - ax, by - ay)
                if length < 0.5:
                    wall_of[key] = None
                    continue
                dx, dy = (bx - ax) / length, (by - ay) / length
                sign = polygon_signed_area2_m2(ring)
                nx, ny = (dy, -dx) if sign >= 0 else (-dy, dx)
                mx, my = ax + dx * length / 2, ay + dy * length / 2
                wall_of[key] = len(walls)
                court = on_hole or i in court_walls
                walls.append({"building": b["id"], "on_hole": court, "in_row": bool(row), "ring_index": i, "ax": ax, "ay": ay, "dx": dx, "dy": dy,
                              "nx": nx, "ny": ny, "length": length,
                              "public": (not court) and public(mx, my, nx, ny)})
            w = wall_of[key]
            if w is None:
                continue
            openings.append({"wall": w, "kind": o["kind"], "floor": o["floor"],
                             "along": o["t"] * walls[w]["length"],
                             "z": o["floor"] * FLOOR_TO_FLOOR_M + o["sill_height_m"],
                             "width": max(o["width_m"], 0.1),
                             "height": max(o["head_height_m"] - o["sill_height_m"], 0.1)})
    # Ground-floor canopies (P119 arcades) per wall: a shop front under one needs no awning.
    arcades = {}
    for bi, b in enumerate(nbhd.get("buildings", [])):
        for c in b.get("canopies") or []:
            if c.get("floor", 0) == 0 and not c.get("on_hole"):
                arcades.setdefault((b["id"], c["ring_index"]), []).append((c["t_start"], c["t_end"]))
    # Shop fronts: each ground-floor door on a public outer wall, with its share of the wall.
    doors_by_wall = {}
    for o in openings:
        if o["kind"] in DOOR_KINDS and o["floor"] == 0 and walls[o["wall"]]["public"]:
            doors_by_wall.setdefault(o["wall"], []).append(o)
    for w, doors in doors_by_wall.items():
        L = walls[w]["length"]
        doors.sort(key=lambda o: o["along"])
        own = [walls[w]["in_row"] and d["kind"] == "door" for d in doors]  # a house's own door: no shop

        def between(a, b):  # where the shop at door `a` stops, on the way to door `b`
            if own[b]:
                clear = doors[b]["width"] / 2 + HOUSE_DOOR_CLEAR_M
                return doors[b]["along"] - clear if b > a else doors[b]["along"] + clear
            return (doors[a]["along"] + doors[b]["along"]) / 2

        for k, door in enumerate(doors):
            if own[k]:
                continue
            lo = SHOP_END_MARGIN_M if k == 0 else between(k, k - 1)
            hi = L - SHOP_END_MARGIN_M if k == len(doors) - 1 else between(k, k + 1)
            if hi - lo > SHOP_MAX_M:  # centred on the door, as far as the wall allows
                lo = max(lo, min(door["along"] - SHOP_MAX_M / 2, hi - SHOP_MAX_M))
                hi = lo + SHOP_MAX_M
            if hi - lo < SHOP_MIN_M or not (lo + 0.6 <= door["along"] <= hi - 0.6):
                continue
            covered = sum(max(0.0, min(hi, t1 * L) - max(lo, t0 * L))
                          for t0, t1 in arcades.get((walls[w]["building"], walls[w]["ring_index"]), []))
            shops.append({"id": f"{walls[w]['building']}:{w}:{k}", "wall": w, "lo": lo, "hi": hi,
                          "door": door["along"], "door_width": door["width"], "door_height": door["height"],
                          "arcade": covered > 0.5 * (hi - lo), "p87": door["kind"] == "shop_door"})
    openings = clear_of_shops(openings, shops)
    doors = {b["id"]: b["finish"]["door"] for b in nbhd.get("buildings", []) if (b.get("finish") or {}).get("door")}
    return {"walls": walls, "openings": openings, "shops": shops, "doors": doors}


def clear_of_shops(openings, shops):
    """A window beside a shop front stops where the front starts. The walk drops
    the windows a front stands in for (the ones whose middle it covers); this
    cuts back the ones that only reach into it, to the wall they have left, and
    drops one with under `MIN_WINDOW_M` of it."""
    fronts = {}
    for s in shops:
        fronts.setdefault(s["wall"], []).append((s["lo"], s["hi"]))
    out = []
    for o in openings:
        if o["floor"] == 0 and o["kind"] == "window" and o["wall"] in fronts:
            a, b = o["along"] - o["width"] / 2, o["along"] + o["width"] / 2
            spans = fronts[o["wall"]]
            if not any(lo - 0.1 < o["along"] < hi + 0.1 for lo, hi in spans):
                for lo, hi in spans:
                    if hi <= o["along"]:
                        a = max(a, hi + WINDOW_CLEAR_M)
                    elif lo >= o["along"]:
                        b = min(b, lo - WINDOW_CLEAR_M)
                if b - a < MIN_WINDOW_M:
                    continue
                o = {**o, "along": (a + b) / 2, "width": b - a}
        out.append(o)
    return out


def opening_placement(ring_xy, ring_sign, o):
    """Real placement for one `Opening` -- edge point (`ring_index` + `t`),
    vertical position (`floor * FLOOR_TO_FLOOR_M + sill_height_m`), and
    real width/height. This used to feed a real OpenCascade boolean punch
    (a deep box, cut out of the wall solid); now it feeds a flat decal
    instead (see this file's own module doc for the real measured
    reasons) -- kept as ONE function either way, since `render_isometric`'s
    flat quad and `export_glb`'s thin decal box both need the exact same
    real numbers, just turned into different final geometry.

    Each `Opening` references a wall edge by `ring_index`/`on_hole` into
    `building["polygon"]["outer"]` or `["holes"][0]` (the SAME rings the
    Rust operator indexed, using its own per-building local projection --
    `ring_index` is just an array index and `t` a fraction of that edge's
    own length, both invariant to which nearby origin the lng/lat->meters
    projection used, so reusing this scene's shared origin here is exact,
    not approximate).

    Returns `(mx, my, z_center, angle_deg, width, height, nx, ny)` --
    `(nx, ny)` is the ring's own real OUTWARD unit normal at this edge,
    derived from `ring_sign` (`polygon_signed_area2_m2`: positive means
    CCW) so a decal offsets away from solid mass regardless of which way
    this particular ring happens to wind. `None` if the referenced edge is
    degenerate or out of range (real, not hypothetical -- the same cases
    the old boolean punch had to skip).
    """
    n = len(ring_xy)
    i = o["ring_index"]
    if n < 2 or i >= n:
        return None
    ax, ay = ring_xy[i]
    bx, by = ring_xy[(i + 1) % n]
    dx, dy = bx - ax, by - ay
    edge_len = math.hypot(dx, dy)
    if edge_len < 1e-6:
        return None
    t = o["t"]
    mx, my = ax + dx * t, ay + dy * t
    # Outward normal: for a CCW ring, the -90 deg rotation of the edge
    # direction points away from the ring's own interior (verified against
    # a CCW unit square's own bottom edge: direction (1,0) -> outward
    # (0,-1), i.e. downward, away from the square) -- +90 deg for a CW
    # ring instead, since a hole ring commonly (but not, in this file,
    # guaranteed to) wind opposite its building's own outer ring.
    nx, ny = (dy / edge_len, -dx / edge_len) if ring_sign >= 0 else (-dy / edge_len, dx / edge_len)
    angle_deg = math.degrees(math.atan2(dy, dx))
    width = max(o["width_m"], 0.1)
    height = max(o["head_height_m"] - o["sill_height_m"], 0.1)
    z_bottom = o["floor"] * FLOOR_TO_FLOOR_M + o["sill_height_m"]
    return mx, my, z_bottom + height / 2, angle_deg, width, height, nx, ny


def span_placement(ring_xy, ring_sign, ring_index, t_start, t_end):
    """Real placement for a `t_start..t_end` SPAN along one wall edge
    (`Canopy`, `WallNiche`) -- the same real edge/normal/angle math
    `opening_placement` uses for a single point+width_m, generalized to a
    real linear span instead: `width` is derived from the real
    `(t_end - t_start)` fraction of the edge's own real length, not a
    separately-stored value (neither `Canopy` nor `WallNiche` carry one --
    see `crates/street-smarts-core/src/nir.rs`'s own doc for why). Returns
    `(mx, my, angle_deg, width, nx, ny)` -- no z-position, unlike
    `opening_placement`: a canopy's real vertical placement (a thin slab
    at its own clearance height) and a wall niche's (a bump spanning a
    real seat/bay height range) are different enough shapes that each
    solid-builder computes its own z directly, rather than forcing one
    shared convention. `None` if the referenced edge is degenerate or out
    of range."""
    n = len(ring_xy)
    i = ring_index
    if n < 2 or i >= n:
        return None
    ax, ay = ring_xy[i]
    bx, by = ring_xy[(i + 1) % n]
    dx, dy = bx - ax, by - ay
    edge_len = math.hypot(dx, dy)
    if edge_len < 1e-6:
        return None
    t_mid = (t_start + t_end) / 2
    mx, my = ax + dx * t_mid, ay + dy * t_mid
    nx, ny = (dy / edge_len, -dx / edge_len) if ring_sign >= 0 else (-dy / edge_len, dx / edge_len)
    angle_deg = math.degrees(math.atan2(dy, dx))
    width = max(abs(t_end - t_start) * edge_len, 0.1)
    return mx, my, angle_deg, width, nx, ny


CANOPY_SLAB_THICKNESS_M = 0.15  # a thin roof plane, not a real load-bearing
# structure -- just enough real depth to tessellate as a solid.


GALLERY_POST_M = 0.22  # "columns heavy enough to provide at least partial enclosure" (P166)
GALLERY_BAY_M = 4.0  # a post about this often; the size and spacing are ours
GALLERY_RAIL_HEIGHT_M = 1.0


def gallery_frame(span, depth_m, floor, clearance_height_m, posts):
    """What holds one gallery up, as boxes: above the ground, the rail of the walk
    under its slab; and with `posts`, posts from the ground to it. Galleries over
    one another share their posts, so only the top one of a stack has them. Then
    a stack reads as a stacked porch, which is how 38 of the 56 porches on Ghent's
    homes of three stories or more are built."""
    mx, my, angle_deg, width, nx, ny = span
    top = floor * FLOOR_TO_FLOOR_M + clearance_height_m
    ux, uy = math.cos(math.radians(angle_deg)), math.sin(math.radians(angle_deg))
    out = depth_m - GALLERY_POST_M / 2

    def box(along, along_m, across_m, z0, z1):
        return (cq.Workplane("XY").box(along_m, across_m, z1 - z0).rotate((0, 0, 0), (0, 0, 1), angle_deg)
                .translate((mx + ux * along + nx * out, my + uy * along + ny * out, (z0 + z1) / 2)).val())

    boxes = []
    if posts:
        bays = max(1, round(width / GALLERY_BAY_M))
        reach = (width - GALLERY_POST_M) / 2
        boxes += [box(-reach + 2 * reach * i / bays, GALLERY_POST_M, GALLERY_POST_M, 0.0, top) for i in range(bays + 1)]
    if floor > 0:
        rail = top - FLOOR_TO_FLOOR_M + CANOPY_SLAB_THICKNESS_M + GALLERY_RAIL_HEIGHT_M
        boxes.append(box(0, width, 0.08, rail - 0.1, rail))
    return boxes


def canopy_solid(span, depth_m, floor, clearance_height_m):
    """A real, thin horizontal slab for one `Canopy` (P119 Arcades / P166
    Gallery Surround) -- sits with its own underside at the real
    clearance height above `floor`'s own base elevation
    (`floor * FLOOR_TO_FLOOR_M + clearance_height_m`, the same real
    per-floor convention `Opening.sill_height_m` uses), projecting
    OUTWARD from the wall face by `depth_m` (its inner edge flush with
    the wall, not floating clear of it or buried inside it). `None` if
    the underlying box fails to build."""
    mx, my, angle_deg, width, nx, ny = span
    z_bottom = floor * FLOOR_TO_FLOOR_M + clearance_height_m
    ox, oy = mx + nx * (depth_m / 2), my + ny * (depth_m / 2)
    try:
        return (
            cq.Workplane("XY")
            .box(width, depth_m, CANOPY_SLAB_THICKNESS_M)
            .rotate((0, 0, 0), (0, 0, 1), angle_deg)
            .translate((ox, oy, z_bottom + CANOPY_SLAB_THICKNESS_M / 2))
            .val()
        )
    except Exception:
        return None


WALL_NICHE_HEIGHT_M = 1.6  # a plausible real seat/bay height -- NOT
# Alexander's own literal figure (P160's cited text gives none), a modest
# real scale between a built-in bench and a bay window, ground level only
# (WallNiche carries no floor field -- see nir.rs's own doc for why).


def wall_niche_solid(span, extra_depth_m):
    """A real, local outward bump in the wall's own depth for one
    `WallNiche` (P160 Building Edge) -- projects OUTWARD from the wall
    face by `extra_depth_m`, spanning a real, modest `WALL_NICHE_HEIGHT_M`
    from grade. Additive to `Building.wall_thickness_m`, not a
    replacement -- see this file's own module doc history and
    `p160_building_edge.rs`'s own generator doc. `None` if the underlying
    box fails to build."""
    mx, my, angle_deg, width, nx, ny = span
    ox, oy = mx + nx * (extra_depth_m / 2), my + ny * (extra_depth_m / 2)
    try:
        return (
            cq.Workplane("XY")
            .box(width, extra_depth_m, WALL_NICHE_HEIGHT_M)
            .rotate((0, 0, 0), (0, 0, 1), angle_deg)
            .translate((ox, oy, WALL_NICHE_HEIGHT_M / 2))
            .val()
        )
    except Exception:
        return None


def canopy_and_niche_records(building, origin_lng, origin_lat):
    """Every real `Canopy`/`WallNiche` solid for one building -- `build_
    scene`'s own single pass over the real per-building `canopies`/
    `wall_niches` data, same real ring/placement machinery `opening_
    records` already uses for `openings`."""
    canopies = building.get("canopies") or []
    niches = building.get("wall_niches") or []
    if not canopies and not niches:
        return [], []

    outer_ring = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    outer_sign = polygon_signed_area2_m2(outer_ring)
    holes = building["polygon"].get("holes") or []
    hole_ring = ring_to_xy(holes[0], origin_lng, origin_lat) if holes else None
    hole_sign = polygon_signed_area2_m2(hole_ring) if hole_ring else 0.0

    def stack(c):  # galleries right over one another
        return (bool(c.get("on_hole")), c["ring_index"], c["t_start"], c["t_end"])
    top_floor = {}
    for c in canopies:
        top_floor[stack(c)] = max(c.get("floor", 0), top_floor.get(stack(c), 0))

    canopy_solids = []
    for c in canopies:
        on_hole = c.get("on_hole")
        ring = hole_ring if on_hole else outer_ring
        ring_sign = hole_sign if on_hole else outer_sign
        if not ring:
            continue
        span = span_placement(ring, ring_sign, c["ring_index"], c["t_start"], c["t_end"])
        if span is None:
            continue
        solid = canopy_solid(span, c["depth_m"], c.get("floor", 0), c["height_m"])
        if solid is not None:
            frame = gallery_frame(span, c["depth_m"], c.get("floor", 0), c["height_m"], posts=c.get("floor", 0) == top_floor[stack(c)])
            if frame:
                solid = cq.Workplane(obj=cq.Compound.makeCompound([solid, *frame]))
            kind = "canopy_arcade" if c["kind"] == "arcade" else "canopy_gallery"
            canopy_solids.append((solid, kind))

    niche_solids = []
    for wn in niches:
        on_hole = wn.get("on_hole")
        ring = hole_ring if on_hole else outer_ring
        ring_sign = hole_sign if on_hole else outer_sign
        if not ring:
            continue
        span = span_placement(ring, ring_sign, wn["ring_index"], wn["t_start"], wn["t_end"])
        if span is None:
            continue
        solid = wall_niche_solid(span, wn["extra_depth_m"])
        if solid is not None:
            niche_solids.append((solid, "wall_niche"))

    return canopy_solids, niche_solids


def opening_quad_corners(placement):
    """`render_isometric`'s own use of `opening_placement`: the 4 real
    corners (3D) of a flat rectangle sitting `OPENING_DECAL_OFFSET_M`
    proud of the wall, in wall-plane winding order (matplotlib's
    `Poly3DCollection` draws an n-gon face directly, no triangle split
    needed for its own sake)."""
    mx, my, z_center, angle_deg, width, height, nx, ny = placement
    ang = math.radians(angle_deg)
    ux, uy = math.cos(ang), math.sin(ang)
    ox, oy = mx + nx * OPENING_DECAL_OFFSET_M, my + ny * OPENING_DECAL_OFFSET_M
    half_w, half_h = width / 2, height / 2
    z_lo, z_hi = z_center - half_h, z_center + half_h
    return [
        (ox - ux * half_w, oy - uy * half_w, z_lo),
        (ox + ux * half_w, oy + uy * half_w, z_lo),
        (ox + ux * half_w, oy + uy * half_w, z_hi),
        (ox - ux * half_w, oy - uy * half_w, z_hi),
    ]


def opening_records(building, origin_lng, origin_lat, skip_ring_indices=frozenset()):
    """Every real placement + color for one building's `openings` --
    `build_scene`'s own single pass over the real `Opening` data, computed
    once and shared by both `render_isometric` (turns each into a flat
    quad) and `export_glb` (turns each into a thin decal solid), instead
    of each re-deriving position/orientation from scratch.

    `skip_ring_indices` (outer-ring edges only, never holes): P124
    Activity Pockets runs BEFORE P221 in the real pipeline, so P221 places
    openings against the already-bumped ring and can put a floor>=1
    opening on one of the bump's own short edges. `build_scene`'s own
    pocket-cutback step cuts that bump back out above ground level (see
    `find_pocket_refill`'s own docstring) -- for a building it cut back,
    those specific edges DON'T EXIST at floor>=1 after the cutback (the
    ring above ground floor reverts to the plain, pre-bump footprint), so
    a decal there would float in open air or sit glued inside solid mass
    depending on direction, either way not a real opening. Floor-0
    openings on the same edges are untouched -- ground level really does
    keep the bump. Not yet re-measured against a real fixture with real
    bumped pockets (the current eastside-baseline fixture produces zero
    real pockets under the corrected, Alexander-faithful generator -- see
    p124_activity_pockets.rs's own module doc) -- kept as a cheap,
    always-correct guard rather than something to defer until a fixture
    with real pockets exists to check it against.
    """
    openings = building.get("openings") or []
    if not openings:
        return []

    outer_ring = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    outer_sign = polygon_signed_area2_m2(outer_ring)
    holes = building["polygon"].get("holes") or []
    hole_ring = ring_to_xy(holes[0], origin_lng, origin_lat) if holes else None
    hole_sign = polygon_signed_area2_m2(hole_ring) if hole_ring else 0.0

    records = []
    for o in openings:
        on_hole = o.get("on_hole")
        if not on_hole and o.get("floor", 0) >= 1 and o["ring_index"] in skip_ring_indices:
            continue
        ring = hole_ring if on_hole else outer_ring
        ring_sign = hole_sign if on_hole else outer_sign
        if not ring:
            continue
        placement = opening_placement(ring, ring_sign, o)
        if placement is None:
            continue
        is_door = o["kind"] in DOOR_KINDS
        color_key = "opening_door" if is_door else ("opening_window_courtyard" if on_hole else "opening_window")
        records.append((placement, color_key))
    return records


def opening_punch_solid(placement):
    """A real, deep, axis-aligned-in-its-own-wall-frame box for a real
    OpenCascade boolean SUBTRACTION -- reuses the exact same real
    `opening_placement()` numbers the flat-decal path already computes
    (same position, angle, width, height), just turned into a solid
    instead of a numpy quad. `None` if the box itself fails to build
    (real, not hypothetical -- degenerate width/height can still reach
    here from real data)."""
    mx, my, z_center, angle_deg, width, height, _nx, _ny = placement
    try:
        return (
            cq.Workplane("XY")
            .box(width, OPENING_PUNCH_DEPTH_M, height)
            .rotate((0, 0, 0), (0, 0, 1), angle_deg)
            .translate((mx, my, z_center))
            .val()
        )
    except Exception:
        return None


WINDOW_GLOW_DEPTH_M = 0.15  # a thin pane, not a real light fixture --
# just enough real depth to tessellate as a solid, not a zero-thickness
# face degenerate case.
WINDOW_GLOW_INSET_M = 0.4  # how far behind the wall's own outward face
# the glow pane sits -- inside OPENING_PUNCH_DEPTH_M's own real void
# (3.0m), so it reads as light glowing from just behind a real window,
# not a decal glued to the cut edge. A real, defensible aesthetic choice
# (windows are often lit at dusk in a real occupied building), not a
# claim about this specific building's real occupancy -- see
# window_glow_solids' own docstring for the full reasoning.


def window_glow_solid(placement):
    """A small, warm, real solid pane sitting just inside ONE real punched
    WINDOW void (never a door -- see `window_glow_solids`' own docstring
    for why), positioned/sized from the exact same real
    `opening_placement()` numbers `punch_openings` used to cut the void
    in the first place. Reused as a plain warm-colored solid for the
    isometric/interior-view renders and as a real glTF EMISSIVE material
    target for the interactive model -- see `add_emissive_glow`'s
    own docstring for the second part. `None` if the pane fails to build
    (real, not hypothetical -- same degenerate-data cases every other
    opening-derived solid in this file already guards against)."""
    mx, my, z_center, angle_deg, width, height, nx, ny = placement
    inset_x = mx - nx * WINDOW_GLOW_INSET_M
    inset_y = my - ny * WINDOW_GLOW_INSET_M
    try:
        return (
            cq.Workplane("XY")
            .box(width * 0.85, WINDOW_GLOW_DEPTH_M, height * 0.85)
            .rotate((0, 0, 0), (0, 0, 1), angle_deg)
            .translate((inset_x, inset_y, z_center))
            .val()
        )
    except Exception:
        return None


def window_glow_solids(building, origin_lng, origin_lat, skip_ring_indices=frozenset()):
    """Real glow panes for every real WINDOW opening on `building` (kind
    != "door" -- a lit door doesn't read as "someone's home" the way a
    lit window does, same real distinction `_best_interior_view_direction`
    already draws), on every real floor that opening actually exists on
    (real `Opening.floor` data, not just ground floor) -- reuses the SAME
    real ring/placement math `punch_openings`/`opening_records` already
    compute, just turned into a small warm solid instead of a punch tool
    or a flat quad. `skip_ring_indices` is the SAME real P124 bump-edge
    guard `opening_records`/`punch_openings` already apply -- see
    `opening_records`'s own docstring for the real reason. Only ever
    called when `punch_real_openings` is on (see `build_scene`'s own
    docstring) -- a glow pane behind a flat decal, instead of a real
    punched void, would just be an invisible solid buried in solid mass.
    """
    openings = building.get("openings") or []
    if not openings:
        return []
    outer_ring = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    outer_sign = polygon_signed_area2_m2(outer_ring)
    holes = building["polygon"].get("holes") or []
    hole_ring = ring_to_xy(holes[0], origin_lng, origin_lat) if holes else None
    hole_sign = polygon_signed_area2_m2(hole_ring) if hole_ring else 0.0

    glow_solids = []
    for o in openings:
        if o.get("kind") in DOOR_KINDS:
            continue
        on_hole = o.get("on_hole")
        if not on_hole and o.get("floor", 0) >= 1 and o["ring_index"] in skip_ring_indices:
            continue
        ring = hole_ring if on_hole else outer_ring
        ring_sign = hole_sign if on_hole else outer_sign
        if not ring:
            continue
        placement = opening_placement(ring, ring_sign, o)
        if placement is None:
            continue
        glow = window_glow_solid(placement)
        if glow is not None:
            glow_solids.append(glow)
    return glow_solids


def punch_openings(solid, building, origin_lng, origin_lat, skip_ring_indices=frozenset()):
    """Cut every real window/door opening out of `solid` via ONE grouped
    OCC multi-tool boolean cut (`Shape.cut(*tools)`, not cadquery's
    single-tool `Workplane.cut` -- the same real perf lesson this file's
    own history already learned: pairwise `.union()`/one-at-a-time cuts
    both measured multiple minutes on a real ~1000-opening party-wall
    building, the grouped multi-tool cut does the same building in
    single-digit seconds).

    This is the SAME real technique `punch_openings` used before commit
    416beb3 replaced it with flat decals for the whole-site scenario (see
    this file's own module doc, and that commit's own message, for the
    real measured reason: 7,765 openings, ~62s of cut time, a GLB over
    Cloudflare's 25 MiB cap even after the massing itself was thrown
    away). `build_scene`'s own `punch_real_openings` flag only turns this
    on for a real building CLUSTER (a handful of buildings, hundreds not
    thousands of openings) -- see its docstring for the real numbers that
    gate different from the whole-site case.

    `.clean()` after the cut (same call `build_scene`'s own P124 pocket
    cutback already uses) merges the many small coplanar face fragments a
    boolean cut leaves behind -- real triangle-count cleanup, not
    cosmetic; measured directly on the real fixture's single densest
    building (`p108_merged_24_building`, 274 real openings): 4,756 -> 4,452
    triangles (~6% fewer), for ~0.2s of extra real work. A coarser
    `tessellate()` tolerance, unlike `.clean()`, does NOT help here --
    retested directly against this specific punched-boolean geometry (not
    just inherited from the flat-massing finding in `export_glb`'s own
    docstring): every real face this cut produces is already planar, so
    OCC has nothing left to approximate regardless of the tolerance asked
    for (confirmed: tolerances from 0.5 to 5.0 all tessellated to the
    exact same 4,452 triangles).

    A real lossy triangle-mesh decimation pass (`trimesh` +
    `fast-simplification`, quadric error decimation) was also tried on
    this same real punched mesh and REJECTED, not just skipped: OCC's own
    tessellated output here isn't watertight as a plain triangle soup
    (real T-junctions between independently-tessellated faces, confirmed
    via `trimesh.Trimesh.is_watertight`), and quadric decimation assumes
    a manifold mesh to preserve volume against -- measured real volume
    drift of 18-45% at every decimation ratio tried, on a shape that's
    supposed to be an exact real building footprint. That's real
    geometric corruption, not simplification, so this file does not
    depend on either package for it.
    """
    outer_ring = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    outer_sign = polygon_signed_area2_m2(outer_ring)
    holes = building["polygon"].get("holes") or []
    hole_ring = ring_to_xy(holes[0], origin_lng, origin_lat) if holes else None
    hole_sign = polygon_signed_area2_m2(hole_ring) if hole_ring else 0.0

    punch_solids = []
    for o in building.get("openings") or []:
        on_hole = o.get("on_hole")
        if not on_hole and o.get("floor", 0) >= 1 and o["ring_index"] in skip_ring_indices:
            continue
        ring = hole_ring if on_hole else outer_ring
        ring_sign = hole_sign if on_hole else outer_sign
        if not ring:
            continue
        placement = opening_placement(ring, ring_sign, o)
        if placement is None:
            continue
        punch = opening_punch_solid(placement)
        if punch is not None:
            punch_solids.append(punch)

    if not punch_solids:
        return solid
    try:
        cut = solid.val().cut(*punch_solids).clean()
        return cq.Workplane(obj=cut)
    except Exception as e:
        print(f"  ! opening punch cut failed for {building.get('id')}: {e}", file=sys.stderr)
        return solid


def shared_boundary(poly_a, poly_b, eps=0.05):
    """Find the coincident edge two adjacent `InteriorCell` polygons share
    -- both p127_intimacy_gradient's band/bay cuts and its loop-closing
    passage are built from the SAME shared threshold lines, so adjacent
    cells always have an exactly (up to floating point) coincident edge
    somewhere on their boundary. Matched by nearby endpoints, forward or
    reversed winding. Returns `((ax,ay),(bx,by))` or `None`.
    """
    def close(p, q):
        return math.hypot(p[0] - q[0], p[1] - q[1]) < eps

    na, nb = len(poly_a), len(poly_b)
    for i in range(na):
        a1, a2 = poly_a[i], poly_a[(i + 1) % na]
        for j in range(nb):
            b1, b2 = poly_b[j], poly_b[(j + 1) % nb]
            if (close(a1, b1) and close(a2, b2)) or (close(a1, b2) and close(a2, b1)):
                return (a1, a2)
    return None



def load_context_buildings(path, origin_lng, origin_lat):
    """Real surrounding-building massing from a pre-filtered Overture Maps
    GeoJSON extract (see `data/military-circle-context-buildings.geojson`'s
    own `_provenance` field) -- simple flat boxes at each footprint's real
    height (or `DEFAULT_CONTEXT_HEIGHT_M` where Overture has none), no
    window/door punching, no per-building fusion. These exist to place the
    generated site in its real neighborhood, not to be looked at closely --
    keeping them cheap matters: this codebase's own buildings already cost
    real cadquery/OpenCascade time per solid, and there are hundreds of
    these versus a few dozen of ours.

    The source file is expected to already exclude anything overlapping our
    own site (done once at data-prep time with shapely, not here -- see the
    file's own `_provenance.filtered` note) so this function does no
    intersection testing of its own.
    """
    with open(path) as f:
        geojson = json.load(f)
    solids = []
    for feat in geojson.get("features", []):
        geom = feat.get("geometry") or {}
        rings = []
        if geom.get("type") == "Polygon":
            rings = [geom["coordinates"][0]]
        elif geom.get("type") == "MultiPolygon":
            rings = [part[0] for part in geom["coordinates"]]
        for ring in rings:
            outer = [{"lng": lng, "lat": lat} for lng, lat in ring]
            area_m2 = polygon_area_m2(ring_to_xy(outer, origin_lng, origin_lat))
            if area_m2 < CONTEXT_MIN_AREA_M2:
                continue
            height = feat["properties"].get("height") or DEFAULT_CONTEXT_HEIGHT_M
            solid = extrude_polygon(outer, [], height, origin_lng, origin_lat)
            if solid is not None:
                solids.append((solid, "context"))
    return solids


class Piece(tuple):
    """A `(solid, kind)` pair that also remembers the source record it was
    built from (`origin`: {"id", "typology"}). It unpacks as a plain 2-tuple,
    so every `for solid, kind in ...` loop is unchanged. Only `export_glb`
    reads `origin`: it goes into the GLB so the walk page can say which
    patterns placed a solid (their names are in the record ids, e.g.
    `..._p61_new_sq0`, `..._P95_courtyard_p0.3`, `site_perimeter_p53_gateway`)."""

    def __new__(cls, solid, kind, origin):
        piece = super().__new__(cls, (solid, kind))
        piece.origin = origin
        return piece


class Provenance:
    """Tags the pieces each source record adds to some lists. Call mark()
    first thing in each iteration of a loop over records (before any
    `continue`), then close() right after the loop: whatever a list gained
    between one mark and the next came from that mark's record."""

    def __init__(self, *lists):
        self.lists, self.marks = lists, []

    def mark(self, record, **extra):
        self.marks.append(([len(lst) for lst in self.lists], {"id": record.get("id"), **extra}))

    def close(self):
        ends = [len(lst) for lst in self.lists]
        for k, (starts, origin) in enumerate(self.marks):
            stops = self.marks[k + 1][0] if k + 1 < len(self.marks) else ends
            for lst, a, b in zip(self.lists, starts, stops):
                for i in range(a, b):
                    solid, kind = lst[i]
                    lst[i] = Piece(solid, kind, origin)
        self.marks = []


def piece_color(piece, kind):
    """A wall, a cornice or a gallery takes its own building's color where a
    pattern chose one (`Building.finish`, local pattern G2); everything else its
    kind's."""
    origin = getattr(piece, "origin", None) or {}
    trim = origin.get("trim")
    own = {"building_shaped": origin.get("wall"), "cornice": trim, "canopy_arcade": trim, "canopy_gallery": trim}.get(kind)
    return own or COLORS.get(kind, "#999999")


def build_scene(nbhd, context_path=None, include_interior_walls=False, punch_real_openings=False):
    """`include_interior_walls`: real, opt-in -- OFF by default so every
    existing scenario (clean_baseline included, since p127_intimacy_
    gradient runs on every real building site-wide, not just a showcase
    cluster) renders exactly as it always has, byte-for-byte, unless a
    caller explicitly asks for the interior-detail treatment (see
    `interior_partition_solids`'s own docstring, and `main`'s own
    `--interiors` flag). When on, `render_isometric`/`export_glb` both key
    off whether `scene["interior_walls"]` is non-empty and draw partitions
    on top of the exterior shell -- no separate render-time flag needed
    there, the scene data itself is the signal. The shell's own alpha
    depends on `scene["punched_openings"]` too: lowered (translucent) when
    there's no real punched opening to see through yet, solid once there
    is -- see `render_isometric`'s own matching comment for why.

    `punch_real_openings`: also real, also opt-in, also OFF by default --
    cuts every real window/door opening through each building's own solid
    mass (`punch_openings`) instead of drawing a flat decal
    (`opening_records`), so a real punched-through building actually lets
    daylight (and, when `include_interior_walls` is also on, the real
    interior_wall geometry sitting behind it) show through. `main`'s own
    `--interiors` flag sets this alongside `include_interior_walls` --
    the two together are what "the single cluster gives us interiors AND
    exteriors with punch-throughs" means in practice, since a punched
    exterior with no interior geometry behind it would just show empty
    space, and vice versa. Gated separately from `include_interior_walls`
    in this function's own signature anyway (not one combined flag) so
    each stays independently testable.

    Kept OFF for clean_baseline for the same real, measured reason
    `punch_openings`'s own docstring documents: whole-site opening counts
    (7,765 on the real fixture) make a real boolean cut per opening cost
    ~62s and blow the GLB's 25 MiB budget even after the massing itself
    gets thrown away -- a real cluster's opening count (808 on the real
    fixture) is a different cost regime, not just a smaller version of
    the same one; see this function's own real measurements in the git
    history around when this flag was added for the actual numbers.
    """
    parcels = site_parcels(nbhd)
    if not parcels:
        raise SystemExit("no site parcels found -- check spec filtering")

    # Origin = centroid of all site parcel vertices.
    all_pts = [p for parcel in parcels for p in parcel["polygon"]["outer"]]
    origin_lng = sum(p["lng"] for p in all_pts) / len(all_pts)
    origin_lat = sum(p["lat"] for p in all_pts) / len(all_pts)

    building_solids = []  # (solid, color_name) -- real punched openings
    # when punch_real_openings=True (see punch_openings's own docstring);
    # otherwise unpunched, with window/door openings drawn as a separate
    # flat-decal layer instead (`opening_decal_records` below). Both
    # `render_isometric` and `export_glb` share this SAME list either way.
    opening_decal_records = []  # [(placement, color_key), ...] -- see
    # opening_records's own docstring. Left EMPTY when punch_real_openings
    # is on -- a flat decal glued to (or floating near) a real punched
    # void would be redundant at best, visibly wrong at worst.
    interior_wall_solids = []  # [(solid, "interior_wall"), ...] -- real
    # p127_intimacy_gradient InteriorCell partitions, only ever populated
    # when include_interior_walls=True.
    window_glow_records = []  # [(solid, "window_glow"), ...] -- real warm
    # panes behind real punched WINDOW voids (window_glow_solids' own
    # docstring), only ever populated when punch_real_openings=True.
    canopy_records = []  # [(solid, "canopy_arcade"|"canopy_gallery"), ...]
    # -- real P119/P166 canopies, see canopy_and_niche_records's own
    # docstring. Populated whenever a building's real "canopies" list is
    # non-empty (independent of punch_real_openings -- a canopy is its own
    # real solid, not a punch-void pane).
    wall_niche_records = []  # [(solid, "wall_niche"), ...] -- real P160
    # wall bulges, see canopy_and_niche_records's own docstring.
    building_ids_with_real_shape = set()

    # P124 Activity Pockets' own `open_space` entries (kind="pocket") --
    # matched to their parent building below, per pocket, via
    # find_pocket_refill's own vertex join. A pocket is claimed (popped)
    # once matched: P124's own real constraint is at most one pocket per
    # building, confirmed on the real fixture (17/17 unique matches), so
    # this also means a building can never be refilled twice.
    unclaimed_pockets = [o for o in nbhd.get("open_space", []) if o.get("kind") == "pocket"]

    # Real P107-shaped buildings first (real height, may have a courtyard hole).
    # `polygon.get("parts")` is always a single element for buildings this
    # pipeline emits (P107 never produces a multi-part Building) -- opening
    # ring_index/on_hole reference the building's own top-level outer/holes,
    # so opening_records assumes that single-part case; not handled in
    # general for a hypothetical multi-part building.
    # Throwaway coarse profiling (not wired into any test, just this
    # module's own stderr) -- attributes build_scene's own wall-clock time
    # to its real phases, since a bare end-to-end script timing can't
    # (confirmed: +/-50s sandbox noise swamped a single before/after
    # comparison when the P124 refill was added). Kept cheap: time.perf_counter()
    # calls around work already happening, no extra passes.
    t_extrude = t_refill = t_openings = t_roof = t_interior = t_punch = t_glow = 0.0

    building_prov = Provenance(building_solids, canopy_records, wall_niche_records, interior_wall_solids, window_glow_records)
    for b in nbhd.get("buildings", []):
        # The footprint (m², every part, less courtyards), so the walk can size a building's
        # homes and desks from its floor uses (sparrow/flows.js).
        _parts = b["polygon"].get("parts") or [{"outer": b["polygon"]["outer"], "holes": b["polygon"].get("holes", [])}]
        area = sum(polygon_area_m2(ring_to_xy(pt["outer"], origin_lng, origin_lat))
                   - sum(polygon_area_m2(ring_to_xy(h, origin_lng, origin_lat)) for h in pt.get("holes") or [])
                   for pt in _parts)
        building_prov.mark(b, typology=b.get("typology"), floors=b.get("floors"),
                           uses="".join(u[:1] for u in b.get("floor_uses") or []) or None,  # P9: "pwwll", ground floor first
                           area=round(max(0.0, area)),
                           wall=(b.get("finish") or {}).get("wall"), trim=(b.get("finish") or {}).get("trim"))
        height = b.get("height_m") or DEFAULT_BUILDING_HEIGHT_M
        parts = b["polygon"].get("parts") or [{"outer": b["polygon"]["outer"], "holes": b["polygon"].get("holes", [])}]
        for part in parts:
            _t0 = time.perf_counter()
            solid = extrude_polygon(part["outer"], part.get("holes", []), height, origin_lng, origin_lat)
            t_extrude += time.perf_counter() - _t0
            if solid is None:
                continue

            # Volumetric cutback: a P124 pocket is a GROUND-LEVEL alcove (see
            # p124_activity_pockets.rs's own module doc -- Alexander's "small
            # pocket of activity" reading is a street-level feature, not a
            # floor-to-roof bay window), but `extrude_polygon` above just
            # swept the (already-bumped) ring straight up by the building's
            # FULL height -- a naive single extrusion projects the bump
            # through every floor, not just the ground one. There's no
            # per-floor footprint field anywhere in this schema to read the
            # "right" upper-floor shape from, and no pre-bump ring either
            # (P124 deliberately doesn't keep one -- every downstream Rust
            # consumer needs the FINAL ring). Re-derive it instead from the
            # pocket's own emitted geometry: extrude just the pocket
            # rectangle from one floor-to-floor height up to the roof, and
            # CUT it back out of the base solid, so only the ground floor
            # keeps the projecting bump and every floor above reverts to the
            # plain, pre-bump facade -- a ground-floor nook, not a bay
            # window repeated at every story. This is the opposite boolean
            # from the earlier inward-notch reading (which added material
            # back above ground floor); the base ring itself now already
            # includes the bump, so the correction needed above ground
            # floor is subtractive.
            _t0 = time.perf_counter()
            bump_edge_indices = set()
            outer_xy = ring_to_xy(part["outer"], origin_lng, origin_lat)
            for pocket in unclaimed_pockets:
                pocket_xy = ring_to_xy(pocket["polygon"]["outer"], origin_lng, origin_lat)
                edges = find_pocket_refill(outer_xy, pocket_xy)
                if not edges:
                    continue
                bump_edge_indices = edges
                if height > FLOOR_TO_FLOOR_M:
                    # Assumes the pocket itself is exactly one
                    # FLOOR_TO_FLOOR_M tall -- P124 carries no explicit
                    # height field of its own, so this is a rendering-layer
                    # assumption, not a Rust-derived fact.
                    cutback = extrude_polygon(
                        pocket["polygon"]["outer"], [], height - FLOOR_TO_FLOOR_M, origin_lng, origin_lat
                    )
                    if cutback is not None:
                        cutback = cutback.translate((0, 0, FLOOR_TO_FLOOR_M))
                        try:
                            solid = solid.cut(cutback).clean()
                        except Exception as e:
                            print(
                                f"  ! pocket cutback failed for {b.get('id')}, "
                                f"rendering with the full-height bump instead: {e}",
                                file=sys.stderr,
                            )
                unclaimed_pockets.remove(pocket)
                break
            t_refill += time.perf_counter() - _t0

            # Real boolean punch-through -- only when a caller explicitly
            # opted in (see build_scene's own punch_real_openings
            # docstring). Runs BEFORE the roof cap is added below (the
            # roof is a separate solid, never a punch target) and before
            # `solid` is appended, so both render_isometric and export_glb
            # (which share this SAME building_solids list) see the real
            # punched result either way -- no separate wiring needed.
            if punch_real_openings:
                _t0 = time.perf_counter()
                solid = punch_openings(solid, b, origin_lng, origin_lat, skip_ring_indices=bump_edge_indices)
                t_punch += time.perf_counter() - _t0

                # Real warm glow panes just inside each real punched
                # WINDOW void -- see window_glow_solids' own docstring.
                # Same real gate as the punch itself: no real void to sit
                # behind, no glow pane.
                _t0 = time.perf_counter()
                for glow_solid in window_glow_solids(b, origin_lng, origin_lat, skip_ring_indices=bump_edge_indices):
                    window_glow_records.append((glow_solid, "window_glow"))
                t_glow += time.perf_counter() - _t0

            building_solids.append((solid, "building_shaped"))

            # P117 Sheltering Roof's own real RoofForm (crates/street-smarts-
            # core/src/nir.rs) -- a real triangular-wedge shed-roof cap sitting
            # ABOVE the wall extrusion above (eave_height_m == this building's
            # own real height_m, so the cap starts exactly where the walls
            # already end), added as an independent solid rather than
            # unioned into `solid` -- see roof_cap_solid's own docstring for
            # why a plain extrusion, not a boolean, is the right real cost
            # here.
            _t0 = time.perf_counter()
            roof_segments = b.get("roof_segments") or []
            if roof_segments:
                # P116 Cascade of Roofs' own real per-cell partition
                # (crates/street-smarts-patterns/src/p116_cascade_of_roofs.rs)
                # -- one cap per segment, each using ITS OWN footprint and
                # RoofForm (ridge height already cascades with the cell's
                # real depth; only ridge_height_m varies, shape/eave/azimuth
                # are the same as the whole-building roof by construction).
                # Drawn INSTEAD OF the single whole-building `roof` cap
                # below -- roof_segments already partitions the same real
                # roof area, so drawing both would double it up.
                for seg in roof_segments:
                    seg_form = seg["form"]
                    if seg_form["shape"] == "flat":
                        seg_solid = flat_roof_cap_solid(
                            seg["footprint"]["outer"], seg_form["ridge_height_m"], origin_lng, origin_lat
                        )
                        seg_kind = "roof_garden" if seg_form.get("occupiable") else "roof"
                    else:
                        seg_solid = roof_cap_solid(
                            seg["footprint"]["outer"], seg_form["eave_height_m"], seg_form["ridge_height_m"],
                            origin_lng, origin_lat,
                        )
                        seg_kind = "roof"
                    if seg_solid is not None:
                        building_solids.append((seg_solid, seg_kind))
            else:
                roof = b.get("roof")
                if roof is not None:
                    if roof["shape"] == "flat":
                        # P118 Roof Garden's own real occupiable roof --
                        # roof_cap_solid's triangular-wedge profile needs a
                        # real ridge > eave rise, which a flat roof never has
                        # by construction. See flat_roof_cap_solid's own
                        # docstring.
                        roof_solid = flat_roof_cap_solid(
                            part["outer"], roof["ridge_height_m"], origin_lng, origin_lat, part.get("holes", [])
                        )
                        roof_kind = "roof_garden" if roof.get("occupiable") else "roof_flat"
                        if b.get("row"):
                            cornice = cornice_solid(b, roof["ridge_height_m"], origin_lng, origin_lat)
                            if cornice is not None:
                                building_solids.append((cornice, "cornice"))
                    else:
                        roof_solid = roof_cap_solid(
                            part["outer"], roof["eave_height_m"], roof["ridge_height_m"], origin_lng, origin_lat,
                            part.get("holes", []),
                        )
                        roof_kind = "roof"
                    if roof_solid is not None:
                        building_solids.append((roof_solid, roof_kind))
            t_roof += time.perf_counter() - _t0

            if not punch_real_openings:
                _t0 = time.perf_counter()
                opening_decal_records.extend(
                    opening_records(b, origin_lng, origin_lat, skip_ring_indices=bump_edge_indices)
                )
                t_openings += time.perf_counter() - _t0

            # P119/P166 canopies and P160 wall niches -- real, independent
            # of punch_real_openings (neither is a punch-void pane; both
            # are real projecting solids in their own right). See
            # canopy_and_niche_records's own docstring.
            _t0 = time.perf_counter()
            c_solids, n_solids = canopy_and_niche_records(b, origin_lng, origin_lat)
            canopy_records.extend(c_solids)
            wall_niche_records.extend(n_solids)
            t_openings += time.perf_counter() - _t0

            # p127_intimacy_gradient's own real InteriorCell partitions --
            # only ever built when a caller explicitly opts in (see
            # build_scene's own docstring); every existing scenario leaves
            # `nbhd["buildings"][*]["interior_cells"]` untouched here.
            #
            # `InteriorCell.floor` is hard-coded 0 in this schema -- there's
            # only ever ONE real computed room layout per building, not a
            # different one per story. Rather than draw that single layout
            # floating at one height inside an otherwise-empty floor-to-roof
            # volume (what this used to do, and what made the whole cluster
            # read as a "pie tin" -- thin partitions with nothing above or
            # below them), the SAME real layout is repeated at every real
            # floor level (`b["floors"]`, falling back to `height /
            # FLOOR_TO_FLOOR_M` when that field is absent) -- an honestly-
            # labeled real approximation (see interior_partition_solids' own
            # docstring), not a claim that a different plan exists up there.
            # A thin real floor plate at each level (skipping floor 0, which
            # already sits on the real ground) gives the stack an actual
            # floor-to-floor read instead of walls alone floating in air.
            if include_interior_walls:
                cells = b.get("interior_cells") or []
                if cells:
                    _t0 = time.perf_counter()
                    wall_thickness = interior_wall_thickness_for(b)
                    real_floor_count = b.get("floors") or max(1, round(height / FLOOR_TO_FLOOR_M))
                    holes_xy = [ring_to_xy(h, origin_lng, origin_lat) for h in part.get("holes", [])]
                    for floor_idx in range(real_floor_count):
                        z_offset = floor_idx * FLOOR_TO_FLOOR_M
                        remaining = height - z_offset
                        if remaining <= 0.05:
                            break
                        # Capped at the building's own real remaining height
                        # so a top floor's walls don't poke up through the
                        # roof cap above them -- a real geometric
                        # constraint, matching roof_cap_solid's own eave/
                        # ridge relationship, not a guess.
                        floor_wall_height = min(INTERIOR_WALL_HEIGHT_M, remaining - FLOOR_PLATE_THICKNESS_M)
                        if floor_wall_height <= 0:
                            continue
                        for cell in cells:
                            cell_xy = ring_to_xy(cell["polygon"]["outer"], origin_lng, origin_lat)
                            if len(cell_xy) < 3:
                                continue
                            for wall_solid in interior_partition_solids(
                                cell_xy, wall_height_m=floor_wall_height,
                                wall_thickness_m=wall_thickness, z_offset_m=z_offset,
                            ):
                                interior_wall_solids.append((wall_solid, "interior_wall"))
                        if floor_idx >= 1:
                            slab = footprint_slab_solid(outer_xy, holes_xy, FLOOR_PLATE_THICKNESS_M, z_offset_m=z_offset)
                            if slab is not None:
                                interior_wall_solids.append((slab, "floor_plate"))
                    t_interior += time.perf_counter() - _t0
        # Track the pad id this building came from so we don't double-extrude it below.
        bid = b["id"]
        if bid.endswith("_building"):
            building_ids_with_real_shape.add(bid[: -len("_building")])

    # Un-shaped pads (P95 produced them, P107 didn't get to them) -- massing
    # box at P96's assigned height if it ran (target_stories * a 3.5m
    # floor-to-floor assumption, matching P107's own convention), else the
    # flat default, so the render isn't missing most of the actual building
    # count -- and doesn't understate height variation P96 actually assigned
    # just because P107 never got around to shaping the pad into a real
    # Building.
    for p in parcels:
        building_prov.mark(p)
        if p.get("use_category") not in ("p95_building_pad", "p95_pad_with_building"):
            continue
        if p["id"] in building_ids_with_real_shape:
            continue
        target_stories = p.get("target_stories")
        height = target_stories * FLOOR_TO_FLOOR_M if target_stories else DEFAULT_BUILDING_HEIGHT_M
        parts = p["polygon"].get("parts") or [{"outer": p["polygon"]["outer"], "holes": p["polygon"].get("holes", [])}]
        for part in parts:
            solid = extrude_polygon(part["outer"], part.get("holes", []), height, origin_lng, origin_lat)
            if solid is not None:
                building_solids.append((solid, "building_unshaped"))
    building_prov.close()

    # Plazas / open space -- thin colored slabs at ground level. A P124
    # pocket gets one of these too (its own real footprint, distinctly
    # colored -- see COLORS) IN ADDITION TO the volumetric refill above:
    # the ground-level slab reads as the pocket's own activity surface, the
    # refill is what makes the adjacent building's upper floors read as
    # intact mass instead of a floor-to-roof slot.
    sunk = sunken_greens(nbhd, origin_lng, origin_lat)
    plaza_solids = []
    plaza_prov = Provenance(plaza_solids)
    water = [ShapelyPolygon([(p["lng"], p["lat"]) for p in g["polygon"]["outer"]]).buffer(0)
             for g in nbhd.get("ground_cover", []) if g.get("kind") in ("marsh", "stream")]  # a marsh's outline covers its pond
    walks = unary_union([
        ShapelyLine([project(p["lng"], p["lat"], origin_lng, origin_lat) for p in s["centerline"]])
        .buffer((s.get("row_width_m") or 4.0) / 2.0, cap_style="flat")
        for s in nbhd.get("streets", []) if s.get("classification") == "pedestrian" and len(s.get("centerline", [])) > 1])
    squares = []  # the squares a walking street runs through, level with it: no curb to step over
    for o in nbhd.get("open_space", []):
        plaza_prov.mark(o)
        height = PLAZA_THICKNESS_M
        if o.get("kind") not in ("undecided", "common", "pocket", "park"):
            floor = ShapelyPolygon(ring_to_xy(o["polygon"]["outer"], origin_lng, origin_lat)).buffer(0)
            if floor.intersection(walks).area > 0.05 * floor.area:
                squares.append(floor)
                height = STREET_THICKNESS_M
        parts = o["polygon"].get("parts") or [{"outer": o["polygon"]["outer"], "holes": o["polygon"].get("holes", [])}]
        if o["id"] in sunk:
            plaza_solids.append((sunk[o["id"]].grass, "park"))
            continue
        if o.get("kind") == "park":
            parts = [q for part in parts for q in lawn_without_water(part, water)]
        for part in parts:
            solid = extrude_polygon(part["outer"], part.get("holes", []), height, origin_lng, origin_lat)
            if solid is not None:
                kind = o.get("kind") if o.get("kind") in ("undecided", "common", "pocket", "park") else "plaza"
                plaza_solids.append((solid, kind))
    plaza_prov.close()

    # Ground cover (P172 Garden Growing Wild) -- one slab per polygon, just
    # below grade, under everything else. Ground, not a place: it's in its
    # own group so nothing that counts plazas counts it.
    ground_solids = []
    ground_prov = Provenance(ground_solids)
    for g in nbhd.get("ground_cover", []):
        ground_prov.mark(g)
        parts = g["polygon"].get("parts") or [{"outer": g["polygon"]["outer"], "holes": g["polygon"].get("holes", [])}]
        if g.get("kind") == "paving":
            continue  # drawn as the street it belongs to
        if sunk:
            for shapes, kind in sunken_cover(g, parts, sunk.values(), origin_lng, origin_lat):
                ground_solids.append((shapes, kind))
            continue
        for part in parts:
            kind = g.get("kind") or "meadow"
            thick = GROUND_THICKNESS_M.get(kind, MEADOW_THICKNESS_M)
            solid = extrude_polygon(part["outer"], part.get("holes", []), thick, origin_lng, origin_lat)
            if solid is not None:
                ground_solids.append((solid.translate((0, 0, GROUND_TOP_M.get(kind, MEADOW_TOP_M) - thick)), kind))
    for park_id, green in sunk.items():
        for k, (stone, kind) in enumerate(green.stone):
            ground_prov.mark({"id": f"{park_id}_{kind}_{k}"})
            ground_solids.append((stone, kind))
    ground_prov.close()

    # Transit (P34 Interchange) -- a green track bed with two rails along each
    # line's centerline, and each station's platform with a canopy on posts.
    transit_solids = []
    transit_lines = []  # glTF-ready polylines for the walk's tram (pack_glb.add_transit)
    transit_prov = Provenance(transit_solids)
    for line in nbhd.get("transit", []):
        transit_prov.mark(line)
        pts = [project(p["lng"], p["lat"], origin_lng, origin_lat) for p in line.get("centerline", [])]
        for a, b in zip(pts, pts[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy)
            if length < 1e-6:
                continue
            ux, uy = dx / length, dy / length
            nx, ny = -uy, ux
            def strip(offset, half, z0, z1, kind):
                corner = [(a[0] + nx * (offset - half), a[1] + ny * (offset - half)),
                          (b[0] + nx * (offset - half), b[1] + ny * (offset - half)),
                          (b[0] + nx * (offset + half), b[1] + ny * (offset + half)),
                          (a[0] + nx * (offset + half), a[1] + ny * (offset + half))]
                try:
                    solid = cq.Workplane("XY").polyline(corner).close().extrude(z1 - z0).translate((0, 0, z0))
                    transit_solids.append((solid, kind))
                except Exception as e:
                    print(f"  ! transit strip failed: {e}", file=sys.stderr)
            strip(0.0, TRACK_BED_HALF_M, -0.04, 0.06, "track_bed")
            for side in (-1, 1):
                strip(side * RAIL_GAUGE_M / 2, 0.04, 0.06, 0.2, "rail")
        stations = []
        for st in line.get("stations", []):
            transit_prov.mark(st)
            ring = st["platform"]["outer"]
            platform = extrude_polygon(ring, [], PLATFORM_HEIGHT_M, origin_lng, origin_lat)
            if platform is not None:
                transit_solids.append((platform, "platform"))
            xy = ring_to_xy(ring, origin_lng, origin_lat)
            canopy = extrude_polygon(ring, [], 0.15, origin_lng, origin_lat)
            if canopy is not None:
                transit_solids.append((canopy.translate((0, 0, CANOPY_HEIGHT_M)), "platform_canopy"))
            # Posts down the platform's middle, every 8 m.
            (x0, y0), (x1, y1) = xy[0], xy[1]
            (x3, y3) = xy[3] if len(xy) > 3 else xy[-1]
            mx0, my0 = (x0 + x3) / 2, (y0 + y3) / 2
            mx1, my1 = (x1 + xy[2][0]) / 2, (y1 + xy[2][1]) / 2
            plen = math.hypot(mx1 - mx0, my1 - my0)
            for k in range(int(plen // 8) + 1):
                t = (k * 8 + (plen % 8) / 2) / plen if plen > 0 else 0
                px, py = mx0 + (mx1 - mx0) * t, my0 + (my1 - my0) * t
                post = cq.Workplane("XY").box(0.2, 0.2, CANOPY_HEIGHT_M - PLATFORM_HEIGHT_M).translate((px, py, PLATFORM_HEIGHT_M + (CANOPY_HEIGHT_M - PLATFORM_HEIGHT_M) / 2))
                transit_solids.append((post, "platform_post"))
            sx, sy = project(st["location"]["lng"], st["location"]["lat"], origin_lng, origin_lat)
            # Where along the line the platform's middle is, for the tram to stop at.
            best = None
            walked = 0.0
            for a, b in zip(pts, pts[1:]):
                seg = math.hypot(b[0] - a[0], b[1] - a[1])
                if seg > 1e-9:
                    t = max(0.0, min(1.0, ((sx - a[0]) * (b[0] - a[0]) + (sy - a[1]) * (b[1] - a[1])) / seg ** 2))
                    d = math.hypot(sx - a[0] - t * (b[0] - a[0]), sy - a[1] - t * (b[1] - a[1]))
                    if best is None or d < best[0]:
                        best = (d, walked + t * seg)
                walked += seg
            stations.append({"id": st["id"], "at": best[1] if best else walked, "length": plen})
        transit_lines.append({"id": line["id"], "kind": line.get("kind"), "points": pts, "stations": stations})
    transit_prov.close()

    # Trees (P171 Tree Places) -- points with a height and crown, kept as
    # data rather than solids: the isometric draws them as numpy meshes and
    # the GLB instances one crown and one trunk (pack_glb.add_trees).
    trees = []
    for t in nbhd.get("trees", []):
        x, y = project(t["location"]["lng"], t["location"]["lat"], origin_lng, origin_lat)
        trees.append({"id": t["id"], "x": x, "y": y, "height_m": t["height_m"],
                      "crown_radius_m": t["crown_radius_m"], "form": t.get("form") or "grove", "typology": t.get("species"),
                      "z": next((h - PLAZA_THICKNESS_M for h in (g.height(x, y) for g in sunk.values()) if h is not None), 0.0)})

    # Streets -- thin slabs along the centerline, row_width_m wide, or wall to wall.
    street_solids = []
    street_lines = []  # each street's line, for the floor the walk lays on it (pack_glb.add_streets)
    street_prov = Provenance(street_solids)
    floors = {g["id"]: ShapelyPolygon(ring_to_xy(g["polygon"]["outer"], origin_lng, origin_lat)).buffer(0)
              for g in nbhd.get("ground_cover", []) if g.get("kind") == "paving"}
    built = [ShapelyPolygon(ring_to_xy(b["polygon"]["outer"], origin_lng, origin_lat)).buffer(0)
             for b in nbhd.get("buildings", []) if len(b["polygon"]["outer"]) >= 4]
    for s in nbhd.get("streets", []):
        street_prov.mark(s)
        line = s.get("centerline", [])
        if len(line) < 2:
            continue
        pts = [project(p["lng"], p["lat"], origin_lng, origin_lat) for p in line]
        if ShapelyLine(pts).length < 1e-6:
            continue
        kind = s.get("classification") or "street"
        # P51 Green Streets: grass with paving stones set in for
        # wheels (path_network sets `surface`). Its own kind, so
        # its own color, and the walk can name it.
        if s.get("surface") == "grass_pavers":
            kind += "_grass"
        street_lines.append({"id": s["id"], "kind": s.get("classification") or "street", "surface": s.get("surface"),
                             "width": s.get("row_width_m") or 4.0, "points": pts})
        for outer, holes in street_ground(pts, s.get("row_width_m") or 4.0, floors.get(f"{s['id']}_floor"), built, squares):
            try:
                wp = cq.Workplane("XY").polyline(outer).close()
                for hole in holes:
                    wp = wp.polyline(hole).close()
                street_solids.append((wp.extrude(STREET_THICKNESS_M), kind))
            except Exception:
                pass
    street_prov.close()

    # Activity nodes -- real point markers (P61 Small Public Squares, P124
    # Activity Pockets both produce these) that this renderer never drew at
    # all before now, not even as a missing sub-field: `Neighborhood.
    # activity_nodes` was never referenced anywhere in this file. Cheap
    # (21 real nodes on the clean_baseline fixture, vs. the 7,765 openings
    # that forced a real budget decision) -- a small square post, real
    # height, real footprint, colored by the node's own real `kind`
    # (ActivityKind, confirmed against the Rust enum -- see COLORS' own
    # comment). No design ambiguity worth agonizing over here the way
    # openings/interiors had real cost tradeoffs to weigh.
    activity_solids = []
    activity_glow_solids = []  # real "puddle of light" halos, one per real
    # ActivityNode -- see ACTIVITY_GLOW_RADIUS_M's own docstring. Deliberately
    # tagged with the SAME `f"activity_{kind}"` label the marker itself
    # uses (not a new COLORS entry) so a glow always matches its own real
    # marker's real color automatically; drawn with its own lower default
    # alpha (see render_isometric/render_interior_view/export_glb) rather
    # than a CONFIDENCE_ALPHA override, since this is a rendering choice
    # about a real point's glow, not a provenance/confidence signal.
    activity_prov = Provenance(activity_solids, activity_glow_solids)
    for a in nbhd.get("activity_nodes", []):
        activity_prov.mark(a)
        loc = a.get("location")
        if not loc:
            continue
        x, y = project(loc["lng"], loc["lat"], origin_lng, origin_lat)
        kind = a.get("kind") or "other"
        r = ACTIVITY_MARKER_RADIUS_M
        square = [(x - r, y - r), (x + r, y - r), (x + r, y + r), (x - r, y + r)]
        try:
            solid = cq.Workplane("XY").polyline(square).close().extrude(ACTIVITY_MARKER_HEIGHT_M)
            activity_solids.append((solid, f"activity_{kind}"))
        except Exception as e:
            print(f"  ! activity marker build failed: {e}", file=sys.stderr)
        try:
            # A 24-sided disc, not a true circle: OCC tessellates a circle
            # into ~500 vertices, and 86 of them were 1.3 MB of the GLB.
            glow = (
                cq.Workplane("XY")
                .polygon(24, 2 * ACTIVITY_GLOW_RADIUS_M)
                .extrude(ACTIVITY_GLOW_HEIGHT_M)
                .translate((x, y, 0))
            )
            activity_glow_solids.append((glow, f"activity_{kind}"))
        except Exception as e:
            print(f"  ! activity glow build failed: {e}", file=sys.stderr)
    activity_prov.close()

    _t0 = time.perf_counter()
    context_solids = load_context_buildings(context_path, origin_lng, origin_lat) if context_path else []
    t_context = time.perf_counter() - _t0

    print(
        f"  build_scene timing: extrude={t_extrude:.2f}s refill={t_refill:.2f}s roof={t_roof:.2f}s "
        f"opening_records={t_openings:.2f}s punch={t_punch:.2f}s glow={t_glow:.2f}s "
        f"interior={t_interior:.2f}s context={t_context:.2f}s"
    )

    return {
        "buildings": building_solids,
        "opening_decals": opening_decal_records,
        "interior_walls": interior_wall_solids,
        "window_glow": window_glow_records,
        "canopies": canopy_records,
        "wall_niches": wall_niche_records,
        "plazas": plaza_solids,
        "streets": street_solids,
        "ground": ground_solids,
        "sunk": [list(g.area.exterior.coords)[:-1] for g in sunk.values()],
        "transit": transit_solids,
        "transit_lines": transit_lines,
        "street_lines": street_lines,
        "trees": trees,
        "frontage": frontage_detail(nbhd, origin_lng, origin_lat),
        "activity_markers": activity_solids,
        "activity_glow": activity_glow_solids,
        "context": context_solids,
        "origin": (origin_lng, origin_lat),
        "punched_openings": punch_real_openings,
    }


# Lightened from the original near-black palette -- a flat #2b2620 fill
# with no shading reads as a solid silhouette with no readable form at
# real building-mass scale. Real per-face lighting (below) needs a base
# color with room to shade brighter/darker; near-black has nowhere to go.
COLORS = {
    "building_shaped": "#8a5a44",
    "building_unshaped": "#a3846a",
    "roof": "#5c3a2e",  # a real, darker shingled-roof brown -- distinct from
    # "building_shaped" but clearly related (same warm-brown family), not an
    # unrelated hue, matching "pocket"'s own reasoning above.
    "roof_flat": "#6d6a66",  # a membrane or gravel roof: the commonest greys
    # read off Ghent's own flat roofs (local pattern G3).
    "cornice": "#efeee8",  # Ghent's trim, when a house has no `finish` of its own
    "roof_garden": "#7a9a5e",  # a real garden green, deliberately unrelated
    # to the warm-brown roof/building family -- P118's own flat occupiable
    # roof is real planted/usable space, not another shade of shingle, and
    # should read as such at a glance.
    "canopy_arcade": "#c9a13f",  # a warm, sheltering gold -- P119's own
    # ground-level covered walkway, close to "plaza"'s own hue (both are
    # real public/pedestrian-facing surfaces) but distinct enough not to
    # be confused with the ground plane itself.
    "canopy_gallery": "#b8894a",  # same real family as canopy_arcade (P166
    # is the same covered-walkway geometry at upper stories) but a shade
    # darker/cooler -- reads as related, not identical, since a balcony
    # gallery isn't quite the same ground-level public space an arcade is.
    "wall_niche": "#9c7a5a",  # between "building_shaped" and "pocket" --
    # a real local wall bulge is part of the wall mass, not a separate
    # material, so it stays in the same warm-brown family, just a
    # distinguishable shade.
    "interior_wall": "#e8dfc8",  # a real, light plaster-like tone -- deliberately
    # far from the warm-brown exterior family so a real InteriorCell partition
    # reads as a distinct, interior element seen through the translucent shell,
    # not another shade of the same building mass.
    "floor_plate": "#9c9482",  # a real, gray-tan concrete-slab tone -- close
    # enough to "interior_wall" to read as part of the same real stacked-
    # interior system, distinct enough (cooler, grayer) not to be confused
    # with a vertical partition when seen edge-on between floors.
    "plaza": "#d9a441",
    "pocket": "#c9713f",  # warm, between "building_shaped" and "plaza" --
    # reads as related to both (it's carved from the one, opens onto the
    # other) rather than a third unrelated hue.
    "common": "#a3b18a",
    "park": "#86a35c",  # mown grass (local pattern G4): greener than "common",
    # so a long park reads as lawn between two paved streets
    "undecided": "#b8602a",
    "track_bed": "#6f8a52",  # P34's green track: grass between the rails
    "rail": "#8d939a",
    "platform": "#cfc8b8",
    "platform_canopy": "#2f4a52",
    "platform_post": "#2f4a52",
    "pond": "#3a3424",  # P64: blackwater, dark and tea-coloured, as in the cypress swamps at First Landing
    "stream": "#463e29",
    "boardwalk": "#8f7354",  # P64's boardwalks: weathered wood
    "channel": "#b1a794",  # the greens' stone (greens.py): the channels, the ramps down and the bridges' piers
    "ramp": "#bcae94",
    "culvert": "#a69c89",
    "throat": "#1d1a16",
    "pier": "#9b9384",
    "marsh": "#7c8148",  # P64: rushes and sedges, olive against the meadow
    "meadow": "#8ea85f",  # P172: grasses and flowers, a warmer, yellower green
    # than "common" (mown shared lawn) and the tree crowns above it.
    "local": "#6b6259",
    "pedestrian": "#9b8f7a",
    "local_grass": "#7d8c62",  # P51 Green Streets: grass with paving stones, so a
    "pedestrian_grass": "#8e9670",  # green-gray, still a lane apart from the meadow beside it.
    "street": "#6b6259",
    "context": "#5a5a5e",  # flat neutral gray -- deliberately duller than every
    # generated-site color so real Overture context reads as backdrop, not
    # competes with the pattern-language buildings it's surrounding.
    "opening_window": WINDOW_COLOR,
    "opening_window_courtyard": COURTYARD_WINDOW_COLOR,
    "opening_door": DOOR_COLOR,
    "window_glow": "#ffcf6b",  # a warm, lamp-like gold -- deliberately far
    # brighter/warmer than WINDOW_COLOR (the pane frame itself) so the real
    # glow pane behind a punched WINDOW opening reads as an interior light
    # source, not another shade of glass. Paired with a real glTF
    # emissiveFactor in export_glb's post-process so it actually emits in
    # the interactive <model-viewer>, not just a flat-lit gold triangle.
    # ActivityNode markers -- one real color per ActivityKind variant
    # (street-smarts-core::nir::ActivityKind, `#[serde(rename_all =
    # "snake_case")]`, confirmed directly against the Rust enum, not
    # guessed) -- deliberately a saturated, un-earthy palette distinct
    # from the site's own warm massing colors, since these are meant to
    # read as point markers, not blend into the buildings/ground.
    "activity_commerce": "#c2542f",
    "activity_civic": "#2e6b4f",
    "activity_transit": "#4f7d96",
    "activity_school": "#b8933a",
    "activity_worship": "#7a5ea8",
    "activity_health": "#c23f5a",
    "activity_other": "#8a8a8a",
}

# Confidence coloring: a real per-kind alpha OVERRIDE (checked before a
# group's own default alpha, see draw_solid_group/export_glb) for the two
# real kinds this schema itself already flags as less certain than
# everything else it draws, rather than inventing a new confidence signal
# on top of the data:
#   - "building_unshaped": a real P95 pad P107 never got around to
#     shaping into a real Building -- a massing-box GUESS at the height
#     P96 assigned, not a real p107_wings_of_light footprint. Currently
#     0 of these appear on any real fixture this repo ships (P107 reaches
#     every real pad on clean_baseline/cluster_interior/barrio_mallcore
#     as of when this was added, confirmed directly) -- this is a real,
#     already-modeled distinction the render has simply never had a
#     reason to show yet, not a hypothetical one added preemptively for
#     its own sake.
#   - "undecided": a real P37/P108 open-space parcel whose own real
#     `kind` field is literally the string "undecided" -- not a color
#     choice, an actual value this schema's own pipeline can produce
#     when a parcel hasn't been assigned a real use yet.
# A GHOSTLIER (lower) alpha than the group's own default reads, without a
# legend, as "less solid, less finished, less certain" -- the same
# intuition a viewer already brings to a half-transparent object, applied
# honestly to something the pipeline itself hasn't fully decided.
CONFIDENCE_ALPHA = {
    "building_unshaped": 0.45,
    "undecided": 0.4,
}

# Two-light setup, not one. A single directional light leaves every face
# NOT facing it at flat ambient -- with a mostly-boxy massing scene that's
# roughly half the visible surfaces reading as a dark, formless silhouette.
# KEY is the main sun-like light (matches the isometric camera, elev=35,
# azim=-60, so the faces facing the viewer catch the strongest highlight).
# FILL comes from roughly the opposite side, weaker, so the shadow side
# still reveals real form (a wall, a corner, a courtyard notch) instead of
# going flat -- the same key+fill logic a real architectural render uses.
KEY_LIGHT_DIR = np.array([-0.45, -0.35, 0.82])
KEY_LIGHT_DIR = KEY_LIGHT_DIR / np.linalg.norm(KEY_LIGHT_DIR)
FILL_LIGHT_DIR = np.array([0.55, 0.45, 0.35])
FILL_LIGHT_DIR = FILL_LIGHT_DIR / np.linalg.norm(FILL_LIGHT_DIR)
AMBIENT = 0.28      # floor brightness even where neither light reaches
KEY_DIFFUSE = 0.55  # brightness added for faces facing the key light
FILL_DIFFUSE = 0.30  # brightness added for faces facing the fill light


def solid_to_triangles(solid):
    """Tessellate a cadquery solid into (vertices, triangle-index) via its
    underlying OCC shape."""
    shape = solid.val() if hasattr(solid, "val") else solid
    vertices, triangles = shape.tessellate(0.5)
    verts = np.array([(v.x, v.y, v.z) for v in vertices])
    tris = np.array(triangles)
    return verts, tris


def shade_faces(face_verts, base_hex, alpha):
    """Per-triangle Lambertian shading (key + fill) + translucency: one
    RGBA color per face, computed from that face's own normal against BOTH
    lights. This is what actually reveals building form (which walls face
    which light, which don't) instead of every face reading as the same
    flat silhouette color -- and the fill light means the shadow side
    still shows real form instead of going flat."""
    base_rgb = np.array(mcolors.to_rgb(base_hex))
    v0, v1, v2 = face_verts[:, 0], face_verts[:, 1], face_verts[:, 2]
    normals = np.cross(v1 - v0, v2 - v0)
    norms = np.linalg.norm(normals, axis=1, keepdims=True)
    norms[norms < 1e-9] = 1.0
    normals = normals / norms
    key = np.clip(normals @ KEY_LIGHT_DIR, 0.0, None)
    fill = np.clip(normals @ FILL_LIGHT_DIR, 0.0, None)
    intensity = AMBIENT + KEY_DIFFUSE * key + FILL_DIFFUSE * fill
    intensity = np.clip(intensity, 0.0, 1.15)  # small overshoot allowed for a real specular-ish highlight
    rgb = np.clip(base_rgb[None, :] * intensity[:, None], 0.0, 1.0)
    rgba = np.concatenate([rgb, np.full((len(rgb), 1), alpha)], axis=1)
    return rgba


def draw_solid_group(ax, items, alpha, bounds_accum=None, edgecolor="#f6f3ed22", linewidth=0.2, sort_zpos=None):
    """Tessellate and draw one real `(solid, kind)` list onto `ax` --
    shared by `render_isometric` and `render_interior_view` so both draw
    real geometry through the exact same shading/coloring path, not two
    copies that could quietly drift apart. `bounds_accum`, if given, is
    the SAME camera-framing accumulation list `render_isometric` already
    used (an `append`-only list of vertex arrays) -- `render_interior_view`
    passes `None` since it frames its own fixed, tight bounds instead of
    fitting the whole scene.

    `edgecolor`/`linewidth` are overridable because a real boolean-punched
    solid (`punch_openings`) tessellates into far more triangles than a
    plain extrusion -- the SAME faint per-triangle edge that reads as a
    clean outline on a simple massing box turns into visible wireframe
    clutter once there are real punched-opening facets to outline too
    (confirmed visually, not assumed -- see the git history around when
    `punch_real_openings` was added). `render_isometric` passes a fainter
    edge for the buildings group specifically when `scene["punched_
    openings"]` is set.

    Alpha is looked up per solid via `CONFIDENCE_ALPHA`, falling back to
    this call's own `alpha` -- a real "building_unshaped"/"undecided" kind
    (see that dict's own docstring) reads ghostlier than its neighbors
    within the SAME group, instead of every kind in a group sharing one
    flat opacity regardless of how certain the pipeline actually was.

    `sort_zpos` pins the group's place in mplot3d's back-to-front order. A
    flat slab otherwise sorts by its nearest point, so a big square drew
    over the trees and markers standing in it; ground layers pass a z far
    below grade (the lower, the earlier they're drawn).
    """
    for piece in items:
        solid, kind = piece
        try:
            verts, tris = solid_to_triangles(solid)
        except Exception as e:
            print(f"  ! tessellate failed: {e}", file=sys.stderr)
            continue
        face_verts = verts[tris]
        base_hex = piece_color(piece, kind)
        rgba = shade_faces(face_verts, base_hex, CONFIDENCE_ALPHA.get(kind, alpha))
        poly = Poly3DCollection(face_verts, facecolors=rgba, edgecolor=edgecolor, linewidth=linewidth)
        if sort_zpos is not None:
            poly.set_sort_zpos(sort_zpos)
        ax.add_collection3d(poly)
        if bounds_accum is not None:
            bounds_accum.append(verts)


def draw_trees(ax, trees, center=None, radius=None):
    """P171's trees as low-poly meshes, one collection per tree so mplot3d
    sorts each against the buildings. Same transforms the GLB instances
    (pack_glb.tree_instances), with the 20-face crown. `center`/`radius`
    (local metres) keep only the trees near an interior view."""
    if center is not None:
        trees = [t for t in trees if math.hypot(t["x"] - center[0], t["y"] - center[1]) <= radius]
    if not trees:
        return
    crown_p, _ = pack_glb.unit_crown(subdivide=False)
    trunk_p, _ = pack_glb.unit_trunk()
    inst = pack_glb.tree_instances(trees)
    trunk_rgb = mcolors.to_rgb(pack_glb.TREE_TRUNK_COLOR)

    def place(p, scale, trans, rot):
        yaw = 2 * math.atan2(rot[1], rot[3])
        c, s = math.cos(yaw), math.sin(yaw)
        q = p * scale
        g = np.stack([c * q[:, 0] + s * q[:, 2], q[:, 1], -s * q[:, 0] + c * q[:, 2]], axis=1) + trans
        return np.stack([g[:, 0], -g[:, 2], g[:, 1]], axis=1).reshape(-1, 3, 3)  # glTF axes back to x east, y north, z up

    for i, t in enumerate(trees):
        crown = place(crown_p, inst["crown_s"][i], inst["crown_t"][i], inst["rot"][i])
        trunk = place(trunk_p, inst["trunk_s"][i], inst["trunk_t"][i], inst["rot"][i])
        shade = 0.85 + 0.3 * pack_glb._hash01(t["id"], "shade")
        crown_rgb = tuple(min(1.0, v * shade) for v in mcolors.to_rgb(pack_glb.crown_color(t)))
        faces = np.concatenate([trunk, crown])
        rgba = np.concatenate([shade_faces(trunk, trunk_rgb, 1.0), shade_faces(crown, crown_rgb, 0.97)])
        ax.add_collection3d(Poly3DCollection(faces, facecolors=rgba, edgecolor="none"))


def draw_opening_decals(ax, records, alpha=0.95, bounds_accum=None):
    """Flat, unshaded quads (no cadquery/OCC involved at all -- see this
    file's own module doc for why a real boolean punch was replaced with
    this) -- grouped by `color_key` since `shade_faces`/a single
    `Poly3DCollection` call needs one color per call, and window/
    courtyard-window/door each carry a real, distinct color (matching
    `render_largest_building_floors`'s own 2D convention). Shared by
    `render_isometric` and `render_interior_view` -- see `draw_solid_
    group`'s own docstring for why."""
    if not records:
        return
    by_color = {}
    for placement, color_key in records:
        by_color.setdefault(color_key, []).append(opening_quad_corners(placement))
    for color_key, quads in by_color.items():
        face_verts = np.array(quads)  # (n, 4, 3)
        base_rgb = np.array(mcolors.to_rgb(COLORS.get(color_key, "#999999")))
        rgba = np.tile(np.append(base_rgb, alpha), (len(quads), 1))
        poly = Poly3DCollection(face_verts, facecolors=rgba, edgecolor="none")
        ax.add_collection3d(poly)
        if bounds_accum is not None:
            bounds_accum.append(face_verts.reshape(-1, 3))


def render_isometric(scene, out_path, title):
    fig = plt.figure(figsize=(10, 10))
    ax = fig.add_subplot(111, projection="3d")
    fig.patch.set_facecolor("#2a2a2e")
    ax.set_facecolor("#2a2a2e")

    # Camera-framing bounds accumulate here as each group is actually
    # drawn, instead of a SECOND full pass re-tessellating every
    # street/plaza/building solid again afterward just to find min/max --
    # that used to mean every real OpenCascade tessellation in this
    # function ran twice. `context` is deliberately excluded (see its own
    # comment below, unchanged) -- only calls that pass a real
    # `bounds_accum` list contribute.
    bounds_verts = []

    def add_group(items, alpha, for_bounds=False, **kwargs):
        draw_solid_group(ax, items, alpha, bounds_accum=bounds_verts if for_bounds else None, **kwargs)

    def add_opening_decals(records, alpha=0.95, for_bounds=True):
        draw_opening_decals(ax, records, alpha, bounds_accum=bounds_verts if for_bounds else None)

    # Real surrounding buildings first, most translucent of anything in the
    # scene -- backdrop, not subject. Camera framing below is deliberately
    # NOT widened to fit context (see load_context_buildings' own docstring):
    # it renders within whatever's already visible around the generated
    # site, cropped at the edges, rather than shrinking our own buildings to
    # fit a wider radius every time this scenario's baseline is compared.
    add_group(scene.get("context", []), alpha=0.45)

    # Translucent enough to read overlapping massing/depth, not so
    # translucent the scene turns to fog -- streets/plazas thinnest (they're
    # ground-plane slabs, least important to see "through"), buildings the
    # most opaque single layer but still see-through against neighbors.
    # The ground layers first and in a fixed order (meadow, squares,
    # streets) -- see draw_solid_group's `sort_zpos`.
    add_group(scene.get("ground", []), alpha=1.0, sort_zpos=-3000)
    add_group(scene.get("transit", []), alpha=1.0)
    add_group(scene["streets"], alpha=0.55, for_bounds=True, sort_zpos=-1000)
    add_group(scene["plazas"], alpha=0.6, for_bounds=True, sort_zpos=-2000)

    # A real `interior_walls` layer (only ever non-empty when a caller
    # opted into `include_interior_walls`, see build_scene's own
    # docstring) changes what the exterior shell is FOR: normally it's the
    # subject, drawn near-opaque; with real partitions to show, it becomes
    # a translucent shell so the partitions read as visible interior
    # structure rather than being hidden inside solid mass. Every existing
    # scenario leaves `interior_walls` empty, so `buildings_alpha` stays
    # 0.82 and this whole render is byte-for-byte what it always was.
    interior_walls = scene.get("interior_walls", [])
    punched = scene.get("punched_openings", False)
    # A real punched-through shell doesn't need translucency to read as
    # "see-through" at all -- the real punched voids already ARE the
    # window, the same way a real building's own walls are opaque and
    # its windows are the only real openings. Solid (not fully 1.0 --
    # kept just shy of opaque so the interior_walls layer below still has
    # a hint of read through an open punch at a glancing angle) once
    # there's a real hole to look through instead of a translucency hack
    # standing in for one.
    buildings_alpha = 0.97 if punched else (0.35 if interior_walls else 0.82)
    add_group(
        scene["buildings"], alpha=buildings_alpha, for_bounds=True,
        # See draw_solid_group's own docstring for why punched geometry
        # gets a near-invisible edge instead of the usual faint outline.
        edgecolor=("#f6f3ed08" if punched else "#f6f3ed22"),
    )
    add_opening_decals(scene.get("opening_decals", []))
    add_group(interior_walls, alpha=0.95, for_bounds=True)
    # Real warm panes sitting just inside each punched WINDOW void (empty
    # unless `punch_real_openings`, see window_glow_solids' own docstring)
    # -- drawn near-opaque so they read as a lit interior even against the
    # near-solid punched shell above, not a translucency trick.
    add_group(scene.get("window_glow", []), alpha=0.95, for_bounds=False)
    # Real P119/P166 canopies and P160 wall niches -- independent of
    # punch_real_openings, always drawn when present.
    add_group(scene.get("canopies", []), alpha=0.9, for_bounds=True)
    add_group(scene.get("wall_niches", []), alpha=0.9, for_bounds=False)
    # A soft ground-level halo under each real ActivityNode marker, drawn
    # BEFORE the marker itself so the opaque post sits on top of its own
    # glow rather than hiding it -- see ACTIVITY_GLOW_RADIUS_M's own
    # docstring for why this reads as real human activity/life, not
    # invented data (the marker's own real kind/location, just a second,
    # lower-alpha layer of the SAME real point).
    add_group(scene.get("activity_glow", []), alpha=0.3, for_bounds=False)
    add_group(scene.get("activity_markers", []), alpha=0.95, for_bounds=True)
    draw_trees(ax, scene.get("trees", []))

    all_verts = np.concatenate(bounds_verts, axis=0)
    xmin, ymin, zmin = all_verts.min(axis=0)
    xmax, ymax, zmax = all_verts.max(axis=0)
    max_range = max(xmax - xmin, ymax - ymin, 60) / 2
    cx, cy = (xmax + xmin) / 2, (ymax + ymin) / 2
    ax.set_xlim(cx - max_range, cx + max_range)
    ax.set_ylim(cy - max_range, cy + max_range)
    z_span = max(zmax, 20)
    ax.set_zlim(0, z_span)
    # A fixed z-aspect (this used to be a hardcoded 0.25) doesn't know how
    # wide the site actually is -- on a site whose xy footprint is much
    # larger than its building heights (the normal case: ~500m site,
    # ~15-20m buildings), 0.25 exaggerates height by 5-6x relative to true
    # scale, which is exactly what read as "weirdly tall" buildings that
    # were, in the real data, ordinary 4-story proportions. Compute the
    # TRUE proportional aspect from this scene's own real extents, then
    # apply a modest, fixed exaggeration (buildings still need to read as
    # taller-than-a-pancake at this zoomed-out a view) instead of a guess
    # that happened to fit one previous scene's proportions and not others.
    true_z_aspect = z_span / (2 * max_range)
    HEIGHT_EXAGGERATION = 2.5
    z_aspect = min(0.35, true_z_aspect * HEIGHT_EXAGGERATION)
    ax.set_box_aspect((1, 1, z_aspect))
    ax.view_init(elev=35, azim=-60)
    ax.set_axis_off()
    ax.set_title(title, fontsize=13, color="#f6f3ed")
    fig.tight_layout()
    fig.savefig(out_path, dpi=140, facecolor=fig.get_facecolor())
    plt.close(fig)
    print(f"wrote {out_path}")


INTERIOR_VIEW_RADIUS_M = 9.0  # how far the tight interior-view camera
# frames in every direction from its own aim point -- big enough to show
# the room the camera sits in AND real geometry past the exterior wall
# (plaza/street/neighboring building), small enough to stay a real close-
# up, not another wide shot of the whole cluster.
WINDOW_NEAR_ROOM_M = 1.5  # how close a real window's own placed position
# must land to an InteriorCell's own boundary to count as belonging to
# THAT room -- generous vs a real wall's own thickness/reveal, tight
# enough that a window on a completely different part of a large real
# building's facade doesn't get attributed to a room it doesn't border.


def interior_view_candidates(nbhd, origin_lng, origin_lat, max_views=2):
    """Pick up to `max_views` real (building, cell, floor_idx) rooms to
    frame an "inside looking out" shot around -- real p127_intimacy_
    gradient InteriorCell data, not staged positions. Prefers each real
    building's own "entrance" cell (`kind == "entrance"`, the one this
    schema itself already treats as the public-facing room -- see
    p110_main_entrance/p127's own docs) since that's the cell most likely
    to sit against a real exterior wall with real p221 window/door
    openings on it; falls back to the minimum-depth cell when a building
    has no cell tagged "entrance". Always floor 0 -- the one real floor
    p127 itself computed a layout for (see interior_partition_solids' own
    docstring for why every OTHER floor in the render is the same real
    layout, just repeated).

    Ranks candidate buildings by real height (tallest first) -- the
    tallest real building in a cluster is also the one `p117_sheltering_
    roof` gives the most real interior volume above these rooms, so its
    own shot has the most real context. Returns a list of dicts with keys
    `building`, `cell`, `floor_idx`, `room_xy` (real cell centroid, local
    meters), `outward_xy` (real unit direction to aim the camera along --
    `_best_interior_view_direction`'s own pick, biased toward a real
    p221 window on this room's own wall when one exists, not simply the
    wall's own outward normal; see that function's own docstring for the
    full scoring) -- empty if no building in `nbhd` carries any real
    `interior_cells`.
    """
    candidates = []
    ranked = sorted(
        (b for b in nbhd.get("buildings", []) if b.get("interior_cells")),
        key=lambda b: b.get("height_m") or 0.0,
        reverse=True,
    )
    for b in ranked[:max_views]:
        cells = b["interior_cells"]
        cell = next((c for c in cells if c.get("kind") == "entrance"), None)
        if cell is None:
            cell = min(cells, key=lambda c: c.get("depth", 1.0))
        outer_xy = ring_to_xy(b["polygon"]["outer"], origin_lng, origin_lat)
        cell_xy = ring_to_xy(cell["polygon"]["outer"], origin_lng, origin_lat)
        if len(outer_xy) < 3 or len(cell_xy) < 3:
            continue
        ccx = sum(p[0] for p in cell_xy) / len(cell_xy)
        ccy = sum(p[1] for p in cell_xy) / len(cell_xy)
        # The room's own real exterior-facing edge -- a depth-0 InteriorCell
        # is built from a strip against the building's own outer ring (see
        # p127_intimacy_gradient's own module doc), so one of its own edges
        # runs along (or very near) the ring. Found by real point-to-segment
        # distance from each of the cell's own edge midpoints to the ring
        # (`_min_dist_point_to_ring`), not by requiring exact vertex
        # coincidence (`shared_boundary`'s own technique, tried first here
        # and confirmed to miss real cases: any building whose depth-0 band
        # is built as an inset offset rather than a literal ring-vertex
        # reuse has NO exactly-coincident edge, even though it obviously
        # still has a real wall side). Its outward normal is the real wall
        # direction this shot should face -- far more reliable than a
        # building-centroid-to-room-centroid guess, which pointed the wrong
        # way whenever a room's own real shape wasn't centered on its
        # building (confirmed visually: the centroid heuristic framed a
        # shot looking almost edge-on down a long real facade instead of
        # through it).
        n = len(cell_xy)
        best = None
        for i in range(n):
            ax, ay = cell_xy[i]
            bx, by = cell_xy[(i + 1) % n]
            # Skip degenerate (near-zero-length) edges outright -- a real
            # ring can carry a repeated vertex (confirmed on the real
            # fixture: one InteriorCell ring had an exact duplicate point),
            # and a zero-length "edge" trivially has distance 0 to itself,
            # which would otherwise always win the comparison below without
            # being a real wall side at all.
            if math.hypot(bx - ax, by - ay) < 1e-6:
                continue
            mx, my = (ax + bx) / 2, (ay + by) / 2
            d = _min_dist_point_to_ring(mx, my, outer_xy)
            if best is None or d < best[0]:
                best = (d, ax, ay, bx, by)
        if best is None:
            continue
        _, ex1, ey1, ex2, ey2 = best
        edx, edy = ex2 - ex1, ey2 - ey1
        edge_len = math.hypot(edx, edy)
        nx, ny = edy / edge_len, -edx / edge_len  # perpendicular to the edge
        if (ccx - (ex1 + ex2) / 2) * nx + (ccy - (ey1 + ey2) / 2) * ny > 0:
            nx, ny = -nx, -ny  # point AWAY from the room's own centroid

        # Real p221_natural_doors_and_windows window openings that sit ON
        # this room's own exterior wall -- the SAME real opening_placement
        # numbers punch_openings uses, filtered to real WINDOWS (not
        # doors -- a "look out" shot aimed at a door doesn't show the
        # outside) on the ground floor (this room's own real floor), whose
        # own real position lands close enough to this room's real
        # boundary (`WINDOW_NEAR_ROOM_M`) to belong to it and not some
        # other room sharing the same building. Real directions toward
        # each, from this room's own centroid -- see
        # `_best_interior_view_direction`'s own docstring for how these
        # bias the final camera direction toward an ACTUAL window.
        outer_sign = polygon_signed_area2_m2(outer_xy)
        window_dirs = []
        for o in b.get("openings") or []:
            if o.get("on_hole") or o.get("kind") in DOOR_KINDS or o.get("floor", 0) != 0:
                continue
            placement = opening_placement(outer_xy, outer_sign, o)
            if placement is None:
                continue
            wx, wy = placement[0], placement[1]
            if _min_dist_point_to_ring(wx, wy, cell_xy) > WINDOW_NEAR_ROOM_M:
                continue
            wdx, wdy = wx - ccx, wy - ccy
            wdist = math.hypot(wdx, wdy)
            if wdist > 1e-6:
                window_dirs.append((wdx / wdist, wdy / wdist))

        view_dir, view_dist = _best_interior_view_direction(ccx, ccy, cell_xy, (nx, ny), window_dirs=window_dirs)
        # A camera radius sized to the real open space in the chosen
        # direction -- a fixed radius either sat inside a solid (a shallow
        # real room) or pulled back out of the room entirely (a deep real
        # one), confirmed on both real candidate rooms in this fixture.
        # Clamped to a sane real range either way.
        radius_m = max(1.5, min(8.0, view_dist * 0.55))
        candidates.append({
            "building": b, "cell": cell, "floor_idx": 0,
            "room_xy": (ccx, ccy), "outward_xy": view_dir, "radius_m": radius_m,
        })
    return candidates


INTERIOR_VIEW_EYE_HEIGHT_M = 1.6  # a plausible real eye height, matching
# INTERIOR_VIEW_RADIUS_M's own "plausible, honestly labeled" category.


def interior_camera_views(candidates):
    """Real `<model-viewer>` `camera-target`/`camera-orbit` strings for
    each `interior_view_candidates` entry -- lets a real hardware-
    accelerated WebGL camera be placed inside the SAME real `.glb` this
    file already publishes, instead of this file trying to fake a
    perspective render itself (`render_interior_view`'s own mplot3d
    camera has no true free eye position -- see its own docstring). The
    caller (the gallery page) still does the actual rendering; this is
    just real numbers, honestly derived from the same real room data.

    `export_glb`'s own root node carries a real -90-degree rotation about
    X (`cadquery`'s own Z-up-to-glTF-Y-up convention, confirmed by reading
    the exported `.glb`'s own node transform directly, not assumed) --
    `(x_local, y_local, z_local) -> (x_local, z_local, -y_local)` -- so
    every real local coordinate here is run through that same mapping
    before being handed to model-viewer, which places its camera in the
    GLB's own final (post-rotation) space.

    `theta`/`phi` follow model-viewer's own real spherical convention
    (confirmed directly against a live model-viewer instance via a
    headless-browser screenshot, not assumed from documentation alone):
    at `phi=90deg` the camera sits at `target + radius * (sin(theta), 0,
    cos(theta))`, so a camera meant to sit on the ROOM's own interior side
    of `direction_xy` (looking back along it) needs `theta = atan2(-dx,
    dy)`. `phi=82deg` (not a literal 90) tilts the camera very slightly
    down from dead-level -- an eye-level view reads as looking slightly
    into the floor/room rather than dead flat at the horizon, confirmed
    against the same live screenshots.
    """
    views = []
    for c in candidates:
        rx, ry = c["room_xy"]
        dirx, diry = c["outward_xy"]
        floor_z = c["floor_idx"] * FLOOR_TO_FLOOR_M
        target_gltf = (rx, floor_z + INTERIOR_VIEW_EYE_HEIGHT_M, -ry)
        theta_deg = math.degrees(math.atan2(-dirx, diry)) % 360
        views.append({
            "building_id": c["building"]["id"],
            "camera_target": f"{target_gltf[0]:.2f}m {target_gltf[1]:.2f}m {target_gltf[2]:.2f}m",
            "camera_orbit": f"{theta_deg:.1f}deg 82deg {c['radius_m']:.2f}m",
        })
    return views


def render_interior_view(scene, candidate, out_path, title):
    """A tight-cropped camera around ONE real interior room, aimed toward
    its own real exterior wall -- real geometry only (the same solids
    `render_isometric` draws), no synthetic room, no invented furniture or
    vantage point beyond where this real InteriorCell actually sits.

    Not a true first-person perspective render -- mplot3d's camera always
    orbits the CENTER of the current axis limits at a fixed elev/azim, it
    has no free eye position independent of that. The "inside looking
    out" effect here comes entirely from framing: axis limits cropped
    tightly around one real room (see `INTERIOR_VIEW_RADIUS_M`), a low
    `elev` (near eye level, not the wide-shot `elev=35` `render_isometric`
    uses), and `azim` aimed along the room's own real outward direction --
    an honest technique given the tool, not a claim this is raytraced.
    """
    fig = plt.figure(figsize=(10, 10))
    ax = fig.add_subplot(111, projection="3d")
    fig.patch.set_facecolor("#2a2a2e")
    ax.set_facecolor("#2a2a2e")

    draw_solid_group(ax, scene.get("interior_walls", []), alpha=0.95)
    # Solid once real punches exist, matching render_isometric/export_glb's
    # own real reasoning: a real punched void is the real "see through"
    # mechanism now, an opaque wall around it is just a real wall. (An
    # earlier version of this tuning kept a low, partial alpha even for
    # punched geometry -- measured worse close up, since this camera sits
    # near enough that partial alpha accumulates across many overlapping
    # near-grazing faces into a murky flat wash rather than a clean
    # nearest-face read; full opacity removes that accumulation
    # entirely.)
    punched = scene.get("punched_openings", False)
    draw_solid_group(
        ax, scene["buildings"], alpha=(0.97 if punched else 0.3),
        edgecolor=("#f6f3ed08" if punched else "#f6f3ed22"),
    )
    draw_opening_decals(ax, scene.get("opening_decals", []), alpha=0.95)
    # Same real warm panes render_isometric draws -- at this close range
    # they're what makes a punched WINDOW void read as a lit room beyond,
    # not just a dark hole in the shell.
    draw_solid_group(ax, scene.get("window_glow", []), alpha=0.95)
    draw_solid_group(ax, scene.get("canopies", []), alpha=0.9)
    draw_solid_group(ax, scene.get("wall_niches", []), alpha=0.9)
    draw_solid_group(ax, scene.get("plazas", []), alpha=0.5)
    draw_solid_group(ax, scene.get("activity_glow", []), alpha=0.3)
    draw_solid_group(ax, scene.get("activity_markers", []), alpha=0.85)

    (rx, ry) = candidate["room_xy"]
    (dirx, diry) = candidate["outward_xy"]
    # Aim at the room's own real centroid, not offset toward the exterior
    # wall -- an InteriorCell's own real depth band is often only a few
    # meters deep (confirmed on the real fixture: as little as ~5m), so
    # any offset large enough to matter relative to `INTERIOR_VIEW_RADIUS_M`
    # already lands past the real wall, pressing the framed box up against
    # a single wall face instead of showing the room. Centering on the
    # room itself, with `INTERIOR_VIEW_RADIUS_M` wide enough to reach past
    # the exterior wall on its own, reads as standing inside looking out.
    floor_z = candidate["floor_idx"] * FLOOR_TO_FLOOR_M
    ax.set_xlim(rx - INTERIOR_VIEW_RADIUS_M, rx + INTERIOR_VIEW_RADIUS_M)
    ax.set_ylim(ry - INTERIOR_VIEW_RADIUS_M, ry + INTERIOR_VIEW_RADIUS_M)
    # Vertical range: one real story (floor to the plate/roof above it),
    # not a fraction of the horizontal radius -- the room's own real
    # floor-to-floor height is the honest vertical extent to show, matching
    # what `interior_partition_solids` actually built at this floor.
    z_lo, z_hi = floor_z, floor_z + FLOOR_TO_FLOOR_M
    ax.set_zlim(z_lo, z_hi)
    # True proportional aspect (same technique render_isometric uses) --
    # a flat (1, 1, 1) cube here stretched the real ~3.5m vertical range to
    # match the ~18m horizontal one, which is what made the first version
    # of this shot look like it was pressed flat against a single wall.
    z_aspect = (z_hi - z_lo) / (2 * INTERIOR_VIEW_RADIUS_M)
    ax.set_box_aspect((1, 1, z_aspect))
    # Camera sits opposite the room's own outward direction, looking
    # toward it -- see this function's own docstring for mplot3d's
    # orbit-around-axis-center camera model.
    azim = math.degrees(math.atan2(-diry, -dirx))
    ax.view_init(elev=8, azim=azim)
    ax.set_axis_off()
    ax.set_title(title, fontsize=13, color="#f6f3ed")
    fig.tight_layout()
    fig.savefig(out_path, dpi=140, facecolor=fig.get_facecolor())
    plt.close(fig)
    print(f"wrote {out_path}")


GLTF_CHUNK_TYPE_JSON = 0x4E4F534A  # "JSON" little-endian, glTF 2.0 binary container spec
GLTF_CHUNK_TYPE_BIN = 0x004E4942  # "BIN\0" little-endian, same spec


def add_emissive_glow(glb_path, name_suffix, emissive_rgb=(1.0, 0.82, 0.42), emissive_strength=3.0):
    """Post-process a `.glb` cadquery already wrote, IN PLACE, giving a real
    glTF emissive material to every material referenced by a node/mesh
    whose own name ends in `name_suffix` -- cadquery's `cq.Color` (the API
    `export_glb`'s own main loop uses for every material) has no emissive
    field at all, only PBR baseColor/metallic/roughness, so a
    `window_glow` pane exported through that path alone is just an
    unusually bright gold triangle -- lit, not GLOWING, in any real PBR
    viewer (confirmed empirically: `cq.Assembly`/pygltflib's own writer
    exposes no emissive kwarg anywhere in `add()`/`save()`).

    Parses the real binary glTF container directly -- 12-byte header, one
    JSON chunk, one BIN chunk (glTF 2.0 spec) -- rather than pulling in a
    second glTF-writing dependency just for this one field: cadquery
    already wrote a fully valid file, this only edits its JSON chunk's
    `materials`/`extensionsUsed` and re-serializes, leaving the BIN chunk
    (all real vertex data) untouched.

    Confirmed directly (a throwaway two-box `cq.Assembly.save`, not
    assumed) that `asm.add(solid, name=...)` puts that exact name on BOTH
    the scene node and its mesh -- this matches nodes, since a node is
    what a name suffix like `_window_glow` (this file's own
    `f"{group}_{n_added}_{kind}"` mesh-naming convention, `group ==
    kind == "window_glow"` for every real glow pane) always uniquely
    identifies here, with no risk of an unrelated kind's mesh sharing a
    node accidentally.

    `KHR_materials_emissive_strength` (not a raw `emissiveFactor` alone,
    which core glTF clamps to [0,1] per channel) is what gives a real
    viewer's tone-mapping something to actually bloom -- `emissiveFactor`
    capped at 1.0 alone reads as merely "a bit lit", not "glowing",
    confirmed against a real <model-viewer> screenshot before this
    extension was added.
    """
    with open(glb_path, "rb") as f:
        data = f.read()

    magic, version, total_length = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67:  # "glTF"
        raise ValueError(f"{glb_path} is not a binary glTF file")

    offset = 12
    json_chunk = None
    bin_chunk = None
    while offset < total_length:
        chunk_length, chunk_type = struct.unpack_from("<II", data, offset)
        chunk_data = data[offset + 8: offset + 8 + chunk_length]
        if chunk_type == GLTF_CHUNK_TYPE_JSON:
            json_chunk = chunk_data
        elif chunk_type == GLTF_CHUNK_TYPE_BIN:
            bin_chunk = chunk_data
        offset += 8 + chunk_length

    if json_chunk is None:
        raise ValueError(f"{glb_path} has no JSON chunk")

    doc = json.loads(json_chunk.decode("utf-8"))

    nodes = doc.get("nodes", [])
    meshes = doc.get("meshes", [])
    glow_material_indices = set()
    for node in nodes:
        if not node.get("name", "").endswith(name_suffix):
            continue
        mesh_idx = node.get("mesh")
        if mesh_idx is None:
            continue
        for prim in meshes[mesh_idx].get("primitives", []):
            mat_idx = prim.get("material")
            if mat_idx is not None:
                glow_material_indices.add(mat_idx)

    if not glow_material_indices:
        return  # this GLB has nothing named this way -- leave it untouched

    materials = doc.get("materials", [])
    for idx in glow_material_indices:
        mat = materials[idx]
        mat["emissiveFactor"] = list(emissive_rgb)
        mat.setdefault("extensions", {})["KHR_materials_emissive_strength"] = {
            "emissiveStrength": emissive_strength,
        }

    ext_used = doc.setdefault("extensionsUsed", [])
    if "KHR_materials_emissive_strength" not in ext_used:
        ext_used.append("KHR_materials_emissive_strength")

    new_json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    new_json_bytes += b" " * ((-len(new_json_bytes)) % 4)  # glTF spec: JSON chunk pads with 0x20

    out = bytearray()
    out += struct.pack("<III", magic, version, 0)  # total length patched below
    out += struct.pack("<II", len(new_json_bytes), GLTF_CHUNK_TYPE_JSON)
    out += new_json_bytes
    if bin_chunk is not None:
        out += struct.pack("<II", len(bin_chunk), GLTF_CHUNK_TYPE_BIN)
        out += bin_chunk  # already spec-padded to 4 bytes by cadquery's own writer
    struct.pack_into("<I", out, 8, len(out))

    with open(glb_path, "wb") as f:
        f.write(bytes(out))


def export_glb(scene, out_path):
    """Export the full scene as a single binary glTF (.glb) -- a real,
    colored 3D model any standard viewer can open (web three.js/
    `<model-viewer>`, Blender, VS Code's built-in 3D preview, online glTF
    viewers) directly, without re-running the Rust pipeline or cadquery to
    look at it again.

    Uses the SAME `scene["buildings"]` `render_isometric` does now --
    unlike the ORIGINAL version of this function, which had to fall back
    to a separate, plain (unpunched) massing list because cadquery's GLTF
    writer re-tessellates straight from the BREP geometry with no way to
    request a coarser mesh (`Assembly.save`'s own `tolerance`/
    `angularTolerance` kwargs, and manually calling `shape.tessellate()`
    at a coarser value before `asm.add()`, both produced byte-identical
    output regardless of the value passed -- confirmed directly, not
    assumed). Measured at the time: `clean_baseline`'s 24 buildings WITH a
    real OpenCascade boolean punch per opening produced 145,344 triangles
    and a ~25.4 MiB file; the exact same 24 buildings WITHOUT punching
    produced 956 triangles and 0.17 MiB -- window/door boolean cuts were
    the dominant cost, not the building count or `scene["context"]`'s 261
    real Overture boxes (confirmed directly before re-adding those here,
    not assumed safe by analogy -- see the git history around this
    function for the full "261 context buildings alone were blamed, the
    real culprit turned out to be punching" story, since neither the
    culprit nor the false lead needs restating in full every time this
    file is read).

    Openings are no longer a boolean cut into either render path (see this
    file's own module doc for the real measured numbers behind that
    change) -- `render_isometric` draws them as flat quads, cheaply,
    outside cadquery entirely. This function does NOT also add a thin
    cadquery decal box per opening, even though that geometry would have
    been trivial to bolt on here too (same `opening_placement` numbers,
    just a `.box()` instead of a flat quad) -- tried it first, measured
    it, reverted it (no trace of that attempt is left in this file other
    than this note -- the code itself was deleted, not commented out):
    `clean_baseline`'s 35 buildings carry
    7,765 real openings, and 7,765 real decal boxes (~93,180 triangles,
    grouped into ONE `Compound` per color to rule out per-node glTF
    overhead as the cause) still produced a ~28.5 MiB file in ~36s --
    over Cloudflare Workers' 25 MiB hard cap, the exact failure mode this
    function's own history already documents for a different cause (see
    the git history around this function for that "261 context buildings
    alone were blamed, the real culprit turned out to be punching" story).
    Real per-opening 3D geometry is simply too much data at this
    fixture's real opening density for a 25 MiB budget, whether it's cut
    out of the wall, added as separate solids, or added as one merged
    compound -- a `Compound` only removes per-node metadata overhead, not
    the underlying triangle count, and the triangle count was always the
    real cost (same lesson `punch_openings`'s own removal already
    established). So the GLB stays exactly what it was before this file's
    P124/decal work: plain massing, no window/door detail -- only the
    isometric PNG, where a decal costs a numpy quad instead of a real OCC
    solid, gets that detail.

    `scene["interior_walls"]`/`scene["punched_openings"]` are the real
    exceptions, and only when a caller opted into `build_scene`'s
    `include_interior_walls`/`punch_real_openings` -- real, additive
    partition-wall extrusions and real boolean-punched window/door voids
    (a handful of buildings on a single showcase cluster, nothing like the
    7,765-opening whole-site budget problem above). The `buildings` group
    itself stays SOLID either way once real punches exist -- a real
    punched void is what lets you see through/into the model now, the
    same way a real building's own wall is opaque and its window is the
    one real opening in it; translucency was only ever a stand-in for
    that before punching existed (see `render_isometric`'s own matching
    comment). Every existing scenario leaves both flags off, so this GLB
    stays byte-for-byte what it always was for them. See
    `render_floor_plan`'s own module doc for why a full FLOOR PLAN is
    still drawn as 2D, not built into any 3D solid -- this is a
    different, much smaller real geometry (single-story partition
    walls), not that.
    """
    asm = cq.Assembly()
    n_added = 0
    elements = {}  # node name -> what it is and where it came from, for pack_glb
    interior_walls = scene.get("interior_walls", [])
    punched = scene.get("punched_openings", False)
    buildings_alpha = 0.97 if punched else (0.35 if interior_walls else 0.82)
    for group, alpha, solids_key in (
        ("ground", 1.0, "ground"),  # P172's meadow, opaque: it is the ground
        ("transit", 1.0, "transit"),  # P34's track, rails and platform
        ("streets", 0.55, "streets"), ("plazas", 0.6, "plazas"), ("buildings", buildings_alpha, "buildings"),
        ("interior_walls", 0.95, "interior_walls"),
        # Real warm panes behind punched WINDOW voids (empty unless
        # `punch_real_openings`, see window_glow_solids' own docstring) --
        # this loop only gives them their base color; the real EMISSIVE
        # glow (so they actually light up in an interactive glTF viewer,
        # not just look flat-lit gold) is a post-process below, keyed off
        # this exact mesh-name suffix.
        ("window_glow", 0.95, "window_glow"),
        # Real P119/P166 canopies and P160 wall niches -- independent of
        # punch_real_openings, always present when the real pipeline
        # placed them.
        ("canopies", 0.9, "canopies"),
        ("wall_niches", 0.9, "wall_niches"),
        # Real ground-level halo under each ActivityNode marker -- same
        # `f"activity_{kind}"` color as the marker it belongs to (no
        # separate COLORS entry needed), own lower alpha so it reads as a
        # soft glow, not another opaque solid competing with the post.
        ("activity_glow", 0.3, "activity_glow"),
        ("activity", 0.95, "activity_markers"),
        ("context", 0.45, "context"),  # matches render_isometric's own context alpha -- backdrop, not the model
    ):
        for piece in scene.get(solids_key, []):
            solid, kind = piece
            r, g, b = mcolors.to_rgb(piece_color(piece, kind))
            n_added += 1
            # Same real per-kind override render_isometric's own
            # draw_solid_group uses -- see CONFIDENCE_ALPHA's own
            # docstring.
            solid_alpha = CONFIDENCE_ALPHA.get(kind, alpha)
            name = f"{group}_{n_added}_{kind}"
            origin = getattr(piece, "origin", None) or {}
            elements[name] = {"group": group, "kind": kind, "source": origin.get("id"),
                             "typology": origin.get("typology"), "floors": origin.get("floors"),
                             "uses": origin.get("uses"), "area": origin.get("area")}
            try:
                asm.add(solid, name=name, color=cq.Color(r, g, b, solid_alpha))
            except Exception as e:
                print(f"  ! glb: skipped a {group} piece: {e}", file=sys.stderr)

    if n_added == 0:
        print(f"  ! nothing to export for {out_path}, skipping")
        return
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", FutureWarning)  # cadquery 2.8's Assembly.save, not our call
            asm.save(out_path, exportType="GLTF")
        # cq.Color (used for every material above) has no emissive API --
        # real emissive glow on window_glow panes only exists once this
        # post-process edits the JSON chunk cadquery just wrote. Only
        # bothers opening the file back up when there's real glow geometry
        # to find (every existing scenario except cluster_interior leaves
        # `window_glow` empty, so this is a no-op read+return for them).
        if scene.get("window_glow"):
            add_emissive_glow(out_path, name_suffix="_window_glow")
        # One mesh per material, so a browser draws ~15 calls instead of one
        # per B-rep face (12k-18k). Runs last: add_emissive_glow finds its
        # panes by node name, and packing merges the nodes. See pack_glb.py.
        before, after = pack_glb.pack_file(out_path, elements_by_name=elements)
        # P171's trees, instanced: two meshes however many trees.
        n_trees = pack_glb.add_trees_file(out_path, scene.get("trees", []))
        # Walls, openings and shop fronts as a table: the walk builds the
        # street-level detail from it, instanced (pack_glb.add_detail).
        detail = scene.get("frontage") or {}
        pack_glb.add_detail_file(out_path, detail)
        # P34's lines as polylines, for the walk's tram.
        pack_glb.add_transit_file(out_path, scene.get("transit_lines") or [])
        pack_glb.add_streets_file(out_path, scene.get("street_lines") or [])
        pack_glb.add_sunk_file(out_path, scene.get("sunk") or [], MEADOW_TOP_M - MEADOW_THICKNESS_M)
        print(f"wrote {out_path} (packed {before} primitives into {after}, plus {n_trees} instanced trees, "
              f"{len(detail.get('openings', []))} openings on {len(detail.get('walls', []))} walls, "
              f"{len(detail.get('shops', []))} shop fronts)")
    except Exception as e:
        print(f"  ! GLB export failed for {out_path}: {e}", file=sys.stderr)


def render_floor_plan(nbhd, origin_lng, origin_lat, floor, out_path, title):
    """Draw a real floor plan straight from `interior_cells` polygon data --
    plain 2D line art, no CSG.

    The first version of this tried to get there by unioning thin wall
    slabs into each building's extruded solid, then taking a horizontal
    section through the result (a real OpenCascade boolean, the same
    technique this file's original opening-punch approach once used for
    exterior openings -- see this file's own module doc for why that was
    later replaced with a flat decal -- just adding material instead of
    subtracting it here).
    That doesn't work: the extruded solid has no wall thickness and no
    room voids -- it's a single filled block covering the whole footprint
    -- so a wall slab built inside it is (almost) entirely already inside
    existing material. Fusing it in changes essentially nothing, which is
    exactly what a direct diagnostic showed (comparing cross-section
    volume/face counts with and without the walls unioned in, on a real
    4-room chain from this fixture: the "extra" geometry the union added
    was a ~1% sliver from square-cut wall ends poking past an
    non-perpendicular building edge, not a room-dividing void). No
    rendering method was ever going to make that visible, because there
    was nothing there to see.

    `p127_intimacy_gradient`/`p129_common_areas_at_the_heart`/
    `p131_the_flow_through_rooms` already computed exactly what a floor
    plan needs -- each room's own footprint polygon, and which rooms
    connect through a door -- as 2D data. Drawing that directly is both
    correct (no solid-mass modeling assumption to get wrong) and, per the
    "how are we going from submillisecond plan calculations to a 20-minute
    render" complaint that started this detour, obviously the right
    complexity class: 2D polygon math, not a B-rep boolean.

    For each connected cell pair, the shared boundary edge
    (`shared_boundary`, the same helper the CSG version used to find it)
    is drawn as a wall line with a door-width gap at its midpoint. Ground
    floor only, since `interior_cells` is ground-floor-only (no staircase
    pattern exists yet to reach an upper one) -- a `floor` with no cells
    anywhere just draws every building's plain footprint outline, same as
    a massing box that never got `interior_cells` at all.
    """
    fig, plot_ax = plt.subplots(figsize=(12, 12))
    any_drawn = False
    for b in nbhd.get("buildings", []):
        outer_xy = ring_to_xy(b["polygon"]["outer"], origin_lng, origin_lat)
        if len(outer_xy) < 3:
            continue
        any_drawn = True
        loop = outer_xy + [outer_xy[0]]
        plot_ax.plot([p[0] for p in loop], [p[1] for p in loop], color="#2b2620", linewidth=1.4, zorder=2)
        for hole in b["polygon"].get("holes") or []:
            hole_xy = ring_to_xy(hole, origin_lng, origin_lat)
            if len(hole_xy) < 3:
                continue
            hole_loop = hole_xy + [hole_xy[0]]
            plot_ax.plot([p[0] for p in hole_loop], [p[1] for p in hole_loop], color="#2b2620", linewidth=1.4, zorder=2)

        cells = [c for c in (b.get("interior_cells") or []) if c.get("floor", 0) == floor]
        if len(cells) < 2:
            continue
        cell_xy = {c["id"]: ring_to_xy(c["polygon"]["outer"], origin_lng, origin_lat) for c in cells}
        seen_pairs = set()
        for c in cells:
            for other_id in c.get("connects_to") or []:
                pair = tuple(sorted((c["id"], other_id)))
                if pair in seen_pairs or other_id not in cell_xy:
                    continue
                seen_pairs.add(pair)
                edge = shared_boundary(cell_xy[c["id"]], cell_xy[other_id])
                if edge is None:
                    continue
                (ex1, ey1), (ex2, ey2) = edge
                length = math.hypot(ex2 - ex1, ey2 - ey1)
                if length < INTERIOR_WALL_MIN_LENGTH_M:
                    continue
                ux, uy = (ex2 - ex1) / length, (ey2 - ey1) / length
                mx, my = (ex1 + ex2) / 2, (ey1 + ey2) / 2
                half_door = min(INTERIOR_DOOR_WIDTH_M, length * 0.6) / 2
                gx1, gy1 = mx - ux * half_door, my - uy * half_door
                gx2, gy2 = mx + ux * half_door, my + uy * half_door
                plot_ax.plot([ex1, gx1], [ey1, gy1], color="#8a5a44", linewidth=1.0, zorder=1)
                plot_ax.plot([gx2, ex2], [gy2, ey2], color="#8a5a44", linewidth=1.0, zorder=1)

    if not any_drawn:
        print(f"  ! no buildings for {out_path}, skipping")
        plt.close(fig)
        return
    plot_ax.set_aspect("equal")
    plot_ax.set_title(title)
    plot_ax.axis("off")
    fig.tight_layout()
    fig.savefig(out_path, format="svg")
    plt.close(fig)
    print(f"wrote {out_path}")


COMMON_AREA_MARKER_COLOR = "#2e6b4f"
# Neutral gray, deliberately outside the warm depth-gradient palette --
# p133_staircase_as_a_stage's stair core is circulation, not a step in the
# public/private sequence, and shouldn't read as one.
STAIR_FILL_COLOR = "#9a9690"

# p127_intimacy_gradient's public(0.0) -> private(1.0) depth, as a fill
# color -- cream at the public end, deep rust at the private end. Same
# warm family as WINDOW_COLOR/DOOR_COLOR/the interior-wall brown, so the
# gradient reads as part of one palette instead of a bolted-on heatmap.
DEPTH_COLOR_PUBLIC = (0.965, 0.933, 0.867)   # #f6eeDD
DEPTH_COLOR_PRIVATE = (0.494, 0.243, 0.145)  # #7e3e25


def depth_to_fill_color(depth):
    d = max(0.0, min(1.0, depth))
    r = DEPTH_COLOR_PUBLIC[0] + (DEPTH_COLOR_PRIVATE[0] - DEPTH_COLOR_PUBLIC[0]) * d
    g = DEPTH_COLOR_PUBLIC[1] + (DEPTH_COLOR_PRIVATE[1] - DEPTH_COLOR_PUBLIC[1]) * d
    b = DEPTH_COLOR_PUBLIC[2] + (DEPTH_COLOR_PRIVATE[2] - DEPTH_COLOR_PUBLIC[2]) * d
    return (r, g, b)


def polygon_area_m2(ring_xy):
    """Shoelace area of a ring already in local meters -- works whether
    `ring_xy` is closed (first == last, the wraparound term degenerates to
    0 and contributes nothing) or open (the convention `ring_to_xy`
    actually returns, having dropped the duplicate closing point: without
    explicit `% n` wraparound here, the missing closing edge silently
    undercounts -- caught by checking a real interior-cell quad's area
    against a hand-computed shoelace, not by the building-footprint-ranking
    use this was first written for, where the error is proportionally
    small enough on a many-sided polygon to not have changed which
    building ranked largest)."""
    n = len(ring_xy)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        x1, y1 = ring_xy[i]
        x2, y2 = ring_xy[(i + 1) % n]
        total += x1 * y2 - x2 * y1
    return abs(total) / 2.0


def nice_scale_bar_length_m(span_m):
    """Round scale-bar length (meters) close to 20% of `span_m`, from a
    fixed set of human-legible round numbers -- there is no in-frame
    dimension text anywhere else in this renderer, so without a scale bar
    a room fill has no way to tell a viewer whether it's closet-sized or
    ballroom-sized."""
    target = max(span_m * 0.2, 0.1)
    for candidate in (1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000):
        if candidate >= target:
            return candidate
    return 2000


def draw_scale_bar(ax, xlim, ylim):
    span_m = xlim[1] - xlim[0]
    bar_m = nice_scale_bar_length_m(span_m)
    x0 = xlim[0] + span_m * 0.06
    y0 = ylim[0] + (ylim[1] - ylim[0]) * 0.06
    tick_h = (ylim[1] - ylim[0]) * 0.012
    ax.plot([x0, x0 + bar_m], [y0, y0], color="#2b2620", linewidth=1.4, zorder=6, solid_capstyle="butt")
    for x in (x0, x0 + bar_m):
        ax.plot([x, x], [y0 - tick_h, y0 + tick_h], color="#2b2620", linewidth=1.4, zorder=6)
    ax.text(
        x0 + bar_m / 2, y0 + tick_h * 2.5, f"{bar_m} m",
        ha="center", va="bottom", fontsize=8, color="#2b2620", zorder=6,
    )


def render_largest_building_floors(nbhd, origin_lng, origin_lat, out_path):
    """Zoom into ONE building -- the largest footprint on the site -- and
    draw each of its floors as its own panel, side by side, all sharing one
    fixed extent so the panels are directly comparable.

    `render_floor_plan` draws every building's ground floor at once, at
    whole-site scale -- correct data, but at that zoom a building with
    several rooms reads as an illegible tangle of short wall segments (see
    that function's own module doc and the caveats already logged there).
    This is the zoomed-in complement: one building, filling the frame.

    Ground floor (floor 0) is the only one with real interior_cells data
    (no vertical-circulation pattern exists yet to place a staircase, so
    partitioning an upper floor would be fiction -- see
    `p127_intimacy_gradient`'s own module doc) -- its panel draws the real
    room graph the same way `render_floor_plan` does. Upper floors have no
    interior partition to draw, but DO have their own real, P221-placed
    window/door data (openings shrink with `size_falloff_per_floor` per
    floor) -- their panels draw the footprint outline plus that floor's own
    openings, so the comparison across floors is honest about what's real
    (the facade) and what isn't modeled yet (the upper-floor room layout),
    rather than just repeating the ground floor's partition upward.

    Known real gap since `build_scene`'s own P124 pocket refill was added:
    every floor's outline here is drawn from `b["polygon"]["outer"]` (the
    one, already-notched ring this schema has) -- so a building with a
    real pocket shows the notch in EVERY 2D panel, ground floor through
    roof, while the 3D massing (which fills the notch back in above ground
    level) does not. No 2D per-floor footprint exists to draw instead; this
    is a known, not-yet-fixed disagreement between the two views, same
    honesty-over-silence spirit as this file's other documented gaps.
    """
    buildings = nbhd.get("buildings", [])
    if not buildings:
        print(f"  ! no buildings for {out_path}, skipping")
        return

    def footprint_area(b):
        return polygon_area_m2(ring_to_xy(b["polygon"]["outer"], origin_lng, origin_lat))

    building = max(buildings, key=footprint_area)
    area_m2 = footprint_area(building)
    n_floors = max(building.get("floors") or 1, 1)

    outer_xy = ring_to_xy(building["polygon"]["outer"], origin_lng, origin_lat)
    if len(outer_xy) < 3:
        print(f"  ! largest building has a degenerate footprint, skipping {out_path}")
        return
    holes_xy = [ring_to_xy(h, origin_lng, origin_lat) for h in (building["polygon"].get("holes") or [])]

    xs = [p[0] for p in outer_xy]
    ys = [p[1] for p in outer_xy]
    pad = 3.0
    xlim = (min(xs) - pad, max(xs) + pad)
    ylim = (min(ys) - pad, max(ys) + pad)

    cells_by_floor = {}
    for c in building.get("interior_cells") or []:
        cells_by_floor.setdefault(c.get("floor", 0), []).append(c)
    openings_by_floor = {}
    for o in building.get("openings") or []:
        openings_by_floor.setdefault(o.get("floor", 0), []).append(o)

    fig, axes = plt.subplots(1, n_floors, figsize=(5.0 * n_floors, 5.5), squeeze=False)
    axes = axes[0]

    for floor in range(n_floors):
        ax = axes[floor]
        loop = outer_xy + [outer_xy[0]]
        ax.plot([p[0] for p in loop], [p[1] for p in loop], color="#2b2620", linewidth=1.6, zorder=2)
        for hole_xy in holes_xy:
            if len(hole_xy) < 3:
                continue
            hloop = hole_xy + [hole_xy[0]]
            ax.plot([p[0] for p in hloop], [p[1] for p in hloop], color="#2b2620", linewidth=1.6, zorder=2)

        cells = cells_by_floor.get(floor, [])
        if len(cells) >= 2:
            cell_xy = {c["id"]: ring_to_xy(c["polygon"]["outer"], origin_lng, origin_lat) for c in cells}

            # Privacy-gradient fill: p127_intimacy_gradient's own depth
            # (0.0 = public/entrance, 1.0 = deepest/private), one solid
            # fill per cell -- without this, room SIZE and the gradient's
            # actual shape are invisible; only wall lines drew before.
            # Also marks the cell p129_common_areas_at_the_heart flagged
            # is_common, since "which room is the shared heart" is the
            # other half of what these wall lines alone don't show.
            for c in cells:
                pts = cell_xy[c["id"]]
                kind = c.get("kind", "room")
                # p133_staircase_as_a_stage's stair core is circulation, not
                # a step in the public/private gradient -- its own depth
                # value is just copied from the common cell it was carved
                # out of, so filling it by depth would misleadingly place
                # it somewhere on the gradient it was never part of.
                fill_color = STAIR_FILL_COLOR if kind == "stair" else depth_to_fill_color(c.get("depth", 0.0))
                ax.fill(
                    [p[0] for p in pts], [p[1] for p in pts],
                    color=fill_color,
                    edgecolor="none", zorder=0,
                )
                ccx = sum(p[0] for p in pts) / len(pts)
                ccy = sum(p[1] for p in pts) / len(pts)
                if c.get("is_common"):
                    ax.plot(
                        [ccx], [ccy], marker="o", markersize=5,
                        markerfacecolor=COMMON_AREA_MARKER_COLOR,
                        markeredgecolor="none", zorder=4,
                    )
                if kind in ("entrance", "stair"):
                    ax.text(
                        ccx, ccy, kind, ha="center", va="center", fontsize=6.5,
                        color="#2b2620", zorder=5,
                        bbox=dict(boxstyle="round,pad=0.15", facecolor="white", edgecolor="none", alpha=0.75),
                    )

            seen_pairs = set()
            for c in cells:
                for other_id in c.get("connects_to") or []:
                    pair = tuple(sorted((c["id"], other_id)))
                    if pair in seen_pairs or other_id not in cell_xy:
                        continue
                    seen_pairs.add(pair)
                    edge = shared_boundary(cell_xy[c["id"]], cell_xy[other_id])
                    if edge is None:
                        continue
                    (ex1, ey1), (ex2, ey2) = edge
                    length = math.hypot(ex2 - ex1, ey2 - ey1)
                    if length < INTERIOR_WALL_MIN_LENGTH_M:
                        continue
                    ux, uy = (ex2 - ex1) / length, (ey2 - ey1) / length
                    mx, my = (ex1 + ex2) / 2, (ey1 + ey2) / 2
                    half_door = min(INTERIOR_DOOR_WIDTH_M, length * 0.6) / 2
                    gx1, gy1 = mx - ux * half_door, my - uy * half_door
                    gx2, gy2 = mx + ux * half_door, my + uy * half_door
                    ax.plot([ex1, gx1], [ey1, gy1], color="#8a5a44", linewidth=1.2, zorder=1)
                    ax.plot([gx2, ex2], [gy2, ey2], color="#8a5a44", linewidth=1.2, zorder=1)

        for o in openings_by_floor.get(floor, []):
            ring = holes_xy[0] if (o.get("on_hole") and holes_xy) else outer_xy
            n = len(ring)
            i = o["ring_index"]
            if n < 2 or i >= n:
                continue
            ax1, ay1 = ring[i]
            bx1, by1 = ring[(i + 1) % n]
            edge_len = math.hypot(bx1 - ax1, by1 - ay1)
            if edge_len < 1e-6:
                continue
            t = o["t"]
            mx, my = ax1 + (bx1 - ax1) * t, ay1 + (by1 - ay1) * t
            ux, uy = (bx1 - ax1) / edge_len, (by1 - ay1) / edge_len
            half_w = max(o["width_m"], 0.3) / 2
            p1 = (mx - ux * half_w, my - uy * half_w)
            p2 = (mx + ux * half_w, my + uy * half_w)
            is_door = o["kind"] in DOOR_KINDS
            if is_door:
                color = DOOR_COLOR
            else:
                # Distinct from WINDOW_COLOR by more than just meaning:
                # matplotlib/Agg silently drops some paths when very many
                # same-colored thin Line2D artists are interspersed with a
                # different color on one axes (confirmed by bisection --
                # street-facing and courtyard-facing windows painted the
                # SAME hex color made roughly half of a dense ring's
                # windows vanish from the render, even in a direct PNG
                # save with no SVG involved; splitting the color fixed it
                # outright). Real bug, real fix, and also a real
                # distinction worth drawing: which wall a window faces.
                color = COURTYARD_WINDOW_COLOR if o.get("on_hole") else WINDOW_COLOR
            ax.plot(
                [p1[0], p2[0]], [p1[1], p2[1]],
                color=color,
                linewidth=2.4 if is_door else 1.8,
                solid_capstyle="butt", zorder=3,
            )

        ax.set_aspect("equal")
        ax.set_xlim(*xlim)
        ax.set_ylim(*ylim)
        ax.axis("off")
        draw_scale_bar(ax, xlim, ylim)
        label = "ground floor" if floor == 0 else f"floor {floor + 1}"
        n_windows = sum(1 for o in openings_by_floor.get(floor, []) if o["kind"] == "window")
        n_doors = sum(1 for o in openings_by_floor.get(floor, []) if o["kind"] in DOOR_KINDS)
        title = f"{label}\n{n_windows} windows, {n_doors} doors"
        if len(cells) >= 2:
            # Real dimensions, not just a wall diagram -- band_depth_m
            # slices by constant arc length, so these read close to a
            # single number; that sameness IS the finding, not a display
            # bug, and this makes it a checkable fact instead of an
            # impression from squinting at wall spacing.
            cell_areas = [polygon_area_m2(cell_xy[c["id"]]) for c in cells]
            title += (
                f"\n{len(cells)} rooms, {min(cell_areas):.0f}-{max(cell_areas):.0f} m² "
                f"(avg {sum(cell_areas) / len(cell_areas):.0f} m²)"
            )
        ax.set_title(title, fontsize=10)

    fig.suptitle(
        f"{building['id']}  ({area_m2:.0f} m² footprint, {n_floors} floor{'s' if n_floors != 1 else ''})",
        fontsize=12,
    )
    legend_handles = [
        plt.Line2D([0], [0], color="#2b2620", linewidth=1.6, label="exterior wall"),
        plt.Line2D([0], [0], color="#8a5a44", linewidth=1.2, label="interior partition (ground floor only)"),
        plt.Line2D([0], [0], color=WINDOW_COLOR, linewidth=1.8, label="window (street/yard-facing)"),
        plt.Line2D([0], [0], color=COURTYARD_WINDOW_COLOR, linewidth=1.8, label="window (courtyard-facing)"),
        plt.Line2D([0], [0], color=DOOR_COLOR, linewidth=2.4, label="door"),
        plt.Line2D(
            [0], [0], marker="o", linestyle="none", markersize=6,
            markerfacecolor=COMMON_AREA_MARKER_COLOR, markeredgecolor="none",
            label="common area (P129)",
        ),
        Patch(facecolor=depth_to_fill_color(0.0), edgecolor="none", label="public (depth 0, \"entrance\" cell)"),
        Patch(facecolor=depth_to_fill_color(1.0), edgecolor="none", label="private (deepest, depth 1)"),
        Patch(facecolor=STAIR_FILL_COLOR, edgecolor="none", label="stair core (P133)"),
    ]
    fig.legend(handles=legend_handles, loc="lower center", ncol=4, fontsize=9, frameon=False)
    fig.tight_layout(rect=(0, 0.05, 1, 0.95))
    fig.savefig(out_path, format="svg")
    plt.close(fig)
    print(f"wrote {out_path}")


def main():
    # `--interiors` is a bare flag, not a positional -- stripped out before
    # the existing positional parsing below so it can appear anywhere on
    # the command line without shifting `context_buildings.geojson`.
    argv = sys.argv[1:]
    include_interior_walls = "--interiors" in argv
    if include_interior_walls:
        argv = [a for a in argv if a != "--interiors"]
    if len(argv) not in (2, 3):
        print("usage: render.py <neighborhood.json> <output_prefix> [context_buildings.geojson] [--interiors]")
        sys.exit(1)
    nbhd_path, out_prefix = argv[0], argv[1]
    context_path = argv[2] if len(argv) == 3 else None
    nbhd = load(nbhd_path)
    print(f"=== {nbhd_path} ===")

    # Coarse per-phase profiling (see build_scene's own finer breakdown of
    # its own time) -- throwaway stderr output, not a test or a stored
    # baseline, added specifically because a single before/after
    # end-to-end wall-clock comparison already turned out to be swamped by
    # +/-50s sandbox noise (see the P124 refill work's own commit
    # message) -- phase attribution is the only way to tell real cost from
    # noise in this environment.
    _t0 = time.perf_counter()
    scene = build_scene(
        nbhd, context_path=context_path, include_interior_walls=include_interior_walls,
        punch_real_openings=include_interior_walls,
    )
    _t_build_scene = time.perf_counter() - _t0
    print(
        f"buildings: {len(scene['buildings'])}, plazas: {len(scene['plazas'])}, "
        f"streets: {len(scene['streets'])}, activity_markers: {len(scene.get('activity_markers', []))}, "
        f"interior_walls: {len(scene.get('interior_walls', []))}, context: {len(scene['context'])}, "
        f"canopies: {len(scene.get('canopies', []))}, wall_niches: {len(scene.get('wall_niches', []))}"
    )

    _t0 = time.perf_counter()
    render_isometric(scene, f"{out_prefix}_isometric.png", nbhd_path.split("/")[-1])
    _t_isometric = time.perf_counter() - _t0

    origin_lng, origin_lat = scene["origin"]
    _t0 = time.perf_counter()
    render_floor_plan(nbhd, origin_lng, origin_lat, 0, f"{out_prefix}_floorplan_ground.svg", "floor plan (ground)")
    max_floors = max((b.get("floors") or 1) for b in nbhd.get("buildings", [])) if nbhd.get("buildings") else 1
    if max_floors >= 2:
        render_floor_plan(
            nbhd, origin_lng, origin_lat, 1, f"{out_prefix}_floorplan_upper.svg", "floor plan (floor 2)"
        )
    render_largest_building_floors(nbhd, origin_lng, origin_lat, f"{out_prefix}_floorplan_largest_building.svg")
    _t_floorplans = time.perf_counter() - _t0

    _t0 = time.perf_counter()
    export_glb(scene, f"{out_prefix}.glb")
    _t_glb = time.perf_counter() - _t0

    _t0 = time.perf_counter()
    n_interior_views = 0
    if include_interior_walls:
        candidates = interior_view_candidates(nbhd, origin_lng, origin_lat)
        for i, candidate in enumerate(candidates):
            render_interior_view(
                scene, candidate, f"{out_prefix}_interior_view_{i}.png",
                f"{candidate['building']['id']} -- inside looking out",
            )
            n_interior_views += 1
        # Real <model-viewer> camera-target/camera-orbit numbers for the
        # SAME real rooms, so the gallery page can place a real hardware-
        # accelerated WebGL camera inside the interactive .glb instead of
        # relying only on this file's own flat mplot3d renders above --
        # see interior_camera_views' own docstring for the coordinate math.
        with open(f"{out_prefix}_interior_views.json", "w") as f:
            json.dump(interior_camera_views(candidates), f, indent=2)
    _t_interior_views = time.perf_counter() - _t0

    print(
        f"phase timing: build_scene={_t_build_scene:.1f}s isometric={_t_isometric:.1f}s "
        f"floorplans={_t_floorplans:.1f}s glb={_t_glb:.1f}s interior_views({n_interior_views})={_t_interior_views:.1f}s "
        f"total={_t_build_scene + _t_isometric + _t_floorplans + _t_glb + _t_interior_views:.1f}s"
    )


if __name__ == "__main__":
    main()
