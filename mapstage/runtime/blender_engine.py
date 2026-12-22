#!/usr/bin/env python3
"""
blender_engine.py — MapStage 通用多时代、多题材电影级 3D 渲染引擎（运行于 Blender 5.3 `bpy`）

特点：
  - 真实地理底座：加载真实 AWS Terrarium 16-bit 高程 DEM + Sentinel-2 卫星纹理（或纯历史无现代痕迹地貌），
    坡度岩石置换 + 高海拔雪峰 + 无限延展湖海/远山地平线（杜绝方形切边）。
  - 4 套跨时代电影光影（golden / winter / battle / night）：Blender 5.3 MULTIPLE_SCATTERING 物理天空
    + 有界体积大气薄雾盒 + AgX - Punchy 电影色彩管理 + 景深 DoF。
  - 漫山生态与物理防碰撞：自动沿山坡铺设 1,200~2,400 棵多色阶松林/秋林与山石，严格避让水面、铁轨、道路与建筑。
  - 真体积烟火：Principled Volume 3D 噪声体积蒸汽、炮火黑烟与发光火球。
  - 全题材通用精模库：rail-build / train / icebreaker / warship / ship / city-ru / city-cn / fort /
    factory / camp / column / tank / artillery / aircraft / explosion / arc + 外部 .glb 导入槽。

调用方式（由 render-blender.py 自动拉起）：
  D:\\Blender\\blender.exe --background --python mapstage/runtime/blender_engine.py -- job.json
"""

import json
import math
import os
import random
import sys
import bpy
from mathutils import Vector, Euler

# 解析 "-- job.json" 参数
argv = sys.argv
if "--" not in argv:
    raise SystemExit("Usage: blender --background --python blender_engine.py -- <job.json>")
JOB_PATH = argv[argv.index("--") + 1]
with open(JOB_PATH, "r", encoding="utf-8") as _f:
    JOB = json.load(_f)

# ── 1. 渲染器与 RTX 5060 Ti OptiX / EEVEE 配置 ───────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

ENGINE = (JOB.get("engine") or "cycles").lower()
WIDTH = int(JOB.get("width", 720))
HEIGHT = int(JOB.get("height", 960))
FPS = int(JOB.get("fps", 30))
DURATION = float(JOB.get("duration", 6.0))
TOTAL_FRAMES = max(1, int(round(DURATION * FPS)))
STILL_FRAME = JOB.get("stillFrame")  # int or None
SAMPLES = int(JOB.get("samples", 24))
MOOD = (JOB.get("mood") or "golden").lower()
PURE_HIST = bool(JOB.get("pureHistorical", False))

scene.render.resolution_x = WIDTH
scene.render.resolution_y = HEIGHT
scene.render.resolution_percentage = 100
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = TOTAL_FRAMES

if ENGINE == "eevee":
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = max(16, SAMPLES)
    if hasattr(scene.eevee, "use_raytracing"):
        scene.eevee.use_raytracing = True
else:
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    has_gpu = False
    for dev_type in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = dev_type
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == dev_type]
            if devs:
                for d in prefs.devices:
                    d.use = (d.type == dev_type)
                has_gpu = True
                break
        except Exception:
            pass
    scene.cycles.device = "GPU" if has_gpu else "CPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPTIX" if has_gpu else "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.volume_bounces = 1
    scene.cycles.transparent_max_bounces = 6
    scene.cycles.sample_clamp_indirect = 4.0
    if hasattr(scene.cycles, "volume_step_rate"):
        scene.cycles.volume_step_rate = 0.5

# 电影级 AgX 色彩管理
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Punchy"
except Exception:
    pass

MOOD_PRESETS = {
    "golden": {
        "sun_elev": 18.0, "sun_rot": 122.0, "sun_energy": 4.0, "sun_color": (1.0, 0.85, 0.62),
        "sky_str": 0.68, "exposure": -1.10, "haze_col": (0.94, 0.86, 0.74), "haze_den": 0.0042,
        "snow_bias": 0.74, "tree_cols": [(0.025, 0.085, 0.030), (0.048, 0.115, 0.036), (0.20, 0.11, 0.025)],
        "water_col": (0.015, 0.075, 0.13), "sat_sat": 1.24, "sat_val": 0.90,
    },
    "winter": {
        "sun_elev": 17.0, "sun_rot": 74.0, "sun_energy": 3.8, "sun_color": (0.98, 0.94, 0.92),
        "sky_str": 0.74, "exposure": -1.05, "haze_col": (0.78, 0.88, 0.98), "haze_den": 0.0036,
        "snow_bias": 0.30, "tree_cols": [(0.022, 0.075, 0.055), (0.040, 0.095, 0.068), (0.10, 0.16, 0.12)],
        "water_col": (0.012, 0.065, 0.15), "sat_sat": 1.12, "sat_val": 0.94,
    },
    "battle": {
        "sun_elev": 14.0, "sun_rot": 106.0, "sun_energy": 3.5, "sun_color": (1.0, 0.76, 0.50),
        "sky_str": 0.56, "exposure": -0.92, "haze_col": (0.78, 0.70, 0.62), "haze_den": 0.0048,
        "snow_bias": 0.88, "tree_cols": [(0.030, 0.082, 0.030), (0.075, 0.098, 0.032), (0.16, 0.088, 0.025)],
        "water_col": (0.015, 0.055, 0.105), "sat_sat": 1.16, "sat_val": 0.86,
    },
    "night": {
        "sun_elev": 26.0, "sun_rot": 150.0, "sun_energy": 0.65, "sun_color": (0.58, 0.72, 1.0),
        "sky_str": 0.14, "exposure": -0.35, "haze_col": (0.20, 0.30, 0.48), "haze_den": 0.0055,
        "snow_bias": 0.55, "tree_cols": [(0.018, 0.055, 0.040), (0.025, 0.065, 0.050), (0.035, 0.075, 0.058)],
        "water_col": (0.01, 0.03, 0.07), "sat_sat": 0.95, "sat_val": 0.68,
    },
}
MP = MOOD_PRESETS.get(MOOD, MOOD_PRESETS["golden"])
scene.view_settings.exposure = MP["exposure"]

# ── 2. 世界物理天空 + 主太阳光 + 有界体积大气薄雾盒 ────────────────
world = bpy.data.worlds.new("MapStageCinemaWorld")
scene.world = world
wn = world.node_tree.nodes
wl = world.node_tree.links
wn.clear()
w_out = wn.new("ShaderNodeOutputWorld")
w_bg = wn.new("ShaderNodeBackground")
w_sky = wn.new("ShaderNodeTexSky")
w_sky.sky_type = "MULTIPLE_SCATTERING"
w_sky.sun_disc = (MOOD != "night")
w_sky.sun_elevation = math.radians(MP["sun_elev"])
w_sky.sun_rotation = math.radians(MP["sun_rot"])
w_sky.air_density = 1.35
w_bg.inputs["Strength"].default_value = MP["sky_str"]
wl.new(w_sky.outputs["Color"], w_bg.inputs["Color"])
wl.new(w_bg.outputs["Background"], w_out.inputs["Surface"])

sun_data = bpy.data.lights.new("CinemaSun", type="SUN")
sun_data.energy = MP["sun_energy"]
sun_data.color = MP["sun_color"]
sun_data.angle = math.radians(1.5)
sun_obj = bpy.data.objects.new("CinemaSun", sun_data)
scene.collection.objects.link(sun_obj)
sun_obj.rotation_euler = (math.radians(90.0 - MP["sun_elev"]), math.radians(10), math.radians(MP["sun_rot"]))

