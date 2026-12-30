"""Work out how the evening's sky and the lamps light the carriage house, everywhere on every surface.

    python light.py room.glb work/ --turn 26.9 --sky 730=evening-730.exr:0.617 746=evening-746.exr:0.973 [--samples 64]

Needs `pip install bpy meshoptimizer` and no graphics card. It smooths away edges too small to see, cuts the big faces finely enough to hold soft light, puts
a small white probe wherever light is wanted, and lets Cycles bring light to the probes: once for each sky, once for the lamps. work/light.npz holds the
result, and paint.py turns it into colour. Probes stand a little in from an edge, so a table's leg doesn't shade the whole flagstone it stands on.

--sky NAME=PANORAMA:LAMPS is one hour: its sky as raw light in cd/m2 (an equirectangular .exr, north in the middle), and how far up the lamps are.
--around street.npz stands what street.py made round the room, to be lit with it and to shade it.
--again old/ takes the light from an earlier run wherever nothing within a metre or so has changed, and works out the rest.
--turn is how far the building is turned: its own south faces that many degrees west of true south.
NAME.sun.json beside the panorama holds the sun itself: {"bearing", "height", "lux": [r, g, b]}.
"""
import argparse
import json
import math
import os
import time

import bpy  # first: it brings bmesh with it
import bmesh
import meshoptimizer as mo
import numpy as np

LAMP_CD = 64.0          # a 60-watt bulb, in candelas
WARM = np.array([1.0, .56, .22])   # 2700 K, linear
SHADES = ("Linen shades", "Linen door curtains", "Linen half curtains")   # cloth: light comes through
GLASS, GLOW = ("Glass",), ("Bulb glow", "Emergency lamp glow")


def saw(v, t, step):
    """Join the triangles of each flat face into one panel, then saw the panels along a grid, `step` metres apart each way."""
    bm = bmesh.new()
    at = [bm.verts.new(x) for x in v]
    for f in t:
        try:
            bm.faces.new([at[k] for k in f])
        except ValueError:                       # the same face twice
            pass
    if np.ptp(v, axis=0).max() > step:
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(.6), verts=bm.verts, edges=bm.edges)
        for axis in range(3):
            low, high = v[:, axis].min(), v[:, axis].max()
            for k in np.arange(math.floor(low / step), high / step + 1) + .37:
                if low + .004 < k * step < high - .004:
                    where, way = [0, 0, 0], [0, 0, 0]
                    where[axis], way[axis] = k * step, 1
                    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=where, plane_no=way)
        bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.verts.index_update()
    v, t = np.array([x.co[:] for x in bm.verts]), np.array([[x.index for x in f.verts] for f in bm.faces])
    bm.free()
    return v, t


OUTSIDE = {"Roofing", "Clapboard 01", "Clapboard 02", "Clapboard 03", "Clapboard 04", "Sidewalk"}


def outdoors(path):
    """What stands round the room: each thing's name, its triangles sawn finely near the room and coarsely far off, and their paint."""
    d = np.load(path)
    names, p, c, own = d["names"].tolist(), d["p"].astype(np.float64), d["color"], d["own"]
    shade = np.round(c.clip(0, 1) ** (1 / 2.2) * 24).astype(int)
    out = []
    for k, name in enumerate(names):
        away = np.hypot(*np.moveaxis(p[..., :2], -1, 0)).min(1)
        ring = np.digitize(away, [14, 40])
        for one in np.unique(shade[own == k], axis=0):
            here = (own == k) & (shade == one).all(1)
            base = c[here].mean(0).clip(0, .9)
            for r in np.unique(ring[here]):
                q = p[here & (ring == r)]
                if name in ("Street", "Lawn", "House walls", "House roofs"):
                    if name in ("Street", "Lawn"):                                     # its triangles are as long as the street
                        v, t = np.unique(np.round(q.reshape(-1, 3), 4), axis=0, return_inverse=True)
                        for step in (24, 6):
                            v, t = saw(v, t.reshape(-1, 3), step)
                            near = np.hypot(*v[t].mean(1)[:, :2].T) < (34 if step == 24 else 15)
                            far_v, far_t = v, t[~near]
                            if len(far_t):
                                out.append((name, base, *saw(far_v, far_t, 6 if step == 24 else 2)))
                            t = t[near]
                            if not len(t):
                                break
                        if len(t):
                            out.append((name, base, *saw(v, t, .5)))
                        continue
                    v, t = np.unique(np.round(q.reshape(-1, 3), 4), axis=0, return_inverse=True)
                    out.append((name, base, *saw(v, t.reshape(-1, 3), (.7, 1.6, 4)[r])))
                else:
                    v, t = np.unique(np.round(q.reshape(-1, 3), 4), axis=0, return_inverse=True)
                    out.append((name, base, v, t.reshape(-1, 3)))
    return names, out


