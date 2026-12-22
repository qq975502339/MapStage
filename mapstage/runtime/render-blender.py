#!/usr/bin/env python3
"""
render-blender.py — MapStage Blender 5.3 电影级 3D 镜头批量渲染器

功能：
  1. 自动发现本机 Blender 5.x（优先 --blender / $BLENDER_BIN / 桌面 Blender*.lnk / D:\\Blender\\blender.exe / PATH）。
  2. 读取 story.json 的 `cutscenes[]`（所有 `engine === "blender"` 的 3D 电影片段），按真实经纬度自动拉取并缓存
     AWS Terrarium 16-bit 高程 DEM 与 EOX Sentinel-2 无云卫星图到 `out/_tile_cache/`。
  3. 调起 Blender 5.3 + RTX GPU（Cycles OptiX / EEVEE）批量渲染电影级 3D 帧序列，并用 FFmpeg 压成对应
     `out/clips/<story-id>/<clip-id>.mp4`，自动回写或供 pack.html / render-video.py 无缝合成！

用法：
  python mapstage/runtime/render-blender.py --story mapstage/site/examples/story-siberian-rail-3d.json
  python mapstage/runtime/render-blender.py --story ... --still              # 每段只渲 1 张电影关键帧质检（仅需几秒）
  python mapstage/runtime/render-blender.py --story ... --engine eevee     # 用 Blender 5.3 EEVEE 光追极速出片
"""

import argparse
import io
import json
import math
import os
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_PY = Path(__file__).resolve().parent / "blender_engine.py"
CACHE_DIR = REPO_ROOT / "out" / "_tile_cache"


def find_blender(explicit=None):
    if explicit and Path(explicit).exists():
        return str(Path(explicit))
    env_bin = os.environ.get("BLENDER_BIN")
    if env_bin and Path(env_bin).exists():
        return env_bin
    for cand in [
        r"D:\Blender\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 5.0\blender.exe",
        r"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe",
    ]:
        if Path(cand).exists():
            return cand
    found = shutil.which("blender")
    if found:
        return found
    # Windows 桌面快捷方式自动探测
    if os.name == "nt":
        desk = Path(os.path.expanduser("~")) / "Desktop"
        for lnk in sorted(desk.glob("Blender*.lnk"), reverse=True):
            try:
                cmd = f'$s=(New-Object -ComObject WScript.Shell).CreateShortcut("{lnk}").TargetPath; Write-Output $s'
                out = subprocess.check_output(["powershell", "-NoProfile", "-Command", cmd], text=True).strip()
                if out:
                    p = Path(out)
                    if p.name.lower() == "blender-launcher.exe" and (p.parent / "blender.exe").exists():
                        return str(p.parent / "blender.exe")
                    if p.exists():
                        return str(p)
            except Exception:
                pass
    raise RuntimeError("未找到本机 Blender 可执行文件；请传 --blender <路径> 或设置 BLENDER_BIN")


def find_ffmpeg():
    f = shutil.which("ffmpeg")
    if f:
        return f
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        raise RuntimeError("未找到 ffmpeg")


def deg2tile(lng, lat, z):
    n = 2 ** z
    x = int((lng + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return x, y


def tile2deg(x, y, z):
    n = 2 ** z
    lng = x / n * 360.0 - 180.0
    lat = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    return lng, lat


def fetch_cached_tile(kind, z, x, y, url):
    fp = CACHE_DIR / kind / str(z) / str(x) / f"{y}.bin"
    if fp.exists() and fp.stat().st_size > 256:
        return fp.read_bytes()
    fp.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "MapStage-Blender/1.0"})
    with urllib.request.urlopen(req, timeout=15) as r:
        data = r.read()
    fp.write_bytes(data)
    return data


