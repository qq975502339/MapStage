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
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

SR = 48000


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
    comm = edge_tts.Communicate(text, voice=voice, rate=rate)
    await comm.save(str(out_mp3))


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
    for c in pack.get("callouts") or []:
        if c.get("style") == "stamp":
            cues.append((float(c["t0"]), "thud", f"stamp:{c.get('text', '')}"))
    for ov in pack.get("overlays") or []:
        cues.append((float(ov["t0"]), "pop", f"overlay:{ov.get('id', '')}"))
    for b in pack.get("bubbles") or []:
        cues.append((float(b["t0"]), "pop", f"bubble:{b.get('id', '')}"))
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
    # 合并 0.15s 内重复同类型音效避免叠加爆音
    cues.sort(key=lambda x: x[0])
    dedup = []
    for t, kind, note in cues:
        if dedup and dedup[-1][1] == kind and abs(t - dedup[-1][0]) < 0.18:
            continue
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


def main():
    ap = argparse.ArgumentParser(description="MapStage Phase 3: TTS 配音 + SFX + 自动闪避 BGM 混音器")
    ap.add_argument("--pack", required=True, help="pack.json 路径")
    ap.add_argument("--story", default="", help="可选 story.json 路径（用于自动提取切割/火花/红叉音效节点）")
    ap.add_argument("--out", required=True, help="输出音频路径（.m4a / .mp3 / .wav）")
    ap.add_argument("--voice", default="zh-CN-YunxiNeural", help="Edge Neural 语音名（默认 zh-CN-YunxiNeural）")
    ap.add_argument("--rate", default="+22%", help="TTS 基础语速（短视频讲解推荐 +20%~+25%）")
    ap.add_argument("--bgm", default="", help="可选自定义 BGM 音频文件（不填则自动生成温润纪录片铺底音乐）")
    ap.add_argument("--no-bgm", action="store_true", help="关闭背景音乐")
    ap.add_argument("--no-sfx", action="store_true", help="关闭动作音效")
    ap.add_argument("--auto-align", action="store_true", help="按真实 TTS 时长重排字幕时间轴")
    ap.add_argument("--write-pack", default="", help="配合 --auto-align 输出重排后的 pack.json")
    ap.add_argument("--srt", default="", help="可选导出 SRT 字幕文件路径")
    args = ap.parse_args()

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
        used_engine = "edge_tts"

        # 1. 逐句合成语音
        print(f"[tts] synthesizing {len(captions)} captions with {args.voice} (rate={args.rate})...", flush=True)
        for idx, cap in enumerate(captions):
            txt = caption_plain_text(cap)
            tts_txt = tts_clean_text(txt)
            if not tts_txt:
                raw_clips.append((idx, cap, np.zeros(0, dtype=np.float32)))
                continue
            mp3_p = tmp_dir / f"cap_{idx:02d}.mp3"
            wav_p = tmp_dir / f"cap_{idx:02d}.wav"
            used_spd = 1.0
            trimmed = False
            tts_ok = False
            last_exc = None
            for attempt in range(3):
                try:
                    asyncio.run(synth_edge_tts(tts_txt, mp3_p, args.voice, args.rate))
                    src_audio = mp3_p
                    tts_ok = True
                    break
                except Exception as exc:
                    last_exc = exc
            if not tts_ok:
                used_engine = "windows_sapi"
                print(f"  [warn] edge_tts fallback on line {idx}: {last_exc}", flush=True)
                sapi_wav = tmp_dir / f"cap_{idx:02d}_sapi.wav"
                synth_windows_sapi(tts_txt, sapi_wav)
                src_audio = sapi_wav

            samples = decode_to_mono_48k(ffmpeg, src_audio, wav_p, atempo=1.0)
            dur_raw = len(samples) / SR

            if not args.auto_align:
                # 若下一句之前有空隙，允许向后借最多 0.12s（但绝不撞到下一句或片尾）
                next_t0 = float(captions[idx + 1]["t0"]) if idx + 1 < len(captions) else duration
                max_end = min(duration - 0.04, max(float(cap["t1"]), min(next_t0 - 0.06, float(cap["t1"]) + 0.12)))
                slot_dur = max(0.35, max_end - float(cap["t0"]) - 0.03)
                if dur_raw > slot_dur:
                    need_spd = min(1.48, (dur_raw / slot_dur) * 1.01)
                    used_spd = need_spd
                    samples = decode_to_mono_48k(ffmpeg, src_audio, tmp_dir / f"cap_{idx:02d}_fit.wav", atempo=need_spd)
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
            print(f"  [{idx + 1:02d}/{len(captions):02d}] t={cap['t0']:4.1f}-{cap['t1']:4.1f}s | raw={dur_raw:4.2f}s -> vo={len(samples)/SR:4.2f}s{flag} | {tts_txt}", flush=True)

        # 2. 若开启 --auto-align，按真实朗读时长重算每句 t0/t1
        if args.auto_align and raw_clips:
            cur = 0.25
            for idx, cap, samples in raw_clips:
                d = max(0.5, len(samples) / SR)
                cap["t0"] = round(cur, 2)
                cap["t1"] = round(cur + d + 0.14, 2)
                cur = cap["t1"] + 0.06
            duration = round(max(duration, cur + 0.5), 2)
            pack["duration"] = duration
            if args.write_pack:
                wp = Path(args.write_pack).resolve()
                wp.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
                print(f"[align] wrote aligned pack -> {wp}", flush=True)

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

        # 4. 混入 BGM + 纪录片提示音效 SFX
        mix = vo_buf.copy()
        if not args.no_bgm:
            bgm = load_bgm_file(ffmpeg, args.bgm, duration, tmp_dir) if args.bgm else gen_documentary_bgm(duration)
            mix += bgm * duck_gain[:, None]

        sfx_cues = []
        if not args.no_sfx:
            bank = {"thud": sfx_thud(), "pop": sfx_pop(), "cut": sfx_cut(), "spark": sfx_spark(), "alert": sfx_alert()}
            sfx_cues = collect_auto_sfx(pack, story)
            for t_cue, kind, note in sfx_cues:
                mix_into(mix, bank[kind], t_cue, gain=0.45)
            print(f"[sfx] mixed {len(sfx_cues)} cues: {[(round(t,1), k) for t, k, _ in sfx_cues]}", flush=True)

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
