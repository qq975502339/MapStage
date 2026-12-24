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
import hashlib
import json
import math
import os
import re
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

# 按出镜段生成数字人时，未写 prompt 的段落按口播关键词自动补动作时间轴（每次 3–5 秒一个动作）。
MOTION_CUES = (
    (r'风险|警惕|亏损|违约|失业|破产|危机|暴雷|裁员', (
        '眉心微收，缓缓点一次头，目光认真地停在镜头上',
        '收起笑意，肩膀放松，神情转为凝重，轻轻压低下巴')),
    (r'为什么|怎么回事|怎么会|凭什么|你猜|想过|有没有|到底|难道|[？?]', (
        '眉梢微抬，上身轻轻前倾，带着好奇看向镜头，在问句末尾短暂停住',
        '头微偏，眼神带一点疑问，一手在腰际轻轻摊开，等观众思考')),
    (r'然而|反而|可是|但是|结果却|没想到|偏偏|居然|竟然|恰恰相反|实际上', (
        '先略微扬眉，头轻轻一偏，语气转折时将一只手掌翻向上方',
        '目光短暂移向侧方再看回镜头，带一点意外的神情，轻轻摇一次头')),
    (r'增长|涨|上升|翻倍|提高|攀升|增加|走高', (
        '眼神变得专注，重音处单手掌心向上，小幅抬高示意上升',
        '下巴微抬，目光跟随手指轻轻向上划出一小段，随即看回镜头')),
    (r'下跌|降低|降息|下滑|缩水|减少|下降|跌|下调|回落', (
        '神情认真，手掌朝下随重音缓慢下压一次，示意下降',
        '视线稍向下随手势移动，单手轻轻向下划一小段，再看镜头')),
    (r'所以|总之|归根结底|说到底|记住|结论|关键在于|这意味着', (
        '目光回到镜头，语气笃定，在结论重音处轻点一次头，句尾自然停住',
        '上身回正，眼神坚定，一手轻轻向前送出，强调最后的结论')),
    (r'相比|对比|一边|另一方面|区别|两种|分别是|一个是|另一个', (
        '目光在两侧短暂切换，两手在腰际轻轻分开，示意两种情况',
        '微微侧头，单手从一侧平移到另一侧，眼神回到观众')),
    (r'\d|百分之|万亿|亿元|倍|百分点', (
        '眼神聚焦，在读到关键数字时用一只手轻轻打一个节拍',
        '眉梢略抬，读到数字时拇指和食指轻轻靠近，强调量级')),
)
MOTION_DEFAULT = (
    '保持亲切的眼神，一手在胸前小幅摊开，像在给面前的朋友解释原因',
    '目光专注，头略侧后回正，配合语气自然眨眼，双手放松',
    '神情舒展，肩膀放松，随讲述用单手由内向外轻轻带出一个动作',
)


def _sha256_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _normalize_actions(prompt, seconds: int, mode: str = "") -> list:
    """把 prompt（字符串或 [{time_range:[起,止],prompt}]）转成整秒、连续、覆盖全段的 actions。"""
    if isinstance(prompt, str):
        items = [{"time_range": [0, seconds], "prompt": prompt}]
    elif isinstance(prompt, list) and prompt:
        items = prompt
    else:
        raise ValueError("prompt 需为非空字符串或 [{time_range:[起,止],prompt}] 数组")
    actions = []
    prev = 0
    for item in items:
        span = item.get("time_range") if isinstance(item, dict) else None
        text = item.get("prompt") or item.get("text") if isinstance(item, dict) else None
        if not (isinstance(span, list) and len(span) == 2 and
                all(isinstance(t, (int, float)) and not isinstance(t, bool) and math.isfinite(t) for t in span) and
                isinstance(text, str) and text.strip()):
            raise ValueError("每段动作需为 {time_range:[起,止], prompt:'...'}")
        start = max(prev, int(round(span[0])))
        end = min(seconds, int(round(span[1])))
        if end <= start:
            raise ValueError("动作时间换算成整秒后至少持续 1 秒，且不能重叠")
        sentence = text.strip()
        if mode in ("pip", "window"):
            sentence = "小窗内克制手势，突出眉眼变化。" + sentence
        if not sentence.startswith("机位固定"):
            sentence = "机位固定，跟随配音自然开合嘴唇，停顿时闭口。" + sentence
        actions.append({"time_range": [start, end], "text": sentence})
        prev = end
    if prev < seconds:
        last = actions[-1]
        last["time_range"] = [last["time_range"][0], seconds]
    return actions


