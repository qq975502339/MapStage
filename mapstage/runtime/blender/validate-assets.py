#!/usr/bin/env python3
"""
MapStage 3-Layer Generic GLB, Dynamic Clearance & 2D/3D Sprite Validator
========================================================================
Layer 1 · Single-Asset Gate:
  - 100% TEXCOORD_0 (UV) coverage across all primitives
  - Full 4x4 TRS/Matrix transform chain AABB calculation (translation + quaternion + scale)
  - Strict Pivot_* / Mesh_* / Socket_* naming hygiene (no mesh may match a Pivot_ prefix;
    exact movingParts count must match manifest)
  - Gear tooth-to-ratio consistency (teethGear / teethPinion == |gearRatio|)
  - Ground contact & STS parametric hoist clearances

Layer 2 · Generic Scene Assembly AABB Collision Gate:
  - Validates the git-tracked generic layout (`blender-mechanics-layout.json`) covering ALL
    buildings and equipment, or any custom `--layout <scene.json>`
  - Tests both local boxes, then clips actual plug triangles to the receiver box.
  - Permits contact only inside declared, aligned socket envelopes.

Layer 3 · Time-Sampled Dynamic Motion Envelope & 2D/3D PNG Border Gate:
  - Samples 25 timestamps across the full STS crane hoist cycle (pick -> lift -> traverse ->
    lower -> unlock -> retract), checking real cargo & spreader world AABBs against ship
    container stack, trolley cab underside, and ground/truck clearance at every instant
  - Pure-Python PNG RGBA pixel inspection across all 40 shared 2D/3D sprites:
      * Verifies all 4 core turntable sets have complete 8 directions (d000..d315)
      * Verifies 512x512 RGBA, transparent background, opaque subject padding >= 24px
      * Verifies max outer border alpha <= 8/255 (catches Shadow Catcher edge clipping!)
"""
import argparse
import json
import math
import os
import struct
import sys
import zlib

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "mapstage", "site", "assets", "models")
SPRITES_DIR = os.path.join(MODELS_DIR, "sprites")
DEFAULT_LAYOUT = os.path.join(
    REPO_ROOT, "mapstage", "site", "examples", "panoramas", "blender-mechanics-layout.json"
)
REQUIRED_TURNTABLES = ("tanker-vlcc", "container-ship", "cargo-plane", "haul-truck")
REQUIRED_DIRS = ("d000", "d045", "d090", "d135", "d180", "d225", "d270", "d315")


# ---------------------------------------------------------------------------
# Minimal 4x4 Matrix Math (no numpy dependency)
# ---------------------------------------------------------------------------
def mat4_mul(a, b):
    return [
        [sum(a[r][k] * b[k][c] for k in range(4)) for c in range(4)]
        for r in range(4)
    ]


def mat4_trs(t=(0, 0, 0), q=(0, 0, 0, 1), s=(1, 1, 1)):
    x, y, z, w = q
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    sx, sy, sz = s
    return [
        [(1 - 2 * (yy + zz)) * sx, (2 * (xy - wz)) * sy, (2 * (xz + wy)) * sz, float(t[0])],
        [(2 * (xy + wz)) * sx, (1 - 2 * (xx + zz)) * sy, (2 * (yz - wx)) * sz, float(t[1])],
        [(2 * (xz - wy)) * sx, (2 * (yz + wx)) * sy, (1 - 2 * (xx + yy)) * sz, float(t[2])],
        [0.0, 0.0, 0.0, 1.0],
    ]


def mat4_rot_y(rad, pos=(0, 0, 0), scale=1.0):
    half = rad * 0.5
    return mat4_trs(t=pos, q=(0.0, math.sin(half), 0.0, math.cos(half)), s=(scale, scale, scale))


def transform_aabb(bmin, bmax, m):
    corners = [
        (x, y, z)
        for x in (bmin[0], bmax[0])
        for y in (bmin[1], bmax[1])
        for z in (bmin[2], bmax[2])
    ]
    out_min = [math.inf, math.inf, math.inf]
    out_max = [-math.inf, -math.inf, -math.inf]
    for cx, cy, cz in corners:
        px = m[0][0] * cx + m[0][1] * cy + m[0][2] * cz + m[0][3]
        py = m[1][0] * cx + m[1][1] * cy + m[1][2] * cz + m[1][3]
        pz = m[2][0] * cx + m[2][1] * cy + m[2][2] * cz + m[2][3]
        for k, v in enumerate((px, py, pz)):
            out_min[k] = min(out_min[k], v)
            out_max[k] = max(out_max[k], v)
    return out_min, out_max