# 有界体积薄雾盒（带垂直高度衰减，彻底杜绝天空出现雾盒顶边横线，也不吸干太阳光）
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 22.0))
fog_box = bpy.context.active_object
fog_box.name = "AtmoHazeBox"
fog_box.scale = (340.0, 340.0, 56.0)
mat_fog = bpy.data.materials.new("AtmoHazeMat")
fn = mat_fog.node_tree.nodes
fl = mat_fog.node_tree.links
fn.clear()
f_out = fn.new("ShaderNodeOutputMaterial")
f_vol = fn.new("ShaderNodeVolumeScatter")
f_vol.inputs["Color"].default_value = (*MP["haze_col"], 1.0)
f_vol.inputs["Anisotropy"].default_value = 0.62
f_tc = fn.new("ShaderNodeTexCoord")
f_sep = fn.new("ShaderNodeSeparateXYZ")
f_mr = fn.new("ShaderNodeMapRange")
f_mr.clamp = True
f_mr.inputs["From Min"].default_value = 0.08
f_mr.inputs["From Max"].default_value = 0.48
f_mr.inputs["To Min"].default_value = MP["haze_den"]
f_mr.inputs["To Max"].default_value = 0.0
fl.new(f_tc.outputs["Generated"], f_sep.inputs["Vector"])
fl.new(f_sep.outputs["Z"], f_mr.inputs["Value"])
fl.new(f_mr.outputs["Result"], f_vol.inputs["Density"])
fl.new(f_vol.outputs["Volume"], f_out.inputs["Volume"])
fog_box.data.materials.append(mat_fog)

# ── 3. 真实地理 DEM + 复合电影地形材质 + 无限地平线延展 ───────────
WORLD_SIZE = 44.0
HALF = WORLD_SIZE * 0.5
BOUNDS = JOB["bounds"]  # [west, south, east, north]
E_MIN = float(JOB.get("elevMin", 0.0))
E_MAX = float(JOB.get("elevMax", 1500.0))
DISP_STR = float(JOB.get("dispStrength", 5.2))
WATER_ELEV_M = JOB.get("waterElevM")  # 可显式指定湖面/海面海拔（米）

def lnglat_to_xy(lng, lat):
    w, s, e, n = BOUNDS
    u = (lng - w) / max(1e-9, e - w)
    v = (lat - s) / max(1e-9, n - s)
    return (u - 0.5) * WORLD_SIZE, (v - 0.5) * WORLD_SIZE

GRID_SUB = 240
bpy.ops.mesh.primitive_grid_add(x_subdivisions=GRID_SUB, y_subdivisions=GRID_SUB, size=WORLD_SIZE, location=(0, 0, 0))
terrain = bpy.context.active_object
terrain.name = "RealTerrain"

dem_tex = bpy.data.textures.new("RealDEMTex", type="IMAGE")
dem_img = bpy.data.images.load(JOB["demPath"])
dem_img.colorspace_settings.name = "Non-Color"
dem_tex.image = dem_img
dem_tex.extension = "EXTEND"

disp = terrain.modifiers.new("RealDEM", type="DISPLACE")
disp.texture = dem_tex
disp.texture_coords = "UV"
disp.strength = DISP_STR
disp.mid_level = 0.0
# 轻度平滑消除 DEM 单像素异常尖刺，保留真实山脊轮廓
sm_mod = terrain.modifiers.new("DEMSmooth", type="SMOOTH")
sm_mod.factor = 0.45
sm_mod.iterations = 2
bpy.ops.object.shade_smooth()

# 采样真实高程网格
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
eval_t = terrain.evaluated_get(deps)
t_mesh = eval_t.to_mesh()

gn = GRID_SUB + 1
z_grid = [[0.0] * gn for _ in range(gn)]
all_zs = []
for v in t_mesh.vertices:
    ix = max(0, min(gn - 1, int(round((v.co.x + HALF) / WORLD_SIZE * (gn - 1)))))
    iy = max(0, min(gn - 1, int(round((v.co.y + HALF) / WORLD_SIZE * (gn - 1)))))
    z_grid[iy][ix] = v.co.z
    all_zs.append(v.co.z)
eval_t.to_mesh_clear()

all_zs.sort()
z_low = all_zs[0]
z_high = all_zs[-1]
z_span = max(0.2, z_high - z_low)

if WATER_ELEV_M is not None:
    water_z = (float(WATER_ELEV_M) - E_MIN) / max(1.0, E_MAX - E_MIN) * DISP_STR + 0.03
elif JOB.get("hasWater", True):
    water_z = all_zs[int(len(all_zs) * 0.14)] + 0.035
else:
    water_z = z_low - 10.0

def sample_z(x, y):
    fx = (x + HALF) / WORLD_SIZE * (gn - 1)
    fy = (y + HALF) / WORLD_SIZE * (gn - 1)
    ix = max(0, min(gn - 2, int(math.floor(fx))))
    iy = max(0, min(gn - 2, int(math.floor(fy))))
    tx = max(0.0, min(1.0, fx - ix))
    ty = max(0.0, min(1.0, fy - iy))
    z00 = z_grid[iy][ix]
    z10 = z_grid[iy][ix + 1]
    z01 = z_grid[iy + 1][ix]
    z11 = z_grid[iy + 1][ix + 1]
    return (z00 * (1 - tx) + z10 * tx) * (1 - ty) + (z01 * (1 - tx) + z11 * tx) * ty

# 电影级多层次地形着色器：Sentinel-2 卫星底色（或纯历史生物群落色）+ 陡崖深岩 + 高峰积雪 + 细微岩石凹凸
mat_t = bpy.data.materials.new("CinemaTerrainMat")
tn = mat_t.node_tree.nodes
tl = mat_t.node_tree.links
tn.clear()
t_out = tn.new("ShaderNodeOutputMaterial")
t_bsdf = tn.new("ShaderNodeBsdfPrincipled")

t_geom = tn.new("ShaderNodeNewGeometry")
t_sep_pos = tn.new("ShaderNodeSeparateXYZ")
t_sep_nrm = tn.new("ShaderNodeSeparateXYZ")
tl.new(t_geom.outputs["Position"], t_sep_pos.inputs["Vector"])
tl.new(t_geom.outputs["Normal"], t_sep_nrm.inputs["Vector"])

# 基础地色：真实 Sentinel-2 卫星图 或 纯历史无现代痕迹海拔色带
if not PURE_HIST and JOB.get("satPath") and os.path.exists(JOB["satPath"]):
    t_sat = tn.new("ShaderNodeTexImage")
    t_sat.image = bpy.data.images.load(JOB["satPath"])
    t_sat.extension = "EXTEND"
    t_hsv = tn.new("ShaderNodeHueSaturation")
    t_hsv.inputs["Saturation"].default_value = MP["sat_sat"]
    t_hsv.inputs["Value"].default_value = MP["sat_val"]
    tl.new(t_sat.outputs["Color"], t_hsv.inputs["Color"])
    base_col_out = t_hsv.outputs["Color"]
else:
    t_mapz = tn.new("ShaderNodeMapRange")
    t_mapz.inputs["From Min"].default_value = max(z_low, water_z)
    t_mapz.inputs["From Max"].default_value = z_high
    tl.new(t_sep_pos.outputs["Z"], t_mapz.inputs["Value"])
    t_ramp = tn.new("ShaderNodeValToRGB")
    cr = t_ramp.color_ramp
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.14, 0.24, 0.11, 1.0)
    cr.elements[1].position = 0.55
    cr.elements[1].color = (0.28, 0.24, 0.15, 1.0)
    e2 = cr.elements.new(0.88)
    e2.color = (0.78, 0.80, 0.84, 1.0)
    tl.new(t_mapz.outputs["Result"], t_ramp.inputs["Fac"])
    base_col_out = t_ramp.outputs["Color"]

# 陡崖岩石混合（坡度陡处露出深灰褐花岗岩肌理）
t_slope = tn.new("ShaderNodeMapRange")
t_slope.inputs["From Min"].default_value = 0.62
t_slope.inputs["From Max"].default_value = 0.84
t_slope.inputs["To Min"].default_value = 0.72
t_slope.inputs["To Max"].default_value = 0.0
tl.new(t_sep_nrm.outputs["Z"], t_slope.inputs["Value"])

t_mix_rock = tn.new("ShaderNodeMix")
t_mix_rock.data_type = "RGBA"
t_mix_rock.inputs["B"].default_value = (0.16, 0.15, 0.14, 1.0)
tl.new(t_slope.outputs["Result"], t_mix_rock.inputs["Factor"])
tl.new(base_col_out, t_mix_rock.inputs["A"])

# 高峰积雪混合（海拔高 + 非绝壁处自然覆雪，winter 氛围下雪线更低）
t_snow_z = tn.new("ShaderNodeMapRange")
t_snow_z.inputs["From Min"].default_value = z_low + z_span * MP["snow_bias"]
t_snow_z.inputs["From Max"].default_value = z_low + z_span * min(0.98, MP["snow_bias"] + 0.24)
tl.new(t_sep_pos.outputs["Z"], t_snow_z.inputs["Value"])

