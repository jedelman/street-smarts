"""
surfaces.py: what Ghent's ground is made of, from two witnesses: the USGS LiDAR's intensity (flown 19 February 2024)
and USDA's NAIP photograph (flown 20 June 2025). Writes data/ghent/surfaces.json; build.py draws it.

survey.py gives every lot one surface, a lawn, and every street one asphalt. This measures them instead:

  paved      the lots' paved ground, as polygons (metres, the survey's frame), asphalt or concrete. A 2.5-ft cell is
             paved where the laser and the photo each say it isn't grass: the laser's intensity under its
             concrete | grass cut, and the photo's NDVI (near-infrared against red) under its cut. Asphalt where the
             laser reads it under its asphalt | concrete cut, concrete above. That's open ground, 10 ft or more from any
             crown. Under and near a tree the summer photo sees leaves, but the February laser sees the ground through
             the bare branches, and there it can tell asphalt from grass but not concrete from grass. So under and near
             the trees the paving grows out of what both witnesses measured, within the same lot, into the cells the
             laser reads as asphalt (a parking lot's tree islands, say); anywhere else under a tree, the lot stays a
             lawn, unmeasured.
             Gravel and bare dirt aren't grass to either witness, so they come out paved, most likely as concrete.
             Specks under about 100 sq ft, and strips under 7.5 ft wide, are dropped, and holes under about 100 sq ft in
             the paving filled (a cell or two where the witnesses disagree).
  streets    each street's asphalt, by name: the median single ground return over its drawn carriageway, where no
             crown stands over it. Fresh asphalt is near black and greys as it weathers; Jason, 2026-12-05: "main roads
             are repaved more often, and the courts and mews are typically concrete." A street that reads over the
             asphalt | concrete cut is concrete.

The cuts are jason-edelman.org's Upcycle the Suburbs Study 4 (upcycle-suburbs/data/scripts/analyze_intensity.py,
"What the laser saw"): fitted there on the City's own layers over three 4,000-ft windows, Ghent's among them, where the
two witnesses agree on grass or not for 91-92% of open ground and the City's map agrees with them there 91-99% of the
time. So are the photo's shift onto the laser's grid (one cell south and one east of the City's map, in all three
windows) and its NDVI cut. This reads that study's rasters (the laser's, reduced from the 20 tiles fetch_lidar.py
--keep leaves) and its output, and fetches the photo over the League itself (cached in data/raster/, gitignored).

meta.check scores what's drawn against the City's layers (Study 4's labels: its parking, pavement, driveway and sidewalk
polygons, and the yards between them) inside the lots. On 6 December 2026: 95% of the cells paved on open ground and 96%
of those grown under the trees lie on the City's paved layers, mostly its parking; 70% of its parking and 1.6% of its
yards are drawn paved. It isn't an independent test, since the cuts were fitted on those layers.

Run:  python3 tools/ghent/surfaces.py [--upcycle DIR]   (DIR defaults to ../jason-edelman.org/upcycle-suburbs)
      then tools/ghent/build.py.
"""

import glob
import json
import os
import sys
import time
import urllib.parse
import urllib.request

import numpy as np
from scipy.ndimage import (binary_closing, binary_dilation, binary_opening, binary_propagation, distance_transform_edt, label,
                           uniform_filter)
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
SURVEY = os.path.join(ROOT, "data/ghent/survey.json")
OUT = os.path.join(ROOT, "data/ghent/surfaces.json")
CACHE = os.path.join(ROOT, "data/raster/naip-ghent.npz")
UPCYCLE = os.path.normpath(os.path.join(ROOT, "../jason-edelman.org/upcycle-suburbs"))
NAIP = "https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer"
FT = 0.3048
CELL = 2.5          # ft, the intensity rasters' cell
TILE = 2500         # ft, a LiDAR tile
MARGIN = 150        # ft round the League
FETCH, QUARTER = 1.25, 2000     # the photo, fetched at 1.25 ft in 2,000-ft squares and averaged 2x2
STREET_HALF = {"arterial/collector": 6.0, "residential": 4.5}   # as build.py draws a carriageway, metres
MIN_CELLS = 16      # about 100 sq ft
MIN_STREET_CELLS = 150
CITY = ["water", "roof", "road", "parking", "driveway", "sidewalk", "yard"]   # Study 4's labels (analyze_intensity.py LAYERS)


