#!/usr/bin/env python3
"""
MapStage 长片局部重渲与无缝拼接器（只重渲改动的时间段，秒级拼回完整成片）。

用法示例：
  1. 按 review.html 导出的审片 JSON 自动局部重渲：
     python mapstage/runtime/patch-video.py ^
       --base out/siberian-rail-complete.mp4 ^
       --story examples/story-siberian-rail-full.json ^
       --pack examples/pack-siberian-rail-full.json ^
       --review out/reviews/siberian-rail-full.json ^
       --out out/siberian-rail-patched.mp4

  2. 手动指定改动时间段（支持秒或 mm:ss）：
     python mapstage/runtime/patch-video.py ^
       --base out/siberian-rail-complete.mp4 ^
       --story examples/story-siberian-rail-full.json ^
       --pack examples/pack-siberian-rail-full.json ^
       --ranges 00:20-00:26,105-128,162-172 ^
       --out out/siberian-rail-patched.mp4
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def find_bin(name: str) -> str:
    exe = shutil.which(name)
    if exe:
        return exe
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob(f"{name}.exe"):
            return str(p)
    raise FileNotFoundError(f"未找到 {name}，请将其加入 PATH 或安装 Gyan.FFmpeg")


def parse_ts(raw: str) -> float:
    s = raw.strip()
    if ":" in s:
        parts = [float(x) for x in s.split(":")]
        if len(parts) == 2:
            return parts[0] * 60.0 + parts[1]
        if len(parts) == 3:
            return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]
    return float(s)


def parse_ranges_str(spec: str):
    out = []
    for tok in spec.split(","):
        tok = tok.strip()
        if not tok:
            continue
        if "-" not in tok:
            t = parse_ts(tok)
            out.append((t - 1.5, t + 2.5))
        else:
            a, b = tok.split("-", 1)
            out.append((parse_ts(a), parse_ts(b)))
    return out


def load_ranges_from_review(review_path: Path):
    data = json.loads(review_path.read_text(encoding="utf-8"))
    notes = data.get("notes") or []
    out = []
    for n in notes:
        if n.get("resolved"):
            continue
        a = n.get("t0", float(n.get("t", 0)) - 1.5)
        b = n.get("t1", float(n.get("t", 0)) + 2.5)
        out.append((float(a), float(b)))
    return out


def merge_ranges(raw_ranges, duration: float, pad: float = 0.4, merge_gap: float = 2.0):
    norm = []
    for a, b in raw_ranges:
        lo = max(0.0, min(duration, float(a) - pad))
        hi = max(0.0, min(duration, float(b) + pad))
        if hi - lo < 0.2:
            hi = min(duration, lo + 0.5)
        if hi > lo:
            norm.append([round(lo, 3), round(hi, 3)])
    if not norm:
        return []
    norm.sort(key=lambda x: x[0])
    merged = [norm[0]]
    for a, b in norm[1:]:
        if a <= merged[-1][1] + merge_gap:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    return [(round(a, 3), round(b, 3)) for a, b in merged]


def probe_video(ffprobe: str, path: Path):
    cmd = [
        ffprobe, "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate:format=duration",
        "-of", "json", str(path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffprobe 失败: {res.stderr[-300:]}")
    info = json.loads(res.stdout)
    st = info["streams"][0]
    w = int(st["width"])
    h = int(st["height"])
    fr = st["r_frame_rate"]
    if "/" in fr:
        num, den = fr.split("/")
        fps = int(round(float(num) / max(1.0, float(den))))
    else:
        fps = int(round(float(fr)))
    dur = float(info["format"]["duration"])
    return {"width": w, "height": h, "fps": fps, "duration": dur}


def main():
    ap = argparse.ArgumentParser(description="MapStage 局部重渲 + FFmpeg 无缝拼接器")
    ap.add_argument("--base", required=True, help="已有成片 MP4 路径")
    ap.add_argument("--story", required=True, help="story.json 相对站点根路径")
    ap.add_argument("--pack", default="", help="pack.json 相对站点根路径")
    ap.add_argument("--ranges", default="", help="逗号分隔改动区间，如 20-26,01:45-02:05")
    ap.add_argument("--review", default="", help="review.html 导出的审片 JSON 路径")
    ap.add_argument("--audio", default="", help="可选替换音轨（不传则直接无损复用 --base 原音轨）")
    ap.add_argument("--out", required=True, help="输出拼接后的完整 MP4 路径")
    ap.add_argument("--pad", type=float, default=0.4, help="每段两端自动扩边秒数（默认 0.4s）")
    ap.add_argument("--merge-gap", type=float, default=2.0, help="相邻区间间隔小于该值自动合并（默认 2.0s）")
    ap.add_argument("--crf", type=int, default=18)
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--dry-run", action="store_true", help="只打印局部重渲计划与耗时节省，不实际渲染")
    args = ap.parse_args()

    ffmpeg = find_bin("ffmpeg")
    ffprobe = find_bin("ffprobe")
    base_mp4 = Path(args.base).resolve()
    out_mp4 = Path(args.out).resolve()
    if not base_mp4.exists():
        raise FileNotFoundError(f"找不到基准视频: {base_mp4}")

    meta = probe_video(ffprobe, base_mp4)
    dur = meta["duration"]
    fps = meta["fps"]
    W, H = meta["width"], meta["height"]

    raw_ranges = []
    if args.ranges:
        raw_ranges.extend(parse_ranges_str(args.ranges))
    if args.review:
        raw_ranges.extend(load_ranges_from_review(Path(args.review).resolve()))

    dirty = merge_ranges(raw_ranges, dur, pad=args.pad, merge_gap=args.merge_gap)
    if not dirty:
        print("[patch] 没有待重渲的未解决区间，无需处理。")
        return

    dirty_sec = sum(b - a for a, b in dirty)
    saved_pct = max(0.0, (1.0 - dirty_sec / max(0.1, dur)) * 100.0)
    print(f"[plan] 基准视频: {base_mp4.name} ({W}x{H} @ {fps}fps, {dur:.2f}s)")
    print(f"[plan] 仅局部重渲 {len(dirty)} 段，共 {dirty_sec:.2f}s（省去 {saved_pct:.1f}% 重渲时间！）:")
    for i, (a, b) in enumerate(dirty, 1):
        print(f"  段 #{i}: {a:6.2f}s -> {b:6.2f}s ({b - a:5.2f}s)")

    if args.dry_run:
        return

    t0_wall = time.time()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="ms_patch_") as td:
        tmp_dir = Path(td)
        patch_files = []
        for idx, (a, b) in enumerate(dirty, 1):
            seg_mp4 = tmp_dir / f"patch_{idx:02d}.mp4"
            cmd = [
                sys.executable, str(REPO / "mapstage" / "runtime" / "render-video.py"),
                "--story", args.story,
                "--from", f"{a:.3f}",
                "--to", f"{b:.3f}",
                "--width", str(W),
                "--height", str(H),
                "--fps", str(fps),
                "--crf", str(args.crf),
                "--fast",
                "--port", str(args.port),
                "--out", str(seg_mp4),
            ]
            if args.pack:
                cmd += ["--pack", args.pack]
            print(f"\n[render {idx}/{len(dirty)}] {a:.2f}s -> {b:.2f}s ...", flush=True)
            res = subprocess.run(cmd)
            if res.returncode != 0:
                raise RuntimeError(f"局部段 #{idx} 渲染失败")
            patch_files.append((a, b, seg_mp4))

        # 构造精准帧级拼接图：原片未改动段 + 新渲染局部段交替拼接，音频直接无损复用
        ff_cmd = [ffmpeg, "-y", "-i", str(base_mp4)]
        for _, _, pf in patch_files:
            ff_cmd += ["-i", str(pf)]
        audio_input_idx = 0
        if args.audio:
            audio_input_idx = 1 + len(patch_files)
            ff_cmd += ["-i", str(Path(args.audio).resolve())]

        filters = []
        concat_inputs = []
        seg_id = 0
        cursor = 0.0
        for p_idx, (a, b, _) in enumerate(patch_files):
            if a - cursor > 0.02:
                filters.append(
                    f"[0:v]trim=start={cursor:.4f}:end={a:.4f},setpts=PTS-STARTPTS,fps={fps},format=yuv420p[s{seg_id}]"
                )
                concat_inputs.append(f"[s{seg_id}]")
                seg_id += 1
            in_i = p_idx + 1
            seg_dur = b - a
            filters.append(
                f"[{in_i}:v]trim=start=0:end={seg_dur:.4f},setpts=PTS-STARTPTS,fps={fps},format=yuv420p[s{seg_id}]"
            )
            concat_inputs.append(f"[s{seg_id}]")
            seg_id += 1
            cursor = b
        if dur - cursor > 0.02:
            filters.append(
                f"[0:v]trim=start={cursor:.4f}:end={dur:.4f},setpts=PTS-STARTPTS,fps={fps},format=yuv420p[s{seg_id}]"
            )
            concat_inputs.append(f"[s{seg_id}]")
            seg_id += 1

        filters.append("".join(concat_inputs) + f"concat=n={len(concat_inputs)}:v=1:a=0[vout]")
        fc = ";".join(filters)

        ff_cmd += [
            "-filter_complex", fc,
            "-map", "[vout]",
            "-map", f"{audio_input_idx}:a:0",
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", str(args.crf),
            "-c:a", "copy" if not args.audio else "aac",
        ]
        if args.audio:
            ff_cmd += ["-profile:a", "aac_low", "-ar", "44100", "-ac", "2", "-b:a", "192k"]
        ff_cmd += ["-shortest", "-movflags", "+faststart", str(out_mp4)]

        print(f"\n[splice] 正在无缝拼接 {len(concat_inputs)} 个分段并复用原音轨...", flush=True)
        ff_log = tmp_dir / "splice.log"
        with open(ff_log, "wb") as lf:
            res = subprocess.run(ff_cmd, stdout=subprocess.DEVNULL, stderr=lf)
        if res.returncode != 0:
            err = ff_log.read_text(encoding="utf-8", errors="ignore")[-500:]
            raise RuntimeError(f"FFmpeg 拼接失败: {err}")

    el = time.time() - t0_wall
    mb = out_mp4.stat().st_size / (1024 * 1024)
    print(f"[done] 局部返修完成 -> {out_mp4} ({mb:.2f} MB, 耗时 {el:.1f}s，原全片重渲需约 31 分钟)")


if __name__ == "__main__":
    main()
