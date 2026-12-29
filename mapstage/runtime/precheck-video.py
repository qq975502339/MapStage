#!/usr/bin/env python3
"""
MapStage 渲染前硬门禁 + 50 帧全片预检拼图器（约 25–40 秒，远快于 4 分钟 MP4 渲染）。

执行三道不可绕过的硬校验：
  1. 静态硬门禁：check-rhythm.mjs --allow-warnings（含字段白名单、长片满配下限、裸图空档、3D 退场/旁白对齐）
     + check-sync.mjs（声画地理对位、0 漏点、0 抢跑、0 孤立脉冲）。
  2. 3D 纸艺白板像素门禁：对 story.panoramas 每段 3D 在 2% / 15% / 50% / 85% / 97% 五个时刻实拍检测，
     若地图画布区近白/空白底色像素占比超过 48%（高空拉远白板穿帮或切屏白屏），直接报错退出。
  3. 50 帧全片预检拼图：自动覆盖每章开头、每张 overlay 中点、每段 media 中点、每段 3D（2%/50%/95%）
     及均匀补检点，输出 3 张高可读接触表（precheck_p1..p3.jpg），渲染 MP4 前逐帧目检清零穿帮。

用法：
  python mapstage/runtime/precheck-video.py \
      --story out/suez-canal/story-suez.json \
      --pack  out/suez-canal/pack-suez.json \
      --out-dir out/suez-canal/_precheck \
      --port 8770
"""
import argparse
import io
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]


def resolve_local(rel):
    for base in (REPO, REPO / "mapstage" / "site"):
        cand = (base / rel.lstrip("/")).resolve()
        if cand.exists():
            return cand
    raise FileNotFoundError(f"找不到文件: {rel}")