def get(url, params, binary=False, tries=4):
    q = url + "?" + urllib.parse.urlencode(params)
    for k in range(tries):
        try:
            with urllib.request.urlopen(q, timeout=180) as r:
                return r.read() if binary else json.load(r)
        except Exception as e:  # noqa: BLE001: retry what the network throws, then give up loudly
            if k == tries - 1:
                raise
            print("  retry", k + 1, e, flush=True)
            time.sleep(5 * (k + 1))


def fetch_photo(x0, y0, w, h):
    """NAIP over the grid, averaged to CELL: (r, g, b, nir) as float32 arrays, row 0 at the south; and its quads."""
    if os.path.exists(CACHE):
        c = np.load(CACHE)
        if float(c["x0"]) == x0 and float(c["y0"]) == y0 and c["r"].shape == (h, w):
            return {k: c[k].astype(np.float32) for k in ("r", "g", "b", "nir")}, [str(q) for q in c["quads"]]
    from pyproj import Transformer
    to_ll = Transformer.from_crs(2284, 4326, always_xy=True).transform
    a, b = to_ll(x0, y0), to_ll(x0 + w * CELL, y0 + h * CELL)
    d = get(NAIP + "/query", {"geometry": f"{a[0]},{a[1]},{b[0]},{b[1]}", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                              "spatialRel": "esriSpatialRelIntersects", "returnGeometry": "false",
                              "outFields": "OBJECTID,Name,year_ts", "f": "json"})
    rows = [f["attributes"] for f in d["features"] if f["attributes"].get("year_ts")]
    year = max(r["year_ts"] for r in rows)
    quads = [r for r in rows if r["year_ts"] == year]
    m = int(round(QUARTER / FETCH))
    nx, ny = int(np.ceil(w * CELL / QUARTER)), int(np.ceil(h * CELL / QUARTER))
    full = np.zeros((ny * m, nx * m, 4), np.uint8)
    for i in range(ny):
        for j in range(nx):
            raw = get(NAIP + "/exportImage", {
                "bbox": f"{x0 + j * QUARTER},{y0 + i * QUARTER},{x0 + (j + 1) * QUARTER},{y0 + (i + 1) * QUARTER}",
                "bboxSR": 2284, "imageSR": 2284, "size": f"{m},{m}", "format": "bip", "pixelType": "U8", "bandIds": "0,1,2,3",
                "interpolation": "RSP_BilinearInterpolation", "f": "image",
                "mosaicRule": json.dumps({"mosaicMethod": "esriMosaicLockRaster", "lockRasterIds": [q["OBJECTID"] for q in quads]})},
                binary=True)
            if len(raw) != m * m * 4 + (m * m + 7) // 8:
                raise SystemExit(f"unexpected export size {len(raw)}: the service's format may have changed")
            full[i * m:(i + 1) * m, j * m:(j + 1) * m] = np.frombuffer(raw[:m * m * 4], np.uint8).reshape(m, m, 4)[::-1]
            print("  photo", i, j, flush=True)
    k = full.shape[0] // 2, full.shape[1] // 2
    avg = full.reshape(k[0], 2, k[1], 2, 4).astype(np.float32).mean((1, 3))[:h, :w]
    out = {name: avg[..., n] for n, name in enumerate(("r", "g", "b", "nir"))}
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    np.savez_compressed(CACHE, **{n: np.round(v).astype(np.uint8) for n, v in out.items()}, x0=x0, y0=y0,
                        quads=np.array([q["Name"] for q in quads]))
    return out, [q["Name"] for q in quads]


