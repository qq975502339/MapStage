#!/usr/bin/env python3
"""
MapStage 全片 30 秒关键转折点巡检墙生成器（通用 · 零额外依赖）。

自动从 story.json + pack.json 提取所有关键画面节点：
  - 每个 2D 镜头切换落点（shots）
  - 每张前景卡片/图表/条约/对比墙登场点（overlays）
  - 每段实拍/历史档案照片中点（media）
  - 每段 3D 全景的入场 / 中段 / 退场点（panoramas）
  - 空白间隔超过 12s 自动补抽，保证无盲区

并发调用 ffmpeg 在数秒内抽帧，并输出独立的交互式巡检网页：
  - 一页总览全片 45~65 帧（9:16 原比例不裁切），30 秒上下滑完即可揪出糊字、压字幕、越界、构图问题
  - 分类筛选（全部 / 镜头 / 卡片 / 3D全景 / 实拍 / 仅已标记）
  - 点击图片直接弹出内联播放器从那一秒开播（自带 1x / 1.5x / 2x / 2.5x 倍速）
  - 每帧支持一键标记问题 + 写一句简短备注，顶部一键复制结构化返修清单直接发 AI 批量修
  - 每帧提供「去审片台画框精标」直达链接（自动跳到对应秒数）

用法：
  python mapstage/runtime/make-inspect.py \\
    --video out/siberian-v3/siberian-v7-3tier-9x16-hd.mp4 \\
    --story out/siberian-v3/story-siberian-v3.json \\
    --pack  out/siberian-v3/pack-siberian-v3.json
"""
import argparse
import concurrent.futures
import html
import json
import os
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    winget = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget.exists():
        for p in winget.rglob("ffmpeg.exe"):
            return str(p)
    raise FileNotFoundError("未找到 ffmpeg")


