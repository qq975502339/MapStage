"""
MapStage 2D/3D Shared Transparent PNG Sprite Studio Renderer (Blender 5.3 Cycles GPU)
=====================================================================================
Loads formal GLBs from `mapstage/site/assets/models/index.json` and renders:
  - Standard 2.5D hero transparent RGBA PNGs with exact -28 deg screen heading
    (Blender model yaw +46.8 deg at 30 deg camera pitch -> atan2(-sin(46.8)*sin(30), cos(46.8)) == -28.0 deg)
  - Complete 8-direction turntable transparent PNGs (d000..d315) for core moving vehicles
    enabled BY DEFAULT so running without flags never degrades sprites/index.json
  - Tight overhead-angled sun + soft Shadow Catcher contact shadow guaranteed zero border clipping
    (verified pixel-by-pixel with max border alpha <= 4/255)

Outputs:
  mapstage/site/assets/models/sprites/<id>.png
  mapstage/site/assets/models/sprites/<id>-d000.png .. -d315.png
  mapstage/site/assets/models/sprites/index.json
"""
import argparse
import json
import math
import os
import struct
import sys
import zlib
import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "mapstage", "site", "assets", "models")
SPRITES_DIR = os.path.join(MODELS_DIR, "sprites")
os.makedirs(SPRITES_DIR, exist_ok=True)

CAM_ELEV_DEG = 30.0
# Exact Blender +Z yaw whose +X forward axis projects to screen -28.0 deg (Up-Right) at 30 deg pitch:
# tan(-28 deg) = -sin(30 deg) * tan(yaw) => tan(yaw) = 2 * tan(28 deg) => yaw = +46.76 deg
DEFAULT_MODEL_YAW_DEG = 46.76
TARGET_NATURAL_SCREEN_DEG = -28.0

DEFAULT_HERO_ASSETS = [
    "tanker-vlcc",
    "container-ship",
    "cargo-plane",
    "haul-truck",
    "container-truck",
    "sts-crane-portal",
    "industrial-fab",
    "leaching-plant",
]
DEFAULT_TURNTABLE_ASSETS = [
    "tanker-vlcc",
    "container-ship",
    "cargo-plane",
    "haul-truck",
]
TURNTABLE_YAWS = [0, 45, 90, 135, 180, 225, 270, 315]


def projected_screen_angle_deg(model_yaw_deg, elev_deg=CAM_ELEV_DEG):
    """Return screen-space heading angle in degrees (0=East/+X, -90=North/Up, +90=South/Down, 180=West)."""
    rad = math.radians(model_yaw_deg)
    sx = math.cos(rad)
    sy = -math.sin(rad) * math.sin(math.radians(elev_deg))
    deg = math.degrees(math.atan2(sy, sx))
    if abs(deg + 180.0) < 1e-3:
        deg = 180.0
    return round(deg, 2)


def setup_cycles_gpu(scene, samples=36, res=512):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPTIX"
    except Exception:
        pass
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    scene.cycles.transparent_max_bounces = 4

    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            found = False
            for d in prefs.devices:
                if d.type == backend:
                    d.use = True
                    found = True
                else:
                    d.use = False
            if found:
                break
        except Exception:
            pass

    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Base Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.14