def auto_actions(shot: dict, seconds: int, index: int) -> list:
    """按口播文本每 3–5 秒拟一个动作；导演在 shot.prompt 里写了的优先。"""
    if shot.get("prompt") is not None:
        return _normalize_actions(shot["prompt"], seconds, shot.get("mode", ""))
    text = str(shot.get("text") or shot.get("says") or "")
    actions = []
    counts = {}
    start = 0
    i = 0
    spans = []
    while seconds - start > 5:
        end = min(seconds - 3, start + 5)
        spans.append((start, end))
        start = end
    spans.append((start, seconds))
    for start, end in spans:
        words = text or ""
        options = next((opts for pat, opts in MOTION_CUES if re.search(pat, words)), MOTION_DEFAULT)
        n = counts.get(options, 0)
        counts[options] = n + 1
        cue = options[(index + n) % len(options)]
        if n and n % len(options) == 0:
            cue = "自然回正，眼神保持交流，用轻微的眉眼变化回应语气"
        sent = "机位固定，跟随配音自然开合嘴唇，停顿时闭口。"
        if shot.get("mode") in ("pip", "window"):
            sent += "小窗内克制手势，突出眉眼变化。"
        actions.append({"time_range": [start, end], "text": sent + cue + "，随后放松回正。"})
        i += 1
    return actions


def _rel_src(mp4: Path, pack_path: Path) -> str:
    try:
        rel_out = mp4.resolve().relative_to(OUT_DIR.resolve())
        return "/out/" + rel_out.as_posix()
    except ValueError:
        return os.path.relpath(mp4.resolve(), pack_path.resolve().parent).replace("\\", "/")


def slice_audio(ffmpeg: str, audio_path: Path, t0: float, t1: float, out_wav: Path):
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    dur = max(0.05, t1 - t0)
    cmd = [ffmpeg, "-v", "error", "-y", "-i", str(audio_path), "-ss", f"{t0:.3f}", "-t", f"{dur:.3f}",
           "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", str(out_wav)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"干音切片失败（{t0:.2f}–{t1:.2f}s）: {res.stderr[-300:]}")
    if dur < 1.0:
        padded = out_wav.with_name(out_wav.stem + "_pad.wav")
        subprocess.run([ffmpeg, "-v", "error", "-y", "-i", str(out_wav), "-af", "apad", "-t", "1", str(padded)], check=True)
        return padded
    return out_wav


def load_shots(args, pack):
    """读取出镜段：--shots 文件优先，否则取 pack.pip.shots[]。"""
    raw = None
    if args.shots:
        data = json.loads(Path(args.shots).read_text(encoding="utf-8-sig"))
        raw = data.get("shots") if isinstance(data, dict) else data
    else:
        raw = (pack.get("pip") or {}).get("shots")
    if not isinstance(raw, list) or not raw:
        raise SystemExit("没有出镜段：请在 --pack 的 pip.shots[] 或 --shots 文件里写 [{t0,t1,mode}]")
    shots = []
    for i, s in enumerate(raw):
        if not isinstance(s, dict):
            raise SystemExit(f"出镜段 #{i} 不是对象")
        t0, t1 = s.get("t0"), s.get("t1")
        if not isinstance(t0, (int, float)) or not isinstance(t1, (int, float)) or t1 <= t0 or t0 < 0:
            raise SystemExit(f"出镜段 #{i} 的 t0/t1 不合法")
        shots.append(dict(s, id=str(s.get("id") or f"s{i + 1:02d}"), index=i))
    return shots


