"""Sort what street.mjs lifted out of the Ghent walk into the street that stands round the room.

    python street.py today.json street.npz [--drop -0.178] [--clear x0 z0 x1 z1]

Houses, lots, paving and trees as Ghent's survey has them (public/sites/README.md says what was measured and what was drawn). People, birds, signs
and everything the proposal would change are left out. Leaves are summer green, because the evening is in August; the Ghent walk's are November's. --drop is how
far the street lies under the room's floor. --clear cuts the lawn away from one patch of ground, where the room brings its own paving.
"""
import argparse
import base64
import json

import numpy as np

SUMMER = np.array([.12, .22, .05])
LAWN = np.array([.13, .19, .055])
NEAR = 38.0


def tamed(c):
    """The colours read off photographs are the walk's, a little stronger than brick and paint are."""
    return c * .7 + c @ [[.2126], [.7152], [.0722]] * .3


def cut_out(p, c, x0, z0, x1, z1):
    """Triangles with a rectangle of ground cut out of them."""
    P, C = [], []
    for t, k in zip(p, c):
        q = [np.array(v) for v in t]
        for axis, at, side in ((0, x0, 1), (0, x1, -1), (2, z0, 1), (2, z1, -1)):          # side by side, keep what's outside and go on with what's inside
            out, inn = [], []
            for a, b in zip(q, q[1:] + q[:1]):
                da, db = (a[axis] - at) * side, (b[axis] - at) * side
                (inn if da >= 0 else out).append(a)
                if da * db < 0:
                    m = a + (b - a) * da / (da - db)
                    inn.append(m), out.append(m)
            for i in range(1, len(out) - 1):
                P.append([out[0], out[i], out[i + 1]]), C.append(k)
            q = inn
            if len(q) < 3:
                break
    return np.array(P), np.array(C)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("lifted"), a.add_argument("out"), a.add_argument("--drop", type=float, default=-.178)
    a.add_argument("--clear", type=float, nargs=4)
    a = a.parse_args()
    with open(a.lifted) as f:
        d = json.load(f)
    read = lambda s, n: np.frombuffer(base64.b64decode(s), np.float32).reshape(-1, *n).astype(np.float64)
    rng = np.random.default_rng(7)
    things = {}

    def add(kind, p, c):
        if len(p):
            things.setdefault(kind, []).append((p, np.broadcast_to(c, (len(p), 3))))

    for h in d["houses"]:
        p, c = read(h["P"], (3, 3)), read(h["C"], (3, 3))[:, 0]
        if h["k"] == "rail":
            if h["d"] > NEAR + 15:
                continue
            q = p.reshape(-1, 6, 3)                                          # a railing comes as a panel with a picture of bars on it: make the bars
            for (a0, b0, c0), (_, _, d0) in zip(q[:, :3], q[:, 3:]):
                long, up = b0 - a0, d0 - a0
                n = max(2, int(np.linalg.norm(long) / .15))
                w = long / max(np.linalg.norm(long), 1e-6) * .012
                s = a0 + long * (np.arange(n + 1) / n)[:, None]
                bars = np.stack([np.stack([s - w, s + w, s + w + up], 1), np.stack([s - w, s + w + up, s - w + up], 1)], 1).reshape(-1, 3, 3)
                t = np.array([0, 1, 0]) * .05
                e = a0 + up - t
                add("Rails", np.concatenate([bars, [[e, e + long, e + long + t], [e, e + long + t, e + t]]]), c[0])
            continue
        add({"glass": "Window glass", "roof": "House roofs"}.get(h["k"], "House walls"), p, tamed(c) + .16 * (h["k"] == "glass"))    # panes give back some of the sky

    for q in d["parts"]:
        i, p, c = q["info"], read(q["P"], (3, 3)), read(q["C"], (3,))
        low = p[..., 1].min()
        if i["groups"]:
            if i["groups"][0] in ("streets", "sidewalks", "lots"):
                grass = i["groups"][0] == "lots" and c.mean() > .2                # a lot the proposal would change is still a lawn today
                add("Lawn" if grass else "Street", p, LAWN if grass else c * (.6 if i["groups"][0] == "sidewalks" else 1.4))
        elif i["inst"] and i["tri"] in (355, 394):                           # leaves
            away = np.linalg.norm(p.mean(1)[:, [0, 2]], axis=1)
            some = rng.random(len(p)) < np.where(away < NEAR, .5, .2)
            p, away = p[some], away[some]
            m = p.mean(1, keepdims=True)
            p = m + (p - m) * np.where(away < NEAR, 1.35, 2.0)[:, None, None]
            shade = (c[some].sum(1) / max(c.sum(1).mean(), 1e-6)).clip(.6, 1.5)[:, None]
            add("Leaves", p, SUMMER * shade)
        elif i["inst"] and i["tri"] == 80:
            add("Shrubs", p, SUMMER * .8)
        elif not i["inst"] and i["vc"] and not i["map"] and -.4 < low < -.05 and i["mat"] == "MeshLambertMaterial":
            add("Trunks", p, c)

    if a.clear and "Lawn" in things:
        things["Lawn"] = [cut_out(p, c, *a.clear) for p, c in things["Lawn"]]
        things["Lawn"] = [(p, c) for p, c in things["Lawn"] if len(p)]

    ring = np.linspace(0, 2 * np.pi, 49)                                     # the verges, which the survey leaves blank
    rim = np.stack([np.cos(ring) * 76, np.full(49, -.012), np.sin(ring) * 76], 1)
    add("Lawn", np.stack([np.tile([0, -.012, 0], (48, 1)), rim[1:], rim[:-1]], 1), LAWN * .9)

    names, P, C, own = list(things), [], [], []
    for k, n in enumerate(names):
        p, c = (np.concatenate(x) for x in zip(*things[n]))
        p = p + [0, a.drop, 0]
        print(f"{n}: {len(p)} triangles, {np.linalg.norm(p.mean(1)[:, [0, 2]], axis=1).max():.0f} m out")
        P.append(np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)), C.append(c), own.append(np.full(len(p), k))      # the walk's z runs south; Blender's y runs north
    np.savez_compressed(a.out, names=names, p=np.concatenate(P).astype(np.float32), color=np.concatenate(C).astype(np.float32), own=np.concatenate(own))


if __name__ == "__main__":
    main()