def aabb_overlap(a_min, a_max, b_min, b_max):
    ox = min(a_max[0], b_max[0]) - max(a_min[0], b_min[0])
    oy = min(a_max[1], b_max[1]) - max(a_min[1], b_min[1])
    oz = min(a_max[2], b_max[2]) - max(a_min[2], b_min[2])
    return (ox, oy, oz)


# ---------------------------------------------------------------------------
# Pure-Python 8-bit RGBA PNG Inspector (checks border alpha & subject padding)
# ---------------------------------------------------------------------------
def inspect_png_rgba(path):
    with open(path, "rb") as f:
        raw = f.read()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise AssertionError(f"{path}: invalid PNG signature")
    pos = 8
    w = h = bit_depth = color_type = 0
    idat_chunks = []
    while pos < len(raw):
        clen, ctype = struct.unpack_from(">I4s", raw, pos)
        cdata = raw[pos + 8: pos + 8 + clen]
        pos += 12 + clen
        if ctype == b"IHDR":
            w, h, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", cdata)
            if interlace != 0:
                raise AssertionError(f"{path}: interlaced PNG not supported")
        elif ctype == b"IDAT":
            idat_chunks.append(cdata)
        elif ctype == b"IEND":
            break
    if color_type != 6 or bit_depth != 8:
        raise AssertionError(f"{path}: expected 8-bit RGBA (color_type=6, depth=8), got ({color_type}, {bit_depth})")

    stride = w * 4
    buf = zlib.decompress(b"".join(idat_chunks))
    prev = bytearray(stride)
    max_border_alpha = 0
    transparent_pixels = 0
    subj_min_x, subj_min_y = w, h
    subj_max_x, subj_max_y = -1, -1
    bpp = 4

    idx = 0
    for y in range(h):
        ftype = buf[idx]
        idx += 1
        row = bytearray(buf[idx: idx + stride])
        idx += stride
        if ftype == 1:  # Sub
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ftype == 2:  # Up
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ftype == 3:  # Average
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:  # Paeth
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        prev = row

        is_y_border = (y == 0 or y == h - 1)
        for x in range(w):
            a = row[x * 4 + 3]
            if a == 0:
                transparent_pixels += 1
            if is_y_border or x == 0 or x == w - 1:
                if a > max_border_alpha:
                    max_border_alpha = a
            if a >= 180:
                if x < subj_min_x: subj_min_x = x
                if x > subj_max_x: subj_max_x = x
                if y < subj_min_y: subj_min_y = y
                if y > subj_max_y: subj_max_y = y

    min_margin = min(subj_min_x, subj_min_y, (w - 1) - subj_max_x, (h - 1) - subj_max_y) if subj_max_x >= 0 else -1
    return {
        "w": w,
        "h": h,
        "max_border_alpha": max_border_alpha,
        "has_transparent": transparent_pixels > 0,
        "min_subject_margin": min_margin,
    }


# ---------------------------------------------------------------------------
# Binary glTF Parser & Full 4x4 Transform AABB Inspector
# ---------------------------------------------------------------------------
def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, _ = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise AssertionError(f"{path}: invalid glTF 2.0 header")
    chunk_len, chunk_type = struct.unpack_from("<I4s", data, 12)
    if chunk_type != b"JSON":
        raise AssertionError(f"{path}: missing JSON chunk")
    size, kind = struct.unpack_from("<I4s", data, 20 + chunk_len)
    if kind != b"BIN\0" or len(data) != 28 + chunk_len + size:
        raise ValueError(f"Invalid GLB binary chunk: {path}")
    return json.loads(data[20:20 + chunk_len].decode("utf-8")), memoryview(data)[28 + chunk_len:]


def node_local_matrix(node):
    if "matrix" in node:
        cm = node["matrix"]
        return [[cm[c * 4 + r] for c in range(4)] for r in range(4)]
    return mat4_trs(
        t=node.get("translation", (0, 0, 0)),
        q=node.get("rotation", (0, 0, 0, 1)),
        s=node.get("scale", (1, 1, 1)),
    )


def transform_point(m, p):
    return tuple(sum(row[i] * p[i] for i in range(3)) + row[3] for row in m[:3])


