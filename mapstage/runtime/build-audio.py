#!/usr/bin/env python3
"""
MapStage Phase 3 — 自动化配音（Neural TTS）+ 自动对齐 + 纪录片音效（SFX）+ 自动闪避 BGM 混音器。

用法：
  # 1. 对齐已有 pack.json 的时间窗，自动生成配音 + 盖章/气泡/切割音效 + 自动闪避 BGM：
  python mapstage/runtime/build-audio.py \
      --pack mapstage/site/examples/pack-ningxia-history.json \
      --story mapstage/site/examples/story-ningxia-history.json \
      --out out/ningxia-audio.m4a

  # 2. 自定义语音/语速/自带 BGM，并导出 SRT 字幕：
  python mapstage/runtime/build-audio.py \
      --pack mapstage/site/examples/pack-ningxia-history.json \
      --voice zh-CN-YunjianNeural --rate "+6%" --bgm my-bgm.mp3 \
      --srt out/ningxia.srt --out out/ningxia-audio.m4a

  # 3. --auto-align 模式（适合全新文案：按真实 TTS 语速自动生成每句 t0/t1 并写出对齐后的 pack）：
  python mapstage/runtime/build-audio.py --pack raw-pack.json --auto-align --write-pack aligned-pack.json --out out/audio.m4a
"""
import argparse
import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

SR = 48000
REPO = Path(__file__).resolve().parents[2]

DOUBAO_TTS3_BASE = "https://voice.cn-beijing.volces.com/api/v3/text-to-speech"
DOUBAO_VOICE_PRESETS = {
    "doubao-yichen": "multi_male_ruyayichen_v3_uranus_bigtts",      # 儒雅逸辰 3.0（历史人文解说首选）
    "doubao-yunzhou": "multi_male_m191_v3_uranus_bigtts",           # 云舟 3.0（沉稳新闻/科普男声）
    "doubao-boke": "multi_male_shenyeboke_v3_uranus_bigtts",        # 深夜播客 3.0（磁性叙事男声）
    "doubao-taocheng": "multi_male_taocheng_v3_uranus_bigtts",      # 陶橙 3.0（轻快科普男声）
    "doubao-tuanzi": "multi_female_tuanzi_v3_uranus_bigtts",        # 团子 3.0（自然女声）
    "doubao-zhixing": "multi_female_zhixingnv_v3_uranus_bigtts",    # 知性女声 3.0
}


def load_local_env():
    """从仓库根 .env.local / .env 自动读取私密配置（不覆盖已有环境变量）。"""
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


def rate_str_to_speed_mult(rate_str: str) -> float:
    """将 '+20%' / '-10%' 语速转为豆包 Seed-TTS 3.0 speed 倍率（范围 [0.5, 2.0]）。"""
    m = re.match(r"^\s*([+-]?\d+(?:\.\d+)?)\s*%?\s*$", str(rate_str or "0"))
    if not m:
        return 1.0
    val = float(m.group(1))
    spd = 1.0 + val / 100.0
    return round(max(0.5, min(2.0, spd)), 3)


def synth_doubao_tts(text, out_mp3, speaker, rate, api_key, model_id="doubao-seed-tts-3.0",
                     instructions=None, session_id=""):
    """调用火山引擎豆包语音合成大模型 3.0 HTTP 单向流式接口（voice.cn-beijing.volces.com）。"""
    if not api_key:
        raise RuntimeError("未配置 VOLC_SPEECH_API_KEY（请在仓库根 .env.local 中填写）")
    voice_id = DOUBAO_VOICE_PRESETS.get(speaker, speaker)
    speed = rate_str_to_speed_mult(rate)
    voice_settings = {
        "speed": speed,
        "volume": 1.0,
        "fidelity_boost": True,
    }
    if instructions:
        voice_settings["instructions"] = [instructions] if isinstance(instructions, str) else list(instructions)
    payload = {
        "text": text,
        "model_id": model_id or "doubao-seed-tts-3.0",
        "output_format": {
            "format": "mp3",
            "sample_rate": 24000,
            "bit_rate": 160000,
        },
        "voice_settings": voice_settings,
        "enable_subtitle": False,
    }
    if session_id:
        payload["session_id"] = session_id

    base = os.environ.get("VOLC_SPEECH_BASE_URL", DOUBAO_TTS3_BASE).rstrip("/")
    url = f"{base}/{urllib.parse.quote(voice_id, safe='')}/streaming"
    headers = {
        "Content-Type": "application/json",
        "X-Api-Key": api_key,
        "X-Request-Id": str(uuid.uuid4()),
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            audio_bytes = bytearray()
            err_obj = None
            for raw_ln in resp:
                ln = raw_ln.decode("utf-8", errors="replace").strip()
                if not ln:
                    continue
                obj = json.loads(ln)
                ev = obj.get("event")
                if ev == "audio" and obj.get("audio"):
                    audio_bytes.extend(base64.b64decode(obj["audio"]))
                elif ev == "error":
                    err_obj = obj.get("error") or obj
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"豆包 TTS 3.0 HTTP {e.code}: {detail}")

    if err_obj:
        raise RuntimeError(f"豆包 TTS 3.0 错误: {err_obj}")
    if not audio_bytes:
        raise RuntimeError("豆包 TTS 3.0 未返回音频数据")
    Path(out_mp3).write_bytes(bytes(audio_bytes))


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob("ffmpeg.exe"):
            return str(p)
    raise FileNotFoundError("未找到 ffmpeg，请将其加入 PATH 或安装 Gyan.FFmpeg")