def run_shots(args, host, key, pack_path):
    pack = json.loads(pack_path.read_text(encoding="utf-8"))
    shots = load_shots(args, pack)
    out_dir = Path(args.out_dir or (REPO / "out" / "avatar-shots")).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    index_path = out_dir / "cache-index.json"
    cache = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    image_path = Path(args.image).resolve()
    if not image_path.exists():
        raise SystemExit(f"形象图不存在：{args.image}")
    image_sha = _sha256_file(image_path)
    ffmpeg = find_bin("ffmpeg")
    ffprobe = find_bin("ffprobe")
    audio_p = Path(args.audio).resolve() if args.audio and not args.audio.startswith(("http", "ssupload:", "data:")) else None
    if not args.dry_run and not key:
        raise SystemExit("未配置 VIDU_API_KEY（请在仓库根 .env.local 中填写）")
    if not args.dry_run and not args.audio:
        raise SystemExit("--pack 逐段模式需要 --audio 整条本地干音轨（按 t0/t1 切片）")
    if not args.dry_run and not audio_p:
        raise SystemExit("--audio 需为本地文件路径（逐段模式要按 t0/t1 切片）")
    if not args.dry_run and not audio_p.exists():
        raise SystemExit(f"干音文件不存在：{args.audio}")

    image_uri = None
    plan = []
    for shot in shots:
        sid = shot["id"]
        t0, t1 = float(shot["t0"]), float(shot["t1"])
        dur = t1 - t0
        seconds = max(1, int(math.floor(dur + 1e-6)))
        actions = auto_actions(shot, seconds, shot["index"])
        audio_src = shot.get("audio")
        if audio_src:
            audio_file = Path(audio_src)
            if not audio_file.is_absolute():
                audio_file = (pack_path.parent / audio_file).resolve()
        else:
            audio_file = out_dir / sid / "audio.wav"
            if not args.dry_run and audio_p:
                sliced = slice_audio(ffmpeg, audio_p, t0, t1, audio_file)
                audio_file = sliced
        audio_sha = _sha256_file(audio_file) if audio_file.exists() else ""
        req = {
            "model": args.model, "resolution": args.resolution,
            "image_sha": image_sha, "audio_sha": audio_sha,
            "duration": round(dur, 3), "actions": actions,
        }
        digest = hashlib.sha256(json.dumps(req, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:16]
        item = {"id": sid, "index": shot["index"], "t0": t0, "t1": t1, "dur": dur,
                "mode": shot.get("mode", ""), "actions": actions, "digest": digest,
                "request": req, "dir": out_dir / sid, "audio": audio_file, "cached": False, "task_id": ""}
        if not args.redo:
            existing_clip = item["dir"] / "clip.mp4"
            existing_meta = item["dir"] / "meta.json"
            meta_ok = False
            meta = {}
            if existing_clip.is_file() and existing_meta.is_file():
                try:
                    meta = json.loads(existing_meta.read_text(encoding="utf-8"))
                except ValueError:
                    meta = {}
                meta_ok = meta.get("request") == req
            if digest in cache and Path(cache[digest].get("file", "")).is_file():
                item["cached"] = True
                item["cache_file"] = Path(cache[digest]["file"])
            elif meta_ok:
                item["cached"] = True
                item["cache_file"] = existing_clip
                cache[digest] = {"file": str(existing_clip), "task_id": meta.get("task_id", ""), "id": sid}
                index_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
            else:
                task_file = item["dir"] / "task.json"
                if task_file.exists():
                    try:
                        old = json.loads(task_file.read_text(encoding="utf-8"))
                    except ValueError:
                        old = {}
                    if old.get("request") == req and old.get("task_id"):
                        item["task_id"] = str(old["task_id"])
        plan.append(item)

    print(f"[shots] {len(plan)} 段 | 输出 {out_dir} | 形象图 {image_path.name}", flush=True)
    for it in plan:
        state = "缓存命中" if it["cached"] else (f"续查任务 {it['task_id']}" if it["task_id"] else "待生成")
        print(f"  {it['id']}  {it['t0']:.1f}-{it['t1']:.1f}s ({it['dur']:.1f}s)  {it['mode']}  {state}", flush=True)
        for act in it["actions"]:
            a, b = act["time_range"]
            print(f"      {a:>2}-{b:>2}s  {act['text']}", flush=True)
    if args.dry_run:
        print("[dry-run] 未上传、未提交任务。去掉 --dry-run 才会调用 Vidu。", flush=True)
        return plan

    for it in plan:
        sid = it["id"]
        shot_dir = it["dir"]
        shot_dir.mkdir(parents=True, exist_ok=True)
        clip = shot_dir / "clip.mp4"
        if it["cached"]:
            shutil.copy2(it["cache_file"], clip)
            print(f"[reuse] {sid} 复用缓存 {it['cache_file']}", flush=True)
        else:
            if image_uri is None:
                image_uri = upload_local_file(host, key, image_path)
            task_file = shot_dir / "task.json"
            task_id = it["task_id"]
            if task_id:
                print(f"[resume] {sid} 续查 Vidu 任务 {task_id}", flush=True)
            else:
                audio_uri = upload_local_file(host, key, it["audio"])
                timeline = json.dumps({"actions": it["actions"]}, ensure_ascii=False)
                payload = {"model": args.model, "image": image_uri, "audio": audio_uri,
                           "resolution": args.resolution, "timeline": timeline}
                created = vidu_json(host, key, "POST", "/ent/s_avatar/offline", payload, timeout=45)
                task_id = str(created.get("task_id") or created.get("id") or "")
                if not task_id:
                    raise RuntimeError(f"{sid}：Vidu 未返回 task_id: {created}")
                task_file.write_text(json.dumps({"task_id": task_id, "request": it["request"]}, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"[vidu] {sid} task created: id={task_id}", flush=True)
            # 轮询
            t_start = time.time()
            wait_s = 3.0
            while True:
                if time.time() - t_start > args.timeout:
                    raise TimeoutError(f"{sid}：Vidu 任务 {task_id} 超时（>{args.timeout}s）。重跑原命令会按 task.json 续查")
                time.sleep(wait_s)
                wait_s = min(8.0, wait_s + 0.8)
                st = vidu_json(host, key, "GET", f"/ent/v2/tasks/{task_id}/creations", timeout=20)
                state = st.get("state", "")
                print(f"  [poll] {sid} task={task_id} state={state} {time.time() - t_start:.0f}s", flush=True)
                if state == "success":
                    creations = st.get("creations") or []
                    if not creations or not creations[0].get("url"):
                        raise RuntimeError(f"{sid}：任务成功但未返回视频 URL")
                    with urllib.request.urlopen(creations[0]["url"], timeout=180) as r, open(clip, "wb") as fp:
                        shutil.copyfileobj(r, fp)
                    (shot_dir / "meta.json").write_text(json.dumps(
                        {"request": it["request"], "task_id": task_id, "credits": st.get("credits", 0)},
                        ensure_ascii=False, indent=1), encoding="utf-8")
                    if task_file.exists():
                        task_file.unlink()
                    cache[it["digest"]] = {"file": str(clip), "task_id": task_id, "id": sid}
                    index_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
                    print(f"[saved] {clip} ({clip.stat().st_size / 1024 / 1024:.2f} MB)", flush=True)
                    break
                if state in ("failed", "canceled", "error"):
                    if task_file.exists():
                        task_file.unlink()
                    raise RuntimeError(f"{sid}：Vidu 任务失败 code={st.get('err_code')} msg={st.get('err_msg')}；已清除任务记录，处理后重跑会重新提交")
        shot["src"] = _rel_src(clip, pack_path)

    allowed = ("t0", "t1", "mode", "position", "shape", "widthPct", "side", "src", "label")
    pip = pack.get("pip") or {}
    pip["shots"] = [{k: v for k, v in s.items() if k in allowed} for s in shots]
    pip["enabled"] = True
    pack["pip"] = pip
    pack_path.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[wire] updated {pack_path.name} -> {len(shots)} 段 src", flush=True)
    return plan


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
    ap.add_argument("--out", default="", help="输出数字人 MP4 路径（单条模式）")
    ap.add_argument("--write-pack", default="", help="可选自动写入 pack.json 的 pip.src 字段")
    ap.add_argument("--pack", default="", help="逐段模式：读取 pack.pip.shots[]，生成后回写各段 src")
    ap.add_argument("--shots", default="", help="逐段模式：出镜段 JSON 文件（缺省用 pack.pip.shots[]）")
    ap.add_argument("--out-dir", default="", help="逐段模式输出目录（默认 out/avatar-shots）")
    ap.add_argument("--dry-run", action="store_true", help="只打印出镜段、干音切片与动作时间轴，不上传不提交任务")
    ap.add_argument("--redo", action="store_true", help="忽略缓存与未完成任务，强制重新生成")
    args = ap.parse_args()

    key = os.environ.get("VIDU_API_KEY", "").strip()
    host = os.environ.get("VIDU_API_HOST", "https://api.vidu.cn").strip().rstrip("/")

    if args.pack:
        if not args.image:
            ap.error("逐段模式必须提供 --image（形象图）")
        run_shots(args, host, key, Path(args.pack).resolve())
        return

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
