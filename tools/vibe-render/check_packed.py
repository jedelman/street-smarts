#!/usr/bin/env python3
"""Fail if a published .glb isn't packed (see pack_glb.py), or if its
street-level detail table is malformed.

An unpacked cadquery GLB draws one call per B-rep face (12k-18k on the real
scenarios), which is what choked laptops and phones in both the gallery's
<model-viewer> and walk.html. This keeps that from coming back unnoticed.

The detail table (pack_glb.add_detail) is what walk.html builds windows and
storefronts from; a table whose byte sizes don't match its counts, or whose
openings and shops point at walls that aren't there, would draw nonsense.

Where greens are sunk (greens.py), the walk opens its ground disc over them, so
any gap in the model's own ground there would show the sky underneath.

    python check_packed.py public/vibe-render/*.glb
"""

import sys

import numpy as np
from PIL import Image, ImageDraw

from pack_glb import node_matrix, read_accessor, read_glb

MAX_PRIMITIVES = 64


def detail_problems(gltf, bin_chunk, table):
    """Empty when the detail table is absent or well formed; else what's wrong."""
    d = table.get("detail")
    if not d:
        return []
    if d.get("version") != 2:
        return [f"detail version {d.get('version')}"]
    views = gltf["bufferViews"]
    out = []
    w, o = d["walls"], d["openings"]
    if views[w["bufferView"]]["byteLength"] != w["count"] * 9 * 4:
        out.append("walls table size doesn't match its count")
    if views[o["bufferView"]]["byteLength"] != o["count"] * 6 * 2:
        out.append("openings table size doesn't match its count")
    if out:
        return out
    v = views[o["bufferView"]]
    ops = np.frombuffer(bin_chunk, np.uint16, o["count"] * 6, v.get("byteOffset", 0)).reshape(-1, 6)
    if o["count"] and ops[:, 0].max() >= w["count"]:
        out.append("an opening points at a wall that isn't there")
    if any(row[0] >= w["count"] or not row[1] < row[3] < row[2] for row in d["shops"]["rows"]):
        out.append("a shop front points at a missing wall, or its door isn't inside it")
    return out


def street_problems(table):
    """Empty when the streets table is absent or well formed; else what's wrong.

    walk.html lays stones along these lines, and hangs lanterns and sets posts
    from them, so a stretch with no length or no width would draw nonsense."""
    s = table.get("streets")
    if not s:
        return []
    if s.get("version") != 1:
        return [f"streets version {s.get('version')}"]
    bad = [row[0] for row in s["rows"]
           if len(row) != len(s["fields"]) or not row[3] > 0 or len(row[4]) < 4 or len(row[4]) % 2
           or not np.isfinite(row[4]).all()]
    return [f"{len(bad)} streets with no width or no line, like {bad[0]}"] if bad else []


def low_ground(gltf, bin_chunk):
    """Every triangle that faces up within 0.7 m of the land: (n, 3, 3), in metres, y up."""
    found = []

    def walk(i, above):
        node = gltf["nodes"][i]
        here = above @ node_matrix(node)
        if "mesh" in node and "EXT_mesh_gpu_instancing" not in node.get("extensions", {}):
            for prim in gltf["meshes"][node["mesh"]]["primitives"]:
                v = read_accessor(gltf, bin_chunk, prim["attributes"]["POSITION"]).astype(float) @ here[:3, :3].T + here[:3, 3]
                t = v[read_accessor(gltf, bin_chunk, prim["indices"]).ravel()].reshape(-1, 3, 3)
                found.append(t[t[:, :, 1].max(1) < 0.7])
        for c in node.get("children", []):
            walk(c, here)

    for i in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        walk(i, np.eye(4))
    t = np.concatenate(found)
    return t[np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])[:, 1] > 1e-9]


def sunk_problems(gltf, bin_chunk, table, scale=8, spare=0.5):
    """Empty when no green is sunk, or each has ground all over it (to `spare` m2, on a 12.5 cm grid); else what's missing."""
    s = table.get("sunk")
    if not s:
        return []
    if s.get("version") != 1 or not s.get("rings"):
        return [f"sunk greens version {s.get('version')}, {len(s.get('rings') or [])} outlines"]
    ground, bad = low_ground(gltf, bin_chunk), []
    for k, ring in enumerate(s["rings"]):
        p = np.array(ring).reshape(-1, 2)
        lo, hi = p.min(0) - 1, p.max(0) + 1
        near = ground[((ground[:, :, (0, 2)].max(1) > lo) & (ground[:, :, (0, 2)].min(1) < hi)).all(1)][:, :, (0, 2)]
        size = tuple(int(v) for v in (hi - lo) * scale)
        have, want = Image.new("1", size), Image.new("1", size)
        pen = ImageDraw.Draw(have)
        for t in near:
            pen.polygon([tuple(q) for q in (t - lo) * scale], fill=1)
        ImageDraw.Draw(want).polygon([tuple(q) for q in (p - lo) * scale], fill=1)
        gone = float((np.array(want) & ~np.array(have)).sum()) / scale**2
        if gone > spare:
            bad.append(f"{gone:.1f} m2 of ground missing in sunk green {k}")
    return bad


failed = False
for path in sys.argv[1:]:
    gltf, bin_chunk = read_glb(path)
    prims = sum(len(m["primitives"]) for m in gltf.get("meshes", []))
    table = (gltf.get("nodes") or [{}])[0].get("extras", {}).get("streetSmarts")
    problems = detail_problems(gltf, bin_chunk, table) + street_problems(table) + sunk_problems(gltf, bin_chunk, table) if table else []
    ok = prims <= MAX_PRIMITIVES and table and table.get("version") == 1 and table.get("elements") and not problems
    d = (table or {}).get("detail")
    extra = f", {d['openings']['count']} openings, {len(d['shops']['rows'])} shop fronts" if d else ""
    if table and table.get("streets"):
        extra += f", {len(table['streets']['rows'])} streets"
    if table and table.get("sunk"):
        extra += f", {len(table['sunk']['rings'])} sunk greens"
    print(f"{'ok' if ok else 'FAIL'} {path}: {prims} primitives, {len(table['elements']) if table else 0} elements{extra}"
          + (f" ({'; '.join(problems)})" if problems else ""))
    failed |= not ok
sys.exit(1 if failed else 0)