def strip_markup(text):
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))
    s = re.sub(r"==([^=]+)==", r"\1", s)
    s = re.sub(r"~~([^~]+)~~", r"\1", s)
    return s.strip()


def tts_clean_text(text):
    """清理高亮标记留下的中文间空格与连字符，避免 Edge TTS 插入异常长停顿导致拖拍或截断。"""
    s = strip_markup(text)
    s = re.sub(r"(\d{4})\s*[—–\-]\s*(\d{4})", r"\1到\2", s)
    s = s.replace("+", "加")
    # 去掉中文/数字/中文标点之间的多余空格（保留英文单词间空格）
    cjk_or_num = r"[\u4e00-\u9fff0-9，。？！、；：（）《》“”·]"
    s = re.sub(rf"(?<={cjk_or_num})\s+(?={cjk_or_num})", "", s)
    return s.strip()


def caption_plain_text(cap):
    if cap.get("segments"):
        return "".join(seg.get("text", "") for seg in cap["segments"]).strip()
    return strip_markup(cap.get("text", ""))


def format_srt_time(sec):
    ms = int(round(max(0.0, sec) * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


async def synth_edge_tts(text, out_mp3, voice, rate):
    import edge_tts
    comm = edge_tts.Communicate(text, voice=voice, rate=rate, connect_timeout=8, receive_timeout=15)
    await asyncio.wait_for(comm.save(str(out_mp3)), timeout=18.0)


def synth_windows_sapi(text, out_wav):
    safe = text.replace("'", "''")
    ps = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$s.Rate = 2; "
        f"$s.SetOutputToWaveFile('{out_wav}'); "
        f"$s.Speak('{safe}'); "
        "$s.Dispose();"
    )
    res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Windows SAPI 合成失败: {res.stderr}")


def decode_to_mono_48k(ffmpeg, src_path, dst_wav, atempo=1.0):
    af = ["silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02"]
    # FFmpeg atempo 单级支持 [0.5, 2.0]
    spd = max(0.5, min(2.0, float(atempo)))
    if abs(spd - 1.0) > 0.015:
        af.append(f"atempo={spd:.3f}")
    af.append("loudnorm=I=-16:TP=-1.5:LRA=9")
    cmd = [
        ffmpeg, "-y", "-i", str(src_path),
        "-af", ",".join(af),
        "-ac", "1", "-ar", str(SR), "-sample_fmt", "s16",
        str(dst_wav),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg 解码失败: {res.stderr[-300:]}")
    data, sr = sf.read(str(dst_wav), dtype="float32")
    if data.ndim > 1:
        data = data.mean(axis=1)
    # 尾部裁剪静音（保留 40ms 尾音自然收口）
    nz = np.where(np.abs(data) > 0.008)[0]
    if len(nz):
        end = min(len(data), int(nz[-1]) + int(0.04 * SR))
        data = data[:end]
    return data


# ── 程序化纪录片音效合成（零版权风险，48kHz float32）─────────
def sfx_thud():
    """厚重盖章“咚”声（适合 stamp 大印章落地）"""
    dur = 0.42
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = 92.0 * np.exp(-t * 9.0) + 34.0
    phase = 2 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t * 8.5)
    # 纸张/印泥短促撞击瞬态
    rng = np.random.default_rng(42)
    click = rng.standard_normal(len(t)) * np.exp(-t * 55.0)
    b, a = signal.butter(2, 1600 / (SR / 2), btype="low")
    click = signal.lfilter(b, a, click) * 0.45
    y = (body * 0.85 + click) * np.minimum(1.0, t / 0.004)
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.72).astype(np.float32)


def sfx_pop():
    """清脆温润“啵”声（适合补充卡片与人物气泡弹出）"""
    dur = 0.14
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = 320.0 + 360.0 * np.exp(-t * 28.0)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    y = np.sin(phase) * np.exp(-t * 26.0) * np.minimum(1.0, t / 0.006)
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.36).astype(np.float32)


def sfx_cut():
    """干脆金属/纸面切割“唰”声（适合 cut / slash 疆域切割）"""
    dur = 0.36
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(77)
    n = rng.standard_normal(len(t))
    b, a = signal.butter(2, [600 / (SR / 2), 4200 / (SR / 2)], btype="band")
    sw = signal.lfilter(b, a, n)
    env = np.sin(np.pi * np.minimum(1.0, t / dur)) ** 1.6 * np.exp(-t * 3.5)
    y = sw * env
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.42).astype(np.float32)


def sfx_spark():
    """细微电焊/火花“滋啦”声（适合 spark 标记）"""
    dur = 0.45
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(99)
    bursts = (rng.random(len(t)) > 0.96).astype(np.float32) * rng.standard_normal(len(t))
    b, a = signal.butter(2, 2400 / (SR / 2), btype="high")
    hi = signal.lfilter(b, a, bursts + rng.standard_normal(len(t)) * 0.12)
    env = np.minimum(1.0, t / 0.03) * np.exp(-t * 3.2)
    y = hi * env
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.32).astype(np.float32)


def sfx_alert():
    """克制低沉提示音（适合 cross 叉号 / 风险警示）"""
    dur = 0.28
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    y = (np.sin(2 * np.pi * 220 * t) + 0.5 * np.sin(2 * np.pi * 330 * t)) * np.exp(-t * 11.0)
    y *= np.minimum(1.0, t / 0.008)
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.35).astype(np.float32)


def sfx_whoosh():
    """柔和气流感过渡“呼”声（适合主持人形态平滑变形 morph 与全屏实拍进出）"""
    dur = 0.30
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(131)
    n = rng.standard_normal(len(t))
    b, a = signal.butter(2, [280 / (SR / 2), 1850 / (SR / 2)], btype="band")
    sw = signal.lfilter(b, a, n)
    env = np.sin(np.pi * np.minimum(1.0, t / dur)) ** 1.5
    y = sw * env
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.34).astype(np.float32)


