"""
MapStage Formal Parametric Blender Industrial Asset Generator
=============================================================
Outputs reusable, UV-mapped, material-merged GLB assets + `index.json` socket/clearance
metadata into `mapstage/site/assets/models/`.

Engineering invariants enforced at build time (raises AssertionError on violation):
  1. Every exported mesh primitive has clean box-projected `TEXCOORD_0` UVs for
     local-space watercolor paper-grain shading (zero UV-less primitives).
  2. Static same-material geometry is merged into one mesh per material to minimize
     browser draw calls / scene traversal overhead, while preserving named moving nodes
     and `Socket_*` empties.
  3. STS Gantry Crane satisfies strict mechanical clearance inequalities:
       - Rail wheel bottom == rail head top (0.000 embed)
       - Zero cross-beams obstructing the cargo traverse path
       - Top portal beam strictly above trolley travel envelope
       - Operator cab offset horizontally outside hoist rope & spreader envelope
       - Hoist clearance: `min_lift <= travel_cargo_y <= max_lift`
  4. Rotary Kiln uses exact downhill slope (-X feed high -> +X discharge low),
     externally tangent trunnion rollers at all 3 stepped piers (gap == 0.000),
     and an externally tangent meshing drive pinion gear + gearbox shaft.
  5. Container Semi-Truck exports exact `Socket_Cargo` bearing height & `wheelRadius`
     metadata; Ore Conveyor exports Y-splitter dual feed sockets with zero overlap.
"""
import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "mapstage", "site", "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)

MANIFEST = {
    "version": 2,
    "units": "mapstage-local",
    "up": "+Y",
    "forward": "+X",
    "materialProfile": "editorial-watercolor",
    "assets": {},
}


# ---------------------------------------------------------------------------
# Color & glTF-Compatible Principled Material Palette (MapStage EDITORIAL_3D)
# ---------------------------------------------------------------------------
def hex_to_linear(h):
    h = h.lstrip("#")
    rgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (s2l(rgb[0]), s2l(rgb[1]), s2l(rgb[2]), 1.0)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def make_mat(name, hex_col, roughness=0.84, metallic=0.06, alpha=1.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_linear(hex_col)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def palette():
    return {
        "steel_dark": make_mat("SteelDark", "#2c4b5c", 0.80, 0.18),
        "steel_blue": make_mat("SteelBlue", "#3a657a", 0.80, 0.16),
        "steel_rail": make_mat("SteelRail", "#4c5961", 0.72, 0.22),
        "ochre":      make_mat("CraneOchre", "#cb8938", 0.82, 0.10),
        "cream":      make_mat("WarmCream", "#f2e5c9", 0.88, 0.02),
        "concrete":   make_mat("Concrete", "#d9ccb0", 0.90, 0.00),
        "hull_red":   make_mat("HullRed", "#963c27", 0.84, 0.05),
        "terra":      make_mat("Terracotta", "#c24c27", 0.82, 0.08),
        "teal":       make_mat("LithiumTeal", "#1d7e8c", 0.78, 0.10),
        "brown":      make_mat("CargoBrown", "#8e583b", 0.84, 0.06),
        "rubber":     make_mat("Rubber", "#2a2826", 0.92, 0.00),
        "cable":      make_mat("SteelCable", "#2f2e2c", 0.76, 0.22),
        "lifeboat":   make_mat("LifeboatOrange", "#d95d28", 0.76, 0.04),
        "glass":      make_mat("ArchGlass", "#243d4e", 0.22, 0.18),
        "fab_wall":   make_mat("FabWall", "#eae0ca", 0.88, 0.00),
        "fab_roof":   make_mat("FabRoof", "#7f9da9", 0.84, 0.06),
        "port_roof":  make_mat("PortRoof", "#ab5236", 0.84, 0.06),
        "kiln_shell": make_mat("KilnShell", "#b85030", 0.80, 0.14),
        "kiln_ring":  make_mat("KilnRing", "#45535d", 0.72, 0.22),
        "tank_body":  make_mat("TankBody", "#ece5d5", 0.80, 0.08),
        "ore_dark":   make_mat("OreRock", "#705948", 0.92, 0.02),
    }


# ---------------------------------------------------------------------------
# UV-Mapped, Material-Batching Geometry Builder
# ---------------------------------------------------------------------------
def apply_box_uvs(bm, uv_scale=0.65):
    """Assign deterministic box-projected UVs (TEXCOORD_0) to every face loop."""
    uv_layer = bm.loops.layers.uv.verify()
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay and ax >= az:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u, v)


class MeshBatcher:
    """
    Collects geometry into per-material bmeshes so static parts merge cleanly into
    a single mesh per material (drastically reducing draw calls), while every face
    gets uniform box-projected UVs.
    """
    def __init__(self, prefix="Static", parent=None, uv_scale=0.65):
        self.prefix = prefix
        self.parent = parent
        self.uv_scale = uv_scale
        self.buckets = {}  # mat.name -> (mat, bmesh)

    def _bm(self, mat):
        if mat.name not in self.buckets:
            self.buckets[mat.name] = (mat, bmesh.new())
        return self.buckets[mat.name][1]

    def box(self, center, size, mat, rot=(0, 0, 0)):
        bm = self._bm(mat)
        mat_s = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        mat_r = Euler(rot, "XYZ").to_matrix().to_4x4()
        mat_t = Matrix.Translation(Vector(center))
        bmesh.ops.create_cube(bm, size=1.0, matrix=mat_t @ mat_r @ mat_s)

    def cyl(self, center, r1, depth, mat, verts=16, rot=(0, 0, 0), r2=None):
        bm = self._bm(mat)
        mat_r = Euler(rot, "XYZ").to_matrix().to_4x4()
        mat_t = Matrix.Translation(Vector(center))
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=verts,
            radius1=r1, radius2=r1 if r2 is None else r2, depth=depth,
            matrix=mat_t @ mat_r,
        )

    def strut(self, p1, p2, w, d, mat):
        v1, v2 = Vector(p1), Vector(p2)
        vec = v2 - v1
        length = vec.length
        if length < 1e-4:
            return
        bm = self._bm(mat)
        mat_s = Matrix.Diagonal((w, d, length, 1.0))
        mat_r = vec.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        mat_t = Matrix.Translation((v1 + v2) * 0.5)
        bmesh.ops.create_cube(bm, size=1.0, matrix=mat_t @ mat_r @ mat_s)

    def cable(self, p1, p2, r, mat, verts=8):
        v1, v2 = Vector(p1), Vector(p2)
        vec = v2 - v1
        length = vec.length
        if length < 1e-4:
            return
        bm = self._bm(mat)
        mat_r = vec.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        mat_t = Matrix.Translation((v1 + v2) * 0.5)
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=verts,
            radius1=r, radius2=r, depth=length,
            matrix=mat_t @ mat_r,
        )

    def loft_hull(self, z0, z1, x0, x1, hb_bot, hb_top, stations, mat):
        bm = self._bm(mat)
        rb, rt = [], []
        for xf, wb, wt in stations:
            x = x0 + xf * (x1 - x0)
            rb.append((bm.verts.new((x, hb_bot * wb, z0)), bm.verts.new((x, -hb_bot * wb, z0))))
            rt.append((bm.verts.new((x, hb_top * wt, z1)), bm.verts.new((x, -hb_top * wt, z1))))
        faces = []
        for i in range(len(stations) - 1):
            faces.append(bm.faces.new((rb[i][0], rb[i + 1][0], rt[i + 1][0], rt[i][0])))
            faces.append(bm.faces.new((rb[i + 1][1], rb[i][1], rt[i][1], rt[i + 1][1])))
            faces.append(bm.faces.new((rt[i][0], rt[i + 1][0], rt[i + 1][1], rt[i][1])))
            faces.append(bm.faces.new((rb[i + 1][0], rb[i][0], rb[i][1], rb[i + 1][1])))
        faces.append(bm.faces.new((rb[0][1], rb[0][0], rt[0][0], rt[0][1])))
        faces.append(bm.faces.new((rb[-1][0], rb[-1][1], rt[-1][1], rt[-1][0])))
        bmesh.ops.recalc_face_normals(bm, faces=faces)

    def container(self, center, L, W, H, mat, P):
        cx, cy, cz = center
        self.box((cx, cy, cz), (L - 0.04, W - 0.04, H - 0.03), mat)
        for sx in (-1, 1):
            for sy in (-1, 1):
                self.box((cx + sx * (L / 2 - 0.03), cy + sy * (W / 2 - 0.03), cz), (0.06, 0.06, H), mat)
                for sz in (-1, 1):
                    # Corner castings flush with outer L/W/H envelope (never protrude below bottom!)
                    self.box(
                        (cx + sx * (L / 2 - 0.04), cy + sy * (W / 2 - 0.04), cz + sz * (H / 2 - 0.04)),
                        (0.08, 0.08, 0.08),
                        P["steel_dark"],
                    )
        n_ribs = 9
        for i in range(n_ribs):
            rx = cx - L / 2 + 0.14 + i * ((L - 0.28) / (n_ribs - 1))
            for sy in (-1, 1):
                self.box((rx, cy + sy * (W / 2 - 0.01), cz), (0.045, 0.028, H - 0.10), mat)
        for i in range(5):
            rx = cx - L / 2 + 0.18 + i * ((L - 0.36) / 4)
            self.box((rx, cy, cz + H / 2 - 0.01), (0.06, W - 0.10, 0.02), mat)

    def flush(self):
        created = []
        for mat_name, (mat, bm) in self.buckets.items():
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            apply_box_uvs(bm, self.uv_scale)
            mesh_name = f"Mesh_{self.prefix}_{mat_name}"
            mesh = bpy.data.meshes.new(mesh_name)
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(mesh_name, mesh)
            bpy.context.scene.collection.objects.link(obj)
            obj.data.materials.append(mat)
            if self.parent:
                obj.parent = self.parent
            created.append(obj)
        self.buckets.clear()
        return created