def mosaic(lidar, x0, y0, w, h):
    """The intensity rasters (2.5 ft) and the 5-ft rasters (doubled) on the grid, row 0 at the south."""
    keys = ("ig", "ng")
    out = {k: np.full((h, w), np.nan, np.float32) for k in keys + ("ground5", "top5", "high_n", "multi_n")}
    out["label"] = np.full((h, w), 255, np.uint8)     # the City's layers, as Study 4 labels them (CITY below)
    m = int(TILE / CELL)
    for p in sorted(glob.glob(os.path.join(lidar, "intensity", "*.npz"))):
        if p.endswith((".labels.npz", ".part.npz")):
            continue
        t = np.load(p)
        tx, ty = float(t["x0"]), float(t["y0"])
        c0, r0 = int(round((tx - x0) / CELL)), int(round((ty - y0) / CELL))
        a0, b0, a1, b1 = max(c0, 0), max(r0, 0), min(c0 + m, w), min(r0 + m, h)
        if a0 >= a1 or b0 >= b1:
            continue
        src = (slice(b0 - r0, b1 - r0), slice(a0 - c0, a1 - c0))
        for k in keys:
            out[k][b0:b1, a0:a1] = t[k][src]
        if os.path.exists(p[:-4] + ".labels.npz"):
            out["label"][b0:b1, a0:a1] = np.load(p[:-4] + ".labels.npz")["label"][src]
        f5 = np.load(os.path.join(lidar, os.path.basename(p)))
        up = lambda a: np.repeat(np.repeat(a.astype(np.float32), 2, 0), 2, 1)[:m, :m]
        for k, a in (("ground5", f5["ground"]), ("top5", np.fmax(f5["other"], f5["bldg"])), ("high_n", f5["high_n"]),
                     ("multi_n", f5["multi_n"])):
            out[k][b0:b1, a0:a1] = up(a)[src]
    return out


def nanmean3(a):
    ok = np.isfinite(a)
    s = uniform_filter(np.where(ok, a, 0).astype(np.float64), 3, mode="nearest")
    c = uniform_filter(ok.astype(np.float64), 3, mode="nearest")
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(c > 0.3, s / c, np.nan)