def primitive_triangles(gltf, binary, prim, matrix):
    """Decode actual GLB positions, including indexed, interleaved and nested meshes."""
    def read(index, width):
        acc = gltf["accessors"][index]
        view = gltf["bufferViews"][acc["bufferView"]]
        if "sparse" in acc or view.get("buffer", 0) != 0:
            raise ValueError("Collision mesh requires dense embedded GLB accessors")
        fmt = {5126: "f"} if width == 3 else {5121: "B", 5123: "H", 5125: "I"}
        record = struct.Struct("<" + fmt[acc["componentType"]] * width)
        base = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        stride = view.get("byteStride", record.size)
        return [record.unpack_from(binary, base + i * stride) for i in range(acc["count"])]

    if prim.get("mode", 4) != 4:
        raise ValueError("Collision mesh must use triangles")
    points = [transform_point(matrix, p) for p in read(prim["attributes"]["POSITION"], 3)]
    if any(not math.isfinite(c) for p in points for c in p):
        raise ValueError("Non-finite GLB collision vertices")
    indices = [v[0] for v in read(prim["indices"], 1)] if "indices" in prim else range(len(points))
    if len(indices) % 3:
        raise ValueError("Incomplete GLB collision triangle")
    for i in range(0, len(indices), 3):
        yield tuple(points[j] for j in indices[i:i + 3])


def inspect_glb(path, info=None):
    gltf, binary = read_glb(path)
    ports = (info or {}).get("ports", {})
    has_plug = any(p["role"] == "plug" for p in ports.values())
    triangles = []
    nodes = gltf.get("nodes", [])
    meshes = gltf.get("meshes", [])
    accessors = gltf.get("accessors", [])

    parent_of = {}
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent_of[ch] = i

    world_mats = {}
    def get_world_mat(idx):
        if idx in world_mats:
            return world_mats[idx]
        lm = node_local_matrix(nodes[idx])
        p = parent_of.get(idx)
        wm = lm if p is None else mat4_mul(get_world_mat(p), lm)
        world_mats[idx] = wm
        return wm

    overall_min = [math.inf, math.inf, math.inf]
    overall_max = [-math.inf, -math.inf, -math.inf]
    mesh_nodes = []
    empty_nodes = []
    prim_count = 0
    uv_count = 0
    tri_count = 0

    for i, n in enumerate(nodes):
        name = n.get("name", f"node_{i}")
        wm = get_world_mat(i)
        if "mesh" not in n:
            empty_nodes.append((name, (wm[0][3], wm[1][3], wm[2][3])))
            continue
        mesh_nodes.append(name)
        mesh = meshes[n["mesh"]]
        for prim in mesh.get("primitives", []):
            prim_count += 1
            if has_plug:
                triangles.extend(primitive_triangles(gltf, binary, prim, wm))
            attrs = prim.get("attributes", {})
            if "TEXCOORD_0" in attrs:
                uv_count += 1
            if "indices" in prim:
                tri_count += accessors[prim["indices"]]["count"] // 3
            pos_acc = accessors[attrs["POSITION"]]
            bmin, bmax = transform_aabb(pos_acc["min"], pos_acc["max"], wm)
            for k in range(3):
                overall_min[k] = min(overall_min[k], bmin[k])
                overall_max[k] = max(overall_max[k], bmax[k])

    return {
        "primitives": prim_count,
        "with_uv": uv_count,
        "triangles": tri_count,
        "min": overall_min,
        "max": overall_max,
        "mesh_nodes": mesh_nodes,
        "empty_nodes": dict(empty_nodes),
        "ports": ports,
        "triangles_xyz": triangles,
    }


# ---------------------------------------------------------------------------
# Layer 2: Generic Scene Layout AABB Collision Checker
# ---------------------------------------------------------------------------
def relative_matrix(src, dst):
    """Map src local coordinates into dst local space (yaw + uniform scale)."""
    delta = [a - b for a, b in zip(src["pos"], dst["pos"])]
    inv = mat4_rot_y(-dst.get("rotY", 0), scale=1 / dst.get("scale", 1))
    return mat4_mul(inv, mat4_rot_y(src.get("rotY", 0), delta, src.get("scale", 1)))