def simple(v, t, error):
    """The same shape with as few triangles as stay within `error` metres of it."""
    out, used = np.zeros(t.size, np.uint32), np.unique(t)
    local = np.searchsorted(used, t).astype(np.uint32).reshape(-1)
    pos = v[used].astype(np.float32)
    n = mo.simplify(out, local, pos, target_index_count=0, target_error=error, options=mo.SIMPLIFY_ERROR_ABSOLUTE | mo.SIMPLIFY_LOCK_BORDER * 0)
    return used[out[:n].reshape(-1, 3)]


def room(path, fine, coarse, on, off):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    things = [o for o in bpy.data.objects if o.type == "MESH"]
    names, mats, P, T, own, mat, at = [], {}, [], [], [], [], 0
    for i, o in enumerate(sorted(things, key=lambda o: o.name)):
        me = o.data
        me.calc_loop_triangles()
        v = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", v)
        w = np.array(o.matrix_world)
        v = v.reshape(-1, 3) @ w[:3, :3].T + w[:3, 3]
        t = np.empty(len(me.loop_triangles) * 3, np.int64)
        me.loop_triangles.foreach_get("vertices", t)
        t = t.reshape(-1, 3)
        k = np.empty(len(me.loop_triangles), np.int64)
        me.loop_triangles.foreach_get("material_index", k)
        if np.linalg.det(w[:3, :3]) < 0:
            t = t[:, ::-1]
        slots = [mats.setdefault(m.name, len(mats)) for m in me.materials]
        names.append(o.name)
        v, back = np.unique(np.round(v, 5), axis=0, return_inverse=True)
        t, k = back.reshape(-1)[t], np.array(slots)[k]
        error = off if o.name in OUTSIDE or v[:, 0].min() > 3.1 else on          # beyond the courtyard wall, a little rougher
        for one in np.unique(k):
            keep = simple(v, t[k == one], error)
            if not len(keep):
                continue
            used, keep = np.unique(keep, return_inverse=True)
            q, keep = saw(v[used], keep.reshape(-1, 3), coarse if error == off else fine)
            P.append(q), T.append(keep + at), own.append(np.full(len(keep), i)), mat.append(np.full(len(keep), one))
            at += len(q)
    p, tri, own, mat = np.concatenate(P), np.concatenate(T), np.concatenate(own), np.concatenate(mat)
    area = np.linalg.norm(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), axis=1) / 2
    tri, own, mat = tri[area > 1e-9], own[area > 1e-9], mat[area > 1e-9]
    paint = [None] * len(mats)
    for name, k in mats.items():
        i = bpy.data.materials[name].node_tree.nodes["Principled BSDF"].inputs
        paint[k] = dict(name=name, base=list(i["Base Color"].default_value)[:3], metal=i["Metallic"].default_value, rough=i["Roughness"].default_value, alpha=i["Alpha"].default_value)
    return names, paint, p, tri, own, mat