def parcel_raster(S, x0, y0, w, h, cx, cy):
    """Each cell's parcel, numbered from 1 (0: none), by its centre."""
    from shapely import contains_xy
    out = np.zeros((h, w), np.int32)
    GX, GY = x0 + (np.arange(w) + .5) * CELL, y0 + (np.arange(h) + .5) * CELL
    for k, p in enumerate(S["parcels"], 1):
        if len(p["poly"]) < 3:
            continue
        g = Polygon([(cx + x / FT, cy + y / FT) for x, y in p["poly"]]).buffer(0)
        b = g.bounds
        c0, c1 = max(int((b[0] - x0) // CELL), 0), min(int((b[2] - x0) // CELL) + 1, w)
        r0, r1 = max(int((b[1] - y0) // CELL), 0), min(int((b[3] - y0) // CELL) + 1, h)
        if c0 >= c1 or r0 >= r1:
            continue
        X, Y = np.meshgrid(GX[c0:c1], GY[r0:r1])
        m = contains_xy(g, X, Y) & (out[r0:r1, c0:c1] == 0)
        out[r0:r1, c0:c1][m] = k
    return out


def to_polys(mask, x0, y0, cx, cy):
    """A mask's cells as polygons in the survey's frame (metres from its centre), the staircase softened."""
    rects = []
    for r in range(mask.shape[0]):
        row = np.concatenate([[0], mask[r].astype(np.int8), [0]])
        d = np.diff(row)
        for a, b in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
            rects.append(box(((x0 + a * CELL) - cx) * FT, ((y0 + r * CELL) - cy) * FT,
                             ((x0 + b * CELL) - cx) * FT, ((y0 + (r + 1) * CELL) - cy) * FT))
    if not rects:
        return []
    g = unary_union(rects).buffer(0.3, join_style="mitre").buffer(-0.3, join_style="mitre").simplify(0.35).buffer(0)
    small = MIN_CELLS * (CELL * FT) ** 2
    out = []
    for q in getattr(g, "geoms", [g]):
        if q.is_empty or q.area < small:
            continue
        holes = [r for r in q.interiors if Polygon(r).area >= small]
        out.append([[[round(x, 2), round(y, 2)] for x, y in q.exterior.coords[:-1]]]
                   + [[[round(x, 2), round(y, 2)] for x, y in r.coords[:-1]] for r in holes])
    return out


def main():
    up = sys.argv[sys.argv.index("--upcycle") + 1] if "--upcycle" in sys.argv else UPCYCLE
    lidar = os.path.join(up, "data/raw/lidar")
    study = json.load(open(os.path.join(up, "data/output/norfolk_surfaces.json")))
    cut_ac, cut_cg = study["cuts"]["asphalt|concrete"], study["cuts"]["concrete|grass"]
    t_ndvi, shift = study["naip"]["ndvi_cut"], study["naip"]["shift_cells"]
    S = json.load(open(SURVEY))
    cx, cy = S["meta"]["centre_ft"]
    ft = lambda p: (cx + p[0] / FT, cy + p[1] / FT)
    league = unary_union([Polygon([ft(p) for p in r]) for r in S["league"]])
    bx0, by0, bx1, by1 = league.buffer(MARGIN).bounds
    x0, y0 = np.floor(bx0 / CELL) * CELL, np.floor(by0 / CELL) * CELL
    w, h = int(np.ceil((bx1 - x0) / CELL)), int(np.ceil((by1 - y0) / CELL))
    M = mosaic(lidar, x0, y0, w, h)
    photo, quads = fetch_photo(x0, y0, w, h)
    # The laser's ground, as Study 4 classifies it: crowns (8+ returns 8 ft up, half or more passed through), raised
    # surfaces (8 ft over the ground), and ground sorted by its single ground returns averaged over 7.5 ft.
    g = M["ground5"].copy()
    if np.isfinite(g).any():
        g = g[tuple(distance_transform_edt(~np.isfinite(g), return_distances=False, return_indices=True))]
    hn, mn = np.nan_to_num(M["high_n"]), np.nan_to_num(M["multi_n"])
    leafy = (hn > 0) & (mn >= 0.5 * hn)
    raised = ((M["top5"] - g) >= 8) & ~leafy
    gi = nanmean3(np.where(M["ng"] >= 2, M["ig"], np.nan))
    nb = {k: np.roll(np.roll(v, shift["north"], 0), shift["east"], 1) for k, v in photo.items()}
    ndvi = nanmean3((nb["nir"] - nb["r"]) / np.maximum(nb["nir"] + nb["r"], 1))
    open_ = ~binary_dilation(hn > 0, iterations=4)          # 10 ft from any crown
    ground = open_ & ~raised & np.isfinite(gi) & np.isfinite(ndvi)
    paved = ground & (gi < cut_cg) & (ndvi < t_ndvi)
    paved = binary_closing(binary_opening(paved, iterations=1), iterations=1) & ground
    lab, _ = label(paved)
    size = np.bincount(lab.ravel())
    paved &= size[lab] >= MIN_CELLS
    # Under and near the crowns: grow the paving, lot by lot, into what the laser alone reads as asphalt. A lot's edge
    # cells are left out, so it never grows from one lot into the next.
    lot_id = parcel_raster(S, x0, y0, w, h, cx, cy)
    inner = (lot_id > 0)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        inner &= np.roll(np.roll(lot_id, dy, 0), dx, 1) == lot_id
    near = ~open_ & ~raised & np.isfinite(gi) & (gi < cut_ac) & inner
    seeds = paved & inner
    grown = binary_propagation(seeds, mask=seeds | near) & ~seeds
    grown = binary_opening(grown, iterations=1)
    paved |= grown
    # The check: the City's own layers (its parking, driveway, pavement and sidewalk polygons, and the yards: a lot's
    # cells away from all of them) against what's drawn, inside the lots, where the City's map and the laser both reach.
    lab_ = M["label"]
    def share(m):
        n = int((m & (lab_ != 255)).sum())
        return {"cells": n, **{c: round(float((m & (lab_ == k)).sum()) / max(n, 1), 3) for k, c in enumerate(CITY)}}
    check = {"open ground, both witnesses": share(seeds), "under and near trees, grown": share(grown & inner),
             "the City's parking drawn paved": round(float((paved & inner & (lab_ == 3)).sum()) / max(int((inner & (lab_ == 3)).sum()), 1), 3),
             "the City's yards drawn paved": round(float((paved & inner & (lab_ == 6)).sum()) / max(int((inner & (lab_ == 6)).sum()), 1), 3)}
    # Asphalt or concrete by the laser, smoothed over the paved cells within 5 cells (12.5 ft) so a lot isn't salt and
    # pepper: the share of its paved neighbours that read as asphalt, the cells beyond the paving not counted.
    with np.errstate(invalid="ignore", divide="ignore"):
        share = uniform_filter((paved & (gi < cut_ac)).astype(np.float64), 5) / uniform_filter(paved.astype(np.float64), 5)
    asphalt = paved & (share >= 0.5)
    concrete = paved & ~asphalt
    # Only within the parcels: the lots are what build.py paints.
    parcels = unary_union([Polygon(p["poly"]).buffer(0) for p in S["parcels"] if len(p["poly"]) >= 3])
    out_paved = {}
    for name, m in (("asphalt", asphalt), ("concrete", concrete)):
        polys = [Polygon(p[0], p[1:]).intersection(parcels) for p in to_polys(m, x0, y0, cx, cy)]
        keep = []
        for q in polys:
            for part in getattr(q, "geoms", [q]):
                if part.geom_type == "Polygon" and part.area >= MIN_CELLS * (CELL * FT) ** 2:
                    keep.append([[[round(x, 2), round(y, 2)] for x, y in part.exterior.coords[:-1]]]
                                + [[[round(x, 2), round(y, 2)] for x, y in r.coords[:-1]] for r in part.interiors])
        out_paved[name] = keep
    # Each street's asphalt: the median single ground return over its drawn carriageway, no crown over it.
    GX = x0 + (np.arange(w) + .5) * CELL
    GY = y0 + (np.arange(h) + .5) * CELL
    from shapely import contains_xy
    ig = np.where((M["ng"] >= 2) & (hn == 0), M["ig"], np.nan)
    by_name = {}
    for s in S["streets"]:
        by_name.setdefault(s["name"], {"row": s["row"], "lines": []})["lines"].append(s["line"])
    streets = {}
    for name, st in sorted(by_name.items()):
        half = STREET_HALF.get(st["row"], 4.5) - 0.5
        carriage = unary_union([LineString([ft(p) for p in ln]).buffer(half / FT, cap_style="flat") for ln in st["lines"]])
        b = carriage.bounds
        c0, c1 = max(int((b[0] - x0) // CELL), 0), min(int((b[2] - x0) // CELL) + 1, w)
        r0, r1 = max(int((b[1] - y0) // CELL), 0), min(int((b[3] - y0) // CELL) + 1, h)
        if c0 >= c1 or r0 >= r1:
            continue
        X, Y = np.meshgrid(GX[c0:c1], GY[r0:r1])
        v = ig[r0:r1, c0:c1][contains_xy(carriage, X, Y)]
        v = v[np.isfinite(v)]
        if len(v) >= MIN_STREET_CELLS:
            streets[name] = {"median": int(np.median(v)), "cells": int(len(v))}
    area = lambda polys: sum(Polygon(p[0], p[1:]).area for p in polys)
    lots_m2 = parcels.area
    meta = {
        "sources": {"laser": "USGS 3DEP lidar, VA_HamptonRoads_B23, flown 19 February 2024 over Ghent: intensity of single "
                             "ground returns, 2.5-ft cells (jason-edelman.org upcycle-suburbs, analyze_intensity.py reduce)",
                    "photo": "USDA NAIP, Virginia 2025, flown 20 June 2025 (" + ", ".join(sorted(quads)) + "), 30 cm, from "
                             "USDA FPAC's conus_naip image service, averaged to 2.5-ft cells"},
        "cuts": {"asphalt|concrete": cut_ac, "concrete|grass": cut_cg, "ndvi": t_ndvi, "photo_shift_cells": shift,
                 "from": "upcycle-suburbs/data/output/norfolk_surfaces.json (Study 4, 'What the laser saw')"},
        "paved_m2": {k: round(area(v)) for k, v in out_paved.items()},
        "check": check,
        "lots_m2": round(lots_m2),
        "streets_measured": len(streets), "streets": len(by_name),
    }
    json.dump({"meta": meta, "paved": out_paved, "streets": streets}, open(OUT, "w"), separators=(",", ":"))
    print(json.dumps(meta["paved_m2"]), "of", meta["lots_m2"], "m² of lots;", len(streets), "of", len(by_name), "streets measured")
    print(json.dumps(check, indent=1))
    meds = sorted(v["median"] for v in streets.values())
    print("street medians p10/25/50/75/90", [int(np.percentile(meds, q)) for q in (10, 25, 50, 75, 90)])


if __name__ == "__main__":
    main()
