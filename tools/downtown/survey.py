"""
survey.py: the facts behind the Downtown, Unsprawled site, read from the City of Norfolk's public data.

The area is a box round the densest part of the Unsprawled model's downtown (data/downtown/squares.json, exported from
jason-edelman.org's upcycle-suburbs/data/scripts/unsprawl.py). Inside it, from the same City layers Ghent's survey
reads (tools/ghent/survey.py has their addresses and the reading of each field):

  Parcels            OpenData/Parcels/FeatureServer/1                          (GPIN)
  Buildings          InteractiveMapper/Property_Information_Group_IM/MapServer/1 (FTR_CODE, ELEV, DEMO)
  Street centerline  OpenData/Public_Works/FeatureServer/1                     (FULLNAME, ROW)
  Water              OpenData/Environmental/FeatureServer/0                    (HYDRO_ID)
  Civic leagues      OpenData/Neighborhoods_Group_OpenData/MapServer/0         (LEAGUE only)
  Parks              OpenStreetMap (ODbL), leisure=park, through an Overpass mirror
  Assessor           data.norfolk.gov m5ya-5grb (the Real Estate Assessor's parcels): per GPIN, the finished living
                     area and commercial building area (square feet, written here in m²), the year the building went
                     up and its property use. Summed over a GPIN's records (a condominium's units share one).

Geometry is requested in latitude/longitude and written in metres from the box's centre, +x east, +y north
(equirectangular; the box is 5 km across, so the error is a few centimetres).

Run:  python3 tools/downtown/survey.py
Out:  data/downtown/survey.json   (raw responses cached in target/downtown/cache)
"""

import json
import math
import os
import sys
import urllib.parse
import urllib.request

from shapely.geometry import LineString, Polygon, shape
from shapely.ops import unary_union

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../ghent"))
import survey as G  # noqa: E402  (its cached fetcher, layer addresses and building types)

ROOT = G.ROOT
G.CACHE = os.path.join(ROOT, "target/downtown/cache")
SQUARES = os.path.join(ROOT, "data/downtown/squares.json")
OUT = os.path.join(ROOT, "data/downtown/survey.json")
WATER = "https://gisshare.norfolk.gov/pubserver/rest/services/OpenData/Environmental/FeatureServer/0"
OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
ASSESSOR = "https://data.norfolk.gov/resource/m5ya-5grb.json"
SQFT = 0.09290304


def assessor(gpins):
    """{gpin: [living m², commercial m², year built, property use]} for the box's parcels, from the assessor's records."""
    out, offset = {}, 0
    while True:
        page = G.cached_json(ASSESSOR, {"$select": "gpin,property_use,residential_finished_living,commercial_building_area,"
                                        "improvement_year_built", "$order": ":id", "$limit": 50000, "$offset": offset})
        for r in page:
            k = (r.get("gpin") or "").strip()
            if k not in gpins:
                continue
            o = out.setdefault(k, [0.0, 0.0, None, None])
            o[0] += float(r.get("residential_finished_living") or 0) * SQFT
            o[1] += float(r.get("commercial_building_area") or 0) * SQFT
            y = int(float(r["improvement_year_built"])) if r.get("improvement_year_built") else None
            if y and 1700 < y < 2030:
                o[2] = min(o[2], y) if o[2] else y
            o[3] = o[3] or r.get("property_use")
        if len(page) < 50000:
            return {k: [round(v[0], 1), round(v[1], 1), v[2], v[3]] for k, v in out.items()}
        offset += len(page)


def arcgis(layer, box, out_fields):
    """All features of an ArcGIS layer in the box (paged), in latitude/longitude."""
    feats, offset = [], 0
    while True:
        p = {"where": "1=1", "outFields": out_fields, "outSR": 4326, "f": "geojson", "resultOffset": offset,
             "resultRecordCount": 1000, "geometry": f"{box['w']},{box['s']},{box['e']},{box['n']}",
             "geometryType": "esriGeometryEnvelope", "inSR": 4326, "spatialRel": "esriSpatialRelIntersects"}
        d = G.cached_json(f"{layer}/query", p)
        page = d.get("features", [])
        feats += page
        if len(page) < 1000 and not d.get("exceededTransferLimit") and not d.get("properties", {}).get("exceededTransferLimit"):
            return feats
        offset += len(page)


def overpass_parks(box):
    key = os.path.join(G.CACHE, "osm_parks.json")
    if os.path.exists(key):
        return json.load(open(key))
    import time
    bb = f'({box["s"]},{box["w"]},{box["n"]},{box["e"]})'
    d = {"elements": []}
    for q in (f'[out:json][timeout:90];way["leisure"="park"]{bb};out geom;',
              f'[out:json][timeout:90];relation["leisure"="park"]{bb};out geom;'):
        for i in range(4):
            try:
                req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(), headers=G.UA)
                d["elements"] += json.loads(urllib.request.urlopen(req, timeout=150).read())["elements"]
                break
            except Exception:
                if i == 3:
                    raise
                time.sleep(10 * (i + 1))
    os.makedirs(G.CACHE, exist_ok=True)
    json.dump(d, open(key, "w"))
    return d


