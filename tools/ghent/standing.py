"""Ghent's buildings as records: what the walk draws, lands on and touches (public/sparrow/measured.js). Here, what the builder
needs to know from one: its walls, its front door, its porch, where its steps end. (The model itself holds only a plain mass
for each building, its footprint raised to its eave, which the walk shows if the records don't load.)

data/ghent/buildings.json holds a record for each standing building: its roof measured by the 2024 USGS laser survey, its
front read from the City assessor's photos. It's made in github.com/jedelman/jason-edelman.org, ghent-streets/data/scripts/
buildings, whose README says what is measured, read and only drawn, and what every key means. Lengths in a record are
centimetres from its origin `o` (survey metres); heights, centimetres above the ground. The car-free change's new buildings
are drawn as records too (dress.mjs)."""
import json
import math
import os
import subprocess

DOOR, WINDOW = (3, 4, 5), (0, 1, 2, 6)
HERE = os.path.dirname(os.path.abspath(__file__))


def at(rec, x, y):
    return rec["o"][0] + x / 100, rec["o"][1] + y / 100


def ground_walls(rec):
    """The walls that stand on the ground, each whole (a gable end comes in pieces, split under its ridge): a, c (left to
    right seen from outside is c to a), d along, n out, L."""
    lines = []
    for x0, y0, x1, y1, l0, l1, _, _, bay in rec["W"]:
        if bay or max(l0, l1) > 30:
            continue
        a, c = at(rec, x0, y0), at(rec, x1, y1)
        L = math.dist(a, c)
        if L < 0.05:
            continue
        d = ((c[0] - a[0]) / L, (c[1] - a[1]) / L)
        n = (d[1], -d[0])
        off, t0 = a[0] * n[0] + a[1] * n[1], a[0] * d[0] + a[1] * d[1]
        for q in lines:
            if q["d"][0] * d[0] + q["d"][1] * d[1] > 0.9994 and abs(a[0] * q["n"][0] + a[1] * q["n"][1] - q["off"]) < 0.08 \
                    and abs(c[0] * q["n"][0] + c[1] * q["n"][1] - q["off"]) < 0.08:
                q["runs"].append((a[0] * q["d"][0] + a[1] * q["d"][1], c[0] * q["d"][0] + c[1] * q["d"][1]))
                break
        else:
            lines.append({"d": d, "n": n, "off": off, "runs": [(t0, t0 + L)]})
    out = []
    for q in lines:
        runs = []
        for s, e in sorted(q["runs"]):
            if runs and s <= runs[-1][1] + 0.06:
                runs[-1][1] = max(runs[-1][1], e)
            else:
                runs.append([s, e])
        d, n = q["d"], q["n"]
        for s, e in runs:
            p = lambda t: (d[0] * t + n[0] * q["off"], d[1] * t + n[1] * q["off"])
            out.append({"a": p(s), "c": p(e), "d": d, "n": n, "L": e - s})
    return out


def on_wall(rec, w, o, reach=0.3):
    """Where an opening sits along wall w (metres), or None if it isn't in it."""
    t = math.radians(o[2])
    if math.cos(t) * w["n"][0] + math.sin(t) * w["n"][1] < 0.94:
        return None
    x, y = at(rec, o[0], o[1])
    dx, dy = x - w["a"][0], y - w["a"][1]
    s = dx * w["d"][0] + dy * w["d"][1]
    return s if abs(dx * w["n"][0] + dy * w["n"][1]) < reach and -0.1 < s < w["L"] + 0.1 else None