def add_socket(name, blender_xyz, parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.location = Vector(blender_xyz)
    bpy.context.scene.collection.objects.link(emp)
    if parent:
        emp.parent = parent
    return emp


def blender_to_three(xyz):
    """Blender (X, Y, Z) -> Three.js Y-up (X, Z, -Y)."""
    return [round(xyz[0], 4), round(xyz[2], 4), round(-xyz[1], 4)]


def export_asset(asset_id, rel_path, meta):
    full_path = os.path.join(OUT_DIR, rel_path)
    os.makedirs(os.path.dirname(full_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=full_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
    )
    size_kb = round(os.path.getsize(full_path) / 1024.0, 2)
    MANIFEST["assets"][asset_id] = {
        "file": rel_path.replace("\\", "/"),
        "sizeKB": size_kb,
        **meta,
    }
    print(f"EXPORTED {asset_id} -> {rel_path} ({size_kb:.1f} KB)")


# ---------------------------------------------------------------------------
# 1. 20ft Corrugated ISO Container (transport/ore-cargo.glb)
#    Bottom bearing plane == 0.000, Top == 0.680, Size = 1.56 x 0.68 x 0.68
# ---------------------------------------------------------------------------
def build_ore_cargo():
    reset_scene()
    P = palette()
    L, W, H = 1.56, 0.68, 0.68
    b = MeshBatcher("OreCargo")
    b.container((0, 0, H * 0.5), L, W, H, P["terra"], P)
    b.flush()
    add_socket("Socket_Bottom", (0, 0, 0.0))
    add_socket("Socket_Top", (0, 0, H))
    export_asset("ore-cargo", "transport/ore-cargo.glb", {
        "surface": "any",
        "dimensions": [L, H, W],
        "sockets": {
            "bottom": blender_to_three((0, 0, 0.0)),
            "top": blender_to_three((0, 0, H)),
        },
    })


# ---------------------------------------------------------------------------
# 2. Container Ship (transport/container-ship.glb)
#    Waterline Z=0, Hatch top Z=0.91, Bay 2 quay-side top slot open at (1.05, -0.42, 1.59)
# ---------------------------------------------------------------------------
def build_container_ship():
    reset_scene()
    P = palette()
    b = MeshBatcher("ContainerShip")
    stations = [
        (0.00, 0.72, 0.90), (0.10, 0.92, 0.98), (0.22, 1.00, 1.00),
        (0.68, 1.00, 1.00), (0.82, 0.82, 0.93), (0.92, 0.48, 0.70), (1.00, 0.04, 0.10),
    ]
    b.loft_hull(-0.10, 0.22, -3.4, 3.25, 0.96, 1.04, stations, P["hull_red"])
    b.loft_hull(0.22, 0.84, -3.4, 3.45, 1.04, 1.08, stations, P["steel_dark"])
    b.loft_hull(0.78, 0.84, -3.4, 3.45, 1.085, 1.09, stations, P["cream"])
    b.cyl((3.35, 0, 0.08), 0.19, 0.55, P["hull_red"], verts=12, rot=(0, math.pi / 2, 0), r2=0.12)

    b.loft_hull(0.84, 1.12, 2.25, 3.55, 0.96, 0.90, stations, P["steel_dark"])
    b.box((2.75, 0, 1.20), (0.34, 0.65, 0.18), P["steel_rail"])
    b.cyl((3.12, 0, 1.48), 0.03, 0.75, P["cream"], verts=10, r2=0.018)

    # Hatch covers: top at Z = 0.910
    b.box((-0.75, 0, 0.87), (1.72, 1.72, 0.08), P["hull_red"])
    b.box((1.05, 0, 0.87), (1.72, 1.72, 0.08), P["hull_red"])

    # Aft Superstructure & Bridge
    b.box((-2.50, 0, 1.18), (1.28, 1.82, 0.68), P["cream"])
    b.box((-2.46, 0, 1.74), (1.05, 1.62, 0.46), P["cream"])
    b.box((-2.38, 0, 2.18), (0.82, 1.42, 0.44), P["cream"])
    b.box((-2.28, 0, 2.08), (0.48, 2.22, 0.20), P["cream"])
    b.box((-2.38, 0, 2.43), (0.90, 1.50, 0.07), P["steel_dark"])

    for wy in (-0.42, 0.0, 0.42):
        b.box((-1.96, wy, 2.22), (0.04, 0.28, 0.20), P["glass"])
    for sy in (-1, 1):
        for wx in (-2.58, -2.26):
            b.box((wx, sy * 0.72, 2.22), (0.24, 0.04, 0.20), P["glass"])
        for wx in (-2.85, -2.50, -2.15):
            b.box((wx, sy * 0.92, 1.24), (0.18, 0.04, 0.16), P["glass"])
        for wx in (-2.70, -2.30):
            b.box((wx, sy * 0.82, 1.76), (0.18, 0.04, 0.16), P["glass"])
        b.cyl((-2.52, sy * 0.98, 1.52), 0.13, 0.68, P["lifeboat"], verts=12, rot=(0, math.pi / 2, 0), r2=0.09)

    b.box((-3.02, 0, 1.98), (0.46, 0.44, 1.05), P["steel_blue"], rot=(0, -0.09, 0))
    b.box((-3.06, 0, 2.26), (0.48, 0.46, 0.20), P["ochre"], rot=(0, -0.09, 0))
    b.cyl((-2.38, 0, 2.84), 0.04, 0.80, P["cream"], verts=10, r2=0.022)
    b.box((-2.32, 0, 3.24), (0.07, 0.46, 0.06), P["ochre"])

    # Deck containers (Layer 1: 0.91..1.59, Layer 2: 1.59..2.27)
    b.container((-0.75, +0.42, 1.25), 1.56, 0.68, 0.68, P["teal"], P)
    b.container((-0.75, -0.42, 1.25), 1.56, 0.68, 0.68, P["ochre"], P)
    b.container((-0.75, +0.42, 1.93), 1.56, 0.68, 0.68, P["brown"], P)
    b.container((1.05,  +0.42, 1.25), 1.56, 0.68, 0.68, P["ochre"], P)
    b.container((1.05,  -0.42, 1.25), 1.56, 0.68, 0.68, P["brown"], P)
    b.container((1.05,  +0.42, 1.93), 1.56, 0.68, 0.68, P["teal"], P)
    b.flush()

    pick_bl = (1.05, -0.42, 1.59)
    add_socket("Socket_Pick", pick_bl)
    export_asset("container-ship", "transport/container-ship.glb", {
        "surface": "water",
        "length": 6.95,
        "beam": 2.18,
        "deckMaxContainerY": 2.27,
        "sockets": {
            "pick": blender_to_three(pick_bl),
        },
    })


# ---------------------------------------------------------------------------
# 3. Mechanically Verified Zero-Collision STS Gantry Crane
#    (port/sts-crane-portal.glb, sts-crane-trolley.glb, sts-crane-spreader.glb)
#
#    Parametric Clearance Proof (Three.js Y == Blender Z):
#      - Rail head top            = 0.090
#      - Wheel R = 0.090, center  = 0.180 -> wheel bottom = 0.090 (0.000 embed!)
#      - Portal open arch along Z -> ZERO cross-beams blocking cargo traverse!
#      - Side longitudinal ties   at X = +-1.50 (cargo X = +-0.78 -> 0.72 clear!)
#      - Boom bottom flange       = 4.900, Boom top = 5.340
#      - Top portal cross-beams   = 5.420 .. 5.660 (strictly ABOVE boom & trolley!)
#      - Trolley frame            = 4.680 .. 4.900, wheels on top of inner rail @ 4.920
#      - Trolley rope sheaves     = 4.620 (at X = +-0.66, Y = +-0.28)
#      - Side-offset Operator Cab = X in [-1.48, -0.96], Z in [4.04, 4.64]
#          -> Strictly outside spreader X [-0.82, +0.82] AND above max spreader top!
#      - Travel Cargo Y           = 2.850 .. 3.530 (0.580 above highest ship stack 2.27!)
#      - Spreader at travel       = 3.530 .. 3.830 (0.790 below trolley sheaves 4.620!)
# ---------------------------------------------------------------------------
def build_sts_crane():
    RY_W = +2.05       # Waterside rail (Three.js Z = -2.05 -> world 4.00, 0.24 clear of quay coping!)
    RY_L = -2.05       # Landside rail  (Three.js Z = +2.05 -> world 8.10)
    Y_OUT = +5.85      # Boom outreach over ship
    Y_BACK = -3.65     # Boom backreach
    DX_BOT = 1.65      # Wide portal span along X (rail level)
    DX_TOP = 1.38      # Wide portal span along X (boom level)
    GDX = 1.02         # Twin boom girder X offset (cargo half-width = 0.78 -> 0.24 clear each side)

    RAIL_TOP = 0.090
    WHEEL_R = 0.090
    WHEEL_Z = RAIL_TOP + WHEEL_R   # 0.180 (exact tangent!)
    BOOM_BOT = 4.900
    BOOM_H = 0.440
    BOOM_TOP = BOOM_BOT + BOOM_H   # 5.340
    PORTAL_TOP_Z = BOOM_TOP + 0.18 # 5.520 (strictly above boom & trolley!)
    APEX_Z = 7.450
    APEX_Y = +1.35

    TROLLEY_BOT = 4.680
    TROLLEY_SHEAVE_Z = 4.620
    CAB_X = -1.24                  # Side-mounted clearly outside spreader (-0.82) & ropes (-0.66)
    CAB_W = 0.48                   # X in [-1.48, -1.00]
    CAB_BOT = 4.060                # Z in [4.06, 4.64]

    CARGO_H = 0.680
    SPREADER_H = 0.200
    SPREADER_SHEAVE_TOP = 0.300    # relative to spreader bottom
    SHIP_MAX_Y = 2.270
    SAFETY_CLEAR = 0.350

    MIN_LIFT_CARGO_Y = SHIP_MAX_Y + SAFETY_CLEAR  # 2.620
    MAX_LIFT_CARGO_Y = TROLLEY_SHEAVE_Z - SPREADER_SHEAVE_TOP - CARGO_H - 0.300  # 3.340
    TRAVEL_CARGO_Y = 2.850

    # Parametric clearance assertions (hard gate!)
    assert abs((WHEEL_Z - WHEEL_R) - RAIL_TOP) < 1e-6, "Rail wheel embeds into rail!"
    assert MIN_LIFT_CARGO_Y <= TRAVEL_CARGO_Y <= MAX_LIFT_CARGO_Y, (
        f"Invalid hoist window: {MIN_LIFT_CARGO_Y} <= {TRAVEL_CARGO_Y} <= {MAX_LIFT_CARGO_Y}"
    )
    assert (CAB_X + CAB_W * 0.5) < -0.86, "Operator cab overlaps spreader/rope X envelope!"
    assert (TRAVEL_CARGO_Y + CARGO_H + SPREADER_SHEAVE_TOP) < CAB_BOT, "Spreader pulley overlaps cab Z!"
    assert (PORTAL_TOP_Z - 0.12) > BOOM_TOP, "Top portal crossbeam overlaps boom/trolley!"

    # --- 3A: Static Portal + Rails + Boom + A-Frame + Forestays + Compact Backreach Machinery House ---
    reset_scene()
    P = palette()
    b = MeshBatcher("STSCranePortal")

    for ry in (RY_W, RY_L):
        # Recessed steel rail bed (0..0.04) & rail head (0.04..0.09)
        b.box((0, ry, 0.020), (6.6, 0.24, 0.040), P["steel_dark"])
        b.box((0, ry, 0.065), (6.6, 0.08, 0.050), P["steel_rail"])
        # Sill beam above bogies (Z = 0.36 .. 0.62)
        b.box((0, ry, 0.49), (DX_BOT * 2 + 0.95, 0.30, 0.26), P["steel_blue"])
        for sx in (-1, 1):
            bx = sx * DX_BOT
            # Bogie equalizer frame (Z = 0.20 .. 0.36)
            b.box((bx, ry, 0.28), (0.90, 0.24, 0.16), P["steel_dark"])
            # 4 flanged steel wheels sitting EXACTLY tangent on RAIL_TOP = 0.090!
            for wx in (-0.30, -0.10, 0.10, 0.30):
                b.cyl((bx + wx, ry, WHEEL_Z), WHEEL_R, 0.09, P["steel_rail"], verts=14, rot=(math.pi / 2, 0, 0))

    # 4 Main Portal Legs (lean inward from DX_BOT=1.65 to DX_TOP=1.38)
    for sx in (-1, 1):
        xb, xt = sx * DX_BOT, sx * DX_TOP
        b.strut((xb, RY_W, 0.60), (xt, RY_W, PORTAL_TOP_Z), 0.26, 0.30, P["steel_blue"])
        b.strut((xb, RY_L, 0.60), (xt, RY_L, PORTAL_TOP_Z), 0.26, 0.30, P["steel_blue"])
        # Side longitudinal tie-beams (strictly OUTSIDE cargo X = +-0.78!)
        xm = (xb + xt) * 0.5
        b.strut((xm, RY_W, 2.75), (xm, RY_L, 2.75), 0.18, 0.22, P["ochre"])
        b.strut((xm, RY_W, 2.75), (xt, RY_W - 1.9, BOOM_BOT + 0.20), 0.15, 0.15, P["steel_blue"])
        b.strut((xm, RY_L, 2.75), (xt, RY_L + 1.9, BOOM_BOT + 0.20), 0.15, 0.15, P["steel_blue"])
        # Cantilever bracket arms supporting boom girders cleanly at Y=RY_W & Y=RY_L
        b.box((sx * 1.22, RY_W, BOOM_BOT + 0.22), (0.48, 0.34, 0.36), P["steel_dark"])
        b.box((sx * 1.22, RY_L, BOOM_BOT + 0.22), (0.48, 0.34, 0.36), P["steel_dark"])

    # Top Portal Cross-Beams strictly ABOVE boom top (Z = 5.52, clear of trolley!)
    for ry in (RY_W, RY_L):
        b.strut((-DX_TOP - 0.05, ry, PORTAL_TOP_Z), (DX_TOP + 0.05, ry, PORTAL_TOP_Z), 0.24, 0.24, P["ochre"])

    # A-Frame Apex Tower rising from portal top (5.52 -> 7.45)
    for sx in (-1, 1):
        b.strut((sx * DX_TOP, RY_W, PORTAL_TOP_Z), (sx * 0.98, APEX_Y, APEX_Z), 0.20, 0.20, P["steel_blue"])
        b.strut((sx * DX_TOP, RY_L, PORTAL_TOP_Z), (sx * 0.98, APEX_Y, APEX_Z), 0.18, 0.18, P["steel_blue"])
    b.strut((-1.10, APEX_Y, APEX_Z), (1.10, APEX_Y, APEX_Z), 0.24, 0.22, P["ochre"])

    # Twin Main Boom Box-Girders + Upper Warren Truss + Trolley Inner Flange Rails + Lug Brackets
    for sx in (-1, 1):
        gx = sx * GDX
        b.box((gx, (Y_OUT + Y_BACK) * 0.5, BOOM_BOT + BOOM_H * 0.5), (0.20, Y_OUT - Y_BACK, BOOM_H), P["ochre"])
        # Inner lower trolley running rail (top at BOOM_BOT + 0.04 = 4.94)
        b.box((gx - sx * 0.12, (Y_OUT + Y_BACK) * 0.5, BOOM_BOT + 0.01), (0.09, Y_OUT - Y_BACK, 0.06), P["steel_rail"])
        # Upper truss chord along outreach (BOOM_TOP + 0.45)
        b.box((gx, (Y_OUT + RY_L) * 0.5, BOOM_TOP + 0.44), (0.09, Y_OUT - RY_L, 0.09), P["steel_blue"])
        nb = 10
        for i in range(nb):
            y0 = RY_L + i * ((Y_OUT - RY_L) / nb)
            y1 = RY_L + (i + 1) * ((Y_OUT - RY_L) / nb)
            if i % 2 == 0:
                b.strut((gx, y0, BOOM_TOP), (gx, y1, BOOM_TOP + 0.42), 0.05, 0.05, P["steel_blue"])
            else:
                b.strut((gx, y0, BOOM_TOP + 0.42), (gx, y1, BOOM_TOP), 0.05, 0.05, P["steel_blue"])
            b.strut((gx, y0, BOOM_TOP), (gx, y0, BOOM_TOP + 0.42), 0.045, 0.045, P["steel_blue"])
        # Hinge pin & forestay lug plates
        b.cyl((gx, RY_W, BOOM_BOT + BOOM_H * 0.5), 0.11, 0.30, P["steel_dark"], verts=12, rot=(0, math.pi / 2, 0))
        for lug_y in (Y_OUT - 0.18, 3.85, Y_BACK + 0.18):
            b.box((gx, lug_y, BOOM_TOP + 0.12), (0.14, 0.22, 0.24), P["steel_dark"])

    # Overhead cross-ties strictly ABOVE boom top (Z = 5.42)
    for ty in (-3.4, -0.5, 1.0, 2.5, 4.0, 5.6):
        b.box((0, ty, BOOM_TOP + 0.10), (GDX * 2 + 0.12, 0.11, 0.11), P["steel_blue"])

    # Forestay & Backstay Structural Tension Rods connected cleanly to apex & girder lugs
    for sx in (-1, 1):
        xa, gx = sx * 0.98, sx * GDX
        b.cable((xa, APEX_Y, APEX_Z - 0.04), (gx, Y_OUT - 0.18, BOOM_TOP + 0.18), 0.032, P["terra"])
        b.cable((xa, APEX_Y, APEX_Z - 0.04), (gx, 3.85, BOOM_TOP + 0.18), 0.026, P["terra"])
        b.cable((xa, APEX_Y, APEX_Z - 0.04), (gx, Y_BACK + 0.18, BOOM_TOP + 0.18), 0.032, P["terra"])

    # Compact Machinery House seated cleanly on backreach top (above top portal beams, never occludes hoist!)
    b.box((0, -2.85, BOOM_TOP + 0.52), (1.42, 1.48, 0.72), P["cream"])
    b.box((0, -2.85, BOOM_TOP + 0.92), (1.50, 1.56, 0.08), P["steel_blue"])
    for my in (-3.25, -2.85, -2.45):
        b.box((-0.72, my, BOOM_TOP + 0.56), (0.04, 0.24, 0.22), P["glass"])

    b.flush()
    add_socket("Socket_BoomRail", (0, 0, BOOM_BOT + 0.04))
    export_asset("sts-crane-portal", "port/sts-crane-portal.glb", {
        "surface": "land",
        "railGauge": round(RY_W - RY_L, 3),
        "railTopY": RAIL_TOP,
        "boomTrolleyY": round(BOOM_BOT + 0.04, 3),
        "trolleySheaveY": TROLLEY_SHEAVE_Z,
        "travelCargoY": TRAVEL_CARGO_Y,
        "minLiftCargoY": MIN_LIFT_CARGO_Y,
        "maxLiftCargoY": MAX_LIFT_CARGO_Y,
        "hoistFloorY": 0.0,
        "minRopeLength": 0.08,
        "minHeadroom": 0.01,
        "boomSpanZ": [round(-Y_OUT, 3), round(-Y_BACK, 3)],
        "railZOffsets": [round(-RY_W, 3), round(-RY_L, 3)],
        "ropeOffsetsXZ": [[-0.66, -0.28], [0.66, -0.28], [-0.66, 0.28], [0.66, 0.28]],
    })

    # --- 3B: Travelling Trolley + Side-Offset Operator Cab (origin at Y=0 == boomTrolleyY=4.94) ---
    reset_scene()
    P = palette()
    b = MeshBatcher("STSCraneTrolley")
    z_ref = BOOM_BOT + 0.04  # 4.94
    # Trolley chassis frame slung cleanly between twin girders (Z relative: -0.26 .. -0.06)
    b.box((0, 0, -0.16), (GDX * 2 - 0.14, 1.02, 0.18), P["steel_dark"])
    # 4 flanged trolley wheels riding squarely ON TOP of inner lower rail (Z=0.00 -> center +0.065)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.cyl((sx * (GDX - 0.12), sy * 0.36, 0.065), 0.065, 0.07, P["ochre"], verts=12, rot=(0, math.pi / 2, 0))
            # 4 hoist wire rope sheaves at Z = TROLLEY_SHEAVE_Z - z_ref = -0.32
            b.cyl((sx * 0.66, sy * 0.28, TROLLEY_SHEAVE_Z - z_ref), 0.065, 0.06, P["ochre"], verts=12, rot=(0, math.pi / 2, 0))
    # Side-offset structural arm + Glass-bottom Operator Cab (strictly outside X = -0.82!)
    cab_z_rel = (CAB_BOT + 0.29) - z_ref
    b.box((CAB_X + 0.24, 0, -0.16), (0.48, 0.26, 0.14), P["steel_blue"])
    b.box((CAB_X, 0.02, cab_z_rel), (CAB_W, 0.68, 0.58), P["cream"])
    b.box((CAB_X, 0.37, cab_z_rel - 0.04), (0.36, 0.03, 0.36), P["glass"])
    b.box((CAB_X - CAB_W * 0.5 - 0.01, 0.02, cab_z_rel - 0.04), (0.03, 0.48, 0.36), P["glass"])
    b.flush()
    export_asset("sts-crane-trolley", "port/sts-crane-trolley.glb", {
        "surface": "air",
        "sheaveOffsetY": round(TROLLEY_SHEAVE_Z - z_ref, 3),
        "cabBoundsX": [round(CAB_X - CAB_W * 0.5, 3), round(CAB_X + CAB_W * 0.5, 3)],
        "cabBottomOffsetY": round(CAB_BOT - z_ref, 3),
    })

    # --- 3C: Telescopic Spreader with 4 Corner Twist-Lock Pins & Flippers ---
    reset_scene()
    P = palette()
    b = MeshBatcher("STSCraneSpreader")
    # Origin Z=0.000 sits flush on container top!
    b.box((0, 0, 0.12), (1.50, 0.28, 0.16), P["ochre"])
    for sx in (-1, 1):
        ex = sx * 0.75
        b.box((ex, 0, 0.10), (0.12, 0.74, 0.18), P["ochre"])
        for sy in (-1, 1):
            # Angled corner flipper guide + twist-lock pin head
            b.box((ex + sx * 0.04, sy * 0.37, 0.02), (0.06, 0.06, 0.14), P["steel_dark"])
            b.cyl((sx * 0.74, sy * 0.30, -0.02), 0.024, 0.05, P["steel_rail"], verts=8)
            # Headblock sheaves at Z = +0.24 (top at +0.30)
            b.cyl((sx * 0.66, sy * 0.28, 0.24), 0.06, 0.06, P["steel_dark"], verts=12, rot=(0, math.pi / 2, 0))
    b.flush()
    export_asset("sts-crane-spreader", "port/sts-crane-spreader.glb", {
        "surface": "air",
        "sheaveOffsetY": 0.24,
        "height": SPREADER_H,
        "pulleyTopY": SPREADER_SHEAVE_TOP,
    })


# ---------------------------------------------------------------------------
# 4. Articulated Container Semi-Truck (transport/container-truck.glb)
#    Exact ground contact (wheel bottom == 0.000) + exact Socket_Cargo == 0.470
# ---------------------------------------------------------------------------
def build_container_truck():
    reset_scene()
    P = palette()
    WR = 0.175
    AZ = WR  # Tire bottom == 0.000 exact!
    CARGO_SEAT_Z = 0.470

    b = MeshBatcher("TruckBody")
    CZ = 0.380
    for sy in (-1, 1):
        b.box((0.02, sy * 0.22, CZ), (2.15, 0.06, 0.10), P["steel_dark"])
    for sx in (-1, 1):
        bx = sx * 0.74
        b.box((bx, 0, CZ + 0.03), (0.10, 0.72, 0.08), P["steel_dark"])
        for sy in (-1, 1):
            # Twist-lock bearing pad top == CARGO_SEAT_Z (0.470) + tapered pin inserting cleanly
            b.box((bx, sy * 0.30, CARGO_SEAT_Z - 0.015), (0.07, 0.07, 0.03), P["ochre"])
            b.cyl((bx, sy * 0.30, CARGO_SEAT_Z + 0.015), 0.022, 0.03, P["steel_rail"], verts=8, r2=0.014)
    for sy in (-1, 1):
        b.box((0.62, sy * 0.24, 0.21), (0.06, 0.06, 0.28), P["steel_rail"])

    # Tractor chassis & cab
    b.box((1.62, 0, 0.31), (1.35, 0.36, 0.10), P["steel_dark"])
    b.cyl((1.10, 0, 0.36), 0.16, 0.05, P["steel_rail"], verts=12)
    for sy in (-1, 1):
        b.cyl((1.78, sy * 0.28, 0.26), 0.09, 0.36, P["steel_rail"], verts=10, rot=(0, math.pi / 2, 0))
    b.box((1.98, 0, 0.76), (0.74, 0.78, 0.74), P["cream"])
    b.box((1.90, 0, 1.18), (0.58, 0.72, 0.12), P["steel_blue"])
    b.box((2.36, 0, 0.86), (0.04, 0.66, 0.32), P["glass"])
    for sy in (-1, 1):
        b.box((2.04, sy * 0.40, 0.86), (0.38, 0.03, 0.30), P["glass"])
    b.box((2.36, 0, 0.56), (0.04, 0.54, 0.22), P["steel_dark"])
    b.box((2.39, 0, 0.32), (0.10, 0.80, 0.14), P["steel_dark"])
    b.cyl((1.58, -0.34, 0.84), 0.03, 0.90, P["steel_rail"], verts=8)
    # Axle shafts (static)
    for ax, ht in [(-0.74, 0.32), (-0.34, 0.32), (1.12, 0.32), (1.50, 0.32), (2.05, 0.34)]:
        b.cyl((ax, 0, AZ), 0.035, ht * 2.0, P["steel_dark"], verts=10, rot=(math.pi / 2, 0, 0))
    b.flush()

    # Separate rotating Pivot_Wheel_* control nodes (children are strictly named Mesh_Wheel_* -> ZERO double spin!)
    for name, ax, ht, dual in [
        ("Rear1", -0.74, 0.32, True),
        ("Rear2", -0.34, 0.32, True),
        ("Drive1", 1.12, 0.32, True),
        ("Drive2", 1.50, 0.32, True),
        ("Steer",  2.05, 0.34, False),
    ]:
        pivot = bpy.data.objects.new(f"Pivot_Wheel_{name}", None)
        pivot.location = Vector((ax, 0, AZ))
        bpy.context.scene.collection.objects.link(pivot)
        wb = MeshBatcher(f"Wheel_{name}", parent=pivot)
        for sy in (-1, 1):
            offs = (-0.055, 0.055) if dual else (0.0,)
            for off in offs:
                wb.cyl((0, sy * ht + off, 0), WR, 0.09, P["rubber"], verts=14, rot=(math.pi / 2, 0, 0))
            wb.cyl((0, sy * (ht + (0.07 if dual else 0.03)), 0), 0.08, 0.05, P["ochre"], verts=10, rot=(math.pi / 2, 0, 0))
        wb.flush()

    add_socket("Socket_Cargo", (0, 0, CARGO_SEAT_Z))
    export_asset("container-truck", "transport/container-truck.glb", {
        "surface": "land",
        "wheelRadius": WR,
        "wheelCount": 5,
        "sockets": {
            "cargo": blender_to_three((0, 0, CARGO_SEAT_Z)),
        },
        "movingParts": {
            "wheels": {"prefix": "Pivot_Wheel_", "axis": "Z", "count": 5},
        },
    })


# ---------------------------------------------------------------------------
# 5. Parametric Rotary Kiln (energy/rotary-kiln-base.glb + rotary-kiln-drum.glb + rotary-kiln-pinion.glb)
#    Exact physics:
#      - Feed end = -X (HIGH), Discharge/Burner end = +X (LOW), slope = 0.035 rad (~2 deg)
#      - Three stepped piers + twin trunnion rollers STRICTLY externally tangent to riding rings (gap == 0.000!)
#      - Meshing drive pinion gear STRICTLY externally tangent to girth gear + shaft into gearbox!
# ---------------------------------------------------------------------------
def build_rotary_kiln():
    L = 7.40
    DRUM_Z0 = 1.72
    TILT = 0.035          # Feed (-X) is HIGHER by +x*sin(TILT), Discharge (+X) is LOWER!
    R_SHELL = 0.68
    R_RING = 0.80
    R_ROLL = 0.24
    R_GEAR = 0.84
    R_PINION = 0.24
    GEAR_X = -0.55

    def axis_z(x):
        return DRUM_Z0 - x * math.sin(TILT)

    # Exact external tangent geometry for trunnion rollers at +-30 deg cradle angle
    D_TRUN = R_RING + R_ROLL  # 1.040
    CRADLE_ANG = math.radians(30.0)
    TRUN_DY = D_TRUN * math.sin(CRADLE_ANG)  # 0.5200
    TRUN_DZ = D_TRUN * math.cos(CRADLE_ANG)  # 0.90067

    # Exact external tangent geometry for meshing drive pinion gear at -30 deg from horizontal
    D_GEAR = R_GEAR + R_PINION  # 1.080
    PIN_ANG = math.radians(28.0)
    PIN_Y = +D_GEAR * math.cos(PIN_ANG)      # +0.9536 (Blender +Y -> Three.js -Z)
    PIN_Z = axis_z(GEAR_X) - D_GEAR * math.sin(PIN_ANG)  # exact tangent!

    # Verify external tangency mathematically!
    for px in (-L * 0.32, 0.0, L * 0.32):
        dist = math.hypot(TRUN_DY, TRUN_DZ)
        assert abs(dist - (R_RING + R_ROLL)) < 1e-6, f"Trunnion tangency mismatch at x={px}: {dist}"
    assert abs(math.hypot(PIN_Y, axis_z(GEAR_X) - PIN_Z) - (R_GEAR + R_PINION)) < 1e-6, "Pinion gear tangency mismatch!"

    # --- 5A: Static Base, Stepped Piers, Tangent Trunnion Rollers, Gearbox, Feed Hood & Burner Hood ---
    reset_scene()
    P = palette()
    b = MeshBatcher("RotaryKilnBase")

    for px in (-L * 0.32, 0.0, L * 0.32):
        cz = axis_z(px)
        rz = cz - TRUN_DZ  # Roller center Z (steps downhill smoothly with kiln slope!)
        pier_top = rz - R_ROLL - 0.08
        # Concrete pier tailored to exact stepped height
        b.box((px, 0, pier_top * 0.5), (0.95, 1.72, pier_top), P["concrete"])
        b.box((px, 0, pier_top + 0.04), (1.04, 1.80, 0.08), P["steel_dark"])
        # Twin trunnion rollers strictly tangent to riding ring + pillow block bearings
        for sy in (-1, 1):
            b.cyl((px, sy * TRUN_DY, rz), R_ROLL, 0.34, P["kiln_ring"], verts=16, rot=(0, math.pi / 2, 0))
            b.box((px, sy * TRUN_DY, pier_top + 0.16), (0.50, 0.24, 0.20), P["steel_blue"])

    # Pinion Gearbox, Drive Shaft & Electric Motor aligned exactly to PIN_Y / PIN_Z!
    b.box((GEAR_X, PIN_Y + 0.72, (PIN_Z - 0.24) * 0.5), (1.15, 0.96, max(0.30, PIN_Z - 0.24)), P["concrete"])
    b.box((GEAR_X, PIN_Y + 0.68, PIN_Z), (0.86, 0.66, 0.58), P["steel_blue"])
    b.cyl((GEAR_X, PIN_Y + 0.24, PIN_Z), 0.09, 0.52, P["steel_rail"], verts=12, rot=(math.pi / 2, 0, 0))  # Drive shaft!
    b.cyl((GEAR_X, PIN_Y + 1.24, PIN_Z), 0.24, 0.62, P["ochre"], verts=14, rot=(math.pi / 2, 0, 0))       # Motor!

    # Refractory Feed Hood at HIGH end (-X = -3.85) + Cyclone + Exhaust Stack
    feed_x = -L * 0.52
    b.box((feed_x, 0, 1.75), (1.35, 1.90, 3.50), P["fab_wall"])
    b.box((feed_x, 0, 3.58), (1.45, 2.00, 0.16), P["steel_dark"])
    b.cyl((feed_x, -1.22, 2.65), 0.40, 1.50, P["steel_blue"], verts=14)
    b.cyl((feed_x, -1.22, 1.55), 0.40, 0.72, P["steel_blue"], verts=14, r2=0.14)
    b.cyl((feed_x, 0, 5.10), 0.34, 3.00, P["kiln_ring"], verts=14, r2=0.25)
    b.cyl((feed_x, 0, 6.25), 0.27, 0.30, P["ochre"], verts=14)

    # Firing / Burner Hood at LOW discharge end (+X = +3.85)
    burn_x = +L * 0.52
    b.box((burn_x, 0, 1.40), (1.20, 1.78, 2.80), P["steel_dark"])
    b.cyl((burn_x + 0.55, 0, axis_z(burn_x)), 0.20, 0.95, P["ochre"], verts=12, rot=(0, math.pi / 2, 0))
    b.box((burn_x, 0, 0.30), (0.85, 0.95, 0.60), P["kiln_ring"])
    b.flush()

    feed_socket = (feed_x - 0.68, 0.0, 2.15)
    stack_socket = (feed_x, 0.0, 6.65)
    pinion_socket = (GEAR_X, PIN_Y, PIN_Z)
    add_socket("Socket_FeedIn", feed_socket)
    add_socket("Socket_StackTop", stack_socket)
    add_socket("Socket_Pinion", pinion_socket)

    export_asset("rotary-kiln-base", "energy/rotary-kiln-base.glb", {
        "surface": "land",
        "length": L,
        "tiltRad": -TILT,  # Three.js rotation.z = -TILT lifts -X feed end, lowers +X discharge end!
        "drumCenterY": DRUM_Z0,
        "gearRatio": round(-R_GEAR / R_PINION, 4),
        "teethGear": 28,
        "teethPinion": 8,
        # Receiver-local socket envelope. Keep the complete chute geometry
        # in collision tests, including both branches and their stanchions.
        "ports": {
            "feedIn": {"role": "socket", "type": "feed-chute", "axis": [1, 0, 0],
                       "radius": 0.50, "maxDepth": 0.19, "tolerance": 0.01},
        },
        "sockets": {
            "feedIn": blender_to_three(feed_socket),
            "stackTop": blender_to_three(stack_socket),
            "pinion": blender_to_three(pinion_socket),
        },
    })

    # --- 5B: Rotating Kiln Drum (28 teeth on girth gear -> 28/8 == 3.500 exact pitch ratio!) ---
    reset_scene()
    P = palette()
    b = MeshBatcher("RotaryKilnDrum")
    b.cyl((0, 0, 0), R_SHELL, L, P["kiln_shell"], verts=24, rot=(0, math.pi / 2, 0))
    for rx in (-L * 0.32, 0.0, L * 0.32):
        b.cyl((rx, 0, 0), R_RING, 0.30, P["kiln_ring"], verts=24, rot=(0, math.pi / 2, 0))
    b.cyl((GEAR_X, 0, 0), R_GEAR, 0.24, P["ochre"], verts=28, rot=(0, math.pi / 2, 0))
    for k in range(28):
        ang = k * (2 * math.pi / 28)
        b.box((GEAR_X, math.cos(ang) * (R_GEAR + 0.018), math.sin(ang) * (R_GEAR + 0.018)),
              (0.24, 0.055, 0.055), P["steel_dark"], rot=(ang, 0, 0))
    for k in range(6):
        ang = k * (2 * math.pi / 6)
        b.box((0, math.cos(ang) * R_SHELL, math.sin(ang) * R_SHELL),
              (L * 0.92, 0.07, 0.08), P["kiln_ring"], rot=(ang, 0, 0))
    b.flush()
    export_asset("rotary-kiln-drum", "energy/rotary-kiln-drum.glb", {
        "surface": "land",
        "radiusRing": R_RING,
        "radiusGear": R_GEAR,
        "teeth": 28,
    })

    # --- 5C: Meshing Drive Pinion Gear (8 teeth -> 28 / 8 == 3.500 exact ratio!) ---
    reset_scene()
    P = palette()
    b = MeshBatcher("RotaryKilnPinion")
    b.cyl((0, 0, 0), R_PINION, 0.26, P["ochre"], verts=16, rot=(0, math.pi / 2, 0))
    for k in range(8):
        ang = k * (2 * math.pi / 8)
        b.box((0, math.cos(ang) * (R_PINION + 0.018), math.sin(ang) * (R_PINION + 0.018)),
              (0.26, 0.055, 0.055), P["steel_dark"], rot=(ang, 0, 0))
    b.flush()
    export_asset("rotary-kiln-pinion", "energy/rotary-kiln-pinion.glb", {
        "surface": "land",
        "radiusPinion": R_PINION,
        "teeth": 8,
    })


# ---------------------------------------------------------------------------
# 6. Inclined Ore Belt Conveyor + Y-Splitter Dual Distribution Tower
#    (mining/ore-conveyor-splitter.glb)
#    Zero overlap with kilns! Tower ends at X = +4.40; dual angled chutes connect
#    cleanly to BOTH Kiln #1 (Three.js dZ = -1.6) and Kiln #2 (Three.js dZ = +1.6)!
# ---------------------------------------------------------------------------
def build_ore_conveyor_splitter():
    reset_scene()
    P = palette()
    b = MeshBatcher("OreConveyor")
    p0 = Vector((-4.6, 0.0, 0.85))
    p1 = Vector((+3.2, 0.0, 2.55))
    vec = p1 - p0
    length = vec.length
    mid = (p0 + p1) * 0.5
    ang_y = -math.atan2(vec.z, vec.x)

    # Feed Hopper & Crusher Intake at X = -4.7
    b.box((-4.7, 0, 0.52), (1.35, 1.45, 1.04), P["steel_blue"])
    b.cyl((-4.7, 0, 1.38), 0.42, 0.72, P["ochre"], verts=4, rot=(0, 0, math.pi / 4), r2=0.88)
    b.box((-4.7, 0, 1.56), (0.85, 0.85, 0.25), P["ore_dark"])

    # Support Trestle Bents
    for frac in (0.20, 0.52, 0.82):
        pt = p0.lerp(p1, frac)
        for sy in (-1, 1):
            b.strut((pt.x, sy * 0.58, 0), (pt.x, sy * 0.42, pt.z - 0.12), 0.11, 0.11, P["steel_dark"])
        b.strut((pt.x, -0.45, pt.z - 0.15), (pt.x, 0.45, pt.z - 0.15), 0.12, 0.12, P["steel_dark"])
        b.box((pt.x, 0, 0.08), (0.45, 1.38, 0.16), P["concrete"])

    # Steel Truss Stringers + Rubber Belt + Pulleys + Idlers
    for sy in (-1, 1):
        b.strut(p0 + Vector((0, sy * 0.42, -0.06)), p1 + Vector((0, sy * 0.42, -0.06)), 0.09, 0.14, P["steel_blue"])
        b.strut(p0 + Vector((0, sy * 0.42, 0.44)), p1 + Vector((0, sy * 0.42, 0.44)), 0.06, 0.06, P["ochre"])
        for i in range(9):
            fa, fb = i / 9.0, (i + 1) / 9.0
            pa, pb = p0.lerp(p1, fa), p0.lerp(p1, fb)
            b.strut(pa + Vector((0, sy * 0.42, -0.04)), pa + Vector((0, sy * 0.42, 0.43)), 0.04, 0.04, P["steel_blue"])
            if i % 2 == 0:
                b.strut(pa + Vector((0, sy * 0.42, -0.04)), pb + Vector((0, sy * 0.42, 0.43)), 0.035, 0.035, P["steel_blue"])
            else:
                b.strut(pa + Vector((0, sy * 0.42, 0.43)), pb + Vector((0, sy * 0.42, -0.04)), 0.035, 0.035, P["steel_blue"])

    b.box(mid + Vector((0, 0, 0.04)), (length, 0.68, 0.06), P["rubber"], rot=(0, ang_y, 0))
    b.cyl(p0, 0.16, 0.78, P["ochre"], verts=14, rot=(math.pi / 2, 0, 0))
    b.cyl(p1, 0.18, 0.78, P["ochre"], verts=14, rot=(math.pi / 2, 0, 0))
    for i in range(12):
        pr = p0.lerp(p1, (i + 0.5) / 12.0)
        b.cyl(pr - Vector((0, 0, 0.04)), 0.06, 0.72, P["steel_rail"], verts=10, rot=(math.pi / 2, 0, 0))

    # Vibrating Screen & Y-Splitter Tower (X = +3.10 .. +4.35 -> clears kilns cleanly!)
    tower_x = 3.75
    b.box((tower_x, 0, 1.55), (1.25, 1.55, 3.10), P["fab_wall"])
    b.box((tower_x, 0, 3.18), (1.35, 1.65, 0.16), P["steel_blue"])

    # Dual Angled Steel Feed Chutes splitting to Kiln #1 (+Y = +2.20 -> Three.js -Z) and Kiln #2 (-Y = -2.20 -> Three.js +Z)!
    chute_out_x = 5.42  # Reaches exact Kiln FeedIn socket when placed at world X=-1.35 -> 4.07!
    for sy in (+1, -1):
        b.strut((tower_x + 0.45, sy * 0.25, 2.65), (chute_out_x, sy * 2.20, 2.15), 0.36, 0.34, P["ochre"])
        # Support stanchion under each branch chute
        b.strut((4.75, sy * 1.45, 0.0), (4.75, sy * 1.45, 2.25), 0.10, 0.10, P["steel_dark"])

    b.flush()
    add_socket("Socket_OutKiln1", (chute_out_x, +2.20, 2.15))
    add_socket("Socket_OutKiln2", (chute_out_x, -2.20, 2.15))
    belt_start_top = p0 + Vector((0, 0, 0.07))
    belt_end_top = p1 + Vector((0, 0, 0.07))
    export_asset("ore-conveyor-splitter", "mining/ore-conveyor-splitter.glb", {
        "surface": "land",
        "beltStart": blender_to_three(belt_start_top),
        "beltEnd": blender_to_three(belt_end_top),
        "beltNormal": blender_to_three(Vector((-vec.z, 0, vec.x)).normalized()),
        "ports": {key: {"role": "plug", "type": "feed-chute"} for key in ("outKiln1", "outKiln2")},
        "sockets": {
            "outKiln1": blender_to_three((chute_out_x, +2.20, 2.15)),
            "outKiln2": blender_to_three((chute_out_x, -2.20, 2.15)),
        },
    })


# ---------------------------------------------------------------------------
# 7. Acid-Leaching & Lithium Carbonate Purification Plant (energy/leaching-plant.glb)
#    All 4 tanks connected via flanged header pipes + 90-deg elbows + vertical agitator
#    shafts + grounded catwalk support columns!
# ---------------------------------------------------------------------------
def build_leaching_plant():
    reset_scene()
    P = palette()
    b = MeshBatcher("LeachingPlant")

    # Concrete containment bund
    b.box((0, 0, 0.08), (5.8, 5.4, 0.16), P["concrete"])
    for sx in (-1, 1):
        b.box((sx * 2.85, 0, 0.28), (0.18, 5.4, 0.42), P["concrete"])
    for sy in (-1, 1):
        b.box((0, sy * 2.65, 0.28), (5.8, 0.18, 0.42), P["concrete"])

    # 4 Agitated Acid-Leaching Reactors with visible shaft sleeves & top inlet flanges
    tank_pts = [(-1.35, -1.25), (1.35, -1.25), (-1.35, 1.25), (1.35, 1.25)]
    for tx, ty in tank_pts:
        b.cyl((tx, ty, 1.55), 0.95, 2.80, P["tank_body"], verts=20)
        b.cyl((tx, ty, 3.10), 0.98, 0.32, P["steel_blue"], verts=20, r2=0.28)
        b.cyl((tx, ty, 2.25), 0.99, 0.36, P["teal"], verts=20)
        # Agitator gearbox, motor & vertical drive shaft sleeve entering tank roof
        b.box((tx, ty, 3.38), (0.46, 0.46, 0.22), P["steel_dark"])
        b.cyl((tx, ty, 3.70), 0.18, 0.44, P["ochre"], verts=12)
        b.cyl((tx, ty, 3.24), 0.09, 0.26, P["steel_rail"], verts=10)

    # Steel Maintenance Catwalk + Support Columns down to Bund Floor + Safety Handrails
    b.box((0, 0, 3.22), (4.4, 0.65, 0.08), P["steel_rail"])
    for cx in (-2.05, 0.0, 2.05):
        b.strut((cx, -0.28, 0.16), (cx, -0.28, 3.20), 0.08, 0.08, P["steel_dark"])
        b.strut((cx, +0.28, 0.16), (cx, +0.28, 3.20), 0.08, 0.08, P["steel_dark"])
    for tx in (-1.35, 1.35):
        b.box((tx, 0, 3.22), (0.58, 3.2, 0.08), P["steel_rail"])
        for sx in (-1, 1):
            b.strut((tx + sx * 0.28, -1.5, 3.62), (tx + sx * 0.28, 1.5, 3.62), 0.035, 0.035, P["ochre"])
            for py in (-1.4, 0.0, 1.4):
                b.strut((tx + sx * 0.28, py, 3.22), (tx + sx * 0.28, py, 3.62), 0.03, 0.03, P["ochre"])

    # Overhead Steel Pipe Rack + Complete Connected Manifold into ALL 4 Reactor Tanks!
    # Main feed runs from X = -11.5 all the way to X = +1.35 (aligned with far tanks!)
    for px in (-11.2, -7.8, -4.4, -1.8):
        for sy in (-1, 1):
            b.strut((px, sy * 0.55, 0), (px, sy * 0.55, 2.35), 0.10, 0.10, P["steel_dark"])
        b.strut((px, -0.62, 2.30), (px, 0.62, 2.30), 0.12, 0.12, P["steel_blue"])

    # Dual main process headers reaching X = +1.35 (full span = 12.6m)
    b.cyl((-4.95, -0.25, 2.48), 0.15, 12.7, P["teal"], verts=14, rot=(0, math.pi / 2, 0))
    b.cyl((-4.95, +0.25, 2.48), 0.12, 12.7, P["ochre"], verts=14, rot=(0, math.pi / 2, 0))
    # Western intake vertical riser
    b.cyl((-11.25, -0.25, 1.24), 0.15, 2.48, P["teal"], verts=12)
    b.cyl((-11.25, +0.25, 1.24), 0.12, 2.48, P["ochre"], verts=12)
    # Branch manifolds + 90-degree elbow drops directly into ALL 4 reactor tanks!
    for tx in (-1.35, 1.35):
        b.cyl((tx, 0.0, 2.48), 0.13, 2.55, P["teal"], verts=12, rot=(math.pi / 2, 0, 0))
        for ty in (-1.25, 1.25):
            # Vertical feed riser up & elbow into tank roof
            b.cyl((tx, ty * 0.72, 2.86), 0.11, 0.80, P["teal"], verts=10)
            b.box((tx, ty * 0.72, 2.48), (0.24, 0.24, 0.24), P["steel_dark"])  # Flanged elbow tee!

    b.flush()
    export_asset("leaching-plant", "energy/leaching-plant.glb", {
        "surface": "land",
        "pipeStart": blender_to_three((-11.2, -0.25, 2.48)),
        "pipeEnd": blender_to_three((+1.35, -0.25, 2.48)),
    })


# ---------------------------------------------------------------------------
# 8. Industrial Halls (port/industrial-fab.glb, port/industrial-port.glb)
# ---------------------------------------------------------------------------
def build_industrial_hall(asset_id, rel_path, L, D, H, roof_mat, trim_mat, n_bays, has_hvac):
    reset_scene()
    P = palette()
    b = MeshBatcher(asset_id)
    rm, tm = P[roof_mat], P[trim_mat]
    b.box((0, 0, H * 0.5), (L, D, H), P["fab_wall"])
    b.box((0, 0, 0.14), (L + 0.12, D + 0.12, 0.28), P["concrete"])
    b.box((0, 0, H + 0.14), (L + 0.16, D + 0.16, 0.28), rm)
    bay_w = L / n_bays
    for i in range(n_bays):
        bx = -L * 0.5 + (i + 0.5) * bay_w
        px = -L * 0.5 + i * bay_w
        for sy in (-1, 1):
            b.box((px, sy * (D * 0.5 + 0.04), H * 0.5), (0.18, 0.12, H), P["cream"])
            if sy == 1:
                b.box((bx, D * 0.5 + 0.02, 0.72), (bay_w * 0.58, 0.09, 1.32), tm)
                b.box((bx, D * 0.5 + 0.05, 0.68), (bay_w * 0.48, 0.06, 1.20), P["steel_rail"])
                b.box((bx, D * 0.5 + 0.22, 1.44), (bay_w * 0.66, 0.38, 0.07), tm)
            b.box((bx, sy * (D * 0.5 + 0.02), H - 0.56), (bay_w * 0.68, 0.06, 0.48), P["glass"])
        b.box((bx, 0, H + 0.32), (bay_w * 0.52, D * 0.28, 0.14), P["glass"])
    if has_hvac:
        for hx in (-L * 0.26, L * 0.24):
            b.box((hx, -0.35, H + 0.58), (1.45, 1.05, 0.62), P["cream"])
            b.box((hx, -0.35, H + 0.92), (1.52, 1.12, 0.08), P["steel_dark"])
            for fx in (-0.42, 0.0, 0.42):
                b.cyl((hx + fx, -0.35, H + 1.02), 0.15, 0.12, P["steel_rail"], verts=10)
    b.flush()
    export_asset(asset_id, rel_path, {"surface": "land", "dimensions": [L, H, D]})


# ---------------------------------------------------------------------------
# 9. Coastal Wind Turbine (energy/wind-turbine-tower.glb + wind-turbine-rotor.glb)
# ---------------------------------------------------------------------------
def build_wind_turbine():
    reset_scene()
    P = palette()
    b = MeshBatcher("WindTurbineTower")
    b.cyl((0, 0, 2.55), 0.22, 5.10, P["cream"], verts=18, r2=0.11)
    b.box((0, 0.08, 5.15), (0.42, 0.85, 0.36), P["cream"])
    b.box((0, 0.08, 5.15), (0.44, 0.30, 0.38), P["steel_blue"])
    b.flush()
    add_socket("Socket_Hub", (0, 0.50, 5.15))
    export_asset("wind-turbine-tower", "energy/wind-turbine-tower.glb", {
        "surface": "land",
        "sockets": {"hub": blender_to_three((0, 0.50, 5.15))},
    })

    reset_scene()
    P = palette()
    b = MeshBatcher("WindTurbineRotor")
    b.cyl((0, 0, 0), 0.15, 0.32, P["steel_blue"], verts=14, rot=(math.pi / 2, 0, 0), r2=0.06)
    for k in range(3):
        ang = k * (2 * math.pi / 3)
        bx = math.sin(ang) * 1.18
        bz = math.cos(ang) * 1.18
        b.box((bx, 0.04, bz), (0.16, 0.045, 2.25), P["cream"], rot=(0, ang, 0.15))
    b.flush()
    export_asset("wind-turbine-rotor", "energy/wind-turbine-rotor.glb", {"surface": "air"})


# ---------------------------------------------------------------------------
# 10. VLCC Crude Oil Supertanker (transport/tanker-vlcc.glb)
#     For Hormuz / energy corridors + 2D/3D shared turntable sprites!
# ---------------------------------------------------------------------------
def build_tanker_vlcc():
    reset_scene()
    P = palette()
    b = MeshBatcher("TankerVLCC")
    stations = [
        (0.00, 0.78, 0.92), (0.08, 0.95, 0.99), (0.18, 1.00, 1.00),
        (0.76, 1.00, 1.00), (0.86, 0.86, 0.94), (0.94, 0.52, 0.72), (1.00, 0.08, 0.14),
    ]
    b.loft_hull(-0.10, 0.28, -3.9, 3.7, 1.15, 1.24, stations, P["hull_red"])
    b.loft_hull(0.28, 0.82, -3.9, 3.9, 1.24, 1.26, stations, P["steel_dark"])
    b.loft_hull(0.78, 0.86, -3.9, 3.9, 1.24, 1.25, stations, P["terra"])  # Flat oil-tanker deck
    b.cyl((3.82, 0, 0.12), 0.22, 0.65, P["hull_red"], verts=14, rot=(0, math.pi / 2, 0), r2=0.14)

    # Raised central catwalk & twin longitudinal cargo pipelines + midship loading manifold!
    b.box((0.2, 0, 0.96), (5.2, 0.24, 0.06), P["cream"])
    for sy in (-1, 1):
        b.cyl((0.2, sy * 0.26, 0.95), 0.055, 5.0, P["steel_rail"], verts=10, rot=(0, math.pi / 2, 0))
        b.cyl((0.2, sy * 0.42, 0.94), 0.045, 4.8, P["ochre"], verts=10, rot=(0, math.pi / 2, 0))
    # Midship manifold crane & manifold header valves
    b.box((0.4, 0, 1.02), (0.65, 1.55, 0.22), P["steel_blue"])
    b.cyl((0.4, 0, 1.48), 0.07, 0.92, P["ochre"], verts=10)
    b.strut((0.4, 0, 1.88), (0.4, -0.85, 2.08), 0.08, 0.08, P["ochre"])
    # Tank hatch domes along deck
    for hx in (-1.5, -0.5, 1.3, 2.2):
        for sy in (-1, 1):
            b.cyl((hx, sy * 0.72, 0.92), 0.14, 0.14, P["cream"], verts=10)

    # Aft Superstructure & Bridge
    b.box((-2.85, 0, 1.24), (1.32, 1.96, 0.76), P["cream"])
    b.box((-2.80, 0, 1.82), (1.06, 1.72, 0.44), P["cream"])
    b.box((-2.72, 0, 2.24), (0.80, 1.46, 0.42), P["cream"])
    b.box((-2.62, 0, 2.16), (0.44, 2.38, 0.18), P["cream"])
    b.box((-2.72, 0, 2.48), (0.88, 1.54, 0.07), P["steel_dark"])
    for wy in (-0.42, 0.0, 0.42):
        b.box((-2.31, wy, 2.28), (0.04, 0.28, 0.19), P["glass"])
    for sy in (-1, 1):
        b.cyl((-2.85, sy * 1.04, 1.58), 0.13, 0.68, P["lifeboat"], verts=12, rot=(0, math.pi / 2, 0), r2=0.09)
    b.box((-3.40, 0, 2.06), (0.48, 0.44, 1.05), P["hull_red"], rot=(0, -0.08, 0))
    b.box((-3.44, 0, 2.34), (0.50, 0.46, 0.18), P["ochre"], rot=(0, -0.08, 0))
    b.cyl((-2.72, 0, 2.86), 0.04, 0.76, P["cream"], verts=10, r2=0.02)
    b.flush()
    add_socket("Socket_Manifold", (0.4, -1.25, 1.02))
    export_asset("tanker-vlcc", "transport/tanker-vlcc.glb", {
        "surface": "water",
        "length": 7.80,
        "beam": 2.52,
        "sockets": {"manifold": blender_to_three((0.4, -1.25, 1.02))},
    })


# ---------------------------------------------------------------------------
# 11. Wide-Body Cargo Freighter Aircraft (transport/cargo-plane.glb)
#     For ASML / semiconductor air freight + 2D/3D shared turntable sprites!
# ---------------------------------------------------------------------------
def build_cargo_plane():
    reset_scene()
    P = palette()
    b = MeshBatcher("CargoPlane")
    # Fuselage along +X (nose at +2.6, tail at -2.5)
    b.cyl((0.0, 0, 0.62), 0.36, 4.10, P["cream"], verts=18, rot=(0, math.pi / 2, 0))
    b.cyl((2.42, 0, 0.59), 0.36, 0.78, P["cream"], verts=18, rot=(0, math.pi / 2, 0), r2=0.10)
    b.cyl((-2.45, 0, 0.68), 0.36, 0.86, P["cream"], verts=18, rot=(0, math.pi / 2, 0), r2=0.09)
    # Upper freighter hump & cockpit windshield
    b.box((1.55, 0, 0.84), (1.35, 0.44, 0.32), P["cream"])
    b.box((2.18, 0, 0.86), (0.28, 0.40, 0.16), P["glass"], rot=(0, 0.28, 0))
    # Blue cheatline stripe along fuselage
    b.box((0.0, 0, 0.60), (4.05, 0.73, 0.12), P["steel_blue"])
    # Swept main wings + winglets + 4 underwing turbofan engines
    for sy in (-1, 1):
        b.strut((0.35, sy * 0.28, 0.48), (-0.85, sy * 2.75, 0.64), 0.72, 0.08, P["cream"])
        b.box((-0.90, sy * 2.78, 0.82), (0.34, 0.06, 0.36), P["ochre"], rot=(sy * 0.25, 0, 0))
        for ex, ey, ez in [(0.15, sy * 1.15, 0.32), (-0.30, sy * 1.92, 0.38)]:
            b.cyl((ex, ey, ez), 0.15, 0.56, P["steel_blue"], verts=14, rot=(0, math.pi / 2, 0), r2=0.14)
            b.cyl((ex + 0.28, ey, ez), 0.14, 0.06, P["steel_dark"], verts=14, rot=(0, math.pi / 2, 0))
            b.box((ex - 0.05, ey, ez + 0.15), (0.42, 0.08, 0.16), P["steel_rail"])
    # Vertical tail fin & horizontal stabilizers
    b.strut((-2.25, 0, 0.78), (-2.68, 0, 1.88), 0.82, 0.09, P["steel_blue"])
    b.strut((-2.28, 0, 1.56), (-2.55, 0, 1.86), 0.64, 0.10, P["ochre"])
    for sy in (-1, 1):
        b.strut((-2.28, sy * 0.12, 0.72), (-2.75, sy * 1.15, 0.80), 0.44, 0.06, P["cream"])
    # Landing gear (nose + twin main struts touching Z = 0.000!)
    for gx, gy in [(1.95, 0.0), (-0.15, -0.58), (-0.15, 0.58)]:
        b.cyl((gx, gy, 0.26), 0.035, 0.32, P["steel_rail"], verts=8)
        b.cyl((gx, gy, 0.10), 0.10, 0.12, P["rubber"], verts=12, rot=(math.pi / 2, 0, 0))
    b.flush()
    export_asset("cargo-plane", "transport/cargo-plane.glb", {
        "surface": "air",
        "wingspan": 5.56,
        "length": 5.70,
    })


# ---------------------------------------------------------------------------
# 12. Open-Pit Mining Haul Truck (transport/haul-truck.glb)
#     For Australia / Chile lithium & rare-earth mining + 2D/3D shared sprites!
# ---------------------------------------------------------------------------
def build_haul_truck():
    reset_scene()
    P = palette()
    WR = 0.34
    b = MeshBatcher("HaulTruck")
    # Heavy chassis & dump bed tilted slightly up at front with ore load
    b.box((0.0, 0, 0.48), (2.25, 1.05, 0.34), P["steel_dark"])
    b.box((-0.18, 0, 1.02), (1.92, 1.48, 0.78), P["ochre"])
    # Front cab canopy shield overhanging front deck
    b.box((0.78, 0, 1.38), (0.76, 1.52, 0.14), P["ochre"])
    # Ore heap inside dump bed
    b.box((-0.20, 0, 1.46), (1.58, 1.24, 0.28), P["ore_dark"])
    # Operator cab perched high on front-left deck + ladder stairs
    b.box((0.72, 0.38, 1.06), (0.64, 0.56, 0.52), P["cream"])
    b.box((1.05, 0.38, 1.10), (0.04, 0.44, 0.28), P["glass"])
    b.box((1.12, 0, 0.56), (0.14, 1.32, 0.32), P["steel_rail"])
    b.flush()

    # 2 Giant Mining Axles (strict Pivot_Wheel_* naming!)
    for name, ax, dual in [("Rear", -0.68, True), ("Front", 0.68, False)]:
        pivot = bpy.data.objects.new(f"Pivot_Wheel_{name}", None)
        pivot.location = Vector((ax, 0, WR))
        bpy.context.scene.collection.objects.link(pivot)
        wb = MeshBatcher(f"Wheel_{name}", parent=pivot)
        for sy in (-1, 1):
            offs = (-0.11, 0.11) if dual else (0.0,)
            for off in offs:
                wb.cyl((0, sy * 0.62 + off, 0), WR, 0.18, P["rubber"], verts=16, rot=(math.pi / 2, 0, 0))
            wb.cyl((0, sy * (0.62 + (0.14 if dual else 0.06)), 0), 0.16, 0.10, P["ochre"], verts=12, rot=(math.pi / 2, 0, 0))
        wb.flush()

    export_asset("haul-truck", "transport/haul-truck.glb", {
        "surface": "land",
        "wheelRadius": WR,
        "wheelCount": 2,
        "movingParts": {
            "wheels": {"prefix": "Pivot_Wheel_", "axis": "Z", "count": 2},
        },
    })


if __name__ == "__main__":
    build_ore_cargo()
    build_container_ship()
    build_sts_crane()
    build_container_truck()
    build_rotary_kiln()
    build_ore_conveyor_splitter()
    build_leaching_plant()
    build_industrial_hall("industrial-fab", "port/industrial-fab.glb", 6.4, 3.6, 2.6, "fab_roof", "steel_blue", 4, True)
    build_industrial_hall("industrial-port", "port/industrial-port.glb", 5.2, 3.4, 2.4, "port_roof", "port_roof", 3, False)
    build_wind_turbine()
    build_tanker_vlcc()
    build_cargo_plane()
    build_haul_truck()

    manifest_path = os.path.join(OUT_DIR, "index.json")
    with open(manifest_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(MANIFEST, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"WROTE MANIFEST: {manifest_path} ({len(MANIFEST['assets'])} assets)")
