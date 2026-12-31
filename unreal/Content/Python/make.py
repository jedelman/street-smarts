"""Make everything the game keeps: four materials and an empty level. Nothing about a place is in here. After changing it, take the old .uasset and .umap files out of Content and run it again:
the game holds its materials from the moment Unreal starts, and pulling one apart while it's held is a crash. (test.sh does all that.)

Walls, roofs, glass and ground share one material, and the paint's fourth number says which pattern to draw (KINDS in public/place/pack.js). The patterns are the web walk's, worked out
from metres along and up the wall instead of read from pictures, so there's nothing to download and nothing to blur."""
import unreal

edit, assets = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary
KINDS = ["plain", "brick", "siding", "shingle", "stone", "roof", "glass", "lit", "rail", "ground", "water", "leaf", "bark", "worn", "feather"]
K = {name: i for i, name in enumerate(KINDS)}

HELP = """
struct FHelp {
  float Hash(float2 P) { P = frac(P * float2(.1031, .1130)); P += dot(P, P.yx + 33.33); return frac((P.x + P.y) * P.x * 97.13); }
  // How much of a line this wide, at this distance from it, the pixel holds. Far off it settles to its average, so nothing shimmers.
  float Line(float X, float Every, float Wide) { float W = max(fwidth(X), 1e-5), Near = abs(frac(X / Every + .5) - .5) * Every; return lerp(saturate((Wide * .5 - Near) / W + .5), Wide / Every, saturate(W / Every * 2 - .5)); }
  float Rows(float2 P, float Tall, float Long, float Gap, float Vary, float Dark) {      // courses of blocks, each a little different
    float Row = floor(P.y / Tall), X = P.x + (fmod(abs(Row), 2) < .5 ? 0 : Long * .5), Far = saturate(max(fwidth(P.x) / Long, fwidth(P.y) / Tall) * 2 - .5);
    float Tone = 1 - Vary * lerp(Hash(float2(floor(X / Long), Row)), .5, Far);
    return lerp(Tone, Dark, max(Line(P.y, Tall, Gap), Line(X, Long, Gap)));
  }
  float Soft(float2 P) { float2 I = floor(P), F = frac(P); F = F * F * (3 - 2 * F); return lerp(lerp(Hash(I), Hash(I + float2(1, 0)), F.x), lerp(Hash(I + float2(0, 1)), Hash(I + 1), F.x), F.y); }
} H;
"""
LOOK = HELP + f"""
int Kind = (int)round(Paint.a * 255); float2 P = float2(UV.x, -UV.y); float Tone = 1, Rough = .85;
if (Kind == {K['brick']}) Tone = H.Rows(P, .075, .215, .012, .18, .74);
else if (Kind == {K['siding']}) Tone = lerp(.96, .62, H.Line(P.y, .14, .02));
else if (Kind == {K['shingle']}) Tone = H.Rows(P, .14, .13, .010, .22, .6);
else if (Kind == {K['stone']}) Tone = H.Rows(P, .30, .48, .012, .16, .7);
else if (Kind == {K['roof']}) {{ Tone = H.Rows(P, .15, .22, .012, .28, .62); Rough = .8; }}
else if (Kind == {K['glass']}) Rough = .06;
else if (Kind == {K['water']}) Rough = .08;
else if (Kind == {K['ground']}) {{ float W = fwidth(UV.x) + fwidth(UV.y); Tone = 1 + (H.Soft(UV * .35) - .5) * .22 + (H.Soft(UV * 9) - .5) * .18 * saturate(1 - W * 9); Rough = .92; }}
else if (Kind == {K['bark']}) Rough = .9;
return float4(Paint.rgb * Tone, Rough);"""
GLOW = f"return (int)round(Paint.a * 255) == {K['lit']} ? Paint.rgb * Bright : 0;"
LEAF = "return float4(Paint.rgb * Tint, .9);"
# What comes through a leaf from behind: less than bounces off it, and yellower.
THROUGH = "return Paint.rgb * Tint * float3(.62, .66, .30);"
# The web walk's breeze (public/sparrow/trees.js): the top of a spray sways and its foot stays, and because it goes by where a leaf is, a gust crosses the street. Centimetres.
SWAY = "float Ph = (At.x * .37 + At.y * .23) / 100, Lift = clamp(Local.z / 100 + .5, 0, 1.5); return float3(sin(T * 1.3 + Ph) * 4.6 * Lift, cos(T * 1.05 + Ph * 1.7) * 3.4 * Lift, 0);"
# Someone moving. All of them are one shape in many places, so the limbs are turned here: each corner of it knows which joint it hangs from and how high that is (public/place/people.js), and each
# copy says how it's standing (StreetLife.h). The poses are the web walk's (public/sparrow/people.js), and so are the axes here: metres, x to the side, y up, z the way they face.
POSE = """
struct FPose {
  float Phase, Step, Look, Hands;
  float3 Nod(float3 P, float A) { float S, C; sincos(A, S, C); return float3(P.x, P.y * C - P.z * S, P.y * S + P.z * C); }
  float3 Turn(float3 P, float A) { float S, C; sincos(A, S, C); return float3(P.x * C + P.z * S, P.y, P.z * C - P.x * S); }
  // Whole is 1 for a place and 0 for a direction, which only turns.
  float3 Of(float3 P, int Joint, float High, float Whole) {
    float S = sin(Phase), Side = (Joint == 2 || Joint == 4 || Joint == 6) ? 1 : -1; float3 Pivot = float3(0, High * Whole, 0);
    if (Joint >= 8) return P + float3(0, Joint == 8 ? High * S * Whole : 0, 0);                                 // a wing's corner, and how far it goes up and down. The rest of a bird is moved whole
    if (Joint == 3 || Joint == 4) { P = Nod(P - Pivot, max(0, Side * S) * .7 * Step) + Pivot; Pivot *= 2; }       // a shin, from a knee that's halfway up the leg
    if (Joint >= 1 && Joint <= 4) P = Nod(P - Pivot, Side * S * .45 * Step) + Pivot;
    if (Joint == 5 || Joint == 6) {
      float Says = Side < 0 ? -.2 - max(0, sin(Phase * 2.3)) * .9 : -.1 - max(0, sin(Phase * 1.7 + 1)) * .6;
      P = Nod(P - Pivot, lerp(lerp(.05, Says, Hands), -Side * S * .4, Step)) + Pivot;
    }
    if (Joint == 7) P = Turn(P, Look);
    P = Nod(P, sin(Phase * .9) * .04 * (1 - Step));                                                         // nobody stands quite still
    return P + float3(0, abs(cos(Phase)) * .03 * Step * Whole, 0);
  }
} Pose; Pose.Phase = Phase; Pose.Step = Step; Pose.Look = Look; Pose.Hands = Hands; int Joint = (int)round(UV.x);
"""
MOVE = POSE + "float3 P = Local.xzy / 100; return (Pose.Of(P, Joint, UV.y, 1) - P).xzy * 100;"
FACE = POSE + "return Pose.Of(Way.xzy, Joint, 0, 0).xzy;"
# What someone has on: the paint says which of their four colors, and each of those is one number, a web page's 0xrrggbb. A bird's paint is its color.
WEARS = f"""if ((int)round(Paint.a * 255) == {K['feather']}) return Paint.rgb;
int Which = (int)round(Paint.r * 255); float N = Which == 0 ? A : Which == 1 ? B : Which == 2 ? C : D;
float3 Seen = float3(floor(N / 65536), floor(fmod(N, 65536) / 256), fmod(N, 256)) / 255; return select(Seen <= .04045, Seen / 12.92, pow((Seen + .055) / 1.055, 2.4));"""
HOLES = "float2 P = float2(frac(UV.x / .14), -UV.y); return (abs(P.x - .5) < .19) ? 1 : 0;"


