"""Turn light into colour, and pack the room for a phone.

    python paint.py work/ ../../public/sites/carriage-house/model.glb && node words.mjs

Reads what light.py wrote. Each corner's colour is its paint times the light on it, through a film curve, once for each hour. Eyes adjust between a bright
street and a dim room, so each side of the walls has its own exposure. Faces no light reaches are dropped (nobody can see them), and flat ones are joined
again wherever the light on them hardly changes.
"""
import argparse
import ctypes as C
import json
import math
import os
import struct

import meshoptimizer as mo
import meshoptimizer.simplifier
import numpy as np

# The package forgets to say what this call takes, so its one fraction can't be passed.
mo.simplifier.lib.meshopt_simplifyWithAttributes.argtypes = [C.c_void_p, C.c_void_p, C.c_size_t, C.c_void_p, C.c_size_t, C.c_size_t, C.c_void_p, C.c_size_t, C.c_void_p, C.c_size_t, C.c_void_p, C.c_size_t, C.c_float, C.c_uint, C.c_void_p]
mo.simplifier.lib.meshopt_simplifyWithAttributes.restype = C.c_size_t

mo.encode_vertex_version(0)             # what the glTF extension reads
SQUEEZE = ["KHR_mesh_quantization", "EXT_meshopt_compression"]
LUM = np.array([.2126, .7152, .0722])
INSIDE, OUTSIDE = .017, .0042            # how much each side's light is turned up: a wall by the lamps, and the sidewalk, both come out about mid-grey
DIM, BRIGHT = ("Glass",), ("Bulb glow", "Emergency lamp glow")
FLOORS = ("Courtyard paving", "Worn limestone flags")
SKIN = ("Roofing", "Eaves boards", "Roof chimney for the hood fan", "Sidewalk", "Street")


def film(c):
    return (c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14)).clip(0, 1)


def srgb(c):
    return np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)


def compact(tri, *columns):
    used, back = np.unique(tri, return_inverse=True)
    return (back.reshape(-1, 3), *(c[used] for c in columns))


def simplify(pos, col, nor, tri, error):
    """Fewer triangles, keeping the shape within `error` metres and the colours close."""
    many = np.concatenate([col, nor], 1).astype(np.float32)
    weights = np.array([.05] * col.shape[1] + [.004] * 3, np.float32)       # a colour out by its whole range counts as 5 cm
    out = np.zeros(tri.size, np.uint32)
    n = mo.simplify_with_attributes(out, tri.astype(np.uint32).reshape(-1), pos.astype(np.float32), many, weights, target_index_count=0, target_error=error, options=mo.SIMPLIFY_ERROR_ABSOLUTE)
    return out[:n].reshape(-1, 3).astype(np.int64)


def settle(light, group, open_ground, smooth=2):
    """Mend the light where a corner is buried behind something: it would smear darkness over the whole face, so it borrows from its neighbours on the same
    surface: a little less in a joint, all of it on open ground, which only goes under a pavement. Then calm the grain by letting neighbours share."""
    e = np.unique(np.sort(np.concatenate([group[:, [0, 1]], group[:, [1, 2]], group[:, [2, 0]]]), 1), axis=0)
    e = e[e[:, 0] != e[:, 1]]
    a, b = np.concatenate([e[:, 0], e[:, 1]]), np.concatenate([e[:, 1], e[:, 0]])
    count = len(light)
    k = light.shape[1]
    total = light.sum(1)
    good = total > np.where(open_ground, .15 * np.median(total[open_ground & (total > .01)]) if open_ground.any() else 0, .01)

    def around(v, ok):
        w = ok[b].astype(float)
        n = np.bincount(a, w, count)
        return np.stack([np.bincount(a, v[b, i] * w, count) for i in range(k)], 1) / np.maximum(n, 1)[:, None], n > 0

    for _ in range(12):
        near, any_ = around(light, good)
        fresh = ~good & any_
        if not fresh.any():
            break
        light[fresh], good = near[fresh] * np.where(open_ground[fresh], 1, .7)[:, None], good | fresh
    near, any_ = around(light, good)                                        # a corner tucked into a joint: shaded, but not a hole
    floor = near.sum(1) * .4
    low = any_ & ~open_ground & (light.sum(1) < floor)
    light[low] = near[low] * .4
    for _ in range(smooth):
        near, any_ = around(light, good)
        light = np.where(any_[:, None], light * .5 + near * .5, light)
    return light


