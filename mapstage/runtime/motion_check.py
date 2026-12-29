#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MapStage 光流静止率与镜头运动硬质检（对齐 wallstreet-explainer/scripts/motion_check.py）。

用法：
  python mapstage/runtime/motion_check.py out/demo.mp4 [--top 0.58] [--from 0 --to 999] [--enforce]

说明：
  - 默认用 ffprobe 读取真实帧率（支持 24fps / 30fps），按 320 宽灰度采样上 `--top` 区域（9:16 分屏默认 0.58 避开字幕与底部主持）。
  - Farneback 光流 + 仿射拟合残差，输出与 wallstreet-explainer 参考片完全同口径的量化指标。
  - 开启 `--enforce` 时，若「画面完全不动的时间 > 0.29」或「定住超过 2 秒 > 1.2 次/分」直接退出码 1 拒绝交片。
"""
import argparse
import shutil
import subprocess
import sys
import numpy as np
import cv2

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REF = {
    "still": (0.149, 0.287, "画面完全不动的时间"),
    "hold2": (0.64, 1.0, "定住超过 2 秒（次/分）"),
    "cam": (0.213, 0.271, "镜头在动的时间"),
    "layer": (0.09, 0.123, "有前后层的镜头运动"),
    "nonuni": (0.52, 0.62, "镜头动时各处动得不一样"),
    "pushpull": (1.3, 2.9, "往里推 : 往外拉"),
    "zoom": (2.8, 3.6, "慢漂速度（缩放 %/秒）"),
}


def find_bin(name):
    exe = shutil.which(name)
    if exe:
        return exe
    import os
    from pathlib import Path
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob(f"{name}.exe"):
            return str(p)
    return name


def probe_fps(src):
    try:
        ffprobe = find_bin("ffprobe")
        out = subprocess.check_output(
            [ffprobe, "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", str(src)],
            text=True, timeout=10,
        ).strip()
        if "/" in out:
            n, d = out.split("/", 1)
            val = float(n) / max(1.0, float(d))
        else:
            val = float(out)
        if 10.0 <= val <= 120.0:
            return val
    except Exception:
        pass
    return 24.0


def measure(src, top=0.58, t0=0.0, t1=1e9):
    ffmpeg = find_bin("ffmpeg")
    fps = probe_fps(src)
    W, H = 320, 180
    h = max(24, int(H * top))
    cmd = [ffmpeg, "-v", "error", "-ss", str(t0), "-i", str(src)]
    if t1 < 1e8:
        cmd += ["-t", str(max(0.1, t1 - t0))]
    cmd += ["-vf", f"scale={W}:{H},format=gray", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)

    ys, xs = np.mgrid[6:h - 6:8, 6:W - 6:8]
    X = (xs - W / 2).ravel().astype(np.float32)
    Y = (ys - h / 2).ravel().astype(np.float32)
    A = np.zeros((2 * len(X), 4), np.float32)
    A[0::2, 0] = X
    A[0::2, 1] = -Y
    A[0::2, 2] = 1
    A[1::2, 0] = Y
    A[1::2, 1] = X
    A[1::2, 3] = 1

    rows = []
    prev = None
    while True:
        b = p.stdout.read(W * H)
        if len(b) < W * H:
            break
        g = np.frombuffer(b, np.uint8).reshape(H, W)[:h]
        if prev is not None:
            diff = float(np.abs(g.astype(np.int16) - prev).mean())
            fl = cv2.calcOpticalFlowFarneback(prev, g, None, 0.5, 3, 15, 3, 5, 1.2, 0)
            u = fl[ys, xs, 0].ravel()
            v = fl[ys, xs, 1].ravel()
            tex = np.hypot(cv2.Sobel(prev, cv2.CV_32F, 1, 0), cv2.Sobel(prev, cv2.CV_32F, 0, 1))[ys, xs].ravel() > 20
            mag = float(np.hypot(u, v)[tex].mean()) if tex.sum() > 20 else 0.0
            if tex.sum() > 30:
                idx = np.where(tex)[0]
                Ai = A.reshape(-1, 2, 4)[idx].reshape(-1, 4)
                bi = np.stack([u[idx], v[idx]], 1).ravel()
                Af, bf = Ai, bi
                for _ in range(3):
                    sol, *_ = np.linalg.lstsq(Ai, bi, rcond=None)
                    rn = np.hypot(*(Ai @ sol - bi).reshape(-1, 2).T)
                    keep = rn < max(0.3, np.percentile(rn, 70) * 2)
                    if keep.all():
                        break
                    Ai = Ai.reshape(-1, 2, 4)[keep].reshape(-1, 4)
                    bi = bi.reshape(-1, 2)[keep].ravel()
                rn = np.hypot(*(Af @ sol - bf).reshape(-1, 2).T)
                res = float(rn.mean())
                fit = float((rn < 0.5).mean())
                z, _, tx, ty = sol
            else:
                z = tx = ty = res = 0.0
                fit = 1.0
            rows.append((diff, z, np.hypot(tx, ty) * 6, mag, res, fit))
        prev = g.copy()
    p.wait()
    if not rows:
        raise RuntimeError(f"无法读取视频帧: {src}")

    r = np.array(rows)
    n = len(r)
    diff, zoom, tr, mag, res, fit = r.T
    cut = np.zeros(n, bool)
    last = -9
    for i in range(n):
        nb = np.median(np.r_[diff[max(0, i - 6):i], diff[i + 1:i + 7]])
        if diff[i] > 6 and diff[i] > 3 * nb + 2 and fit[i] < 0.7 and i - last > 4:
            cut[i] = True
            last = i
    cam = (fit > 0.5) & ~cut & ((np.abs(zoom) > 0.0007) | (tr > 1.2))
    still = (mag < 0.04) & ~cut

    def runs(m):
        o = []
        s = None
        for i, x in enumerate(np.r_[m, False]):
            if x and s is None:
                s = i
            if not x and s is not None:
                o.append((s / fps, (i - s) / fps))
                s = None
        return o

    holds = runs(still)
    mins = max(1e-3, n / fps / 60.0)
    zin = ((zoom > 0.0007) & cam).sum()
    zout = ((zoom < -0.0007) & cam).sum()

    # 局部低活性检测（识破微弱 push 假动态）：单帧既无显著像素变化(diff<0.65)又无显著光流(mag<0.08)且无前景视差(res<0.06)
    dead = (diff < 0.65) & (mag < 0.08) & (res < 0.06) & ~cut
    win_f = max(1, int(round(4.0 * fps)))
    step_f = max(1, int(round(0.5 * fps)))
    worst_win_dead = 0.0
    worst_win_span = (0.0, 0.0)
    if n >= win_f:
        for i0 in range(0, n - win_f + 1, step_f):
            ratio = float(dead[i0:i0 + win_f].mean())
            if ratio > worst_win_dead:
                worst_win_dead = ratio
                worst_win_span = (round(i0 / fps + t0, 1), round((i0 + win_f) / fps + t0, 1))
    else:
        worst_win_dead = float(dead.mean())
        worst_win_span = (round(t0, 1), round(t0 + n / fps, 1))

    tail_f = max(1, int(round(min(8.0, n / fps) * fps)))
    tail_dead = float(dead[-tail_f:].mean())

    return {
        "fps": fps,
        "duration": n / fps,
        "still": float(still.mean()),
        "hold2": float(sum(1 for _, d in holds if d > 2.0) / mins),
        "cam": float(cam.mean()),
        "layer": float((cam & (res > 0.25)).mean()),
        "nonuni": float(np.median(res[cam] / np.maximum(mag[cam], 1e-3))) if cam.any() else 0.0,
        "pushpull": float(zin / max(1, zout)),
        "zoom": float(np.median(np.abs(zoom[cam]))) * fps * 100.0 if cam.any() else 0.0,
        "worst_win_dead": worst_win_dead,
        "worst_win_span": worst_win_span,
        "tail_dead": tail_dead,
        "_holds": [(round(s + t0, 1), round(d, 1)) for s, d in holds if d > 2.0],
    }


def main():
    ap = argparse.ArgumentParser(description="MapStage 光流静止率与运动硬质检")
    ap.add_argument("videos", nargs="+")
    ap.add_argument("--top", type=float, default=0.58, help="检测顶部画面占比（9:16 分屏默认 0.58 避开字幕与主持）")
    ap.add_argument("--from", dest="t0", type=float, default=0.0)
    ap.add_argument("--to", dest="t1", type=float, default=1e9)
    ap.add_argument("--max-still", type=float, default=0.29, help="硬上限：画面完全不动时间占比（默认 0.29）")
    ap.add_argument("--max-hold2", type=float, default=1.2, help="硬上限：定住 >2s 次数/分（默认 1.2）")
    ap.add_argument("--max-window-dead", type=float, default=0.62, help="硬上限：任意 4s 滑动窗口低动态帧占比（默认 0.62）")
    ap.add_argument("--max-tail-dead", type=float, default=0.45, help="硬上限：片尾 8s 低动态帧占比（默认 0.45）")
    ap.add_argument("--enforce", action="store_true", help="超标时返回非零退出码")
    args = ap.parse_args()

    failed = []
    for v in args.videos:
        m = measure(v, top=args.top, t0=args.t0, t1=args.t1)
        print(f"[motion_check] {v} ({m['duration']:.1f}s @ {m['fps']:.0f}fps, top={args.top})")
        print("  " + "指标".ljust(22) + "参考区间".rjust(14) + "实测".rjust(14))
        for k, (lo, hi, name) in REF.items():
            x = m[k]
            bad = (k in ("still", "hold2") and x > hi * 1.15) or (k in ("cam", "layer", "nonuni", "pushpull") and x < lo * 0.85)
            mark = " ✗" if bad else " ✓"
            print("  " + name.ljust(20) + f"{lo:g}–{hi:g}".rjust(14) + f"{x:.3f}{mark}".rjust(14))
        ws, we = m["worst_win_span"]
        w_mark = " ✗" if m["worst_win_dead"] >= args.max_window_dead else " ✓"
        t_mark = " ✗" if m["tail_dead"] >= args.max_tail_dead else " ✓"
        print(f"  最差4秒窗低动态占比 ({ws:.1f}-{we:.1f}s)   <{args.max_window_dead:.2f}          {m['worst_win_dead']:.3f}{w_mark}")
        print(f"  片尾8秒低动态占比                   <{args.max_tail_dead:.2f}          {m['tail_dead']:.3f}{t_mark}")
        if m["_holds"]:
            txt = ", ".join(f"{s}s(+{d}s)" for s, d in m["_holds"])
            print(f"  定住 >2s 的区间: {txt}")
        if args.enforce:
            if m["still"] > args.max_still:
                failed.append(f"{v}: 画面完全不动时间 {m['still']*100:.1f}% > 硬上限 {args.max_still*100:.0f}%")
            if m["hold2"] > args.max_hold2:
                failed.append(f"{v}: 定住 >2s 达 {m['hold2']:.2f} 次/分 > 硬上限 {args.max_hold2:.1f} 次/分")
            if m["worst_win_dead"] >= args.max_window_dead:
                failed.append(f"{v}: 局部4秒窗静止 ({ws:.1f}–{we:.1f}s) 达 {m['worst_win_dead']*100:.1f}% >= 硬上限 {args.max_window_dead*100:.0f}%")
            if m["tail_dead"] >= args.max_tail_dead:
                failed.append(f"{v}: 片尾8秒发呆静止达 {m['tail_dead']*100:.1f}% >= 硬上限 {args.max_tail_dead*100:.0f}%")
    if failed:
        print("[motion_check] FAILED:\n  - " + "\n  - ".join(failed), file=sys.stderr)
        sys.exit(1)
    print("[motion_check] PASS")


if __name__ == "__main__":
    main()