def soften(p, tri, own, near, loose, crease=42.0):
    """A normal for each corner, smooth across gentle bends and sharp at edges; and which corners are close and alike enough to share one probe."""
    c = p[tri]
    face = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    area = np.linalg.norm(face, axis=1, keepdims=True)
    unit = face / np.maximum(area, 1e-12)
    same = np.unique(np.concatenate([own.repeat(3)[:, None], np.round(c.reshape(-1, 3) * 1e4)], 1), axis=0, return_inverse=True)[1].reshape(-1)
    order = np.argsort(same, kind="stable")
    starts = np.searchsorted(same[order], np.arange(same.max() + 2))
    who, limit = order // 3, math.cos(math.radians(crease))
    normal, sizes = np.zeros((len(same), 3)), np.diff(starts)
    for n in np.unique(sizes):                                                   # corners that meet n at a time
        rows = starts[:-1][sizes == n][:, None] + np.arange(n)
        for part in np.array_split(rows, max(1, len(rows) * n * n // 4_000_000 + 1)):
            f = who[part]
            close = np.einsum("aik,ajk->aij", unit[f], unit[f]) > limit
            normal[order[part].reshape(-1)] = np.einsum("aij,ajk->aik", close.astype(float), face[f]).reshape(-1, 3)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    normal[loose[own].repeat(3)] = [0, 0, 1]                                      # leaves hang every way: light them by where they are
    key = np.concatenate([own.repeat(3)[:, None], np.round(c.reshape(-1, 3) / near[own].repeat(3)[:, None]), np.round(normal * 2.2)], 1).astype(np.int64)
    return normal, np.unique(key, axis=0, return_inverse=True)[1].reshape(-1)


def unchanged(old, spot, facing, own, group, reach=.75):
    """Which places to light again, given an earlier run: any that weren't there before, and any within a metre or so of something that came or went."""
    z = np.load(os.path.join(old, "light.npz"))
    def keys(spot, facing, own, group):
        whose = np.zeros(len(spot), np.int64)
        whose[group.reshape(-1)] = own.repeat(3)
        k = np.concatenate([np.round(spot.astype(np.float32) * 500), np.round(facing.astype(np.float32) * 20), whose[:, None]], 1).astype(np.int32)
        return np.ascontiguousarray(k).view([("", np.int32)] * k.shape[1]).reshape(-1)
    now, then = keys(spot, facing, own, group), keys(z["spot"], z["facing"], z["own"], z["group"])
    seen, first = np.unique(then, return_index=True)
    at = np.searchsorted(seen, now).clip(0, len(seen) - 1)
    same = seen[at] == now
    cell = lambda p: np.floor(p / reach).astype(np.int64)
    moved = np.unique(np.concatenate([cell(spot[~same]), cell(z["spot"][~np.isin(then, now)])]), axis=0)
    step = np.stack(np.meshgrid(*[[-1, 0, 1]] * 3, indexing="ij"), -1).reshape(-1, 3)
    flat = lambda c: ((c + 5000) * [10 ** 8, 10 ** 4, 1]).sum(-1)
    again = ~same | np.isin(flat(cell(spot)), flat(moved[:, None] + step))
    return np.flatnonzero(again), {k: z[k][first[at]] for k in z.files if k == "lamps" or k.startswith("sky_")}


def lamps(p, tri, own, mat, paint, names):
    """One light for each lit bulb. A string's bulbs share one lamp's light."""
    out = []
    glow = [k for k, m in enumerate(paint) if m["name"] == "Bulb glow"]
    for i in np.unique(own[np.isin(mat, glow)]):
        t = tri[(own == i) & np.isin(mat, glow)]
        _, near = np.unique(np.round(p[t].mean(1) / .12), axis=0, return_inverse=True)     # bulbs are further apart than they are wide
        spots = [p[t[near == k]].reshape(-1, 3).mean(0) for k in range(near.max() + 1)]
        joined = []
        for s in spots:
            for j in joined:
                if np.linalg.norm(np.mean(j, 0) - s) < .12:
                    j.append(s)
                    break
            else:
                joined.append([s])
        out += [(names[i], np.mean(j, 0), LAMP_CD / len(joined)) for j in joined]
    return out


def face_north(world, env, turn):
    """Hang an equirectangular picture with north in its middle. Blender puts the middle at +x, which here is east."""
    n = world.node_tree
    where, spin = n.nodes.new("ShaderNodeTexCoord"), n.nodes.new("ShaderNodeMapping")
    spin.inputs["Rotation"].default_value[2] = math.radians(-90 - turn)
    n.links.new(where.outputs["Generated"], spin.inputs[0])
    n.links.new(spin.outputs[0], env.inputs[0])


def mesh(name, p, tri, material):
    me = bpy.data.meshes.new(name)
    me.from_pydata(p.tolist(), [], tri.tolist())
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def surface(name, color, through=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    out, d = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (*color, 1)
    end = d
    if through:
        t, mix = n.new("ShaderNodeBsdfTranslucent"), n.new("ShaderNodeMixShader")
        t.inputs["Color"].default_value = (*color, 1)
        mix.inputs[0].default_value = through
        m.node_tree.links.new(d.outputs[0], mix.inputs[1])
        m.node_tree.links.new(t.outputs[0], mix.inputs[2])
        end = mix
    m.node_tree.links.new(end.outputs[0], out.inputs[0])
    return m


def main():
    a = argparse.ArgumentParser()
    a.add_argument("glb"), a.add_argument("work"), a.add_argument("--sky", nargs="+", default=[]), a.add_argument("--around"), a.add_argument("--again")
    a.add_argument("--turn", type=float, default=0), a.add_argument("--samples", type=int, default=64), a.add_argument("--fine", type=float, default=.14), a.add_argument("--coarse", type=float, default=.35)
    a = a.parse_args()
    began = time.time()
    names, paint, p, tri, own, mat = room(a.glb, a.fine, a.coarse, .0012, .003)
    lit = lamps(p, tri, own, mat, paint, names)

    ours = len(names)                                                            # the things of the room itself

    # The street: a patch of it to catch the building's shade, and plenty more to bounce light off.
    n = 48
    g = np.linspace(-9, 9, n + 1)
    x, y = np.meshgrid(g, g, indexing="ij")
    at, idx = len(p), np.arange((n + 1) ** 2).reshape(n + 1, n + 1)
    low = float(p[tri[np.isin(own, [names.index("Sidewalk"), names.index("Courtyard paving")])]].reshape(-1, 3)[:, 2].min())
    p = np.concatenate([p, np.stack([x.ravel(), y.ravel(), np.full(x.size, low)], 1)])
    q = np.concatenate([np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:]], -1).reshape(-1, 3), np.stack([idx[:-1, :-1], idx[1:, 1:], idx[:-1, 1:]], -1).reshape(-1, 3)]) + at
    names.append("Street"), paint.append(dict(name="Street", base=[.2, .19, .175], metal=0, rough=1, alpha=1))
    tri, own, mat = np.concatenate([tri, q]), np.concatenate([own, np.full(len(q), len(names) - 1)]), np.concatenate([mat, np.full(len(q), len(paint) - 1)])
    if a.around:                                                                 # or the real one
        keep = own != ours
        tri, own, mat = tri[keep], own[keep], mat[keep]
        kinds, pieces = outdoors(a.around)
        names[ours:] = kinds
        at, more = len(p), []
        for name, base, v, t in pieces:
            paint.insert(-1, dict(name=name, base=base.tolist(), metal=0, rough=1, alpha=1))
            more.append((v, t + at, np.full(len(t), ours + kinds.index(name)), np.full(len(t), len(paint) - 2)))
            at += len(v)
        v, t, o, m = (np.concatenate(x) for x in zip(*more))
        p, tri, own, mat = np.concatenate([p, v]), np.concatenate([tri, t]), np.concatenate([own, o]), np.concatenate([mat, m])
    near = np.array([.02] * ours + [dict(Leaves=.9, Shrubs=.5, Rails=.4, Trunks=.3).get(n, .05) for n in names[ours:]])
    loose = np.array([n == "Leaves" for n in names])
    print(f"{len(names)} things, {len(tri)} triangles, {len(lit)} bulbs, street at {low:.2f} m", flush=True)

    # What light bounces off: everything but glass and the bulbs themselves.
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    is_ = lambda words: np.array([any(m["name"].startswith(w) for w in words) for m in paint])
    skip, cloth = is_(GLASS) | is_(GLOW), is_(SHADES + ("Leaves",))
    for k in range(len(paint)):
        t = tri[mat == k]
        if len(t) and not skip[k]:
            used, back = np.unique(t, return_inverse=True)
            mesh(f"m{k}", p[used], back.reshape(-1, 3), surface(f"m{k}", np.clip(np.array(paint[k]["base"]) * (.8 if paint[k]["metal"] > .5 else 1), 0, .9), .5 if cloth[k] else 0))
    far = 400.0
    mesh("land", np.array([[-far, -far, low - .01], [far, -far, low - .01], [far, far, low - .01], [-far, far, low - .01]]) - [0, 0, .1 if a.around else 0], np.array([[0, 1, 2], [0, 2, 3]]), surface("land", paint[-1]["base"]))

    # The probes: a small white triangle at each place, which light reaches but which casts no shade. Corners that share a place and a way of facing share one.
    normal, group = soften(p, tri, own, near, loose)
    count = group.max() + 1
    many = np.bincount(group, minlength=count)[:, None]
    mean = lambda v: np.stack([np.bincount(group, v[:, k], count) for k in range(3)], 1) / many
    c = p[tri]
    spot, facing, middle = mean(c.reshape(-1, 3)), mean(normal), mean(np.repeat(c.mean(1), 3, 0))
    facing /= np.maximum(np.linalg.norm(facing, axis=1, keepdims=True), 1e-9)
    inward = middle - spot
    inward -= facing * (inward * facing).sum(1, keepdims=True)
    far_in = np.maximum(np.linalg.norm(inward, axis=1, keepdims=True), 1e-9)
    spot = spot + inward / far_in * np.minimum(far_in * .3, .012) + facing * .002
    along = np.cross(facing, np.where(np.abs(facing[:, 2:]) < .9, [[0, 0, 1.0]], [[1.0, 0, 0]]))
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    across = np.cross(facing, along)
    size = .0015
    todo, kept = unchanged(a.again, spot, facing, own, group) if a.again else (np.arange(count), {})
    probe = np.stack([spot - (along + across) * size, spot + (2 * along - across) * size, spot + (2 * across - along) * size], 1)
    is_cloth = np.zeros(count, bool)
    is_cloth[group.reshape(-1, 3)[cloth[mat]].reshape(-1)] = True                # cloth also takes the light from behind it
    probe, is_cloth, n = probe[todo], is_cloth[todo], len(todo)
    behind = (probe - 2 * .002 * facing[todo][:, None])[is_cloth][:, ::-1]
    every = np.concatenate([probe, behind]).reshape(-1, 3)
    print(f"{n} of {count} places to light, {time.time() - began:.0f} s", flush=True)
    probes = mesh("probes", every, np.arange(len(every)).reshape(-1, 3), surface("probes", (1, 1, 1)))
    for v in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter", "visible_shadow"):
        setattr(probes, v, False)
    probes.data.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    probes.data.color_attributes.active_color_index = 0

    scene.render.engine = "CYCLES"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_adaptive_sampling = "CPU", a.samples, False
    scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 6
    scene.cycles.transmission_bounces = 4
    scene.cycles.sample_clamp_indirect = 0
    b = scene.render.bake
    b.target, b.use_pass_direct, b.use_pass_indirect, b.use_pass_color, b.margin = "VERTEX_COLORS", True, True, False, 0
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    env, back = world.node_tree.nodes.new("ShaderNodeTexEnvironment"), world.node_tree.nodes["Background"]
    world.node_tree.links.new(env.outputs[0], back.inputs[0])
    face_north(world, env, a.turn)
    bpy.context.view_layer.objects.active = probes
    probes.select_set(True)

    def gather(name):
        bpy.ops.object.bake(type="DIFFUSE")
        got = np.empty(len(every) * 4)
        probes.data.color_attributes["light"].data.foreach_get("color", got)
        got = got.reshape(-1, 4)[:, :3].reshape(-1, 3, 3).mean(1)
        front = got[:n].copy()
        front[is_cloth] = front[is_cloth] * .5 + got[n:] * .5
        whole = kept[name].copy() if kept else np.zeros((count, 3), np.float32)
        whole[todo] = front
        return whole

    found = {}
    # The lamps alone, full up.
    back.inputs[1].default_value = 0
    bulbs = []
    for name, where, cd in lit:
        l = bpy.data.lights.new(name, "POINT")
        l.energy, l.color, l.shadow_soft_size = cd * 4 * math.pi, WARM / (WARM @ [.2126, .7152, .0722]), .03      # checked in check_light.py: this much gives cd / r2 lux
        o = bpy.data.objects.new(name, l)
        o.location = where
        scene.collection.objects.link(o)
        bulbs.append(o)
    found["lamps"] = gather("lamps")
    np.save(os.path.join(a.work, "lamps.npy"), found["lamps"])
    print(f"lamps done, {time.time() - began:.0f} s", flush=True)
    for o in bulbs:
        bpy.data.objects.remove(o)
    back.inputs[1].default_value = 1
    hours, levels = {}, {}
    for word in a.sky:
        name, rest = word.split("=")
        path, up = rest.rsplit(":", 1)
        env.image = bpy.data.images.load(os.path.abspath(path))
        env.image.colorspace_settings.name = "Linear Rec.709"
        with open(os.path.splitext(path)[0] + ".sun.json") as f:
            sun = json.load(f)
        lux = np.array(sun["lux"])
        s = None
        if lux.max() > .01 and sun["height"] > 0:
            l = bpy.data.lights.new("sun", "SUN")
            l.energy, l.color, l.angle = float(lux.max()), lux / lux.max(), math.radians(.6)
            s = bpy.data.objects.new("sun", l)
            b_, h_ = math.radians(sun["bearing"] - a.turn), math.radians(sun["height"])
            from mathutils import Vector
            s.rotation_euler = (-Vector((math.sin(b_) * math.cos(h_), math.cos(b_) * math.cos(h_), math.sin(h_)))).to_track_quat("-Z", "Y").to_euler()
            scene.collection.objects.link(s)
        found["sky_" + name] = gather("sky_" + name)
        hours[name], levels[name] = float(up), sun.get("level")
        if s:
            bpy.data.objects.remove(s)
        np.save(os.path.join(a.work, f"sky_{name}.npy"), found["sky_" + name])
        print(f"{name} done, {time.time() - began:.0f} s", flush=True)
    np.savez(os.path.join(a.work, "light.npz"), p=p.astype(np.float32), tri=tri.astype(np.int32), own=own.astype(np.int32), mat=mat.astype(np.int32), group=group.reshape(-1, 3).astype(np.int32), spot=spot.astype(np.float32), facing=facing.astype(np.float32), **found)
    with open(os.path.join(a.work, "light.json"), "w") as f:
        json.dump(dict(names=names, paint=paint, hours=hours, levels=levels, street=low, ours=ours, bulbs=[(n, list(map(float, w)), c) for n, w, c in lit]), f)


if __name__ == "__main__":
    main()