t_mix_snow = tn.new("ShaderNodeMix")
t_mix_snow.data_type = "RGBA"
t_mix_snow.inputs["B"].default_value = (0.86, 0.89, 0.94, 1.0)
tl.new(t_snow_z.outputs["Result"], t_mix_snow.inputs["Factor"])
tl.new(t_mix_rock.outputs["Result"], t_mix_snow.inputs["A"])

# 细粒度岩石/植被微凹凸（彻底消除近景糊感）
t_coord = tn.new("ShaderNodeTexCoord")
t_noise = tn.new("ShaderNodeTexNoise")
t_noise.inputs["Scale"].default_value = 72.0
t_noise.inputs["Detail"].default_value = 10.0
t_noise.inputs["Roughness"].default_value = 0.68
t_bump = tn.new("ShaderNodeBump")
t_bump.inputs["Strength"].default_value = 0.42
t_bump.inputs["Distance"].default_value = 0.06
tl.new(t_coord.outputs["Object"], t_noise.inputs["Vector"])
tl.new(t_noise.outputs["Fac"], t_bump.inputs["Height"])
tl.new(t_bump.outputs["Normal"], t_bsdf.inputs["Normal"])

t_bsdf.inputs["Roughness"].default_value = 0.84
tl.new(t_mix_snow.outputs["Result"], t_bsdf.inputs["Base Color"])
tl.new(t_bsdf.outputs["BSDF"], t_out.inputs["Surface"])
terrain.data.materials.append(mat_t)

# 无限延展远景水面/地平线裙边（1600×1600 直抵 0° 数学地平线，彻底杜绝地平线灰缝与方形切边！）
if JOB.get("hasWater", True):
    bpy.ops.mesh.primitive_plane_add(size=1600.0, location=(0, 0, water_z))
    water = bpy.context.active_object
    water.name = "InfiniteWater"
    mat_w = bpy.data.materials.new("CinemaWaterMat")
    wn2 = mat_w.node_tree.nodes
    wl2 = mat_w.node_tree.links
    wn2.clear()
    wo = wn2.new("ShaderNodeOutputMaterial")
    wb = wn2.new("ShaderNodeBsdfPrincipled")
    wb.inputs["Base Color"].default_value = (*MP["water_col"], 1.0)
    wb.inputs["Roughness"].default_value = 0.09 if MOOD != "winter" else 0.16
    wb.inputs["IOR"].default_value = 1.333
    if "Specular IOR Level" in wb.inputs:
        wb.inputs["Specular IOR Level"].default_value = 0.68
    w_nc = wn2.new("ShaderNodeTexCoord")
    w_no = wn2.new("ShaderNodeTexNoise")
    w_no.inputs["Scale"].default_value = 110.0
    w_no.inputs["Detail"].default_value = 7.0
    w_bm = wn2.new("ShaderNodeBump")
    w_bm.inputs["Strength"].default_value = 0.055
    wl2.new(w_nc.outputs["Object"], w_no.inputs["Vector"])
    wl2.new(w_no.outputs["Fac"], w_bm.inputs["Height"])
    wl2.new(w_bm.outputs["Normal"], wb.inputs["Normal"])
    wl2.new(wb.outputs["BSDF"], wo.inputs["Surface"])
    water.data.materials.append(mat_w)
else:
    # 纯内陆山地远景裙边（1600×1600 直抵数学地平线，深松林色调平滑融入大气远雾）
    bpy.ops.mesh.primitive_plane_add(size=1600.0, location=(0, 0, z_low + 0.02))
    skirt = bpy.context.active_object
    skirt.name = "HorizonLandSkirt"
    ms = bpy.data.materials.new("SkirtMat")
    bs = ms.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (0.042, 0.072, 0.036, 1.0)
    bs.inputs["Roughness"].default_value = 0.94
    skirt.data.materials.append(ms)

# ── 4. 电影级 PBR 材质 + 真体积烟火着色器工坊 ──────────────────────
def make_pbr(name, color, rough=0.5, metal=0.0, emission=None, em_str=0.0):
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_str
    return m

def make_volume_cloud(name, color=(0.92, 0.91, 0.89), density=3.2, noise_scale=3.8, emission_col=None, emission_str=0.0, contrast=False):
    """真正的 3D 体积云烟/火球着色器（Principled Volume + 球形径向衰减 + 3D 噪声，彻底告别塑料球）"""
    m = bpy.data.materials.new(name)
    ns = m.node_tree.nodes
    ls = m.node_tree.links
    ns.clear()
    out = ns.new("ShaderNodeOutputMaterial")
    vol = ns.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (*color, 1.0)
    vol.inputs["Anisotropy"].default_value = 0.45
    if emission_col and emission_str > 0:
        vol.inputs["Emission Color"].default_value = (*emission_col, 1.0)
        vol.inputs["Emission Strength"].default_value = emission_str

    tc = ns.new("ShaderNodeTexCoord")
    grad = ns.new("ShaderNodeTexGradient")
    grad.gradient_type = "QUADRATIC_SPHERE"
    map_g = ns.new("ShaderNodeMapping")
    map_g.inputs["Location"].default_value = (-1.0, -1.0, -1.0)
    map_g.inputs["Scale"].default_value = (2.0, 2.0, 2.0)
    ls.new(tc.outputs["Generated"], map_g.inputs["Vector"])
    ls.new(map_g.outputs["Vector"], grad.inputs["Vector"])

    noise = ns.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.68
    ls.new(tc.outputs["Object"], noise.inputs["Vector"])

    mul1 = ns.new("ShaderNodeMath")
    mul1.operation = "MULTIPLY"
    ls.new(grad.outputs["Fac"], mul1.inputs[0])
    ls.new(noise.outputs["Fac"], mul1.inputs[1])

    fac_out = mul1.outputs["Value"]
    if contrast:
        # 火焰/浓烟锐化边缘，打破规则球形轮廓，呈现翻滚爆燃质感
        ramp = ns.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.16
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.52
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        ls.new(fac_out, ramp.inputs["Fac"])
        fac_out = ramp.outputs["Color"]

    mul2 = ns.new("ShaderNodeMath")
    mul2.operation = "MULTIPLY"
    mul2.inputs[1].default_value = density
    ls.new(fac_out, mul2.inputs[0])
    ls.new(mul2.outputs["Value"], vol.inputs["Density"])
    ls.new(vol.outputs["Volume"], out.inputs["Volume"])
    return m

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex_to_rgb(h, default=(0.32, 0.03, 0.025)):
    """把十六进制 sRGB 转为 Blender Principled BSDF 所需的线性 RGB（杜绝 AgX 下发粉发灰）"""
    if not isinstance(h, str):
        return default
    s = h.strip().lstrip("#")
    if len(s) == 6:
        return (
            srgb_to_linear(int(s[0:2], 16) / 255.0),
            srgb_to_linear(int(s[2:4], 16) / 255.0),
            srgb_to_linear(int(s[4:6], 16) / 255.0),
        )
    return default