def floor_of(rec, o):
    return max(0, int((o[3] - rec["b"] + 20) // max(rec["fh"], 200)))


def front_door(rec):
    """The front door: the one its steps climb to, else the widest on the front."""
    ds = [o for o in rec["O"] if o[6] in DOOR and o[7] & 1 and floor_of(rec, o) == 0]
    if not ds:
        return None
    S = rec.get("S")
    return min(ds, key=lambda o: math.hypot(o[0] - S[0], o[1] - S[1])) if S else max(ds, key=lambda o: o[4])


def make_door(rec, w, s, clear=0.9):
    """Turn the ground-floor window nearest s along wall w into a door (or put one there), and say where it came out."""
    ws = [(abs(t - s), t, o) for o in rec["O"] if o[6] in WINDOW and floor_of(rec, o) == 0 for t in [on_wall(rec, w, o)] if t is not None]
    if ws:
        _, s, o = min(ws, key=lambda q: q[0])
    s = min(max(s, 0.7), w["L"] - 0.7)
    rec["O"] = [o for o in rec["O"] if not (floor_of(rec, o) == 0 and (t := on_wall(rec, w, o)) is not None and abs(t - s) < clear)]
    x, y = w["a"][0] + w["d"][0] * s, w["a"][1] + w["d"][1] * s
    rec["O"].append([round((x - rec["o"][0]) * 100), round((y - rec["o"][1]) * 100), round(math.degrees(math.atan2(w["n"][1], w["n"][0])), 1),
                     rec["b"] + 2, 100, 210, 3, 3])
    if rec["b"] > 20 and not porch_on(rec, w, s):  # and the steps up to it
        x, y, deg = rec["O"][-1][:3]
        rec.setdefault("T", []).append([x, y, deg, 140, max(2, round(rec["b"] / 17)), 60])
    return s


def porch_on(rec, w, s):
    """The porch over the door at s along wall w: how far it runs along the wall and out from it, its floor and the
    underside of its roof (metres), or None."""
    best = None
    for p in rec.get("P") or []:
        if p.get("v"):
            continue
        q = [at(rec, *p["u"][i:i + 2]) for i in range(0, len(p["u"]), 2)]
        al = [(x - w["a"][0]) * w["d"][0] + (y - w["a"][1]) * w["d"][1] for x, y in q]
        ou = [(x - w["a"][0]) * w["n"][0] + (y - w["a"][1]) * w["n"][1] for x, y in q]
        if min(al) - 0.3 < s < max(al) + 0.3 and min(ou) < 0.8 and max(ou) > 0.6:
            top = min((c[2] for c in p["c"]), default=rec["b"] + 265) / 100
            top = min(top, rec["b"] / 100 + rec["fh"] / 100)
            if best is None or max(ou) > best["out"]:
                best = {"lo": min(al), "hi": max(al), "out": max(ou), "deck": rec["b"] / 100, "top": top, "levels": p.get("l", 1)}
    return best


def steps_foot(rec, w):
    """Where the front steps end, along wall w and out from it, and their width; None if they climb some other way."""
    S = rec.get("S")
    if not S:
        return None
    t = math.radians(S[2])
    if math.cos(t) * w["n"][0] + math.sin(t) * w["n"][1] < 0.9:
        return None
    x, y = at(rec, S[0], S[1])
    dx, dy = x - w["a"][0], y - w["a"][1]
    return {"along": dx * w["d"][0] + dy * w["d"][1], "out": dx * w["n"][0] + dy * w["n"][1] + 0.29 * max(0, S[4] - 1), "w": S[3] / 100}


# ---------------------------------------------------------------- its colours, for the model's plain masses
def _rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def nearest(hexc, names, colors):
    """The palette's nearest colour, its hue counting for more than its lightness: brown brick is brick before it's olive."""
    def split(h):
        r, g, b = _rgb(h)
        return ((r + g + b) / 3, (r - g) * 2.0, (g - b) * 1.5)
    c = split(hexc)
    return min(names, key=lambda n: sum((a - b) ** 2 for a, b in zip(c, split(colors[n]))))


# ---------------------------------------------------------------- the new buildings
def dress(jobs):
    """Each job, {"ring": [[x, y], …] anticlockwise, "sides": ["street" | "court" | "yard" | "blind", …]}, as records: a five-
    floor building, its long fronts broken into several (dress.mjs, with the Ghent Streets patterns' own generator)."""
    out = subprocess.run(["node", os.path.join(HERE, "dress.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def trim(rec):
    """A building outside the Ghent Neighborhood League's area, seen across a street or from the air: without the thin things."""
    return {**{k: v for k, v in rec.items() if k not in ("J", "K", "S", "E")}, "E": [e for e in rec["E"] if e[6]]}
