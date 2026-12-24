/**
 * MapStagePack v2 — 竖屏历史科普短视频前景包装引擎（纯确定性 t 驱动，零依赖）。
 *
 * 完整对标头部历史地理短视频视觉规范：
 *   - 两种版式：layout: 'full'（全屏地图） / 'split'（上 64% 地图 + 下 36% 口播区）
 *   - topic     ：左上角极简主题胶囊（不抢画面主角）
 *   - callouts  ：画面中上方逐句动态金句大字（headline 无底框双色描边大字 / pill 红标单行胶囊 / stamp 横向斜盖印章 / timeline 横向时间轴）
 *   - captions  ：无黑框粗描边通透双色/三色字幕（**金** / ==红== / ~~青~~，split 版式骑在分界线上）
 *   - chapters  ：底边极简细章节条 + 2.5px 金色推进细线
 *   - overlays  ：贴左上/左下空隙的紧凑型补充卡（note / bar-chart / compare / fact / quote），绝不遮挡地图正中央
 *   - pip       ：口播画中画槽位（split 模式居中落在下 36% 口播区；full 模式可开关悬浮小窗）
 *
 * 确定性渲染契约：零 CSS transition / animation，所有样式与动画进度严格只取决于 t。
 * Browser: window.MapStagePack  |  Node: require('./mapstage-pack.js')
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MapStagePack = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var ACCENT_COLORS = {
    gold: '#ffd447',
    red: '#ff5247',
    cyan: '#4dd8ff',
    green: '#52d681',
    ink: '#f8f2e4',
  };

  var LAYOUTS = ['full', 'split'];
  var GENRES = ['history', 'current'];
  var CALLOUT_STYLES = ['headline', 'pill', 'stamp', 'timeline'];
  var OVERLAY_KINDS = ['note', 'bar-chart', 'compare', 'fact', 'quote', 'treaty'];
  var OVERLAY_SLOTS = ['tl', 'bl', 'tr', 'br', 'bottom', 'center'];
  var BUBBLE_ARCHETYPES = ['official', 'emperor', 'general', 'noble', 'scholar', 'worker', 'farmer', 'merchant', 'knight', 'narrator'];
  var BUBBLE_MOODS = ['neutral', 'happy', 'serious', 'shock', 'smug'];
  var BUBBLE_SLOTS = ['br', 'bl', 'mr', 'ml', 'tr', 'tl'];
  var PIP_POSITIONS = ['tr', 'br', 'bl', 'tl'];
  var PIP_MODES = ['split', 'pip', 'window'];
  var PIP_SIDES = ['left', 'right'];
  var PIP_SHAPES = ['rounded', 'circle'];
  var MEDIA_KINDS = ['clip', 'photo'];
  var MEDIA_LAYOUTS = ['frame', 'full', 'backdrop', 'pip'];
  var MEDIA_FITS = ['cover', 'contain'];

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function easeOutCubic(x) { var c = clamp01(x); return 1 - Math.pow(1 - c, 3); }
  function easeOutBack(x) {
    var c = clamp01(x);
    var s = 1.70158;
    return 1 + (s + 1) * Math.pow(c - 1, 3) + s * Math.pow(c - 1, 2);
  }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  function inWindow(t, t0, t1, duration) {
    if (t < t0) return false;
    if (t < t1) return true;
    return duration != null && t === duration && t1 === duration;
  }

  /**
   * 解析行内高亮标记：
   *   **文字** → gold（明黄/古金）
   *   ==文字== → red（朱红）
   *   ~~文字~~ → cyan（青蓝）
   */
  function parseCaptionText(text) {
    var s = String(text || '');
    var out = [];
    var re = /(\*\*([^*]+)\*\*|==([^=]+)==|~~([^~]+)~~)/g;
    var last = 0;
    var m;
    while ((m = re.exec(s)) !== null) {
      if (m.index > last) out.push({ text: s.slice(last, m.index), accent: null });
      if (m[2] != null) out.push({ text: m[2], accent: 'gold' });
      else if (m[3] != null) out.push({ text: m[3], accent: 'red' });
      else if (m[4] != null) out.push({ text: m[4], accent: 'cyan' });
      last = re.lastIndex;
    }
    if (last < s.length) out.push({ text: s.slice(last), accent: null });
    return out;
  }

  function captionSegments(cap) {
    if (!cap) return [];
    if (Array.isArray(cap.segments) && cap.segments.length) return cap.segments;
    return parseCaptionText(cap.text || '');
  }

  function captionAt(pack, t) {
    var list = (pack && pack.captions) || [];
    var dur = pack && pack.duration;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (inWindow(t, c.t0, c.t1, dur)) return c;
    }
    return null;
  }

  function calloutsAt(pack, t) {
    var list = (pack && pack.callouts) || [];
    var dur = pack && pack.duration;
    return list.filter(function (c) { return inWindow(t, c.t0, c.t1, dur); });
  }

  function chaptersStateAt(pack, t) {
    var list = (pack && pack.chapters) || [];
    var dur = pack && pack.duration;
    var activeIdx = -1;
    var states = list.map(function (ch, idx) {
      var span = Math.max(0.001, ch.t1 - ch.t0);
      var p = clamp01((t - ch.t0) / span);
      var active = inWindow(t, ch.t0, ch.t1, dur);
      var done = !active && t >= ch.t1;
      if (active) activeIdx = idx;
      return { index: idx, label: ch.label, t0: ch.t0, t1: ch.t1, progress: done ? 1 : (active ? p : 0), active: active, done: done };
    });
    return { activeIndex: activeIdx, items: states };
  }

  function activeOverlaysAt(pack, t) {
    var list = (pack && pack.overlays) || [];
    var dur = pack && pack.duration;
    return list.filter(function (ov) { return inWindow(t, ov.t0, ov.t1, dur); });
  }

  function activeBubblesAt(pack, t) {
    var list = (pack && pack.bubbles) || [];
    var dur = pack && pack.duration;
    return list.filter(function (b) { return inWindow(t, b.t0, b.t1, dur); });
  }

  function activeMediaAt(pack, t) {
    var list = (pack && pack.media) || [];
    var dur = pack && pack.duration;
    return list.filter(function (m) { return inWindow(t, m.t0, m.t1, dur); });
  }

  // 实拍/档案素材：clip 用帧序列（0001.jpg 起），photo 用静态图。返回从 1 开始的帧号。
  function mediaFrameAt(m, t) {
    var fps = isNum(m.fps) ? m.fps : 30;
    var frames = Math.max(1, Math.floor(m.frames || 1));
    var idx = Math.floor(Math.max(0, t - m.t0) * fps) + 1;
    return Math.max(1, Math.min(frames, idx));
  }

  function pipShotsOf(pack) {
    if (!pack || !pack.pip || !Array.isArray(pack.pip.shots)) return [];
    return pack.pip.shots.slice().sort(function (a, b) { return a.t0 - b.t0; });
  }

  // 取 t 时刻的活跃出镜段。没有 pip.shots[] 时按旧行为（split 底区 / 悬浮小窗）合成一段。
  function pipShotAt(pack, t) {
    if (!pack) return null;
    var dur = pack.duration;
    var cfg = (pack.pip && typeof pack.pip === 'object') ? pack.pip : {};
    if (Array.isArray(cfg.shots) && cfg.shots.length) {
      var list = pipShotsOf(pack);
      for (var i = 0; i < list.length; i++) if (inWindow(t, list[i].t0, list[i].t1, dur)) return list[i];
      return null;
    }
    if (pack.layout === 'split' ? cfg.enabled === false : !cfg.enabled) return null;
    var p0 = cfg.t0 != null ? cfg.t0 : 0;
    var p1 = cfg.t1 != null ? cfg.t1 : dur;
    if (!inWindow(t, p0, p1, dur)) return null;
    return {
      t0: p0, t1: p1,
      mode: pack.layout === 'split' ? 'split' : 'pip',
      position: cfg.position, shape: cfg.shape, widthPct: cfg.widthPct,
      side: cfg.side, src: cfg.src, label: cfg.label, _fallback: true,
    };
  }

  function baseLayoutOf(pack, override) {
    if (override === 'split' || override === 'full') return override;
    return pack && pack.layout === 'split' ? 'split' : 'full';
  }

  // 当前时刻是否正有一条全屏实拍（layout === 'full'）在播；在播时版式强制满屏、主持人自动缩右上圆窗。
  function mediaFullAt(pack, t) {
    var media = pack && Array.isArray(pack.media) ? pack.media : [];
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      if (m && m.layout === 'full' && isNum(m.t0) && isNum(m.t1) && t >= m.t0 - 1e-6 && t < m.t1 - 1e-6) return m;
    }
    return null;
  }

  // 计算 t 时刻口播视频的播放秒数：该段有独立 shot.src 时从段起点起算，共用顶层 pip.src 时连续播（避免切形态口型重播）。
  function presenterTimeAt(pack, shot, t) {
    var cfg = (pack && pack.pip && typeof pack.pip === 'object') ? pack.pip : {};
    if (shot && shot.src) return Math.max(0, t - (isNum(shot.t0) ? shot.t0 : 0));
    var baseT0 = isNum(cfg.t0) ? cfg.t0 : 0;
    var baseT1 = isNum(cfg.t1) ? cfg.t1 : (pack && isNum(pack.duration) ? pack.duration : t);
    return Math.max(0, Math.min(t, baseT1) - baseT0);
  }

  // 任意时刻的实际版式：主持人用 split 时是「地图 64% + 底部口播区」；pip/window 时是满屏地图；
  // 全屏实拍在播时强制满屏；没配置 shots（旧行为）时沿用基础 layout。这样一条片里可以按段落自由混用两种版式。
  function layoutAt(pack, t, baseLayout) {
    var base = baseLayoutOf(pack, baseLayout);
    if (mediaFullAt(pack, t)) return 'full';
    if (pack && pack.pip && Array.isArray(pack.pip.shots) && pack.pip.shots.length) {
      var shot = pipShotAt(pack, t);
      if (shot) return shot.mode === 'split' ? 'split' : 'full';
      return 'full';
    }
    return base;
  }

  // 数字人展示节奏告警（不进 lintPack 硬错误）：每段至少 3 秒；30 秒内换形态不超过 4–5 次。
  function pipRhythmIssues(pack) {
    var list = pipShotsOf(pack);
    var issues = [];
    list.forEach(function (s, i) {
      var d = s.t1 - s.t0;
      if (isNum(d) && d < 3 - 1e-6) {
        issues.push('pip.shots[' + i + ']（' + s.mode + '）只停 ' + d.toFixed(1) + ' 秒，少于 3 秒');
      }
    });
    var reported = false;
    list.forEach(function (s, i) {
      var count = list.filter(function (o) { return o.t0 >= s.t0 - 1e-6 && o.t0 < s.t0 + 30 - 1e-6; }).length;
      if (count > 5) {
        if (!reported) {
          issues.push('从 ' + (i + 1) + ' 段起 30 秒内换了 ' + count + ' 次形态，超过 4–5 次');
          reported = true;
        }
      } else {
        reported = false;
      }
    });
    return issues;
  }

  // 导演节奏告警：数字人节奏 + 实拍素材时长/占比/连续/与全屏主持人冲突 + 30 秒总切换次数。
  // 都是建议级告警（不进 lintPack 硬错误），供 check-rhythm.mjs、审片和自检使用。
  function rhythmIssues(pack) {
    var issues = pipRhythmIssues(pack);
    if (!pack || typeof pack !== 'object') return issues;
    var dur = isNum(pack.duration) ? pack.duration : 0;
    var shots = pipShotsOf(pack);
    var media = (Array.isArray(pack.media) ? pack.media : [])
      .filter(function (m) { return m && isNum(m.t0) && isNum(m.t1) && m.t1 > m.t0; })
      .sort(function (a, b) { return a.t0 - b.t0; });

    media.forEach(function (m) {
      var d = m.t1 - m.t0;
      if (d < 1.5 - 1e-6) issues.push('media[' + m.id + '] 只停 ' + d.toFixed(1) + ' 秒，过短（建议 1.5–6 秒）');
      else if (d > 8 + 1e-6) issues.push('media[' + m.id + '] 停 ' + d.toFixed(1) + ' 秒，过长（建议 1.5–6 秒，连续不超过 8 秒）');
      else if (d > 6 + 1e-6) issues.push('media[' + m.id + '] 停 ' + d.toFixed(1) + ' 秒，偏长（建议 1.5–6 秒）');
    });

    for (var i = 1; i < media.length; i++) {
      if (media[i].src && media[i].src === media[i - 1].src && media[i].t0 - media[i - 1].t1 < 0.5) {
        issues.push('media[' + media[i].id + '] 与上一条使用同一 src 且紧挨，中间建议留地图段');
      }
    }

    if (dur > 0 && media.length) {
      var spans = media.map(function (m) { return [Math.max(0, m.t0), Math.min(dur, m.t1)]; })
        .filter(function (s) { return s[1] > s[0]; })
        .sort(function (a, b) { return a[0] - b[0]; });
      var covered = 0, curStart = null, curEnd = null;
      spans.forEach(function (s) {
        if (curEnd == null || s[0] > curEnd + 1e-6) {
          if (curEnd != null) covered += curEnd - curStart;
          curStart = s[0]; curEnd = s[1];
        } else if (s[1] > curEnd) curEnd = s[1];
      });
      if (curEnd != null) covered += curEnd - curStart;
      var ratio = covered / dur;
      var limit = pack.genre === 'current' ? 0.5 : 0.35;
      if (ratio > limit + 1e-6) {
        issues.push('实拍素材占全片 ' + Math.round(ratio * 100) + '%，超过' +
          (pack.genre === 'current' ? '时事类' : '历史/地理类') + '建议上限 ' + Math.round(limit * 100) + '%' +
          (pack.genre === 'current' ? '' : '（时事类可设 genre: "current" 放宽到 50%）'));
      }
    }

    var events = [];
    shots.forEach(function (s) { if (isNum(s.t0)) events.push(s.t0); });
    media.forEach(function (m) {
      events.push(m.t0);
      if (!(dur > 0) || m.t1 < dur - 1e-6) events.push(m.t1);
    });
    events.sort(function (a, b) { return a - b; });
    var uniq = [];
    events.forEach(function (ev) { if (!uniq.length || ev - uniq[uniq.length - 1] > 0.05) uniq.push(ev); });
    var reported = false;
    uniq.forEach(function (ev) {
      var count = uniq.filter(function (x) { return x >= ev - 1e-6 && x < ev + 30 - 1e-6; }).length;
      if (count > 10) {
        if (!reported) {
          issues.push('从 ' + ev.toFixed(1) + ' 秒起 30 秒内有 ' + count + ' 次切换（主持形态 + 素材进出），超过 10 次');
          reported = true;
        }
      } else {
        reported = false;
      }
    });
    return issues;
  }

  function lintPack(pack) {
    var errs = [];
    if (!pack || typeof pack !== 'object') return ['pack 必须是对象'];
    if (pack.version !== 1) errs.push('pack.version 必须是 1');
    if (!isNum(pack.duration) || pack.duration <= 0) errs.push('pack.duration 必须是正数（秒）');
    if (pack.layout && LAYOUTS.indexOf(pack.layout) < 0) errs.push('pack.layout 只能是 full / split');
    if (pack.genre != null && GENRES.indexOf(pack.genre) < 0) errs.push('pack.genre 只能是 history / current');
    var dur = pack.duration;

    if (pack.banner != null) {
      var b = pack.banner;
      if (typeof b !== 'object') errs.push('banner 必须是对象');
      else if (!Array.isArray(b.segments) || !b.segments.length) errs.push('banner.segments 必须是非空数组');
    }

    var calls = pack.callouts || [];
    if (!Array.isArray(calls)) errs.push('callouts 必须是数组');
    else {
      calls.forEach(function (c, i) {
        if (!isNum(c.t0) || !isNum(c.t1) || c.t0 < 0 || c.t1 <= c.t0 || (isNum(dur) && c.t1 > dur)) {
          errs.push('callouts[' + i + ']：t0/t1 不合法');
        }
        if (c.style && CALLOUT_STYLES.indexOf(c.style) < 0) errs.push('callouts[' + i + ']：未知 style ' + c.style);
        if (c.style === 'timeline' && (!Array.isArray(c.nodes) || !c.nodes.length)) {
          errs.push('callouts[' + i + ']：timeline 必须提供 nodes');
        } else if (c.style !== 'timeline' && !c.text) {
          errs.push('callouts[' + i + ']：缺 text');
        }
      });
    }

    var caps = pack.captions || [];
    if (!Array.isArray(caps)) errs.push('captions 必须是数组');
    else {
      caps.forEach(function (c, i) {
        if (!isNum(c.t0) || !isNum(c.t1) || c.t0 < 0 || c.t1 <= c.t0 || (isNum(dur) && c.t1 > dur)) {
          errs.push('captions[' + i + ']：t0/t1 时间窗不合法');
        }
        if (!c.text && (!Array.isArray(c.segments) || !c.segments.length)) {
          errs.push('captions[' + i + ']：必须提供 text 或 segments');
        }
      });
    }

    var chs = pack.chapters || [];
    if (!Array.isArray(chs)) errs.push('chapters 必须是数组');
    else {
      chs.forEach(function (ch, i) {
        if (!ch.label) errs.push('chapters[' + i + ']：缺 label');
        if (!isNum(ch.t0) || !isNum(ch.t1) || ch.t0 < 0 || ch.t1 <= ch.t0 || (isNum(dur) && ch.t1 > dur)) {
          errs.push('chapters[' + i + ']：t0/t1 不合法');
        }
        if (i > 0 && isNum(chs[i - 1].t1) && isNum(ch.t0) && ch.t0 < chs[i - 1].t1 - 1e-6) {
          errs.push('chapters[' + i + ']：与上一章时间重叠');
        }
      });
    }

    var ovs = pack.overlays || [];
    if (!Array.isArray(ovs)) errs.push('overlays 必须是数组');
    else {
      var seen = {};
      ovs.forEach(function (ov, i) {
        if (!ov.id) errs.push('overlays[' + i + ']：缺 id');
        else if (seen[ov.id]) errs.push('overlays id 重复：' + ov.id);
        seen[ov.id] = true;
        if (OVERLAY_KINDS.indexOf(ov.kind) < 0) errs.push('overlays[' + ov.id + ']：不支持的 kind（' + ov.kind + '）');
        if (ov.slot && OVERLAY_SLOTS.indexOf(ov.slot) < 0) errs.push('overlays[' + ov.id + ']：不支持的 slot（' + ov.slot + '）');
        if (!isNum(ov.t0) || !isNum(ov.t1) || ov.t0 < 0 || ov.t1 <= ov.t0 || (isNum(dur) && ov.t1 > dur)) {
          errs.push('overlays[' + ov.id + ']：t0/t1 不合法');
        }
        if (ov.kind === 'bar-chart' && (!Array.isArray(ov.items) || !ov.items.length)) {
          errs.push('overlays[' + ov.id + ']：bar-chart 必须提供 items');
        }
        if (ov.kind === 'compare' && (!ov.left || !ov.right)) {
          errs.push('overlays[' + ov.id + ']：compare 必须提供 left 与 right');
        }
      });
    }

    var bubs = pack.bubbles || [];
    if (!Array.isArray(bubs)) errs.push('bubbles 必须是数组');
    else {
      var seenB = {};
      bubs.forEach(function (b, i) {
        if (!b.id) errs.push('bubbles[' + i + ']：缺 id');
        else if (seenB[b.id]) errs.push('bubbles id 重复：' + b.id);
        seenB[b.id] = true;
        var customAvatars = (pack.avatars && typeof pack.avatars === 'object') ? pack.avatars : null;
        if (b.archetype && BUBBLE_ARCHETYPES.indexOf(b.archetype) < 0 && !(customAvatars && customAvatars[b.archetype])) {
          errs.push('bubbles[' + b.id + ']：未知 archetype ' + b.archetype);
        }
        if (b.mood && BUBBLE_MOODS.indexOf(b.mood) < 0) errs.push('bubbles[' + b.id + ']：未知 mood ' + b.mood);
        if (b.slot && BUBBLE_SLOTS.indexOf(b.slot) < 0) errs.push('bubbles[' + b.id + ']：未知 slot ' + b.slot);
        if (!b.text) errs.push('bubbles[' + b.id + ']：缺 text');
        if (!isNum(b.t0) || !isNum(b.t1) || b.t0 < 0 || b.t1 <= b.t0 || (isNum(dur) && b.t1 > dur)) {
          errs.push('bubbles[' + b.id + ']：t0/t1 不合法');
        }
      });
    }

    if (pack.safeArea != null) {
      if (typeof pack.safeArea !== 'object' || Array.isArray(pack.safeArea)) errs.push('safeArea 必须是对象');
      else if (pack.safeArea.bottomPct != null && (!isNum(pack.safeArea.bottomPct) || pack.safeArea.bottomPct < 0 || pack.safeArea.bottomPct > 0.4)) {
        errs.push('safeArea.bottomPct 应在 0–0.4（屏高比例）');
      }
    }

    if (pack.pip != null && typeof pack.pip === 'object') {
      if (pack.pip.position && PIP_POSITIONS.indexOf(pack.pip.position) < 0) {
        errs.push('pip.position 只能是 tr / br / bl / tl');
      }
      if (pack.pip.side && PIP_SIDES.indexOf(pack.pip.side) < 0) errs.push('pip.side 只能是 left / right');
      if (pack.pip.shape && PIP_SHAPES.indexOf(pack.pip.shape) < 0) errs.push('pip.shape 只能是 rounded / circle');
      if (pack.pip.shots != null) {
        if (!Array.isArray(pack.pip.shots)) errs.push('pip.shots 必须是数组');
        else {
          pack.pip.shots.forEach(function (s, i) {
            var tag = 'pip.shots[' + i + ']';
            if (!s || typeof s !== 'object') { errs.push(tag + ' 必须是对象'); return; }
            if (!isNum(s.t0) || !isNum(s.t1) || s.t0 < 0 || s.t1 <= s.t0 || (isNum(dur) && s.t1 > dur)) {
              errs.push(tag + '：t0/t1 不合法');
            }
            if (PIP_MODES.indexOf(s.mode) < 0) errs.push(tag + '：mode 只能是 split / pip / window');
            if (s.position && PIP_POSITIONS.indexOf(s.position) < 0) errs.push(tag + '：position 只能是 tr / br / bl / tl');
            if (s.side && PIP_SIDES.indexOf(s.side) < 0) errs.push(tag + '：side 只能是 left / right');
            if (s.shape && PIP_SHAPES.indexOf(s.shape) < 0) errs.push(tag + '：shape 只能是 rounded / circle');
            if (s.widthPct != null && (!isNum(s.widthPct) || s.widthPct < 0.12 || s.widthPct > 0.45)) {
              errs.push(tag + '：widthPct 应在 0.12–0.45');
            }
            if (s.src != null && (typeof s.src !== 'string' || !s.src)) errs.push(tag + '：src 必须是非空字符串');
          });
          var sortedShots = pipShotsOf(pack);
          for (var si = 1; si < sortedShots.length; si++) {
            if (sortedShots[si].t0 < sortedShots[si - 1].t1 - 1e-6) {
              errs.push('pip.shots：第 ' + (si + 1) + ' 段时间与上一段重叠');
            }
          }
        }
      }
    }

    var media = pack.media || [];
    if (!Array.isArray(media)) errs.push('media 必须是数组');
    else {
      var seenMedia = {};
      media.forEach(function (m, i) {
        var tag = 'media[' + ((m && m.id) || i) + ']';
        if (!m || typeof m !== 'object') { errs.push('media[' + i + '] 必须是对象'); return; }
        if (!m.id) errs.push('media[' + i + ']：缺 id');
        else if (seenMedia[m.id]) errs.push('media id 重复：' + m.id);
        else seenMedia[m.id] = true;
        if (MEDIA_KINDS.indexOf(m.kind) < 0) errs.push(tag + '：kind 只能是 clip / photo');
        if (typeof m.src !== 'string' || !m.src) errs.push(tag + '：缺 src');
        if (MEDIA_LAYOUTS.indexOf(m.layout) < 0) errs.push(tag + '：layout 只能是 frame / full / backdrop / pip');
        if (!isNum(m.t0) || !isNum(m.t1) || m.t0 < 0 || m.t1 <= m.t0 || (isNum(dur) && m.t1 > dur)) {
          errs.push(tag + '：t0/t1 不合法');
        }
        if (m.kind === 'clip' && (!Number.isInteger(m.frames) || m.frames < 1)) {
          errs.push(tag + '：clip 必须提供正整数 frames（帧序列帧数）');
        }
        if (m.fps != null && (!isNum(m.fps) || m.fps <= 0)) errs.push(tag + '：fps 不合法');
        if (!m.label || !String(m.label).trim()) errs.push(tag + '：缺 label（如 资料画面 / 资料照 / AI 生成）');
        if (!m.credit || !String(m.credit).trim()) errs.push(tag + '：缺 credit（署名/出处）');
        if (typeof m.license !== 'string' || !m.license.trim()) errs.push(tag + '：缺 license');
        if (m.position && PIP_POSITIONS.indexOf(m.position) < 0) errs.push(tag + '：position 只能是 tr / br / bl / tl');
        if (m.fit && MEDIA_FITS.indexOf(m.fit) < 0) errs.push(tag + '：fit 只能是 cover / contain');
        if (m.zoom != null && (!isNum(m.zoom) || m.zoom < 1)) errs.push(tag + '：zoom 需 >= 1');
        if (m.ax != null && (!isNum(m.ax) || m.ax < 0 || m.ax > 1)) errs.push(tag + '：ax 应在 0–1');
        if (m.ay != null && (!isNum(m.ay) || m.ay < 0 || m.ay > 1)) errs.push(tag + '：ay 应在 0–1');
      });
    }

    return errs;
  }

  function validatePack(pack) {
    var errs = lintPack(pack);
    if (errs.length) {
      var e = new Error('pack 校验未通过：\n' + errs.map(function (m, i) { return '  ' + (i + 1) + '. ' + m; }).join('\n'));
      e.name = 'PackValidationError';
      e.errors = errs;
      throw e;
    }
    return true;
  }

  // ── CSS（零 transition/animation，完全对标 6 个参考视频视觉比例）──
  var CSS =
    '.mp-layer{position:absolute;inset:0;pointer-events:none;z-index:12;overflow:hidden;--mp-u:1px;--mp-safe-b:0px;' +
    'font-family:"PingFang SC","Microsoft YaHei","Noto Serif SC",sans-serif}' +
    // 左上极简主题胶囊（像原片「斯大林为何迁都」「宁夏为什么没并进甘肃？」）
    '.mp-topic{position:absolute;left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*20);z-index:6;' +
    'padding:calc(var(--mp-u)*6) calc(var(--mp-u)*16);border-radius:calc(var(--mp-u)*6);' +
    'background:rgba(28,22,18,.84);border:calc(var(--mp-u)*1.2) solid rgba(244,197,66,.42);' +
    'color:#f6ecd6;font-weight:700;font-size:calc(var(--mp-u)*22);letter-spacing:.04em;' +
    'box-shadow:0 calc(var(--mp-u)*2) calc(var(--mp-u)*8) rgba(0,0,0,.3)}' +
    // 可选旧版顶部横幅（向后兼容）
    '.mp-banner{position:absolute;left:50%;top:calc(var(--mp-u)*24);transform:translateX(-50%);display:none;width:94%;text-align:center;z-index:5}' +
    '.mp-banner-pill{display:inline-flex;flex-wrap:nowrap;justify-content:center;align-items:baseline;gap:calc(var(--mp-u)*4);' +
    'padding:calc(var(--mp-u)*12) calc(var(--mp-u)*26);border-radius:calc(var(--mp-u)*12);' +
    'background:rgba(20,15,12,.9);border:calc(var(--mp-u)*2) solid rgba(244,197,66,.8)}' +
    '.mp-banner-seg{font-weight:900;font-size:calc(var(--mp-u)*48);line-height:1.15;white-space:nowrap;color:#fff8ec}' +
    '.mp-banner-sub{margin-top:calc(var(--mp-u)*6);display:inline-block;padding:calc(var(--mp-u)*3) calc(var(--mp-u)*16);' +
    'border-radius:999px;background:#a3231a;color:#fff8ec;font-weight:700;font-size:calc(var(--mp-u)*22)}' +
    // 顶部中区逐句动态视觉金句 callouts[]（核心留存节奏！）
    '.mp-call{position:absolute;left:50%;top:calc(var(--mp-u)*84);display:none;z-index:6;max-width:92%;text-align:center}' +
    '.mp-call[data-style=headline]{width:92%}' +
    '.mp-call-hl{font-weight:900;font-size:calc(var(--mp-u)*62);line-height:1.18;letter-spacing:.03em;color:#ffffff;' +
    '-webkit-text-stroke:calc(var(--mp-u)*5.5) rgba(24,16,10,.92);paint-order:stroke fill;' +
    'text-shadow:0 calc(var(--mp-u)*5) calc(var(--mp-u)*14) rgba(0,0,0,.62)}' +
    '.mp-call-hl span[data-accent=gold]{color:#ffd447}' +
    '.mp-call-hl span[data-accent=red]{color:#ff4b40}' +
    '.mp-call-hl span[data-accent=cyan]{color:#5ce1ff}' +
    '.mp-call-sub{display:inline-block;margin-top:calc(var(--mp-u)*8);padding:calc(var(--mp-u)*4) calc(var(--mp-u)*18);' +
    'border-radius:calc(var(--mp-u)*6);background:rgba(168,36,28,.94);color:#fff8ec;font-weight:800;' +
    'font-size:calc(var(--mp-u)*24);letter-spacing:.06em;box-shadow:0 calc(var(--mp-u)*3) calc(var(--mp-u)*10) rgba(0,0,0,.35)}' +
    // pill 样式（红/金标签 + 深褐胶囊）
    '.mp-call-pill{display:inline-flex;align-items:center;gap:calc(var(--mp-u)*10);' +
    'padding:calc(var(--mp-u)*8) calc(var(--mp-u)*20) calc(var(--mp-u)*8) calc(var(--mp-u)*10);' +
    'border-radius:calc(var(--mp-u)*8);background:rgba(28,22,18,.9);border:calc(var(--mp-u)*1.5) solid rgba(244,197,66,.55);' +
    'box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*18) rgba(0,0,0,.42)}' +
    '.mp-call-tag{padding:calc(var(--mp-u)*4) calc(var(--mp-u)*12);border-radius:calc(var(--mp-u)*5);' +
    'background:#b8251e;color:#fff8ec;font-weight:900;font-size:calc(var(--mp-u)*26);white-space:nowrap}' +
    '.mp-call-ptxt{font-weight:800;font-size:calc(var(--mp-u)*30);color:#fff8ec;white-space:nowrap}' +
    '.mp-call-ptxt span[data-accent=gold]{color:#ffd447}' +
    '.mp-call-ptxt span[data-accent=red]{color:#ff6b61}' +
    '.mp-call-ptxt span[data-accent=cyan]{color:#5ce1ff}' +
    // stamp 样式（紧接顶部空隙横向斜盖，不压中央主地图与左上卡）
    '.mp-call[data-style=stamp]{top:calc(var(--mp-u)*112)}' +
    '.mp-split .mp-call[data-style=stamp]{top:calc(var(--mp-u)*92)}' +
    '.mp-call-stamp{display:inline-block;padding:calc(var(--mp-u)*8) calc(var(--mp-u)*26);' +
    'background:rgba(252,246,232,.95);color:#b81d18;border:calc(var(--mp-u)*4.5) solid #b81d18;' +
    'border-radius:calc(var(--mp-u)*8);font-family:"Noto Serif SC",serif;font-weight:900;' +
    'font-size:calc(var(--mp-u)*48);letter-spacing:.12em;' +
    'box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*22) rgba(0,0,0,.38)}' +
    '.mp-call-stamp[data-solid="1"]{background:#b81d18;color:#fff8ec;border-color:#fff3d6}' +
    '.mp-call-stamp small{display:block;font-size:calc(var(--mp-u)*21);letter-spacing:.06em;margin-top:calc(var(--mp-u)*2);opacity:.9}' +
    // timeline 样式（横向年代时间轴条，如 862—988—1240—1569—1922—1991）
    '.mp-call[data-style=timeline]{width:92%;top:calc(var(--mp-u)*78)}' +
    '.mp-tl-box{padding:calc(var(--mp-u)*12) calc(var(--mp-u)*22);border-radius:calc(var(--mp-u)*10);' +
    'background:rgba(24,19,15,.88);border:calc(var(--mp-u)*1.5) solid rgba(244,197,66,.55);' +
    'box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*18) rgba(0,0,0,.4)}' +
    '.mp-tl-track{position:relative;display:flex;justify-content:space-between;align-items:center;padding:calc(var(--mp-u)*8) 0}' +
    '.mp-tl-line{position:absolute;left:2%;right:2%;top:50%;height:calc(var(--mp-u)*3);background:rgba(244,197,66,.35);transform:translateY(-50%)}' +
    '.mp-tl-fill{position:absolute;left:2%;top:50%;height:calc(var(--mp-u)*3.5);background:#ffd447;transform:translateY(-50%);width:0}' +
    '.mp-tl-node{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:calc(var(--mp-u)*4)}' +
    '.mp-tl-dot{width:calc(var(--mp-u)*12);height:calc(var(--mp-u)*12);border-radius:50%;background:#ffd447;border:calc(var(--mp-u)*2) solid #1b1510}' +
    '.mp-tl-yr{font-weight:800;font-size:calc(var(--mp-u)*21);color:#fff8ec;white-space:nowrap}' +
    // 底部通透粗描边双色字幕（无厚重黑框！）
    '.mp-cap-scrim{position:absolute;left:0;right:0;bottom:0;height:calc(var(--mp-u)*220);z-index:3;' +
    'background:linear-gradient(to top,rgba(16,13,10,.82) 0%,rgba(16,13,10,.42) 55%,rgba(16,13,10,0) 100%)}' +
    '.mp-split .mp-cap-scrim{display:none}' +
    '.mp-cap-wrap{position:absolute;left:50%;bottom:calc(var(--mp-u)*72 + var(--mp-safe-b,0px));transform:translateX(-50%);' +
    'width:94%;text-align:center;display:none;z-index:10}' +
    '.mp-split .mp-cap-wrap{bottom:auto;top:64%;transform:translate(-50%,-50%)}' +
    '.mp-cap-box{display:inline-block;max-width:100%;text-wrap:balance;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*8)}' +
    '.mp-cap-seg{font-weight:900;font-size:calc(var(--mp-u)*39);line-height:1.28;letter-spacing:.02em;color:#ffffff;' +
    '-webkit-text-stroke:calc(var(--mp-u)*5) rgba(18,14,10,.95);paint-order:stroke fill;' +
    'text-shadow:0 calc(var(--mp-u)*3) calc(var(--mp-u)*10) rgba(0,0,0,.92)}' +
    '.mp-cap-seg[data-accent]{white-space:nowrap}' +
    '.mp-cap-seg[data-accent=gold]{color:#ffd447}' +
    '.mp-cap-seg[data-accent=red]{color:#ff5247}' +
    '.mp-cap-seg[data-accent=cyan]{color:#5ce1ff}' +
    // 底部极简细章节进度条（高仅 ~38u，绝不抢戏）
    '.mp-chapters{position:absolute;left:0;right:0;bottom:var(--mp-safe-b,0px);height:calc(var(--mp-u)*42);' +
    'background:rgba(16,13,10,.86);border-top:calc(var(--mp-u)*1) solid rgba(244,197,66,.18);' +
    'display:flex;align-items:center;padding:0 calc(var(--mp-u)*14);gap:calc(var(--mp-u)*4);z-index:7}' +
    '.mp-ch{position:relative;flex:1;min-width:0;height:100%;display:flex;align-items:center;justify-content:center}' +
    '.mp-ch-fill{position:absolute;left:0;bottom:0;height:calc(var(--mp-u)*4);width:0;background:#ffd447;border-radius:2px}' +
    '.mp-ch[data-state=done] .mp-ch-fill{background:rgba(244,197,66,.38)}' +
    '.mp-ch-txt{position:relative;z-index:1;font-weight:700;font-size:calc(var(--mp-u)*21);' +
    'color:rgba(245,235,214,.46);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.mp-ch[data-state=active] .mp-ch-txt{color:#ffd447;font-weight:900}' +
    '.mp-ch[data-state=done] .mp-ch-txt{color:rgba(245,235,214,.78)}' +
    // 贴边紧凑型补充卡片（升级质感：渐变炭金底 + 精细排版 + 羊皮卷轴条约卡 + SVG刻度柱状图 + KPI微趋势图）
    '.mp-ov{position:absolute;display:none;z-index:5;box-sizing:border-box;' +
    'background:linear-gradient(160deg,rgba(34,27,22,.94) 0%,rgba(20,16,13,.95) 100%);color:#f7f0df;' +
    'border:calc(var(--mp-u)*1.8) solid rgba(244,197,66,.65);' +
    'border-radius:calc(var(--mp-u)*12);padding:calc(var(--mp-u)*14) calc(var(--mp-u)*18);' +
    'box-shadow:0 calc(var(--mp-u)*10) calc(var(--mp-u)*26) rgba(0,0,0,.48),inset 0 calc(var(--mp-u)*1) 0 rgba(255,244,214,.14)}' +
    '.mp-ov[data-slot=tl]{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*168);width:calc(var(--mp-u)*420)}' +
    '.mp-ov[data-slot=tr]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*168);width:calc(var(--mp-u)*420)}' +
    '.mp-ov[data-slot=bl]{left:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*158 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*430)}' +
    '.mp-ov[data-slot=br]{right:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*158 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*430)}' +
    '.mp-ov[data-slot=bottom]{left:50%;bottom:calc(var(--mp-u)*158 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*780)}' +
    '.mp-ov[data-slot=center]{left:50%;top:44%;width:calc(var(--mp-u)*660)}' +
    '.mp-ov[data-kind=bar-chart][data-slot=bl],.mp-ov[data-kind=bar-chart][data-slot=tl]{width:calc(var(--mp-u)*470)}' +
    '.mp-ov[data-kind=treaty][data-slot=bl],.mp-ov[data-kind=treaty][data-slot=tl]{width:calc(var(--mp-u)*475)}' +
    // split 模式下，地图底部在 36% 处，bl/br/bottom 自动锚到地图底边上方
    '.mp-split .mp-ov[data-slot=bl],.mp-split .mp-ov[data-slot=br],.mp-split .mp-ov[data-slot=bottom]{bottom:calc(36% + var(--mp-u)*52)}' +
    '.mp-ov-kicker{display:inline-block;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*10);border-radius:calc(var(--mp-u)*4);' +
    'background:linear-gradient(90deg,#b8251e,#d63a2f);color:#fff8ec;font-weight:800;font-size:calc(var(--mp-u)*19);letter-spacing:.06em;margin-bottom:calc(var(--mp-u)*6);' +
    'box-shadow:0 calc(var(--mp-u)*2) calc(var(--mp-u)*6) rgba(184,37,30,.35)}' +
    '.mp-ov-title{font-weight:900;font-size:calc(var(--mp-u)*26);line-height:1.25;color:#ffd447;margin-bottom:calc(var(--mp-u)*8)}' +
    '.mp-ov-sub{font-size:calc(var(--mp-u)*19);color:rgba(245,235,214,.76);margin-top:calc(var(--mp-u)*8);line-height:1.35}' +
    // note 迷你补充黑卡
    '.mp-note-line{font-size:calc(var(--mp-u)*21);line-height:1.45;color:#f7f0df;margin-top:calc(var(--mp-u)*3)}' +
    // bar-chart 升级版 SVG 刻度网格柱状图
    '.mp-barchart-svg{display:block;width:100%;height:auto;overflow:visible}' +
    // compare 紧凑双栏对比
    '.mp-cmp-grid{display:grid;grid-template-columns:1fr 1fr;gap:calc(var(--mp-u)*12)}' +
    '.mp-cmp-col{padding:calc(var(--mp-u)*10) calc(var(--mp-u)*12);border-radius:calc(var(--mp-u)*8);' +
    'background:rgba(255,255,255,.06);border-top:calc(var(--mp-u)*4) solid #ffd447}' +
    '.mp-cmp-head{font-weight:900;font-size:calc(var(--mp-u)*23);margin-bottom:calc(var(--mp-u)*5);color:#fff8ec}' +
    '.mp-cmp-item{font-size:calc(var(--mp-u)*19);line-height:1.4;color:rgba(247,240,223,.9);margin-top:calc(var(--mp-u)*3)}' +
    // fact 精致数据聚焦卡 + 可选微趋势图
    '.mp-fact-stat{font-weight:900;font-size:calc(var(--mp-u)*50);line-height:1.05;color:#ffd447;margin:calc(var(--mp-u)*2) 0 calc(var(--mp-u)*6);' +
    'text-shadow:0 calc(var(--mp-u)*3) calc(var(--mp-u)*14) rgba(255,212,71,.28)}' +
    '.mp-fact-list{display:flex;flex-wrap:wrap;gap:calc(var(--mp-u)*6);margin-top:calc(var(--mp-u)*6)}' +
    '.mp-fact-tag{padding:calc(var(--mp-u)*3) calc(var(--mp-u)*10);border-radius:calc(var(--mp-u)*4);' +
    'background:rgba(244,197,66,.16);border:calc(var(--mp-u)*1) solid rgba(244,197,66,.48);font-weight:700;font-size:calc(var(--mp-u)*19);color:#fff6dc}' +
    '.mp-fact-spark{display:block;width:100%;height:auto;margin-top:calc(var(--mp-u)*8)}' +
    // treaty 羊皮卷轴条约卡（全新历史文书卡片样式）
    '.mp-ov[data-kind=treaty]{background:linear-gradient(180deg,#faf0d8 0%,#ecdbb4 100%);color:#2a1d12;' +
    'border:calc(var(--mp-u)*2.5) solid #6b4e2b;' +
    'box-shadow:0 calc(var(--mp-u)*10) calc(var(--mp-u)*26) rgba(24,16,8,.42),inset 0 0 0 calc(var(--mp-u)*3) rgba(107,78,43,.16);' +
    'padding:calc(var(--mp-u)*14) calc(var(--mp-u)*18) calc(var(--mp-u)*14)}' +
    '.mp-ov[data-kind=treaty] .mp-ov-kicker{background:none;color:#8f1d16;box-shadow:none;padding:0;font-size:calc(var(--mp-u)*18);letter-spacing:.14em;display:block;text-align:center;margin-bottom:calc(var(--mp-u)*2)}' +
    '.mp-ov[data-kind=treaty] .mp-ov-title{color:#261a10;font-size:calc(var(--mp-u)*28);text-align:center;padding-bottom:calc(var(--mp-u)*7);margin-bottom:calc(var(--mp-u)*10);border-bottom:calc(var(--mp-u)*3) double #8f1d16}' +
    '.mp-tr-sides{display:flex;align-items:center;gap:calc(var(--mp-u)*8);margin-bottom:calc(var(--mp-u)*10)}' +
    '.mp-tr-side{flex:1;background:rgba(255,250,238,.92);border:calc(var(--mp-u)*1.4) solid #8a6c44;border-radius:calc(var(--mp-u)*6);padding:calc(var(--mp-u)*6) calc(var(--mp-u)*8);text-align:center}' +
    '.mp-tr-flag{height:calc(var(--mp-u)*5);border-radius:calc(var(--mp-u)*3);margin-bottom:calc(var(--mp-u)*5)}' +
    '.mp-tr-name{font-weight:900;font-size:calc(var(--mp-u)*21);color:#261a10;line-height:1.2}' +
    '.mp-tr-sub{font-size:calc(var(--mp-u)*16);color:#6a553d;margin-top:calc(var(--mp-u)*2)}' +
    '.mp-tr-vs{font-weight:900;font-size:calc(var(--mp-u)*22);color:#8f1d16;flex:none}' +
    '.mp-tr-line{font-size:calc(var(--mp-u)*19);line-height:1.48;color:#342619;font-weight:700;padding-right:calc(var(--mp-u)*66)}' +
    '.mp-tr-seal{position:absolute;right:calc(var(--mp-u)*12);bottom:calc(var(--mp-u)*10);width:calc(var(--mp-u)*68);height:calc(var(--mp-u)*68);transform:rotate(-12deg)}' +
    // quote
    '.mp-quote-txt{font-weight:700;font-size:calc(var(--mp-u)*24);line-height:1.4;color:#fff8ec;' +
    'border-left:calc(var(--mp-u)*5) solid #ffd447;padding-left:calc(var(--mp-u)*12)}' +
    // 分屏口播底区（layout === 'split'，顶部柔光过渡到深炭演播室背景，不留生硬横线）
    '.mp-talk-zone{position:absolute;left:0;right:0;top:64%;bottom:var(--mp-safe-b,0px);z-index:2;' +
    'background:radial-gradient(ellipse at 50% 42%,#342c26 0%,#1f1a16 68%,#15120f 100%);' +
    'box-shadow:0 calc(var(--mp-u)*-18) calc(var(--mp-u)*32) rgba(21,18,15,.85);' +
    'display:flex;align-items:center;justify-content:center;' +
    'padding-top:calc(var(--mp-u)*34);padding-bottom:calc(var(--mp-u)*48);box-sizing:border-box}' +
    '.mp-talk-slot{position:relative;height:86%;aspect-ratio:3/3.4;border-radius:calc(var(--mp-u)*14);overflow:hidden;' +
    'border:calc(var(--mp-u)*2) solid rgba(244,197,66,.35);background:#251f1b;box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.5)}' +
    '.mp-talk-slot video,.mp-talk-slot img{width:100%;height:100%;object-fit:cover;display:block}' +
    // full 模式悬浮口播小窗
    '.mp-pip{position:absolute;display:none;z-index:8;overflow:hidden;border:calc(var(--mp-u)*3) solid rgba(244,197,66,.88);' +
    'background:#1b1612;box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.55)}' +
    '.mp-pip[data-shape=rounded]{border-radius:calc(var(--mp-u)*16)}.mp-pip[data-shape=circle]{border-radius:50%}' +
    '.mp-pip[data-pos=tr]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*84)}' +
    '.mp-pip[data-pos=tl]{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*84)}' +
    '.mp-pip[data-pos=br]{right:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*168 + var(--mp-safe-b,0px))}' +
    '.mp-pip[data-pos=bl]{left:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*168 + var(--mp-safe-b,0px))}' +
    '.mp-pip video,.mp-pip img{width:100%;height:100%;object-fit:cover;display:block}' +
    '.mp-pip-ph{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
    'background:radial-gradient(circle at 50% 35%,#3d342c,#1c1713);color:#f5ebd6;text-align:center}' +
    '.mp-pip-lbl{position:absolute;left:0;right:0;bottom:0;padding:calc(var(--mp-u)*3) 0;text-align:center;' +
    'background:rgba(16,12,9,.72);font-weight:700;font-size:calc(var(--mp-u)*18);color:rgba(245,235,214,.85)}' +
    // 实拍/档案素材层 media[]（带标注与署名；clip 为帧序列，photo 为静态图）
    '.mp-media{position:absolute;display:none;overflow:hidden;z-index:4;box-sizing:border-box}' +
    '.mp-media[data-layout=full]{inset:0;z-index:3;background:#000}' +
    '.mp-media[data-layout=backdrop]{inset:0;z-index:1}' +
    '.mp-media[data-layout=backdrop]::after{content:"";position:absolute;inset:0;background:rgba(12,10,8,.58)}' +
    '.mp-media[data-layout=frame]{left:50%;top:45%;transform:translate(-50%,-50%);width:84%;height:44%;z-index:4;' +
    'border:calc(var(--mp-u)*3) solid rgba(244,197,66,.85);border-radius:calc(var(--mp-u)*10);' +
    'box-shadow:0 calc(var(--mp-u)*10) calc(var(--mp-u)*28) rgba(0,0,0,.55);background:#14110e}' +
    '.mp-media[data-layout=pip]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*168);width:30%;height:24%;z-index:4;' +
    'border:calc(var(--mp-u)*2) solid rgba(244,197,66,.75);border-radius:calc(var(--mp-u)*10);background:#14110e}' +
    '.mp-media-el{width:100%;height:100%;object-fit:cover;display:block}' +
    '.mp-media-label{position:absolute;left:0;top:0;padding:calc(var(--mp-u)*3) calc(var(--mp-u)*10);' +
    'background:rgba(16,12,9,.78);color:#ffd447;font-weight:700;font-size:calc(var(--mp-u)*17);letter-spacing:.04em}' +
    '.mp-media-credit{position:absolute;right:0;bottom:0;max-width:88%;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*8);' +
    'background:rgba(16,12,9,.62);color:rgba(245,235,214,.78);font-size:calc(var(--mp-u)*13);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.mp-media[data-layout=full] .mp-media-label{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*78);border-radius:calc(var(--mp-u)*5)}' +
    '.mp-media[data-layout=full] .mp-media-credit{right:calc(var(--mp-u)*16);bottom:calc(var(--mp-u)*48 + var(--mp-safe-b,0px));border-radius:calc(var(--mp-u)*4)}' +
    '.mp-split .mp-media[data-layout=full],.mp-split .mp-media[data-layout=backdrop]{bottom:36%}' +
    '.mp-split .mp-media[data-layout=frame]{top:32%;height:40%}' +
    // 数字人展示形态：window 竖窗（复用同一个 .mp-talk-slot；避让顶栏与底部字幕；不做主持人全屏）
    '.mp-presenter-window{position:absolute;top:calc(var(--mp-u)*86);bottom:calc(var(--mp-u)*196 + var(--mp-safe-b,0px));width:34%;z-index:8;background:#1b1612;overflow:hidden;display:none;' +
    'border:calc(var(--mp-u)*2.5) solid rgba(244,197,66,.8);border-radius:calc(var(--mp-u)*14);box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.55)}' +
    '.mp-presenter-window[data-side=right]{right:calc(var(--mp-u)*22)}' +
    '.mp-presenter-window[data-side=left]{left:calc(var(--mp-u)*22)}' +
    '.mp-split .mp-presenter-window{top:6%;bottom:calc(36% + var(--mp-u)*30)}' +
    '.mp-presenter-window .mp-talk-slot,.mp-pip .mp-talk-slot{width:100%;height:100%;aspect-ratio:auto;border:0;border-radius:0;box-shadow:none;background:transparent}' +
    // 通用趣味人物小气泡贴纸 bubbles[]（适配任意历史/地理/现代主题，零外图纯矢量）
    '.mp-bub{position:absolute;display:none;z-index:6;align-items:flex-end;gap:calc(var(--mp-u)*8);pointer-events:none}' +
    '.mp-bub[data-side=right]{flex-direction:row-reverse}' +
    '.mp-bub[data-slot=br]{right:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*152 + var(--mp-safe-b,0px))}' +
    '.mp-bub[data-slot=bl]{left:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*152 + var(--mp-safe-b,0px))}' +
    '.mp-bub[data-slot=mr]{right:calc(var(--mp-u)*22);top:46%}' +
    '.mp-bub[data-slot=ml]{left:calc(var(--mp-u)*22);top:46%}' +
    '.mp-bub[data-slot=tr]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*170)}' +
    '.mp-bub[data-slot=tl]{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*170)}' +
    '.mp-split .mp-bub[data-slot=br],.mp-split .mp-bub[data-slot=bl]{bottom:calc(36% + var(--mp-u)*48)}' +
    '.mp-split .mp-bub[data-slot=mr],.mp-split .mp-bub[data-slot=ml]{top:34%}' +
    '.mp-bub-av{position:relative;width:calc(var(--mp-u)*112);height:calc(var(--mp-u)*122);flex:none;' +
    'filter:drop-shadow(0 calc(var(--mp-u)*5) calc(var(--mp-u)*10) rgba(0,0,0,.42))}' +
    '.mp-bub-av img,.mp-bub-av svg{width:100%;height:100%;display:block;object-fit:contain}' +
    '.mp-bub-tag{position:absolute;left:50%;bottom:calc(var(--mp-u)*-6);transform:translateX(-50%);' +
    'padding:calc(var(--mp-u)*2) calc(var(--mp-u)*10);border-radius:calc(var(--mp-u)*4);' +
    'background:#231b15;border:calc(var(--mp-u)*1.2) solid rgba(244,197,66,.75);' +
    'color:#ffd447;font-weight:800;font-size:calc(var(--mp-u)*17);white-space:nowrap}' +
    '.mp-bub-say{position:relative;max-width:calc(var(--mp-u)*320);margin-bottom:calc(var(--mp-u)*42);' +
    'padding:calc(var(--mp-u)*10) calc(var(--mp-u)*16);border-radius:calc(var(--mp-u)*12);' +
    'background:#fffdf6;color:#231b15;border:calc(var(--mp-u)*2.5) solid #2b2118;' +
    'font-weight:800;font-size:calc(var(--mp-u)*23);line-height:1.35;' +
    'box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*16) rgba(0,0,0,.32)}' +
    '.mp-bub-say span[data-accent=gold]{color:#b45309}' +
    '.mp-bub-say span[data-accent=red]{color:#c0272d}' +
    '.mp-bub-say span[data-accent=cyan]{color:#0369a1}' +
    '.mp-bub-say::after{content:"";position:absolute;bottom:calc(var(--mp-u)*12);width:calc(var(--mp-u)*12);height:calc(var(--mp-u)*12);' +
    'background:#fffdf6;border-right:calc(var(--mp-u)*2.5) solid #2b2118;border-bottom:calc(var(--mp-u)*2.5) solid #2b2118}' +
    '.mp-bub[data-side=left] .mp-bub-say::after{left:calc(var(--mp-u)*-8);transform:rotate(135deg)}' +
    '.mp-bub[data-side=right] .mp-bub-say::after{right:calc(var(--mp-u)*-8);transform:rotate(-45deg)}' +
    // 与 MapStage 自带角标对齐（用与左上主题胶囊完全一致的 --mp-u 尺度）
    '.mp-root-active .ms-era-badge{top:calc(var(--mp-u)*20)!important;right:calc(var(--mp-u)*22)!important;' +
    'font-size:calc(var(--mp-u)*22)!important;padding:calc(var(--mp-u)*6) calc(var(--mp-u)*16)!important;border-radius:calc(var(--mp-u)*6)!important}';

  function ensureCss() {
    if (typeof document === 'undefined' || document.getElementById('ms-pack-css')) return;
    var s = document.createElement('style');
    s.id = 'ms-pack-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function colorOf(c, fallback) {
    if (!c) return fallback;
    return ACCENT_COLORS[c] || c;
  }

  function el(tag, cls, text) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }

  function appendRichText(parent, text, segments) {
    var segs = (Array.isArray(segments) && segments.length) ? segments : parseCaptionText(text || '');
    segs.forEach(function (seg) {
      var sp = document.createElement('span');
      sp.textContent = seg.text;
      if (seg.accent) sp.setAttribute('data-accent', seg.accent);
      else if (seg.color) sp.style.color = colorOf(seg.color, '#ffffff');
      parent.appendChild(sp);
    });
  }

  var svgUidCounter = 0;
  function escXml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** 高精 110×122 多层手绘风 Q 版角色 SVG 头像（10 种通用历史/现代原型 × 5 种神态表情 × 道具与渐变光影） */
  function buildAvatarSvg(archetype, accent, mood, flip) {
    var kind = archetype || 'narrator';
    var coat = colorOf(accent, '#4a6fa5');
    var uid = 'mpav' + (++svgUidCounter);
    var skinId = uid + 's';

    // 按角色定制服饰细节（立领、肩章、围巾、勋章、手持道具等）
    var outfit = {
      official:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M40 86 L55 104 L70 86" fill="#231b15" stroke="#1b140e" stroke-width="2.2"/>' +
        '<rect x="44" y="101" width="22" height="14" rx="2" fill="#f4c542" stroke="#1b140e" stroke-width="2"/>' +
        '<path d="M48 108 H62 M55 104 V112" stroke="#9e241d" stroke-width="2"/>' +
        '<rect x="84" y="76" width="12" height="36" rx="4" transform="rotate(14 90 94)" fill="#f7ebd0" stroke="#1b140e" stroke-width="2"/>' +
        '<line x1="87" y1="88" x2="96" y2="90" stroke="#a8241d" stroke-width="2.4"/>',
      emperor:
        '<path d="M12 120 C14 86 96 86 98 120 Z" fill="#9e241d" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M22 92 Q55 108 88 92 L92 106 Q55 120 18 106 Z" fill="#f7f2e6" stroke="#1b140e" stroke-width="2.2"/>' +
        '<circle cx="34" cy="102" r="2.2" fill="#1b140e"/><circle cx="55" cy="107" r="2.2" fill="#1b140e"/><circle cx="76" cy="102" r="2.2" fill="#1b140e"/>' +
        '<circle cx="55" cy="94" r="6" fill="#ffd447" stroke="#5c3d0c" stroke-width="2"/>' +
        '<circle cx="55" cy="94" r="2.6" fill="#c0272d"/>',
      general:
        '<path d="M16 120 C16 86 94 86 94 120 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M40 85 H70 L66 99 H44 Z" fill="#a8241d" stroke="#1b140e" stroke-width="2.2"/>' +
        '<rect x="19" y="89" width="18" height="9" rx="3" transform="rotate(-14 28 93)" fill="#f4c542" stroke="#1b140e" stroke-width="2"/>' +
        '<rect x="73" y="89" width="18" height="9" rx="3" transform="rotate(14 82 93)" fill="#f4c542" stroke="#1b140e" stroke-width="2"/>' +
        '<circle cx="45" cy="106" r="2.6" fill="#ffd447"/><circle cx="65" cy="106" r="2.6" fill="#ffd447"/>' +
        '<circle cx="45" cy="114" r="2.6" fill="#ffd447"/><circle cx="65" cy="114" r="2.6" fill="#ffd447"/>',
      noble:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="#231d19" stroke="#1b140e" stroke-width="3"/>' +
        '<polygon points="43,86 55,112 67,86" fill="#fffdf6" stroke="#1b140e" stroke-width="2"/>' +
        '<polygon points="47,91 55,95 47,99" fill="' + coat + '" stroke="#1b140e" stroke-width="1.6"/>' +
        '<polygon points="63,91 55,95 63,99" fill="' + coat + '" stroke="#1b140e" stroke-width="1.6"/>' +
        '<circle cx="55" cy="95" r="2.6" fill="#ffd447"/>',
      scholar:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="3"/>' +
        '<polygon points="43,86 55,108 67,86" fill="#fffdf6" stroke="#1b140e" stroke-width="2"/>' +
        '<path d="M52 91 L55 114 L58 91 Z" fill="#a8241d" stroke="#1b140e" stroke-width="1.5"/>' +
        '<rect x="78" y="92" width="22" height="24" rx="2" fill="#f6ebd2" stroke="#1b140e" stroke-width="2"/>' +
        '<line x1="82" y1="99" x2="96" y2="99" stroke="#6e5a44" stroke-width="1.6"/><line x1="82" y1="105" x2="96" y2="105" stroke="#6e5a44" stroke-width="1.6"/>',
      worker:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M34 85 Q55 97 76 85 L80 98 Q55 108 30 98 Z" fill="#c94a38" stroke="#1b140e" stroke-width="2.2"/>' +
        '<rect x="64" y="95" width="11" height="22" rx="3" fill="#b03a2a" stroke="#1b140e" stroke-width="2"/>' +
        '<line x1="95" y1="62" x2="87" y2="115" stroke="#7c4f26" stroke-width="4.5" stroke-linecap="round"/>' +
        '<path d="M78 56 Q95 52 107 66 Q95 61 82 63 Z" fill="#7c8794" stroke="#1b140e" stroke-width="2"/>',
      farmer:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="#c2a170" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M40 87 L55 103 L70 87" fill="#efe2c4" stroke="#1b140e" stroke-width="2"/>' +
        '<rect x="33" y="90" width="8" height="28" fill="' + coat + '" stroke="#1b140e" stroke-width="1.8"/>' +
        '<rect x="69" y="90" width="8" height="28" fill="' + coat + '" stroke="#1b140e" stroke-width="1.8"/>' +
        '<path d="M92 114 Q96 86 99 66" fill="none" stroke="#855812" stroke-width="2.6"/>' +
        '<ellipse cx="97" cy="70" rx="5" ry="3" transform="rotate(-30 97 70)" fill="#f4c542" stroke="#1b140e" stroke-width="1.5"/>' +
        '<ellipse cx="95" cy="79" rx="5" ry="3" transform="rotate(-30 95 79)" fill="#f4c542" stroke="#1b140e" stroke-width="1.5"/>',
      merchant:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="3"/>' +
        '<path d="M35 88 Q55 102 75 88" fill="none" stroke="#ffd447" stroke-width="4"/>' +
        '<circle cx="88" cy="104" r="12" fill="#e6b032" stroke="#1b140e" stroke-width="2.2"/>' +
        '<path d="M84 93 L88 87 L92 93 Z" fill="#d49a2a" stroke="#1b140e" stroke-width="1.6"/>' +
        '<text x="88" y="109" text-anchor="middle" fill="#4d2c08" font-size="13" font-weight="900">¥</text>',
      knight:
        '<path d="M14 120 C14 86 96 86 96 120 Z" fill="#94a3b8" stroke="#1b140e" stroke-width="3"/>' +
        '<ellipse cx="24" cy="96" rx="12" ry="9" fill="#cbd5e1" stroke="#1b140e" stroke-width="2.2"/>' +
        '<ellipse cx="86" cy="96" rx="12" ry="9" fill="#cbd5e1" stroke="#1b140e" stroke-width="2.2"/>' +
        '<path d="M55 92 V116 M43 102 H67" stroke="' + coat + '" stroke-width="4.5"/>',
      narrator:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="#2c3a4c" stroke="#1b140e" stroke-width="3"/>' +
        '<polygon points="44,86 55,108 66,86" fill="#fffdf6" stroke="#1b140e" stroke-width="2"/>' +
        '<path d="M52 91 L55 112 L58 91 Z" fill="' + coat + '"/>' +
        '<circle cx="38" cy="102" r="3" fill="#ffd447" stroke="#1b140e" stroke-width="1.3"/>',
    }[kind] || '';

    // 10 种高精帽饰与头发
    var hat = {
      official:
        '<path d="M24 38 Q55 16 86 38 L81 45 H29 Z" fill="#231b15" stroke="#18120d" stroke-width="2.6"/>' +
        '<rect x="6" y="34" width="22" height="7" rx="3.5" fill="#231b15" stroke="#18120d" stroke-width="2"/>' +
        '<rect x="82" y="34" width="22" height="7" rx="3.5" fill="#231b15" stroke="#18120d" stroke-width="2"/>' +
        '<rect x="46" y="25" width="18" height="9" rx="2.5" fill="#f4c542" stroke="#18120d" stroke-width="1.8"/>' +
        '<circle cx="55" cy="29.5" r="2.4" fill="#c0272d"/>',
      emperor:
        '<path d="M26 39 L31 15 L45 27 L55 11 L65 27 L79 15 L84 39 Z" fill="#f4c542" stroke="#5c3d0c" stroke-width="2.6" stroke-linejoin="round"/>' +
        '<rect x="26" y="35" width="58" height="7" rx="2" fill="#d49a2a" stroke="#5c3d0c" stroke-width="2"/>' +
        '<circle cx="55" cy="28" r="4" fill="#c0272d" stroke="#5c3d0c" stroke-width="1.5"/>' +
        '<circle cx="38" cy="31" r="2.8" fill="#0ea5e9" stroke="#5c3d0c" stroke-width="1.3"/>' +
        '<circle cx="72" cy="31" r="2.8" fill="#0ea5e9" stroke="#5c3d0c" stroke-width="1.3"/>',
      general:
        '<path d="M22 37 C20 14 90 14 88 37 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="2.6"/>' +
        '<rect x="26" y="32" width="58" height="8" fill="#a8241d" stroke="#1b140e" stroke-width="2"/>' +
        '<path d="M24 40 Q55 48 86 40 L82 45 Q55 52 28 45 Z" fill="#1b140e"/>' +
        '<polygon points="55,19 57.4,24.8 63.5,24.8 58.6,28.4 60.4,34 55,30.6 49.6,34 51.4,28.4 46.5,24.8 52.6,24.8" fill="#ffd447" stroke="#1b140e" stroke-width="1.4"/>',
      noble:
        '<rect x="33" y="9" width="44" height="28" rx="3" fill="#231d19" stroke="#1b140e" stroke-width="2.6"/>' +
        '<rect x="33" y="29" width="44" height="6" fill="' + coat + '"/>' +
        '<rect x="19" y="35" width="72" height="7" rx="3.5" fill="#231d19" stroke="#1b140e" stroke-width="2.2"/>' +
        '<circle cx="67" cy="56" r="8" fill="rgba(186,230,253,0.28)" stroke="#f4c542" stroke-width="2.2"/>' +
        '<path d="M74 61 Q79 73 74 86" fill="none" stroke="#f4c542" stroke-width="1.4"/>',
      scholar:
        '<path d="M26 42 C26 19 84 19 84 42 C72 30 38 30 26 42 Z" fill="#2b221b" stroke="#1b140e" stroke-width="2.2"/>' +
        '<circle cx="43" cy="56" r="8" fill="rgba(255,255,255,0.22)" stroke="#b47b2b" stroke-width="2.4"/>' +
        '<circle cx="67" cy="56" r="8" fill="rgba(255,255,255,0.22)" stroke="#b47b2b" stroke-width="2.4"/>' +
        '<line x1="51" y1="56" x2="59" y2="56" stroke="#b47b2b" stroke-width="2.4"/>',
      worker:
        '<path d="M25 44 C23 18 85 18 83 44 Z" fill="#6b5038" stroke="#1b140e" stroke-width="2.6"/>' +
        '<rect x="23" y="31" width="62" height="14" rx="5" fill="#8f7256" stroke="#1b140e" stroke-width="2.4"/>' +
        '<rect x="20" y="42" width="11" height="20" rx="5" fill="#8f7256" stroke="#1b140e" stroke-width="2.2"/>' +
        '<rect x="77" y="42" width="11" height="20" rx="5" fill="#8f7256" stroke="#1b140e" stroke-width="2.2"/>',
      farmer:
        '<path d="M8 42 Q55 11 102 42 Q55 49 8 42 Z" fill="#e2b453" stroke="#6b4c14" stroke-width="2.6" stroke-linejoin="round"/>' +
        '<path d="M28 34 Q55 24 82 34" fill="none" stroke="#9e6d1c" stroke-width="2"/>' +
        '<path d="M35 45 Q55 83 75 45" fill="none" stroke="#8a5a18" stroke-width="1.8" stroke-dasharray="3 2"/>',
      merchant:
        '<path d="M24 41 C22 17 88 17 86 41 Z" fill="' + coat + '" stroke="#1b140e" stroke-width="2.6"/>' +
        '<rect x="23" y="33" width="64" height="10" rx="4" fill="#5c4330" stroke="#1b140e" stroke-width="2.2"/>' +
        '<circle cx="55" cy="27" r="5" fill="#ffd447" stroke="#1b140e" stroke-width="1.6"/>',
      knight:
        '<path d="M25 45 C24 17 86 17 85 45 Z" fill="#94a3b8" stroke="#1b140e" stroke-width="2.6"/>' +
        '<path d="M55 9 C68 6 76 14 72 24 C64 20 59 20 55 23 Z" fill="#c0272d" stroke="#1b140e" stroke-width="2"/>' +
        '<rect x="51" y="25" width="8" height="20" rx="2" fill="#475569" stroke="#1b140e" stroke-width="1.8"/>',
      narrator:
        '<path d="M26 42 C25 18 85 18 84 42 C74 29 36 29 26 42 Z" fill="#231b15" stroke="#18120d" stroke-width="2"/>',
    }[kind] || '';

    // 5 种精细神态（含眉毛、嘴型、冷汗滴）
    var brows = {
      serious: '<path d="M36 47 L49 51 M74 47 L61 51" stroke="#1b140e" stroke-width="3" stroke-linecap="round"/>',
      shock: '<path d="M36 47 Q43 42 48 46 M74 47 Q67 42 62 46" fill="none" stroke="#1b140e" stroke-width="2.8" stroke-linecap="round"/>' +
        '<path d="M78 41 Q83 49 78 53 Q73 49 78 41 Z" fill="#5ce1ff" stroke="#0369a1" stroke-width="1.6"/>',
      smug: '<path d="M36 47 L48 50 M61 50 Q68 44 74 48" fill="none" stroke="#1b140e" stroke-width="2.8" stroke-linecap="round"/>',
      happy: '<path d="M36 47 Q43 43 49 47 M61 47 Q67 43 74 47" fill="none" stroke="#1b140e" stroke-width="2.6" stroke-linecap="round"/>',
    }[mood] || '<path d="M37 48 H48 M62 48 H73" stroke="#1b140e" stroke-width="2.4" stroke-linecap="round"/>';

    var mouth = {
      happy: '<path d="M45 68 Q55 78 65 68" fill="none" stroke="#1b140e" stroke-width="2.8" stroke-linecap="round"/>',
      serious: '<path d="M46 71 Q55 68 64 71" fill="none" stroke="#1b140e" stroke-width="2.8" stroke-linecap="round"/>',
      shock: '<ellipse cx="55" cy="70" rx="6.5" ry="5.2" fill="#881814" stroke="#1b140e" stroke-width="2.2"/>',
      smug: '<path d="M46 70 Q57 74 66 66" fill="none" stroke="#1b140e" stroke-width="2.8" stroke-linecap="round"/>',
    }[mood] || '<path d="M47 70 Q55 74 63 70" fill="none" stroke="#1b140e" stroke-width="2.5" stroke-linecap="round"/>';

    var mustache = (kind === 'general' || kind === 'emperor' || kind === 'noble' || kind === 'official')
      ? '<path d="M55 64 C49 61 40 69 34 65 C39 73 49 71 55 67 C61 71 71 73 76 65 C70 69 61 61 55 64 Z" fill="#4f3218" stroke="#1b140e" stroke-width="1.6"/>'
      : '';

    var body = '<g' + (flip ? ' transform="translate(110,0) scale(-1,1)"' : '') + '>' +
      outfit +
      '<rect x="47" y="74" width="16" height="14" rx="5" fill="#e5b382" stroke="#1b140e" stroke-width="2.2"/>' +
      '<circle cx="28" cy="57" r="6" fill="#eec091" stroke="#1b140e" stroke-width="2.2"/>' +
      '<circle cx="82" cy="57" r="6" fill="#eec091" stroke="#1b140e" stroke-width="2.2"/>' +
      '<ellipse cx="55" cy="56" rx="25" ry="24" fill="url(#' + skinId + ')" stroke="#1b140e" stroke-width="2.8"/>' +
      '<ellipse cx="38" cy="63" rx="5.5" ry="3" fill="#e07a5f" opacity="0.44"/>' +
      '<ellipse cx="72" cy="63" rx="5.5" ry="3" fill="#e07a5f" opacity="0.44"/>' +
      '<circle cx="43" cy="56" r="3.5" fill="#1b140e"/><circle cx="44.2" cy="54.8" r="1.25" fill="#ffffff"/>' +
      '<circle cx="67" cy="56" r="3.5" fill="#1b140e"/><circle cx="68.2" cy="54.8" r="1.25" fill="#ffffff"/>' +
      brows + mustache + mouth + hat +
      '</g>';

    return '<svg viewBox="0 0 110 122" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><linearGradient id="' + skinId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#fde3c4"/><stop offset="100%" stop-color="#eec091"/></linearGradient></defs>' +
      body + '</svg>';
  }

  function buildPresenterPlaceholder(label) {
    var ph = el('div', 'mp-pip-ph');
    ph.innerHTML = '<svg width="46%" height="46%" viewBox="0 0 64 64" fill="none">' +
      '<circle cx="32" cy="22" r="11" fill="#e6cfa0" fill-opacity="0.82"/>' +
      '<path d="M12 56 C12 43 21 37 32 37 C43 37 52 43 52 56" fill="#3a4c63" fill-opacity="0.9"/>' +
      '<path d="M26 37 L32 45 L38 37" fill="#f5ebd6" fill-opacity="0.85"/></svg>';
    return { ph: ph, lbl: label ? el('div', 'mp-pip-lbl', label) : null };
  }

  /**
   * 挂载前景包装层。
   * opts: { pack, layout?: 'full'|'split', pip?: boolean, baseUrl?: string }
   */
  function mount(container, opts) {
    opts = opts || {};
    var pack = opts.pack;
    validatePack(pack);
    if (typeof container === 'string') container = document.getElementById(container);
    ensureCss();

    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    var layout = baseLayoutOf(pack, opts.layout);
    var rootEl = el('div', 'mp-layer' + (layout === 'split' ? ' mp-split' : ''));
    var w = container.clientWidth || 720;
    var h = container.clientHeight || 960;
    var unit = h > w ? Math.min(w, h) / 1080 : w / 1920;
    container.style.setProperty('--mp-u', unit + 'px');
    rootEl.style.setProperty('--mp-u', unit + 'px');
    var safePx = 0;
    if (pack.safeArea && isNum(pack.safeArea.bottomPct) && pack.safeArea.bottomPct > 0) {
      safePx = Math.round(h * pack.safeArea.bottomPct);
    }
    rootEl.style.setProperty('--mp-safe-b', safePx + 'px');
    container.appendChild(rootEl);
    container.classList.add('mp-root-active');

    var hideKinds = (pack.hideStoryCards || []).slice();
    var hideStyleEl = null;
    if (hideKinds.length) {
      hideStyleEl = document.createElement('style');
      hideStyleEl.textContent = hideKinds.map(function (k) {
        return '.ms-card[data-kind="' + k + '"]{display:none!important}';
      }).join('');
      container.appendChild(hideStyleEl);
    }

    // 0. 左上极简主题胶囊
    if (pack.topic) {
      rootEl.appendChild(el('div', 'mp-topic', pack.topic));
    }

    // 1. 可选旧版 banner（未用 callouts 时兼容）
    var bannerEl = null;
    var bannerWin = null;
    if (pack.banner) {
      var b = pack.banner;
      bannerEl = el('div', 'mp-banner');
      var pill = el('div', 'mp-banner-pill');
      b.segments.forEach(function (seg) {
        var sp = el('span', 'mp-banner-seg', seg.text);
        if (seg.accent || seg.color) sp.style.color = colorOf(seg.accent || seg.color, '#ffd447');
        pill.appendChild(sp);
      });
      bannerEl.appendChild(pill);
      if (b.sub) bannerEl.appendChild(el('div', 'mp-banner-sub', b.sub));
      rootEl.appendChild(bannerEl);
      bannerWin = [b.t0 != null ? b.t0 : 0, b.t1 != null ? b.t1 : pack.duration];
    }

    // 2. 顶部中区逐句动态视觉金句 callouts[]
    var callMounts = (pack.callouts || []).map(function (c) {
      var style = c.style || 'headline';
      var wrap = el('div', 'mp-call');
      wrap.setAttribute('data-style', style);
      var tlFill = null;
      if (style === 'headline') {
        var hl = el('div', 'mp-call-hl');
        appendRichText(hl, c.text, c.segments);
        wrap.appendChild(hl);
        if (c.sub) wrap.appendChild(el('div', 'mp-call-sub', c.sub));
      } else if (style === 'pill') {
        var pl = el('div', 'mp-call-pill');
        if (c.tone) pl.style.borderColor = c.tone === 'dark' ? '#756857' : ACCENT_COLORS[c.tone];
        if (c.tag) {
          var tg = el('span', 'mp-call-tag', c.tag);
          if (c.tagColor) tg.style.background = colorOf(c.tagColor, '#b8251e');
          pl.appendChild(tg);
        }
        var pt = el('span', 'mp-call-ptxt');
        appendRichText(pt, c.text, c.segments);
        pl.appendChild(pt);
        wrap.appendChild(pl);
      } else if (style === 'stamp') {
        var st = el('div', 'mp-call-stamp', c.text);
        var ink = { gold: '#8c5b07', red: '#b81d18', cyan: '#11667a', dark: '#2a2119' }[c.tone];
        if (ink) {
          if (c.solid) st.style.background = ink;
          else st.style.color = st.style.borderColor = ink;
        }
        if (c.solid) st.setAttribute('data-solid', '1');
        if (c.sub) st.appendChild(el('small', '', c.sub));
        wrap.appendChild(st);
      } else if (style === 'timeline') {
        var box = el('div', 'mp-tl-box');
        var trk = el('div', 'mp-tl-track');
        trk.appendChild(el('div', 'mp-tl-line'));
        tlFill = el('div', 'mp-tl-fill');
        trk.appendChild(tlFill);
        (c.nodes || []).forEach(function (yr) {
          var nd = el('div', 'mp-tl-node');
          nd.appendChild(el('div', 'mp-tl-dot'));
          nd.appendChild(el('div', 'mp-tl-yr', String(yr)));
          trk.appendChild(nd);
        });
        box.appendChild(trk);
        wrap.appendChild(box);
      }
      rootEl.appendChild(wrap);
      return { c: c, el: wrap, style: style, tlFill: tlFill };
    });

    // 3. 底部通透粗描边字幕
    rootEl.appendChild(el('div', 'mp-cap-scrim'));
    var capWrap = el('div', 'mp-cap-wrap');
    var capBox = el('div', 'mp-cap-box');
    capWrap.appendChild(capBox);
    rootEl.appendChild(capWrap);
    var lastCapKey = '';

    // 4. 底部极简细章节进度条
    var chEls = [];
    if ((pack.chapters || []).length) {
      var chWrap = el('div', 'mp-chapters');
      pack.chapters.forEach(function (ch) {
        var item = el('div', 'mp-ch');
        var fill = el('div', 'mp-ch-fill');
        var txt = el('div', 'mp-ch-txt', ch.label);
        item.appendChild(fill);
        item.appendChild(txt);
        chWrap.appendChild(item);
        chEls.push({ el: item, fill: fill });
      });
      rootEl.appendChild(chWrap);
    }

    // 5. 紧凑型补充卡片 overlays[]
    var ovMounts = (pack.overlays || []).map(function (ov) {
      // Accept legacy short forms without mutating pack data used by the editor.
      ov = Object.assign({}, ov);
      if (!ov.sparkline && Array.isArray(ov.spark)) ov.sparkline = { values: ov.spark };
      if (!ov.kicker && ov.year) ov.kicker = ov.year;
      if (!ov.sub && ov.note) ov.sub = ov.note;
      var box = el('div', 'mp-ov');
      var slot = ov.slot || 'tl';
      box.setAttribute('data-slot', slot);
      box.setAttribute('data-kind', ov.kind);
      if (ov.kicker) box.appendChild(el('div', 'mp-ov-kicker', ov.kicker));
      if (ov.title) box.appendChild(el('div', 'mp-ov-title', ov.title));

      var barRefs = [];
      var sparkRef = null;
      if (ov.kind === 'note') {
        (ov.bullets || []).forEach(function (txt) {
          box.appendChild(el('div', 'mp-note-line', '· ' + txt));
        });
        if (ov.text) box.appendChild(el('div', 'mp-note-line', ov.text));
      } else if (ov.kind === 'bar-chart') {
        // 升级版 SVG 刻度网格柱状图（渐变柱体 + 垂直虚线网格 + X轴刻度 + 可选 delta 差值标注）
        var items = ov.items || [];
        var maxV = ov.max || Math.max.apply(null, items.map(function (it) { return it.value; }).concat([1]));
        var rowH = 38;
        var svgW = 420;
        var xL = 112;
        var barMaxW = 212;
        var svgH = items.length * rowH + 26;
        var bcUid = 'mpbc' + (++svgUidCounter);
        var defs = [];
        var grid = [];
        for (var gi = 0; gi <= 3; gi++) {
          var gx = (xL + (barMaxW * gi) / 3).toFixed(1);
          grid.push('<line x1="' + gx + '" y1="6" x2="' + gx + '" y2="' + (items.length * rowH + 2) + '" stroke="rgba(255,255,255,' + (gi === 0 ? '0.22' : '0.10') + ')"' + (gi > 0 ? ' stroke-dasharray="3 3"' : '') + '/>');
          var tickVal = Math.round((maxV * gi) / 3);
          grid.push('<text x="' + gx + '" y="' + (svgH - 4) + '" text-anchor="middle" fill="rgba(245,235,214,0.55)" font-size="11">' + tickVal + '</text>');
        }
        var rowsHtml = [];
        items.forEach(function (it, idx) {
          var baseC = colorOf(it.color, idx === 0 ? '#d97706' : (idx === 1 ? '#ffd447' : '#38bdf8'));
          var gid = bcUid + '_' + idx;
          defs.push('<linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="' + baseC + '" stop-opacity="0.82"/><stop offset="100%" stop-color="' + baseC + '"/></linearGradient>');
          var cy = idx * rowH + 22;
          var valTxt = it.display || (String(it.value) + (ov.unit || ''));
          rowsHtml.push(
            '<text x="' + (xL - 8) + '" y="' + (cy + 4) + '" text-anchor="end" fill="#f6ecd7" font-size="13" font-weight="700">' + escXml(it.label) + '</text>' +
            '<rect x="' + xL + '" y="' + (cy - 10) + '" width="' + barMaxW + '" height="19" rx="4" fill="rgba(255,255,255,0.08)"/>' +
            '<rect class="mp-svg-bar" data-idx="' + idx + '" x="' + xL + '" y="' + (cy - 10) + '" width="0" height="19" rx="4" fill="url(#' + gid + ')"/>' +
            '<text class="mp-svg-val" data-idx="' + idx + '" x="' + (xL + 8) + '" y="' + (cy + 4) + '" fill="#ffd447" font-size="13" font-weight="900">' + escXml(valTxt) + '</text>'
          );
        });
        var deltaHtml = '';
        if (ov.delta && ov.delta.label && items.length >= 2) {
          var iA = ov.delta.from != null ? ov.delta.from : 0;
          var iB = ov.delta.to != null ? ov.delta.to : 1;
          var wA = xL + barMaxW * clamp01(items[iA].value / maxV);
          var wB = xL + barMaxW * clamp01(items[iB].value / maxV);
          var lo = Math.min(wA, wB), hi = Math.max(wA, wB);
          var ym = ((iA + iB) * 0.5) * rowH + 22;
          if (hi - lo > 16) {
            deltaHtml = '<g class="mp-svg-delta">' +
              '<path d="M' + lo.toFixed(1) + ' ' + ym.toFixed(1) + ' H' + hi.toFixed(1) +
              ' M' + lo.toFixed(1) + ' ' + (ym - 3).toFixed(1) + ' V' + (ym + 3).toFixed(1) +
              ' M' + hi.toFixed(1) + ' ' + (ym - 3).toFixed(1) + ' V' + (ym + 3).toFixed(1) + '" stroke="#52d681" stroke-width="1.8"/>' +
              '<text x="' + ((lo + hi) * 0.5).toFixed(1) + '" y="' + (ym - 5).toFixed(1) + '" text-anchor="middle" fill="#52d681" font-size="11" font-weight="800">' + escXml(ov.delta.label) + '</text></g>';
          }
        }
        var svgWrap = document.createElement('div');
        svgWrap.innerHTML = '<svg class="mp-barchart-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' + defs.join('') + '</defs>' + grid.join('') + rowsHtml.join('') + deltaHtml + '</svg>';
        var svgNode = svgWrap.firstChild;
        box.appendChild(svgNode);
        items.forEach(function (it, idx) {
          barRefs.push({
            rect: svgNode.querySelector('.mp-svg-bar[data-idx="' + idx + '"]'),
            valEl: svgNode.querySelector('.mp-svg-val[data-idx="' + idx + '"]'),
            ratio: clamp01(it.value / maxV),
            xL: xL,
            maxW: barMaxW,
          });
        });
      } else if (ov.kind === 'compare') {
        var gridC = el('div', 'mp-cmp-grid');
        [ov.left, ov.right].forEach(function (side) {
          var col = el('div', 'mp-cmp-col');
          col.style.borderTopColor = colorOf(side.color, '#ffd447');
          col.appendChild(el('div', 'mp-cmp-head', side.head));
          (side.bullets || []).forEach(function (txt) {
            col.appendChild(el('div', 'mp-cmp-item', '· ' + txt));
          });
          gridC.appendChild(col);
        });
        box.appendChild(gridC);
      } else if (ov.kind === 'fact') {
        if (ov.stat) box.appendChild(el('div', 'mp-fact-stat', ov.stat));
        if (ov.bullets && ov.bullets.length) {
          var lst = el('div', 'mp-fact-list');
          ov.bullets.forEach(function (txt) { lst.appendChild(el('span', 'mp-fact-tag', txt)); });
          box.appendChild(lst);
        }
        // 可选微趋势折线面积图 sparkline: { values: [...], startLabel, endLabel }
        if (ov.sparkline && Array.isArray(ov.sparkline.values) && ov.sparkline.values.length >= 2) {
          var spVals = ov.sparkline.values;
          var spMax = Math.max.apply(null, spVals.concat([1]));
          var spMin = Math.min.apply(null, spVals.concat([0]));
          var spSpan = Math.max(1e-6, spMax - spMin);
          var spW = 300, spH = 54, padX = 12, padTop = 10, padBot = 14;
          var pts = spVals.map(function (v, idx) {
            var px = padX + ((spW - padX * 2) * idx) / (spVals.length - 1);
            var py = padTop + (spH - padTop - padBot) * (1 - (v - spMin) / spSpan);
            return [Number(px.toFixed(1)), Number(py.toFixed(1))];
          });
          var spUid = 'mpsp' + (++svgUidCounter);
          var polyStr = pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
          var areaD = 'M' + pts[0][0] + ' ' + pts[0][1] + pts.slice(1).map(function (p) { return ' L' + p[0] + ' ' + p[1]; }).join('') +
            ' L' + pts[pts.length - 1][0] + ' ' + (spH - 6) + ' L' + pts[0][0] + ' ' + (spH - 6) + ' Z';
          var spDiv = document.createElement('div');
          spDiv.innerHTML = '<svg class="mp-fact-spark" viewBox="0 0 ' + spW + ' ' + spH + '" xmlns="http://www.w3.org/2000/svg">' +
            '<defs><linearGradient id="' + spUid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffd447" stop-opacity="0.48"/><stop offset="100%" stop-color="#ffd447" stop-opacity="0.02"/></linearGradient>' +
            '<clipPath id="' + spUid + 'c"><rect class="mp-spark-clip" x="0" y="0" width="' + spW + '" height="' + spH + '"/></clipPath></defs>' +
            '<g clip-path="url(#' + spUid + 'c)">' +
            '<path d="' + areaD + '" fill="url(#' + spUid + ')"/>' +
            '<polyline points="' + polyStr + '" fill="none" stroke="#ffd447" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<circle cx="' + pts[0][0] + '" cy="' + pts[0][1] + '" r="3.5" fill="#fff8ec" stroke="#d97706" stroke-width="2"/>' +
            '<circle cx="' + pts[pts.length - 1][0] + '" cy="' + pts[pts.length - 1][1] + '" r="4.5" fill="#ffd447" stroke="#fff8ec" stroke-width="2"/>' +
            '</g>' +
            (ov.sparkline.startLabel ? '<text x="' + padX + '" y="' + (spH - 1) + '" fill="#d8ccb4" font-size="11" font-weight="700">' + escXml(ov.sparkline.startLabel) + '</text>' : '') +
            (ov.sparkline.endLabel ? '<text x="' + (spW - padX) + '" y="' + (spH - 1) + '" text-anchor="end" fill="#ffd447" font-size="11" font-weight="900">' + escXml(ov.sparkline.endLabel) + '</text>' : '') +
            '</svg>';
          var spSvg = spDiv.firstChild;
          box.appendChild(spSvg);
          sparkRef = { clipRect: spSvg.querySelector('.mp-spark-clip'), width: spW };
        }
      } else if (ov.kind === 'treaty') {
        // 羊皮卷轴条约/诏书卡：双国色条 + 条款要点 + 朱红火漆印章
        if (Array.isArray(ov.sides) && ov.sides.length) {
          var sRow = el('div', 'mp-tr-sides');
          ov.sides.forEach(function (sd, idx) {
            if (idx > 0) sRow.appendChild(el('div', 'mp-tr-vs', ov.vs || '⇄'));
            var cell = el('div', 'mp-tr-side');
            var fl = el('div', 'mp-tr-flag');
            var cs = (Array.isArray(sd.colors) && sd.colors.length) ? sd.colors : ['#d97706', '#f4c542'];
            fl.style.background = cs.length === 1 ? colorOf(cs[0], '#d97706') : ('linear-gradient(90deg,' + cs.map(function (c) { return colorOf(c, c); }).join(',') + ')');
            cell.appendChild(fl);
            cell.appendChild(el('div', 'mp-tr-name', sd.name || ''));
            if (sd.sub) cell.appendChild(el('div', 'mp-tr-sub', sd.sub));
            sRow.appendChild(cell);
          });
          box.appendChild(sRow);
        }
        (ov.bullets || []).forEach(function (txt) {
          box.appendChild(el('div', 'mp-tr-line', '· ' + txt));
        });
        var sealTxt = ov.seal || '条约';
        var sealWrap = document.createElement('div');
        sealWrap.className = 'mp-tr-seal';
        sealWrap.innerHTML = '<svg viewBox="0 0 64 64" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
          '<circle cx="32" cy="32" r="27" fill="#a8201a" stroke="#69120e" stroke-width="3" stroke-dasharray="4 2"/>' +
          '<circle cx="32" cy="32" r="21" fill="none" stroke="#ffd447" stroke-width="1.6"/>' +
          '<text x="32" y="38" text-anchor="middle" fill="#fff3d1" font-size="16" font-weight="900">' + escXml(sealTxt) + '</text></svg>';
        box.appendChild(sealWrap);
      } else if (ov.kind === 'quote') {
        box.appendChild(el('div', 'mp-quote-txt', ov.text || ''));
      }

      if (ov.sub) box.appendChild(el('div', 'mp-ov-sub', ov.sub));
      rootEl.appendChild(box);
      return { ov: ov, el: box, slot: slot, barRefs: barRefs, sparkRef: sparkRef };
    });

    // 5.5 通用趣味人物小气泡贴纸 bubbles[]
    var bubMounts = (pack.bubbles || []).map(function (b) {
      var slot = b.slot || 'br';
      var side = (slot === 'br' || slot === 'mr' || slot === 'tr') ? 'right' : 'left';
      var wrap = el('div', 'mp-bub');
      wrap.setAttribute('data-slot', slot);
      wrap.setAttribute('data-side', side);
      var av = el('div', 'mp-bub-av');
      var customAv = b.svg || (pack.avatars && b.archetype && pack.avatars[b.archetype]) || null;
      var avSrc = b.src || (typeof customAv === 'string' && !/^\s*</.test(customAv) ? customAv : null);
      if (avSrc) {
        var img = document.createElement('img');
        img.src = opts.baseUrl ? new URL(avSrc, opts.baseUrl).href : avSrc;
        img.alt = b.tag || b.archetype || 'avatar';
        av.appendChild(img);
      } else if (typeof customAv === 'string') {
        av.innerHTML = customAv;
      } else {
        av.innerHTML = buildAvatarSvg(b.archetype || 'narrator', b.accent, b.mood || 'neutral', b.flip != null ? b.flip : (side === 'right'));
      }
      if (b.tag) av.appendChild(el('div', 'mp-bub-tag', b.tag));
      var say = el('div', 'mp-bub-say');
      appendRichText(say, b.text, b.segments);
      wrap.appendChild(av);
      wrap.appendChild(say);
      rootEl.appendChild(wrap);
      return { b: b, el: wrap, av: av, side: side };
    });

    // 5.6 实拍/档案素材层 media[]（帧序列 / 照片，带标注与署名）
    function resolveMediaUrl(u) { return opts.baseUrl ? new URL(u, opts.baseUrl).href : u; }
    var mediaMounts = (pack.media || []).map(function (m) {
      var box = el('div', 'mp-media');
      box.setAttribute('data-layout', m.layout || 'frame');
      box.setAttribute('data-kind', m.kind);
      if (m.fit) box.setAttribute('data-fit', m.fit);
      var img = document.createElement('img');
      img.className = 'mp-media-el';
      img.alt = m.label || m.id || '';
      if (m.fit === 'contain') img.style.objectFit = 'contain';
      else if (m.fit === 'cover') img.style.objectFit = 'cover';
      if (m.kind === 'photo') img.src = resolveMediaUrl(m.src);
      box.appendChild(img);
      if (m.label) box.appendChild(el('div', 'mp-media-label', m.label));
      if (m.credit) box.appendChild(el('div', 'mp-media-credit', m.credit));
      rootEl.appendChild(box);
      var rawPrefix = String(m.src || '').replace(/\/?$/, '/');
      var prefix = opts.baseUrl ? new URL(rawPrefix, opts.baseUrl).href : rawPrefix;
      return { m: m, el: box, img: img, lastFrame: 0, prefix: prefix };
    });

    // 6. 口播区 / 数字人（兼容旧 split 底区·悬浮窗；pip.shots[] 支持 split/pip/window）
    var pipCfg = pack.pip ? Object.assign({}, pack.pip) : {};
    if (opts.pip != null) pipCfg.enabled = !!opts.pip;
    var hasShots = Array.isArray(pipCfg.shots) && pipCfg.shots.length > 0;
    var shotModes = hasShots ? pipCfg.shots.map(function (s) { return s.mode; }) : [];
    var pipVideo = null;
    var pipImage = null;
    var pipSlot = null;
    var pipTime = 0;
    var imageReady = null;
    var curSrc = null;
    var talkZoneEl = null;
    var pipBoxEl = null;
    var windowBoxEl = null;
    var slotEl = null;

    function resolvePresenterUrl(u) { return opts.baseUrl ? new URL(u, opts.baseUrl).href : u; }
    function isVideoSrc(u) { return /\.(mp4|webm|mov)([?#]|$)/i.test(u || ''); }

    // Live rendering can run faster than video decoding. Keep the latest requested
    // time and catch up after seeked instead of cancelling a seek on every frame.
    function syncPresenter() {
      if (!pipVideo || pipVideo.readyState < 1 || pipVideo.seeking) return;
      var target = Math.min(pipVideo.duration, pipTime);
      if (Math.abs(pipVideo.currentTime - target) > 0.001) pipVideo.currentTime = target;
    }

    function waitPresenterFrame() {
      if (!pipVideo) return Promise.resolve();
      if (pipVideo.error) return Promise.reject(new Error('口播视频加载失败：' + curSrc));
      if (pipVideo.readyState >= 2 && !pipVideo.seeking) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var v = pipVideo;
        var timer = setTimeout(function () { finish(new Error('口播视频加载超时：' + curSrc)); }, 15000);
        var events = ['loadeddata', 'seeked', 'error'];
        function finish(err) {
          clearTimeout(timer);
          events.forEach(function (name) { v.removeEventListener(name, check); });
          if (err) reject(err);
          else resolve();
        }
        function check() {
          if (v.error) finish(new Error('口播视频加载失败：' + curSrc));
          else if (v.readyState >= 2 && !v.seeking) finish();
        }
        events.forEach(function (name) { v.addEventListener(name, check); });
      });
    }

    function setPresenterMedia(src) {
      if (!pipSlot) return;
      src = src || '';
      if (src === curSrc) return;
      curSrc = src;
      pipSlot.innerHTML = '';
      pipVideo = null;
      pipImage = null;
      imageReady = null;
      if (src && isVideoSrc(src)) {
        var v = document.createElement('video');
        v.src = resolvePresenterUrl(src);
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.addEventListener('loadedmetadata', syncPresenter);
        v.addEventListener('seeked', syncPresenter);
        pipVideo = v;
        pipSlot.appendChild(v);
      } else if (src) {
        var img = document.createElement('img');
        img.src = resolvePresenterUrl(src);
        pipImage = img;
        img.alt = pipCfg.label || '口播';
        pipSlot.appendChild(img);
      } else {
        var phObj = buildPresenterPlaceholder(pipCfg.label || '口播槽位');
        pipSlot.appendChild(phObj.ph);
        if (phObj.lbl) pipSlot.appendChild(phObj.lbl);
      }
    }

    function mountPresenterMedia(slotElLocal) {
      pipSlot = slotElLocal;
      var firstSrc = pipCfg.src || (hasShots ? ((pipShotsOf(pack)[0] || {}).src || '') : '');
      curSrc = null;
      setPresenterMedia(firstSrc);
    }

    var needTalkZone = (layout === 'split' && pipCfg.enabled !== false) || shotModes.indexOf('split') >= 0;
    if (needTalkZone) {
      talkZoneEl = el('div', 'mp-talk-zone');
      rootEl.appendChild(talkZoneEl);
    }
    var hasFullMedia = Array.isArray(pack.media) && pack.media.some(function (m) { return m && m.layout === 'full'; });
    var needPipBox = (layout !== 'split' && pipCfg.enabled) || shotModes.indexOf('pip') >= 0
      || (hasFullMedia && !!pack.pip && pipCfg.enabled !== false);
    if (needPipBox) {
      pipBoxEl = el('div', 'mp-pip');
      var shape0 = pipCfg.shape || 'rounded';
      var pos0 = pipCfg.position || 'tr';
      var widthPct0 = pipCfg.widthPct || 0.22;
      pipBoxEl.setAttribute('data-shape', shape0);
      pipBoxEl.setAttribute('data-pos', pos0);
      pipBoxEl.style.width = Math.round(widthPct0 * w) + 'px';
      pipBoxEl.style.height = (shape0 === 'circle' ? Math.round(widthPct0 * w) : Math.round(widthPct0 * w * 1.22)) + 'px';
      rootEl.appendChild(pipBoxEl);
    }
    if (shotModes.indexOf('window') >= 0) {
      windowBoxEl = el('div', 'mp-presenter-window');
      windowBoxEl.setAttribute('data-side', pipCfg.side || 'right');
      rootEl.appendChild(windowBoxEl);
    }
    var anyPresenter = needTalkZone || needPipBox || shotModes.indexOf('window') >= 0;
    if (anyPresenter) {
      slotEl = el('div', 'mp-talk-slot');
      var home = talkZoneEl || pipBoxEl || windowBoxEl || rootEl;
      home.appendChild(slotEl);
      mountPresenterMedia(slotEl);
    }

    var curPanoramaAlpha = 0;

    function setPanoramaAlpha(v) {
      curPanoramaAlpha = clamp01(Number(v) || 0);
      if (curPanoramaAlpha > 0.5) rootEl.setAttribute('data-panorama', '1');
      else rootEl.removeAttribute('data-panorama');
    }

    // Layout is recomputed from the projected marker positions. Never feed last frame's
    // displacement into the next one. Keep point labels attached to their geographic anchor.
    function arrangeLabels() {
      var map = container.querySelector('.ms-map');
      if (!map || curPanoramaAlpha >= 0.34) return;
      var box = map.getBoundingClientRect();
      var occupied = [];
      container.querySelectorAll('.mp-ov,.mp-bub,.mp-call,.mp-topic,.mp-banner,.mp-pip,.ms-era-badge,.ms-card,.mp-cap-wrap').forEach(function (node) {
        var rect = node.getBoundingClientRect();
        if (rect.width && rect.height) occupied.push(rect);
      });
      var labels = Array.from(map.querySelectorAll('.ms-label,.ms-reg-label,.ms-ruler-label')).filter(function (node) {
        return node.style.visibility !== 'hidden';
      });
      labels.forEach(function (node) { node.style.translate = ''; node.style.flexDirection = ''; });
      var items = labels.map(function (node) {
        var point = node.classList.contains('ms-label') && !['geo', 'region'].includes(node.dataset.tier);
        return { node: node, rect: node.getBoundingClientRect(), point: point,
          priority: point ? (node.dataset.state === 'active' ? 0 : 1) : 2 };
      }).sort(function (a, b) { return a.priority - b.priority; });
      items.forEach(function (item) {
        var node = item.node, r = item.rect, left = node.dataset.side === 'left';
        var anchor = item.point ? (left ? r.right - 5 : r.left + 5) : (r.left + r.right) / 2;
        if (!r.width || anchor < box.left || anchor > box.right || r.bottom < box.top || r.top > box.bottom) return;
        var flip = (left ? 1 : -1) * (r.width - 10);
        var shifts = item.point ? [[0,0],[flip,0]] : [[0,0]];
        var step = r.height + 7;
        for (var k = 1; k <= (item.point ? 0 : 4); k++) {
          shifts.push([0,k * step],[0,-k * step]);
          shifts.push([k * 24,0],[-k * 24,0]);
        }
        for (var shift of shifts) {
          var x = shift[0], y = shift[1];
          var rect = { left: r.left + x, right: r.right + x, top: r.top + y, bottom: r.bottom + y };
          if (rect.left < box.left + 2 || rect.right > box.right - 2 || rect.top < box.top + 2 || rect.bottom > box.bottom - 2) continue;
          if (occupied.some(function (b) { return rect.left < b.right + 4 && rect.right > b.left - 4 &&
            rect.top < b.bottom + 4 && rect.bottom > b.top - 4; })) continue;
          if (item.point && x) node.style.flexDirection = left ? 'row' : 'row-reverse';
          node.style.translate = x + 'px ' + y + 'px';
          occupied.push(rect);
          return;
        }
        occupied.push(r);
      });
    }

    function render(t, extra) {
      t = Math.max(0, Math.min(pack.duration, t));
      rootEl.classList.toggle('mp-split', layoutAt(pack, t, layout) === 'split');
      if (extra && extra.panoramaAlpha != null) setPanoramaAlpha(extra.panoramaAlpha);
      var hideInPanorama = pack.hideCardsInPanorama !== false;
      var cardPanoramaAlpha = hideInPanorama ? (1 - curPanoramaAlpha) : 1;

      if (bannerEl) {
        var bOn = inWindow(t, bannerWin[0], bannerWin[1], pack.duration);
        bannerEl.style.display = bOn ? 'block' : 'none';
      }

      // 逐句动态视觉金句 callouts[]
      callMounts.forEach(function (m) {
        var c = m.c;
        var on = inWindow(t, c.t0, c.t1, pack.duration);
        m.el.style.display = on ? 'block' : 'none';
        if (!on) return;
        var enter = easeOutBack((t - c.t0) / 0.28);
        var exit = (c.t1 < pack.duration && t > c.t1 - 0.18) ? clamp01((c.t1 - t) / 0.18) : 1;
        m.el.style.opacity = clamp01(enter * exit).toFixed(3);
        if (m.style === 'stamp') {
          var sc = (1.32 - 0.32 * easeOutCubic((t - c.t0) / 0.22)).toFixed(3);
          var rot = c.rotate != null ? c.rotate : -7;
          m.el.style.transform = 'translateX(-50%) rotate(' + rot + 'deg) scale(' + sc + ')';
        } else {
          var sc2 = (0.86 + 0.14 * enter).toFixed(3);
          m.el.style.transform = 'translateX(-50%) scale(' + sc2 + ')';
        }
        if (m.tlFill) {
          var tp = easeOutCubic((t - c.t0) / Math.max(0.5, (c.t1 - c.t0) * 0.7));
          m.tlFill.style.width = (tp * 96).toFixed(1) + '%';
        }
      });

      // 底部双色描边字幕
      var cap = captionAt(pack, t);
      if (!cap) {
        capWrap.style.display = 'none';
        lastCapKey = '';
      } else {
        capWrap.style.display = 'block';
        var cKey = cap.t0 + ':' + (cap.text || '');
        if (cKey !== lastCapKey) {
          lastCapKey = cKey;
          capBox.innerHTML = '';
          captionSegments(cap).forEach(function (seg) {
            var sp = el('span', 'mp-cap-seg', seg.text);
            if (seg.accent) sp.setAttribute('data-accent', seg.accent);
            else if (seg.color) sp.style.color = colorOf(seg.color, '#ffffff');
            capBox.appendChild(sp);
          });
        }
        var cp = easeOutCubic((t - cap.t0) / 0.12);
        capWrap.style.opacity = cp.toFixed(3);
      }

      // 底部极简细章节进度条
      if (chEls.length) {
        var chs = chaptersStateAt(pack, t);
        chs.items.forEach(function (st, idx) {
          var ref = chEls[idx];
          ref.el.setAttribute('data-state', st.active ? 'active' : (st.done ? 'done' : 'idle'));
          ref.fill.style.width = (st.progress * 100).toFixed(2) + '%';
        });
      }

      // 紧凑补充卡片（3D 推演镜头时自动收敛呼吸，除非卡片显式 keepInPanorama: true）
      ovMounts.forEach(function (m) {
        var ov = m.ov;
        var alphaPanorama = ov.keepInPanorama ? 1 : cardPanoramaAlpha;
        var on = inWindow(t, ov.t0, ov.t1, pack.duration) && alphaPanorama > 0.03;
        m.el.style.display = on ? 'block' : 'none';
        if (!on) return;
        var enter = easeOutCubic((t - ov.t0) / 0.28);
        var exit = (ov.t1 < pack.duration && t > ov.t1 - 0.2) ? clamp01((ov.t1 - t) / 0.2) : 1;
        m.el.style.opacity = (enter * exit * alphaPanorama).toFixed(3);
        var dx = m.slot === 'tl' || m.slot === 'bl' ? ((1 - enter) * -14).toFixed(1) : '0';
        var dy = m.slot === 'bottom' ? ((1 - enter) * 14).toFixed(1) : '0';
        if (m.slot === 'bottom') m.el.style.transform = 'translateX(-50%) translateY(' + dy + 'px)';
        else if (m.slot === 'center') m.el.style.transform = 'translate(-50%,-50%)';
        else m.el.style.transform = 'translateX(' + dx + 'px)';

        if (m.barRefs.length) {
          var bp = easeOutCubic((t - ov.t0 - 0.08) / 0.55);
          m.barRefs.forEach(function (br) {
            var bw = br.ratio * bp * br.maxW;
            if (br.rect) br.rect.setAttribute('width', bw.toFixed(1));
            if (br.valEl) br.valEl.setAttribute('x', (br.xL + bw + 7).toFixed(1));
          });
        }
        if (m.sparkRef && m.sparkRef.clipRect) {
          var spP = easeOutCubic((t - ov.t0 - 0.08) / 0.65);
          m.sparkRef.clipRect.setAttribute('width', (spP * m.sparkRef.width).toFixed(1));
        }
      });

      // 趣味人物小气泡贴纸（弹性弹入 + 讲话微幅点头；3D 镜头自动收敛除非 keepInPanorama）
      bubMounts.forEach(function (m) {
        var b = m.b;
        var alphaPanorama = b.keepInPanorama ? 1 : cardPanoramaAlpha;
        var on = inWindow(t, b.t0, b.t1, pack.duration) && alphaPanorama > 0.03;
        m.el.style.display = on ? 'flex' : 'none';
        if (!on) return;
        var enter = easeOutBack((t - b.t0) / 0.30);
        var exit = (b.t1 < pack.duration && t > b.t1 - 0.18) ? clamp01((b.t1 - t) / 0.18) : 1;
        m.el.style.opacity = clamp01(enter * exit * alphaPanorama).toFixed(3);
        var sc = (0.78 + 0.22 * enter).toFixed(3);
        var bob = (Math.sin((t - b.t0) * 11.5) * 2.4).toFixed(1);
        m.el.style.transform = 'scale(' + sc + ')';
        m.av.style.transform = 'translateY(' + bob + 'px)';
      });

      // 实拍/档案素材层：按时间显示照片或帧序列，自动带标注与署名
      mediaMounts.forEach(function (mm) {
        var m = mm.m;
        var on = inWindow(t, m.t0, m.t1, pack.duration) && cardPanoramaAlpha > 0.03;
        mm.el.style.display = on ? 'block' : 'none';
        if (!on) return;
        var enter = easeOutCubic((t - m.t0) / 0.25);
        var exit = (m.t1 < pack.duration && t > m.t1 - 0.18) ? clamp01((m.t1 - t) / 0.18) : 1;
        mm.el.style.opacity = (enter * exit * cardPanoramaAlpha).toFixed(3);
        if (m.kind === 'clip') {
          var idx = mediaFrameAt(m, t);
          if (idx !== mm.lastFrame) {
            mm.lastFrame = idx;
            mm.img.src = mm.prefix + String(idx).padStart(4, '0') + '.' + (m.ext || 'jpg');
          }
        }
        if (isNum(m.zoom) && m.zoom > 1) {
          var ax = isNum(m.ax) ? m.ax : 0.5;
          var ay = isNum(m.ay) ? m.ay : 0.5;
          mm.img.style.transformOrigin = (ax * 100).toFixed(1) + '% ' + (ay * 100).toFixed(1) + '%';
          mm.img.style.transform = 'scale(' + m.zoom + ')';
        }
      });

      // 数字人 / 口播：pip.shots[] 多形态；没有 shots 时沿用旧行为（split 底区 / 悬浮小窗）
      // 全屏实拍（media layout:"full"）在播期间，主持人自动缩到右上角圆窗；实拍结束按原形态恢复。
      if (pipSlot) {
        var shot = hasShots ? pipShotAt(pack, t) : null;
        var fullMediaOn = !!mediaFullAt(pack, t);
        if (hasShots) {
          var autoPip = !!(fullMediaOn && shot);
          var activeMode = shot ? (autoPip ? 'pip' : shot.mode) : '';
          if (talkZoneEl) talkZoneEl.style.display = activeMode === 'split' ? 'flex' : 'none';
          if (pipBoxEl) {
            if (activeMode === 'pip') {
              var sh = autoPip ? 'circle' : ((shot && shot.shape) || pipCfg.shape || 'rounded');
              var ps = autoPip ? 'tr' : ((shot && shot.position) || pipCfg.position || 'tr');
              var wp = autoPip ? 0.22 : ((shot && shot.widthPct) || pipCfg.widthPct || 0.22);
              pipBoxEl.setAttribute('data-shape', sh);
              pipBoxEl.setAttribute('data-pos', ps);
              pipBoxEl.style.width = Math.round(wp * w) + 'px';
              pipBoxEl.style.height = (sh === 'circle' ? Math.round(wp * w) : Math.round(wp * w * 1.22)) + 'px';
              pipBoxEl.style.display = 'block';
            } else {
              pipBoxEl.style.display = 'none';
            }
          }
          if (windowBoxEl) {
            if (activeMode === 'window') {
              var winW = (shot && isNum(shot.widthPct)) ? shot.widthPct : (isNum(pipCfg.widthPct) ? pipCfg.widthPct : 0.34);
              windowBoxEl.setAttribute('data-side', (shot && shot.side) || pipCfg.side || 'right');
              windowBoxEl.style.width = Math.round(winW * w) + 'px';
              windowBoxEl.style.display = 'block';
            } else {
              windowBoxEl.style.display = 'none';
            }
          }
          if (shot) {
            var wantParent = activeMode === 'split' ? talkZoneEl : activeMode === 'window' ? windowBoxEl : (pipBoxEl || talkZoneEl || rootEl);
            if (wantParent && slotEl.parentNode !== wantParent) wantParent.appendChild(slotEl);
            setPresenterMedia(shot.src || pipCfg.src);
            pipSlot.style.display = 'block';
            pipTime = presenterTimeAt(pack, shot, t);
            syncPresenter();
          } else {
            pipSlot.style.display = 'none';
            pipTime = 0;
          }
        } else {
          var p0 = pipCfg.t0 != null ? pipCfg.t0 : 0;
          var p1 = pipCfg.t1 != null ? pipCfg.t1 : pack.duration;
          var showLegacy = inWindow(t, p0, p1, pack.duration);
          var autoLegacy = !!(fullMediaOn && showLegacy);
          if (autoLegacy && pipBoxEl) {
            if (talkZoneEl) talkZoneEl.style.display = 'none';
            pipBoxEl.setAttribute('data-shape', 'circle');
            pipBoxEl.setAttribute('data-pos', 'tr');
            pipBoxEl.style.width = Math.round(0.22 * w) + 'px';
            pipBoxEl.style.height = Math.round(0.22 * w) + 'px';
            pipBoxEl.style.display = 'block';
            if (slotEl && slotEl.parentNode !== pipBoxEl) pipBoxEl.appendChild(slotEl);
          } else {
            if (talkZoneEl) talkZoneEl.style.display = 'flex';
            if (pipBoxEl) {
              var shapeL = pipCfg.shape || 'rounded';
              var posL = pipCfg.position || 'tr';
              var wpL = pipCfg.widthPct || 0.22;
              pipBoxEl.setAttribute('data-shape', shapeL);
              pipBoxEl.setAttribute('data-pos', posL);
              pipBoxEl.style.width = Math.round(wpL * w) + 'px';
              pipBoxEl.style.height = (shapeL === 'circle' ? Math.round(wpL * w) : Math.round(wpL * w * 1.22)) + 'px';
              pipBoxEl.style.display = layout === 'split' ? 'none' : 'block';
            }
            var homeL = layout === 'split' ? (talkZoneEl || rootEl) : (pipBoxEl || rootEl);
            if (slotEl && homeL && slotEl.parentNode !== homeL) homeL.appendChild(slotEl);
          }
          pipSlot.style.display = showLegacy ? 'block' : 'none';
          pipTime = Math.max(0, Math.min(t, p1) - p0);
          syncPresenter();
        }
      }
      if (pack.avoidLabelOverlap !== false) arrangeLabels();
      return t;
    }

    function waitMediaFrames() {
      var waits = [];
      mediaMounts.forEach(function (mm) {
        if (mm.el.style.display === 'none') return;
        var img = mm.img;
        if (img.complete && img.naturalWidth > 0) {
          if (img.decode) waits.push(img.decode().catch(function () {}));
          return;
        }
        waits.push(new Promise(function (resolve) {
          var done = false;
          function finish() {
            if (done) return;
            done = true;
            img.removeEventListener('load', finish);
            img.removeEventListener('error', finish);
            resolve();
          }
          img.addEventListener('load', finish);
          img.addEventListener('error', finish);
          setTimeout(finish, 8000);
        }));
      });
      return Promise.all(waits);
    }

    async function seek(t, extra) {
      render(t, extra);
      await waitMediaFrames();
      if (pipVideo) await waitPresenterFrame();
      if (pipImage) {
        if (!imageReady) imageReady = pipImage.decode();
        await imageReady;
      }
      return t;
    }

    function destroy() {
      if (pipVideo) {
        pipVideo.removeEventListener('loadedmetadata', syncPresenter);
        pipVideo.removeEventListener('seeked', syncPresenter);
      }
      rootEl.remove();
      if (hideStyleEl) hideStyleEl.remove();
      container.classList.remove('mp-root-active');
    }

    render(0);
    return {
      pack: pack,
      layout: layout,
      layoutAt: function (t) { return layoutAt(pack, t, layout); },
      duration: pack.duration,
      rootEl: rootEl,
      setPanoramaAlpha: setPanoramaAlpha,
      render: render,
      seek: seek,
      destroy: destroy,
    };
  }

  return {
    mount: mount,
    lintPack: lintPack,
    validatePack: validatePack,
    parseCaptionText: parseCaptionText,
    captionSegments: captionSegments,
    captionAt: captionAt,
    calloutsAt: calloutsAt,
    chaptersStateAt: chaptersStateAt,
    activeOverlaysAt: activeOverlaysAt,
    activeBubblesAt: activeBubblesAt,
    activeMediaAt: activeMediaAt,
    mediaFrameAt: mediaFrameAt,
    pipShotAt: pipShotAt,
    layoutAt: layoutAt,
    mediaFullAt: mediaFullAt,
    presenterTimeAt: presenterTimeAt,
    pipShotsOf: pipShotsOf,
    pipRhythmIssues: pipRhythmIssues,
    rhythmIssues: rhythmIssues,
    buildAvatarSvg: buildAvatarSvg,
    ACCENT_COLORS: ACCENT_COLORS,
    LAYOUTS: LAYOUTS,
    CALLOUT_STYLES: CALLOUT_STYLES,
    OVERLAY_KINDS: OVERLAY_KINDS,
    OVERLAY_SLOTS: OVERLAY_SLOTS,
    BUBBLE_ARCHETYPES: BUBBLE_ARCHETYPES,
    BUBBLE_MOODS: BUBBLE_MOODS,
    BUBBLE_SLOTS: BUBBLE_SLOTS,
    PIP_POSITIONS: PIP_POSITIONS,
  };
});