def fmt_mmss(sec):
    s = max(0.0, float(sec))
    m = int(s // 60)
    r = s - m * 60
    return f"{m:02d}:{r:04.1f}"


def caption_at(pack, t):
    for c in (pack.get("captions") or []):
        if c.get("t0", 0) - 0.05 <= t <= c.get("t1", 0) + 0.05:
            return str(c.get("text", "")).replace("*", "").replace("=", "").replace("~", "")
    return ""


def chapter_at(pack, t):
    for ch in (pack.get("chapters") or []):
        if ch.get("t0", 0) <= t <= ch.get("t1", 0):
            return str(ch.get("title") or ch.get("name") or "")
    return ""


def collect_keypoints(story, pack, min_gap=2.2, max_gap=12.0):
    dur = float(pack.get("duration") or story.get("duration") or 60.0)
    raw = []  # (t, priority, kind, label)

    def add(t, prio, kind, label):
        tt = max(0.3, min(dur - 0.3, float(t)))
        raw.append((tt, prio, kind, label))

    # 1. 3D 全景：入场 / 中段 / 退场
    for p in (story.get("panoramas") or []):
        t0, t1 = float(p["t0"]), float(p["t1"])
        pid = p.get("id", "3d")
        add(t0 + min(0.8, (t1 - t0) * 0.15), 10, "3d", f"3D入场·{pid}")
        add((t0 + t1) * 0.5, 10, "3d", f"3D中段·{pid}")
        add(t1 - min(0.6, (t1 - t0) * 0.12), 9, "3d", f"3D退场·{pid}")

    # 2. 实拍/档案素材
    for m in (pack.get("media") or []):
        t0, t1 = float(m["t0"]), float(m["t1"])
        lbl = m.get("label") or m.get("kind") or "media"
        add((t0 + t1) * 0.5, 9, "media", f"素材·{lbl}")

    # 3. 信息卡/图表/条约/对比墙
    for ov in (pack.get("overlays") or []):
        t0, t1 = float(ov["t0"]), float(ov["t1"])
        k = ov.get("kind", "card")
        title = ov.get("title") or ov.get("kicker") or k
        add(t0 + min(1.6, (t1 - t0) * 0.45), 8, "card", f"卡片[{k}]·{title[:12]}")

    # 4. 镜头切换落点
    for sh in (story.get("shots") or []):
        z = sh.get("zoom")
        if z is not None and float(z) >= 7.5:
            continue
        t = float(sh["t"])
        tier = "远景" if (z or 3) < 2.6 else ("近景" if (z or 3) >= 3.9 else "中景")
        add(t + 1.2, 6, "shot", f"镜头({tier} z={z})")

    # 按优先级合并过近的时间点
    raw.sort(key=lambda x: (-x[1], x[0]))
    chosen = []
    for item in raw:
        t, prio, kind, label = item
        near = None
        for ch in chosen:
            if abs(ch["t"] - t) < min_gap:
                near = ch
                break
        if near is None:
            chosen.append({"t": t, "kinds": [kind], "tags": [label]})
        else:
            if kind not in near["kinds"]:
                near["kinds"].append(kind)
            if label not in near["tags"] and len(near["tags"]) < 2:
                near["tags"].append(label)

    chosen.sort(key=lambda x: x["t"])

    # 填补大于 max_gap 的空档，保证全片无盲区
    filled = []
    prev_t = 0.0
    for item in chosen:
        while item["t"] - prev_t > max_gap:
            mid = prev_t + max_gap
            if item["t"] - mid < min_gap:
                break
            filled.append({"t": mid, "kinds": ["shot"], "tags": ["定时补检"]})
            prev_t = mid
        filled.append(item)
        prev_t = item["t"]
    while dur - prev_t > max_gap:
        mid = prev_t + max_gap
        if dur - mid < 1.5:
            break
        filled.append({"t": mid, "kinds": ["shot"], "tags": ["定时补检"]})
        prev_t = mid

    for item in filled:
        item["t"] = round(item["t"], 2)
        item["tc"] = fmt_mmss(item["t"])
        item["caption"] = caption_at(pack, item["t"])
        item["chapter"] = chapter_at(pack, item["t"])
    return filled


def to_site_rel(path_obj):
    p = Path(path_obj).resolve()
    try:
        return "/" + p.relative_to(REPO).as_posix()
    except ValueError:
        return p.as_posix()


def extract_frames(ffmpeg, video_path, keypoints, frames_dir, thumb_width=420):
    frames_dir.mkdir(parents=True, exist_ok=True)

    def grab(idx_item):
        idx, item = idx_item
        out_jpg = frames_dir / f"k{idx:03d}.jpg"
        cmd = [
            ffmpeg, "-y", "-ss", f"{item['t']:.3f}",
            "-i", str(video_path),
            "-frames:v", "1",
            "-vf", f"scale={thumb_width}:-2",
            "-q:v", "3",
            str(out_jpg),
            "-loglevel", "error",
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"抽帧失败 t={item['t']}: {res.stderr[-200:]}")
        return out_jpg.name

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        names = list(ex.map(grab, enumerate(keypoints)))
    for item, name in zip(keypoints, names):
        item["img"] = f"{frames_dir.name}/{name}"


def build_html(title, video_rel, story_rel, pack_rel, keypoints):
    data_json = json.dumps({
        "title": title,
        "video": video_rel,
        "story": story_rel.lstrip("/"),
        "pack": pack_rel.lstrip("/"),
        "frames": keypoints,
    }, ensure_ascii=False)
    safe_title = html.escape(title)
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>30秒关键帧巡检墙 · {safe_title}</title>
  <style>
    :root {{
      --bg:#12100d; --panel:#1c1814; --card:#221d18; --border:rgba(244,197,66,.22);
      --gold:#ffd447; --red:#ff5a4f; --text:#f5ebd6; --muted:#a99b84;
    }}
    * {{ box-sizing:border-box; margin:0; padding:0; }}
    body {{ background:var(--bg); color:var(--text); font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif; font-size:13px; }}
    .bar {{
      position:sticky; top:0; z-index:20; display:flex; flex-wrap:wrap; align-items:center; gap:10px;
      padding:10px 18px; background:rgba(20,16,13,.95); backdrop-filter:blur(10px);
      border-bottom:1px solid var(--border);
    }}
    .bar h1 {{ font-size:15px; font-weight:800; color:var(--gold); margin-right:6px; }}
    .pill {{
      border:1px solid var(--border); background:#26201a; color:var(--text); border-radius:999px;
      padding:5px 12px; cursor:pointer; font-size:12px; font-weight:700;
    }}
    .pill.active {{ background:var(--gold); color:#1a140d; border-color:var(--gold); }}
    .pill.danger {{ border-color:rgba(255,90,79,.6); color:#ff968f; }}
    .pill.danger.active {{ background:var(--red); color:#fff; border-color:var(--red); }}
    .spacer {{ flex:1; }}
    .btn {{
      border:1px solid var(--border); background:#2a231c; color:var(--text); border-radius:8px;
      padding:6px 12px; cursor:pointer; font-size:12px; font-weight:700; text-decoration:none;
    }}
    .btn:hover {{ border-color:var(--gold); color:var(--gold); }}
    .btn.primary {{ background:var(--gold); color:#19130c; border-color:var(--gold); }}
    .grid {{
      display:grid; gap:14px; padding:16px 18px 48px;
      grid-template-columns:repeat(auto-fill, minmax(var(--col-w, 250px), 1fr));
    }}
    .card {{
      background:var(--card); border:1.5px solid var(--border); border-radius:10px; overflow:hidden;
      display:flex; flex-direction:column; transition:border-color .15s, transform .15s;
    }}
    .card.flagged {{ border-color:var(--red); box-shadow:0 0 0 2px rgba(255,90,79,.32); }}
    .thumb-wrap {{ position:relative; cursor:pointer; background:#0d0b09; }}
    .thumb-wrap img {{ width:100%; height:auto; display:block; }}
    .tc {{
      position:absolute; left:8px; top:8px; background:rgba(15,12,9,.86); color:var(--gold);
      border:1px solid rgba(255,212,71,.5); border-radius:6px; padding:2px 7px; font-weight:800; font-size:12px;
      font-family:ui-monospace,Consolas,monospace;
    }}
    .play-hint {{
      position:absolute; right:8px; top:8px; background:rgba(15,12,9,.78); color:#fff;
      border-radius:6px; padding:2px 7px; font-size:11px; opacity:.85;
    }}
    .meta {{ padding:8px 10px; display:flex; flex-direction:column; gap:6px; flex:1; }}
    .tags {{ display:flex; flex-wrap:wrap; gap:4px; }}
    .tag {{ font-size:11px; padding:1px 6px; border-radius:4px; background:#312922; color:#e5d7be; }}
    .tag.t-3d {{ background:#4a2b14; color:#ffbe76; }}
    .tag.t-card {{ background:#1d3545; color:#7ad6ff; }}
    .tag.t-media {{ background:#3c223c; color:#f3a6ff; }}
    .cap {{ font-size:12px; line-height:1.4; color:#f5ebd6; min-height:32px; }}
    .actions {{ display:flex; gap:6px; margin-top:auto; padding-top:4px; }}
    .actions button, .actions a {{
      flex:1; text-align:center; padding:5px 6px; border-radius:6px; font-size:11.5px; font-weight:700;
      border:1px solid var(--border); background:#2c251e; color:var(--text); cursor:pointer; text-decoration:none;
    }}
    .actions button.flag-btn.on {{ background:var(--red); border-color:var(--red); color:#fff; }}
    .note-in {{
      width:100%; margin-top:4px; padding:6px 8px; border-radius:6px; border:1px solid rgba(255,90,79,.6);
      background:#16120f; color:#fff; font-size:12px; display:none;
    }}
    .card.flagged .note-in {{ display:block; }}
    /* 弹层内联播放器 */
    .modal {{
      position:fixed; inset:0; z-index:50; background:rgba(0,0,0,.84); display:none;
      align-items:center; justify-content:center; padding:18px;
    }}
    .modal.open {{ display:flex; }}
    .modal-box {{
      background:#1b1713; border:1.5px solid var(--gold); border-radius:12px; padding:12px;
      display:flex; flex-direction:column; gap:10px; max-height:94vh; max-width:96vw;
    }}
    .modal-box video {{ max-height:76vh; max-width:90vw; border-radius:8px; background:#000; }}
    .m-row {{ display:flex; align-items:center; gap:8px; flex-wrap:wrap; }}
    .toast {{
      position:fixed; left:50%; bottom:22px; transform:translateX(-50%); background:var(--gold); color:#19130c;
      padding:8px 16px; border-radius:999px; font-weight:800; display:none; z-index:60;
    }}
  </style>
</head>
<body>
  <div class="bar">
    <h1>⚡ 30秒巡检墙 · <span id="titleTxt"></span></h1>
    <button class="pill active" data-f="all">全部 (<span id="cntAll">0</span>)</button>
    <button class="pill" data-f="card">卡片/图表</button>
    <button class="pill" data-f="3d">3D全景</button>
    <button class="pill" data-f="media">实拍/档案</button>
    <button class="pill danger" data-f="flagged">已标问题 (<span id="cntFlag">0</span>)</button>
    <span class="spacer"></span>
    <label style="color:var(--muted);font-size:12px">图幅
      <select id="sizeSel" class="btn" style="padding:4px 8px">
        <option value="200px">小(一排6张)</option>
        <option value="260px" selected>中(一排4-5张)</option>
        <option value="360px">大(高清细看)</option>
      </select>
    </label>
    <a id="openReview2x" class="btn" target="_blank">▶ 进审片台 2x 速听</a>
    <button id="btnCopy" class="btn primary">📋 复制已标问题清单</button>
  </div>
  <div id="grid" class="grid"></div>

  <div id="modal" class="modal">
    <div class="modal-box">
      <div class="m-row">
        <strong id="mTitle" style="color:var(--gold)"></strong>
        <span class="spacer"></span>
        <button class="btn" onclick="setRate(1)">1x</button>
        <button class="btn" onclick="setRate(1.5)">1.5x</button>
        <button class="btn" onclick="setRate(2)">2x</button>
        <button class="btn" onclick="setRate(2.5)">2.5x</button>
        <a id="mReview" class="btn" target="_blank">去审片台画框精标</a>
        <button class="btn" onclick="closeModal()">关闭 (Esc)</button>
      </div>
      <video id="mVid" controls playsinline></video>
      <div id="mCap" style="color:#f5ebd6;font-size:13px"></div>
    </div>
  </div>
  <div id="toast" class="toast"></div>

  <script>
    const DATA = {data_json};
    const STORAGE_KEY = 'mapstage_inspect_' + DATA.video;
    let marks = {{}};
    try {{ marks = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{{}}'); }} catch {{}}
    let curFilter = 'all';

    document.getElementById('titleTxt').textContent = DATA.title + '（' + DATA.frames.length + ' 关键点）';
    document.getElementById('cntAll').textContent = DATA.frames.length;

    function reviewUrl(t, rate) {{
      const u = new URL('/review.html', location.origin);
      u.searchParams.set('story', DATA.story);
      u.searchParams.set('pack', DATA.pack);
      u.searchParams.set('video', DATA.video);
      u.searchParams.set('title', DATA.title);
      if (t != null) u.searchParams.set('t', String(t));
      if (rate != null) u.searchParams.set('rate', String(rate));
      return u.toString();
    }}
    document.getElementById('openReview2x').href = reviewUrl(0, 2);

    function saveMarks() {{
      try {{ localStorage.setItem(STORAGE_KEY, JSON.stringify(marks)); }} catch {{}}
      document.getElementById('cntFlag').textContent = Object.keys(marks).length;
    }}

    function toast(msg) {{
      const el = document.getElementById('toast');
      el.textContent = msg; el.style.display = 'block';
      clearTimeout(toast._t);
      toast._t = setTimeout(() => {{ el.style.display = 'none'; }}, 2400);
    }}

    function render() {{
      const grid = document.getElementById('grid');
      grid.innerHTML = '';
      DATA.frames.forEach((f, idx) => {{
        const key = String(f.t);
        const flagged = marks[key] !== undefined;
        if (curFilter === 'flagged' && !flagged) return;
        if (curFilter !== 'all' && curFilter !== 'flagged' && !f.kinds.includes(curFilter)) return;

        const card = document.createElement('div');
        card.className = 'card' + (flagged ? ' flagged' : '');
        const tagsHtml = f.tags.map((tg, i) => {{
          const k = f.kinds[i] || f.kinds[0] || 'shot';
          return '<span class="tag t-' + k + '">' + tg.replace(/</g, '&lt;') + '</span>';
        }}).join('');
        card.innerHTML =
          '<div class="thumb-wrap">' +
            '<img loading="lazy" src="' + f.img + '" alt="t=' + f.t + '">' +
            '<span class="tc">' + f.tc + '</span>' +
            '<span class="play-hint">▶ 播这段</span>' +
          '</div>' +
          '<div class="meta">' +
            '<div class="tags">' + (f.chapter ? '<span class="tag">' + f.chapter + '</span>' : '') + tagsHtml + '</div>' +
            '<div class="cap">' + (f.caption || '（无字幕/过渡）').replace(/</g, '&lt;') + '</div>' +
            '<div class="actions">' +
              '<button class="flag-btn' + (flagged ? ' on' : '') + '">' + (flagged ? '✕ 取消标记' : '🚩 标记问题') + '</button>' +
              '<a href="' + reviewUrl(f.t, 1) + '" target="_blank">审片台精标</a>' +
            '</div>' +
            '<input class="note-in" placeholder="写一句问题，例如：字糊了 / 视角太宽 / 卡片压字幕..." value="' + (marks[key] || '').replace(/"/g, '&quot;') + '">' +
          '</div>';

        card.querySelector('.thumb-wrap').onclick = () => openModal(f);
        const btn = card.querySelector('.flag-btn');
        const inp = card.querySelector('.note-in');
        btn.onclick = () => {{
          if (marks[key] !== undefined) delete marks[key];
          else marks[key] = '';
          saveMarks();
          render();
          if (marks[key] !== undefined) {{
            setTimeout(() => {{
              const found = document.querySelector('.card.flagged input');
              if (found) found.focus();
            }}, 30);
          }}
        }};
        inp.oninput = () => {{ marks[key] = inp.value; saveMarks(); }};
        grid.appendChild(card);
      }});
      saveMarks();
    }}

    const mVid = document.getElementById('mVid');
    function openModal(f) {{
      document.getElementById('mTitle').textContent = f.tc + ' · ' + f.tags.join(' / ');
      document.getElementById('mCap').textContent = '旁白：' + (f.caption || '（无字幕）');
      document.getElementById('mReview').href = reviewUrl(f.t, 1);
      if (!mVid.src || !mVid.src.endsWith(DATA.video)) mVid.src = DATA.video;
      document.getElementById('modal').classList.add('open');
      const jump = () => {{ mVid.currentTime = Math.max(0, f.t - 1.0); mVid.playbackRate = 1.5; mVid.play().catch(() => {{}}); }};
      if (mVid.readyState >= 1) jump();
      else mVid.addEventListener('loadedmetadata', jump, {{ once: true }});
    }}
    function setRate(r) {{ mVid.playbackRate = r; toast('倍速：' + r + 'x'); }}
    function closeModal() {{ mVid.pause(); document.getElementById('modal').classList.remove('open'); }}
    document.getElementById('modal').onclick = (e) => {{ if (e.target.id === 'modal') closeModal(); }};
    window.addEventListener('keydown', (e) => {{ if (e.key === 'Escape') closeModal(); }});

    document.querySelectorAll('.pill[data-f]').forEach((b) => {{
      b.onclick = () => {{
        document.querySelectorAll('.pill[data-f]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        curFilter = b.dataset.f;
        render();
      }};
    }});
    document.getElementById('sizeSel').onchange = (e) => {{
      document.documentElement.style.setProperty('--col-w', e.target.value);
    }};
    document.getElementById('btnCopy').onclick = async () => {{
      const keys = Object.keys(marks).map(Number).sort((a, b) => a - b);
      if (!keys.length) {{ toast('还没有标记问题，先点卡片上的「🚩 标记问题」'); return; }}
      const lines = ['【' + DATA.title + ' 巡检墙返修清单（共 ' + keys.length + ' 处）】'];
      keys.forEach((t) => {{
        const f = DATA.frames.find((x) => x.t === t);
        const note = (marks[String(t)] || '画面有问题').trim();
        lines.push('- [' + (f ? f.tc : t + 's') + '] ' + (f && f.caption ? '旁白「' + f.caption + '」 -> ' : '') + note);
      }});
      const text = lines.join('\\n');
      try {{ await navigator.clipboard.writeText(text); toast('已复制 ' + keys.length + ' 处返修清单，直接粘贴发给 AI！'); }}
      catch {{ prompt('复制以下返修清单：', text); }}
    }};
    render();
  </script>
</body>
</html>
"""


def main():
    ap = argparse.ArgumentParser(description="MapStage 30秒关键帧巡检墙生成器")
    ap.add_argument("--video", required=True, help="成片 MP4 路径")
    ap.add_argument("--story", required=True, help="story.json 路径")
    ap.add_argument("--pack", required=True, help="pack.json 路径")
    ap.add_argument("--out", default="", help="输出巡检 HTML 路径（默认在视频同目录生成 <stem>-inspect.html）")
    ap.add_argument("--title", default="", help="页面标题")
    ap.add_argument("--min-gap", type=float, default=2.2, help="相邻关键点最小间隔（秒）")
    ap.add_argument("--max-gap", type=float, default=12.0, help="最大补检间隔（秒）")
    args = ap.parse_args()

    video_p = Path(args.video).resolve()
    story_p = Path(args.story).resolve()
    pack_p = Path(args.pack).resolve()
    if not video_p.exists():
        raise FileNotFoundError(f"视频不存在: {video_p}")

    story = json.loads(story_p.read_text(encoding="utf-8"))
    pack = json.loads(pack_p.read_text(encoding="utf-8"))
    title = args.title or pack.get("topic") or story.get("id") or video_p.stem

    out_html = Path(args.out).resolve() if args.out else video_p.with_name(f"{video_p.stem}-inspect.html")
    frames_dir = out_html.parent / f"_{out_html.stem}_frames"

    keypoints = collect_keypoints(story, pack, min_gap=args.min_gap, max_gap=args.max_gap)
    ffmpeg = find_ffmpeg()
    extract_frames(ffmpeg, video_p, keypoints, frames_dir)

    html_text = build_html(
        title=title,
        video_rel=to_site_rel(video_p),
        story_rel=to_site_rel(story_p),
        pack_rel=to_site_rel(pack_p),
        keypoints=keypoints,
    )
    out_html.write_text(html_text, encoding="utf-8")
    print(f"[inspect] {out_html} ({len(keypoints)} key frames -> {frames_dir})")


if __name__ == "__main__":
    main()