def clip_triangle(poly, lo, hi):
    """Clip against all six receiver planes. Test edge crossings as well as vertices."""
    for i in range(3):
        for bound, sign in ((lo[i], 1), (hi[i], -1)):
            if not poly:
                return []
            out = []
            a = poly[-1]
            for b in poly:
                da, db = sign * (a[i] - bound), sign * (b[i] - bound)
                if (da < 0) != (db < 0):
                    t = da / (da - db)
                    out.append(tuple(x + t * (y - x) for x, y in zip(a, b)))
                if db >= 0:
                    out.append(b)
                a = b
            poly = out
    return poly


def port_data(st, key, role):
    port = st["ports"].get(key)
    node = "Socket_" + key[:1].upper() + key[1:]
    if not port or port.get("role") != role or not port.get("type") or node not in st["empty_nodes"]:
        raise ValueError(f"missing or invalid {role} port {key} ({node})")
    return port, st["empty_nodes"][node]


def contact_zone(src, dst, plug, socket, matrix):
    """Only the fitted end of a plug may enter a compatible socket."""
    outlet, tip = port_data(src, plug, "plug")
    inlet, center = port_data(dst, socket, "socket")
    if outlet["type"] != inlet["type"]:
        raise ValueError(f"incompatible ports {plug} -> {socket}")
    axis = inlet["axis"]
    radius, depth, tol = (inlet[k] for k in ("radius", "maxDepth", "tolerance"))
    if (len(axis) != 3 or not math.isclose(math.hypot(*axis), 1, abs_tol=1e-6)
            or not all(math.isfinite(v) for v in (radius, depth, tol, *center, *tip))
            or not 0 <= tol < min(radius, depth)):
        raise ValueError(f"invalid socket envelope {socket}")
    gap = math.dist(transform_point(matrix, tip), center)
    if gap > tol:
        raise ValueError(f"{plug} -> {socket} socket error {gap:.6f} > {tol}")
    return center, axis, radius, depth


def inside_zone(p, zone):
    center, axis, radius, depth = zone
    d = [v - c for v, c in zip(p, center)]
    along = sum(x * y for x, y in zip(d, axis))
    radial = math.sqrt(max(0, sum(x*x for x in d) - along*along))
    return abs(along) <= depth + 1e-6 and radial <= radius + 1e-6


def check_contact_geometry(src, dst, matrix, zones):
    # A connection is not a pair exemption. Check the whole plug-side mesh,
    # including the machine housing, branches and supports, in receiver units.
    found = False
    for tri in src["triangles_xyz"]:
        clipped = clip_triangle([transform_point(matrix, v) for v in tri], dst["min"], dst["max"])
        if not clipped:
            continue
        found = True
        # Each clipped polygon must fit in ONE convex socket envelope.
        if not any(all(inside_zone(v, zone) for v in clipped) for zone in zones):
            return False
    return found


def check_scene_layout(placements, stats_by_id, tol=0.05):
    errors, by_id, links, used = [], {}, {}, set()
    for item in placements:
        name = item["id"]
        pos, scale = item.get("pos"), item.get("scale", 1)
        if (not name or name in by_id or item["asset"] not in stats_by_id or not pos or len(pos) != 3
                or not all(math.isfinite(v) for v in (*pos, scale, item.get("rotY", 0))) or scale <= 0):
            return [f"invalid or duplicate placement {name}"]
        if "trimLocalMaxX" in item or "allowTouch" in item:
            errors.append(f"{name}: unsafe collision override; declare socket connections instead")
        by_id[name] = item

    for name, item in by_id.items():
        connections = item.get("connections", {})
        if not isinstance(connections, dict):
            return [f"{name}: connections must map plugs to [target, socket]"]
        for plug, endpoint in connections.items():
            try:
                if not isinstance(endpoint, list) or len(endpoint) != 2 or not all(isinstance(s, str) and s for s in endpoint):
                    raise ValueError("expected [target, socket]")
                target, socket = endpoint
                if name == target or (target, socket) in used or (target, name) in links:
                    raise ValueError("self, duplicate or reversed connection")
                other = by_id[target]
                zone = contact_zone(stats_by_id[item["asset"]], stats_by_id[other["asset"]],
                                    plug, socket, relative_matrix(item, other))
                links.setdefault((name, target), []).append(zone)
                used.add((target, socket))
            except (ValueError, KeyError, TypeError) as exc:
                errors.append(f"CONNECTION {name}.{plug} -> {endpoint}: {exc}")

    # Test both local boxes to avoid world-AABB false positives after yaw.
    for i, left in enumerate(placements):
        for right in placements[i + 1:]:
            a, b = left, right
            if (b["id"], a["id"]) in links:
                a, b = b, a
            src, dst = stats_by_id[a["asset"]], stats_by_id[b["asset"]]
            ab, ba = relative_matrix(a, b), relative_matrix(b, a)
            zones = links.get((a["id"], b["id"]))
            threshold = 1e-6 if zones else tol
            overlap = aabb_overlap(*transform_aabb(src["min"], src["max"], ab), dst["min"], dst["max"])
            if min(overlap) * b.get("scale", 1) <= threshold:
                continue
            reverse = aabb_overlap(*transform_aabb(dst["min"], dst["max"], ba), src["min"], src["max"])
            if min(reverse) * a.get("scale", 1) <= threshold:
                continue
            if zones and check_contact_geometry(src, dst, ab, zones):
                continue
            reason = "outside socket envelope" if zones else "unpaired overlap"
            errors.append(f"COLLISION {a['id']} ({a['asset']}) <-> {b['id']} ({b['asset']}): {reason}")
    return errors