def sfx_tick():
    """清脆干爽荧光笔/纸面划重点“嚓”声（适合 media[].highlights[] 划词）"""
    dur = 0.13
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(149)
    n = rng.standard_normal(len(t))
    b, a = signal.butter(2, [1400 / (SR / 2), 4800 / (SR / 2)], btype="band")
    brush = signal.lfilter(b, a, n) * np.minimum(1.0, t / 0.015) * np.exp(-t * 22.0)
    click = np.sin(2 * np.pi * 920 * t) * np.exp(-t * 48.0) * 0.35
    y = brush * 0.78 + click
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.28).astype(np.float32)


def sfx_impact():
    """沉稳克制的纪录片重音冲击（专供全片唯一 hero: true 最重高潮镜头）"""
    dur = 0.56
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    f_sub = 98.0 * np.exp(-t * 6.5) + 42.0
    sub = np.sin(2 * np.pi * np.cumsum(f_sub) / SR) * np.exp(-t * 5.2)
    harm = (0.45 * np.sin(2 * np.pi * 146.83 * t) + 0.25 * np.sin(2 * np.pi * 220.0 * t)) * np.exp(-t * 6.8)
    rng = np.random.default_rng(173)
    hit = rng.standard_normal(len(t)) * np.exp(-t * 42.0)
    b, a = signal.butter(2, 1100 / (SR / 2), btype="low")
    hit = signal.lfilter(b, a, hit) * 0.5
    y = (sub * 0.85 + harm * 0.55 + hit) * np.minimum(1.0, t / 0.005)
    return (y / (np.max(np.abs(y)) + 1e-6) * 0.78).astype(np.float32)