M_WOOD = make_pbr("Wood", (0.095, 0.042, 0.018), 0.76)
M_STONE = make_pbr("Stone", (0.34, 0.30, 0.25), 0.86)
M_STONE_DARK = make_pbr("StoneDark", (0.15, 0.14, 0.13), 0.90)
M_STEEL = make_pbr("Steel", (0.20, 0.23, 0.27), 0.28, 0.88)
M_BRASS = make_pbr("Brass", (0.76, 0.50, 0.12), 0.24, 0.92)
M_DARK = make_pbr("IronDark", (0.035, 0.040, 0.046), 0.34, 0.72)
M_RED = make_pbr("CampRed", (0.36, 0.024, 0.018), 0.32, 0.20)
M_BLUE = make_pbr("CampBlue", (0.035, 0.105, 0.32), 0.34, 0.20)
M_CREAM = make_pbr("Cream", (0.68, 0.62, 0.50), 0.60, 0.04)
M_GLOW = make_pbr("WarmWindow", (1.0, 0.76, 0.26), 0.18, 0.0, (1.0, 0.72, 0.22), 8.5)
def make_wake_mat():
    """半透明柔边浪花尾迹材质（纵向渐隐 + 泡沫噪声，无硬阴影，绝不像白木板）"""
    m = bpy.data.materials.new("FoamWakeMat")
    ns = m.node_tree.nodes
    ls = m.node_tree.links
    ns.clear()
    out = ns.new("ShaderNodeOutputMaterial")
    bsdf = ns.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.86, 0.93, 0.98, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    tc = ns.new("ShaderNodeTexCoord")
    sep = ns.new("ShaderNodeSeparateXYZ")
    ls.new(tc.outputs["Generated"], sep.inputs["Vector"])
    # 沿船尾向后渐隐（X=1 靠船尾最亮，X=0 末端完全透明）
    ramp_x = ns.new("ShaderNodeValToRGB")
    ramp_x.color_ramp.elements[0].position = 0.0
    ramp_x.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_x.color_ramp.elements[1].position = 0.85
    ramp_x.color_ramp.elements[1].color = (0.48, 0.48, 0.48, 1.0)
    ls.new(sep.outputs["X"], ramp_x.inputs["Fac"])
    noise = ns.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 6.0
    ls.new(tc.outputs["Object"], noise.inputs["Vector"])
    mul = ns.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    ls.new(ramp_x.outputs["Color"], mul.inputs[0])
    ls.new(noise.outputs["Fac"], mul.inputs[1])
    ls.new(mul.outputs["Value"], bsdf.inputs["Alpha"])
    ls.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m

M_WAKE = make_wake_mat()
M_STEAM_VOL = make_volume_cloud("VolSteam", (0.94, 0.93, 0.91), density=2.2, noise_scale=2.4)
M_SMOKE_VOL = make_volume_cloud("VolBlackSmoke", (0.08, 0.075, 0.075), density=3.8, noise_scale=3.2, contrast=True)
M_FIRE_VOL = make_volume_cloud("VolFireball", (1.0, 0.20, 0.015), density=5.8, noise_scale=5.2, emission_col=(1.0, 0.30, 0.02), emission_str=18.0, contrast=True)

# ── 5. 路线转换与通用精模组件库 ───────────────────────────────────
def resolve_path_3d(coords_lnglat, on_water=False, z_offset=0.05, smooth_iters=2):
    pts = []
    for ll in coords_lnglat:
        x, y = lnglat_to_xy(ll[0], ll[1])
        z = (water_z + 0.01) if on_water else max(water_z + 0.08, sample_z(x, y) + z_offset)
        pts.append(Vector((x, y, z)))
    # 插值细分至至少 32 点以便平滑贴合地形
    if len(pts) >= 2:
        dense = []
        segs = max(24, len(pts) * 6)
        total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
        for k in range(segs + 1):
            target = total * (k / segs)
            acc = 0.0
            for i in range(len(pts) - 1):
                L = (pts[i + 1] - pts[i]).length
                if acc + L >= target or i == len(pts) - 2:
                    f = 0.0 if L < 1e-9 else max(0.0, min(1.0, (target - acc) / L))
                    p = pts[i].lerp(pts[i + 1], f)
                    p.z = (water_z + 0.01) if on_water else max(water_z + 0.08, sample_z(p.x, p.y) + z_offset)
                    dense.append(p)
                    break
                acc += L
        pts = dense
    for _ in range(smooth_iters):
        if len(pts) < 3:
            break
        sm = [pts[0]]
        for i in range(1, len(pts) - 1):
            p = (pts[i - 1] + pts[i] * 2 + pts[i + 1]) * 0.25
            if on_water:
                p.z = water_z + 0.01
            else:
                p.z = max(water_z + 0.08, p.z)
            sm.append(p)
        sm.append(pts[-1])
        pts = sm
    return pts

def sample_path_3d(pts, prog):
    if not pts:
        return Vector((0, 0, 0)), 0.0, 0.0
    if len(pts) == 1:
        return pts[0].copy(), 0.0, 0.0
    p = max(0.0, min(1.0, prog))
    fidx = p * (len(pts) - 1)
    i0 = min(len(pts) - 2, int(math.floor(fidx)))
    k = fidx - i0
    pos = pts[i0].lerp(pts[i0 + 1], k)
    i_prev = max(0, i0 - 1)
    i_next = min(len(pts) - 1, i0 + 2)
    d = pts[i_next] - pts[i_prev]
    yaw = math.atan2(d.y, d.x)
    pitch = -math.atan2(d.z, max(1e-5, math.hypot(d.x, d.y)))
    return pos, yaw, max(-0.30, min(0.30, pitch))