# ---------------------------------------------------------------------------
# Layer 3: Time-Sampled Dynamic STS Crane Hoist Clearance Sweep
# ---------------------------------------------------------------------------
def ease_in_out(u):
    c = max(0.0, min(1.0, u))
    return c * c * (3.0 - 2.0 * c)


def lerp_ease(a, b, u):
    return a + (b - a) * ease_in_out(u)


def sweep_crane_hoist_cycle(assets, stats, samples=25):
    pm = assets["sts-crane-portal"]
    boom_y = pm["boomTrolleyY"]
    travel_y = pm["travelCargoY"]
    pick_z, pick_y = -3.68, assets["container-ship"]["sockets"]["pick"][1]
    drop_z, drop_y = 0.0, assets["container-truck"]["sockets"]["cargo"][1]
    cargo_h = stats["ore-cargo"]["max"][1] - stats["ore-cargo"]["min"][1]

    trolley_box = stats["sts-crane-trolley"]
    spreader_box = stats["sts-crane-spreader"]
    cargo_box = stats["ore-cargo"]
    ship_deck_y = assets["container-ship"]["deckMaxContainerY"]

    # Only the traverse needs deck clearance. Endpoints may be below the deck.
    floor_y = pm.get("hoistFloorY", 0)
    headroom = pm.get("minHeadroom", 0.01)
    rope_min = pm.get("minRopeLength", 0.08)
    assert all(math.isfinite(h) and floor_y <= h <= travel_y for h in (pick_y, drop_y)), "Unreachable hoist endpoint"
    assert pm["minLiftCargoY"] <= travel_y <= pm["maxLiftCargoY"], "Unsafe traverse height"

    for i in range(samples):
        t = 6.0 * i / (samples - 1)
        trolley_z = pick_z
        spreader_y = pick_y + cargo_h
        cargo_y = pick_y
        cargo_z = pick_z
        in_traverse = False

        if t < 0.65:
            spreader_y = lerp_ease(travel_y + cargo_h, pick_y + cargo_h, t / 0.65)
        elif t < 0.95:
            spreader_y = pick_y + cargo_h
        elif t < 1.70:
            cargo_y = lerp_ease(pick_y, travel_y, (t - 0.95) / 0.75)
            spreader_y = cargo_y + cargo_h
        elif t < 2.85:
            trolley_z = lerp_ease(pick_z, drop_z, (t - 1.70) / 1.15)
            cargo_z = trolley_z
            cargo_y = travel_y
            spreader_y = cargo_y + cargo_h
            in_traverse = True
        elif t < 3.60:
            trolley_z = drop_z
            cargo_z = drop_z
            cargo_y = lerp_ease(travel_y, drop_y, (t - 2.85) / 0.75)
            spreader_y = cargo_y + cargo_h
        elif t < 4.15:
            trolley_z = drop_z
            cargo_z = drop_z
            cargo_y = drop_y
            rel_u = max(0.0, (t - 3.72) / 0.43)
            spreader_y = lerp_ease(drop_y + cargo_h, travel_y - 0.10, rel_u)
        else:
            trolley_z = lerp_ease(drop_z, pick_z + 1.1, (t - 4.15) / 1.85)
            spreader_y = travel_y - 0.10
            cargo_z = drop_z
            cargo_y = drop_y

        trol_min, trol_max = transform_aabb(trolley_box["min"], trolley_box["max"], mat4_trs((0, boom_y, trolley_z)))
        spr_min, spr_max = transform_aabb(spreader_box["min"], spreader_box["max"], mat4_trs((0, spreader_y, trolley_z)))
        crg_min, crg_max = transform_aabb(cargo_box["min"], cargo_box["max"], mat4_trs((0, cargo_y, cargo_z)))

        rope_length = (boom_y + assets["sts-crane-trolley"]["sheaveOffsetY"]
                       - spreader_y - assets["sts-crane-spreader"]["sheaveOffsetY"])
        assert rope_length >= rope_min and trol_min[1] - spr_max[1] >= headroom, (
            f"FAIL dynamic crane t={t:.2f}s: insufficient rope length or trolley clearance"
        )
        ox, oy, oz = aabb_overlap(trol_min, trol_max, spr_min, spr_max)
        assert not (ox > 0.01 and oy > 0.01 and oz > 0.01), (
            f"FAIL dynamic crane t={t:.2f}s: spreader collides with trolley/cab overlap=({ox:.3f},{oy:.3f},{oz:.3f})"
        )
        # During traverse over ship & wharf, cargo bottom must clear ship container deck
        if in_traverse:
            assert crg_min[1] > ship_deck_y + 0.25, (
                f"FAIL dynamic crane t={t:.2f}s: cargo minY={crg_min[1]:.3f} <= ship deck {ship_deck_y:.3f}"
            )
        # The vessel and the receiving platform can have different elevations.
        support_y = pick_y if t < 1.70 else drop_y
        assert crg_min[1] >= support_y - 0.02, f"FAIL dynamic crane t={t:.2f}s: cargo minY={crg_min[1]:.3f} below support"