def gen_documentary_bgm(duration_s):
    """生成温润克制的历史纪录片铺底音乐（D 小调五声弦乐铺底 + 柔和脉冲，48kHz 立体声）"""
    n = int(math.ceil(duration_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    # 4 和弦循环（每 4 秒换一个和弦：Dm - Bb - C - Am，极简沉稳历史感）
    chords = [
        [146.83, 220.00, 293.66, 349.23],  # Dm
        [116.54, 174.61, 233.08, 293.66],  # Bb
        [130.81, 196.00, 261.63, 329.63],  # C
        [110.00, 164.81, 220.00, 261.63],  # Am
    ]
    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)
    chord_len = 4.0
    n_chords = int(math.ceil(duration_s / chord_len))
    for ci in range(n_chords):
        c0 = int(ci * chord_len * SR)
        c1 = min(n, int((ci + 1) * chord_len * SR))
        if c1 <= c0:
            break
        tc = t[c0:c1] - ci * chord_len
        env = np.minimum(1.0, tc / 0.45) * np.minimum(1.0, (chord_len - tc) / 0.45)
        freqs = chords[ci % len(chords)]
        pad_l = np.zeros(c1 - c0, dtype=np.float64)
        pad_r = np.zeros(c1 - c0, dtype=np.float64)
        for idx, f in enumerate(freqs):
            detune = 1.0 + (idx - 1.5) * 0.0012
            w = 0.28 if idx == 0 else 0.16
            pad_l += w * np.sin(2 * np.pi * f * tc) + 0.05 * np.sin(2 * np.pi * f * 2 * tc)
            pad_r += w * np.sin(2 * np.pi * f * detune * tc + 0.35) + 0.05 * np.sin(2 * np.pi * f * 2 * detune * tc)
        left[c0:c1] += pad_l * env
        right[c0:c1] += pad_r * env

    # 轻微节拍底鼓脉动（100 BPM = 每 0.6s 一次极柔和低频心跳）
    beat = 0.6
    for bi in range(int(duration_s / beat)):
        b0 = int(bi * beat * SR)
        blen = min(n - b0, int(0.18 * SR))
        if blen <= 0:
            break
        tb = np.arange(blen) / SR
        p = np.sin(2 * np.pi * (68.0 * np.exp(-tb * 10.0) + 42.0) * tb) * np.exp(-tb * 14.0)
        amp = 0.22 if bi % 2 == 0 else 0.11
        left[b0:b0 + blen] += p * amp
        right[b0:b0 + blen] += p * amp

    # 低通柔化（1.6kHz 以下，给人声留出全部中高频空间）
    b, a = signal.butter(2, 1600 / (SR / 2), btype="low")
    left = signal.lfilter(b, a, left)
    right = signal.lfilter(b, a, right)

    # 头尾柔和淡入淡出
    fade_in = np.minimum(1.0, t / 0.8)
    fade_out = np.minimum(1.0, np.maximum(0.0, (duration_s - t) / 1.6))
    stereo = np.stack([left * fade_in * fade_out, right * fade_in * fade_out], axis=1)
    peak = np.max(np.abs(stereo)) + 1e-6
    return (stereo / peak * 0.32).astype(np.float32)


def load_bgm_file(ffmpeg, bgm_path, duration_s, tmp_dir):
    dst = Path(tmp_dir) / "bgm_48k.wav"
    cmd = [
        ffmpeg, "-y", "-stream_loop", "-1", "-i", str(bgm_path),
        "-t", f"{duration_s:.3f}",
        "-af", f"afade=t=in:st=0:d=0.6,afade=t=out:st={max(0, duration_s - 1.5):.3f}:d=1.5,loudnorm=I=-18:TP=-2",
        "-ac", "2", "-ar", str(SR), str(dst),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"BGM 加载失败: {res.stderr[-300:]}")
    data, _ = sf.read(str(dst), dtype="float32")
    if data.ndim == 1:
        data = np.stack([data, data], axis=1)
    n = int(math.ceil(duration_s * SR))
    if len(data) < n:
        data = np.pad(data, ((0, n - len(data)), (0, 0)))
    return data[:n]


def collect_auto_sfx(pack, story):
    cues = []
    dur = float(pack.get("duration") or 0)
    for c in pack.get("callouts") or []:
        if c.get("hero"):
            cues.append((float(c["t0"]), "impact", f"hero-callout:{c.get('text', '')}"))
        elif c.get("style") == "stamp":
            cues.append((float(c["t0"]), "thud", f"stamp:{c.get('text', '')}"))
    for ov in pack.get("overlays") or []:
        if ov.get("hero"):
            cues.append((float(ov["t0"]), "impact", f"hero-overlay:{ov.get('id', '')}"))
        else:
            cues.append((float(ov["t0"]), "pop", f"overlay:{ov.get('id', '')}"))
    for b in pack.get("bubbles") or []:
        cues.append((float(b["t0"]), "pop", f"bubble:{b.get('id', '')}"))
    # 主持人形态切换 & 全屏素材进出（自动缩圆窗/恢复）配轻柔 whoosh；荧光笔划重点配 tick
    pip_cfg = pack.get("pip") or {}
    shots = sorted([s for s in (pip_cfg.get("shots") or []) if isinstance(s, dict) and "t0" in s], key=lambda s: float(s["t0"]))
    for si in range(1, len(shots)):
        cues.append((float(shots[si]["t0"]), "whoosh", f"pip-shot:{si}"))
    media = sorted([m for m in (pack.get("media") or []) if isinstance(m, dict) and "t0" in m and "t1" in m], key=lambda m: float(m["t0"]))
    full_media = [m for m in media if m.get("layout") == "full"]
    seam_tol = 0.15 + 1e-6
    for mi, m in enumerate(full_media):
        t0, t1 = float(m["t0"]), float(m["t1"])
        adj_prev = mi > 0 and abs(t0 - float(full_media[mi - 1]["t1"])) <= seam_tol
        adj_next = mi + 1 < len(full_media) and abs(float(full_media[mi + 1]["t0"]) - t1) <= seam_tol
        if t0 > 0.05 and not adj_prev:
            cues.append((t0, "whoosh", f"media-in:{m.get('id', '')}"))
        if (dur <= 0 or t1 < dur - 0.1) and not adj_next:
            cues.append((t1, "whoosh", f"media-out:{m.get('id', '')}"))
    for m in media:
        for hi, hl in enumerate(m.get("highlights") or []):
            if isinstance(hl, dict) and "t0" in hl:
                cues.append((float(hl["t0"]), "tick", f"hl:{m.get('id', '')}#{hi}"))
    if story:
        for r in story.get("routes") or []:
            if r.get("style") in ("cut", "slash") and r.get("draw"):
                cues.append((float(r["draw"][0]), "cut", f"route:{r.get('id', '')}"))
        for mk in story.get("markers") or []:
            k = mk.get("kind")
            if k == "spark":
                cues.append((float(mk["t0"]), "spark", f"marker:{mk.get('id', '')}"))
            elif k == "cross":
                cues.append((float(mk["t0"]), "alert", f"marker:{mk.get('id', '')}"))
    # 按类型独立去重：同一音效在 0.18s 内不重复叠放（即使中间隔了其他类型也不打断）
    cues.sort(key=lambda x: x[0])
    dedup = []
    last_by_kind = {}
    for t, kind, note in cues:
        if kind in last_by_kind and abs(t - last_by_kind[kind]) < 0.18:
            continue
        last_by_kind[kind] = t
        dedup.append((t, kind, note))
    return dedup


def mix_into(stereo_buf, mono_or_stereo, t_sec, gain=1.0):
    i0 = max(0, int(round(t_sec * SR)))
    if i0 >= len(stereo_buf):
        return
    if mono_or_stereo.ndim == 1:
        seg = np.stack([mono_or_stereo, mono_or_stereo], axis=1)
    else:
        seg = mono_or_stereo
    n = min(len(seg), len(stereo_buf) - i0)
    stereo_buf[i0:i0 + n] += seg[:n] * gain


def pause_after_caption(txt: str, is_chapter_end: bool = False) -> float:
    """按标点与章节边界给自然真人播音停顿，绝不对语音做变速压缩。"""
    if is_chapter_end:
        return 0.48
    s = str(txt or "").strip()
    if s.endswith(("。", "！", "？", "!", "?")):
        return 0.26
    if s.endswith(("，", "；", "：", ",", ";", "—", "…")):
        return 0.12
    return 0.06


def build_time_warper(old_caps, new_caps, old_dur, new_dur):
    """基于逐句旧/新起止时间构造严格单调分段线性重映射 warp(t_old) -> t_new。"""
    pairs = [(0.0, 0.0)]
    for oc, nc in zip(old_caps, new_caps):
        ot0, ot1 = float(oc.get("t0", 0.0)), float(oc.get("t1", 0.0))
        nt0, nt1 = float(nc.get("t0", 0.0)), float(nc.get("t1", 0.0))
        if ot0 > pairs[-1][0] + 1e-4:
            pairs.append((ot0, max(pairs[-1][1], nt0)))
        if ot1 > pairs[-1][0] + 1e-4:
            pairs.append((ot1, max(pairs[-1][1], nt1)))
    if old_dur > pairs[-1][0] + 1e-4:
        pairs.append((float(old_dur), max(pairs[-1][1], float(new_dur))))

    def warp(t):
        x = float(t)
        if x <= pairs[0][0]:
            return round(pairs[0][1], 2)
        if x >= pairs[-1][0]:
            return round(pairs[-1][1], 2)
        lo, hi = 0, len(pairs) - 1
        while lo + 1 < hi:
            mid = (lo + hi) // 2
            if pairs[mid][0] <= x:
                lo = mid
            else:
                hi = mid
        x0, y0 = pairs[lo]
        x1, y1 = pairs[hi]
        frac = 0.0 if x1 <= x0 else (x - x0) / (x1 - x0)
        return round(y0 + (y1 - y0) * frac, 2)

    return warp


def warp_pack_timings(pack, warp, new_dur):
    """将 pack.json 中除 captions 外的所有视觉/章节/卡片/素材/主持人时间轴同步重映射。"""
    pack["duration"] = round(float(new_dur), 2)
    for key in ("chapters", "callouts", "bubbles", "overlays", "media"):
        for it in pack.get(key) or []:
            if "t0" in it:
                it["t0"] = warp(it["t0"])
            if "t1" in it:
                it["t1"] = max(it["t0"] + 0.1, warp(it["t1"]))
            if isinstance(it.get("focus"), list):
                it["focus"] = [[warp(f[0]), f[1]] for f in it["focus"]]
            if isinstance(it.get("highlights"), list):
                for hl in it["highlights"]:
                    if "t0" in hl:
                        hl["t0"] = warp(hl["t0"])
                    if "t1" in hl:
                        hl["t1"] = max(hl["t0"] + 0.1, warp(hl["t1"]))
    pip = pack.get("pip") or {}
    shots = pip.get("shots") or []
    for sh in shots:
        if "t0" in sh:
            sh["t0"] = warp(sh["t0"])
        if "t1" in sh:
            sh["t1"] = max(sh["t0"] + 0.1, warp(sh["t1"]))
    if pack.get("chapters"):
        pack["chapters"][-1]["t1"] = pack["duration"]
    if shots:
        shots[-1]["t1"] = pack["duration"]
    return pack


def warp_story_timings(story, warp, new_dur):
    """将 story.json 中全部镜头、路线、标点、区域、时代与 3D 全景同步重映射到原生 1.0x 人声时间轴。"""
    story["duration"] = round(float(new_dur), 2)
    shots = story.get("shots") or []
    for i, sh in enumerate(shots):
        old_t = float(sh.get("t", 0.0))
        new_t = warp(old_t)
        if "move" in sh and sh["move"] is not None:
            old_mv = float(sh["move"])
            new_mv = round(max(0.2, new_t - warp(max(0.0, old_t - old_mv))), 2)
            sh["move"] = new_mv
        sh["t"] = new_t
        if i > 0:
            gap = round(sh["t"] - float(shots[i - 1]["t"]), 2)
            mv = float(sh.get("move", 1.2))
            if mv > gap - 0.12:
                sh["move"] = round(max(0.2, gap - 0.12), 2)
    for r in story.get("routes") or []:
        if isinstance(r.get("draw"), list) and len(r["draw"]) >= 2:
            d0 = warp(r["draw"][0])
            d1 = max(d0 + 0.1, warp(r["draw"][1]))
            r["draw"] = [d0, d1]
        if r.get("hold") is not None:
            r["hold"] = warp(r["hold"])
        if r.get("hide") is not None:
            r["hide"] = warp(r["hide"])
    for key in ("markers", "eras", "cards", "panoramas", "biomes", "actors", "flows", "territoryFx", "spotlights", "geoNotes"):
        for it in story.get(key) or []:
            if "t0" in it:
                it["t0"] = warp(it["t0"])
            if "t1" in it:
                it["t1"] = max(it["t0"] + 0.1, warp(it["t1"]))
            if key == "actors":
                mot = it.get("motion")
                if isinstance(mot, dict):
                    if "start" in mot:
                        mot["start"] = warp(mot["start"])
                    if "end" in mot:
                        mot["end"] = max(mot.get("start", it.get("t0", 0)) + 0.1, warp(mot["end"]))
                bdg = it.get("badge")
                if isinstance(bdg, dict) and "at" in bdg:
                    bdg["at"] = warp(bdg["at"])
            if key == "geoNotes" and isinstance(it.get("keyframes"), list):
                it["keyframes"] = [[warp(kf[0]), kf[1]] for kf in it["keyframes"] if isinstance(kf, list) and len(kf) >= 2]
    for reg in story.get("regions") or []:
        for st in reg.get("states") or []:
            if "t0" in st:
                st["t0"] = warp(st["t0"])
            if "t1" in st:
                st["t1"] = max(st["t0"] + 0.1, warp(st["t1"]))
    for b in story.get("beats") or []:
        if "t" in b:
            b["t"] = warp(b["t"])
    return story


def main():
    load_local_env()
    ap = argparse.ArgumentParser(description="MapStage Phase 3: TTS 配音（Edge / 豆包 Seed-TTS）+ SFX + 自动闪避 BGM 混音器")
    ap.add_argument("--pack", required=True, help="pack.json 路径")
    ap.add_argument("--story", default="", help="可选 story.json 路径（用于自动提取切割/火花/红叉音效节点）")
    ap.add_argument("--out", required=True, help="输出音频路径（.m4a / .mp3 / .wav）")
    ap.add_argument("--provider", choices=["auto", "edge", "doubao"], default="edge", help="TTS 引擎：默认 edge（免费预览）；待用户定稿确认后再显式传 doubao（豆包语音合成大模型 3.0）")
    ap.add_argument("--voice", default="", help="语音名：Edge 如 zh-CN-YunxiNeural；豆包 3.0 如 doubao-yichen / doubao-yunzhou / multi_male_ruyayichen_v3_uranus_bigtts")
    ap.add_argument("--resource-id", default="", help="豆包模型 ID（默认 doubao-seed-tts-3.0）")
    ap.add_argument("--instructions", default="", help="豆包 TTS 3.0 表达指令，例如 '沉稳有力、娓娓道来'")
    ap.add_argument("--rate", default="+0%%", help="TTS 基础语速（自然沉稳讲解推荐 -5%%~+5%%，快节奏短视频可调 +10%%~+15%%）")
    ap.add_argument("--bgm", default="", help="可选自定义 BGM 音频文件（不填则自动生成温润纪录片铺底音乐）")
    ap.add_argument("--no-bgm", action="store_true", help="关闭背景音乐")
    ap.add_argument("--no-sfx", action="store_true", help="关闭动作音效")
    ap.add_argument("--voice-only", default="", help="可选额外导出纯人声干音文件（无BGM/无SFX，专供 Vidu S3 非实时数字人口型驱动）")
    ap.add_argument("--fallback-edge", action="store_true", help="豆包调用失败时自动降级到 Edge TTS（默认显式报错）")
    ap.add_argument("--auto-align", action="store_true", help="按纯 1.0x 原生 TTS 时长重排字幕（零 atempo 变速），并分段线性同步 pack 与 story 时间轴")
    ap.add_argument("--write-pack", default="", help="配合 --auto-align 输出重排后的 pack.json")
    ap.add_argument("--write-story", default="", help="配合 --auto-align --story 输出同步重排后的 story.json")
    ap.add_argument("--cache-dir", default="", help="可选单句 TTS 本地缓存目录（按音色/语速/文本哈希复用，重混秒出）")
    ap.add_argument("--workers", type=int, default=4, help="豆包 TTS 并发合成线程数（默认 4，设 1 为串行）")
    ap.add_argument("--srt", default="", help="可选导出 SRT 字幕文件路径")
    args = ap.parse_args()

    # 解析 provider 与默认音色（默认优先走免费 Edge TTS 预览，只有用户显式传 --provider doubao 或豆包音色时才调付费豆包）
    volc_key = os.environ.get("VOLC_SPEECH_API_KEY", "").strip()
    model_id = (args.resource_id or os.environ.get("VOLC_SPEECH_MODEL_ID") or "doubao-seed-tts-3.0").strip()
    voice_arg = args.voice.strip()
    if args.provider == "auto":
        if voice_arg in DOUBAO_VOICE_PRESETS or "_bigtts" in voice_arg or voice_arg.startswith(("multi_", "zh_male_", "zh_female_")):
            provider = "doubao"
        elif not voice_arg and volc_key:
            provider = "doubao"
        else:
            provider = "edge"
    else:
        provider = args.provider

    if not voice_arg:
        voice_arg = "doubao-yichen" if provider == "doubao" else "zh-CN-YunxiNeural"
    doubao_session_id = str(uuid.uuid4()) if provider == "doubao" else ""

    ffmpeg = find_ffmpeg()
    pack_path = Path(args.pack).resolve()
    pack = json.loads(pack_path.read_text(encoding="utf-8"))
    story = json.loads(Path(args.story).resolve().read_text(encoding="utf-8")) if args.story else None
    duration = float(pack.get("duration") or 30.0)
    captions = pack.get("captions") or []

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="ms_audio_") as tmp:
        tmp_dir = Path(tmp)
        raw_clips = []
        used_engine = "doubao_tts" if provider == "doubao" else "edge_tts"

        # 1. 逐句合成语音（支持本地单句缓存与豆包并发加速）
        real_voice = DOUBAO_VOICE_PRESETS.get(voice_arg, voice_arg) if provider == "doubao" else voice_arg
        cache_dir = Path(args.cache_dir).resolve() if args.cache_dir else None
        if cache_dir:
            cache_dir.mkdir(parents=True, exist_ok=True)
        n_workers = max(1, int(args.workers))
        print(f"[tts] provider={provider} | voice={real_voice} | captions={len(captions)} | rate={args.rate} | workers={n_workers} | auto_align={args.auto_align}", flush=True)

        def synth_one(idx, cap):
            txt = caption_plain_text(cap)
            tts_txt = tts_clean_text(txt)
            if not tts_txt:
                return idx, tts_txt, None, used_engine
            mp3_p = tmp_dir / f"cap_{idx:03d}.mp3"
            cache_hit = None
            if cache_dir:
                ck = hashlib.sha256(f"{provider}|{real_voice}|{model_id}|{args.rate}|{args.instructions}|{tts_txt}".encode("utf-8")).hexdigest()[:20]
                cache_hit = cache_dir / f"{ck}.mp3"
                if cache_hit.exists() and cache_hit.stat().st_size > 200:
                    shutil.copyfile(cache_hit, mp3_p)
                    return idx, tts_txt, mp3_p, used_engine
            tts_ok = False
            last_exc = None
            eng = used_engine
            src_audio = mp3_p
            for _attempt in range(3):
                try:
                    if provider == "doubao":
                        synth_doubao_tts(tts_txt, mp3_p, real_voice, args.rate, volc_key, model_id,
                                         instructions=args.instructions or None, session_id=doubao_session_id)
                    else:
                        asyncio.run(synth_edge_tts(tts_txt, mp3_p, real_voice, args.rate))
                    tts_ok = True
                    break
                except Exception as exc:
                    last_exc = exc
                    if provider == "doubao" and "45000030" in str(exc):
                        break
                    import time as _t; _t.sleep(0.5 * (_attempt + 1))
            if not tts_ok:
                if provider == "doubao" and not args.fallback_edge:
                    raise RuntimeError(f"豆包语音合成失败（第 {idx + 1} 句）：{last_exc}")
                if provider == "doubao" and args.fallback_edge:
                    print(f"  [warn] doubao fallback -> edge_tts on line {idx}: {last_exc}", flush=True)
                    eng = "edge_tts(fallback)"
                    asyncio.run(synth_edge_tts(tts_txt, mp3_p, "zh-CN-YunxiNeural", args.rate))
                else:
                    eng = "windows_sapi"
                    print(f"  [warn] edge_tts fallback on line {idx}: {last_exc}", flush=True)
                    sapi_wav = tmp_dir / f"cap_{idx:03d}_sapi.wav"
                    synth_windows_sapi(tts_txt, sapi_wav)
                    src_audio = sapi_wav
            if cache_hit and src_audio == mp3_p and mp3_p.exists():
                shutil.copyfile(mp3_p, cache_hit)
            return idx, tts_txt, src_audio, eng

        synth_results = {}
        if n_workers > 1:
            with ThreadPoolExecutor(max_workers=n_workers) as pool:
                futs = [pool.submit(synth_one, idx, cap) for idx, cap in enumerate(captions)]
                for fut in as_completed(futs):
                    idx, tts_txt, src_audio, eng = fut.result()
                    synth_results[idx] = (tts_txt, src_audio, eng)
        else:
            for idx, cap in enumerate(captions):
                idx, tts_txt, src_audio, eng = synth_one(idx, cap)
                synth_results[idx] = (tts_txt, src_audio, eng)

        old_caps_snapshot = [{"t0": float(c.get("t0", 0.0)), "t1": float(c.get("t1", 0.0))} for c in captions]
        old_duration = duration

        for idx, cap in enumerate(captions):
            tts_txt, src_audio, eng = synth_results[idx]
            if eng != used_engine and "fallback" in eng:
                used_engine = eng
            if not tts_txt or src_audio is None:
                raw_clips.append((idx, cap, np.zeros(0, dtype=np.float32)))
                continue
            wav_p = tmp_dir / f"cap_{idx:03d}.wav"
            used_spd = 1.0
            trimmed = False
            samples = decode_to_mono_48k(ffmpeg, src_audio, wav_p, atempo=1.0)
            dur_raw = len(samples) / SR

            if not args.auto_align:
                # 固定槽位模式：仅允许极轻度微调，超过 slot 才加速；推荐优先使用 --auto-align 保持全程恒定 1.00x 原速
                next_t0 = float(captions[idx + 1]["t0"]) if idx + 1 < len(captions) else duration
                max_end = min(duration - 0.04, max(float(cap["t1"]), min(next_t0 - 0.06, float(cap["t1"]) + 0.12)))
                slot_dur = max(0.35, max_end - float(cap["t0"]) - 0.03)
                if dur_raw > slot_dur:
                    need_spd = min(1.48, (dur_raw / slot_dur) * 1.01)
                    used_spd = need_spd
                    samples = decode_to_mono_48k(ffmpeg, src_audio, tmp_dir / f"cap_{idx:03d}_fit.wav", atempo=need_spd)
                    if len(samples) / SR > slot_dur + 0.04:
                        trimmed = True
                        max_n = int((slot_dur + 0.04) * SR)
                        samples = samples[:max_n]
                        fade_n = min(int(0.03 * SR), len(samples))
                        samples[-fade_n:] *= np.linspace(1.0, 0.0, fade_n, dtype=np.float32)
            raw_clips.append((idx, cap, samples))
            flag = f" spd={used_spd:.2f}x" if used_spd > 1.01 else ""
            if trimmed:
                flag += " TRIMMED!"
            print(f"  [{idx + 1:02d}/{len(captions):02d}] t={cap['t0']:5.1f}-{cap['t1']:5.1f}s | raw={dur_raw:4.2f}s -> vo={len(samples)/SR:4.2f}s{flag} | {tts_txt}", flush=True)

        # 2. 若开启 --auto-align，按纯 1.00x 原生朗读时长重算每句 t0/t1，并分段线性同步 pack 与 story 全部时间轴
        if args.auto_align and raw_clips:
            ch_starts = {round(float(ch.get("t0", -1)), 2) for ch in (pack.get("chapters") or [])}
            cur = max(0.25, old_caps_snapshot[0]["t0"]) if old_caps_snapshot else 0.25
            for pos, (idx, cap, samples) in enumerate(raw_clips):
                d = max(0.35, len(samples) / SR)
                cap["t0"] = round(cur, 2)
                cap["t1"] = round(cur + d, 2)
                is_ch_end = False
                if pos + 1 < len(old_caps_snapshot):
                    nxt_old = old_caps_snapshot[pos + 1]["t0"]
                    is_ch_end = any(abs(nxt_old - cs) < 0.35 for cs in ch_starts)
                cur = cap["t1"] + pause_after_caption(caption_plain_text(cap), is_ch_end)
            duration = round(cur + 0.8, 2)
            warp = build_time_warper(old_caps_snapshot, captions, old_duration, duration)
            warp_pack_timings(pack, warp, duration)
            if args.write_pack:
                wp = Path(args.write_pack).resolve()
                wp.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
                print(f"[align] wrote 1.0x synced pack ({old_duration:.1f}s -> {duration:.1f}s) -> {wp}", flush=True)
            if story and args.write_story:
                warp_story_timings(story, warp, duration)
                ws = Path(args.write_story).resolve()
                ws.write_text(json.dumps(story, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
                print(f"[align] wrote 1.0x synced story ({old_duration:.1f}s -> {duration:.1f}s) -> {ws}", flush=True)

        # 3. 拼装人声轨道 + 计算语音包络（供 BGM 自动闪避）
        total_n = int(math.ceil(duration * SR))
        vo_buf = np.zeros((total_n, 2), dtype=np.float32)
        speech_mask = np.zeros(total_n, dtype=np.float32)
        for idx, cap, samples in raw_clips:
            if len(samples) == 0:
                continue
            t0 = float(cap["t0"])
            mix_into(vo_buf, samples, t0, gain=0.92)
            i0 = max(0, int((t0 - 0.08) * SR))
            i1 = min(total_n, int((t0 + len(samples) / SR + 0.14) * SR))
            speech_mask[i0:i1] = 1.0

        # 平滑语音闪避包络（攻击 60ms / 释放 300ms）
        win = max(1, int(0.22 * SR))
        kernel = np.ones(win, dtype=np.float32) / win
        smooth_speech = np.convolve(speech_mask, kernel, mode="same")
        duck_gain = (0.34 - 0.18 * np.clip(smooth_speech, 0.0, 1.0)).astype(np.float32)  # 无人声 ~-9dB，人声时自动压低 ~-16dB

        # 3.5 可选导出纯人声干音（专供 Vidu S3 非实时数字人驱动口型，不含 BGM/SFX 避免干扰嘴型）
        if args.voice_only:
            vo_path = Path(args.voice_only).resolve()
            vo_path.parent.mkdir(parents=True, exist_ok=True)
            vo_wav = tmp_dir / "voice_only.wav"
            sf.write(str(vo_wav), np.clip(vo_buf, -0.98, 0.98), SR, subtype="PCM_16")
            if vo_path.suffix.lower() == ".wav":
                shutil.copyfile(vo_wav, vo_path)
            else:
                v_codec = "libmp3lame" if vo_path.suffix.lower() == ".mp3" else "aac"
                res_v = subprocess.run([
                    ffmpeg, "-y", "-i", str(vo_wav),
                    "-ac", "1", "-ar", "24000", "-c:a", v_codec, "-b:a", "128k", str(vo_path),
                ], capture_output=True, text=True)
                if res_v.returncode != 0:
                    raise RuntimeError(f"纯人声导出失败: {res_v.stderr[-300:]}")
            print(f"[voice-only] {vo_path} ({vo_path.stat().st_size / 1024:.1f} KB)", flush=True)

        # 4. 混入 BGM + 纪录片提示音效 SFX
        mix = vo_buf.copy()
        if not args.no_bgm:
            bgm = load_bgm_file(ffmpeg, args.bgm, duration, tmp_dir) if args.bgm else gen_documentary_bgm(duration)
            mix += bgm * duck_gain[:, None]

        sfx_cues = []
        if not args.no_sfx:
            bank = {
                "thud": sfx_thud(), "pop": sfx_pop(), "cut": sfx_cut(),
                "spark": sfx_spark(), "alert": sfx_alert(),
                "whoosh": sfx_whoosh(), "tick": sfx_tick(), "impact": sfx_impact(),
            }
            if pack.get("soundscape"):
                from scene_audio import mix_scene_audio
                mix_scene_audio(mix, pack["soundscape"], smooth_speech, SR, Path(args.pack).resolve().parent)
            sfx_cues = collect_auto_sfx(pack, story)
            for t_cue, kind, note in sfx_cues:
                mix_into(mix, bank[kind], t_cue, gain=0.52 if kind == "impact" else 0.45)
            per_min = len(sfx_cues) / max(0.05, duration / 60.0)
            print(f"[sfx] mixed {len(sfx_cues)} cues ({per_min:.1f}/min, target 25-35/min): {[(round(t,1), k) for t, k, _ in sfx_cues]}", flush=True)
            if per_min > 45.0:
                print(f"  [warn] SFX 密度偏高（{per_min:.1f}/min > 45/min），建议精简卡片/高亮节点避免听觉疲劳", flush=True)

        # 柔和防削波限幅
        mix = np.tanh(mix * 1.05) * 0.94

        master_wav = tmp_dir / "master.wav"
        sf.write(str(master_wav), mix, SR, subtype="PCM_16")

        if out_path.suffix.lower() == ".wav":
            shutil.copyfile(master_wav, out_path)
        else:
            codec = "libmp3lame" if out_path.suffix.lower() == ".mp3" else "aac"
            res = subprocess.run([
                ffmpeg, "-y", "-i", str(master_wav),
                "-c:a", codec, "-b:a", "192k", str(out_path),
            ], capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"音频编码失败: {res.stderr[-300:]}")

        # 5. 可选导出 SRT
        if args.srt:
            srt_lines = []
            for idx, cap in enumerate(captions, 1):
                srt_lines.append(f"{idx}\n{format_srt_time(cap['t0'])} --> {format_srt_time(cap['t1'])}\n{caption_plain_text(cap)}\n")
            srt_p = Path(args.srt).resolve()
            srt_p.parent.mkdir(parents=True, exist_ok=True)
            srt_p.write_text("\n".join(srt_lines), encoding="utf-8", newline="\n")
            print(f"[srt] {srt_p}", flush=True)

        print(f"[done] engine={used_engine} | duration={duration:.1f}s | {out_path} ({out_path.stat().st_size / 1024:.1f} KB)", flush=True)


if __name__ == "__main__":
    main()
