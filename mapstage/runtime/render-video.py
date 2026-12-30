#!/usr/bin/env python3
"""
MapStage + MapStagePack 确定性视频导出器（Python Playwright + FFmpeg）。

支持两种模式：
  1. 纯地图出片：
     python mapstage/runtime/render-video.py --story examples/story-ningxia-history.json --out out/ningxia-map.mp4
  2. 地图 + 前景包装一体成品出片：
     python mapstage/runtime/render-video.py --story examples/story-ningxia-history.json --pack examples/pack-ningxia-history.json --out out/ningxia-final.mp4

可选参数：
  --width 720 --height 1280 --fps 24 --crf 18
  --pip 0|1              是否显示口播画中画槽位
  --audio bgm.mp3        使用完整时间轴音轨（随片段裁切，尾部不足补静音）
  --contact sheet.jpg    同时输出 8 帧关键节点拼图便于目检
  --from 0 --to 30       只渲染指定片段（秒）
"""
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
DEFAULT_PORT = 8770


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob("ffmpeg.exe"):
            return str(p)
    raise FileNotFoundError("未找到 ffmpeg，请将其加入 PATH 或安装 Gyan.FFmpeg")


def detect_hw_encoder(ffmpeg, pref="auto"):
    """探测本机可用 GPU 硬编器（优先 NVIDIA NVENC，其次 Intel QSV / AMD AMF），不可用则回退 libx264。"""
    if pref == "cpu":
        return "libx264"
    order = {
        "nvenc": ["h264_nvenc"],
        "qsv": ["h264_qsv"],
        "amf": ["h264_amf"],
        "auto": ["h264_nvenc", "h264_qsv", "h264_amf"],
    }.get(pref, ["h264_nvenc", "h264_qsv", "h264_amf"])
    for enc in order:
        res = subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error",
             "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.1",
             "-frames:v", "1", "-c:v", enc, "-f", "null", "-"],
            capture_output=True, text=True, timeout=10,
        )
        if res.returncode == 0:
            return enc
    return "libx264"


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