def validate_sprites(max_border_alpha_limit=8):
    sm_path = os.path.join(SPRITES_DIR, "index.json")
    assert os.path.exists(sm_path), f"Missing sprites manifest: {sm_path}"
    with open(sm_path, "r", encoding="utf-8") as f:
        sm = json.load(f)
    sprites = sm.get("sprites", {})
    assert len(sprites) >= 8, f"Expected >= 8 sprite sets, got {len(sprites)}"

    for tid in REQUIRED_TURNTABLES:
        assert tid in sprites, f"FAIL sprites/index.json missing core turntable asset '{tid}'"
        dirs = sprites[tid].get("directions", {})
        missing_d = [d for d in REQUIRED_DIRS if d not in dirs]
        assert not missing_d, f"FAIL turntable '{tid}' missing directions: {missing_d}"

    checked = 0
    worst_border = 0
    min_pad = 999
    for sid, info in sprites.items():
        assert info.get("embeddedShadow") is True, f"FAIL sprite '{sid}' missing embeddedShadow: true"
        files = [info["file"]] + list((info.get("directions") or {}).values())
        for rel in files:
            p = os.path.join(SPRITES_DIR, rel)
            assert os.path.exists(p), f"Missing sprite PNG: {p}"
            st = inspect_png_rgba(p)
            checked += 1
            worst_border = max(worst_border, st["max_border_alpha"])
            min_pad = min(min_pad, st["min_subject_margin"])
            assert st["has_transparent"], f"FAIL {rel}: no transparent background pixels"
            assert st["max_border_alpha"] <= max_border_alpha_limit, (
                f"FAIL {rel}: shadow/alpha clipped at border (max_border_alpha={st['max_border_alpha']} > {max_border_alpha_limit})"
            )
            assert st["min_subject_margin"] >= 24, (
                f"FAIL {rel}: subject too close to border (margin={st['min_subject_margin']}px < 24px)"
            )
    return checked, worst_border, min_pad