def main():
    S = json.load(open(SQUARES))
    lon = [r[0] for r in S["rows"]]
    lat = [r[1] for r in S["rows"]]
    box = {"w": min(lon) - 0.0006, "e": max(lon) + 0.0006, "s": min(lat) - 0.0005, "n": max(lat) + 0.0005}
    lon0, lat0 = (box["w"] + box["e"]) / 2, (box["s"] + box["n"]) / 2
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110570.0

    def local(x, y, z=None):
        return ((x - lon0) * kx, (y - lat0) * ky)

    def to_local(g):
        import numpy as np
        import shapely
        return shapely.transform(g, lambda a: np.c_[(a[:, 0] - lon0) * kx, (a[:, 1] - lat0) * ky]).buffer(0) \
            if g.geom_type in ("Polygon", "MultiPolygon") else \
            shapely.transform(g, lambda a: np.c_[(a[:, 0] - lon0) * kx, (a[:, 1] - lat0) * ky])

    def ring(r, tol=0.4):
        pts = [[round(x, 1), round(y, 1)] for x, y in list(r.coords)[:-1]]
        return pts

    def poly_rings(g, tol=0.4, min_area=20):
        out = []
        for p in G.polys(g.buffer(0)):
            p = p.simplify(tol)
            if p.area >= min_area:
                out.append([ring(p.exterior)] + [ring(h) for h in p.interiors])
        return out

    frame = Polygon([local(box["w"], box["s"]), local(box["e"], box["s"]), local(box["e"], box["n"]), local(box["w"], box["n"])])
    parcels = []
    for f in arcgis(G.PARCELS, box, "GPIN"):
        g = G.geom(f)
        gpin = (f["properties"].get("GPIN") or "").strip()
        if g is None or not gpin:
            continue
        g = to_local(g).intersection(frame)
        for pr in poly_rings(g, 0.3, 15):
            parcels.append({"gpin": gpin, "rings": pr})
    streets = []
    for f in arcgis(G.STREETS, box, "FULLNAME,ROW"):
        g = G.geom(f)
        if g is None:
            continue
        g = to_local(g)
        for part in getattr(g, "geoms", [g]):
            if isinstance(part, LineString) and part.length > 1:
                streets.append({"name": (f["properties"].get("FULLNAME") or "").strip(), "row": f["properties"].get("ROW"),
                                "line": [[round(x, 1), round(y, 1)] for x, y in part.simplify(0.3).coords]})
    buildings = []
    for f in arcgis(G.BUILDINGS, box, "ELEV,FTR_CODE,DEMO"):
        g, pr = G.geom(f), f["properties"]
        code = pr.get("FTR_CODE")
        if g is None or pr.get("DEMO") == 1 or code not in G.BUILDING_TYPES:
            continue
        elev = pr.get("ELEV")
        h = round(min(max(elev - 7, 9), 400) * G.FT, 1) if elev and elev > 12 else None  # survey.py's reading of ELEV
        for rr in poly_rings(to_local(g), 0.3, 12):
            buildings.append({"type": G.BUILDING_TYPES[code], "h": h, "rings": rr})
    water = []
    for f in arcgis(WATER, box, "HYDRO_ID"):
        g = G.geom(f)
        if g is not None:
            water += poly_rings(to_local(g).intersection(frame), 0.4, 50)
    leagues = []
    for f in arcgis(G.LEAGUES, box, "LEAGUE"):
        g = G.geom(f)
        if g is not None:
            leagues.append({"name": f["properties"].get("LEAGUE"), "rings": poly_rings(to_local(g), 1.0, 100)})
    parks = []
    for e in overpass_parks(box)["elements"]:
        try:
            if e["type"] == "way" and e.get("geometry"):
                g = Polygon([local(p["lon"], p["lat"]) for p in e["geometry"]])
            elif e["type"] == "relation":
                outer = [Polygon([local(p["lon"], p["lat"]) for p in m["geometry"]]) for m in e.get("members", [])
                         if m.get("role") == "outer" and m.get("geometry") and len(m["geometry"]) > 3]
                g = unary_union(outer)
            else:
                continue
        except Exception:
            continue
        g = g.buffer(0).intersection(frame)
        if g.area > 400:
            parks.append({"name": e.get("tags", {}).get("name"), "rings": poly_rings(g, 0.5, 400)})
    assess = assessor({p["gpin"] for p in parcels})
    out = {"version": 1, "box": box, "centre": [lon0, lat0], "k": [kx, ky],
           "sources": {"parcels": G.PARCELS, "buildings": G.BUILDINGS, "streets": G.STREETS, "water": WATER,
                       "leagues": G.LEAGUES, "parks": "OpenStreetMap contributors (ODbL), leisure=park",
                       "assessor": ASSESSOR},
           "parcels": parcels, "streets": streets, "buildings": buildings, "water": water, "leagues": leagues, "parks": parks,
           "assessor": assess}
    with open(OUT, "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print(f"parcels {len(parcels)}, streets {len(streets)}, buildings {len(buildings)}, water {len(water)}, "
          f"leagues {len(leagues)}, parks {len(parks)}, assessed parcels {len(assess)}; {os.path.getsize(OUT) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