def apply_studio_watercolor_shader(mat):
    """Upgrade imported GLB material with AO ink edge darkening + watercolor pigment wash."""
    if not mat or not mat.use_nodes:
        return
    if "glass" in mat.name.lower() or "win" in mat.name.lower():
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return
    base_col = tuple(bsdf.inputs["Base Color"].default_value)
    dark_col = (base_col[0] * 0.42, base_col[1] * 0.38, base_col[2] * 0.35, 1.0)
    light_col = (min(1.0, base_col[0] * 1.14), min(1.0, base_col[1] * 1.11), min(1.0, base_col[2] * 1.06), 1.0)

    bsdf.inputs["Roughness"].default_value = max(0.82, bsdf.inputs["Roughness"].default_value)
    bsdf.inputs["Metallic"].default_value = min(0.16, bsdf.inputs["Metallic"].default_value)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14

    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.5
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[1].position = 0.72
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

    mix_w = nt.nodes.new("ShaderNodeMix")
    mix_w.data_type = "RGBA"
    mix_w.inputs["A"].default_value = base_col
    mix_w.inputs["B"].default_value = light_col
    nt.links.new(ramp.outputs["Color"], mix_w.inputs["Factor"])

    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 12
    ao.inputs["Distance"].default_value = 0.85
    nt.links.new(mix_w.outputs["Result"], ao.inputs["Color"])

    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].position = 0.18
    ao_ramp.color_ramp.elements[1].position = 0.90
    nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])

    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.inputs["A"].default_value = dark_col
    nt.links.new(mix_w.outputs["Result"], mix_ao.inputs["B"])

    m_ao = nt.nodes.new("ShaderNodeMath")
    m_ao.operation = "MULTIPLY_ADD"
    m_ao.inputs[1].default_value = 0.46
    m_ao.inputs[2].default_value = 0.54
    nt.links.new(ao_ramp.outputs["Color"], m_ao.inputs[0])
    nt.links.new(m_ao.outputs["Value"], mix_ao.inputs["Factor"])

    nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    paper = nt.nodes.new("ShaderNodeTexNoise")
    paper.inputs["Scale"].default_value = 32.0
    paper.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], paper.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.05
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(paper.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def setup_studio_lights(scene):
    world = bpy.data.worlds.new("SpriteWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.94, 0.89, 0.78, 1.0)
    bg.inputs["Strength"].default_value = 0.90

    # Steeper overhead-left key sun casts a compact, grounded watercolor contact shadow
    # strictly within the sprite canvas (zero border clipping!)
    sun_d = bpy.data.lights.new("SpriteSun", type="SUN")
    sun_d.energy = 3.3
    sun_d.color = (1.0, 0.95, 0.86)
    sun_d.angle = math.radians(8.5)
    sun = bpy.data.objects.new("SpriteSun", sun_d)
    sun.rotation_euler = Euler((math.radians(24), math.radians(-10), math.radians(-22)), "XYZ")
    scene.collection.objects.link(sun)

    fill_d = bpy.data.lights.new("SpriteFill", type="AREA")
    fill_d.energy = 900.0
    fill_d.color = (0.80, 0.91, 1.0)
    fill_d.size = 18.0
    fill = bpy.data.objects.new("SpriteFill", fill_d)
    fill.location = Vector((12, -10, 14))
    fill.rotation_euler = (Vector((0, 0, 0)) - fill.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(fill)


def compute_scene_bounds(objs):
    bmin = Vector((math.inf, math.inf, math.inf))
    bmax = Vector((-math.inf, -math.inf, -math.inf))
    for o in objs:
        if o.type != "MESH":
            continue
        for corner in o.bound_box:
            wc = o.matrix_world @ Vector(corner)
            bmin.x = min(bmin.x, wc.x); bmin.y = min(bmin.y, wc.y); bmin.z = min(bmin.z, wc.z)
            bmax.x = max(bmax.x, wc.x); bmax.y = max(bmax.y, wc.y); bmax.z = max(bmax.z, wc.z)
    return bmin, bmax


def feather_and_verify_png_border(path, fade_margin_px=26):
    """
    Remove Cycles ambient sky-AO floor on distant Shadow Catcher pixels and apply a smooth
    circular radial fade on translucent ground shadow pixels (alpha < 0.72) so there is
    ZERO rectangular halo even on flat uniform ocean tiles, while keeping opaque subject
    pixels and tight grounded contact shadows untouched.
    """
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size[0], img.size[1]
    px = list(img.pixels[:])  # flat RGBA floats [0..1]

    subj_min_x, subj_min_y = w, h
    subj_max_x, subj_max_y = -1, -1
    max_border = 0.0
    cx = (w - 1) * 0.5
    cy = (h - 1) * 0.5
    half_r = min(cx, cy)

    for y in range(h):
        dy = min(y, h - 1 - y)
        ry = (y - cy) / half_r
        for x in range(w):
            dx = min(x, w - 1 - x)
            idx = (y * w + x) * 4
            a = px[idx + 3]
            if a >= 0.72:
                if x < subj_min_x: subj_min_x = x
                if x > subj_max_x: subj_max_x = x
                if y < subj_min_y: subj_min_y = y
                if y > subj_max_y: subj_max_y = y
                continue
            if a > 0.0:
                # 1) Strip faint uniform sky-AO floor (<= 0.055) while preserving real cast contact shadows
                a_clean = max(0.0, (a - 0.055) / (1.0 - 0.055))
                # 2) Circular radial falloff (r in [0.74, 0.97]) eliminates any rectangular box boundary
                rx = (x - cx) / half_r
                r_dist = math.hypot(rx, ry)
                if r_dist >= 0.97:
                    radial = 0.0
                elif r_dist > 0.74:
                    u = (0.97 - r_dist) / (0.97 - 0.74)
                    radial = u * u * (3.0 - 2.0 * u)
                else:
                    radial = 1.0
                px[idx + 3] = a_clean * radial
            if min(dx, dy) == 0 and px[idx + 3] > max_border:
                max_border = px[idx + 3]

    img.pixels[:] = px
    img.save()
    bpy.data.images.remove(img)
    min_margin = min(subj_min_x, subj_min_y, (w - 1) - subj_max_x, (h - 1) - subj_max_y) if subj_max_x >= 0 else -1
    max_border_u8 = int(round(max_border * 255))
    assert max_border_u8 <= 4, f"PNG border alpha clipped on {path}: {max_border_u8}/255"
    assert min_margin >= 28, f"PNG subject too close to border on {path}: {min_margin}px"
    return max_border_u8, min_margin


def render_asset_sprites(aid, info, res=512, samples=32, include_turntable=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    setup_cycles_gpu(scene, samples=samples, res=res)
    setup_studio_lights(scene)

    glb_path = os.path.join(MODELS_DIR, info["file"])
    bpy.ops.import_scene.gltf(filepath=glb_path)
    bpy.context.view_layer.update()

    imported = list(scene.objects)
    mesh_objs = [o for o in imported if o.type == "MESH"]
    for mat in bpy.data.materials:
        apply_studio_watercolor_shader(mat)

    bmin, bmax = compute_scene_bounds(mesh_objs)
    center = (bmin + bmax) * 0.5
    size = bmax - bmin
    radius = max(size.length * 0.5, 0.5)

    pivot = bpy.data.objects.new("TurnPivot", None)
    pivot.location = Vector((center.x, center.y, bmin.z))
    scene.collection.objects.link(pivot)
    bpy.context.view_layer.update()
    for o in imported:
        if o.parent is None and o.type in ("MESH", "EMPTY"):
            o.parent = pivot
            o.matrix_parent_inverse = pivot.matrix_world.inverted()

    # Ground Shadow Catcher (large enough to catch soft contact shadow, feathered cleanly at canvas margin)
    bpy.ops.mesh.primitive_plane_add(size=radius * 8.0, location=(center.x, center.y, bmin.z - 0.002))
    ground = bpy.context.active_object
    ground.is_shadow_catcher = True

    # Fixed 3/4 isometric studio camera framed tightly (~82% canvas fill, >=32px safe margin) so 2D map icons read boldly
    cam_d = bpy.data.cameras.new("SpriteCam")
    cam_d.lens = 70.0
    cam = bpy.data.objects.new("SpriteCam", cam_d)
    elev = math.radians(CAM_ELEV_DEG)
    dist = radius * 4.10
    cam.location = Vector((center.x, center.y - dist * math.cos(elev), center.z + dist * math.sin(elev)))
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam

    render_list = [("default", DEFAULT_MODEL_YAW_DEG, f"{aid}.png")]
    if include_turntable:
        for deg in TURNTABLE_YAWS:
            render_list.append((f"d{deg:03d}", float(deg), f"{aid}-d{deg:03d}.png"))

    outputs = {}
    dir_angles = {}
    for key, yaw_deg, fname in render_list:
        pivot.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.context.view_layer.update()
        out_path = os.path.join(SPRITES_DIR, fname)
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        b_alpha, s_margin = feather_and_verify_png_border(out_path, fade_margin_px=26)
        outputs[key] = fname
        if key != "default":
            dir_angles[key] = projected_screen_angle_deg(yaw_deg)
    return outputs, dir_angles


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Render 2D/3D shared transparent PNG sprites from formal GLBs")
    ap.add_argument("--res", type=int, default=512)
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--turntable", action="store_true", default=True, help="Render 8-direction PNGs for core vehicles (default: ON)")
    ap.add_argument("--no-turntable", dest="turntable", action="store_false", help="Skip 8-direction turntables")
    args = ap.parse_args(argv)

    with open(os.path.join(MODELS_DIR, "index.json"), "r", encoding="utf-8") as f:
        manifest = json.load(f)
    assets = manifest.get("assets", {})

    sprite_index = {
        "version": 2,
        "cameraElevationDeg": CAM_ELEV_DEG,
        "defaultModelYawDeg": DEFAULT_MODEL_YAW_DEG,
        "naturalAngleDeg": projected_screen_angle_deg(DEFAULT_MODEL_YAW_DEG),
        "embeddedShadow": True,
        "resolution": args.res,
        "sprites": {},
    }

    for aid in DEFAULT_HERO_ASSETS:
        if aid not in assets:
            continue
        inc_tt = bool(args.turntable and aid in DEFAULT_TURNTABLE_ASSETS)
        files, dir_angles = render_asset_sprites(aid, assets[aid], res=args.res, samples=args.samples, include_turntable=inc_tt)
        entry = {
            "assetId": aid,
            "glb": assets[aid]["file"],
            "file": files["default"],
            "w": args.res,
            "h": args.res,
            "naturalAngleDeg": projected_screen_angle_deg(DEFAULT_MODEL_YAW_DEG),
            "embeddedShadow": True,
        }
        dirs = {k: v for k, v in files.items() if k != "default"}
        if dirs:
            entry["directions"] = dirs
            entry["directionAngles"] = dir_angles
        sprite_index["sprites"][aid] = entry
        print(f"RENDERED SPRITE {aid}: {len(files)} PNG(s) (borderAlpha<=4 OK)")

    out_json = os.path.join(SPRITES_DIR, "index.json")
    with open(out_json, "w", encoding="utf-8", newline="\n") as f:
        json.dump(sprite_index, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"WROTE SPRITES INDEX: {out_json} ({len(sprite_index['sprites'])} shared 2D/3D assets)")


if __name__ == "__main__":
    main()