def patch(lit, spot, facing, group, own, names):
    """A brick can have a post on every corner and still be in plain sight. On a floor, a dark place takes the light of the nearest lit one, if that's close by."""
    for name in FLOORS:
        if name not in names:
            continue
        g = np.unique(group[own == names.index(name)])
        g = g[facing[g, 2] > .9]
        g = g[spot[g, 2] > spot[g, 2].max() - .004]
        total = sum(v[g].sum(1) for v in lit.values())
        dark, fair = g[total < .01], g[total >= .01]
        for k in dark:
            far = np.linalg.norm(spot[fair, :2] - spot[k, :2], axis=1)
            near = np.argsort(far)[:6]
            if far[near[0]] < .16:
                for v in lit.values():
                    v[k] = v[fair[near]].mean(0)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("work"), a.add_argument("out"), a.add_argument("--error", type=float, default=.0016)
    a = a.parse_args()
    d = np.load(os.path.join(a.work, "light.npz"))
    with open(os.path.join(a.work, "light.json")) as f:
        told = json.load(f)
    names, paint, hours = told["names"], told["paint"], told["hours"]
    p, tri, own, mat, group, spot, facing = (d[k] for k in ("p", "tri", "own", "mat", "group", "spot", "facing"))

    lit = {h: d["sky_" + h] + d["lamps"] * up for h, up in hours.items()}
    inside = (np.abs(spot[:, 0]) < 2.965) & (np.abs(spot[:, 1]) < 3.865) & (spot[:, 2] < 4.62)
    ours = told.get("ours", names.index("Street"))                           # things from here on are the street's, not the room's
    skin = (own >= ours) | np.isin(own, [k for k, n in enumerate(names) if n in SKIN or n.startswith("Clapboard")])
    inside[group[skin]] = False                                              # the roof and siding face the weather, wherever they are
    # Eyes open as the sky dims: most of the way outside, a little inside, where the lamps are coming up.
    bright = {h: told.get("levels", {}).get(h) or 1.0 for h in lit}
    first = bright[next(iter(lit))]
    turn = {h: np.where(inside, INSIDE * (first / bright[h]) ** .12, OUTSIDE * (first / bright[h]) ** .86)[:, None] for h in lit}
    patch(lit, spot, facing, group, own, names)
    seen = sum(v @ LUM for v in lit.values())

    glass = np.array([m["name"].startswith(DIM) for m in paint])
    glow = np.array([m["name"] in BRIGHT for m in paint])
    keep = (seen[group].max(1) > .003) | glass[mat] | glow[mat]
    print(f"{keep.sum()} of {len(tri)} triangles can be seen")
    tri, own, mat, group = tri[keep], own[keep], mat[keep], group[keep]
    open_ground = np.zeros(len(spot), bool)
    open_ground[group[np.isin(own, [k for k, n in enumerate(names) if k >= ours and n in ("Street", "Lawn")])]] = True
    mended = settle(np.concatenate(list(lit.values()), 1).astype(np.float64), group, open_ground)
    lit = {h: mended[:, k * 3:k * 3 + 3] for k, h in enumerate(lit)}

    # One vertex for each place, way of facing and paint.
    key, back = np.unique(np.stack([tri.reshape(-1), group.reshape(-1), np.repeat(mat, 3)], 1), axis=0, return_inverse=True)
    v, g, m = key.T
    tri = back.reshape(-1, 3)
    base = np.array([k["base"] for k in paint])
    for k, q in enumerate(paint):
        if q["name"] == "Leaves":
            base[k] *= 1.9                                                   # a leaf also glows with the light on its far side, which light.py doesn't follow
        elif q["name"] == "Trunks":
            base[k] = base[k] * .55 + base[k] @ LUM * .45                    # bark is greyer than the walk's
        elif q["name"] == "House walls":
            base[k] = base[k] * .6 + base[k] @ LUM * .4                      # so is old brick: plain paint through a film curve comes out too red
    base = base[m]
    pos, nor = p[v][:, [0, 2, 1]] * [1, 1, -1], facing[g][:, [0, 2, 1]] * [1, 1, -1]      # Blender's z is up; the walk's y is
    cols, ground, street = {}, [], [names.index(n) for n in ("Street", "Lawn") if n in names]
    for h in lit:
        c = film(base * lit[h][g] * turn[h][g])
        c[glow[m]] = [1, .86, .58]
        flat = np.isin(np.repeat(own, 3)[np.unique(back, return_index=True)[1]], street)
        away = np.hypot(*p[v][:, :2].T)
        far = film(np.array(paint[-1]["base"]) * np.median(lit[h][np.unique(group[np.isin(own, street)])], 0) * turn[h][~inside][0])      # the open street, clear of the building
        near, wide = (5.5, 3.3) if ours + 1 == len(names) else (52, 20)
        if near > 50:
            far = np.median(c[flat & (away > near)], 0)
        edge = ((away - near) / wide).clip(0, 1)[:, None] * flat[:, None]
        c = c * (1 - edge) + far * edge                                      # its patch of street runs into the walk's ground without a seam
        ground.append(srgb(far).round(4).tolist())
        cols[h] = srgb(c)
    col = np.concatenate([cols[h] for h in lit], 1)

    solid, clear, about = ([], [], [], []), ([], [], [], []), ([], [], [], [])
    for i in range(len(names)):
        for see, box in ((False, about if ours <= i and ours + 1 < len(names) else solid), (True, clear)):
            t = tri[(own == i) & (glass[mat] == see)]
            if not len(t):
                continue
            t, q, c, n = compact(t, pos, col, nor)
            if names[i] not in ("Leaves", "Shrubs"):
                t = simplify(q, c, n, t, a.error * (12 if box is about else 1 if np.abs(q[:, [0, 2]]).max() < 4 else 2))
            if not len(t):
                continue
            t, q, c, n = compact(t, q, c, n)
            first = sum(map(len, box[1]))
            box[0].append(t + first), box[1].append(q), box[2].append(c), box[3].append((i, len(t)))

    # Every piece's name, and nothing else about it: words.mjs reads them and puts the words in.
    table = {"version": 1, "strings": names, "elements": [[None, None, None, i, None, None, None, None] for i in range(len(names))], "facts": {},
             "light": {"version": 1, "hours": list(lit), "ground": ground}}

    blob, views, accessors, meshes, nodes = b"", [], [], [], []

    whole_size = 0

    def add(data, kind, type_, target, stride=None, **more):
        nonlocal blob, whole_size
        blob += b"\0" * (-len(blob) % 4)
        if stride:
            small = mo.encode_vertex_buffer(np.ascontiguousarray(data).view(np.uint8).reshape(-1, stride), len(data), stride)
        else:
            small = mo.encode_index_buffer(data, data.size, int(data.max()) + 1)
        how = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(small), "byteStride": stride or 4, "count": len(data) if stride else data.size, "mode": "ATTRIBUTES" if stride else "TRIANGLES"}
        views.append({"buffer": 1, "byteOffset": whole_size, "byteLength": data.nbytes, "target": target, **({"byteStride": stride} if stride else {}), "extensions": {"EXT_meshopt_compression": how}})
        whole_size += data.nbytes + -data.nbytes % 4
        accessors.append({"bufferView": len(views) - 1, "componentType": kind, "count": len(data) if type_ != "SCALAR" else data.size, "type": type_, **more})
        blob += small
        return len(accessors) - 1

    for name, box, material in (("room", solid, 0), ("street", about, 0), ("glass", clear, 1)):
        if not box[0]:
            continue
        low, high = min(q.min() for q in box[1]), max(q.max() for q in box[1])
        scale = float(high - low) / 65535
        t, q, c = (np.concatenate(x) for x in box[:3])
        order = np.zeros(len(q), np.uint32)
        ranges, first = [], 0
        for i, n in box[3]:
            ranges += [i, first, n]
            first += n
        used = np.full(len(q), -1, np.int64)                       # number vertices in the order they're used, so the file squeezes well
        _, where = np.unique(t.reshape(-1), return_index=True)
        seq = t.reshape(-1)[np.sort(where)]
        used[seq] = np.arange(len(seq))
        t, q, c = used[t], q[seq], c[seq]
        whole = np.zeros((len(q), 4), np.uint16)
        whole[:, :3] = np.round((q - low) / scale)
        att = {"POSITION": add(whole, 5123, "VEC3", 34962, 8, min=whole[:, :3].min(0).tolist(), max=whole[:, :3].max(0).tolist())}
        for k, h in enumerate(lit):
            x = np.full((len(q), 4), 255, np.uint8)
            x[:, :3] = np.round(c[:, k * 3:k * 3 + 3] * 255)
            att[f"_LIGHT_{k}"] = add(x, 5121, "VEC4", 34962, 4, normalized=True)
        meshes.append({"name": name, "extras": {"ranges": ranges}, "primitives": [{"attributes": att, "indices": add(t.astype(np.uint32).reshape(-1), 5125, "SCALAR", 34963), "material": material}]})
        nodes.append({"mesh": len(meshes) - 1, "name": name, "scale": [scale] * 3, "translation": [float(low)] * 3, "extras": {"ranges": ranges}})
        print(f"{name}: {len(t)} triangles, {len(q)} vertices")
    gltf = {"asset": {"version": "2.0", "generator": "street-smarts tools/carriage-house"}, "scene": 0, "extensionsUsed": SQUEEZE, "extensionsRequired": SQUEEZE,
            "scenes": [{"nodes": [len(nodes)]}], "nodes": nodes + [{"name": "carriage-house", "children": list(range(len(nodes))), "extras": {"streetSmarts": table}}],
            "meshes": meshes, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob) + (-len(blob) % 4)}, {"byteLength": whole_size, "extensions": {"EXT_meshopt_compression": {"fallback": True}}}],
            "materials": [{"name": "painted with light", "doubleSided": True}, {"name": "glass", "doubleSided": True, "alphaMode": "BLEND", "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, .12]}}]}
    gltf = {k: x for k, x in gltf.items() if x is not None}
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob += b"\0" * (-len(blob) % 4)
    with open(a.out, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    print(f"{os.path.getsize(a.out) / 1e6:.1f} MB, for {', '.join(lit)}")


main()
