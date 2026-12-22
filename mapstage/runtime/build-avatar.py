#!/usr/bin/env python3
"""
MapStage Vidu S3 非实时数字人生成器（支持本地人像图 + 本地语音自动上传、长音频自动分段拼接、一键写入 pack.pip.src）。

用法示例：
  # 1. 查看账号剩余积分与并发额度：
  python mapstage/runtime/build-avatar.py --credits

  # 2. 用本地形象图 + 纯人声干音生成 Vidu S3 非实时数字人口播视频，并自动挂入 pack.json：
  python mapstage/runtime/build-avatar.py ^
      --image presenter.jpg ^
      --audio out/siberian_voice_only.mp3 ^
      --resolution 720p ^
      --out out/siberian-avatar.mp4 ^
      --write-pack mapstage/site/examples/pack-siberian-rail-full.json

  # 3. 文本直驱模式（不传 --audio 时用文本驱动）：
  python mapstage/runtime/build-avatar.py ^
      --image presenter.jpg ^
      --text "大家好，今天聊聊西伯利亚大铁路为何贴着中国边境修。" ^
      --out out/test-avatar.mp4
"""
import argparse
import json
import math
import os
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
OUT_DIR = REPO / "out"


def load_local_env():
    for fname in (".env.local", ".env"):
        p = REPO / fname
        if not p.exists():
            continue
        for ln in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = ln.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


def find_bin(name: str) -> str:
    exe = shutil.which(name)
    if exe:
        return exe
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob(f"{name}.exe"):
            return str(p)
    raise FileNotFoundError(f"未找到 {name}，请将其加入 PATH 或安装 Gyan.FFmpeg")


def vidu_json(host: str, key: str, method: str, path: str, body=None, timeout: int = 30):
    url = host.rstrip("/") + path
    headers = {
        "Authorization": f"Token {key}",
        "Content-Type": "application/json",
    }
    if method == "POST":
        headers["X-Request-ID"] = str(uuid.uuid4())
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"Vidu API {method} {path} -> HTTP {e.code}: {detail}")


def upload_local_file(host: str, key: str, local_path: Path) -> str:
    """官方 3 步预签名上传，返回 'ssupload:?id=...' URI（无需公网图床或大体积 base64）。"""
    if not local_path.exists():
        raise FileNotFoundError(f"本地文件不存在: {local_path}")
    info = vidu_json(host, key, "POST", "/tools/v1/files/uploads", {"scene": "vidu"})
    file_id = info["id"]
    put_url = info["put_url"]

    raw = local_path.read_bytes()
    put_req = urllib.request.Request(put_url, data=raw, method="PUT")
    with urllib.request.urlopen(put_req, timeout=180) as r:
        etag = (r.headers.get("ETag") or "").strip('"')

    fin = vidu_json(host, key, "PUT", f"/tools/v1/files/uploads/{file_id}/finish", {"etag": etag})
    uri = fin.get("uri") or f"ssupload:?id={file_id}"
    print(f"[upload] {local_path.name} ({len(raw)/1024:.1f} KB) -> {uri}", flush=True)
    return uri


def resolve_asset_uri(host: str, key: str, value: str) -> str:
    s = value.strip()
    if s.startswith(("http://", "https://", "ssupload:", "data:")):
        return s
    return upload_local_file(host, key, Path(s).resolve())


