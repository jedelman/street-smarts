"""
squares.py: export the Unsprawled model's 100 m squares inside the downtown box to data/downtown/squares.json.

The model is jason-edelman.org's upcycle-suburbs/data/scripts/unsprawl.py (four floors, fingers of city and country,
since 2026-12-08). The box stays the one the survey was drawn on: the squares already listed in squares.json, so
survey.json (the City's parcels, buildings and streets in that box) doesn't change.

Columns: lon, lat (square centre), people after, people today (GHSL, rescaled to the census), mean ground m NAVD88 (-9
where none), chosen (1 = a square of the new city), class after. The class is transform()'s, before the page marks
mixed squares: a chosen square is "residential"; ground the model gives back is "given back", whether it becomes
orchard or marsh, because mass.py tells the two apart by each block's own ground against the 2100 line.

Run:  python3 tools/downtown/squares.py [path to jason-edelman.org/upcycle-suburbs/data/scripts]
      (needs that repository's raw inputs; see its README)
"""

import json
import os
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
SQUARES = os.path.join(ROOT, "data/downtown/squares.json")
MODEL = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "../jason-edelman.org/upcycle-suburbs/data/scripts")


def main():
    sys.path.insert(0, os.path.abspath(MODEL))
    os.chdir(MODEL)
    import numpy as np
    import twin
    import unsprawl as U

    old = json.load(open(SQUARES))
    H, B = U.load_all()
    new, nc, chosen, info, _ = U.transform(H, B)
    f = H["f"]
    elev = np.nan_to_num(H["elev"], nan=-9)
    names = {i: n for i, n in enumerate(U.CLASSES)}
    names[U.C["marsh"]] = "given back"
    rows = []
    for lon, lat, *_ in old["rows"]:
        x, y = twin.to_km(f, np.array([lon]), np.array([lat]))
        cx, cy = twin.cell_of(x, y)
        r, c = int(cy[0]), int(cx[0])
        rows.append([lon, lat, round(float(new[r, c]), 1), round(float(H["pop"][r, c]), 1), round(float(elev[r, c]), 2),
                     int(chosen[r, c]), names[int(nc[r, c])]])
    out = dict(note="100 m squares of the Unsprawled model (jason-edelman.org upcycle-suburbs/data/scripts/unsprawl.py: "
                    "four floors, 285 people a square, in fingers of city and country) inside the downtown massing box, "
                    "exported by tools/downtown/squares.py. Columns: lon, lat (square centre), people after, people "
                    "today (GHSL, rescaled to the census), mean ground m NAVD88 (-9 where none), chosen (1 = a square of "
                    "the new city), class after (given back covers orchard and marsh alike).",
               cell_km=old["cell_km"], dry_m=U.DRY_M, columns=old["columns"], rows=rows)
    with open(SQUARES, "w") as fh:
        json.dump(out, fh)
    print(f"{len(rows)} squares, {sum(r[2] for r in rows):,.0f} people after, {sum(r[5] for r in rows)} chosen")


if __name__ == "__main__":
    main()