def build_region_dem_and_sat(center, z, radius, work_dir, need_sat=True):
    cx, cy = deg2tile(center[0], center[1], z)
    span = radius * 2 + 1
    dem_mosaic = Image.new("RGB", (256 * span, 256 * span))
    sat_mosaic = Image.new("RGB", (256 * span, 256 * span)) if need_sat else None

    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            tx, ty = cx + dx, cy + dy
            dem_url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png"
            d_bytes = fetch_cached_tile("terrarium", z, tx, ty, dem_url)
            dem_mosaic.paste(Image.open(io.BytesIO(d_bytes)).convert("RGB"), ((dx + radius) * 256, (dy + radius) * 256))
            if need_sat:
                sat_url = f"https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{ty}/{tx}.jpg"
                s_bytes = fetch_cached_tile("s2cloudless", z, tx, ty, sat_url)
                sat_mosaic.paste(Image.open(io.BytesIO(s_bytes)).convert("RGB"), ((dx + radius) * 256, (dy + radius) * 256))

    west, north = tile2deg(cx - radius, cy - radius, z)
    east, south = tile2deg(cx + radius + 1, cy + radius + 1, z)

    w, h = dem_mosaic.size
    px = dem_mosaic.load()
    elevs = [((px[i, j][0] * 256.0 + px[i, j][1] + px[i, j][2] / 256.0) - 32768.0) for j in range(h) for i in range(w)]
    e_min = min(elevs)
    e_max = max(elevs)
    e_span = max(1.0, e_max - e_min)

    hm = Image.new("I;16", (w, h))
    hm.putdata([int(max(0, min(65535, (e - e_min) / e_span * 65535.0))) for e in elevs])
    # Blender UV V=0 在底部、V=1 在顶部，而瓦片图像 y=0 在北方顶部，垂直翻转使 UV 与真实南北完全对齐
    dem_path = work_dir / "dem16.png"
    sat_path = work_dir / "sat.jpg"
    hm.save(dem_path)
    if sat_mosaic is not None:
        sat_mosaic.save(sat_path, quality=95)
    return {
        "bounds": [west, south, east, north],
        "elevMin": e_min,
        "elevMax": e_max,
        "demPath": str(dem_path),
        "satPath": str(sat_path) if sat_mosaic is not None else "",
    }