def probe_duration(ffprobe: str, media_path: Path) -> float:
    cmd = [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        return 0.0
    try:
        return float(res.stdout.strip())
    except ValueError:
        return 0.0


def run_single_avatar_task(host: str, key: str, image_uri: str, audio_uri: str = "", text: str = "", voice: str = "",
                           resolution: str = "720p", model: str = "vidu-s3", timeline: str = "",
                           out_mp4: Path = None, poll_timeout: int = 600):
    payload = {
        "model": model,
        "image": image_uri,
        "resolution": resolution,
    }
    if audio_uri:
        payload["audio"] = audio_uri
    elif text:
        payload["text"] = text
        if voice:
            payload["voice"] = voice
    else:
        raise ValueError("必须提供 audio 或 text 之一")
    if timeline:
        payload["timeline"] = timeline

    created = vidu_json(host, key, "POST", "/ent/s_avatar/offline", payload, timeout=45)
    task_id = created.get("task_id") or created.get("id")
    if not task_id:
        raise RuntimeError(f"Vidu 未返回 task_id: {created}")
    print(f"[vidu] task created: id={task_id} | model={model} | res={resolution}", flush=True)

    t0 = time.time()
    wait_s = 3.0
    while True:
        elapsed = time.time() - t0
        if elapsed > poll_timeout:
            raise TimeoutError(f"Vidu 任务 {task_id} 超时（>{poll_timeout}s）")
        time.sleep(wait_s)
        wait_s = min(8.0, wait_s + 0.8)
        st = vidu_json(host, key, "GET", f"/ent/v2/tasks/{task_id}/creations", timeout=20)
        state = st.get("state", "")
        prog = st.get("progress", 0)
        print(f"  [poll] task={task_id} | state={state} | progress={prog}% | {elapsed:.0f}s", flush=True)
        if state == "success":
            creations = st.get("creations") or []
            if not creations or not creations[0].get("url"):
                raise RuntimeError(f"任务成功但未返回视频 URL: {st}")
            video_url = creations[0]["url"]
            credits = st.get("credits", 0)
            print(f"[download] task={task_id} | credits={credits} | downloading...", flush=True)
            out_mp4.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(video_url, timeout=180) as r, open(out_mp4, "wb") as fp:
                shutil.copyfileobj(r, fp)
            print(f"[saved] {out_mp4} ({out_mp4.stat().st_size / 1024 / 1024:.2f} MB)", flush=True)
            return st
        if state in ("failed", "canceled", "error"):
            raise RuntimeError(f"Vidu 任务失败: code={st.get('err_code')} msg={st.get('err_msg')} raw={st}")


def split_audio_chunks(ffmpeg: str, audio_path: Path, dur: float, max_chunk: float, tmp_dir: Path):
    """把超长音频均匀切成 <= max_chunk 秒的 MP3 片段，避免触发单任务时长上限。"""
    n_chunks = max(1, int(math.ceil(dur / max_chunk)))
    chunk_len = dur / n_chunks
    out = []
    for i in range(n_chunks):
        a = i * chunk_len
        b = min(dur, (i + 1) * chunk_len)
        cp = tmp_dir / f"aud_chunk_{i:02d}.mp3"
        cmd = [
            ffmpeg, "-y", "-ss", f"{a:.3f}", "-to", f"{b:.3f}", "-i", str(audio_path),
            "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "128k", str(cp),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"音频切分失败: {res.stderr[-300:]}")
        out.append((a, b, cp))
    return out


def concat_videos(ffmpeg: str, clips, out_mp4: Path, tmp_dir: Path):
    lst = tmp_dir / "concat.txt"
    lst.write_text("\n".join(f"file '{str(c).replace(chr(39), '')}'" for c in clips), encoding="utf-8")
    cmd = [
        ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "18",
        "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "192k",
        "-movflags", "+faststart", str(out_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"数字人分段拼接失败: {res.stderr[-400:]}")


def wire_into_pack(pack_path: Path, avatar_mp4: Path):
    """将生成的数字人 MP4 自动写入 pack.json 的 pip.src（若位于 out/ 下则写成 /out/xxx.mp4 供 serve.mjs 加载）。"""
    pack = json.loads(pack_path.read_text(encoding="utf-8"))
    try:
        rel_out = avatar_mp4.resolve().relative_to(OUT_DIR.resolve())
        src_val = "/out/" + rel_out.as_posix()
    except ValueError:
        src_val = os.path.relpath(avatar_mp4.resolve(), pack_path.resolve().parent).replace("\\", "/")
    pip = pack.get("pip") or {}
    pip["enabled"] = True
    pip["src"] = src_val
    pack["pip"] = pip
    pack_path.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[wire] updated {pack_path.name} -> pip.src = {src_val}", flush=True)


def main():
    load_local_env()
    ap = argparse.ArgumentParser(description="MapStage Vidu S3 非实时数字人生成器")
    ap.add_argument("--credits", action="store_true", help="查询当前 Vidu 账号积分与并发额度")
    ap.add_argument("--image", default="", help="主讲人正脸形象图（本地文件 / HTTPS URL / ssupload URI）")
    ap.add_argument("--audio", default="", help="驱动口型的音频文件（推荐纯人声干音 MP3/WAV/M4A，支持本地文件或 URL）")
    ap.add_argument("--text", default="", help="文本直驱模式：不传 --audio 时用文字生成口播")
    ap.add_argument("--voice", default="", help="文本直驱模式下的 Vidu 音色 ID")
    ap.add_argument("--model", default="vidu-s3", help="Vidu 模型名（默认 vidu-s3）")
    ap.add_argument("--resolution", choices=["720p", "1080p"], default="720p", help="输出分辨率（默认 720p）")
    ap.add_argument("--timeline", default="", help="可选动作时间轴 JSON 字符串，如 '{\"actions\":[{\"text\":\"nod\",\"time_range\":[0,5]}]}'")
    ap.add_argument("--max-chunk-sec", type=float, default=240.0, help="超长音频自动分段上限（秒，默认 240s）")
    ap.add_argument("--timeout", type=int, default=600, help="单个任务轮询超时（秒）")
    ap.add_argument("--out", default="", help="输出数字人 MP4 路径")
    ap.add_argument("--write-pack", default="", help="可选自动写入 pack.json 的 pip.src 字段")
    args = ap.parse_args()

    key = os.environ.get("VIDU_API_KEY", "").strip()
    host = os.environ.get("VIDU_API_HOST", "https://api.vidu.cn").strip().rstrip("/")
    if not key:
        raise RuntimeError("未配置 VIDU_API_KEY（请在仓库根 .env.local 中填写）")

    if args.credits:
        info = vidu_json(host, key, "GET", "/ent/v2/credits")
        print(json.dumps(info, ensure_ascii=False, indent=2))
        return

    if not args.image or not args.out:
        ap.error("生成数字人必须提供 --image 与 --out（或使用 --credits 查询积分）")
    if not args.audio and not args.text:
        ap.error("必须提供 --audio（音频驱动）或 --text（文本驱动）之一")

    out_mp4 = Path(args.out).resolve()
    image_uri = resolve_asset_uri(host, key, args.image)

    if args.audio and not args.audio.startswith(("http://", "https://", "ssupload:", "data:")):
        ffmpeg = find_bin("ffmpeg")
        ffprobe = find_bin("ffprobe")
        audio_p = Path(args.audio).resolve()
        dur = probe_duration(ffprobe, audio_p)
        if dur > args.max_chunk_sec:
            print(f"[chunk] 音频总长 {dur:.1f}s > {args.max_chunk_sec:.0f}s，自动切分生成后拼接...", flush=True)
            with tempfile.TemporaryDirectory(prefix="ms_vidu_") as td:
                tmp_dir = Path(td)
                chunks = split_audio_chunks(ffmpeg, audio_p, dur, args.max_chunk_sec, tmp_dir)
                clip_mp4s = []
                for idx, (a, b, cp) in enumerate(chunks, 1):
                    print(f"\n[chunk {idx}/{len(chunks)}] {a:.1f}s -> {b:.1f}s", flush=True)
                    a_uri = upload_local_file(host, key, cp)
                    seg_out = tmp_dir / f"avatar_seg_{idx:02d}.mp4"
                    run_single_avatar_task(
                        host, key, image_uri=image_uri, audio_uri=a_uri,
                        resolution=args.resolution, model=args.model,
                        out_mp4=seg_out, poll_timeout=args.timeout,
                    )
                    clip_mp4s.append(seg_out)
                concat_videos(ffmpeg, clip_mp4s, out_mp4, tmp_dir)
        else:
            a_uri = upload_local_file(host, key, audio_p)
            run_single_avatar_task(
                host, key, image_uri=image_uri, audio_uri=a_uri,
                resolution=args.resolution, model=args.model, timeline=args.timeline,
                out_mp4=out_mp4, poll_timeout=args.timeout,
            )
    else:
        a_uri = resolve_asset_uri(host, key, args.audio) if args.audio else ""
        run_single_avatar_task(
            host, key, image_uri=image_uri, audio_uri=a_uri, text=args.text, voice=args.voice,
            resolution=args.resolution, model=args.model, timeline=args.timeline,
            out_mp4=out_mp4, poll_timeout=args.timeout,
        )

    if args.write_pack:
        wire_into_pack(Path(args.write_pack).resolve(), out_mp4)


if __name__ == "__main__":
    main()