def custom(made, code, kind, y, **wires):
    node = edit.create_material_expression(made, unreal.MaterialExpressionCustom, -400, y)
    inputs = []
    for called in wires:
        one = unreal.CustomInput(); one.set_editor_property("input_name", called); inputs.append(one)
    for key, value in dict(output_type=kind, code=code, inputs=inputs).items():
        node.set_editor_property(key, value)
    for called, (source, output) in wires.items():
        if not edit.connect_material_expressions(source, output, node, called):
            raise RuntimeError(f"{called} didn't connect")
    return node


def begin(name, many):
    path = f"/Game/{name}"
    if assets.does_asset_exist(path):
        raise RuntimeError(f"There's a {name} already. Take it out of Content first")
    made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, "/Game", unreal.Material, unreal.MaterialFactoryNew())
    made.set_editor_property("two_sided", True)       # like the web walk's
    made.set_editor_property("used_with_instanced_static_meshes", many)
    return made, path


def material(name, holes=False, leaves=False):
    made, path = begin(name, many=leaves)
    if holes:
        made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    if leaves:
        made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    add = lambda kind, y: edit.create_material_expression(made, kind, -900, y)
    color, alpha, uv = (add(unreal.MaterialExpressionVertexColor, 0), ""), None, (add(unreal.MaterialExpressionTextureCoordinate, 200), "")
    both = add(unreal.MaterialExpressionAppendVector, 80)
    edit.connect_material_expressions(color[0], "", both, "A"); edit.connect_material_expressions(color[0], "A", both, "B")
    if leaves:
        # Each spray's own green. Only a vertex can read it, so it's carried across the triangle.
        own = add(unreal.MaterialExpressionPerInstanceCustomData3Vector, 320); own.set_editor_property("const_default_value", unreal.LinearColor(1, 1, 1, 1))
        carry = edit.create_material_expression(made, unreal.MaterialExpressionVertexInterpolator, -650, 320); edit.connect_material_expressions(own, "", carry, "")
        look = custom(made, LEAF, unreal.CustomMaterialOutputType.CMOT_FLOAT4, 0, Paint=(both, ""), Tint=(carry, ""))
        edit.connect_material_property(custom(made, THROUGH, unreal.CustomMaterialOutputType.CMOT_FLOAT3, 600, Paint=(both, ""), Tint=(carry, "")), "", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)
        world, near, local, time = (add(kind, 700 + 90 * i) for i, kind in enumerate((unreal.MaterialExpressionWorldPosition, unreal.MaterialExpressionTruncateLWC, unreal.MaterialExpressionPreSkinnedPosition, unreal.MaterialExpressionTime)))
        world.set_editor_property("world_position_shader_offset", unreal.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS); edit.connect_material_expressions(world, "", near, "")
        edit.connect_material_property(custom(made, SWAY, unreal.CustomMaterialOutputType.CMOT_FLOAT3, 700, At=(near, ""), Local=(local, ""), T=(time, "")), "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
        dull = add(unreal.MaterialExpressionConstant, 1100); dull.set_editor_property("r", .2); edit.connect_material_property(dull, "", unreal.MaterialProperty.MP_SPECULAR)
    else:
        look = custom(made, LOOK, unreal.CustomMaterialOutputType.CMOT_FLOAT4, 0, Paint=(both, ""), UV=uv)
    for y, output, mask in ((0, unreal.MaterialProperty.MP_BASE_COLOR, "rgb"), (120, unreal.MaterialProperty.MP_ROUGHNESS, "a")):
        cut = edit.create_material_expression(made, unreal.MaterialExpressionComponentMask, -150, y)
        for channel in "rgba":
            cut.set_editor_property(channel, channel in mask)
        edit.connect_material_expressions(look, "", cut, ""); edit.connect_material_property(cut, "", output)
    if leaves:
        edit.recompile_material(made); assets.save_asset(path); return
    bright = add(unreal.MaterialExpressionScalarParameter, 460); bright.set_editor_property("parameter_name", "WindowNits"); bright.set_editor_property("default_value", 400.0)
    edit.connect_material_property(custom(made, GLOW, unreal.CustomMaterialOutputType.CMOT_FLOAT3, 300, Paint=(both, ""), Bright=(bright, "")), "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    if holes:
        edit.connect_material_property(custom(made, HOLES, unreal.CustomMaterialOutputType.CMOT_FLOAT1, 500, UV=uv), "", unreal.MaterialProperty.MP_OPACITY_MASK)
    edit.recompile_material(made); assets.save_asset(path)


def alive(name):
    made, path = begin(name, many=True)
    add = lambda kind, y: edit.create_material_expression(made, kind, -1200, y)
    join = lambda source, sink, pin="", out="": edit.connect_material_expressions(source, out, sink, pin) or (_ for _ in ()).throw(RuntimeError(f"{pin} didn't connect"))
    says = []
    for i in range(8):   # FLifeFigure::Says
        one = add(unreal.MaterialExpressionPerInstanceCustomData, 300 + 70 * i); one.set_editor_property("data_index", i); says.append((one, ""))
    paint, both, uv = add(unreal.MaterialExpressionVertexColor, 0), add(unreal.MaterialExpressionAppendVector, 80), add(unreal.MaterialExpressionTextureCoordinate, 160)
    join(paint, both, "A"); join(paint, both, "B", "A")
    pose = dict(UV=(uv, ""), Phase=says[4], Step=says[5], Look=says[6], Hands=says[7])

    def turned(code, y, **wires):   # worked out in the figure's own directions, then in the street's
        way = edit.create_material_expression(made, unreal.MaterialExpressionTransform, -150, y)
        way.set_editor_property("transform_source_type", unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_INSTANCE)
        way.set_editor_property("transform_type", unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD)
        join(custom(made, code, unreal.CustomMaterialOutputType.CMOT_FLOAT3, y, **wires, **pose), way)
        return way

    def carried(source, y):         # only a corner can ask what its copy says, so it's carried across the triangle
        carry = edit.create_material_expression(made, unreal.MaterialExpressionVertexInterpolator, 50, y); join(source, carry)
        return carry

    edit.connect_material_property(turned(MOVE, 900, Local=(add(unreal.MaterialExpressionPreSkinnedPosition, 900), "")), "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET)
    made.set_editor_property("tangent_space_normal", False)
    edit.connect_material_property(carried(turned(FACE, 600, Way=(add(unreal.MaterialExpressionPreSkinnedNormal, 1000), "")), 600), "", unreal.MaterialProperty.MP_NORMAL)
    edit.connect_material_property(carried(custom(made, WEARS, unreal.CustomMaterialOutputType.CMOT_FLOAT3, 0, Paint=(both, ""), A=says[0], B=says[1], C=says[2], D=says[3]), 0), "", unreal.MaterialProperty.MP_BASE_COLOR)
    for y, value, output in ((1100, .85, unreal.MaterialProperty.MP_ROUGHNESS), (1180, .25, unreal.MaterialProperty.MP_SPECULAR)):
        dull = add(unreal.MaterialExpressionConstant, y); dull.set_editor_property("r", value); edit.connect_material_property(dull, "", output)
    edit.recompile_material(made); assets.save_asset(path)


material("MA_Street")
material("MA_Rails", holes=True)
material("MA_Leaf", leaves=True)
alive("MA_Alive")
unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).new_level("/Game/Street")
unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
unreal.log("made: " + ", ".join(sorted(assets.list_assets("/Game"))))