def server_alive(base_url):
    try:
        with urllib.request.urlopen(f"{base_url}/host.html", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def ensure_server(port):
    base_url = f"http://127.0.0.1:{port}"
    if server_alive(base_url):
        return base_url, None
    proc = subprocess.Popen(
        ["node", str(REPO / "mapstage" / "site" / "serve.mjs")],
        cwd=str(REPO),
        env={**os.environ, "PORT": str(port)},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(40):
        if server_alive(base_url):
            return base_url, proc
        time.sleep(0.25)
    proc.terminate()
    raise RuntimeError(f"serve.mjs 在端口 {port} 启动失败")


def white_void_ratio(img_bytes):
    """统计画面上半主体区（避开顶栏和底部字幕）的近白/纸板空白像素占比。"""
    im = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    w, h = im.size
    crop = im.crop((int(w * 0.04), int(h * 0.08), int(w * 0.96), int(h * 0.84)))
    crop = crop.resize((180, 260), Image.BILINEAR)
    px = list(crop.getdata())
    # 纯白/浅米纸板底色（高空拉远露白桌面或白屏）
    blank = sum(1 for r, g, b in px if r >= 234 and g >= 230 and b >= 216 and (max(r, g, b) - min(r, g, b)) <= 24)
    return blank / max(1, len(px))


def collect_sample_points(story, pack, target_count=54):
    dur = float(pack.get("duration") or story.get("duration") or 60.0)
    pts = []  # (t, tag)

    def add(t, tag):
        t = max(0.2, min(dur - 0.2, float(t)))
        pts.append((t, tag))

    add(1.0, "open")
    for ch in pack.get("chapters", []):
        add(ch["t0"] + 1.2, f"ch:{ch.get('label', '')[:4]}")
    for p in story.get("panoramas", []):
        span = p["t1"] - p["t0"]
        add(p["t0"] + span * 0.04, f"3D0:{p.get('id', '')[:6]}")
        add(p["t0"] + span * 0.50, f"3Dm:{p.get('id', '')[:6]}")
        add(p["t0"] + span * 0.94, f"3De:{p.get('id', '')[:6]}")
    for m in pack.get("media", []):
        add((m["t0"] + m["t1"]) * 0.5, f"med:{m.get('id', '')[:6]}")
    for o in pack.get("overlays", []):
        add((o["t0"] + o["t1"]) * 0.5, f"ov:{o.get('kind', '')[:6]}")
    for b in pack.get("bubbles", []):
        add((b["t0"] + b["t1"]) * 0.5, f"bub:{b.get('id', '')[:5]}")

    pts.sort(key=lambda x: x[0])
    # 去重过密点（间距 < 3.2s 时保留 3D/media/ov 优先）
    pruned = []
    for t, tag in pts:
        if pruned and (t - pruned[-1][0]) < 3.2 and not tag.startswith(("3D", "med:")):
            continue
        pruned.append((t, tag))

    # 若相邻间隔 > 9.5s，自动补检中间帧
    filled = []
    for idx, item in enumerate(pruned):
        filled.append(item)
        if idx + 1 < len(pruned):
            t0, t1 = item[0], pruned[idx + 1][0]
            if t1 - t0 > 9.5:
                n_mid = int((t1 - t0) // 7.5)
                for k in range(1, n_mid + 1):
                    filled.append((t0 + (t1 - t0) * k / (n_mid + 1), "fill"))

    # 均匀补足到目标帧数范围（最多 54 帧 = 3 张 6x3 拼图）
    filled.sort(key=lambda x: x[0])
    if len(filled) > target_count:
        # 优先保留 3D 与 media，其余均匀抽样
        must = [x for x in filled if x[1].startswith(("3D", "med:", "open"))]
        rest = [x for x in filled if not x[1].startswith(("3D", "med:", "open"))]
        need = max(0, target_count - len(must))
        if need and rest:
            step = len(rest) / float(need)
            picked = [rest[int(i * step)] for i in range(need)]
        else:
            picked = []
        filled = sorted(must + picked, key=lambda x: x[0])
    return filled


def main():
    ap = argparse.ArgumentParser(description="MapStage 渲染前硬门禁 + 50 帧全片预检拼图器")
    ap.add_argument("--story", required=True)
    ap.add_argument("--pack", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--height", type=int, default=1280)
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--max-void", type=float, default=0.48, help="3D 全景允许的最大空白底色占比")
    ap.add_argument("--skip-static", action="store_true", help="仅跳过静态检查（调试用）")
    args = ap.parse_args()

    story_fs = resolve_local(args.story)
    pack_fs = resolve_local(args.pack)
    story = json.loads(story_fs.read_text(encoding="utf-8"))
    pack = json.loads(pack_fs.read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. 静态硬门禁
    if not args.skip_static:
        for label, cmd in [
            ("check-rhythm(硬门禁)", ["node", str(REPO / "mapstage" / "runtime" / "check-rhythm.mjs"), str(pack_fs), "--story", str(story_fs), "--allow-warnings"]),
            ("check-sync(音画对位)", ["node", str(REPO / "mapstage" / "runtime" / "check-sync.mjs"), str(pack_fs), "--story", str(story_fs)]),
        ]:
            cmd.extend(["--viewport", f"{args.width}x{args.height}"])
            r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
            print(f"=== {label} ===")
            if r.stdout.strip():
                print(r.stdout.strip())
            if r.returncode != 0:
                if r.stderr.strip():
                    print(r.stderr.strip())
                print(f"[FAIL] 静态硬门禁未通过: {label}")
                sys.exit(1)

    base_url, server_proc = ensure_server(args.port)
    url = f"{base_url}/pack.html?story={args.story.lstrip('/')}&pack={args.pack.lstrip('/')}"
    samples = collect_sample_points(story, pack, target_count=54)
    panoramas = story.get("panoramas", [])
    void_failures = []
    page_errors = []
    frames = []

    t0 = time.time()
    try:
        chrome_args = ["--enable-webgl", "--ignore-gpu-blocklist"]
        if sys.platform == "win32":
            chrome_args += ["--use-gl=angle", "--use-angle=d3d11"]
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="chrome", headless=True, args=chrome_args)
            ctx = browser.new_context(viewport={"width": args.width, "height": args.height}, device_scale_factor=1.0)
            page = ctx.new_page()
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.wait_for_function("() => window.__mapstageReady === true || !!window.__mapstageError", timeout=120000)
            boot_err = page.evaluate("() => window.__mapstageError || ''")
            if boot_err:
                raise RuntimeError(f"页面启动失败: {boot_err}")

            # 2. 3D 纸艺白板像素门禁（每段 3D 采 5 点：2%/15%/50%/85%/97%）
            for pano in panoramas:
                pid = pano.get("id", "pano")
                span = float(pano["t1"]) - float(pano["t0"])
                ratios = []
                for frac in (0.02, 0.15, 0.50, 0.85, 0.97):
                    ts = float(pano["t0"]) + span * frac
                    page.evaluate(f"async () => {{ await window.__mapstageSeek({ts:.3f}); }}")
                    page.wait_for_timeout(180)
                    raw = page.screenshot(type="jpeg", quality=85)
                    vr = white_void_ratio(raw)
                    ratios.append((frac, ts, vr))
                    if vr > args.max_void:
                        fp_bad = out_dir / f"FAIL_3d_void_{pid}_{int(frac*100):02d}pct.jpg"
                        fp_bad.write_bytes(raw)
                        void_failures.append(f"3D[{pid}] @{ts:.1f}s ({int(frac*100)}%) 空白底色占比 {vr*100:.1f}% > {args.max_void*100:.0f}% ({fp_bad.name})")
                summary = ", ".join(f"{int(f*100)}%={v*100:.1f}%" for f, _, v in ratios)
                print(f"[3D-void-check] {pid}: {summary}", flush=True)

            # 3. 50 帧全片预检抽帧
            for i, (ts, tag) in enumerate(samples):
                page.evaluate(f"async () => {{ await window.__mapstageSeek({ts:.3f}); }}")
                page.wait_for_timeout(120)
                raw = page.screenshot(type="jpeg", quality=85)
                frames.append((i, ts, tag, raw))

            ctx.close()
            browser.close()
    finally:
        if server_proc is not None:
            server_proc.terminate()

    # 拼成 3 张 6x3 预检拼图（每张 18 帧）
    sheet_paths = []
    cols, rows = 6, 3
    tw, th = 240, 427
    for part in range((len(frames) + 17) // 18):
        chunk = frames[part * 18:(part + 1) * 18]
        sheet = Image.new("RGB", (cols * tw, rows * th), (18, 18, 18))
        for j, (idx, ts, tag, raw) in enumerate(chunk):
            im = Image.open(io.BytesIO(raw)).resize((tw, th), Image.LANCZOS)
            d = ImageDraw.Draw(im)
            mm, ss = int(ts // 60), int(ts % 60)
            lbl = f"p{idx:02d} {mm:02d}:{ss:02d} {tag}"
            d.rectangle([0, 0, min(tw, len(lbl) * 7 + 12), 20], fill=(0, 0, 0))
            d.text((4, 4), lbl, fill=(255, 224, 90))
            sheet.paste(im, ((j % cols) * tw, (j // cols) * th))
        sp = out_dir / f"precheck_p{part + 1}.jpg"
        sheet.save(sp, quality=86)
        sheet_paths.append(sp)

    el = time.time() - t0
    print(f"[precheck] {len(frames)} frames -> {[p.name for p in sheet_paths]} in {el:.1f}s", flush=True)
    if page_errors:
        print(f"[FAIL] 页面 JS 报错: {page_errors}")
        sys.exit(1)
    if void_failures:
        print("[FAIL] 3D 全景存在大面积空白/高空拉远穿帮：")
        for vf in void_failures:
            print("  - " + vf)
        sys.exit(1)
    print("[precheck] ALL HARD GATES PASSED!")


if __name__ == "__main__":
    main()