def stitch_contact(ffmpeg, frame_paths, times, out_jpg):
    cmd = [ffmpeg, "-y"]
    for p in frame_paths:
        cmd += ["-i", str(p)]
    font_opt = "fontfile='C\\:/Windows/Fonts/arial.ttf':" if os.name == "nt" else ""
    filters = []
    for idx, t in enumerate(times):
        lbl = f"t={t:.1f}s".replace(":", r"\:")
        filters.append(
            f"[{idx}:v]scale=360:-2,"
            f"drawbox=x=0:y=0:w=108:h=26:color=black@0.65:t=fill,"
            f"drawtext={font_opt}text='{lbl}':x=10:y=6:fontsize=16:fontcolor=white[v{idx}]"
        )
    cols = 4
    rows = (len(times) + cols - 1) // cols
    row_exprs = []
    for r in range(rows):
        chunk = [f"[v{i}]" for i in range(r * cols, min((r + 1) * cols, len(times)))]
        row_exprs.append("".join(chunk) + f"hstack=inputs={len(chunk)}[r{r}]")
    stack = "".join(f"[r{r}]" for r in range(rows)) + f"vstack=inputs={rows}[out]" if rows > 1 else "[r0]copy[out]"
    cmd += ["-filter_complex", ";".join(filters + row_exprs + [stack]), "-map", "[out]", "-q:v", "3", str(out_jpg)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg 拼图失败: {res.stderr[-400:]}")


def main():
    ap = argparse.ArgumentParser(description="MapStage / MapStagePack 确定性视频渲染器")
    ap.add_argument("--story", required=True, help="story.json 相对站点根路径，如 examples/story-ningxia-history.json")
    ap.add_argument("--pack", default="", help="可选 pack.json 相对站点根路径，如 examples/pack-ningxia-history.json")
    ap.add_argument("--out", required=True, help="输出 MP4 路径")
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--height", type=int, default=1280)
    ap.add_argument("--dpr", type=float, default=1.5, help="视口超采样倍率（1.5 将 720x1280 以 1080x1920 全高清原生光栅化，文字图标极锐利）")
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--crf", type=int, default=18)
    ap.add_argument("--pip", choices=["0", "1"], default=None)
    ap.add_argument("--layout", choices=["full", "split"], default=None, help="覆盖 pack.json 中的 full/split 版式")
    ap.add_argument("--audio", default="", help="可选音频文件路径（MP3/WAV/M4A）")
    ap.add_argument("--auto-audio", action="store_true", help="自动调用 build-audio.py 生成配音(TTS) + SFX + 自动闪避 BGM 并混入成品")
    ap.add_argument("--tts-provider", choices=["auto", "edge", "doubao"], default="edge", help="配音引擎：默认 edge（免费预览）；用户确认定稿后再显式传 doubao（豆包语音大模型）")
    ap.add_argument("--tts-resource-id", default="", help="豆包 X-Api-Resource-Id（默认读取 .env.local 或 seed-tts-2.0）")
    ap.add_argument("--voice", default="", help="配音音色：Edge 如 zh-CN-YunxiNeural；豆包如 doubao-xiaoming")
    ap.add_argument("--rate", default="+20%", help="配合 --auto-audio 使用的 TTS 语速")
    ap.add_argument("--bgm", default="", help="配合 --auto-audio 使用的自定义 BGM 音频文件")
    ap.add_argument("--avatar-image", default="", help="可选主讲人形象图（自动调用 Vidu S3 非实时数字人生成口播视频并填入底部口播槽位）")
    ap.add_argument("--avatar-resolution", choices=["720p", "1080p"], default="720p", help="Vidu S3 数字人输出分辨率")
    ap.add_argument("--contact", default="", help="可选输出抽样拼图路径（短片8帧，长片16帧）")
    ap.add_argument("--fast", action="store_true", help="开启长片极速渲染（seekFast + MJPEG管道，速度提升3~5倍）")
    ap.add_argument("--hw", choices=["auto", "nvenc", "qsv", "amf", "cpu"], default="auto",
                    help="GPU 硬件加速模式：auto（自动探测 RTX NVENC/QSV/AMF + D3D11 WebGL）/ cpu")
    ap.add_argument("--shards", type=int, default=0,
                    help="多进程分段并行渲染路数：0=自动（≥30秒自动开4~6路并行提速3~5倍），1=单进程")
    ap.add_argument("--from", dest="t_from", type=float, default=0.0)
    ap.add_argument("--to", dest="t_to", type=float, default=None)
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--skip-gates", action="store_true", help="跳过起渲前硬质量门禁（仅调试短片段用，正式成片严禁跳过）")
    ap.add_argument("--no-motion-check", action="store_true", help="跳过出片后的光流静止率硬质检（仅调试局部单帧用）")
    # 内部子进程分片参数（由主进程 --shards 自动传入）
    ap.add_argument("--_shard-idx", dest="shard_idx", type=int, default=-1, help=argparse.SUPPRESS)
    ap.add_argument("--_frame-start", dest="frame_start", type=int, default=None, help=argparse.SUPPRESS)
    ap.add_argument("--_frame-end", dest="frame_end", type=int, default=None, help=argparse.SUPPRESS)
    ap.add_argument("--_base-from", dest="base_from", type=float, default=None, help=argparse.SUPPRESS)
    ap.add_argument("--_base-to", dest="base_to", type=float, default=None, help=argparse.SUPPRESS)
    args = ap.parse_args()
    if args.fps <= 0:
        ap.error("--fps 必须为正数")
    if args.t_to is not None and args.t_to <= max(0, args.t_from):
        ap.error("--to 必须大于起始时间")

    ffmpeg = find_ffmpeg()
    out_mp4 = Path(args.out).resolve()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    # 若指定 --auto-audio，先一键合成配音 + 音效 + 自动闪避 BGM
    audio_file = args.audio
    voice_only_file = ""
    if args.auto_audio:
        if not args.pack:
            raise ValueError("--auto-audio 需要同时指定 --pack")
        auto_m4a = out_mp4.with_suffix(".m4a")
        site_dir = REPO / "mapstage" / "site"
        cmd_a = [
            sys.executable, str(REPO / "mapstage" / "runtime" / "build-audio.py"),
            "--pack", str(site_dir / args.pack),
            "--story", str(site_dir / args.story),
            "--provider", args.tts_provider,
            "--rate", args.rate,
            "--srt", str(out_mp4.with_suffix(".srt")),
            "--out", str(auto_m4a),
        ]
        if args.voice:
            cmd_a += ["--voice", args.voice]
        if args.tts_resource_id:
            cmd_a += ["--resource-id", args.tts_resource_id]
        if args.bgm:
            cmd_a += ["--bgm", args.bgm]
        if args.avatar_image:
            voice_only_p = out_mp4.with_name(out_mp4.stem + "_voice_only.mp3")
            cmd_a += ["--voice-only", str(voice_only_p)]
            voice_only_file = str(voice_only_p)
        res_a = subprocess.run(cmd_a)
        if res_a.returncode != 0:
            raise RuntimeError("build-audio.py 音频合成失败")
        audio_file = str(auto_m4a)

    # 若指定 --avatar-image，调用 Vidu S3 非实时数字人生成口播视频并挂入 pack.pip.src
    if args.avatar_image:
        if not args.pack:
            raise ValueError("--avatar-image 需要同时指定 --pack")
        drive_audio = voice_only_file or audio_file
        if not drive_audio:
            raise ValueError("--avatar-image 需要同时指定 --audio 或 --auto-audio 作为驱动音频")
        avatar_mp4 = out_mp4.with_name(out_mp4.stem + "_avatar.mp4")
        site_dir = REPO / "mapstage" / "site"
        cmd_av = [
            sys.executable, str(REPO / "mapstage" / "runtime" / "build-avatar.py"),
            "--image", str(Path(args.avatar_image).resolve()),
            "--audio", str(Path(drive_audio).resolve()),
            "--resolution", args.avatar_resolution,
            "--out", str(avatar_mp4),
            "--write-pack", str(site_dir / args.pack),
        ]
        res_av = subprocess.run(cmd_av)
        if res_av.returncode != 0:
            raise RuntimeError("build-avatar.py Vidu S3 数字人生成失败")

    # ── 起渲前硬质量门禁（不靠 AI 自觉：自动跑 check-rhythm 硬门禁 + check-sync 音画对位）──
    is_child_pre = args.shard_idx >= 0 and args.frame_start is not None and args.frame_end is not None
    if not is_child_pre and args.pack and not args.skip_gates:
        def _resolve_local(rel):
            for base in (REPO, REPO / "mapstage" / "site"):
                cand = (base / rel.lstrip("/")).resolve()
                if cand.exists():
                    return cand
            return None
        story_fs = _resolve_local(args.story)
        pack_fs = _resolve_local(args.pack)
        if story_fs and pack_fs:
            for label, cmd_g in [
                ("check-rhythm(硬门禁)", ["node", str(REPO / "mapstage" / "runtime" / "check-rhythm.mjs"), str(pack_fs), "--story", str(story_fs), "--allow-warnings"]),
                ("check-sync(音画地理对位)", ["node", str(REPO / "mapstage" / "runtime" / "check-sync.mjs"), str(pack_fs), "--story", str(story_fs)]),
            ]:
                cmd_g.extend(["--viewport", f"{args.width}x{args.height}"])
                cmd_g.extend(["--fps", str(args.fps)])
                r_g = subprocess.run(cmd_g, capture_output=True, text=True, encoding="utf-8", errors="replace")
                if r_g.returncode != 0:
                    raise RuntimeError(f"起渲硬门禁拦截 [{label}] 未通过，拒绝渲染！\n{r_g.stdout}\n{r_g.stderr}")
            print("[gates] hard production gates + audio-visual sync OK", flush=True)

    base_url, server_proc = ensure_server(args.port)
    if args.pack:
        url = f"{base_url}/pack.html?story={args.story}&pack={args.pack}"
        if args.pip is not None:
            url += f"&pip={args.pip}"
        if args.layout is not None:
            url += f"&layout={args.layout}"
    else:
        url = f"{base_url}/host.html?story={args.story}"

    def fetch_duration():
        for rel in (args.pack, args.story):
            if not rel:
                continue
            try:
                u = rel if rel.startswith(("http://", "https://")) else f"{base_url}/{rel.lstrip('/')}"
                with urllib.request.urlopen(u, timeout=5) as r:
                    obj = json.loads(r.read().decode("utf-8"))
                    if obj.get("duration"):
                        return float(obj["duration"])
            except Exception:
                pass
        return None

    try:
        # ── 多进程分段并行渲染调度（主进程分片 → N 路 Chrome+NVENC 并发 → 无损 -c:v copy 拼接混音）──
        is_child = args.shard_idx >= 0 and args.frame_start is not None and args.frame_end is not None
        if not is_child:
            probe_dur = fetch_duration()
            if probe_dur is not None:
                p_start = max(0.0, args.t_from)
                p_end = probe_dur if args.t_to is None else min(probe_dur, args.t_to)
                span_s = max(0.0, p_end - p_start)
                if args.shards == 0:
                    cpus = os.cpu_count() or 8
                    if span_s >= 90.0:
                        want_shards = min(6, max(2, cpus // 2))
                    elif span_s >= 30.0:
                        want_shards = min(4, max(2, cpus // 3))
                    else:
                        want_shards = 1
                else:
                    want_shards = max(1, min(8, args.shards))
                total_f = max(1, int(round(span_s * args.fps)))
                if want_shards > 1 and total_f >= want_shards * 12:
                    t_wall0 = time.time()
                    shard_dir = out_mp4.parent / f"_shards_{out_mp4.stem}_{os.getpid()}"
                    shard_dir.mkdir(parents=True, exist_ok=True)
                    parts = []
                    procs = []
                    logs = []
                    print(f"[shards] launching {want_shards} parallel GPU workers for {total_f} frames ({p_start:.2f}s -> {p_end:.2f}s)...", flush=True)
                    try:
                        for k in range(want_shards):
                            f0 = (total_f * k) // want_shards
                            f1 = (total_f * (k + 1)) // want_shards
                            part_mp4 = shard_dir / f"part_{k:02d}.mp4"
                            part_log = shard_dir / f"part_{k:02d}.log"
                            parts.append(part_mp4)
                            cmd_c = [
                                sys.executable, str(Path(__file__).resolve()),
                                "--story", args.story,
                                "--out", str(part_mp4),
                                "--width", str(args.width),
                                "--height", str(args.height),
                                "--dpr", str(args.dpr),
                                "--fps", str(args.fps),
                                "--crf", str(args.crf),
                                "--hw", args.hw,
                                "--shards", "1",
                                "--port", str(args.port),
                                "--_shard-idx", str(k),
                                "--_frame-start", str(f0),
                                "--_frame-end", str(f1),
                                "--_base-from", f"{p_start:.6f}",
                                "--_base-to", f"{p_end:.6f}",
                            ]
                            if args.pack:
                                cmd_c += ["--pack", args.pack]
                            if args.pip is not None:
                                cmd_c += ["--pip", args.pip]
                            if args.layout is not None:
                                cmd_c += ["--layout", args.layout]
                            if args.fast:
                                cmd_c += ["--fast"]
                            lf = open(part_log, "wb")
                            logs.append((k, part_log, lf))
                            procs.append((k, subprocess.Popen(cmd_c, stdout=lf, stderr=subprocess.STDOUT)))

                        failed = []
                        for k, proc in procs:
                            rc = proc.wait()
                            if rc != 0:
                                failed.append((k, rc))
                        for _, _, lf in logs:
                            lf.close()
                        if failed:
                            k0, rc0 = failed[0]
                            err_tail = (shard_dir / f"part_{k0:02d}.log").read_text(encoding="utf-8", errors="ignore")[-800:]
                            raise RuntimeError(f"分片 shard {k0} 失败 (exit={rc0}):\n{err_tail}")

                        # 无损拼接全部视频分片并混入完整音轨
                        concat_txt = shard_dir / "concat.txt"
                        concat_txt.write_text(
                            "\n".join(f"file '{p.as_posix()}'" for p in parts) + "\n",
                            encoding="utf-8",
                        )
                        ff_merge = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt)]
                        if audio_file:
                            ff_merge += [
                                "-i", str(Path(audio_file).resolve()),
                                "-map", "0:v:0", "-map", "1:a:0",
                                "-af", f"atrim=start={p_start},asetpts=PTS-STARTPTS,apad,atrim=duration={total_f / args.fps}",
                                "-c:v", "copy",
                                "-c:a", "aac", "-profile:a", "aac_low", "-ar", "44100", "-ac", "2", "-b:a", "192k",
                                "-movflags", "+faststart", str(out_mp4),
                            ]
                        else:
                            ff_merge += ["-c:v", "copy", "-movflags", "+faststart", str(out_mp4)]
                        m_res = subprocess.run(ff_merge, capture_output=True, text=True)
                        if m_res.returncode != 0:
                            raise RuntimeError(f"分片拼接失败: {m_res.stderr[-500:]}")

                        # 从拼接成片极速抽取接触表
                        if args.contact:
                            n_contact = 16 if span_s > 90 else 8
                            c_dir = shard_dir / "contact"
                            c_dir.mkdir(exist_ok=True)
                            c_files, c_times = [], []
                            for ci in range(n_contact):
                                rel_t = (ci + 0.5) * (total_f / float(args.fps)) / float(n_contact)
                                abs_t = p_start + rel_t
                                cf = c_dir / f"c{ci:02d}.jpg"
                                subprocess.run(
                                    [ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                                     "-ss", f"{rel_t:.3f}", "-i", str(out_mp4), "-frames:v", "1", "-q:v", "3", str(cf)],
                                    check=True,
                                )
                                c_files.append(cf)
                                c_times.append(abs_t)
                            stitch_contact(ffmpeg, c_files, c_times, Path(args.contact).resolve())
                            print(f"[contact] {Path(args.contact).resolve()}", flush=True)

                        el_all = time.time() - t_wall0
                        mb = out_mp4.stat().st_size / (1024 * 1024)
                        print(f"[done] {out_mp4} ({mb:.2f} MB, {total_f} frames @ {args.fps}fps | {want_shards} shards in {el_all:.1f}s = {total_f / max(0.1, el_all):.1f} eff-fps)", flush=True)
                        if args.pack and not args.no_motion_check and not args.skip_gates and span_s >= 25.0:
                            top_frac = 0.58 if args.height > args.width else 0.80
                            r_mc = subprocess.run([
                                sys.executable, str(REPO / "mapstage" / "runtime" / "motion_check.py"),
                                str(out_mp4), "--top", str(top_frac), "--enforce",
                            ])
                            if r_mc.returncode != 0:
                                raise RuntimeError("出片后光流硬门禁未通过（画面静止率或 2 秒死帧超标），拒绝交片！")
                        return
                    finally:
                        for _, proc in procs:
                            if proc.poll() is None:
                                proc.terminate()
                        shutil.rmtree(shard_dir, ignore_errors=True)

        v_encoder = detect_hw_encoder(ffmpeg, args.hw)
        use_gpu = (args.hw != "cpu")
        chrome_args = ["--enable-webgl", "--ignore-gpu-blocklist", "--disable-frame-rate-limit", "--disable-gpu-vsync"]
        if use_gpu:
            if sys.platform == "win32":
                chrome_args += ["--use-gl=angle", "--use-angle=d3d11", "--enable-gpu-rasterization", "--enable-zero-copy"]
            else:
                chrome_args += ["--enable-gpu-rasterization", "--enable-zero-copy"]
        else:
            chrome_args += ["--disable-gpu-rasterization"]
        with sync_playwright() as p:
            browser = p.chromium.launch(
                channel="chrome",
                headless=True,
                args=chrome_args,
            )
            ctx = browser.new_context(viewport={"width": args.width, "height": args.height}, device_scale_factor=args.dpr)
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))

            print(f"[load] {url} ({args.width}x{args.height} @ {args.fps}fps)", flush=True)
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.wait_for_function("() => window.__mapstageReady === true || !!window.__mapstageError", timeout=150000)
            boot_err = page.evaluate("() => window.__mapstageError || ''")
            if boot_err:
                raise RuntimeError(f"页面启动失败: {boot_err}")
            gl_renderer = page.evaluate("""() => {
                try {
                    const c = document.createElement('canvas');
                    const gl = c.getContext('webgl2') || c.getContext('webgl');
                    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
                    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
                } catch (e) { return 'unknown'; }
            }""")
            print(f"[gpu] webgl={gl_renderer} | ffmpeg_encoder={v_encoder}", flush=True)

            duration = float(page.evaluate("() => window.__mapstageDuration || 30"))
            if is_child:
                base_start = args.base_from
                base_end = args.base_to
                f_start = args.frame_start
                f_end = args.frame_end
                t_start = min(base_end, base_start + f_start / args.fps)
                t_end = min(base_end, base_start + max(f_start, f_end - 1) / args.fps)
                total_frames = max(1, f_end - f_start)
            else:
                base_start = max(0.0, args.t_from)
                base_end = duration if args.t_to is None else min(duration, args.t_to)
                if base_start >= base_end:
                    raise ValueError(f"片段起点 {base_start}s 超出片长 {duration}s")
                t_start, t_end = base_start, base_end
                f_start = 0
                total_frames = max(1, int(round((t_end - t_start) * args.fps)))
                f_end = total_frames

            # 预热所有关键机位与 地图推拉过渡段瓦片（过渡段每 0.45s 采样一次，避免推镜中途掉帧加载）
            warm_step = 4.0 if (t_end - t_start) > 90 else 1.5
            warm_set = {round(min(t_end, t_start + k * warm_step), 2) for k in range(int((t_end - t_start) / warm_step) + 2)} | {t_start, t_end}
            shots_meta = page.evaluate("() => (window.stage && window.stage.shots ? window.stage.shots.map(s => ({t:s.t, move:s.move||1.2, cut:!!s.cut})) : [])") or []
            pack_cuts = page.evaluate("""() => {
                const p = window.packStage && window.packStage.pack;
                if (!p) return [];
                const ts = [];
                ((p.pip && p.pip.shots) || []).forEach(s => { ts.push(s.t0, s.t1); });
                (p.media || []).forEach(m => { ts.push(m.t0, m.t1); });
                return ts.filter(x => typeof x === 'number' && isFinite(x));
            }""") or []
            cut_boundaries = set()
            for ct in pack_cuts:
                if t_start <= ct <= t_end:
                    warm_set.add(round(ct, 2))
                    if ct + 0.05 <= t_end:
                        warm_set.add(round(ct + 0.05, 2))
                    cut_boundaries.add(round(ct, 3))
            for sm in shots_meta:
                st = float(sm["t"])
                if t_start <= st <= t_end:
                    warm_set.add(round(st, 2))
                if not sm.get("cut"):
                    mv = float(sm.get("move") or 1.2)
                    m0 = max(t_start, st - mv)
                    m1 = min(t_end, st)
                    cur = m0
                    while cur <= m1 + 1e-6:
                        warm_set.add(round(cur, 2))
                        cur += 0.45
            warm_ts = sorted(warm_set)
            print(f"[warm] pre-warming {len(warm_ts)} timestamps...", flush=True)
            for wt in warm_ts:
                page.evaluate(f"async () => {{ await window.__mapstageSeek({wt}); }}")
            page.wait_for_timeout(350)

            # 启动 FFmpeg image2pipe 接收帧流，避免落盘临时大图
            use_fast = bool(args.fast)
            cdp = ctx.new_cdp_session(page) if use_fast else None
            vcodec_in = "mjpeg" if use_fast else "png"
            ff_cmd = [
                ffmpeg, "-y",
                "-f", "image2pipe", "-vcodec", vcodec_in, "-framerate", str(args.fps), "-i", "-",
            ]
            if audio_file:
                ff_cmd += [
                    "-i", str(Path(audio_file).resolve()),
                    "-map", "0:v:0", "-map", "1:a:0",
                    # 音频跟随画面选段。短配音不能截断尾部画面，也不能循环旁白。
                    "-af", f"atrim=start={t_start},asetpts=PTS-STARTPTS,apad,atrim=duration={total_frames / args.fps}",
                    "-c:a", "aac", "-profile:a", "aac_low", "-ar", "44100", "-ac", "2", "-b:a", "192k",
                ]
            if v_encoder == "h264_nvenc":
                enc_args = ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", str(args.crf), "-b:v", "0"]
            elif v_encoder == "h264_qsv":
                enc_args = ["-c:v", "h264_qsv", "-global_quality", str(args.crf)]
            elif v_encoder == "h264_amf":
                enc_args = ["-c:v", "h264_amf", "-rc", "cqp", "-qp_i", str(args.crf), "-qp_p", str(args.crf)]
            else:
                enc_args = ["-c:v", "libx264", "-crf", str(args.crf)]
            ff_cmd += [
                # 将截图的全范围颜色转换到播放器通用的 BT.709 视频范围。
                "-vf", "scale=in_range=full:out_range=limited:out_color_matrix=bt709,format=yuv420p",
                "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                *enc_args, "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", str(out_mp4),
            ]
            ff_log_path = out_mp4.with_suffix(".ffmpeg.log")
            ff_log_fp = open(ff_log_path, "wb")
            ff_proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=ff_log_fp)

            contact_indices = set()
            contact_tmp = None
            contact_files = []
            contact_times = []
            if args.contact:
                contact_tmp = out_mp4.parent / f"_contact_{out_mp4.stem}"
                contact_tmp.mkdir(parents=True, exist_ok=True)
                n_contact = 16 if (t_end - t_start) > 90 else 8
                for k in range(n_contact):
                    idx = min(total_frames - 1, int(round((k + 0.5) * total_frames / float(n_contact))))
                    contact_indices.add(idx)

            seek_fn = "__mapstageSeekFast" if use_fast else "__mapstageSeek"
            t0_wall = time.time()
            print(f"[render] {total_frames} frames ({t_start:.2f}s -> {t_end:.2f}s, mode={'fast' if use_fast else 'full'})...", flush=True)
            for i in range(total_frames):
                global_i = f_start + i
                t = min(base_end, base_start + global_i / args.fps)
                # 极速模式下每 10 秒、首尾帧、或版式/实拍切点附近做完整 seek，避免 64%↔100% resize 后底图未刷新
                near_cut = any(abs(t - ct) <= 0.08 for ct in cut_boundaries)
                fn = "__mapstageSeek" if (not use_fast or i == 0 or i == total_frames - 1 or near_cut or (i % max(1, args.fps * 10) == 0)) else seek_fn
                page.evaluate(f"async () => {{ await window.{fn}({t:.4f}); }}")
                if use_fast:
                    shot_params = {"format": "jpeg", "quality": 96}
                    if args.dpr and abs(args.dpr - 1.0) > 1e-3:
                        shot_params["clip"] = {"x": 0, "y": 0, "width": args.width, "height": args.height, "scale": float(args.dpr)}
                    res_s = cdp.send("Page.captureScreenshot", shot_params)
                    frame_bytes = base64.b64decode(res_s["data"])
                else:
                    frame_bytes = page.screenshot(type="png")
                ff_proc.stdin.write(frame_bytes)
                if i in contact_indices:
                    ext = "jpg" if use_fast else "png"
                    fp = contact_tmp / f"c{len(contact_files):02d}.{ext}"
                    fp.write_bytes(frame_bytes)
                    contact_files.append(fp)
                    contact_times.append(t)
                if (i + 1) % max(1, args.fps * 10) == 0 or i == total_frames - 1:
                    el = time.time() - t0_wall
                    eta = (total_frames - (i + 1)) / max(0.01, (i + 1) / max(0.01, el))
                    print(f"  frame {i + 1:4d}/{total_frames} (t={t:6.2f}s) | {el:5.1f}s | {(i + 1) / max(0.01, el):.1f} fps | ETA {eta:5.0f}s", flush=True)

            ff_proc.stdin.close()
            ff_proc.wait()
            ff_log_fp.close()
            if ff_proc.returncode != 0:
                err_txt = ff_log_path.read_text(encoding="utf-8", errors="ignore")[-500:]
                raise RuntimeError(f"ffmpeg 编码失败: {err_txt}")
            ff_log_path.unlink(missing_ok=True)

            if errs:
                raise RuntimeError(f"页面 JS 报错: {errs}")

            ctx.close()
            browser.close()

        if args.contact and contact_files:
            stitch_contact(ffmpeg, contact_files, contact_times, Path(args.contact).resolve())
            shutil.rmtree(contact_tmp, ignore_errors=True)
            print(f"[contact] {Path(args.contact).resolve()}", flush=True)

        mb = out_mp4.stat().st_size / (1024 * 1024)
        print(f"[done] {out_mp4} ({mb:.2f} MB, {total_frames} frames @ {args.fps}fps)", flush=True)
        if not is_child and args.pack and not args.no_motion_check and not args.skip_gates and (t_end - t_start) >= 25.0:
            top_frac = 0.58 if args.height > args.width else 0.80
            r_mc = subprocess.run([
                sys.executable, str(REPO / "mapstage" / "runtime" / "motion_check.py"),
                str(out_mp4), "--top", str(top_frac), "--enforce",
            ])
            if r_mc.returncode != 0:
                raise RuntimeError("出片后光流硬门禁未通过（画面静止率或 2 秒死帧超标），拒绝交片！")
    finally:
        if server_proc is not None:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=5)
            except Exception:
                server_proc.kill()


if __name__ == "__main__":
    main()
