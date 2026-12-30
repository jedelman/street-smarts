"""Does Cycles hand back the light light.py thinks it does? A white probe under one known light at a time: a lamp of 64 candelas 2 m up should give 16 lux,
a sun of 500 lux 500, and a sky of 1 cd/m2 all round pi lux. Then which way the sky hangs: with light in one
quarter of the picture only, the wall that faces that quarter should be the bright one. What a probe reports is lux / pi.      python check_light.py"""
import math

import bpy
import numpy as np

from light import face_north

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
me = bpy.data.meshes.new("probe")
me.from_pydata([(0, 0, 0), (.01, 0, 0), (0, .01, 0)], [], [(0, 1, 2)])
o = bpy.data.objects.new("probe", me)
scene.collection.objects.link(o)
m = bpy.data.materials.new("white")
m.use_nodes = True
n = m.node_tree.nodes
n.clear()
d, out = n.new("ShaderNodeBsdfDiffuse"), n.new("ShaderNodeOutputMaterial")
d.inputs["Color"].default_value = (1, 1, 1, 1)
m.node_tree.links.new(d.outputs[0], out.inputs[0])
me.materials.append(m)
me.color_attributes.new("light", "FLOAT_COLOR", "POINT")
me.color_attributes.active_color_index = 0
scene.render.engine, scene.cycles.device, scene.cycles.samples = "CYCLES", "CPU", 1024
b = scene.render.bake
b.target, b.use_pass_direct, b.use_pass_indirect, b.use_pass_color = "VERTEX_COLORS", True, True, False
w = scene.world = bpy.data.worlds.new("w")
w.use_nodes = True
back = w.node_tree.nodes["Background"]
bpy.context.view_layer.objects.active = o
o.select_set(True)


def lux():
    bpy.ops.object.bake(type="DIFFUSE")
    got = np.empty(12)
    me.color_attributes["light"].data.foreach_get("color", got)
    return got.reshape(3, 4)[:, 0].mean() * math.pi


def lamp(kind, energy, z):
    l = bpy.data.lights.new(kind, kind)
    l.energy = energy
    if kind == "POINT":
        l.shadow_soft_size = .03
    x = bpy.data.objects.new(kind, l)
    x.location = (0, 0, z)
    scene.collection.objects.link(x)
    got = lux()
    bpy.data.objects.remove(x)
    return got


back.inputs[0].default_value, back.inputs[1].default_value = (1, 1, 1, 1), 0
found = dict(lamp=(lamp("POINT", 64 * 4 * math.pi, 2), 16), sun=(lamp("SUN", 500, 2), 500))
back.inputs[1].default_value = 1
found["sky"] = (lux(), math.pi)
for name, (got, want) in found.items():
    print(f"{name}: {got:.3f} lux, should be {want:.3f}")

env = w.node_tree.nodes.new("ShaderNodeTexEnvironment")
w.node_tree.links.new(env.outputs[0], back.inputs[0])
wide, high = 256, 128
bearing = (np.arange(wide) + .5) / wide * 360 - 180                # as panorama.py draws it: north in the middle, east to its right
scene.cycles.samples = 64
for turn in (0, 30):
    for spin in [x for x in w.node_tree.nodes if x.type in ("MAPPING", "TEX_COORD")]:
        w.node_tree.nodes.remove(spin)
    face_north(w, env, turn)
    for name, true in (("north", 0), ("east", 90), ("south", 180), ("west", 270)):
        img = bpy.data.images.new(name, wide, high, float_buffer=True)
        px = np.zeros((high, wide, 4), np.float32)
        px[..., 3] = 1
        px[:, np.abs((bearing - true + 180) % 360 - 180) < 20, :3] = 1
        img.colorspace_settings.name = "Non-Color"
        img.pixels.foreach_set(px.ravel())
        img.update()
        env.image = img
        got = {}
        for wall in range(0, 360, 30):                             # the way a wall faces, in the building's own bearings
            r = math.radians(wall)
            right = (math.cos(r), -math.sin(r), 0)
            me.vertices[0].co, me.vertices[1].co, me.vertices[2].co = (0, 0, 0), [-.01 * v for v in right], (0, 0, .01)
            me.update()
            got[wall] = lux()
        assert max(got.values()) > .01, "no light arrived"
        best = max(got, key=got.get)
        want = (true - turn) % 360
        print(f"light in the {name}, building turned {turn}: the wall facing {best} is brightest, should be {want}")
        found[f"{name}{turn}"] = (1 if best == want else 0, 1)
assert all(abs(got / want - 1) < .02 for got, want in found.values()), "the units are off"