def add_prim(prim, loc, scale, mat, rot=(0, 0, 0), parent=None, smooth=False, verts=16):
    if prim == "cube":
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    elif prim == "cyl":
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=0.5, depth=1.0, location=loc, rotation=rot)
    elif prim == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=0.5, depth=1.0, location=loc, rotation=rot)
    elif prim == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=verts, ring_count=max(8, verts // 2), radius=0.5, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    if smooth:
        bpy.ops.object.shade_smooth()
    if mat:
        o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o

def build_cinema_locomotive(parent, color_mat, sc=1.0):
    """电影级精雕蒸汽机车 + 煤水车 + 发光车灯 + 真体积蒸汽云（车头朝 +X）"""
    # 底盘与牛挡排障器
    add_prim("cube", (0.0, 0, 0.13 * sc), (1.18 * sc, 0.36 * sc, 0.10 * sc), color_mat, parent=parent)
    add_prim("cone", (0.64 * sc, 0, 0.10 * sc), (0.28 * sc, 0.34 * sc, 0.24 * sc), M_DARK, (0, math.radians(82), 0), parent=parent, verts=4)
    # 卧式圆柱锅炉 + 黄铜箍环 + 蒸汽包 + 喇叭烟囱
    add_prim("cyl", (0.16 * sc, 0, 0.31 * sc), (0.30 * sc, 0.30 * sc, 0.80 * sc), M_DARK, (0, math.pi / 2, 0), parent=parent, smooth=True, verts=20)
    for bx in (-0.08, 0.16, 0.40):
        add_prim("cyl", (bx * sc, 0, 0.31 * sc), (0.32 * sc, 0.32 * sc, 0.03 * sc), M_BRASS, (0, math.pi / 2, 0), parent=parent, smooth=True, verts=20)
    add_prim("sphere", (0.18 * sc, 0, 0.48 * sc), (0.16 * sc, 0.16 * sc, 0.16 * sc), M_BRASS, parent=parent, smooth=True)
    add_prim("cyl", (0.44 * sc, 0, 0.54 * sc), (0.11 * sc, 0.11 * sc, 0.30 * sc), M_DARK, parent=parent, smooth=True)
    add_prim("cyl", (0.44 * sc, 0, 0.69 * sc), (0.16 * sc, 0.16 * sc, 0.05 * sc), M_BRASS, parent=parent, smooth=True)
    # 车头暖光大灯 + 真实聚光灯
    add_prim("sphere", (0.58 * sc, 0, 0.44 * sc), (0.10 * sc, 0.10 * sc, 0.10 * sc), M_GLOW, parent=parent, smooth=True)
    ld = bpy.data.lights.new("TrainHeadlight", type="SPOT")
    ld.energy = 120.0 * (sc ** 2)
    ld.color = (1.0, 0.84, 0.48)
    ld.spot_size = math.radians(52)
    ld.spot_blend = 0.45
    lo = bpy.data.objects.new("TrainHeadlight", ld)
    scene.collection.objects.link(lo)
    lo.parent = parent
    lo.location = (0.62 * sc, 0, 0.44 * sc)
    lo.rotation_euler = (0, -math.radians(82), 0)
    # 驾驶室 + 暖光侧窗 + 拱顶屋檐
    add_prim("cube", (-0.36 * sc, 0, 0.36 * sc), (0.40 * sc, 0.40 * sc, 0.42 * sc), color_mat, parent=parent)
    add_prim("cube", (-0.36 * sc, 0, 0.59 * sc), (0.48 * sc, 0.48 * sc, 0.06 * sc), M_DARK, parent=parent)
    add_prim("cube", (-0.36 * sc, 0, 0.40 * sc), (0.18 * sc, 0.42 * sc, 0.15 * sc), M_GLOW, parent=parent)
    # 红色动轮 + 黄铜连杆
    for wx in (-0.34, -0.02, 0.28, 0.48):
        r = 0.12 if wx < 0.4 else 0.09
        for sy in (-0.19, 0.19):
            add_prim("cyl", (wx * sc, sy * sc, r * sc), (r * 2 * sc, r * 2 * sc, 0.04 * sc), color_mat, (math.pi / 2, 0, 0), parent=parent, smooth=True)
    for sy in (-0.215, 0.215):
        add_prim("cube", (0.04 * sc, sy * sc, 0.11 * sc), (0.66 * sc, 0.02 * sc, 0.03 * sc), M_BRASS, parent=parent)
    # 真正的 Principled Volume 飘动蒸汽云（5 团柔和体积云）
    puffs = []
    for i in range(5):
        ph = i / 4.0
        pf = add_prim("sphere", ((0.44 - ph * 1.4) * sc, 0, (0.78 + ph * 0.65) * sc),
                      ((0.26 + ph * 0.52) * sc, (0.26 + ph * 0.46) * sc, (0.22 + ph * 0.38) * sc),
                      M_STEAM_VOL, parent=parent, smooth=True, verts=12)
        puffs.append(pf)
    return puffs

def build_cinema_carriage(parent, body_mat, sc=1.0):
    """独立铰接拱顶暖光车厢（沿曲线独立对齐，过弯自然贴轨）"""
    add_prim("cube", (0, 0, 0.12 * sc), (0.86 * sc, 0.38 * sc, 0.07 * sc), M_DARK, parent=parent)
    add_prim("cube", (0, 0, 0.31 * sc), (0.82 * sc, 0.38 * sc, 0.32 * sc), body_mat, parent=parent)
    # 旋转 (0, pi/2, 0) 后局部 X 映射为垂直高度 Z，局部 Y 仍为车厢宽度，局部 Z 为车厢长度！
    add_prim("cyl", (0, 0, 0.47 * sc), (0.13 * sc, 0.42 * sc, 0.86 * sc), M_DARK, (0, math.pi / 2, 0), parent=parent, smooth=True)
    # 车顶金色散热风帽 + 分格暖光车窗
    for vx in (-0.22, 0.0, 0.22):
        add_prim("cyl", (vx * sc, 0, 0.55 * sc), (0.06 * sc, 0.06 * sc, 0.05 * sc), M_BRASS, parent=parent, smooth=True)
        add_prim("cube", (vx * sc, 0, 0.33 * sc), (0.16 * sc, 0.395 * sc, 0.13 * sc), M_GLOW, parent=parent)
    for wx in (-0.26, 0.26):
        for sy in (-0.19, 0.19):
            add_prim("cyl", (wx * sc, sy * sc, 0.085 * sc), (0.17 * sc, 0.17 * sc, 0.035 * sc), M_DARK, (math.pi / 2, 0, 0), parent=parent, smooth=True)

def build_cinema_ship(parent, variant, hull_mat, sc=1.0):
    """电影级流线船体战舰/破冰船 + 双烟囱体积烟 + 船尾白色尾迹（船头朝 +X）"""
    # 尖首流线船体（主体 + 船首锥体 + 红吃水底）
    add_prim("cube", (-0.08 * sc, 0, 0.08 * sc), (1.28 * sc, 0.46 * sc, 0.16 * sc), M_RED, parent=parent)
    add_prim("cone", (0.76 * sc, 0, 0.14 * sc), (0.46 * sc, 0.34 * sc, 0.46 * sc), hull_mat, (0, math.pi / 2, 0), parent=parent, verts=4)
    add_prim("cube", (-0.08 * sc, 0, 0.22 * sc), (1.32 * sc, 0.48 * sc, 0.18 * sc), hull_mat, parent=parent)
    add_prim("cube", (-0.08 * sc, 0, 0.32 * sc), (1.24 * sc, 0.42 * sc, 0.03 * sc), M_WOOD, parent=parent)
    # 多层舰桥与暖光窗
    add_prim("cube", (0.08 * sc, 0, 0.44 * sc), (0.56 * sc, 0.34 * sc, 0.24 * sc), M_CREAM, parent=parent)
    add_prim("cube", (0.16 * sc, 0, 0.60 * sc), (0.32 * sc, 0.28 * sc, 0.16 * sc), M_CREAM, parent=parent)
    add_prim("cube", (0.20 * sc, 0, 0.62 * sc), (0.34 * sc, 0.24 * sc, 0.05 * sc), M_GLOW, parent=parent)
    # 双倾斜烟囱 + 桅杆 + 体积烟
    for sx in (-0.08, -0.26):
        add_prim("cyl", (sx * sc, 0, 0.64 * sc), (0.095 * sc, 0.095 * sc, 0.36 * sc), M_DARK, (0, -0.15, 0), parent=parent, smooth=True)
        add_prim("cyl", ((sx - 0.02) * sc, 0, 0.72 * sc), (0.102 * sc, 0.102 * sc, 0.07 * sc), M_BRASS if variant == "icebreaker" else M_RED, (0, -0.15, 0), parent=parent, smooth=True)
    add_prim("cyl", (0.18 * sc, 0, 0.88 * sc), (0.02 * sc, 0.02 * sc, 0.48 * sc), M_BRASS, parent=parent)
    if variant == "warship":
        for tx, ang in ((0.44, 0.0), (-0.54, math.pi)):
            add_prim("cyl", (tx * sc, 0, 0.37 * sc), (0.20 * sc, 0.20 * sc, 0.11 * sc), M_STEEL, parent=parent, smooth=True)
            for gy in (-0.04, 0.04):
                dx = 0.18 if ang == 0 else -0.18
                add_prim("cyl", ((tx + dx) * sc, gy * sc, 0.39 * sc), (0.024 * sc, 0.024 * sc, 0.34 * sc), M_DARK, (0, math.pi / 2 - 0.12 * (1 if ang == 0 else -1), 0), parent=parent)
    elif variant == "icebreaker":
        add_prim("cube", (-0.48 * sc, 0, 0.42 * sc), (0.44 * sc, 0.24 * sc, 0.20 * sc), M_RED, parent=parent)
        add_prim("cube", (-0.48 * sc, 0, 0.53 * sc), (0.46 * sc, 0.26 * sc, 0.04 * sc), M_CREAM, parent=parent)
    # 半透明浪花 V 形尾迹（关闭阴影投射，融入水面波光）
    for sy, rotz in ((-0.26, 0.24), (0.26, -0.24)):
        bpy.ops.mesh.primitive_plane_add(size=1.0, location=(-1.18 * sc, sy * sc, 0.012 * sc), rotation=(0, 0, rotz))
        wk = bpy.context.active_object
        wk.scale = (1.15 * sc, 0.16 * sc, 1.0)
        wk.data.materials.append(M_WAKE)
        wk.parent = parent
        if hasattr(wk, "visible_shadow"):
            wk.visible_shadow = False
    # 真体积烟云
    for i in range(4):
        ph = i / 3.0
        add_prim("sphere", ((-0.16 - ph * 1.05) * sc, 0, (0.86 + ph * 0.48) * sc),
                 ((0.20 + ph * 0.40) * sc, (0.20 + ph * 0.36) * sc, (0.18 + ph * 0.30) * sc),
                 M_STEAM_VOL if variant == "icebreaker" else M_SMOKE_VOL, parent=parent, smooth=True, verts=12)

def build_cinema_fort(parent, flag_mat, sc=1.0):
    add_prim("cyl", (0, 0, 0.18 * sc), (1.35 * sc, 1.35 * sc, 0.36 * sc), M_STONE_DARK, parent=parent, verts=8)
    add_prim("cyl", (0, 0, 0.39 * sc), (1.16 * sc, 1.16 * sc, 0.08 * sc), M_STONE, parent=parent, verts=8)
    add_prim("sphere", (0, 0, 0.46 * sc), (0.46 * sc, 0.46 * sc, 0.34 * sc), M_STEEL, parent=parent, smooth=True)
    for gy in (-0.07, 0.07):
        add_prim("cyl", (0.34 * sc, gy * sc, 0.52 * sc), (0.045 * sc, 0.045 * sc, 0.62 * sc), M_DARK, (0, math.radians(74), 0), parent=parent)
    add_prim("cyl", (-0.36 * sc, 0.28 * sc, 0.72 * sc), (0.025 * sc, 0.025 * sc, 0.66 * sc), M_BRASS, parent=parent)
    add_prim("cube", (-0.22 * sc, 0.28 * sc, 0.94 * sc), (0.28 * sc, 0.02 * sc, 0.16 * sc), flag_mat, parent=parent)

def build_cinema_city_ru(parent, sc=1.0):
    add_prim("cube", (0, 0, 0.08 * sc), (1.28 * sc, 1.28 * sc, 0.16 * sc), M_STONE_DARK, parent=parent)
    add_prim("cube", (0, 0, 0.44 * sc), (0.94 * sc, 0.94 * sc, 0.58 * sc), M_CREAM, parent=parent)
    add_prim("cube", (0, 0, 0.75 * sc), (1.00 * sc, 1.00 * sc, 0.07 * sc), M_RED, parent=parent)
    add_prim("cube", (0, 0, 0.44 * sc), (0.96 * sc, 0.26 * sc, 0.26 * sc), M_GLOW, parent=parent)
    add_prim("cube", (0, 0, 0.44 * sc), (0.26 * sc, 0.96 * sc, 0.26 * sc), M_GLOW, parent=parent)
    add_prim("cyl", (0, 0, 0.98 * sc), (0.40 * sc, 0.40 * sc, 0.42 * sc), M_CREAM, parent=parent, smooth=True)
    add_prim("sphere", (0, 0, 1.26 * sc), (0.44 * sc, 0.44 * sc, 0.48 * sc), M_BRASS, parent=parent, smooth=True)
    add_prim("cone", (0, 0, 1.54 * sc), (0.16 * sc, 0.16 * sc, 0.28 * sc), M_BRASS, parent=parent, smooth=True)
    for dx, dy in ((-0.32, -0.32), (0.32, -0.32), (-0.32, 0.32), (0.32, 0.32)):
        add_prim("cyl", (dx * sc, dy * sc, 0.90 * sc), (0.22 * sc, 0.22 * sc, 0.28 * sc), M_CREAM, parent=parent, smooth=True)
        add_prim("sphere", (dx * sc, dy * sc, 1.10 * sc), (0.26 * sc, 0.26 * sc, 0.28 * sc), M_BLUE if dx * dy > 0 else M_RED, parent=parent, smooth=True)

def build_cinema_explosion(parent, sc=1.0):
    """真体积电影爆炸：多团翻滚橙金火球体积 + 升腾黑烟体积柱 + 照亮周边地形的火光点光源"""
    fire = bpy.data.objects.new("BlastFireRoot", None)
    scene.collection.objects.link(fire)
    fire.parent = parent
    for ox, oy, oz, rx, ry, rz in (
        (0.0, 0.0, 0.34, 0.62, 0.62, 0.56),
        (0.24, -0.14, 0.44, 0.44, 0.44, 0.42),
        (-0.20, 0.18, 0.52, 0.40, 0.40, 0.46),
    ):
        add_prim("sphere", (ox * sc, oy * sc, oz * sc), (rx * sc, ry * sc, rz * sc), M_FIRE_VOL, parent=fire, smooth=True, verts=14)
    smokes = []
    for i in range(5):
        ph = i / 4.0
        sm = add_prim("sphere", (math.cos(i * 1.4) * 0.22 * ph * sc, math.sin(i * 1.4) * 0.22 * ph * sc, (0.68 + ph * 1.55) * sc),
                      ((0.52 + ph * 0.85) * sc, (0.52 + ph * 0.85) * sc, (0.48 + ph * 0.72) * sc),
                      M_SMOKE_VOL, parent=parent, smooth=True, verts=14)
        smokes.append(sm)
    ld = bpy.data.lights.new("BlastGlow", type="POINT")
    ld.energy = 680.0 * (sc ** 2)
    ld.color = (1.0, 0.42, 0.08)
    ld.shadow_soft_size = 0.45 * sc
    lo = bpy.data.objects.new("BlastGlow", ld)
    scene.collection.objects.link(lo)
    lo.parent = parent
    lo.location = (0, 0, 0.55 * sc)
    return fire, smokes, ld

def build_cinema_tunnel(parent, sc=1.0):
    """精雕石砌山洞隧道门洞（深灰花岗岩拱壁 + 翼墙护坡 + 顶檐压石 + 漆黑洞口）"""
    add_prim("cube", (0, -0.34 * sc, 0.32 * sc), (0.60 * sc, 0.22 * sc, 0.64 * sc), M_STONE_DARK, parent=parent)
    add_prim("cube", (0, 0.34 * sc, 0.32 * sc), (0.60 * sc, 0.22 * sc, 0.64 * sc), M_STONE_DARK, parent=parent)
    # 两侧斜翼护墙
    add_prim("cube", (0.12 * sc, -0.52 * sc, 0.20 * sc), (0.36 * sc, 0.18 * sc, 0.40 * sc), M_STONE_DARK, (0, 0, 0.35), parent=parent)
    add_prim("cube", (0.12 * sc, 0.52 * sc, 0.20 * sc), (0.36 * sc, 0.18 * sc, 0.40 * sc), M_STONE_DARK, (0, 0, -0.35), parent=parent)
    # 门楣压顶石 + 拱券饰条
    add_prim("cube", (0, 0, 0.66 * sc), (0.64 * sc, 0.96 * sc, 0.16 * sc), M_STONE, parent=parent)
    add_prim("cube", (0, 0, 0.77 * sc), (0.70 * sc, 1.04 * sc, 0.07 * sc), M_STONE_DARK, parent=parent)
    add_prim("cube", (0, 0, 0.28 * sc), (0.54 * sc, 0.48 * sc, 0.56 * sc), M_DARK, parent=parent)

def build_cinema_bridge(parent, sc=1.0):
    for dx in (-0.65, 0.65):
        add_prim("cube", (dx * sc, 0, -0.18 * sc), (0.28 * sc, 0.52 * sc, 0.46 * sc), M_STONE_DARK, parent=parent)
    add_prim("cube", (0, 0, 0.04 * sc), (1.65 * sc, 0.54 * sc, 0.07 * sc), M_STEEL, parent=parent)
    for sy in (-0.26, 0.26):
        add_prim("cube", (0, sy * sc, 0.44 * sc), (1.56 * sc, 0.035 * sc, 0.04 * sc), M_STEEL, parent=parent)
        for dx in (-0.64, -0.22, 0.22, 0.64):
            add_prim("cube", (dx * sc, sy * sc, 0.24 * sc), (0.04 * sc, 0.035 * sc, 0.40 * sc), M_STEEL, parent=parent)
        for idx, dx in enumerate((-0.43, 0.0, 0.43)):
            add_prim("cube", (dx * sc, sy * sc, 0.24 * sc), (0.03 * sc, 0.03 * sc, 0.52 * sc), M_STEEL, (0, 0.72 if idx % 2 == 0 else -0.72, 0), parent=parent)

def build_cinema_column(parent, camp_mat, count=12, sc=1.0):
    cols = 4 if count >= 12 else 3
    rows = math.ceil(count / cols)
    for i in range(count):
        r, c = divmod(i, cols)
        ox = (r - (rows - 1) * 0.5) * 0.28 * sc
        oy = (c - (cols - 1) * 0.5) * 0.24 * sc
        add_prim("cyl", (ox, oy, 0.16 * sc), (0.11 * sc, 0.11 * sc, 0.24 * sc), camp_mat, parent=parent, smooth=True)
        add_prim("sphere", (ox, oy, 0.34 * sc), (0.10 * sc, 0.10 * sc, 0.10 * sc), camp_mat, parent=parent, smooth=True)
    add_prim("cyl", ((rows * 0.16 + 0.12) * sc, 0, 0.34 * sc), (0.02 * sc, 0.02 * sc, 0.66 * sc), M_BRASS, parent=parent)
    add_prim("cube", ((rows * 0.16 + 0.12) * sc, 0.12 * sc, 0.58 * sc), (0.02 * sc, 0.24 * sc, 0.14 * sc), camp_mat, parent=parent)

# ── 6. 装配本段镜头全部 3D 实体 + 自动记录物理避让走廊 ────────────
rail_paths = {}
avoid_lines = []
avoid_points = []
actors_cfg = JOB.get("actors") or []

# 第一遍：先建所有 3D 铁轨（rail-build）记录路径供火车精准贴轨
for act in actors_cfg:
    if act.get("kind") != "rail-build":
        continue
    pts = resolve_path_3d(act["coords"], on_water=False, z_offset=0.05)
    rid = act.get("route") or act.get("id")
    sc = float(act.get("scale", 1.0))
    rail_paths[rid] = {"pts": pts, "scale": sc, "draw": act.get("draw", [0, DURATION])}
    avoid_lines.append((pts, 0.92 * sc))

    # 路基 + 密排木枕 + 双亮钢轨
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        d = b - a
        L = d.length
        if L < 1e-5:
            continue
        mid = (a + b) * 0.5
        yaw = math.atan2(d.y, d.x)
        pitch = -math.atan2(d.z, max(1e-5, math.hypot(d.x, d.y)))
        add_prim("cube", mid + Vector((0, 0, 0.015 * sc)), (L * 1.06, 0.50 * sc, 0.07 * sc), M_STONE_DARK, (0, pitch, yaw))
        # 每段放 2 根真实木枕
        for f in (0.25, 0.75):
            tp = a.lerp(b, f)
            add_prim("cube", tp + Vector((0, 0, 0.055 * sc)), (0.14 * sc, 0.44 * sc, 0.04 * sc), M_WOOD, (0, pitch, yaw))
        # 双金属钢轨（±0.145 * sc 精确对齐火车轮距 ±0.19 * sc 内缘）
        for side in (-0.155 * sc, 0.155 * sc):
            nx = -math.sin(yaw) * side
            ny = math.cos(yaw) * side
            add_prim("cube", mid + Vector((nx, ny, 0.092 * sc)), (L * 1.06, 0.036 * sc, 0.048 * sc), M_STEEL, (0, pitch, yaw))

    for frac in act.get("tunnels", []):
        tp, ty, _ = sample_path_3d(pts, frac)
        tr = bpy.data.objects.new(f"Tunnel_{act['id']}", None)
        scene.collection.objects.link(tr)
        tr.location = tp
        tr.rotation_euler = (0, 0, ty)
        build_cinema_tunnel(tr, sc * 1.15)
        avoid_points.append((tp.x, tp.y, 1.2 * sc))

    for frac in act.get("bridges", []):
        bp, by, _ = sample_path_3d(pts, frac)
        br = bpy.data.objects.new(f"Bridge_{act['id']}", None)
        scene.collection.objects.link(br)
        br.location = bp
        br.rotation_euler = (0, 0, by)
        build_cinema_bridge(br, sc * 1.1)
        avoid_points.append((bp.x, bp.y, 1.2 * sc))

# 第二遍：建动态与静态 3D 实体（逐帧关键帧动画）
focus_anchors = []

for act in actors_cfg:
    kind = act.get("kind")
    if kind == "rail-build":
        continue
    sc = float(act.get("scale", 1.0))
    col_mat = make_pbr(f"Col_{act.get('id')}", hex_to_rgb(act.get("color")), 0.42, 0.18) if act.get("color") else M_RED

    if kind == "train":
        rid = act.get("route")
        rp = rail_paths.get(rid)
        pts = rp["pts"] if rp else resolve_path_3d(act["coords"], on_water=False, z_offset=0.05)
        tsc = (rp["scale"] if rp else sc) * 0.95
        loco = bpy.data.objects.new(f"Train_{act['id']}", None)
        scene.collection.objects.link(loco)
        build_cinema_locomotive(loco, col_mat, tsc)
        cars = []
        for ci in range(int(act.get("cars", 2))):
            car = bpy.data.objects.new(f"Car_{act['id']}_{ci}", None)
            scene.collection.objects.link(car)
            build_cinema_carriage(car, M_WOOD if ci % 2 == 0 else M_BLUE, tsc)
            cars.append(car)

        mv = act.get("move", [0, DURATION])
        # 逐帧插值并独立铰接每节车厢，100% 紧贴钢轨顶面（z + 0.115 * tsc）
        path_len = max(0.5, sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)))
        for fr in range(1, TOTAL_FRAMES + 1):
            t_cur = (fr - 1) / float(FPS)
            mp = 1.0 if mv[1] <= mv[0] else max(0.0, min(1.0, (t_cur - mv[0]) / (mv[1] - mv[0])))
            p0, y0, pt0 = sample_path_3d(pts, mp)
            loco.location = p0 + Vector((0, 0, 0.115 * tsc))
            loco.rotation_euler = (0, pt0, y0)
            loco.keyframe_insert("location", frame=fr)
            loco.keyframe_insert("rotation_euler", frame=fr)
            for ci, car in enumerate(cars):
                lag = (1.12 + ci * 0.94) * tsc / path_len
                pc, yc, ptc = sample_path_3d(pts, max(0.0, mp - lag))
                car.location = pc + Vector((0, 0, 0.115 * tsc))
                car.rotation_euler = (0, ptc, yc)
                car.keyframe_insert("location", frame=fr)
                car.keyframe_insert("rotation_euler", frame=fr)
        mid_p, _, _ = sample_path_3d(pts, 0.5)
        focus_anchors.append(mid_p)

    elif kind in ("icebreaker", "warship", "ship"):
        pts = resolve_path_3d(act["coords"], on_water=True)
        avoid_lines.append((pts, 1.0 * sc))
        ship = bpy.data.objects.new(f"Ship_{act['id']}", None)
        scene.collection.objects.link(ship)
        hull_m = col_mat if act.get("color") else M_BLUE
        build_cinema_ship(ship, kind, hull_m, sc)
        mv = act.get("move", [0, DURATION])
        for fr in range(1, TOTAL_FRAMES + 1):
            t_cur = (fr - 1) / float(FPS)
            mp = 1.0 if mv[1] <= mv[0] else max(0.0, min(1.0, (t_cur - mv[0]) / (mv[1] - mv[0])))
            p0, y0, _ = sample_path_3d(pts, mp)
            bob = math.sin(t_cur * 2.4) * 0.025
            ship.location = p0 + Vector((0, 0, 0.02))
            ship.rotation_euler = (bob, 0.0, y0)
            ship.keyframe_insert("location", frame=fr)
            ship.keyframe_insert("rotation_euler", frame=fr)
        mid_p, _, _ = sample_path_3d(pts, 0.5)
        focus_anchors.append(mid_p)

    elif kind == "arc":
        # 3D 发光抛物线炮弹/进攻光弧
        p_from_xy = lnglat_to_xy(*act["from"])
        p_to_xy = lnglat_to_xy(*act["to"])
        p0 = Vector((p_from_xy[0], p_from_xy[1], max(water_z, sample_z(*p_from_xy)) + 0.35))
        p1 = Vector((p_to_xy[0], p_to_xy[1], max(water_z, sample_z(*p_to_xy)) + 0.35))
        arc_h = float(act.get("height", 2.2))
        arc_col = hex_to_rgb(act.get("color"), (1.0, 0.20, 0.02))
        arc_mat = make_pbr(f"Arc_{act['id']}", arc_col, 0.20, 0.0, arc_col, 10.0)
        curve_data = bpy.data.curves.new(f"ArcCurve_{act['id']}", type="CURVE")
        curve_data.dimensions = "3D"
        curve_data.bevel_depth = 0.026 * sc
        curve_data.bevel_resolution = 4
        spl = curve_data.splines.new("POLY")
        segs = 28
        spl.points.add(segs)
        for i in range(segs + 1):
            u = i / float(segs)
            pt = p0.lerp(p1, u)
            pt.z += math.sin(u * math.pi) * arc_h
            spl.points[i].co = (pt.x, pt.y, pt.z, 1.0)
        arc_obj = bpy.data.objects.new(f"Arc_{act['id']}", curve_data)
        scene.collection.objects.link(arc_obj)
        arc_obj.data.materials.append(arc_mat)
        # 动态绘制进度
        dw = act.get("draw", [0, DURATION])
        for fr in range(1, TOTAL_FRAMES + 1):
            t_cur = (fr - 1) / float(FPS)
            u = 1.0 if dw[1] <= dw[0] else max(0.01, min(1.0, (t_cur - dw[0]) / (dw[1] - dw[0])))
            curve_data.bevel_factor_end = u
            curve_data.keyframe_insert("bevel_factor_end", frame=fr)

    elif kind == "glb" and act.get("path") and os.path.exists(act["path"]):
        bpy.ops.import_scene.gltf(filepath=act["path"])
        imp = bpy.context.active_object
        x, y = lnglat_to_xy(*act["lngLat"])
        imp.location = (x, y, max(water_z, sample_z(x, y)))
        imp.scale = (sc, sc, sc)
        avoid_points.append((x, y, 1.2 * sc))

    else:
        # 静态地标/要塞/教堂/爆炸/兵阵
        x, y = lnglat_to_xy(*act["lngLat"])
        z = max(water_z + 0.02, sample_z(x, y))
        root_o = bpy.data.objects.new(f"{kind}_{act.get('id')}", None)
        scene.collection.objects.link(root_o)
        root_o.location = (x, y, z)
        root_o.rotation_euler = (0, 0, math.radians(float(act.get("bearing", 0))))
        if kind == "fort":
            build_cinema_fort(root_o, col_mat, sc)
        elif kind == "city-ru":
            build_cinema_city_ru(root_o, sc)
        elif kind == "explosion":
            fire, smokes, light_d = build_cinema_explosion(root_o, sc)
            for fr in range(1, TOTAL_FRAMES + 1):
                t_cur = (fr - 1) / float(FPS)
                pulse = 0.78 + 0.34 * abs(math.sin(t_cur * 3.8))
                fire.scale = (pulse, pulse, pulse)
                fire.keyframe_insert("scale", frame=fr)
                light_d.energy = 600.0 * (sc ** 2) * pulse
                light_d.keyframe_insert("energy", frame=fr)
        elif kind == "column":
            build_cinema_column(root_o, col_mat, int(act.get("count", 12)), sc)
        else:
            # 营地/城池兜底精模
            add_prim("cube", (0, 0, 0.18 * sc), (0.65 * sc, 0.65 * sc, 0.36 * sc), M_STONE, parent=root_o)
            add_prim("cone", (0, 0, 0.48 * sc), (0.78 * sc, 0.78 * sc, 0.32 * sc), col_mat, parent=root_o, verts=4)
        avoid_points.append((x, y, 1.25 * sc))
        focus_anchors.append(Vector((x, y, z)))