def main():
    ap = argparse.ArgumentParser(description="MapStage Blender 5.3 电影级 3D 片段批量渲染器")
    ap.add_argument("--story", required=True, help="story.json 路径")
    ap.add_argument("--blender", default=None, help="Blender 可执行文件路径")
    ap.add_argument("--engine", choices=["cycles", "eevee"], default="cycles", help="cycles（OptiX 光追）或 eevee")
    ap.add_argument("--samples", type=int, default=20, help="采样数（Cycles OptiX 推荐 16-32）")
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--height", type=int, default=960)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--still", action="store_true", help="每段只渲 1 张中段静帧用于快速质检")
    ap.add_argument("--only", default=None, help="仅渲染指定 id 的 cutscene")
    ap.add_argument("--skip-existing", action="store_true", help="已有 mp4 则跳过")
    args = ap.parse_args()

    story_path = Path(args.story).resolve()
    story = json.loads(story_path.read_text(encoding="utf-8"))
    story_id = story.get("id") or story_path.stem
    cutscenes = [c for c in (story.get("cutscenes") or []) if c.get("engine") == "blender"]
    if args.only:
        cutscenes = [c for c in cutscenes if c.get("id") == args.only]
    if not cutscenes:
        print("[blender] story 中没有 engine='blender' 的 cutscenes，无需渲染。")
        return

    blender_bin = find_blender(args.blender)
    ffmpeg_bin = find_ffmpeg()
    clips_dir = REPO_ROOT / "out" / "clips" / story_id
    clips_dir.mkdir(parents=True, exist_ok=True)
    print(f"[blender] bin={blender_bin} | engine={args.engine} | clips={len(cutscenes)}", flush=True)

    # 索引 story 的 routes 与 sites 供 cutscene actors 直接按 route/site 引用
    sites_by_id = {s["id"]: s["lngLat"] for s in (story.get("sites") or []) if "id" in s and "lngLat" in s}
    routes_by_id = {}
    for r in (story.get("routes") or []):
        c = r.get("coords") or ([sites_by_id[k] for k in r.get("via", []) if k in sites_by_id] if r.get("via") else None)
        if c and len(c) >= 2:
            routes_by_id[r["id"]] = c

    for idx, cs in enumerate(cutscenes, 1):
        cid = cs["id"]
        t0, t1 = float(cs["t0"]), float(cs["t1"])
        dur = max(0.5, t1 - t0)
        out_mp4 = clips_dir / f"{cid}.mp4"
        out_still = clips_dir / f"{cid}_still.png"
        if args.skip_existing and not args.still and out_mp4.exists() and out_mp4.stat().st_size > 10000:
            print(f"  [{idx}/{len(cutscenes)}] skip existing {out_mp4}", flush=True)
            continue

        work_dir = clips_dir / f"_work_{cid}"
        work_dir.mkdir(parents=True, exist_ok=True)
        center = cs["center"]
        tile_z = int(cs.get("tileZoom", 10))
        tile_r = int(cs.get("tileRadius", 1))
        print(f"  [{idx}/{len(cutscenes)}] {cid} ({t0:.1f}-{t1:.1f}s, mood={cs.get('mood','golden')}) fetching DEM+Sat z={tile_z}...", flush=True)
        geo = build_region_dem_and_sat(center, tile_z, tile_r, work_dir, need_sat=not cs.get("pureHistorical", False))

        # 展开 cutscene 内的 actors 坐标与局部时间
        actors_out = []
        for a in (cs.get("actors") or []):
            aa = dict(a)
            if "route" in aa and aa["route"] in routes_by_id and "coords" not in aa:
                aa["coords"] = routes_by_id[aa["route"]]
            if "site" in aa and aa["site"] in sites_by_id and "lngLat" not in aa:
                aa["lngLat"] = sites_by_id[aa["site"]]
            if isinstance(aa.get("from"), str) and aa["from"] in sites_by_id:
                aa["from"] = sites_by_id[aa["from"]]
            if isinstance(aa.get("to"), str) and aa["to"] in sites_by_id:
                aa["to"] = sites_by_id[aa["to"]]
            actors_out.append(aa)

        frames_dir = work_dir / "frames"
        if frames_dir.exists() and not args.still:
            shutil.rmtree(frames_dir)

        job = {
            "id": cid,
            "engine": cs.get("renderEngine") or args.engine,
            "samples": int(cs.get("samples") or args.samples),
            "width": args.width,
            "height": args.height,
            "fps": args.fps,
            "duration": dur,
            "mood": cs.get("mood", "golden"),
            "pureHistorical": bool(cs.get("pureHistorical", False)),
            "hasWater": cs.get("hasWater", True),
            "waterElevM": cs.get("waterElevM"),
            "dispStrength": float(cs.get("dispStrength", 5.2)),
            "treeCount": int(cs.get("treeCount", 1500)),
            "seed": int(cs.get("seed", 2026 + idx)),
            "camera": cs.get("camera") or {},
            "actors": actors_out,
            "framesDir": str(frames_dir),
            "outStill": str(out_still),
            "stillFrame": max(1, int(round(dur * args.fps * 0.55))) if args.still else None,
        }
        job.update(geo)
        job_path = work_dir / "job.json"
        job_path.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")

        cmd = [blender_bin, "--background", "--python", str(ENGINE_PY), "--", str(job_path)]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            print(res.stdout[-1200:])
            print(res.stderr[-1200:])
            raise RuntimeError(f"Blender 渲染失败：{cid}")
        for line in res.stdout.splitlines():
            if "[blender]" in line:
                print("   ", line, flush=True)

        if not args.still:
            # 用 FFmpeg 将 PNG 序列压成高画质 H.264 MP4
            ff_cmd = [
                ffmpeg_bin, "-y",
                "-framerate", str(args.fps),
                "-i", str(frames_dir / "f_%04d.png"),
                "-c:v", "libx264", "-preset", "medium", "-crf", "17",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                str(out_mp4),
            ]
            ff = subprocess.run(ff_cmd, capture_output=True, text=True)
            if ff.returncode != 0:
                raise RuntimeError(f"FFmpeg 编码失败：{ff.stderr[-500:]}")
            mb = out_mp4.stat().st_size / (1024 * 1024)
            print(f"  [done] {out_mp4} ({mb:.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