def check_collision_regressions(stats):
    """Exercise the shipped fixture independently of the caller's layout."""
    with open(DEFAULT_LAYOUT, encoding="utf-8") as f:
        fixture = json.load(f)["placements"]
    assert not check_scene_layout(fixture, stats)
    source = next(p for p in fixture if p.get("connections"))
    plug, (dst_id, socket) = next(iter(source["connections"].items()))
    target = next(p for p in fixture if p["id"] == dst_id)
    pair = [dict(source, id="sender", connections={plug: ["receiver", socket]}),
            dict(target, id="receiver")]
    assert not check_scene_layout(pair, stats)
    # A rigid transform of both machines must not invalidate the joint.
    frame = mat4_rot_y(0.73, (17, 6, -9), 1.5)
    turned = [dict(p, pos=transform_point(frame, p["pos"]), rotY=p.get("rotY", 0) + 0.73,
                   scale=p.get("scale", 1) * 1.5) for p in reversed(pair)]
    assert not check_scene_layout(turned, stats)

    def reject(case, items, reason, shapes=stats):
        errors = check_scene_layout(items, shapes)
        assert any(reason in msg for msg in errors), f"{case} expected {reason}, got {errors}"

    for shift in (0.60, 2.0, -0.60):
        x, y, z = pair[0]["pos"]
        bad = [dict(pair[0], pos=[x + shift, y, z]), pair[1]]
        reject(f"shift {shift}", bad, "socket error")
        if shift > 0:
            reject(f"overlap {shift}", bad, "COLLISION")
    reject("undeclared contact", [dict(pair[0], connections={}), pair[1]], "COLLISION")
    reject("missing socket", [dict(pair[0], connections={plug: ["receiver", "unknown"]}), pair[1]], "invalid socket")
    for flag, value in (("allowTouch", ["receiver"]), ("trimLocalMaxX", 0)):
        reject("bypass", [dict(pair[0], **{flag: value}), pair[1]], "unsafe collision override")

    # Socket origins still coincide. Only a real mesh/envelope check catches these.
    receiver = stats[target["asset"]]
    for field in ("maxDepth", "radius"):
        ports = {**receiver["ports"], socket: dict(receiver["ports"][socket], **{field: 0.025})}
        shapes = {**stats, target["asset"]: dict(receiver, ports=ports)}
        reject(field, pair, "outside socket envelope", shapes)
    # Entire triangle crosses the volume, with all three vertices outside.
    cut = clip_triangle([(-2, 0, 0), (2, 0, 0), (0, 3, 0)], (-1, -1, -1), (1, 1, 1))
    assert cut and all(max(map(abs, v)) <= 1 for v in cut)
    # A vertical pipe with a different connector family and no fixture IDs.
    pipe = {"min": (-.1, -1, -.1), "max": (.1, .4, .1),
            "ports": {"top": {"type": "pipe", "role": "plug"}},
            "empty_nodes": {"Socket_Top": (0, 0, 0)}}
    tank = {"min": (-1, 0, -1), "max": (1, 1, 1),
            "ports": {"base": {"type": "pipe", "role": "socket", "axis": [0, 1, 0],
                               "maxDepth": .2, "radius": .15, "tolerance": .005}},
            "empty_nodes": {"Socket_Base": (0, 0, 0)}}
    vertical = [{"asset": "tube", "id": "up", "pos": [1, 2, 3], "connections": {"top": ["unit", "base"]}},
                {"asset": "tank", "id": "unit", "pos": [1, 2, 3]}]
    shapes = {"tube": pipe, "tank": tank}
    pipe["triangles_xyz"] = [[(-.1, -1, 0), (.1, -1, 0), (0, .15, 0)]]
    assert not check_scene_layout(vertical, shapes)
    pipe["triangles_xyz"][0][2] = (0, .4, 0)
    reject("aligned pipe too deep", vertical, "outside socket envelope", shapes)
    pipe["ports"]["top"]["type"] = "incompatible"
    reject("port type", vertical, "incompatible ports", shapes)
    halls = [p for p in fixture if p["asset"].startswith("industrial-")]
    reject("building overlap", [halls[0], dict(halls[-1], pos=halls[0]["pos"])], "COLLISION")
    print("OK  Socket collision self-tests: rotated/scaled fit, +0.60/+2/-0.60, depth, radius, "
          "crossing triangle, missing link, override bypass and building overlap")