# ── 7. 漫山多色阶生态松林 + 岩石散播（100% 物理避让水面/铁轨/建筑）──
tree_count = int(JOB.get("treeCount", 1500))
if tree_count > 0:
    tree_meshes = []
    for idx_m, tcol in enumerate(MP["tree_cols"]):
        tm_mat = make_pbr(f"TreeFoliage_{idx_m}", tcol, 0.86)
        # 4 层错落针叶 + 树干（比单锥更有电影树冠层次）
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.025, depth=0.18, location=(0, 0, 0.09))
        parts = [bpy.context.active_object]
        parts[0].data.materials.append(M_WOOD)
        layers = [(0.16, 0.28, 0.24), (0.13, 0.26, 0.38), (0.10, 0.24, 0.51), (0.065, 0.20, 0.63)]
        for r1, h1, z1 in layers:
            bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=r1, depth=h1, location=(0, 0, z1))
            c = bpy.context.active_object
            c.rotation_euler = (0, 0, z1 * 3.1)
            c.data.materials.append(tm_mat)
            parts.append(c)
        for p_obj in parts:
            p_obj.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        joined = bpy.context.active_object
        tree_meshes.append(joined.data)
        bpy.data.objects.remove(joined)

    forest_col = bpy.data.collections.new("CinemaForest")
    scene.collection.children.link(forest_col)
    rng = random.Random(int(JOB.get("seed", 2026)))
    placed = 0
    snow_limit = z_low + z_span * min(0.92, MP["snow_bias"] + 0.08)
    for _ in range(tree_count * 4):
        if placed >= tree_count:
            break
        fx = rng.uniform(-HALF + 1.5, HALF - 1.5)
        fy = rng.uniform(-HALF + 1.5, HALF - 1.5)
        fz = sample_z(fx, fy)
        if fz < water_z + 0.10 or fz > snow_limit:
            continue
        # 物理避让所有铁轨/航道走廊与建筑包围半径
        hit = False
        for ax, ay, ar in avoid_points:
            if math.hypot(fx - ax, fy - ay) < ar:
                hit = True
                break
        if hit:
            continue
        for pts, rad in avoid_lines:
            for k in range(0, len(pts), 2):
                if math.hypot(fx - pts[k].x, fy - pts[k].y) < rad:
                    hit = True
                    break
            if hit:
                break
        if hit:
            continue
        ob = bpy.data.objects.new(f"Pine_{placed}", tree_meshes[placed % len(tree_meshes)])
        ob.location = (fx, fy, fz - 0.04)
        sc_t = rng.uniform(0.62, 1.35)
        ob.scale = (sc_t, sc_t, sc_t * rng.uniform(0.92, 1.28))
        ob.rotation_euler = (0, 0, rng.uniform(0, 6.283))
        forest_col.objects.link(ob)
        placed += 1
    print(f"[blender] scattered {placed} multi-tone cinema pine trees (0 collisions)", flush=True)

