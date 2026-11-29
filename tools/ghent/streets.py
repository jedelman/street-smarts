"""
streets.py: the first change to the baseline proposal (Jason, 2026-11-28): pedestrianization, maximal. Every street in
the Ghent Neighborhood League's area gets a treatment, by a stated rule from the City's own data, and build.py draws it.
Writes data/ghent/streets_plan.json.

The rule (Jason chose "maximal": every residential street becomes walking or partial walking; the collectors and
arterials go one-way or lose their parking to planting). The thresholds are ours:
  - A residential street (the City's ROW class) with about one driveway per 100 m or fewer becomes a WALKING STREET:
    depaved to a soft surface and planted with two rows of trees, keeping a paved path 20 ft (6.1 m) wide down the middle
    clear for fire engines, deliveries and the few driveways.
  - Any other residential street becomes a PARTIAL WALKING street: one shared lane at walking pace on the same 20 ft
    paved path, a soft surface with a row of trees along each curb.
  - A two-way collector or arterial goes ONE-WAY: one travel lane with pavers beside it to keep 20 ft clear, and the rest
    becomes a planted strip.
  (The 20 ft: every street keeps the width the International Fire Code, 2021 §503.2.1, sets for a fire apparatus access
  road. build.py draws the cross-sections.)
  - A collector or arterial that's already one-way keeps its lanes and gives its parking to planting (PARKING
    REDUCTION): a planted strip with trees along each curb.
Which way a one-way street runs is for a traffic study; the model doesn't say.

Sources: the City of Norfolk's street centerline (gisshare.norfolk.gov OpenData/Public_Works/FeatureServer/1: FULLNAME,
ONEWAY, SPEEDLIMIT, CLASS, ROW) and driveways (.../FeatureServer/2: geometry only), both read within the League's area.

Run (network): tools/vibe-render/.venv/bin/python tools/ghent/streets.py
"""

import json
import os
import sys

from shapely import STRtree
from shapely.geometry import LineString, Polygon
from shapely.ops import transform, unary_union

sys.path.insert(0, os.path.dirname(__file__))
import survey  # noqa: E402

ROOT = survey.ROOT
OUT = os.path.join(ROOT, "data/ghent/streets_plan.json")
CENTERLINE = f"{survey.GIS}/OpenData/Public_Works/FeatureServer/1"
DRIVEWAYS = f"{survey.GIS}/OpenData/Public_Works/FeatureServer/2"
WALKING_MAX_DRIVEWAYS = 1.0  # per 100 m, both sides: at or under this, a residential street can go car-free (ours)
DRIVEWAY_REACH_M = 14.0      # a driveway within this of the centerline opens onto the street (ours)

WHY = {
    "walking": "a residential street with {d:.1f} driveways per 100 m (at most {m:.0f}): car-free, with a firm lane kept for "
               "fire engines, deliveries and those driveways",
    "partial": "a residential street with {d:.1f} driveways per 100 m (more than {m:.0f}): one shared lane kept at walking "
               "pace for the cars that need it",
    "oneway": "a two-way {row} street: one lane each way becomes one lane one way",
    "parking": "a {row} street that's already one-way: its lanes stay, its parking goes to planting",
}


def main():
    S = json.load(open(os.path.join(ROOT, "data/ghent/survey.json")))
    cx, cy = S["meta"]["centre_ft"]
    league = unary_union([Polygon(r) for r in S["league"]])
    minx, miny, maxx, maxy = league.bounds
    env = (cx + minx / survey.FT, cy + miny / survey.FT, cx + maxx / survey.FT, cy + maxy / survey.FT)
    local = lambda g: transform(lambda x, y, z=None: ((x - cx) * survey.FT, (y - cy) * survey.FT), g)

    feats = [(f["properties"], local(survey.geom(f))) for f in survey.arcgis(
        CENTERLINE, envelope=env, out_fields="FULLNAME,ONEWAY,SPEEDLIMIT,CLASS,ROW") if survey.geom(f)]
    ftree = STRtree([g for _, g in feats])
    drives = [local(survey.geom(f)) for f in survey.arcgis(DRIVEWAYS, envelope=env, out_fields="OBJECTID") if survey.geom(f)]
    dtree = STRtree(drives)

    segments = []
    for i, s in enumerate(S["streets"]):
        line = LineString(s["line"])
        inside = line.intersection(league)
        if inside.length < 5:
            continue  # a neighbour's street, drawn as context: unchanged
        # The City's attributes for this line: the centerline feature that lies along it, by name where it can.
        mid = line.interpolate(0.5, normalized=True)
        near = [k for k in ftree.query(line.buffer(2.0)) if feats[k][1].distance(mid) < 2.0]
        near.sort(key=lambda k: (feats[k][0].get("FULLNAME") != s["name"], feats[k][1].distance(mid)))
        attrs = feats[near[0]][0] if near else {}
        oneway = attrs.get("ONEWAY") in (1, 2)
        n_drive = sum(1 for k in dtree.query(line.buffer(DRIVEWAY_REACH_M)) if drives[k].distance(line) < DRIVEWAY_REACH_M)
        per100 = 100.0 * n_drive / max(line.length, 1.0)
        if s["row"] == "residential":
            treatment = "walking" if per100 <= WALKING_MAX_DRIVEWAYS else "partial"
        else:
            treatment = "parking" if oneway else "oneway"
        why = WHY[treatment].format(d=per100, m=WALKING_MAX_DRIVEWAYS, row="collector or arterial" if s["row"] != "residential" else s["row"])
        segments.append({"i": i, "name": s["name"], "row": s["row"], "oneway": oneway, "speed": attrs.get("SPEEDLIMIT"),
                         "city_class": attrs.get("CLASS"), "driveways_per_100m": round(per100, 2), "treatment": treatment,
                         "why": why, "matched": bool(near)})

    out = {"version": 1,
           "source": "City of Norfolk street centerline (OpenData/Public_Works/FeatureServer/1: ONEWAY, SPEEDLIMIT, CLASS, ROW) "
                     "and driveways (OpenData/Public_Works/FeatureServer/2)",
           "rule": {"walking_max_driveways_per_100m": WALKING_MAX_DRIVEWAYS, "driveway_reach_m": DRIVEWAY_REACH_M,
                    "note": "Maximal (Jason's choice, 2026-11-28): every residential street walking or partial walking; "
                            "collectors and arterials one-way, or, already one-way, their parking to planting. Thresholds ours."},
           "segments": segments,
           # The driveways' outlines (survey metres), so the planting keeps out of their mouths.
           "driveways": [[[round(x, 2), round(y, 2)] for x, y in list(d.simplify(0.3).exterior.coords)[:-1]]
                         for d in drives if d.geom_type == "Polygon" and d.intersects(league.buffer(20))]}
    with open(OUT, "w") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")
    from collections import Counter
    c = Counter(s["treatment"] for s in segments)
    length = Counter()
    for s in segments:
        length[s["treatment"]] += LineString(S["streets"][s["i"]]["line"]).intersection(league).length
    print(f"{len(segments)} street lines; unmatched {sum(1 for s in segments if not s['matched'])}")
    for k in ("walking", "partial", "oneway", "parking"):
        print(f"  {k:8s} {c[k]:4d} lines, {length[k] / 1000:5.2f} km")


if __name__ == "__main__":
    main()