def main():
    ap = argparse.ArgumentParser(description="MapStage 3-Layer Generic GLB, Dynamic & Sprite Validator")
    ap.add_argument("--layout", help="Optional scene layout JSON for Layer 2 collision checking (defaults to git-tracked full generic layout)")
    ap.add_argument("--self-test", action="store_true", help="Run built-in negative collision self-tests")
    ap.add_argument("--skip-sprites", action="store_true", help="Skip 2D/3D PNG pixel border gate")
    args = ap.parse_args()

    manifest_path = os.path.join(MODELS_DIR, "index.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    assets = manifest.get("assets", {})
    assert len(assets) >= 15, f"Expected >= 15 assets, got {len(assets)}"

    stats = {}
    total_prims = total_uvs = total_tris = 0

    # --- LAYER 1: Single-Asset Gate ---
    for aid, info in assets.items():
        glb_path = os.path.join(MODELS_DIR, info["file"])
        assert os.path.exists(glb_path), f"Missing GLB: {glb_path}"
        st = inspect_glb(glb_path, info)
        stats[aid] = st
        total_prims += st["primitives"]
        total_uvs += st["with_uv"]
        total_tris += st["triangles"]

        assert st["primitives"] > 0, f"{aid}: 0 primitives"
        assert st["with_uv"] == st["primitives"], f"FAIL {aid}: UV {st['with_uv']}/{st['primitives']}"
        assert st["primitives"] <= 20, f"FAIL {aid}: too many primitives ({st['primitives']})"

        for mp_key, mp in (info.get("movingParts") or {}).items():
            prefix = mp.get("prefix", "")
            matched_meshes = [m for m in st["mesh_nodes"] if m.startswith(prefix)]
            matched_pivots = [e for e in st["empty_nodes"] if e.startswith(prefix)]
            assert not matched_meshes, (
                f"FAIL {aid}: mesh nodes {matched_meshes} collide with movingParts prefix '{prefix}'"
            )
            if "count" in mp:
                assert len(matched_pivots) == mp["count"], (
                    f"FAIL {aid}: expected {mp['count']} '{prefix}' pivots, found {len(matched_pivots)}"
                )

        if aid in ("container-truck", "haul-truck", "ore-cargo", "sts-crane-portal", "leaching-plant", "industrial-fab", "industrial-port", "rotary-kiln-base"):
            assert abs(st["min"][1]) < 0.01, f"FAIL {aid}: ground contact minY={st['min'][1]:.4f}"

        print(
            f"OK  {aid:24s} | prims={st['primitives']:2d} (UV 100%) | tris={st['triangles']:5d} "
            f"| Y=[{st['min'][1]:+.3f}, {st['max'][1]:+.3f}] | {info['sizeKB']:5.1f} KB"
        )

    # Gear tooth count == gear ratio verification
    kb = assets["rotary-kiln-base"]
    kd = assets["rotary-kiln-drum"]
    kp = assets["rotary-kiln-pinion"]
    tooth_ratio = kd["teeth"] / kp["teeth"]
    assert abs(tooth_ratio - abs(kb["gearRatio"])) < 1e-4, (
        f"FAIL kiln tooth ratio {kd['teeth']}/{kp['teeth']}={tooth_ratio} != |{kb['gearRatio']}|"
    )
    assert kb["tiltRad"] < -0.01, f"FAIL kiln downhill tilt={kb['tiltRad']}"
    print(f"OK  Kiln gear teeth {kd['teeth']}/{kp['teeth']} == |{kb['gearRatio']}| & downhill tilt {kb['tiltRad']} rad")

    # --- LAYER 3A: 25-Step Time-Sampled Dynamic STS Crane Hoist Sweep ---
    sweep_crane_hoist_cycle(assets, stats, samples=25)
    print("OK  Dynamic STS hoist 25-step time sweep (t=0.0..6.0s): zero spreader/trolley/ship/ground collisions")

    # --- LAYER 2: Full Scene Layout Collision Check (defaults to git-tracked full layout) ---
    layout_path = args.layout or DEFAULT_LAYOUT
    with open(layout_path, "r", encoding="utf-8") as f:
        layout = json.load(f)
    placements = layout.get("placements", [])
    if not placements or (not args.layout and len(placements) < 10):
        raise ValueError("Missing placements in scene layout")
    errs = check_scene_layout(placements, stats)
    if errs:
        for e in errs:
            print("FAIL", e, file=sys.stderr)
        sys.exit(1)
    print(f"OK  Full scene layout collision check passed ({len(placements)} placements from {os.path.basename(layout_path)})")

    if args.self_test:
        check_collision_regressions(stats)

    # --- LAYER 3B: Shared 2D/3D Sprite PNG Border & Turntable Gate ---
    if not args.skip_sprites:
        n_png, worst_b, min_pad = validate_sprites(max_border_alpha_limit=8)
        print(
            f"OK  Shared 2D/3D sprites pixel gate: {n_png} PNGs | 4x8 turntables complete "
            f"| maxBorderAlpha={worst_b}/255 (<=8) | minSubjectMargin={min_pad}px (>=24px)"
        )

    print(
        f"\nVALIDATE OK (3-Layer): {len(assets)} GLBs | prims={total_prims} (UV {total_uvs}/{total_prims}) "
        f"| tris={total_tris}"
    )


if __name__ == "__main__":
    main()