# ── 8. 电影级缓推运镜（带真实景深 DoF，严守防眩晕 <= 8° 旋转）────
cam_cfg = JOB.get("camera") or {}
cam_data = bpy.data.cameras.new("CinemaCam")
cam_data.lens = float(cam_cfg.get("lens", 35.0))
cam_data.clip_start = 0.1
cam_data.clip_end = 1200.0
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = float(cam_cfg.get("fstop", 4.5))
cam_obj = bpy.data.objects.new("CinemaCam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj

if cam_cfg.get("targetLngLat"):
    tx, ty = lnglat_to_xy(*cam_cfg["targetLngLat"])
    tgt0 = Vector((tx, ty, max(water_z, sample_z(tx, ty)) + float(cam_cfg.get("targetZ", 0.35))))
elif focus_anchors:
    tgt0 = sum(focus_anchors, Vector((0, 0, 0))) / len(focus_anchors)
else:
    tgt0 = Vector((0, 0, max(water_z, sample_z(0, 0)) + 0.5))

off0 = Vector(cam_cfg.get("offsetStart", [-6.2, -7.2, 3.8]))
off1 = Vector(cam_cfg.get("offsetEnd", [-5.2, -6.4, 3.3]))
tgt_shift = Vector(cam_cfg.get("targetShift", [0.8, 0.3, 0.0]))

for fr in range(1, TOTAL_FRAMES + 1):
    u = 0.0 if TOTAL_FRAMES <= 1 else (fr - 1) / float(TOTAL_FRAMES - 1)
    # smoothstep 缓入缓出
    k = u * u * (3.0 - 2.0 * u)
    cur_tgt = tgt0 + tgt_shift * k
    cur_loc = cur_tgt + off0.lerp(off1, k)
    # 保证相机绝不穿入地形内部
    ground_c = max(water_z, sample_z(cur_loc.x, cur_loc.y))
    if cur_loc.z < ground_c + 0.9:
        cur_loc.z = ground_c + 0.9
    cam_obj.location = cur_loc
    direction = cur_tgt - cur_loc
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_data.dof.focus_distance = max(1.0, direction.length)
    cam_obj.keyframe_insert("location", frame=fr)
    cam_obj.keyframe_insert("rotation_euler", frame=fr)
    cam_data.dof.keyframe_insert("focus_distance", frame=fr)

# ── 9. 输出单帧质检图或完整 PNG 帧序列 ───────────────────────────
scene.render.image_settings.file_format = "PNG"
if STILL_FRAME is not None:
    sf = max(1, min(TOTAL_FRAMES, int(STILL_FRAME)))
    scene.frame_set(sf)
    scene.render.filepath = JOB["outStill"]
    bpy.ops.render.render(write_still=True)
    print(f"[blender] still saved: {JOB['outStill']}", flush=True)
else:
    out_dir = JOB["framesDir"]
    os.makedirs(out_dir, exist_ok=True)
    scene.render.filepath = os.path.join(out_dir, "f_")
    bpy.ops.render.render(animation=True)
    print(f"[blender] animation rendered: {TOTAL_FRAMES} frames -> {out_dir}", flush=True)
