/**
 * MapStagePack v2 — 工程及供应链地图视频前景包装引擎（纯确定性 t 驱动，零依赖）。
 *
 * 地图视频视觉规范：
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
  // Footage budgets, independent of whether the story follows a corridor or a supply chain.
  var GENRES = ['history', 'current', 'modern'];
  var CALLOUT_STYLES = ['headline', 'pill', 'stamp', 'timeline'];
  var OVERLAY_KINDS = ['note', 'bar-chart', 'compare', 'fact', 'quote', 'treaty', 'versus', 'chain', 'verdict', 'newspile', 'share', 'rank', 'line', 'ask', 'voices', 'graph', 'wall', 'tree'];
  var OVERLAY_SLOTS = ['tl', 'bl', 'tr', 'br', 'bottom', 'center', 'dock', 'auto'];
  var BUBBLE_ARCHETYPES = ['official', 'emperor', 'general', 'scholar', 'worker', 'farmer', 'merchant', 'narrator'];
  var BUBBLE_MOODS = ['neutral', 'happy', 'serious', 'shock', 'smug'];
  var BUBBLE_SLOTS = ['br', 'bl', 'mr', 'ml', 'tr', 'tl'];
  var PIP_POSITIONS = ['tr', 'br', 'bl', 'tl'];
  var PIP_MODES = ['split', 'pip', 'window'];
  var PIP_SIDES = ['left', 'right'];
  var PIP_SHAPES = ['rounded', 'circle'];
  var MEDIA_KINDS = ['clip', 'photo', 'doc'];
  var MEDIA_LAYOUTS = ['frame', 'full', 'backdrop', 'pip', 'inset', 'dock'];
  var MEDIA_FITS = ['cover', 'contain'];
  var MEDIA_TRANSITIONS = ['fade', 'cut'];
  var PACK_TOP_KEYS = [
    'version', 'id', 'duration', 'layout', 'genre', 'heroFlash', 'safeArea', 'splitZoomDelta', 'fullZoomDelta', 'splitRatio',
    'topic', 'hideCardsInPanorama', 'avoidLabelOverlap', 'hideStoryCards', 'banner', 'callouts',
    'captions', 'chapters', 'overlays', 'avatars', 'bubbles', 'pip', 'media', 'mediaPolicy', 'terms', 'soundscape',
  ];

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

  // Keep technical names intact across accent boundaries. Do not touch the
  // transcript used by speech alignment, search and subtitles.
  function captionGroups(cap, terms) {
    var segments = captionSegments(cap);
    var text = segments.map(function(s){return s.text;}).join('');
    var locked = new Uint8Array(text.length + 1);
    function protect(i,n) {
      if (n > 1 && n <= 18) locked.fill(1,i+1,i+n);
    }
    (terms || []).forEach(function(word){
      if (typeof word !== 'string' || word.length < 2) return;
      for (var i=text.indexOf(word);i>=0;i=text.indexOf(word,i+word.length)) protect(i,word.length);
    });
    for (var k=1;k<text.length;k++) {
      if (/[\uDC00-\uDFFF]/.test(text[k]) || /[，。、！？：；）】》」”％]/.test(text[k]) ||
          /[（【《「“]/.test(text[k-1])) locked[k]=1;
    }
    var units = /(?:\d+(?:[.,]\d+)*\s?(?:万亿|亿|万|千)?(?:美元|人民币|公里|千米|万吨|吨|个|台|架|次|秒|纳米|毫米|米|年|%|％|[a-zA-Z]+)?(?:\/(?:秒|天|年|小时|[a-zA-Z]+))?|[a-zA-Z]+(?:[-.][A-Za-z0-9]+)*)/g;
    var m;
    while ((m=units.exec(text))) protect(m.index,m[0].length);
    var groups=[],cursor=0,group=[];
    segments.forEach(function(s){
      if (s.accent) protect(cursor,s.text.length);
      var start=0;
      for (var j=0;j<s.text.length;j++) {
        if (locked[++cursor]) continue;
        group.push(Object.assign({},s,{text:s.text.slice(start,j+1)}));
        groups.push(group); group=[]; start=j+1;
      }
      if (start<s.text.length) group.push(Object.assign({},s,{text:s.text.slice(start)}));
    });
    return groups;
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
    return pack.pip.shots
      .filter(function (s) { return s && typeof s === 'object' && isNum(s.t0) && isNum(s.t1); })
      .slice()
      .sort(function (a, b) { return a.t0 - b.t0; });
  }

  function isPipDisabled(pack, pipOverride) {
    if (pipOverride === false) return true;
    if (pipOverride === true) return false;
    return !!(pack && pack.pip && pack.pip.enabled === false);
  }

  // 取 t 时刻的活跃出镜段。没有 pip.shots[] 时按旧行为（split 底区 / 悬浮小窗）合成一段。
  function pipShotAt(pack, t, pipOverride) {
    if (!pack || isPipDisabled(pack, pipOverride)) return null;
    var dur = pack.duration;
    var cfg = (pack.pip && typeof pack.pip === 'object') ? pack.pip : {};
    if (Array.isArray(cfg.shots) && cfg.shots.length) {
      var list = pipShotsOf(pack);
      for (var i = 0; i < list.length; i++) if (inWindow(t, list[i].t0, list[i].t1, dur)) return list[i];
      return null;
    }
    if (pack.layout === 'split' ? cfg.enabled === false : (pipOverride === true ? false : !cfg.enabled)) return null;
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

  // 相邻全屏素材（0 < gap <= 0.15s）自动把前镜有效尾帧延至下一镜起点，消除正间隙露底与圆窗反复变形。
  function effectiveMediaSpan(allMedia, m) {
    var t0 = m.t0, t1 = m.t1;
    if (m.layout === 'full' && Array.isArray(allMedia)) {
      var bestNext = Infinity;
      for (var i = 0; i < allMedia.length; i++) {
        var o = allMedia[i];
        if (!o || o === m || o.layout !== 'full' || !isNum(o.t0) || !isNum(o.t1)) continue;
        var gap = o.t0 - m.t1;
        if (gap > 0 && gap <= 0.15 + 1e-6 && o.t0 < bestNext) bestNext = o.t0;
      }
      if (isFinite(bestNext)) t1 = bestNext;
    }
    return [t0, t1];
  }

  // 当前时刻是否正有一条全屏实拍（layout === 'full'）在播；在播时版式强制满屏、主持人自动缩右上圆窗。
  function mediaFullAt(pack, t) {
    var media = pack && Array.isArray(pack.media) ? pack.media : [];
    var dur = pack && isNum(pack.duration) ? pack.duration : Infinity;
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      if (!m || m.layout !== 'full' || !isNum(m.t0) || !isNum(m.t1)) continue;
      var sp = effectiveMediaSpan(media, m);
      if (inWindow(t, sp[0], sp[1], dur)) return m;
    }
    return null;
  }

  // 当前时刻是否正有一条底部 38% 停靠（dock）实拍或重型版式组件在播；
  // 停靠时地图必须继续锁定在上 62%（保持 split 视口零跳动），主持人自动平滑升为右上圆窗！
  function dockIntervalsOf(pack) {
    var dur = pack && isNum(pack.duration) ? pack.duration : Infinity;
    var raw = [];
    var media = pack && Array.isArray(pack.media) ? pack.media : [];
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      if (m && m.layout === 'dock' && isNum(m.t0) && isNum(m.t1) && m.t1 > m.t0) raw.push([m.t0, m.t1]);
    }
    var ovs = pack && Array.isArray(pack.overlays) ? pack.overlays : [];
    for (var j = 0; j < ovs.length; j++) {
      var ov = ovs[j];
      if (ov && ov.slot === 'dock' && isNum(ov.t0) && isNum(ov.t1) && ov.t1 > ov.t0) raw.push([ov.t0, ov.t1]);
    }
    if (!raw.length) return [];
    raw.sort(function (a, b) { return a[0] - b[0]; });
    // 桥接相邻 < 1.2s 的短缝（防止连续 dock 素材/卡片切换瞬间主持人闪回底部又弹回圆窗），片尾距结束 < 1.0s 顺延到底
    var merged = [[raw[0][0], raw[0][1]]];
    for (var k = 1; k < raw.length; k++) {
      var last = merged[merged.length - 1];
      if (raw[k][0] <= last[1] + 1.2) {
        if (raw[k][1] > last[1]) last[1] = raw[k][1];
      } else {
        merged.push([raw[k][0], raw[k][1]]);
      }
    }
    if (isFinite(dur) && merged[merged.length - 1][1] >= dur - 1.0) merged[merged.length - 1][1] = dur;
    return merged;
  }

  function dockActiveAt(pack, t) {
    var dur = pack && isNum(pack.duration) ? pack.duration : Infinity;
    var ivs = dockIntervalsOf(pack);
    for (var i = 0; i < ivs.length; i++) {
      if (inWindow(t, ivs[i][0], ivs[i][1], dur)) return { t0: ivs[i][0], t1: ivs[i][1] };
    }
    return null;
  }

  // 2档自适应空区求解器：在地图安全区内，避开 [m.t0, m.t1] 内所有正在变化/活跃的元素
  //（geoNotes 含引出线与锚点、actors 含排队与角标、活跃 routes、非罗盘 markers、beats.active 地名、flows/territoryFx、callouts、PiP），
  // 用精确最大空矩形扫描求出最大可放区域，并按素材比例自适应撑满该空区（零遮挡、全程稳态不抖动）。
  function computeInsetRect(m, story, pack, opts) {
    opts = opts || {};
    var MS = opts.MS || (typeof window !== 'undefined' && window.MapStage) || null;
    if (!m || !story || !MS || typeof MS.cameraAt !== 'function' || typeof MS.projectGround !== 'function') return null;
    var shots = Array.isArray(story.shots) ? story.shots : [];
    if (!shots.length) return null;

    var W = isNum(opts.width) && opts.width > 0 ? opts.width : 720;
    var H = isNum(opts.height) && opts.height > 0 ? opts.height : 1280;
    var u = H > W ? Math.min(W, H) / 1080 : W / 1920;
    var sc = Math.max(0.45, Math.min(1.5, W / 1080));
    var t0 = isNum(m.t0) ? m.t0 : 0;
    var t1 = isNum(m.t1) ? m.t1 : t0;
    var tMid = (t0 + t1) * 0.5;
    var base = baseLayoutOf(pack, opts.layout);
    var effLayout = layoutAt(pack, tMid, base, opts.pip);
    var sr = isNum(opts.splitRatio) ? opts.splitRatio : splitRatioOf(pack, W, H);
    var mapH = effLayout === 'split' ? Math.round(H * sr) : H;

    var padX = Math.round(18 * u);
    var topSafe = Math.round(104 * u);
    var botSafe = Math.round((effLayout === 'split' ? 84 : 170) * u);
    var S = { x0: padX, y0: topSafe, x1: W - padX, y1: mapH - botSafe };
    if (S.x1 - S.x0 < 80 || S.y1 - S.y0 < 60) return null;

    var zdBase = isNum(opts.zoomDelta)
      ? opts.zoomDelta
      : (pack && isNum(pack.splitZoomDelta) ? pack.splitZoomDelta : -0.45);
    if (effLayout === 'full' && !isNum(opts.zoomDelta)) {
      if (pack && isNum(pack.fullZoomDelta)) zdBase = pack.fullZoomDelta;
      else if (H <= W) zdBase = 0;
    }
    var gap = Math.round(24 * u);
    var obs = [];
    function addObs(x0, y0, x1, y1, extraGap) {
      var g = isNum(extraGap) ? extraGap : gap;
      var cx0 = Math.max(S.x0, Math.min(S.x1, x0 - g));
      var cy0 = Math.max(S.y0, Math.min(S.y1, y0 - g));
      var cx1 = Math.max(S.x0, Math.min(S.x1, x1 + g));
      var cy1 = Math.max(S.y0, Math.min(S.y1, y1 + g));
      if (cx1 - cx0 >= 2 && cy1 - cy0 >= 2) obs.push([cx0, cy0, cx1, cy1]);
    }

    var callouts = pack && Array.isArray(pack.callouts) ? pack.callouts : [];
    for (var ci = 0; ci < callouts.length; ci++) {
      var co = callouts[ci];
      if (co && isNum(co.t0) && isNum(co.t1) && co.t1 > t0 && co.t0 < t1) {
        addObs(S.x0, S.y0, S.x1, Math.round(218 * u), Math.round(8 * u));
        break;
      }
    }
    var sites = Array.isArray(story.sites) ? story.sites : [];
    var beats = Array.isArray(story.beats) ? story.beats.slice().sort(function (a, b) { return a.t - b.t; }) : [];
    var routes = Array.isArray(story.routes) ? story.routes : [];
    var routesById = {};
    for (var ri = 0; ri < routes.length; ri++) {
      if (routes[ri] && routes[ri].id) routesById[routes[ri].id] = routes[ri];
    }
    var actors = Array.isArray(story.actors) ? story.actors : [];
    var markers = Array.isArray(story.markers) ? story.markers : [];
    var geoNotes = Array.isArray(story.geoNotes) ? story.geoNotes : [];
    var flows = Array.isArray(story.flows) ? story.flows : [];
    var tfx = Array.isArray(story.territoryFx) ? story.territoryFx : [];

    function activeSiteIdsAt(t) {
      var act = [];
      for (var i = 0; i < beats.length; i++) {
        if (beats[i].t <= t + 1e-6) act = beats[i].active || [];
      }
      return act;
    }

    function sampleRoutePoint(coords, frac) {
      if (!Array.isArray(coords) || !coords.length) return null;
      if (coords.length === 1) return coords[0];
      var f = Math.max(0, Math.min(1, frac));
      var lens = [0], total = 0;
      for (var i = 1; i < coords.length; i++) {
        var dx = coords[i][0] - coords[i - 1][0], dy = coords[i][1] - coords[i - 1][1];
        total += Math.hypot(dx, dy);
        lens.push(total);
      }
      if (total <= 1e-9) return coords[0];
      var target = f * total;
      for (var j = 1; j < lens.length; j++) {
        if (lens[j] >= target) {
          var seg = lens[j] - lens[j - 1];
          var k = seg > 1e-9 ? (target - lens[j - 1]) / seg : 0;
          return [
            coords[j - 1][0] + (coords[j][0] - coords[j - 1][0]) * k,
            coords[j - 1][1] + (coords[j][1] - coords[j - 1][1]) * k,
          ];
        }
      }
      return coords[coords.length - 1];
    }

    if (MS.directedShots) shots = MS.directedShots(story, { w: W, h: mapH });
    var sitesById = {};
    sites.forEach(function (s) { sitesById[s.id] = s; });
    var paths = {};
    routes.forEach(function (r) {
      paths[r.id] = MS.routeGeometry ? MS.routeGeometry(r, sitesById) : r.coords;
    });
    // Cover segments as well as vertices, including long flights with just two endpoints.
    function protectPath(coords, radius) {
      var prev = null;
      (coords || []).forEach(function (ll) {
        var p = proj(ll);
        if (p) {
          var a = prev || p;
          var count = Math.min(96, Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.y - a.y) / (56 * sc))));
          for (var j = 0; j < count; j++) {
            var x0 = a.x + (p.x - a.x) * j / count, y0 = a.y + (p.y - a.y) * j / count;
            var x1 = a.x + (p.x - a.x) * (j + 1) / count, y1 = a.y + (p.y - a.y) * (j + 1) / count;
            addObs(Math.min(x0,x1)-radius, Math.min(y0,y1)-radius, Math.max(x0,x1)+radius, Math.max(y0,y1)+radius);
          }
        }
        prev = p;
      });
    }
    var SAMPLES = Math.max(7, Math.min(41, Math.ceil((t1 - t0) * 4) + 1));
    var eps = Math.min(0.05, Math.max(0.001, (t1 - t0) * 0.02));
    var sampT0 = t1 > t0 + eps * 2 ? t0 + eps : tMid;
    var sampT1 = t1 > t0 + eps * 2 ? t1 - eps : tMid;
    // 整个时间窗内必须处于同一版式（不能跨越 split/full 尺寸跳变）
    for (var lc = 0; lc < 5; lc++) {
      var lt = sampT0 + (sampT1 - sampT0) * (lc / 4);
      if (layoutAt(pack, lt, base, opts.pip) !== effLayout) return null;
    }
    // 剔除退场淡出尾段（最后 0.24s）与仅落在末尾 ≤0.65s 的下一镜头飞入甩尾，避免短暂划过误杀整片大空区
    if (t1 - t0 >= 1.6) {
      sampT1 = Math.max(sampT0 + 0.5, t1 - 0.24);
      for (var shi = 0; shi < shots.length; shi++) {
        var sh = shots[shi];
        if (!sh || sh.cut || !isNum(sh.t) || !isNum(sh.move) || sh.move <= 0) continue;
        var mStart = sh.t - sh.move;
        if (mStart > sampT0 + (t1 - t0) * 0.65 && mStart < sampT1 && (t1 - mStart) <= 0.65) {
          sampT1 = Math.max(sampT0 + 0.5, mStart);
        }
      }
    }
    var camDrift = story.cameraDrift === false ? 0
      : (isNum(story.cameraDrift) ? story.cameraDrift : (story.look && story.look.basemap === 'editorial' ? 0.044 : 0));
    var camOpts = { drift: camDrift, duration: isNum(story.duration) ? story.duration : null };
    for (var si = 0; si < SAMPLES; si++) {
      var t = SAMPLES === 1 ? tMid : (sampT0 + (sampT1 - sampT0) * (si / (SAMPLES - 1)));
      if (layoutAt(pack, t, base, opts.pip) !== effLayout) return null;
      var presenter = presenterSpecAt(pack, t, { width: W, height: H, baseLayout: base,
        pipOverride: opts.pip, safePx: H * ((pack && pack.safeArea && pack.safeArea.bottomPct) || 0) });
      if (presenter && presenter.mode !== 'split') {
        addObs(presenter.left, presenter.top, presenter.left + presenter.width, presenter.top + presenter.height);
      }
      var rawCam = MS.cameraAt(shots, t, camOpts);
      if (!rawCam) continue;
      var z = clamp01((rawCam.zoom - 6.5) / 2);
      var zdScale = 1 - z * z * (3 - 2 * z);
      var cam = { center: rawCam.center, zoom: rawCam.zoom + zdBase * zdScale, pitch: rawCam.pitch, bearing: rawCam.bearing };
      var proj = function (ll) {
        if (!Array.isArray(ll) || ll.length < 2) return null;
        var pt = MS.projectGround(ll, cam, W, mapH);
        return (pt && isNum(pt.x) && isNum(pt.y)) ? pt : null;
      };

      if (MS.uprightBox) (story.biomes || []).forEach(function (bm) {
        if (!bm.upright || t < bm.t0 || t > bm.t1) return;
        bm.items.forEach(function (it) {
          if (it.kind !== 'sprite' || it.flat) return;
          var box = MS.uprightBox(bm, it, proj(it.lngLat), cam, W, mapH);
          if (box && box.alpha > 0.05) addObs(box.x, box.y, box.x+box.w, box.y+box.h);
        });
      });
      var actIds = activeSiteIdsAt(t);
      for (var k = 0; k < sites.length; k++) {
        var s = sites[k];
        if (!s || actIds.indexOf(s.id) < 0) continue;
        var sp = proj(s.lngLat);
        if (sp) addObs(sp.x - 62 * sc, sp.y - 34 * sc, sp.x + 62 * sc, sp.y + 34 * sc);
      }

      var noteRects=[];
      for (var gi = 0; gi < geoNotes.length; gi++) {
        var gn = geoNotes[gi];
        if (!gn || t < gn.t0 - 1e-6 || t > gn.t1 + 1e-6) continue;
        var gp = proj(gn.anchor);
        if (!gp) continue;
        addObs(gp.x - 22 * sc, gp.y - 22 * sc, gp.x + 22 * sc, gp.y + 22 * sc);
        var off = Array.isArray(gn.offset) ? gn.offset : [120, -90];
        var noteW = gn.type === 'tag' ? Math.max(120, String(gn.text || gn.value || '').length * 23 + 32)
          : Math.max(260, String(gn.sub || '').length * 24, String(gn.value || '').length * 34 + String(gn.unit || '').length * 29);
        var bx = Math.max(16 * sc, Math.min(W - (noteW + 16) * sc, gp.x + off[0] * sc));
        var by = Math.max(88 * sc, Math.min(mapH - 210 * sc, gp.y + off[1] * sc));
        var noteH=gn.type==='tag'?50:(gn.type==='gauge'?272:132);
        if (gn.near && MS.nearNote) {
          var nr=MS.nearNote(gp,W,mapH,sc,noteW*sc,noteH*sc,noteRects);
          bx=nr.x; by=nr.y;
          addObs(bx-10*sc,by-10*sc,bx+nr.w+10*sc,by+nr.h+10*sc);
        }
        noteRects.push({x:bx,y:by,w:noteW*sc,h:noteH*sc});
        if (gn.type === 'gauge') {
          var kw = Math.max(152, String(gn.kicker || '').length * 25 + 16) * sc;
          addObs(bx - 6 * sc, by - 6 * sc, bx + kw, by + 272 * sc);
        } else if (gn.type === 'tag') {
          var tw = Math.max(120, String(gn.text || gn.value || '').length * 23 + 32) * sc;
          addObs(bx - 6 * sc, by - 6 * sc, bx + tw, by + 48 * sc);
        } else {
          addObs(bx - 6 * sc, by - 6 * sc, bx + noteW * sc, by + 132 * sc);
        }
        if (gn.leader !== false) {
          var lx1 = bx, ly1 = by + 26 * sc;
          for (var li = 1; li <= 5; li++) {
            var lf = li / 6;
            var lx = gp.x + (lx1 - gp.x) * lf, ly = gp.y + (ly1 - gp.y) * lf;
            addObs(lx - 10 * sc, ly - 10 * sc, lx + 10 * sc, ly + 10 * sc, Math.round(14 * u));
          }
        }
      }

      for (var ai = 0; ai < actors.length; ai++) {
        var ac = actors[ai];
        if (!ac || t < ac.t0 - 1e-6 || t > ac.t1 + 1e-6) continue;
        var acCoords = ac.coords && MS.routeGeometry ? MS.routeGeometry({coords:ac.coords,curve:'none'},sitesById) : ac.coords || paths[ac.route];
        if (!Array.isArray(acCoords) || !acCoords.length) continue;
        var mot = ac.motion || {};
        var aRad = Math.max(36, (ac.size || 68) * 0.6) * sc;
        var cnt = mot.mode === 'queue' ? mot.count || 6 : 1;
        for (var qi = 0; qi < cnt; qi++) {
          var state = MS.actorAt ? MS.actorAt(ac, routesById[ac.route], t, qi)
            : { visible: true, frac: clamp01((t - ac.t0) / (ac.t1 - ac.t0)) };
          if (!state.visible && mot.mode === 'queue') continue;
          var ap = proj(MS.sliceRoute ? MS.sliceRoute(acCoords, state.frac).head : sampleRoutePoint(acCoords, state.frac));
          if (!ap) continue;
          addObs(ap.x - aRad, ap.y - aRad, ap.x + aRad, ap.y + aRad);
          if (qi === 0 && ac.badge && (!isNum(ac.badge.at) || t >= ac.badge.at)) {
            var half = Math.max(75, 12 + String(ac.badge.text || '').length * 10) * sc;
            addObs(ap.x - half, ap.y - aRad - 36 * sc, ap.x + half, ap.y);
          }
        }
      }

      for (var rj = 0; rj < routes.length; rj++) {
        var rt = routes[rj];
        if (!rt || rt.decorative || rt.opacity === 0 || rt.color === 'transparent') continue;
        var win = MS.routeWindow ? MS.routeWindow(rt, story.duration) : rt.draw;
        if (!win || t < win[0] || t >= win[1]) continue;
        if (rt.draw && t >= rt.draw[1] && !rt.protect && rt.contextOpacity <= 0.35) continue;
        protectPath(paths[rt.id], 12 * sc);
      }

      for (var mi = 0; mi < markers.length; mi++) {
        var mk = markers[mi];
        if (!mk || mk.icon === 'compass_rose') continue;
        var mt0 = isNum(mk.t0) ? mk.t0 : 0, mt1 = isNum(mk.t1) ? mk.t1 : (story.duration || 60);
        if (t < mt0 - 1e-6 || t > mt1 + 1e-6) continue;
        var mp = Array.isArray(mk.lngLat) ? proj(mk.lngLat) : null;
        if (mk.route && paths[mk.route] && paths[mk.route].length && MS.sliceRoute) {
          var elapsed = MS.trafficAt ? MS.trafficAt(routesById[mk.route], mt0, t).elapsed : t - mt0;
          mp = proj(MS.sliceRoute(paths[mk.route], clamp01(elapsed / Math.max(.001, mt1 - mt0))).head);
        }
        var radius = Math.max(36, (mk.size || 0) * .6) * sc;
        if (mp) addObs(mp.x - radius, mp.y - radius, mp.x + radius, mp.y + radius);
      }

      for (var fi = 0; fi < flows.length; fi++) {
        var fl = flows[fi];
        if (!fl || t < fl.t0 - 1e-6 || t > fl.t1 + 1e-6) continue;
        protectPath(fl.coords || paths[fl.route], 15 * sc);
      }
      for (var ti = 0; ti < tfx.length; ti++) {
        var fx = tfx[ti];
        if (!fx || t < fx.t0 - 1e-6 || t > fx.t1 + 1e-6) continue;
        if (Array.isArray(fx.center)) {
          var fxP = proj(fx.center);
          if (fxP) addObs(fxP.x - 80 * sc, fxP.y - 80 * sc, fxP.x + 80 * sc, fxP.y + 80 * sc);
        }
      }
    }

    // Rasterise conservatively on a bounded grid. Thousands of samples must not
    // turn into a cubic scan over every distinct projected screen coordinate.
    var cell = Math.max(3, Math.ceil(W / 128));
    var nx = Math.ceil((S.x1 - S.x0) / cell), ny = Math.ceil((S.y1 - S.y0) / cell);
    var Xs = [], Ys = [], pref = [];
    for (var x = 0; x <= nx; x++) Xs.push(Math.min(S.x1, S.x0 + x * cell));
    for (var y = 0; y <= ny; y++) {
      Ys.push(Math.min(S.y1, S.y0 + y * cell));
      pref.push(new Int32Array(nx + 1));
    }
    obs.forEach(function (b) {
      var x0 = Math.floor((b[0] - S.x0) / cell), x1 = Math.ceil((b[2] - S.x0) / cell);
      for (var y = Math.floor((b[1] - S.y0) / cell); y < Math.ceil((b[3] - S.y0) / cell); y++)
        pref[y+1].fill(1, x0+1, x1+1);
    });
    for (var y = 0; y < ny; y++) for (var x = 0; x < nx; x++)
      pref[y+1][x+1] += pref[y][x+1] + pref[y+1][x] - pref[y][x];

    var baseAr = isNum(m.aspect) && m.aspect > 0 ? m.aspect : (m.kind === 'clip' ? 16 / 9 : 4 / 3);
    var arMin = isNum(m.arMin) && m.arMin > 0 ? m.arMin : (m.fit === 'contain' ? baseAr : (m.kind === 'clip' ? 1.50 : 1.20));
    var arMax = isNum(m.arMax) && m.arMax > 0 ? m.arMax : (m.fit === 'contain' ? baseAr : (m.kind === 'clip' ? 1.85 : 1.48));
    var minW = W * (isNum(m.minWidthPct) ? m.minWidthPct : 0.34);
    var maxW = (S.x1 - S.x0) * (isNum(m.maxWidthPct) ? m.maxWidthPct : 0.94);
    if (isNum(m.widthPct)) maxW = Math.min(maxW, W * Math.max(0.28, Math.min(0.96, m.widthPct)));
    var prefPos = (m.pos && m.pos !== 'auto') ? String(m.pos) : null;
    var wantTop = prefPos === 'top' || prefPos === 'tl' || prefPos === 'tr';
    var wantBot = prefPos === 'bottom' || prefPos === 'bl' || prefPos === 'br';
    var wantLeft = prefPos === 'left' || prefPos === 'tl' || prefPos === 'bl';
    var wantRight = prefPos === 'right' || prefPos === 'tr' || prefPos === 'br';
    var edgeTol = Math.round(24 * u);

    function fitInside(rx0, ry0, rx1, ry1) {
      var rw = rx1 - rx0, rh = ry1 - ry0;
      if (rw < minW || rh < 40) return null;
      var candW = Math.min(rw, maxW);
      var candH = candW / baseAr;
      if (candH > rh) {
        candH = rh;
        candW = Math.min(rw, maxW, candH * arMax);
        if (candW < candH * arMin) candH = candW / arMin;
      } else {
        candH = Math.min(rh, candW / arMin);
      }
      if (candW < minW || candH < 40) return null;
      var area = candW * candH;
      var bonus = 1.0;
      var fullSpanX = rx0 <= S.x0 + edgeTol && rx1 >= S.x1 - edgeTol;
      if (prefPos) {
        var matchX = (wantLeft && rx0 <= S.x0 + edgeTol) ||
                     (wantRight && rx1 >= S.x1 - edgeTol) ||
                     (prefPos === 'top' || prefPos === 'bottom');
        var matchY = (wantTop && ry0 <= S.y0 + edgeTol) ||
                     (wantBot && ry1 >= S.y1 - edgeTol) ||
                     (prefPos === 'left' || prefPos === 'right');
        if (matchX && matchY) bonus = 1.35;
        else if (matchX || matchY) bonus = 1.08;
      } else {
        // 自动方位：下半大空区紧邻字幕与主持人视线更稳，通宽横带对称居中更舒展
        if (ry1 >= S.y1 - edgeTol) bonus *= 1.14;
      }
      if (fullSpanX && !wantLeft && !wantRight) bonus *= 1.06;
      return { rx0: rx0, ry0: ry0, rx1: rx1, ry1: ry1, w: candW, h: candH, area: area, score: area * bonus };
    }

    var best = null;
    for (var y0i = 0; y0i < ny; y0i++) {
      for (var y1i = y0i + 1; y1i <= ny; y1i++) {
        var runStart = -1;
        for (var xi = 0; xi <= nx; xi++) {
          var colFree = xi < nx && (pref[y1i][xi + 1] - pref[y0i][xi + 1] - pref[y1i][xi] + pref[y0i][xi] === 0);
          if (colFree && runStart < 0) runStart = xi;
          if ((!colFree || xi === nx) && runStart >= 0) {
            var cand = fitInside(Xs[runStart], Ys[y0i], Xs[xi], Ys[y1i]);
            if (cand && (!best || cand.score > best.score)) best = cand;
            runStart = -1;
          }
        }
      }
    }
    if (!best) return null;

    var fx, fy;
    if (wantTop && best.ry0 <= S.y0 + edgeTol) fy = best.ry0;
    else if (wantBot && best.ry1 >= S.y1 - edgeTol) fy = best.ry1 - best.h;
    else if (best.ry1 >= S.y1 - edgeTol) fy = best.ry1 - best.h;
    else if (best.ry0 <= S.y0 + edgeTol) fy = best.ry0;
    else fy = best.ry0 + (best.ry1 - best.ry0 - best.h) * 0.5;

    if (wantLeft) fx = best.rx0;
    else if (wantRight) fx = best.rx1 - best.w;
    else if (best.w >= (S.x1 - S.x0) * 0.58 || (best.rx1 - best.rx0) >= (S.x1 - S.x0) * 0.72) fx = best.rx0 + (best.rx1 - best.rx0 - best.w) * 0.5;
    else if (best.rx0 - S.x0 <= S.x1 - best.rx1) fx = best.rx0;
    else fx = best.rx1 - best.w;

    return {
      x: Math.round(fx),
      y: Math.round(fy),
      w: Math.round(best.w),
      h: Math.round(best.h),
      widthPct: +(best.w / W).toFixed(4),
      heightPct: +(best.h / mapH).toFixed(4),
      region: { x0: Math.round(best.rx0), y0: Math.round(best.ry0), x1: Math.round(best.rx1), y1: Math.round(best.ry1) },
      obstacles: obs.length,
    };
  }

  // 版式组件（overlays[]）自适应空区求解器：与实拍 layout="inset" 同源，
  // 地图存在充裕无遮挡空区时放地图空区（保留底部主持人），放不下才自动回落底部 dock。
  function overlayAspectOf(ov) {
    var k = ov && ov.kind;
    if (k === 'verdict' || k === 'fact' || k === 'ask' || k === 'quote' || k === 'note') return 2.8;
    if (k === 'chain' || k === 'wall' || k === 'versus' || k === 'compare' || k === 'treaty') return 2.3;
    return 1.85;
  }

  function resolveOverlayLayout(ov, story, pack, opts) {
    if (!ov || !story) return { mode: 'dock', rect: null };
    opts = opts || {};
    var packNoThisDock = pack ? Object.assign({}, pack, {
      overlays: (pack.overlays || []).filter(function (x) {
        return x !== ov && (!x || !ov.id || x.id !== ov.id);
      }),
    }) : pack;
    var minW = isNum(ov.minWidthPct) ? ov.minWidthPct : 0.48;
    var maxW = isNum(ov.maxWidthPct) ? ov.maxWidthPct : 0.94;
    var rect = computeInsetRect({
      t0: ov.t0,
      t1: ov.t1,
      pos: ov.pos || 'bottom',
      aspect: overlayAspectOf(ov),
      arMin: 1.45,
      arMax: 4.2,
      minWidthPct: minW,
      maxWidthPct: maxW,
    }, story, packNoThisDock, opts);
    if (rect && rect.widthPct >= minW && rect.heightPct >= 0.16) {
      return { mode: 'inset', rect: rect };
    }
    return { mode: 'dock', rect: null };
  }

  // 双向自适应底栏幕布求解器（通用）：
  // 主持人时段永远稳守基础 splitRatio（绝不伸缩挤人）；仅当底部显示 dock 实拍或 dock 图表时：
  // - 若 [item.t0, item.t1] 全时段地图下方存在空白，底栏幕布 + 字幕平滑上扩至 maxActiveY + 留白（封顶 46% 地图 / 54% 底栏），吃掉空白并放大高潮实拍/图表；
  // - 若地图下方画满且底栏为紧凑图表/显式 compactDock，底栏可平滑下退至最多 72% 地图 / 28% 底栏，把多余黑底还给地图。
  function computeDockTop(item, story, pack, opts) {
    opts = opts || {};
    var MS = opts.MS || (typeof window !== 'undefined' && window.MapStage) || null;
    var W = isNum(opts.width) && opts.width > 0 ? opts.width : 720;
    var H = isNum(opts.height) && opts.height > 0 ? opts.height : 1280;
    var sr = isNum(opts.splitRatio) ? opts.splitRatio : splitRatioOf(pack, W, H);
    var defaultTop = Math.round(H * sr);
    var fixedRes = {
      topPx: defaultTop,
      topRatio: +sr.toFixed(4),
      dockHeightRatio: +(1 - sr).toFixed(4),
      maxActiveY: defaultTop,
      direction: 'fixed',
    };
    if (!item || item.adaptiveDock === false || !story || !MS ||
        typeof MS.cameraAt !== 'function' || typeof MS.projectGround !== 'function') {
      return fixedRes;
    }
    var shots = Array.isArray(story.shots) ? story.shots : [];
    if (!shots.length) return fixedRes;

    var u = H > W ? Math.min(W, H) / 1080 : W / 1920;
    var sc = Math.max(0.45, Math.min(1.5, W / 1080));
    var mapH = defaultTop;
    var t0 = isNum(item.t0) ? item.t0 : 0;
    var t1 = isNum(item.t1) ? item.t1 : t0;
    var zdBase = isNum(opts.zoomDelta)
      ? opts.zoomDelta
      : (pack && isNum(pack.splitZoomDelta) ? pack.splitZoomDelta : -0.45);
    if (MS.directedShots) shots = MS.directedShots(story, { w: W, h: mapH });

    var sites = Array.isArray(story.sites) ? story.sites : [];
    var sitesById = {};
    sites.forEach(function (s) { if (s && s.id) sitesById[s.id] = s; });
    var routes = Array.isArray(story.routes) ? story.routes : [];
    var routesById = {};
    var paths = {};
    routes.forEach(function (r) {
      if (!r) return;
      if (r.id) routesById[r.id] = r;
      paths[r.id] = MS.routeGeometry ? MS.routeGeometry(r, sitesById) : r.coords;
    });
    var beats = Array.isArray(story.beats) ? story.beats.slice().sort(function (a, b) { return a.t - b.t; }) : [];
    var actors = Array.isArray(story.actors) ? story.actors : [];
    var markers = Array.isArray(story.markers) ? story.markers : [];
    var geoNotes = Array.isArray(story.geoNotes) ? story.geoNotes : [];
    var flows = Array.isArray(story.flows) ? story.flows : [];
    var tfx = Array.isArray(story.territoryFx) ? story.territoryFx : [];

    function visibleSiteIdsAt(t) {
      if (!beats.length) return null;
      var active = [], context = [];
      for (var i = 0; i < beats.length; i++) {
        if (beats[i].t <= t + 1e-6) {
          active = beats[i].active || [];
          context = beats[i].context || [];
        }
      }
      var set = Object.create(null);
      active.forEach(function (id) { set[id] = true; });
      context.forEach(function (id) { set[id] = true; });
      return set;
    }

    var eps = Math.min(0.05, Math.max(0.001, (t1 - t0) * 0.02));
    var sStart = t0 + eps, sEnd = Math.max(sStart, t1 - eps);
    var SAMPLES = Math.max(7, Math.min(33, Math.ceil((t1 - t0) * 3) + 1));
    var maxY = 0;

    for (var si = 0; si < SAMPLES; si++) {
      var t = SAMPLES === 1 ? (t0 + t1) * 0.5 : (sStart + (sEnd - sStart) * (si / (SAMPLES - 1)));
      var rawCam = MS.cameraAt(shots, t);
      if (!rawCam) continue;
      var z = clamp01((rawCam.zoom - 6.5) / 2);
      var zdScale = 1 - z * z * (3 - 2 * z);
      var cam = { center: rawCam.center, zoom: rawCam.zoom + zdBase * zdScale, pitch: rawCam.pitch, bearing: rawCam.bearing };
      var proj = function (ll) { return MS.projectGround(ll, cam, W, mapH); };

      function bump(yVal) {
        if (isNum(yVal) && yVal > maxY && yVal <= H * 0.85) maxY = yVal;
      }

      var visSet = visibleSiteIdsAt(t);
      for (var sj = 0; sj < sites.length; sj++) {
        var st = sites[sj];
        if (!st || !Array.isArray(st.lngLat)) continue;
        if (visSet && !visSet[st.id]) continue;
        var sp = proj(st.lngLat);
        if (!sp || sp.x < -30 || sp.x > W + 30 || sp.y < 0) continue;
        var side = (st.label && st.label.side) || 'right';
        var extraY = side === 'bottom' ? 44 * sc : (side === 'top' ? 14 * sc : 24 * sc);
        bump(sp.y + extraY);
      }

      if (MS.uprightBox) {
        (story.biomes || []).forEach(function (bm) {
          if (!bm || !bm.upright || t < bm.t0 || t > bm.t1) return;
          (bm.items || []).forEach(function (it) {
            if (!it || it.kind !== 'sprite' || it.flat) return;
            var box = MS.uprightBox(bm, it, proj(it.lngLat), cam, W, mapH);
            if (box && box.alpha > 0.05) bump(box.y + box.h);
          });
        });
      }

      for (var gi = 0; gi < geoNotes.length; gi++) {
        var gn = geoNotes[gi];
        if (!gn || t < gn.t0 - 1e-6 || t > gn.t1 + 1e-6 || !Array.isArray(gn.anchor)) continue;
        var gp = proj(gn.anchor);
        if (!gp) continue;
        var off = Array.isArray(gn.offset) ? gn.offset : [0, 0];
        var by = gp.y + off[1] * sc;
        var gh = gn.type === 'tag' ? 50 * sc : (gn.type === 'gauge' ? 248 * sc : 134 * sc);
        if(gn.near && MS.nearNote) {
          var nw=Math.max(260,String(gn.sub||gn.text||'').length*24+32)*sc;
          by=MS.nearNote(gp,W,mapH,sc,nw,gh).y;
        }
        bump(gp.y + 12 * sc);
        bump(by + gh);
      }

      for (var ai = 0; ai < actors.length; ai++) {
        var ac = actors[ai];
        if (!ac || t < ac.t0 - 1e-6 || t > ac.t1 + 1e-6) continue;
        var acCoords = ac.coords && MS.routeGeometry ? MS.routeGeometry({ coords: ac.coords, curve: 'none' }, sitesById) : (ac.coords || paths[ac.route]);
        if (!acCoords || !acCoords.length) continue;
        var mot = ac.motion || {};
        var aRad = Math.max(36, (ac.size || 60) * 0.56) * sc;
        var cnt = mot.mode === 'queue' ? Math.max(1, mot.count || 5) : 1;
        for (var qi = 0; qi < cnt; qi++) {
          var state = MS.actorAt ? MS.actorAt(ac, routesById[ac.route], t, qi)
            : { visible: true, frac: clamp01((t - ac.t0) / Math.max(0.01, ac.t1 - ac.t0)) };
          if (!state.visible && mot.mode === 'queue') continue;
          var ap = proj(MS.sliceRoute ? MS.sliceRoute(acCoords, state.frac).head : acCoords[0]);
          if (ap && ap.x >= -30 && ap.x <= W + 30) bump(ap.y + aRad);
        }
      }

      for (var rj = 0; rj < routes.length; rj++) {
        var rt = routes[rj];
        if (!rt || rt.decorative || rt.opacity === 0 || rt.color === 'transparent') continue;
        var win = MS.routeWindow ? MS.routeWindow(rt, story.duration) : rt.draw;
        if (!win || t < win[0] || t >= win[1]) continue;
        if (rt.draw && t >= rt.draw[1] && !rt.protect && rt.contextOpacity <= 0.35) continue;
        var rpts = paths[rt.id] || [];
        for (var pi = 0; pi < rpts.length; pi++) {
          var rp = proj(rpts[pi]);
          if (rp && rp.x >= 0 && rp.x <= W) bump(rp.y + 14 * sc);
        }
      }

      for (var mi = 0; mi < markers.length; mi++) {
        var mk = markers[mi];
        if (!mk || mk.icon === 'compass_rose') continue;
        var mt0 = isNum(mk.t0) ? mk.t0 : 0, mt1 = isNum(mk.t1) ? mk.t1 : (story.duration || 60);
        if (t < mt0 - 1e-6 || t > mt1 + 1e-6) continue;
        var mp = Array.isArray(mk.lngLat) ? proj(mk.lngLat) : null;
        var mRad = Math.max(32, (mk.size || 0) * 0.56) * sc;
        if (mp && mp.x >= -20 && mp.x <= W + 20) bump(mp.y + mRad);
      }

      for (var fi = 0; fi < flows.length; fi++) {
        var fl = flows[fi];
        if (!fl || t < fl.t0 - 1e-6 || t > fl.t1 + 1e-6) continue;
        var fpts = fl.coords || paths[fl.route] || [];
        for (var fpi = 0; fpi < fpts.length; fpi++) {
          var fp = proj(fpts[fpi]);
          if (fp && fp.x >= 0 && fp.x <= W) bump(fp.y + 14 * sc);
        }
      }

      for (var ti = 0; ti < tfx.length; ti++) {
        var fx = tfx[ti];
        if (!fx || t < fx.t0 - 1e-6 || t > fx.t1 + 1e-6 || !Array.isArray(fx.center)) continue;
        var fxP = proj(fx.center);
        if (fxP) bump(fxP.y + 72 * sc);
      }
    }

    // 骑在分界线上的双色字幕上沿约占 62u + 36u 呼吸留白 = 98u
    var captionClear = Math.round(98 * u);
    var minTopRatio = isNum(item.minMapRatio) ? Math.max(0.42, Math.min(sr, item.minMapRatio)) : 0.46;
    var maxTopRatio = isNum(item.maxMapRatio) ? Math.max(sr, Math.min(0.74, item.maxMapRatio)) : 0.72;
    var minTopPx = Math.round(H * minTopRatio);
    var maxTopPx = Math.round(H * maxTopRatio);
    var needTop = maxY > 0 ? Math.round(maxY + captionClear) : defaultTop;
    var targetTop = defaultTop;

    var compactKinds = ['verdict', 'fact', 'quote', 'note', 'ask', 'chain', 'treaty'];
    var allowDown = item.compactDock === true || isNum(item.dockHeightPct) ||
      (item.slot === 'dock' && compactKinds.indexOf(item.kind) >= 0);

    if (isNum(item.dockHeightPct)) {
      var explicitTop = Math.round(H * (1 - item.dockHeightPct));
      targetTop = Math.max(minTopPx, Math.min(maxTopPx, Math.max(explicitTop, needTop)));
    } else if (needTop < defaultTop - Math.round(28 * u)) {
      // 地图下方存在明显空白 → 底栏平滑上扩吃掉空白，放大高潮实拍/图表
      targetTop = Math.max(minTopPx, needTop);
    } else if (allowDown && needTop > defaultTop - Math.round(12 * u)) {
      // 地图下方很满且底栏是紧凑图表 → 底栏适度下退，把多余空间退还给地图
      var compactTop = Math.min(maxTopPx, Math.round(H * 0.70));
      if (compactTop > defaultTop + Math.round(18 * u)) {
        targetTop = Math.min(compactTop, Math.max(defaultTop + Math.round(24 * u), needTop));
      }
    }

    return {
      topPx: targetTop,
      topRatio: +(targetTop / H).toFixed(4),
      dockHeightRatio: +((H - targetTop) / H).toFixed(4),
      maxActiveY: Math.round(maxY),
      direction: targetTop < defaultTop ? 'up' : (targetTop > defaultTop ? 'down' : 'fixed'),
    };
  }

  function maxSplitMapRatio(pack, story, opts) {
    opts = opts || {};
    var W = isNum(opts.width) && opts.width > 0 ? opts.width : 720;
    var H = isNum(opts.height) && opts.height > 0 ? opts.height : 1280;
    var sr = isNum(opts.splitRatio) ? opts.splitRatio : splitRatioOf(pack, W, H);
    if (!pack || !story) return sr;
    var best = sr;
    (pack.media || []).forEach(function (m) {
      if (!m || m.layout !== 'dock') return;
      var res = computeDockTop(m, story, pack, opts);
      if (res && res.topRatio > best) best = res.topRatio;
    });
    (pack.overlays || []).forEach(function (ov) {
      if (!ov || (ov.slot !== 'dock' && ov.slot !== 'auto')) return;
      var eff = ov;
      if (ov.slot === 'auto') {
        var rAuto = resolveOverlayLayout(ov, story, pack, opts);
        if (rAuto.mode === 'inset') return;
        eff = Object.assign({}, ov, { slot: 'dock' });
      }
      var res = computeDockTop(eff, story, pack, opts);
      if (res && res.topRatio > best) best = res.topRatio;
    });
    return +best.toFixed(4);
  }

  // 纯 t 确定性计算当前帧底栏分界线比例：主持人时段严格等于 baseSplitRatio（绝不动），
  // 仅在进入/退出 dock 实拍或 dock 图表时平滑过渡，段内保持绝对稳态。
  function dockTopAt(pack, t, dockPlans, baseSplitRatio) {
    if (!Array.isArray(dockPlans) || !dockPlans.length) return baseSplitRatio;
    var dur = (pack && isNum(pack.duration)) ? pack.duration : 0;
    var trans = 0.36;
    for (var i = 0; i < dockPlans.length; i++) {
      var p = dockPlans[i];
      if (!p || t < p.t0 || (t >= p.t1 && !(dur > 0 && t === dur && p.t1 === dur))) continue;
      var prev = i > 0 && (p.t0 - dockPlans[i - 1].t1) <= 0.25 ? dockPlans[i - 1] : null;
      var next = i + 1 < dockPlans.length && (dockPlans[i + 1].t0 - p.t1) <= 0.25 ? dockPlans[i + 1] : null;
      var fromRatio = prev ? prev.topRatio : baseSplitRatio;
      var toRatio = (next ? next.topRatio : (dur > 0 && p.t1 >= dur - 0.05 ? p.topRatio : baseSplitRatio));
      var span = Math.max(0.01, p.t1 - p.t0);
      var tIn = Math.min(trans, span * 0.35);
      var tOut = Math.min(trans, span * 0.35);
      if (t < p.t0 + tIn && Math.abs(p.topRatio - fromRatio) > 1e-4) {
        return fromRatio + (p.topRatio - fromRatio) * easeOutCubic((t - p.t0) / Math.max(0.01, tIn));
      }
      if (!next && t > p.t1 - tOut && Math.abs(toRatio - p.topRatio) > 1e-4) {
        return p.topRatio + (toRatio - p.topRatio) * easeOutCubic((t - (p.t1 - tOut)) / Math.max(0.01, tOut));
      }
      return p.topRatio;
    }
    return baseSplitRatio;
  }

  // 计算 t 时刻口播视频的播放秒数：该段有独立 shot.src 时从段起点起算，共用顶层 pip.src 时连续播（避免切形态口型重播）。
  function presenterTimeAt(pack, shot, t) {
    var cfg = (pack && pack.pip && typeof pack.pip === 'object') ? pack.pip : {};
    if (shot && shot.src) return Math.max(0, t - (isNum(shot.t0) ? shot.t0 : 0));
    var baseT0 = isNum(cfg.t0) ? cfg.t0 : 0;
    var baseT1 = isNum(cfg.t1) ? cfg.t1 : (pack && isNum(pack.duration) ? pack.duration : t);
    return Math.max(0, Math.min(t, baseT1) - baseT0);
  }

  // 计算 t 时刻主持人口播框的确定性目标矩形（px），供 0.4s 平滑变形 morph 与单测复用。
  // 分屏地图区占比（0.35–0.75）：9:16 竖屏默认 0.62（上 62% 地图 + 下 38% 紧凑主持人区）；3:4 兼容 0.64。
  function splitRatioOf(pack, w, h) {
    if (pack && isNum(pack.splitRatio) && pack.splitRatio >= 0.35 && pack.splitRatio <= 0.75) {
      return pack.splitRatio;
    }
    if (isNum(w) && isNum(h) && w > 0 && (h / w) >= 1.55) return 0.62;
    return 0.64;
  }

  function presenterSpecAt(pack, t, cfg) {
    if (!pack || t < 0) return null;
    cfg = cfg || {};
    if (isPipDisabled(pack, cfg.pipOverride)) return null;
    var w = isNum(cfg.width) ? cfg.width : 720;
    var h = isNum(cfg.height) ? cfg.height : 1280;
    var unit = isNum(cfg.unit) ? cfg.unit : (h > w ? Math.min(w, h) / 1080 : w / 1920);
    var safePx = isNum(cfg.safePx) ? cfg.safePx : 0;
    var layout = baseLayoutOf(pack, cfg.baseLayout);
    var pipCfg = pack.pip ? Object.assign({}, pack.pip) : {};
    if (cfg.pipOverride != null) pipCfg.enabled = !!cfg.pipOverride;
    var hasShots = Array.isArray(pipCfg.shots) && pipCfg.shots.length > 0;
    var fullMediaOn = !!mediaFullAt(pack, t);
    var dockOn = !fullMediaOn && !!dockActiveAt(pack, t);
    var panoAutoCircle = !!(cfg.panoramaActive && pipCfg.autoCircleInPanorama !== false);
    var forceCircle = fullMediaOn || dockOn || panoAutoCircle;

    var shot = null;
    var mode = '';
    var autoPip = false;
    if (hasShots) {
      shot = pipShotAt(pack, t, cfg.pipOverride);
      if (!shot) return null;
      autoPip = forceCircle;
      mode = autoPip ? 'pip' : shot.mode;
    } else {
      if (layout === 'split' ? pipCfg.enabled === false : !pipCfg.enabled) return null;
      var p0 = pipCfg.t0 != null ? pipCfg.t0 : 0;
      var p1 = pipCfg.t1 != null ? pipCfg.t1 : pack.duration;
      if (!inWindow(t, p0, p1, pack.duration)) return null;
      autoPip = forceCircle;
      mode = autoPip ? 'pip' : (layout === 'split' ? 'split' : 'pip');
    }

    if (pipCfg.pin) {
      mode='pip'; autoPip=false; shot=Object.assign({},shot,{shape:'circle',position:pipCfg.pin,widthPct:pipCfg.widthPct || .2});
    }
    if (mode === 'pip') {
      var sh = autoPip ? 'circle' : ((shot && shot.shape) || pipCfg.shape || 'rounded');
      var ps = autoPip ? 'tr' : ((shot && shot.position) || pipCfg.position || 'tr');
      var wp = autoPip ? (dockOn ? 0.21 : 0.22) : ((shot && shot.widthPct) || pipCfg.widthPct || 0.22);
      var pw = Math.round(wp * w);
      var ph = sh === 'circle' ? pw : Math.round(pw * 1.22);
      var left = (ps === 'tl' || ps === 'bl') ? Math.round(unit * 22) : Math.round(w - unit * 22 - pw);
      var top = (ps === 'tr' || ps === 'tl') ? Math.round(unit * (dockOn && !pipCfg.pin ? 24 : 84)) : Math.round(h - safePx - unit * 168 - ph);
      var rad = sh === 'circle' ? Math.round(Math.min(pw, ph) / 2) : Math.round(unit * 16);
      return { mode: 'pip', shape: sh, pos: ps, left: left, top: top, width: pw, height: ph, radius: rad, autoPip: autoPip, shot: shot };
    }
    if (mode === 'window') {
      var winW = (shot && isNum(shot.widthPct)) ? shot.widthPct : (isNum(pipCfg.widthPct) ? pipCfg.widthPct : 0.34);
      var side = (shot && shot.side) || pipCfg.side || 'right';
      var ww = Math.round(winW * w);
      var wtop = Math.round(unit * 172);
      var maxH = Math.max(120, Math.round(h - safePx - unit * 400));
      var wh = Math.min(Math.round(ww * (4.6 / 3)), Math.round(unit * 560), maxH);
      var wleft = side === 'left' ? Math.round(unit * 22) : Math.round(w - unit * 22 - ww);
      return { mode: 'window', side: side, left: wleft, top: wtop, width: ww, height: wh, radius: Math.round(unit * 14), autoPip: false, shot: shot };
    }
    var sr = splitRatioOf(pack, w, h);
    var tzTop = h * sr;
    var tzBot = h - safePx;
    var innerTop = tzTop + unit * 42;
    var innerBot = tzBot - unit * 52;
    var innerH = Math.max(80, innerBot - innerTop);
    var sh2 = Math.round(innerH * 0.88);
    var sw2 = Math.min(Math.round(w * 0.84), Math.round(sh2 * (3 / 3.4)));
    var sleft = Math.round((w - sw2) / 2);
    var stop = Math.round(innerTop + (innerH - sh2) / 2);
    return { mode: 'split', left: sleft, top: stop, width: sw2, height: sh2, radius: Math.round(unit * 14), autoPip: false, shot: shot };
  }

  // 任意时刻的实际版式：主持人用 split 时是「地图 64% + 底部口播区」；pip/window 时是满屏地图；
  // 全屏实拍在播、3D 全景在播（默认开启 autoCircleInPanorama）或显式禁用主持人时强制满屏；没配置 shots（旧行为）时沿用基础 layout。
  function layoutAt(pack, t, baseLayout, pipOverride, extra) {
    var base = baseLayoutOf(pack, baseLayout);
    if (mediaFullAt(pack, t)) return 'full';
    var pipCfg = (pack && pack.pip && typeof pack.pip === 'object') ? pack.pip : {};
    if (extra && extra.panoramaActive && pipCfg.autoCircleInPanorama !== false) return 'full';
    // 底部 38% 停靠（dock）实拍或重型版式时，地图必须锁死在上 62%（split），绝不拉伸跳变
    if (dockActiveAt(pack, t)) return 'split';
    if (isPipDisabled(pack, pipOverride) || pipCfg.pin) return 'full';
    if (Array.isArray(pipCfg.shots) && pipCfg.shots.length) {
      var shot = pipShotAt(pack, t, pipOverride);
      if (shot) return shot.mode === 'split' ? 'split' : 'full';
      return 'full';
    }
    return base;
  }

  // 智能动态主持人形态规划（按画面实际内容自适应，不写死全片比例！不同视频自然产出不同占比）：
  // - 常规平稳地图、路线绘制、轻微推拉镜头、角落小卡（bl/br/tl/tr）与轻问句 → 稳放底部 split（绝不因小缩放/小卡乱跳）
  // - 仅真正占据大面积/全画幅的视觉重头戏（全屏实拍/历史照、3D 全景、满幅大信息墙/大折线/大树图如 wall/line/tree/newspile/hero）→ 收为右上角圆窗 circle
  // - 默认 minCalmSec=15s：只有连续平稳 ≥15 秒才落回底部，短空档自动并入同一圆窗段，杜绝乒乓球式频繁跳动；所有切点自动吸附完整字幕句界。
  var FULL_STAGE_OVERLAY_KINDS = {
    wall: 1, line: 1, tree: 1, newspile: 1,
  };
  function planPresenterShots(pack, story, opts) {
    if (!pack || !isNum(pack.duration) || pack.duration <= 0) return [];
    opts = opts || {};
    var dur = pack.duration;
    var minCalmSec = isNum(opts.minCalmSec) ? opts.minCalmSec : 15.0;
    var minBurstSec = isNum(opts.minBurstSec) ? opts.minBurstSec : 5.0;
    var circlePos = opts.circlePos || 'tr';
    var circleWidth = isNum(opts.circleWidthPct) ? opts.circleWidthPct : 0.22;
    var rawBusy = [];
    function pushBusy(a, b, hard) {
      if (!isNum(a) || !isNum(b)) return;
      var s = Math.max(0, Math.min(dur, a));
      var e = Math.max(0, Math.min(dur, b));
      if (e > s + 0.05) rawBusy.push([s, e, !!hard]);
    }
    (pack.media || []).forEach(function (m) {
      if (!m || !isNum(m.t0) || !isNum(m.t1)) return;
      if (m.layout === 'full') pushBusy(m.t0, m.t1, true);
    });
    (pack.overlays || []).forEach(function (ov) {
      if (!ov || !isNum(ov.t0) || !isNum(ov.t1)) return;
      if (FULL_STAGE_OVERLAY_KINDS[ov.kind] || ov.hero) {
        pushBusy(ov.t0, ov.t1, true);
      }
    });
    if (story && typeof story === 'object') {
      (Array.isArray(story.focus) ? story.focus : []).forEach(function (focus) {
        pushBusy(focus.t0, focus.t1, true);
      });
      (story.panoramas || []).forEach(function (pn) {
        if (!pn || !isNum(pn.t0) || !isNum(pn.t1)) return;
        pushBusy(pn.t0 - 1.8, pn.t1 + 1.4, true);
      });
    }
    if (!rawBusy.length) return [{ t0: 0, t1: Number(dur.toFixed(2)), mode: 'split' }];

    // 合并重叠与间距 < minCalmSec（默认 15s）的繁忙区间，保证每个底部/圆窗段都是从容大段落
    rawBusy.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    rawBusy.forEach(function (sp) {
      if (!merged.length || sp[0] > merged[merged.length - 1][1] + minCalmSec) {
        merged.push([sp[0], sp[1], sp[2]]);
      } else {
        if (sp[1] > merged[merged.length - 1][1]) merged[merged.length - 1][1] = sp[1];
        merged[merged.length - 1][2] = merged[merged.length - 1][2] || sp[2];
      }
    });
    merged = merged.filter(function (sp) { return sp[2] || (sp[1] - sp[0]) >= minBurstSec; });

    // 将切换点吸附到最近的完整字幕句界（避免句中切换形态）
    var caps = Array.isArray(pack.captions) ? pack.captions : [];
    function snapCut(t, isStart) {
      if (t <= 0.15) return 0;
      if (t >= dur - 0.15) return dur;
      if (!caps.length) return Number(t.toFixed(2));
      for (var ci = 0; ci < caps.length; ci++) {
        var c = caps[ci];
        if (!c || !isNum(c.t0) || !isNum(c.t1)) continue;
        if (t > c.t0 + 0.12 && t < c.t1 - 0.12) {
          var snapped = isStart ? Math.max(0, c.t0 - 0.04) : Math.min(dur, c.t1 + 0.05);
          return Number(snapped.toFixed(2));
        }
      }
      return Number(t.toFixed(2));
    }
    var snappedBusy = [];
    merged.forEach(function (sp) {
      var a = snapCut(sp[0], true);
      var b = snapCut(sp[1], false);
      if (b <= a + 0.2) return;
      if (!snappedBusy.length || a > snappedBusy[snappedBusy.length - 1][1] + minCalmSec) {
        snappedBusy.push([a, b]);
      } else if (b > snappedBusy[snappedBusy.length - 1][1]) {
        snappedBusy[snappedBusy.length - 1][1] = b;
      }
    });

    // 拼装覆盖 [0, dur] 的连续 split / circle shots[]，并吸收首尾过短残段
    var out = [];
    var curT = 0;
    snappedBusy.forEach(function (sp) {
      if (sp[0] > curT + 0.05) {
        if (sp[0] - curT < minCalmSec) {
          if (out.length && out[out.length - 1].mode === 'pip') {
            out[out.length - 1].t1 = Number(sp[1].toFixed(2));
            curT = sp[1];
            return;
          }
          if (!out.length && sp[0] < 6.0) {
            out.push({ t0: 0, t1: Number(sp[1].toFixed(2)), mode: 'pip', position: circlePos, shape: 'circle', widthPct: circleWidth });
            curT = sp[1];
            return;
          }
        }
        out.push({ t0: Number(curT.toFixed(2)), t1: Number(sp[0].toFixed(2)), mode: 'split' });
      }
      out.push({ t0: Number(sp[0].toFixed(2)), t1: Number(sp[1].toFixed(2)), mode: 'pip', position: circlePos, shape: 'circle', widthPct: circleWidth });
      curT = sp[1];
    });
    if (curT < dur - 0.05) {
      if (dur - curT < 8.0 && out.length) out[out.length - 1].t1 = Number(dur.toFixed(2));
      else out.push({ t0: Number(curT.toFixed(2)), t1: Number(dur.toFixed(2)), mode: 'split' });
    }
    var clean = [];
    out.forEach(function (sh) {
      if (clean.length && clean[clean.length - 1].mode === sh.mode) clean[clean.length - 1].t1 = sh.t1;
      else clean.push(sh);
    });
    if (clean.length) {
      clean[0].t0 = 0;
      clean[clean.length - 1].t1 = Number(dur.toFixed(2));
    }
    return clean;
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

  // 合并重叠或紧邻（gap <= tol）的时间区间 [[a, b], ...]
  function mergeIntervals(spans, tol) {
    var gapTol = isNum(tol) ? tol : 1e-6;
    var sorted = spans
      .filter(function (s) { return s && isNum(s[0]) && isNum(s[1]) && s[1] > s[0]; })
      .sort(function (a, b) { return a[0] - b[0]; });
    var out = [];
    sorted.forEach(function (s) {
      if (!out.length || s[0] > out[out.length - 1][1] + gapTol) out.push([s[0], s[1]]);
      else if (s[1] > out[out.length - 1][1]) out[out.length - 1][1] = s[1];
    });
    return out;
  }

  // 临界数值格式化：当 1 位小数与阈值四舍五入后相同（如 4.51 vs 4.5）时自动保留 2 位小数，避免告警文本自相矛盾。
  function fmtSec(val, threshold) {
    var s1 = val.toFixed(1);
    if (isNum(threshold) && s1 === threshold.toFixed(1) && Math.abs(val - threshold) > 1e-6) {
      return val.toFixed(2);
    }
    return s1;
  }

  // 导演节奏告警（支持联合 story + pack 检查）：
  //   1. 数字人节奏（单段 ≥3s、30s 内 ≤5 次、切形态尽量对齐字幕句界）
  //   2. 实拍/档案素材时长、连续快切组（允许 2–3 镜 1.0–2.5s 快切，整组 ≤8s 且两段全屏素材组间留 ≥2.5s 地图呼吸）、占比、同源紧挨、30s 总切换次数
  //   3. 地图主舞台总占比预算（1 - 精确并集(全屏素材, story.panoramas) / duration ≥ 65%，时事类 ≥ 50%）与单次连续离场上限（≤45s 短片 4.5s / 长片 6.0s）
  //   4. 开头 4 秒法则（半开区间扫描最大并发视觉事件 < 4）
  //   5. 防死屏检查（传入 story 且 duration > 5.5s 时，纳入真实镜头移动区间与内容进出，连续 >5.5s 无视觉变化则告警）
  //   6. 全片唯一 hero: true 最重高潮镜头检查
  // 都是建议级告警（不进 lintPack 硬错误），供 check-rhythm.mjs、审片和自检使用。
  function rhythmIssues(pack, story) {
    var issues = pipRhythmIssues(pack);
    if (!pack || typeof pack !== 'object') return issues;
    var dur = isNum(pack.duration) ? pack.duration : 0;
    var shots = pipShotsOf(pack);
    var caps = Array.isArray(pack.captions) ? pack.captions : [];
    var calls = Array.isArray(pack.callouts) ? pack.callouts : [];
    var ovs = Array.isArray(pack.overlays) ? pack.overlays : [];
    var bubs = Array.isArray(pack.bubbles) ? pack.bubbles : [];
    var media = (Array.isArray(pack.media) ? pack.media : [])
      .filter(function (m) { return m && isNum(m.t0) && isNum(m.t1) && m.t1 > m.t0; })
      .sort(function (a, b) { return a.t0 - b.t0; });

    // P0-3：主持人形态切换尽量锁定在字幕句界或章节门，避免在半句话中间突然变框
    if (caps.length && shots.length > 1) {
      for (var si = 1; si < shots.length; si++) {
        var swT = shots[si].t0;
        var midCap = caps.find(function (c) {
          return isNum(c.t0) && isNum(c.t1) && swT > c.t0 + 0.25 && swT < c.t1 - 0.25;
        });
        if (midCap) {
          issues.push('pip.shots[' + si + ']（' + swT.toFixed(1) + 's）在半句话中间切换形态，建议对齐字幕句界或章节门');
        }
      }
    }

    // P0-2：将紧邻素材（gap <= 0.2s）聚为连续快切组；单条沿用 1.5–6s，快切组内单镜允许 1.0s 起但整组 ≤3 镜、≤8s
    var blocks = [];
    media.forEach(function (m) {
      var prevB = blocks.length ? blocks[blocks.length - 1] : null;
      if (prevB && m.t0 - prevB.t1 <= 0.2 + 1e-6) {
        prevB.items.push(m);
        if (m.t1 > prevB.t1) prevB.t1 = m.t1;
      } else {
        blocks.push({ t0: m.t0, t1: m.t1, items: [m] });
      }
    });

    blocks.forEach(function (blk) {
      if (blk.items.length === 1) {
        var m = blk.items[0];
        var d = m.t1 - m.t0;
        if (d < 1.5 - 1e-6) issues.push('media[' + m.id + '] 只停 ' + fmtSec(d, 1.5) + ' 秒，过短（建议 1.5–6 秒）');
        else if (d > 8 + 1e-6) issues.push('media[' + m.id + '] 停 ' + fmtSec(d, 8) + ' 秒，过长（建议 1.5–6 秒，连续不超过 8 秒）');
        else if (d > 6 + 1e-6) issues.push('media[' + m.id + '] 停 ' + fmtSec(d, 6) + ' 秒，偏长（建议 1.5–6 秒）');
      } else {
        blk.items.forEach(function (m) {
          var d = m.t1 - m.t0;
          if (d < 1.0 - 1e-6) issues.push('media[' + m.id + '] 快切只停 ' + fmtSec(d, 1.0) + ' 秒，过短（快切组单镜建议 ≥1.0 秒）');
          else if (d > 6 + 1e-6) issues.push('media[' + m.id + '] 停 ' + fmtSec(d, 6) + ' 秒，偏长（建议 1.5–6 秒）');
        });
        var bDur = blk.t1 - blk.t0;
        if (blk.items.length > 3) {
          issues.push('连续素材快切组（' + blk.t0.toFixed(1) + '–' + blk.t1.toFixed(1) + 's）含 ' + blk.items.length + ' 个镜头，超过 3 镜建议上限，请及时切回地图');
        }
        if (bDur > 8 + 1e-6 && blk.items.every(function (m) { return m.layout !== 'dock' && m.layout !== 'inset'; })) {
          issues.push('连续素材组（' + blk.t0.toFixed(1) + '–' + blk.t1.toFixed(1) + 's）连续 ' + fmtSec(bDur, 8) + ' 秒未回地图，建议控制在 6–8 秒内');
        }
      }
    });

    // 单独对全屏素材（layout === 'full'）聚组检查组间回图呼吸 ≥2.5s，避免中间插一张 frame 卡漏报
    var fullBlocks = [];
    media.filter(function (m) { return m.layout === 'full'; }).forEach(function (m) {
      var prevF = fullBlocks.length ? fullBlocks[fullBlocks.length - 1] : null;
      if (prevF && m.t0 - prevF.t1 <= 0.2 + 1e-6) {
        prevF.items.push(m);
        if (m.t1 > prevF.t1) prevF.t1 = m.t1;
      } else {
        fullBlocks.push({ t0: m.t0, t1: m.t1, items: [m] });
      }
    });
    for (var fi = 1; fi < fullBlocks.length; fi++) {
      var mapGap = fullBlocks[fi].t0 - fullBlocks[fi - 1].t1;
      if (mapGap > 0.2 + 1e-6 && mapGap < 2.5 - 1e-6) {
        issues.push('两段全屏素材间仅回地图 ' + fmtSec(mapGap, 2.5) + ' 秒（' + fullBlocks[fi - 1].t1.toFixed(1) + '–' + fullBlocks[fi].t0.toFixed(1) + 's），建议至少留 2.5 秒地图主舞台呼吸');
      }
    }

    for (var i = 1; i < media.length; i++) {
      if (media[i].src && media[i].src === media[i - 1].src && media[i].t0 - media[i - 1].t1 < 0.5) {
        issues.push('media[' + media[i].id + '] 与上一条使用同一 src 且紧挨，中间建议留地图段');
      }
    }

    if (dur > 0 && media.length) {
      var mergedMedia = mergeIntervals(media.map(function (m) {
        var sp = effectiveMediaSpan(media, m);
        return [Math.max(0, sp[0]), Math.min(dur, sp[1])];
      }), 1e-6);
      var covered = mergedMedia.reduce(function (acc, s) { return acc + (s[1] - s[0]); }, 0);
      var ratio = covered / dur;
      var limit = pack.genre === 'modern' || pack.genre === 'current' ? 0.60 : 0.55;
      if (ratio > limit + 1e-6) {
        issues.push('实拍素材占全片 ' + Math.round(ratio * 100) + '%，超过建议上限 ' + Math.round(limit * 100) + '%');
      }
    }

    // P0-1a：地图主舞台总占比预算（按实际生效占屏区间含 <=0.15s 硬切延长段与全景精确并集）+ 单次连续离场时长上限
    var awaySpans = [];
    media.forEach(function (m) {
      if (m.layout === 'full') {
        var sp = effectiveMediaSpan(media, m);
        awaySpans.push([Math.max(0, sp[0]), dur > 0 ? Math.min(dur, sp[1]) : sp[1]]);
      }
    });
    if (story && Array.isArray(story.panoramas)) {
      story.panoramas.forEach(function (p) {
        if (p && isNum(p.t0) && isNum(p.t1) && p.t1 > p.t0) {
          awaySpans.push([Math.max(0, p.t0), dur > 0 ? Math.min(dur, p.t1) : p.t1]);
        }
      });
    }
    if (awaySpans.length) {
      if (dur > 0) {
        var exactAway = mergeIntervals(awaySpans, 1e-6).reduce(function (acc, sp) { return acc + (sp[1] - sp[0]); }, 0);
        var mapShare = Math.max(0, 1 - exactAway / dur);
        var minMapShare = pack.genre === 'modern' ? 0.45 : (pack.genre === 'current' ? 0.50 : 0.65);
        if (mapShare < minMapShare - 1e-6) {
          issues.push('地图主舞台总占比仅 ' + (mapShare * 100).toFixed(1) + '%（全屏素材与全景合计占 ' + ((exactAway / dur) * 100).toFixed(1) + '%），低于建议下限 ' + Math.round(minMapShare * 100) + '%，请压缩非地图画面时长');
        }
      }
      var awayLimit = (dur > 0 && dur <= 45) ? 4.5 : 6.0;
      mergeIntervals(awaySpans, 0.2).forEach(function (sp) {
        var span = sp[1] - sp[0];
        if (span > awayLimit + 1e-6) {
          issues.push('连续离开地图主舞台 ' + fmtSec(span, awayLimit) + ' 秒（' + sp[0].toFixed(1) + '–' + sp[1].toFixed(1) + 's），超过建议上限 ' + awayLimit.toFixed(1) + ' 秒，建议及时切回地图');
        }
      });
    }

    // P0-1b：开头 4 秒只做一件事（半开区间 [t0, t1) 扫描最大并发视觉事件，同刻先结束再开始）
    var openEvs = [];
    function addOpenSpan(a, b) {
      if (!isNum(a) || a >= 4 - 1e-6) return;
      var s0 = Math.max(0, a);
      var s1 = isNum(b) && b > s0 ? Math.min(4, b) : Math.min(4, s0 + 0.8);
      if (s1 > s0 + 1e-6) {
        openEvs.push([s0, 1]);
        openEvs.push([s1, -1]);
      }
    }
    calls.forEach(function (c) { if (c) addOpenSpan(c.t0, c.t1); });
    ovs.forEach(function (o) { if (o) addOpenSpan(o.t0, o.t1); });
    bubs.forEach(function (b) { if (b) addOpenSpan(b.t0, b.t1); });
    media.forEach(function (m) { if (m) addOpenSpan(m.t0, m.t1); });
    if (story) {
      (story.routes || []).forEach(function (r) {
        if (r && Array.isArray(r.draw) && isNum(r.draw[0])) addOpenSpan(r.draw[0], r.draw[1]);
      });
      (story.markers || []).forEach(function (mk) {
        if (mk && isNum(mk.t0)) addOpenSpan(mk.t0, mk.t1);
      });
    }
    openEvs.sort(function (a, b) { return a[0] !== b[0] ? (a[0] - b[0]) : (a[1] - b[1]); });
    var curConc = 0, maxConc = 0;
    openEvs.forEach(function (ev) { curConc += ev[1]; if (curConc > maxConc) maxConc = curConc; });
    if (maxConc >= 4) {
      issues.push('开头 4 秒内最大同时并发 ' + maxConc + ' 个视觉事件，建议前 4 秒只立 1 个核心锚点，避免信息过载');
    }

    // P0-1c：防死屏检查（联合 story 且片长 > 5.5s 时生效：纳入真实移镜区间与内容进出，连续 >5.5s 无视觉变化则告警）
    if (story && dur > 5.5 + 1e-6) {
      var visTs = [0, dur];
      function addT(v) { if (isNum(v) && v >= 0 && v <= dur) visTs.push(v); }
      function sameCam(a, b) {
        if (!a || !b) return false;
        var ca = Array.isArray(a.center) ? a.center : [0, 0];
        var cb = Array.isArray(b.center) ? b.center : [0, 0];
        return Math.abs(ca[0] - cb[0]) < 1e-4 && Math.abs(ca[1] - cb[1]) < 1e-4 &&
          Math.abs((a.zoom || 0) - (b.zoom || 0)) < 1e-3 &&
          Math.abs((a.pitch || 0) - (b.pitch || 0)) < 1e-2 &&
          Math.abs((a.bearing || 0) - (b.bearing || 0)) < 1e-2;
      }
      // 与 mapstage-story.js cameraAt 共用同一默认移镜时长（DEFAULT_MOVE = 2.2s）与起步公式
      var DEFAULT_STORY_MOVE = 2.2;
      var sShots = (story.shots || []).filter(function (s) { return s && isNum(s.t); }).slice().sort(function (a, b) { return a.t - b.t; });
      for (var si2 = 0; si2 < sShots.length; si2++) {
        var curS = sShots[si2];
        var prevS = si2 > 0 ? sShots[si2 - 1] : null;
        if (!prevS || !sameCam(prevS, curS)) addT(curS.t);
        if (prevS && !curS.cut && !sameCam(prevS, curS)) {
          var mv = curS.move != null && isNum(curS.move) ? Math.max(0, curS.move) : Math.min(DEFAULT_STORY_MOVE, curS.t - prevS.t);
          var mvStart = Math.max(prevS.t, curS.t - mv);
          addT(mvStart);
          for (var mt = mvStart + 3.0; mt < curS.t - 0.3; mt += 3.0) addT(mt);
        }
        if (prevS && (isNum(prevS.push) && Math.abs(prevS.push) > 1e-3 || isNum(prevS.tilt) && Math.abs(prevS.tilt) > 1e-2)) {
          for (var pt = prevS.t + 3.0; pt < curS.t - 0.3; pt += 3.0) addT(pt);
        }
      }
      (story.beats || []).forEach(function (b) { if (b) addT(b.t); });
      (story.markers || []).forEach(function (mk) { if (mk) { addT(mk.t0); addT(mk.t1); } });
      (story.cards || []).forEach(function (cd) { if (cd) { addT(cd.t0); addT(cd.t1); } });
      (story.panoramas || []).forEach(function (p) { if (p) { addT(p.t0); addT(p.t1); } });
      (story.routes || []).forEach(function (r) {
        if (r && Array.isArray(r.draw) && isNum(r.draw[0]) && isNum(r.draw[1])) {
          addT(r.draw[0]);
          addT(r.draw[1]);
          for (var rt = r.draw[0] + 3.5; rt < r.draw[1] - 0.5; rt += 3.5) addT(rt);
        }
      });
      calls.forEach(function (c) { if (c) { addT(c.t0); addT(c.t1); } });
      ovs.forEach(function (o) { if (o) { addT(o.t0); addT(o.t1); } });
      bubs.forEach(function (b) { if (b) { addT(b.t0); addT(b.t1); } });
      media.forEach(function (m) { if (m) { addT(m.t0); addT(m.t1); } });
      shots.forEach(function (s) { if (s) addT(s.t0); });
      (pack.chapters || []).forEach(function (ch) { if (ch) addT(ch.t0); });
      visTs.sort(function (a, b) { return a - b; });
      for (var vi = 1; vi < visTs.length; vi++) {
        var gap = visTs[vi] - visTs[vi - 1];
        if (gap > 5.5 + 1e-6) {
          issues.push('画面在 ' + visTs[vi - 1].toFixed(1) + '–' + visTs[vi].toFixed(1) + 's 连续 ' + fmtSec(gap, 5.5) + ' 秒无视觉变化（死屏风险），建议补一个镜头推进、标注或卡片');
        }
      }
    }

    // P1-4：全片唯一 hero: true 最重高潮镜头检查
    var heroCount = 0;
    calls.forEach(function (c) { if (c && c.hero) heroCount++; });
    ovs.forEach(function (o) { if (o && o.hero) heroCount++; });
    if (heroCount > 1) {
      issues.push('全片标了 ' + heroCount + ' 处 hero: true，建议只保留 1 处最重高潮镜头');
    } else if (heroCount === 0 && dur >= 12 && (story || (calls.length + ovs.length >= 3))) {
      issues.push('全片未标 hero: true 最重一镜（建议在全片唯一高潮金句或 verdict 结论卡上标 hero: true，拉开轻重层级）');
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

  // 硬质量门禁（不靠 AI 自觉，直接拦截残次品：3D 退场/旁白对齐、≥180s 长片满配下限、裸图空档）
  function productionGates(pack, story) {
    var errs = [];
    if (!pack || typeof pack !== 'object' || !story || typeof story !== 'object') return errs;
    var dur = isNum(pack.duration) ? pack.duration : (isNum(story.duration) ? story.duration : 0);
    var shots = pipShotsOf(pack);
    var caps = Array.isArray(pack.captions) ? pack.captions : [];
    var calls = Array.isArray(pack.callouts) ? pack.callouts : [];
    var ovs = Array.isArray(pack.overlays) ? pack.overlays : [];
    var bubs = Array.isArray(pack.bubbles) ? pack.bubbles : [];
    var media = (Array.isArray(pack.media) ? pack.media : [])
      .filter(function (m) { return m && isNum(m.t0) && isNum(m.t1) && m.t1 > m.t0; });

    var dock = media.filter(function (m) { return m.layout === 'dock'; })
      .concat(ovs.filter(function (o) { return o && o.slot === 'dock'; })).sort(function (a,b) { return a.t0-b.t0; });
    dock.forEach(function (m, i) {
      if (i && dock[i-1].t1 > m.t0 + 1e-6) errs.push('dock 重叠：' + dock[i-1].id + ' / ' + m.id);
      if (media.some(function (x) { return x.layout === 'full' && m.t0 < x.t1 && m.t1 > x.t0; }))
        errs.push('dock 与全屏实拍冲突：' + m.id);
    });
    if (pack.mediaPolicy && pack.mediaPolicy.noFrameOverMap) {
      dock.forEach(function (m, i) {
        if (!i) return;
        var gap = m.t0 - dock[i-1].t1;
        if (gap > 1e-6 && gap <= 1.2 + 1e-6)
          errs.push('dock 短缝露底：' + dock[i-1].id + ' / ' + m.id + '，请对齐边界');
      });
    }
    // 实拍视频防尾帧静止门禁 + 全屏开场防首帧闪地图门禁
    var sortedMedia = media.slice().sort(function (a, b) { return a.t0 - b.t0; });
    if (sortedMedia.length && sortedMedia[0].layout === 'full' && sortedMedia[0].t0 > 0.02 && sortedMedia[0].t0 <= 0.6) {
      errs.push('media[' + (sortedMedia[0].id || 0) + '] 全屏开场从 t0=' + sortedMedia[0].t0.toFixed(2) + 's 才开始，前 ' + sortedMedia[0].t0.toFixed(2) + 's 会闪现底图，请改为 t0=0');
    }
    media.forEach(function (m, mi) {
      if (m.kind !== 'clip') return;
      var fps = isNum(m.fps) && m.fps > 0 ? m.fps : 30;
      var frames = isNum(m.frames) && m.frames > 0 ? m.frames : 0;
      var clipDur = frames / fps;
      var span = m.t1 - m.t0;
      if (frames > 0 && span > clipDur + 0.15) {
        errs.push('media[' + (m.id || mi) + '] 播放时长 ' + span.toFixed(2) + 's 超过实拍素材长度 ' + clipDur.toFixed(2) + 's（尾帧将静止 ' + (span - clipDur).toFixed(2) + 's，请缩短窗口或补切镜头）');
      }
    });

    if (Array.isArray(story.panoramas) && story.panoramas.length) {
      story.panoramas.forEach(function (p, pi) {
        if (!p || !isNum(p.t0) || !isNum(p.t1)) return;
        var pTag = 'panoramas[' + (p.id || pi) + ']';
        var pFade = isNum(p.fade) ? p.fade : 0.55;
        if (pFade > 0.7 + 1e-6) {
          errs.push(pTag + ' 的 fade=' + pFade.toFixed(2) + 's 过大（硬上限 0.70s，避免 3D 提前淡出露空白底图）');
        }
        var cutCap = caps.find(function (c) {
          return isNum(c.t0) && isNum(c.t1) && c.t0 >= p.t0 - 0.1 && c.t0 < p.t1 - 0.3 && c.t1 > p.t1 + 0.6;
        });
        if (cutCap) {
          errs.push(pTag + ' 在 ' + p.t1.toFixed(1) + 's 提前结束，截断正在讲解 3D 的旁白（' + cutCap.t0.toFixed(1) + '–' + cutCap.t1.toFixed(1) + 's）');
        }
      });
    }

    // 2.5D 手绘水彩地图（look.basemap === 'editorial'）硬门禁：默认强制零遮挡与地表生态非空（不靠 AI 自觉）
    if (story.look && story.look.basemap === 'editorial') {
      if (!(pack.mediaPolicy && pack.mediaPolicy.allowFrameOverMap)) {
        media.forEach(function (m, mi) {
          if ((m.layout || 'frame') === 'frame') {
            errs.push('media[' + (m.id || mi) + ']：editorial 2.5D 地图禁止使用居中遮挡地图的 layout="frame"（请改用空白角 inset、底部 dock 或全屏 full）');
          }
        });
      }
      if (!Array.isArray(story.biomes) || !story.biomes.length) {
        errs.push('editorial 2.5D 地图缺少 biomes[] 地表水彩生态层（请铺设 sprites-25d 山脉/植被/地貌，禁止光秃秃裸底图）');
      }
      // 防静止死区、防大段实拍空档、防静态大卡死挂硬门禁（对标 wallstreet-explainer rules.md #25 & motion.md）
      if (dur >= 30 && !(pack.mediaPolicy && pack.mediaPolicy.allowStaticDeadZones)) {
        var edRoutes = Array.isArray(story.routes) ? story.routes : [];
        var edActors = Array.isArray(story.actors) ? story.actors : [];
        var edFlows = Array.isArray(story.flows) ? story.flows : [];
        var edTfx = Array.isArray(story.territoryFx) ? story.territoryFx : [];
        var edGeo = Array.isArray(story.geoNotes) ? story.geoNotes : [];
        var edMarkers = Array.isArray(story.markers) ? story.markers : [];
        var edBeats = Array.isArray(story.beats) ? story.beats : [];
        var edPanos = Array.isArray(story.panoramas) ? story.panoramas : [];

        // 1) 静态结论/引语大卡停留 > 5.0s 硬拦截（除非同期播真视频）
        ovs.forEach(function (ov, oi) {
          if (!ov || !isNum(ov.t0) || !isNum(ov.t1)) return;
          if (ov.kind !== 'verdict' && ov.kind !== 'quote') return;
          var span = ov.t1 - ov.t0;
          if (span > 5.0 + 1e-6) {
            errs.push('overlays[' + (ov.id || oi) + ']（' + ov.kind + '）静态大卡停留 ' + span.toFixed(1) + 's 超过硬上限 5.0s（请把前半句留给活地图/实拍，仅用最后 3–4.5s 收口）');
          }
        });

        // 2) 真素材（clip/photo）最大连续空档 > 26s 硬拦截
        if (dur >= 45) {
          var realWins = media
            .filter(function (m) { return m.kind === 'clip' || m.kind === 'photo'; })
            .map(function (m) { return [Math.max(0, m.t0), Math.min(dur, m.t1)]; });
          var mergedR = mergeIntervals(realWins, 0.05);
          var prevEnd = 0;
          for (var ri = 0; ri <= mergedR.length; ri++) {
            var nextStart = ri < mergedR.length ? mergedR[ri][0] : dur;
            if (nextStart - prevEnd > 26.0 + 1e-6) {
              errs.push('实拍/照片连续空档过长：' + prevEnd.toFixed(1) + '–' + nextStart.toFixed(1) + 's（共 ' + (nextStart - prevEnd).toFixed(1) + 's 无真素材，硬上限 26.0s，请在强画面节点穿插自适应 inset 实拍或档案照）');
            }
            if (ri < mergedR.length) prevEnd = Math.max(prevEnd, mergedR[ri][1]);
          }
        }

        // 3) 语义落点/画面变化死区检测：任意连续 > 5.5s 无真实画面演进（不含镜头推拉）直接拦截
        var liveSegs = [];
        media.forEach(function (m) {
          if (m.kind === 'clip') liveSegs.push([m.t0, m.t1]);
          else liveSegs.push([m.t0, Math.min(m.t1, m.t0 + 2.5)]);
        });
        edPanos.forEach(function (p) { if (p && isNum(p.t0) && isNum(p.t1)) liveSegs.push([p.t0, p.t1]); });
        edRoutes.forEach(function (r) {
          if (r && r.opacity !== 0 && r.color !== 'transparent' && Array.isArray(r.draw) && isNum(r.draw[0]) && isNum(r.draw[1]) && r.draw[1] > r.draw[0]) {
            liveSegs.push([r.draw[0], r.draw[1]]);
          }
        });
        // A halted stream or convoy no longer counts as advancing the story.
        function addTrafficMotion(entity, start, end) {
          var route = edRoutes.find(function (r) { return r && r.id === entity.route; });
          var keys = route && Array.isArray(route.traffic) ? route.traffic : [];
          var at = start;
          var moved = 0;
          keys.forEach(function (key, i) {
            if (!key || key[1] !== 0 || at >= end) return;
            var next = keys[i + 1];
            if (next && next[1] !== 0) return;
            if (at < key[0]) {
              var segEnd = Math.min(end, key[0]);
              liveSegs.push([at, segEnd]);
              moved += segEnd - at;
            }
            at = Math.max(at, next ? next[0] : end);
          });
          if (at < end) {
            liveSegs.push([at, end]);
            moved += end - at;
          }
          return moved;
        }
        edActors.forEach(function (a) {
          if (!a || !isNum(a.t0) || !isNum(a.t1)) return;
          var mot = a.motion || {};
          var m0 = isNum(mot.start) ? mot.start : a.t0;
          var m1 = isNum(mot.end) ? mot.end : a.t1;
          if (mot.mode === 'queue') {
            var cnt = Math.max(1, mot.count || 6);
            var sg = isNum(mot.spawnGap) ? mot.spawnGap : 0.45;
            var ts = mot.travelSec || Math.min(3, (m1 - m0) * 0.65);
            m1 = Math.min(a.t1, m0 + (cnt - 1) * sg + ts);
          }
          if (m1 > m0 && !(isNum(mot.fromFrac) && mot.fromFrac === mot.toFrac)) {
            var moved = addTrafficMotion(a, m0, m1);
            if (moved < (m1 - m0) * 0.30 && a.route) {
              errs.push('actor[' + (a.id || '?') + '] 绑定的路线 ' + a.route + ' 在 ' + m0.toFixed(1) + '–' + m1.toFixed(1) + 's 被 traffic 停运，载具完全僵死不动（请恢复 traffic 或换活跃路线）');
            }
          }
        });
        edFlows.forEach(function (f) { if (f && isNum(f.t0) && isNum(f.t1)) addTrafficMotion(f, f.t0, f.t1); });
        // 真实移镜（move >= 0.55s，不含微弱 push）计入连续活性
        var edShots = Array.isArray(story.shots) ? story.shots : [];
        edShots.forEach(function (sh) {
          if (sh && isNum(sh.t) && isNum(sh.move) && sh.move >= 0.55) {
            liveSegs.push([Math.max(0, sh.t - sh.move), sh.t]);
          }
        });
        edTfx.forEach(function (x) { if (x && isNum(x.t0) && isNum(x.t1)) liveSegs.push([x.t0, x.t1]); });
        edGeo.forEach(function (g) {
          if (!g || !isNum(g.t0) || !isNum(g.t1)) return;
          if (Array.isArray(g.keyframes) && g.keyframes.length >= 2) {
            liveSegs.push([g.keyframes[0][0], g.keyframes[g.keyframes.length - 1][0]]);
          } else {
            liveSegs.push([g.t0, Math.min(g.t1, g.t0 + 1.8)]);
          }
        });
        // 记录纯连续前景动画时段（不含离散卡片/点名），供尾段防静止硬检
        var contMotionSegs = mergeIntervals(liveSegs.map(function (s) {
          return [Math.max(0, s[0]), Math.min(dur, s[1])];
        }), 0.05);

        // 离散踩字语义落点（每次切换/亮起提供 1.4s 推进窗口）
        edBeats.forEach(function (b) { if (b && isNum(b.t) && b.t > 0.1) liveSegs.push([b.t - 0.15, b.t + 1.4]); });
        edMarkers.forEach(function (mk) {
          if (mk && mk.icon && mk.icon !== 'compass_rose' && isNum(mk.t0)) liveSegs.push([mk.t0 - 0.1, mk.t0 + 1.3]);
        });
        calls.forEach(function (c) { if (c && isNum(c.t0)) liveSegs.push([c.t0 - 0.1, c.t0 + 1.4]); });
        ovs.forEach(function (o) { if (o && isNum(o.t0)) liveSegs.push([o.t0 - 0.1, o.t0 + 1.6]); });

        var mergedLive = mergeIntervals(liveSegs.map(function (s) {
          return [Math.max(0, s[0]), Math.min(dur, s[1])];
        }), 0.05);
        var prevL = 0;
        for (var li = 0; li <= mergedLive.length; li++) {
          var nextL = li < mergedLive.length ? mergedLive[li][0] : dur;
          if (nextL - prevL > 3.8 + 1e-6) {
            errs.push('画面内容静止死区：' + prevL.toFixed(1) + '–' + nextL.toFixed(1) + 's（连续 ' + (nextL - prevL).toFixed(1) + 's 无任何踩字落点/实拍/水流/演员运动，硬上限 3.8s，请拆分语义落点或补入动态演进）');
          }
          if (li < mergedLive.length) prevL = Math.max(prevL, mergedLive[li][1]);
        }

        // 4) 尾段（最后 8 秒）防静止硬门禁：禁止结尾只靠一张静止结论卡 + 微弱 push 干晾
        if (dur >= 20) {
          var tail0 = Math.max(0, dur - 8.0);
          var tailActive = 0;
          contMotionSegs.forEach(function (seg) {
            var a = Math.max(tail0, seg[0]);
            var b = Math.min(dur, seg[1]);
            if (b > a) tailActive += (b - a);
          });
          if (tailActive < 3.0 - 1e-6) {
            errs.push('片尾最后 8 秒缺乏真实前景运动（' + tail0.toFixed(1) + '–' + dur.toFixed(1) + 's 仅有 ' + tailActive.toFixed(1) + 's 连续前景动态，硬下限 3.0s；请安排活跃路线/载具汇聚、流光或镜头推拉，禁止靠静态结论卡干晾）');
          }
        }
      }
    }

    if (dur >= 180) {
      var mins = dur / 60;
      var minCalls = Math.round(mins * 2.5);
      var minMarkers = Math.round(mins * 7.5);
      var minRoutes = Math.round(mins * 3.0);
      var minOvs = Math.round(mins * 2.2);
      var sMarkers = Array.isArray(story.markers) ? story.markers : [];
      var sRoutes = Array.isArray(story.routes) ? story.routes : [];
      if (calls.length < minCalls) {
        errs.push('长片大标题/红章不足：callouts 仅 ' + calls.length + ' 条（' + mins.toFixed(1) + ' 分钟硬下限 ' + minCalls + ' 条，严禁错写成 titles）');
      }
      if (sMarkers.length < minMarkers) {
        errs.push('长片 2D 演绎精灵不足：story.markers 仅 ' + sMarkers.length + ' 个（硬下限 ' + minMarkers + ' 个）');
      }
      if (sRoutes.length < minRoutes) {
        errs.push('长片动态路线不足：story.routes 仅 ' + sRoutes.length + ' 条（硬下限 ' + minRoutes + ' 条）');
      }
      if (ovs.length < minOvs) {
        errs.push('长片图文组件不足：overlays 仅 ' + ovs.length + ' 张（硬下限 ' + minOvs + ' 张）');
      }
      var ovKindSet = {};
      ovs.forEach(function (o) { if (o && o.kind) ovKindSet[o.kind] = true; });
      var ovKindCount = Object.keys(ovKindSet).length;
      if (ovKindCount < 6) {
        errs.push('长片图文组件种类单一：仅用了 ' + ovKindCount + ' 种 kind（硬下限 6 种，须覆盖 treaty/tree/voices/versus/newspile/share 等）');
      }
      if (media.length < 2) {
        errs.push('长片缺少档案/历史资料件：media 仅 ' + media.length + ' 条（硬下限 2 条）');
      }
      var realMedia = media.filter(function (m) { return m.kind === 'clip' || m.kind === 'photo'; });
      var minRealCount = Math.max(8, Math.round(mins * 2.0));
      var minRealRatio = 0.40;
      if (realMedia.length < minRealCount) {
        errs.push('长片实拍素材/历史照片不足：clip/photo 仅 ' + realMedia.length + ' 条（硬下限 ' + minRealCount + ' 条，自排文字档案 doc 不计入）');
      }
      // 防碎片乱切门禁（对标 wallstreet-explainer presenter.md：一大段地图稳讲 + 一大段完整证据，主持人窗口只在段落门上动）
      if (shots.length > 0) {
        var maxMacroSegs = Math.ceil(dur / 20);
        if (shots.length > maxMacroSegs) {
          errs.push('主持人形态切换过于琐碎：全片 ' + shots.length + ' 段（硬上限 ' + maxMacroSegs + ' 段，请按大段落合并，禁止每隔几秒上下乱跳）');
        }
        shots.forEach(function (sh, si) {
          if (sh.t1 - sh.t0 < 5.0 && si < shots.length - 1) {
            errs.push('pip.shots[' + si + '] 仅停 ' + (sh.t1 - sh.t0).toFixed(1) + 's（长片每段形态硬下限 5.0s，避免窗口频繁晃动）');
          }
        });
      }
      var mergedReal = mergeIntervals(realMedia.map(function (m) {
        return [Math.max(0, m.t0), Math.min(dur, m.t1)];
      }), 1e-6);
      var realSec = mergedReal.reduce(function (acc, s) { return acc + (s[1] - s[0]); }, 0);
      var realRatio = dur > 0 ? (realSec / dur) : 0;
      if (realRatio < minRealRatio - 1e-6) {
        errs.push('长片真素材占比不足：clip/photo 合计 ' + realSec.toFixed(1) + 's（占全片 ' + (realRatio * 100).toFixed(1) + '%），低于硬下限 ' + Math.round(minRealRatio * 100) + '%（近现代目标 45%–55%，自排 doc 不计入）');
      }
      if (pack.layout === 'split' && pack.pip && pack.pip.enabled) {
        if (pack.pip.morph === false) {
          errs.push('长片 split 模式须开启 pip.morph: true 以实现平滑切屏变形');
        }
        if (shots.length < 3) {
          errs.push('长片主持人形态切换过少：pip.shots 仅 ' + shots.length + ' 段（硬下限 3 段）');
        }
        var noWidthPip = shots.find(function (s) { return s.mode === 'pip' && !isNum(s.widthPct); });
        if (noWidthPip) {
          errs.push('pip.shots 中存在 mode="pip" 未显式指定 widthPct（建议 0.22），易导致圆窗大小漂移');
        }
      }

      var sPanos = Array.isArray(story.panoramas) ? story.panoramas : [];
      var sCards = Array.isArray(story.cards) ? story.cards : [];
      var sActors = Array.isArray(story.actors) ? story.actors : [];
      var sGeoNotes = Array.isArray(story.geoNotes) ? story.geoNotes : [];
      function hasContentAt(t) {
        if (sPanos.some(function (p) { return p && isNum(p.t0) && isNum(p.t1) && t >= p.t0 && t <= p.t1; })) return true;
        if (media.some(function (m) { return t >= m.t0 && t <= m.t1; })) return true;
        if (calls.some(function (c) { return c && isNum(c.t0) && isNum(c.t1) && t >= c.t0 && t <= c.t1; })) return true;
        if (ovs.some(function (o) { return o && isNum(o.t0) && isNum(o.t1) && t >= o.t0 && t <= o.t1; })) return true;
        if (bubs.some(function (b) { return b && isNum(b.t0) && isNum(b.t1) && t >= b.t0 && t <= b.t1; })) return true;
        if (sMarkers.some(function (mk) { return mk && isNum(mk.t0) && isNum(mk.t1) && t >= mk.t0 && t <= mk.t1; })) return true;
        if (sActors.some(function (ac) { return ac && isNum(ac.t0) && isNum(ac.t1) && t >= ac.t0 && t <= ac.t1; })) return true;
        if (sGeoNotes.some(function (gn) { return gn && isNum(gn.t0) && isNum(gn.t1) && t >= gn.t0 && t <= gn.t1; })) return true;
        if (sCards.some(function (cd) { return cd && isNum(cd.t0) && isNum(cd.t1) && t >= cd.t0 && t <= cd.t1; })) return true;
        if (sRoutes.some(function (r) {
          return r && Array.isArray(r.draw) && isNum(r.draw[0]) && isNum(r.draw[1]) && t >= r.draw[0] && t <= r.draw[1];
        })) return true;
        return false;
      }
      var bareStart = null;
      for (var bt = 0; bt <= dur + 1e-6; bt += 0.5) {
        var curT = Math.min(dur, bt);
        if (!hasContentAt(curT)) {
          if (bareStart === null) bareStart = curT;
        } else if (bareStart !== null) {
          var bSpan = curT - bareStart;
          if (bSpan > 6.5 + 1e-6) {
            errs.push('裸图空档：' + bareStart.toFixed(1) + '–' + curT.toFixed(1) + 's 连续 ' + bSpan.toFixed(1) + ' 秒无大标题/图文卡/精灵演绎/路线绘制/档案/3D（空图风险）');
          }
          bareStart = null;
        }
      }
      if (bareStart !== null && dur - bareStart > 6.5 + 1e-6) {
        errs.push('裸图空档：' + bareStart.toFixed(1) + '–' + dur.toFixed(1) + 's 连续 ' + (dur - bareStart).toFixed(1) + ' 秒无大标题/图文卡/精灵演绎/路线绘制/档案/3D（空图风险）');
      }
    }
    return errs;
  }

  function lintPack(pack) {
    var errs = [];
    if (!pack || typeof pack !== 'object') return ['pack 必须是对象'];
    Object.keys(pack).forEach(function (k) {
      if (PACK_TOP_KEYS.indexOf(k) < 0) {
        errs.push('pack 包含未定义的顶层字段 "' + k + '"（引擎会静默忽略；顶部大标题/胶囊/红章请写进 callouts[]）');
      }
    });
    if (pack.fullZoomDelta != null && (!isNum(pack.fullZoomDelta) || Math.abs(pack.fullZoomDelta) > 2)) errs.push('fullZoomDelta 应在 -2 到 2 之间');
    if (pack.heroFlash != null && typeof pack.heroFlash !== 'boolean') errs.push('heroFlash 必须是布尔值');
    if (pack.version !== 1) errs.push('pack.version 必须是 1');
    if (!isNum(pack.duration) || pack.duration <= 0) errs.push('pack.duration 必须是正数（秒）');
    if (pack.layout && LAYOUTS.indexOf(pack.layout) < 0) errs.push('pack.layout 只能是 full / split');
    if (pack.genre != null && GENRES.indexOf(pack.genre) < 0) errs.push('pack.genre 素材档位只能是 ' + GENRES.join(' / '));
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
        if (c.hero != null && typeof c.hero !== 'boolean') errs.push('callouts[' + i + ']：hero 必须是布尔值');
        if (c.style === 'timeline' && (!Array.isArray(c.nodes) || !c.nodes.length)) {
          errs.push('callouts[' + i + ']：timeline 必须提供 nodes');
        } else if (c.style !== 'timeline' && !c.text) {
          errs.push('callouts[' + i + ']：缺 text');
        }
      });
    }

    if (pack.soundscape!=null && (!Array.isArray(pack.soundscape)||pack.soundscape.some(function(c){
      return !c || !['surf','engine','hoist','jet','turbine','latch','wav'].includes(c.kind) ||
        !isNum(c.t0)||!isNum(c.t1)||c.t0<0||c.t1-c.t0<.01||c.t1>dur ||
        (c.gain!=null&&(!isNum(c.gain)||c.gain<0||c.gain>.4)) ||
        (c.pan!=null&&(!Array.isArray(c.pan)||c.pan.length!==2||!c.pan.every(function(x){return isNum(x)&&Math.abs(x)<=1;}))) ||
        (c.kind==='wav' && (!c.license||typeof c.src!=='string'||!/\.wav$/i.test(c.src)||/[:\\]|^\/|\.\./.test(c.src)));
    }))) errs.push('pack.soundscape 音效、音量、时间窗或授权无效');
    if (pack.terms!=null && (!Array.isArray(pack.terms) || pack.terms.some(function(x){return typeof x!=='string'||!x.trim()||x.length>18;}))) errs.push('pack.terms 需要 1–18 字的术语');
    if (pack.pip && pack.pip.pin!=null && !['tl','tr'].includes(pack.pip.pin)) errs.push('pip.pin 仅支持 tl/tr');
    if (Array.isArray(pack.media)) pack.media.forEach(function(m){
      if (m && ((m.treatment && (m.treatment!=='paper' || m.kind==='doc' || (m.highlights||[]).length)) ||
        (m.focusPoint && (m.treatment!=='paper' || !Array.isArray(m.focusPoint) || m.focusPoint.length!==2 ||
          m.focusPoint.some(function(v){return !isNum(v)||v<0||v>1;}))))) errs.push('media treatment / focusPoint 无效，不对原文或高亮素材调色裁切');
    });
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
        if (ov.kind === 'note' && (!Array.isArray(ov.bullets) || !ov.bullets.length) && !String(ov.text || '').trim()) {
          errs.push('overlays[' + ov.id + ']：note 必须提供 bullets 或非空 text');
        }
        if (ov.kind === 'fact' && !String(ov.stat || '').trim() && !String(ov.title || '').trim() && !String(ov.text || '').trim()) {
          errs.push('overlays[' + ov.id + ']：fact 必须提供 stat / title / text 之一');
        }
        if (ov.kind === 'quote' && !String(ov.text || '').trim()) {
          errs.push('overlays[' + ov.id + ']：quote 必须提供非空 text');
        }
        if (ov.kind === 'treaty' && !String(ov.title || '').trim() && (!Array.isArray(ov.bullets) || !ov.bullets.length)) {
          errs.push('overlays[' + ov.id + ']：treaty 必须提供 title 或 bullets');
        }
        if (ov.kind === 'compare') {
          if (!ov.left || !ov.right) errs.push('overlays[' + ov.id + ']：compare 必须提供 left 与 right');
          else if (!String(ov.left.head || '').trim() || !String(ov.right.head || '').trim()) {
            errs.push('overlays[' + ov.id + ']：compare 的 left/right 必须提供非空 head');
          }
        }
        if (ov.kind === 'versus') {
          if (!ov.left || !ov.right) errs.push('overlays[' + ov.id + ']：versus 必须提供 left 与 right');
          else if (!String(ov.left.head || '').trim() || !String(ov.right.head || '').trim()) {
            errs.push('overlays[' + ov.id + ']：versus 的 left/right 必须提供非空 head');
          }
          if (ov.win != null && ov.win !== 'left' && ov.win !== 'right') errs.push('overlays[' + ov.id + ']：win 只能是 left / right');
        }
        if (ov.hero != null && typeof ov.hero !== 'boolean') {
          errs.push('overlays[' + ov.id + ']：hero 必须是布尔值');
        }
        if (ov.kind === 'bar-chart') {
          if (!Array.isArray(ov.items) || !ov.items.length) errs.push('overlays[' + ov.id + ']：bar-chart 必须提供 items');
          else ov.items.forEach(function (it, ii) {
            if (!it || !String(it.label || '').trim() || !isNum(it.value)) {
              errs.push('overlays[' + ov.id + '].items[' + ii + ']：bar-chart 每项必须提供非空 label 与数值 value');
            }
          });
        }
        if (ov.kind === 'chain') {
          if (!Array.isArray(ov.steps) || ov.steps.length < 2) errs.push('overlays[' + ov.id + ']：chain 必须提供至少 2 条 steps');
          else if (ov.steps.length > 5) errs.push('overlays[' + ov.id + ']：chain steps 不宜超过 5 步');
          else ov.steps.forEach(function (st, si3) {
            if (!st || !String(st.label || '').trim()) errs.push('overlays[' + ov.id + '].steps[' + si3 + ']：缺非空 label');
          });
        }
        if (ov.kind === 'verdict' && !String(ov.title || '').trim() && !String(ov.stat || '').trim() && !String(ov.text || '').trim()) {
          errs.push('overlays[' + ov.id + ']：verdict 必须提供非空 title / stat / text 之一');
        }
        if (ov.kind === 'newspile') {
          if (!Array.isArray(ov.items) || !ov.items.length) errs.push('overlays[' + ov.id + ']：newspile 必须提供 items');
          else ov.items.forEach(function (it, ii) {
            if (!it || !String(it.head || it.text || it.label || '').trim()) {
              errs.push('overlays[' + ov.id + '].items[' + ii + ']：newspile 每项必须提供非空 head / text / label');
            }
          });
        }
        if (ov.cumulative != null && (typeof ov.cumulative !== 'boolean' || ov.kind !== 'share'))
          errs.push('overlays[' + ov.id + ']：cumulative 仅用于 share，必须是布尔值');
        if (ov.kind === 'share') {
          if (!isNum(ov.value) && (!Array.isArray(ov.segments) || !ov.segments.length)) {
            errs.push('overlays[' + ov.id + ']：share 必须提供数值 value 或 segments');
          }
          if (ov.value != null && (!isNum(ov.value) || ov.value < 0 || ov.value > 100)) {
            errs.push('overlays[' + ov.id + ']：share.value 应在 0–100');
          }
          if (Array.isArray(ov.segments)) {
            ov.segments.forEach(function (sg, sgi) {
              if (!sg || !String(sg.label || '').trim() || !isNum(sg.value) || sg.value < 0) {
                errs.push('overlays[' + ov.id + '].segments[' + sgi + ']：必须提供非空 label 与非负数值 value');
              }
            });
          }
        }
        if (ov.kind === 'rank') {
          if (!Array.isArray(ov.items) || !ov.items.length) errs.push('overlays[' + ov.id + ']：rank 必须提供 items');
          else ov.items.forEach(function (it, ii) {
            if (!it || !String(it.label || '').trim() || !isNum(it.value)) {
              errs.push('overlays[' + ov.id + '].items[' + ii + ']：rank 每项必须提供非空 label 与数值 value');
            }
          });
        }
        if (ov.kind === 'line') {
          if (!Array.isArray(ov.data) || ov.data.length < 2) {
            errs.push('overlays[' + ov.id + ']：line 必须提供至少 2 个 data 数据点');
          } else {
            ov.data.forEach(function (pt, pti) {
              if (!pt || !String(pt.label || '').trim() || !isNum(pt.value)) {
                errs.push('overlays[' + ov.id + '].data[' + pti + ']：必须提供非空 label 与数值 value');
              }
            });
            var maxIdx = ov.data.length - 1;
            if (Array.isArray(ov.bands)) {
              ov.bands.forEach(function (bd, bi) {
                if (!bd || !Number.isInteger(bd.from) || !Number.isInteger(bd.to) || bd.from < 0 || bd.to < bd.from || bd.to > maxIdx) {
                  errs.push('overlays[' + ov.id + '].bands[' + bi + ']：from/to 必须是 0..' + maxIdx + ' 的整数且 from <= to');
                }
              });
            }
            if (Array.isArray(ov.marks)) {
              ov.marks.forEach(function (mk, mi) {
                if (!mk || !Number.isInteger(mk.index) || mk.index < 0 || mk.index > maxIdx) {
                  errs.push('overlays[' + ov.id + '].marks[' + mi + ']：index 必须是 0..' + maxIdx + ' 的整数');
                }
              });
            }
          }
        }
        if (ov.kind === 'ask' && (!Array.isArray(ov.lines) || !ov.lines.some(function (l) { return String(l || '').trim(); })) && !String(ov.title || '').trim() && !String(ov.text || '').trim()) {
          errs.push('overlays[' + ov.id + ']：ask 必须提供非空 lines / title / text 之一');
        }
        if (ov.kind === 'voices') {
          if (!Array.isArray(ov.items) || !ov.items.length) errs.push('overlays[' + ov.id + ']：voices 必须提供 items');
          else ov.items.forEach(function (it, ii) {
            if (!it || !String(it.text || it.head || it.label || '').trim()) {
              errs.push('overlays[' + ov.id + '].items[' + ii + ']：voices 每项必须提供非空 text / head / label');
            }
          });
        }
        if (ov.kind === 'graph') {
          if (!Array.isArray(ov.nodes) || ov.nodes.length < 2) {
            errs.push('overlays[' + ov.id + ']：graph 必须提供至少 2 个 nodes');
          } else {
            var gIds = {};
            ov.nodes.forEach(function (nd, ni) {
              if (!nd || !nd.id) errs.push('overlays[' + ov.id + '].nodes[' + ni + ']：缺 id');
              else if (gIds[nd.id]) errs.push('overlays[' + ov.id + '].nodes id 重复：' + nd.id);
              else gIds[nd.id] = true;
              if (!nd || !String(nd.label || '').trim()) errs.push('overlays[' + ov.id + '].nodes[' + ni + ']：缺非空 label');
              if (!nd || !isNum(nd.x) || nd.x < 0 || nd.x > 100 || !isNum(nd.y) || nd.y < 0 || nd.y > 100) {
                errs.push('overlays[' + ov.id + '].nodes[' + ni + ']：x/y 应在 0–100');
              }
            });
            if (Array.isArray(ov.edges)) {
              ov.edges.forEach(function (eg, ei) {
                if (!eg || !gIds[eg.from] || !gIds[eg.to]) {
                  errs.push('overlays[' + ov.id + '].edges[' + ei + ']：from/to 必须引用已存在的 node.id');
                }
              });
            }
          }
        }
        if (ov.kind === 'wall') {
          if (!Array.isArray(ov.cards) || ov.cards.length < 2) errs.push('overlays[' + ov.id + ']：wall 必须提供至少 2 张 cards');
          else if (ov.cards.length > 4) errs.push('overlays[' + ov.id + ']：wall cards 不宜超过 4 张');
          else ov.cards.forEach(function (cd, ci2) {
            if (!cd || !String(cd.word || '').trim()) errs.push('overlays[' + ov.id + '].cards[' + ci2 + ']：缺非空 word');
          });
        }
        if (ov.kind === 'tree') {
          if (!ov.root || !String(ov.root.label || '').trim()) errs.push('overlays[' + ov.id + ']：tree 必须提供 root.label');
          else if (!Array.isArray(ov.root.children) || !ov.root.children.length) {
            errs.push('overlays[' + ov.id + ']：tree.root 必须提供至少 1 个 children 分支');
          } else {
            ov.root.children.forEach(function (ch, chi) {
              if (!ch || !String(ch.label || '').trim()) errs.push('overlays[' + ov.id + '].root.children[' + chi + ']：缺非空 label');
              if (ch && Array.isArray(ch.children)) {
                ch.children.forEach(function (ch2, chi2) {
                  if (!ch2 || !String(ch2.label || '').trim()) errs.push('overlays[' + ov.id + '].root.children[' + chi + '].children[' + chi2 + ']：缺非空 label');
                });
              }
            });
          }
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

    if (pack.mediaPolicy && pack.mediaPolicy.noFrameOverMap && Array.isArray(pack.media)) {
      pack.media.forEach(function (m, i) {
        if (m && (m.layout || 'frame') === 'frame') {
          errs.push('media[' + (m.id || i) + ']：mediaPolicy.noFrameOverMap 已开启，禁止使用居中遮挡地图的 layout="frame"（请改用 inset / dock / full）');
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
      if (pack.pip.morph != null && typeof pack.pip.morph !== 'boolean') errs.push('pip.morph 必须是布尔值');
      if (pack.pip.widthPct != null && (!isNum(pack.pip.widthPct) || pack.pip.widthPct < 0.12 || pack.pip.widthPct > 0.45)) {
        errs.push('pip.widthPct 应在 0.12–0.45');
      }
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
        if (MEDIA_KINDS.indexOf(m.kind) < 0) errs.push(tag + '：kind 只能是 clip / photo / doc');
        if (typeof m.src !== 'string' || !m.src) errs.push(tag + '：缺 src');
        if (MEDIA_LAYOUTS.indexOf(m.layout) < 0) errs.push(tag + '：layout 只能是 frame / full / backdrop / pip / inset / dock');
        if (m.transition != null && MEDIA_TRANSITIONS.indexOf(m.transition) < 0) errs.push(tag + '：transition 只能是 fade / cut');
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
        if (m.imgSize != null && (!Array.isArray(m.imgSize) || m.imgSize.length !== 2 || !isNum(m.imgSize[0]) || !isNum(m.imgSize[1]) || m.imgSize[0] <= 0 || m.imgSize[1] <= 0)) {
          errs.push(tag + '：imgSize 必须是两个正数 [w, h]');
        }
        if (m.highlights != null) {
          if (!Array.isArray(m.highlights)) errs.push(tag + '：highlights 必须是数组');
          else m.highlights.forEach(function (hl, hi) {
            if (!hl || typeof hl !== 'object' || !isNum(hl.t0) || !isNum(hl.t1) || hl.t1 <= hl.t0) {
              errs.push(tag + '.highlights[' + hi + ']：t0/t1 不合法');
            }
            if (!hl || !Array.isArray(hl.rect) || hl.rect.length !== 4 || hl.rect.some(function (v) { return !isNum(v) || v < 0; })) {
              errs.push(tag + '.highlights[' + hi + ']：rect 必须是 4 个非负数 [x,y,w,h]');
            }
            else {
              var norm = hl.rect.every(function (v) { return v <= 1.001; });
              var dim = norm ? [1, 1] : m.imgSize;
              if (!(hl.rect[2] > 0 && hl.rect[3] > 0) || (dim &&
                (hl.rect[0] + hl.rect[2] > dim[0] + 1e-6 || hl.rect[1] + hl.rect[3] > dim[1] + 1e-6)))
                errs.push(tag + '.highlights[' + hi + ']：荧光笔超出原图或面积为零');
              if (hl.t0 < m.t0 || hl.t1 > m.t1) errs.push(tag + '.highlights[' + hi + ']：荧光笔时间超出素材');
            }
            if (hl && hl.spot != null && typeof hl.spot !== 'boolean') {
              errs.push(tag + '.highlights[' + hi + ']：spot 必须是布尔值');
            }
          });
        }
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
    '.mp-split .mp-cap-wrap{bottom:auto;top:var(--mp-dock-top, var(--mp-split-top,64%));transform:translate(-50%,-50%)}' +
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
    '.mp-ov[data-slot=bl]{left:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*215 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*430)}' +
    '.mp-ov[data-slot=br]{right:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*215 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*430)}' +
    '.mp-ov[data-slot=bottom]{left:50%;bottom:calc(var(--mp-u)*215 + var(--mp-safe-b,0px));width:calc(var(--mp-u)*780)}' +
    '.mp-ov[data-slot=center]{left:50%;top:44%;width:calc(var(--mp-u)*660)}' +
    '.mp-ov[data-kind=bar-chart][data-slot=bl],.mp-ov[data-kind=bar-chart][data-slot=tl]{width:calc(var(--mp-u)*470)}' +
    '.mp-ov[data-kind=treaty][data-slot=bl],.mp-ov[data-kind=treaty][data-slot=tl]{width:calc(var(--mp-u)*475)}' +
    // split 模式下，地图底边在 --mp-split-bot 处（9:16 默认 50%，3:4 默认 36%），bl/br/bottom 自动锚到地图底边上方
    '.mp-split .mp-ov[data-slot=bl],.mp-split .mp-ov[data-slot=br],.mp-split .mp-ov[data-slot=bottom]{bottom:calc(var(--mp-split-bot,36%) + var(--mp-u)*42)}' +
    '.mp-split .mp-ov[data-slot=center]{top:var(--mp-split-mid,34%)}' +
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
    // 底角出处脚注 + hero 最重一镜金光外框
    '.mp-ov-src{font-size:calc(var(--mp-u)*16);color:rgba(245,235,214,.58);margin-top:calc(var(--mp-u)*8);text-align:right;letter-spacing:.03em}' +
    '.mp-ov[data-hero="1"]{border:calc(var(--mp-u)*2.8) solid #ffd447;' +
    'box-shadow:0 calc(var(--mp-u)*12) calc(var(--mp-u)*34) rgba(0,0,0,.6),0 0 calc(var(--mp-u)*28) rgba(255,212,71,.34),inset 0 0 0 calc(var(--mp-u)*2) rgba(255,212,71,.24)}' +
    '.mp-hero-flash{position:absolute;inset:0;pointer-events:none;z-index:9;display:none;' +
    'background:radial-gradient(circle at 50% 44%,rgba(255,222,115,.44) 0%,rgba(255,196,54,.14) 55%,rgba(0,0,0,0) 100%)}' +
    // versus 左右对撞对比卡（借鉴 vpro vp-versus，融入暖羊皮纸+深墨金体系）
    '.mp-ov[data-kind=versus][data-slot=tl],.mp-ov[data-kind=versus][data-slot=tr],' +
    '.mp-ov[data-kind=versus][data-slot=bl],.mp-ov[data-kind=versus][data-slot=br]{width:calc(var(--mp-u)*520)}' +
    '.mp-ov[data-kind=versus][data-slot=bottom],.mp-ov[data-kind=versus][data-slot=center]{width:calc(var(--mp-u)*820)}' +
    '.mp-vs-grid{display:grid;grid-template-columns:1fr auto 1fr;align-items:stretch;gap:calc(var(--mp-u)*10)}' +
    '.mp-vs-col{position:relative;padding:calc(var(--mp-u)*12) calc(var(--mp-u)*14);border-radius:calc(var(--mp-u)*9);' +
    'background:rgba(255,255,255,.05);border:calc(var(--mp-u)*1.5) solid rgba(255,244,214,.14);border-top:calc(var(--mp-u)*4.5) solid #ffd447}' +
    '.mp-vs-col[data-win="1"]{background:linear-gradient(160deg,rgba(255,212,71,.16) 0%,rgba(184,37,30,.12) 100%);' +
    'border-color:rgba(255,212,71,.88);box-shadow:0 0 calc(var(--mp-u)*16) rgba(255,212,71,.22)}' +
    '.mp-vs-col[data-lose="1"]{opacity:.72}' +
    '.mp-vs-badge{position:absolute;right:calc(var(--mp-u)*8);top:calc(var(--mp-u)*8);padding:calc(var(--mp-u)*2) calc(var(--mp-u)*8);' +
    'border-radius:calc(var(--mp-u)*4);background:#ffd447;color:#1e1610;font-weight:900;font-size:calc(var(--mp-u)*15)}' +
    '.mp-vs-head{font-weight:900;font-size:calc(var(--mp-u)*22);color:#fff8ec;margin-bottom:calc(var(--mp-u)*4);padding-right:calc(var(--mp-u)*44)}' +
    '.mp-vs-val{font-weight:900;font-size:calc(var(--mp-u)*40);line-height:1.1;color:#ffd447;font-variant-numeric:tabular-nums;margin:calc(var(--mp-u)*4) 0}' +
    '.mp-vs-sub{font-size:calc(var(--mp-u)*17);color:rgba(245,235,214,.74);margin-bottom:calc(var(--mp-u)*4)}' +
    '.mp-vs-bul{font-size:calc(var(--mp-u)*18);line-height:1.4;color:rgba(247,240,223,.9);margin-top:calc(var(--mp-u)*3)}' +
    '.mp-vs-mid{display:flex;align-items:center;justify-content:center}' +
    '.mp-vs-emblem{width:calc(var(--mp-u)*50);height:calc(var(--mp-u)*50);border-radius:50%;' +
    'background:linear-gradient(135deg,#c92a22,#8f1812);border:calc(var(--mp-u)*2) solid #ffd447;' +
    'color:#fff8ec;font-weight:900;font-size:calc(var(--mp-u)*20);display:flex;align-items:center;justify-content:center;' +
    'box-shadow:0 calc(var(--mp-u)*4) calc(var(--mp-u)*12) rgba(0,0,0,.45)}' +
    // chain 因果链推进卡（借鉴 vpro vp-chain，支持横/竖自适应与逐节点点亮）
    '.mp-ov[data-kind=chain][data-slot=bottom],.mp-ov[data-kind=chain][data-slot=center]{width:calc(var(--mp-u)*860)}' +
    '.mp-chain-list{display:flex;flex-direction:column;gap:calc(var(--mp-u)*6);align-items:stretch}' +
    '.mp-ov[data-kind=chain][data-slot=bottom] .mp-chain-list,.mp-ov[data-kind=chain][data-slot=center] .mp-chain-list{' +
    'flex-direction:row;align-items:center;gap:calc(var(--mp-u)*6)}' +
    '.mp-chain-step{flex:1;min-width:0;padding:calc(var(--mp-u)*9) calc(var(--mp-u)*12);border-radius:calc(var(--mp-u)*8);' +
    'background:rgba(255,255,255,.04);border:calc(var(--mp-u)*1.5) solid rgba(255,244,214,.14);opacity:.36;transform:scale(.96)}' +
    '.mp-chain-step[data-lit="1"]{opacity:1;transform:scale(1);background:rgba(255,212,71,.12);border-color:rgba(255,212,71,.82);' +
    'box-shadow:0 calc(var(--mp-u)*4) calc(var(--mp-u)*14) rgba(255,212,71,.16)}' +
    '.mp-chain-top{display:flex;align-items:center;gap:calc(var(--mp-u)*6);margin-bottom:calc(var(--mp-u)*3)}' +
    '.mp-chain-num{padding:calc(var(--mp-u)*1) calc(var(--mp-u)*7);border-radius:calc(var(--mp-u)*4);' +
    'background:#ffd447;color:#1f1710;font-weight:900;font-size:calc(var(--mp-u)*16);font-variant-numeric:tabular-nums}' +
    '.mp-chain-lbl{font-weight:800;font-size:calc(var(--mp-u)*20);color:#fff8ec;line-height:1.25}' +
    '.mp-chain-val{font-weight:900;font-size:calc(var(--mp-u)*24);color:#ffd447;margin-top:calc(var(--mp-u)*2)}' +
    '.mp-chain-sub{font-size:calc(var(--mp-u)*17);color:rgba(245,235,214,.76);margin-top:calc(var(--mp-u)*2);line-height:1.35}' +
    '.mp-chain-arr{flex:none;text-align:center;color:#ffd447;font-weight:900;font-size:calc(var(--mp-u)*22);line-height:1;opacity:.35}' +
    '.mp-chain-arr[data-lit="1"]{opacity:1}' +
    // verdict 权威结论/高潮定调卡（借鉴 vpro vp-verdict + vp-number）
    '.mp-ov[data-kind=verdict]{text-align:center;padding:calc(var(--mp-u)*20) calc(var(--mp-u)*26);' +
    'background:linear-gradient(165deg,rgba(36,27,20,.96) 0%,rgba(18,14,11,.97) 100%);' +
    'border:calc(var(--mp-u)*2.4) solid rgba(255,212,71,.82);' +
    'box-shadow:0 calc(var(--mp-u)*14) calc(var(--mp-u)*36) rgba(0,0,0,.62),inset 0 0 0 calc(var(--mp-u)*4) rgba(255,212,71,.14)}' +
    '.mp-ov[data-kind=verdict][data-slot=center],.mp-ov[data-kind=verdict][data-slot=bottom]{width:calc(var(--mp-u)*800)}' +
    '.mp-verd-stat{font-family:"Noto Serif SC",serif;font-weight:900;font-size:calc(var(--mp-u)*64);line-height:1.06;' +
    'color:#ffd447;font-variant-numeric:tabular-nums;text-shadow:0 calc(var(--mp-u)*4) calc(var(--mp-u)*18) rgba(255,212,71,.34);margin:calc(var(--mp-u)*4) 0}' +
    '.mp-verd-title{font-family:"Noto Serif SC",serif;font-weight:900;font-size:calc(var(--mp-u)*38);line-height:1.22;color:#fff8ec;letter-spacing:.04em}' +
    '.mp-verd-rule{height:calc(var(--mp-u)*3);margin:calc(var(--mp-u)*12) auto;width:0;' +
    'background:linear-gradient(90deg,rgba(255,212,71,0) 0%,#ffd447 50%,rgba(255,212,71,0) 100%)}' +
    '.mp-verd-line{font-size:calc(var(--mp-u)*24);font-weight:700;line-height:1.45;color:#f7f0df;margin-top:calc(var(--mp-u)*5)}' +
    '.mp-verd-line span[data-accent=gold]{color:#ffd447}.mp-verd-line span[data-accent=red]{color:#ff5247}.mp-verd-line span[data-accent=cyan]{color:#5ce1ff}' +
    // newspile 新闻/史料堆叠卡（借鉴 vpro vp-newspile，羊皮纸剪报质感 + 交替倾角 + 朱红盖章）
    '.mp-ov[data-kind=newspile]{background:transparent;border:0;box-shadow:none;padding:calc(var(--mp-u)*6)}' +
    '.mp-ov[data-kind=newspile][data-slot=center],.mp-ov[data-kind=newspile][data-slot=bottom]{width:calc(var(--mp-u)*780)}' +
    '.mp-np-stack{position:relative;display:flex;flex-direction:column;gap:calc(var(--mp-u)*-8);padding:calc(var(--mp-u)*6) calc(var(--mp-u)*10)}' +
    '.mp-np-card{position:relative;background:linear-gradient(180deg,#fbf3e0 0%,#eee0be 100%);color:#241a12;' +
    'border:calc(var(--mp-u)*2) solid #6e522f;border-left:calc(var(--mp-u)*6) solid #b8251e;border-radius:calc(var(--mp-u)*8);' +
    'padding:calc(var(--mp-u)*11) calc(var(--mp-u)*16);box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*20) rgba(0,0,0,.44)}' +
    '.mp-np-meta{display:flex;justify-content:space-between;align-items:center;margin-bottom:calc(var(--mp-u)*4)}' +
    '.mp-np-src{font-weight:900;font-size:calc(var(--mp-u)*16);color:#9e2018;letter-spacing:.06em}' +
    '.mp-np-date{font-size:calc(var(--mp-u)*15);color:#6e583e;font-weight:700}' +
    '.mp-np-head{font-family:"Noto Serif SC",serif;font-weight:900;font-size:calc(var(--mp-u)*24);line-height:1.3;color:#1f160f}' +
    '.mp-np-stamp{position:absolute;right:calc(var(--mp-u)*16);bottom:calc(var(--mp-u)*-6);z-index:4;' +
    'padding:calc(var(--mp-u)*6) calc(var(--mp-u)*22);background:rgba(184,29,24,.94);color:#fff8ec;' +
    'border:calc(var(--mp-u)*3) solid #ffd447;border-radius:calc(var(--mp-u)*7);font-family:"Noto Serif SC",serif;' +
    'font-weight:900;font-size:calc(var(--mp-u)*32);letter-spacing:.1em;box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*22) rgba(0,0,0,.5)}' +
    // share 环形占比图（借鉴 vpro vp-share）
    '.mp-ov[data-kind=share][data-slot=tl],.mp-ov[data-kind=share][data-slot=tr],.mp-ov[data-kind=share][data-slot=bl],.mp-ov[data-kind=share][data-slot=br]{width:calc(var(--mp-u)*450)}' +
    '.mp-ov[data-kind=share][data-slot=bottom],.mp-ov[data-kind=share][data-slot=center]{width:calc(var(--mp-u)*660)}' +
    '.mp-sh-body{display:flex;align-items:center;gap:calc(var(--mp-u)*18)}' +
    '.mp-sh-svg{width:calc(var(--mp-u)*168);height:calc(var(--mp-u)*168);flex:none}' +
    '.mp-sh-info{flex:1;min-width:0}' +
    '.mp-sh-lbl{font-weight:900;font-size:calc(var(--mp-u)*25);color:#fff8ec;line-height:1.25}' +
    '.mp-sh-legend{display:flex;flex-direction:column;gap:calc(var(--mp-u)*6);margin-top:calc(var(--mp-u)*8)}' +
    '.mp-sh-leg{display:flex;align-items:center;gap:calc(var(--mp-u)*8);font-size:calc(var(--mp-u)*18);color:#f3e8d0;font-weight:700}' +
    '.mp-sh-dot{width:calc(var(--mp-u)*11);height:calc(var(--mp-u)*11);border-radius:50%;flex:none}' +
    // rank 排行榜横条卡（借鉴 vpro vp-rank）
    '.mp-ov[data-kind=rank][data-slot=bottom],.mp-ov[data-kind=rank][data-slot=center]{width:calc(var(--mp-u)*780)}' +
    '.mp-ov[data-kind=rank][data-slot=tl],.mp-ov[data-kind=rank][data-slot=bl]{width:calc(var(--mp-u)*500)}' +
    '.mp-rk-list{display:flex;flex-direction:column;gap:calc(var(--mp-u)*8)}' +
    '.mp-rk-row{display:grid;grid-template-columns:calc(var(--mp-u)*42) calc(var(--mp-u)*142) 1fr auto;align-items:center;gap:calc(var(--mp-u)*10);' +
    'padding:calc(var(--mp-u)*7) calc(var(--mp-u)*10);border-radius:calc(var(--mp-u)*7);background:rgba(255,255,255,.04);' +
    'border:calc(var(--mp-u)*1.2) solid rgba(255,244,214,.08)}' +
    '.mp-rk-row[data-hl="1"]{background:linear-gradient(90deg,rgba(255,212,71,.18),rgba(184,37,30,.12));' +
    'border-color:rgba(255,212,71,.82);box-shadow:0 0 calc(var(--mp-u)*14) rgba(255,212,71,.18)}' +
    '.mp-rk-no{font-weight:900;font-size:calc(var(--mp-u)*18);text-align:center;padding:calc(var(--mp-u)*2) 0;border-radius:calc(var(--mp-u)*4);' +
    'background:rgba(255,255,255,.1);color:#e8dcc4;font-variant-numeric:tabular-nums}' +
    '.mp-rk-row[data-hl="1"] .mp-rk-no{background:#ffd447;color:#1e1610}' +
    '.mp-rk-lbl{font-weight:800;font-size:calc(var(--mp-u)*20);color:#fff8ec;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.mp-rk-track{height:calc(var(--mp-u)*14);border-radius:calc(var(--mp-u)*4);background:rgba(255,255,255,.09);overflow:hidden}' +
    '.mp-rk-fill{height:100%;width:0;border-radius:calc(var(--mp-u)*4)}' +
    '.mp-rk-val{font-weight:900;font-size:calc(var(--mp-u)*20);color:#ffd447;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    // line 独立走势折线图（借鉴 vpro vp-line）
    '.mp-ov[data-kind=line][data-slot=bottom],.mp-ov[data-kind=line][data-slot=center]{width:calc(var(--mp-u)*800)}' +
    '.mp-ov[data-kind=line][data-slot=tl],.mp-ov[data-kind=line][data-slot=bl]{width:calc(var(--mp-u)*520)}' +
    '.mp-line-svg{display:block;width:100%;height:auto;overflow:visible}' +
    // ask 悬念提问卡（借鉴 vpro vp-ask，巨型水印问号 + 居中大字）
    '.mp-ov[data-kind=ask]{position:absolute;overflow:hidden;text-align:center;padding:calc(var(--mp-u)*22) calc(var(--mp-u)*28);' +
    'border:calc(var(--mp-u)*2.2) solid rgba(255,212,71,.78)}' +
    '.mp-ov[data-kind=ask][data-slot=center],.mp-ov[data-kind=ask][data-slot=bottom]{width:calc(var(--mp-u)*780)}' +
    '.mp-ask-qm{position:absolute;right:calc(var(--mp-u)*16);top:calc(var(--mp-u)*-26);font-family:"Noto Serif SC",serif;' +
    'font-weight:900;font-size:calc(var(--mp-u)*190);line-height:1;color:rgba(255,212,71,.12);pointer-events:none}' +
    '.mp-ask-line{position:relative;z-index:1;font-family:"Noto Serif SC",serif;font-weight:900;font-size:calc(var(--mp-u)*34);' +
    'line-height:1.34;color:#fff8ec;margin:calc(var(--mp-u)*4) 0}' +
    '.mp-ask-line span[data-accent=gold]{color:#ffd447}.mp-ask-line span[data-accent=red]{color:#ff5247}.mp-ask-line span[data-accent=cyan]{color:#5ce1ff}' +
    // voices 多方表态 + 反转压制卡（借鉴 vpro vp-voices）
    '.mp-ov[data-kind=voices][data-slot=bottom],.mp-ov[data-kind=voices][data-slot=center]{width:calc(var(--mp-u)*800)}' +
    '.mp-ov[data-kind=voices][data-slot=tl],.mp-ov[data-kind=voices][data-slot=bl]{width:calc(var(--mp-u)*500)}' +
    '.mp-vc-list{display:flex;flex-direction:column;gap:calc(var(--mp-u)*8)}' +
    '.mp-vc-item{display:flex;align-items:flex-start;gap:calc(var(--mp-u)*10);padding:calc(var(--mp-u)*9) calc(var(--mp-u)*12);' +
    'border-radius:calc(var(--mp-u)*8);background:rgba(255,255,255,.06);border-left:calc(var(--mp-u)*4) solid #ffd447}' +
    '.mp-vc-who{flex:none;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*10);border-radius:calc(var(--mp-u)*4);' +
    'background:rgba(255,212,71,.18);color:#ffd447;font-weight:900;font-size:calc(var(--mp-u)*18);white-space:nowrap}' +
    '.mp-vc-txt{font-size:calc(var(--mp-u)*20);line-height:1.38;color:#f7f0df;font-weight:700}' +
    '.mp-vc-deny{margin-top:calc(var(--mp-u)*10);padding:calc(var(--mp-u)*9) calc(var(--mp-u)*16);border-radius:calc(var(--mp-u)*7);' +
    'background:linear-gradient(90deg,#a8201a,#c93129);border:calc(var(--mp-u)*1.5) solid #ffd447;color:#fff8ec;' +
    'font-weight:900;font-size:calc(var(--mp-u)*22);text-align:center;letter-spacing:.04em;' +
    'box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*18) rgba(168,32,26,.45)}' +
    // graph 势力/同盟/供应链关系网络图（借鉴 xiaolin graph6）
    '.mp-ov[data-kind=graph][data-slot=bottom],.mp-ov[data-kind=graph][data-slot=center]{width:calc(var(--mp-u)*840)}' +
    '.mp-ov[data-kind=graph][data-slot=tl],.mp-ov[data-kind=graph][data-slot=bl]{width:calc(var(--mp-u)*540)}' +
    '.mp-graph-svg{display:block;width:100%;height:auto;overflow:visible}' +
    // wall 多原因聚焦卡片墙（借鉴 xiaolin wall，讲到哪张点亮放大、其余压暗）
    '.mp-ov[data-kind=wall][data-slot=bottom],.mp-ov[data-kind=wall][data-slot=center]{width:calc(var(--mp-u)*860)}' +
    '.mp-ov[data-kind=wall][data-slot=tl],.mp-ov[data-kind=wall][data-slot=bl]{width:calc(var(--mp-u)*540)}' +
    '.mp-wall-grid{display:grid;gap:calc(var(--mp-u)*12);align-items:stretch}' +
    '.mp-wall-card{position:relative;padding:calc(var(--mp-u)*14) calc(var(--mp-u)*12);border-radius:calc(var(--mp-u)*10);' +
    'background:rgba(255,255,255,.05);border:calc(var(--mp-u)*1.8) solid rgba(255,244,214,.16);' +
    'border-top:calc(var(--mp-u)*4.5) solid #64748b;text-align:center;opacity:.42;transform:scale(.95)}' +
    '.mp-wall-card[data-focus="1"]{opacity:1;transform:scale(1.03);' +
    'background:linear-gradient(165deg,rgba(255,212,71,.20) 0%,rgba(184,37,30,.12) 100%);' +
    'border-color:rgba(255,212,71,.92);border-top-color:#ffd447;' +
    'box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*22) rgba(0,0,0,.45),0 0 calc(var(--mp-u)*18) rgba(255,212,71,.22)}' +
    '.mp-wall-tag{display:inline-block;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*9);border-radius:calc(var(--mp-u)*4);' +
    'background:rgba(255,212,71,.16);color:#ffd447;font-weight:900;font-size:calc(var(--mp-u)*16);letter-spacing:.05em;margin-bottom:calc(var(--mp-u)*6)}' +
    '.mp-wall-card[data-focus="1"] .mp-wall-tag{background:#ffd447;color:#1e1610}' +
    '.mp-wall-word{font-family:"Noto Serif SC",serif;font-weight:900;font-size:calc(var(--mp-u)*32);line-height:1.18;color:#fff8ec}' +
    '.mp-wall-badge{display:inline-block;margin-top:calc(var(--mp-u)*5);padding:calc(var(--mp-u)*1) calc(var(--mp-u)*8);' +
    'border-radius:calc(var(--mp-u)*4);background:#b8251e;color:#fff8ec;font-weight:800;font-size:calc(var(--mp-u)*16)}' +
    '.mp-wall-sub{font-size:calc(var(--mp-u)*18);line-height:1.38;color:rgba(245,235,214,.86);margin-top:calc(var(--mp-u)*6);font-weight:700}' +
    // tree 行政/编制/条款树状拆解图（借鉴 xiaolin tree6）
    '.mp-ov[data-kind=tree][data-slot=bottom],.mp-ov[data-kind=tree][data-slot=center]{width:calc(var(--mp-u)*840)}' +
    '.mp-ov[data-kind=tree][data-slot=tl],.mp-ov[data-kind=tree][data-slot=bl]{width:calc(var(--mp-u)*540)}' +
    '.mp-tree-svg{display:block;width:100%;height:auto;overflow:visible}' +
    // 分屏口播底区（layout === 'split'，顶部柔光过渡到深炭演播室背景，不留生硬横线）
    '.mp-talk-zone{position:absolute;left:0;right:0;top:var(--mp-dock-top, var(--mp-split-top,64%));bottom:var(--mp-safe-b,0px);z-index:2;' +
    'background:radial-gradient(ellipse at 50% 42%,#342c26 0%,#1f1a16 68%,#15120f 100%);' +
    'box-shadow:0 calc(var(--mp-u)*-18) calc(var(--mp-u)*32) rgba(21,18,15,.85);' +
    'display:flex;align-items:center;justify-content:center;' +
    'padding-top:calc(var(--mp-u)*34);padding-bottom:calc(var(--mp-u)*48);box-sizing:border-box}' +
    '.mp-talk-slot{position:relative;height:86%;aspect-ratio:3/3.4;border-radius:calc(var(--mp-u)*14);overflow:hidden;' +
    'border:calc(var(--mp-u)*2) solid rgba(244,197,66,.35);background:#251f1b;box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.5)}' +
    '.mp-talk-slot video,.mp-talk-slot img{width:100%;height:100%;object-fit:cover;display:block}' +
    // full 模式悬浮口播小窗（与 window / morph 统一 border-box 与 3u 金边，保证 0.4s 变形落点零像素跳变）
    '.mp-pip{position:absolute;display:none;z-index:8;overflow:hidden;box-sizing:border-box;border:calc(var(--mp-u)*3) solid rgba(244,197,66,.88);' +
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
    // 实拍/档案素材层 media[]（带标注与署名；clip 为帧序列，photo 为静态图，doc 为档案报刊截图）
    '.mp-media{position:absolute;display:none;flex-direction:column;overflow:hidden;z-index:4;box-sizing:border-box}' +
    '.mp-media[data-layout=full]{inset:0;z-index:3;background:#0d0b09}' +
    '.mp-media[data-layout=full]::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:2;' +
    'background:linear-gradient(to bottom,rgba(14,11,8,.46) 0%,rgba(14,11,8,0) 16%,rgba(14,11,8,0) 72%,rgba(14,11,8,.72) 100%)}' +
    '.mp-media[data-layout=backdrop]{inset:0;z-index:1}' +
    '.mp-media[data-layout=backdrop]::after{content:"";position:absolute;inset:0;background:rgba(12,10,8,.58)}' +
    '.mp-media[data-layout=frame]{left:50%;top:45%;transform:translate(-50%,-50%);width:84%;height:44%;z-index:4;' +
    'border:calc(var(--mp-u)*3) solid rgba(244,197,66,.85);border-radius:calc(var(--mp-u)*10);' +
    'box-shadow:0 calc(var(--mp-u)*10) calc(var(--mp-u)*28) rgba(0,0,0,.55);background:#14110e}' +
    '.mp-media[data-layout=pip]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*168);width:30%;height:24%;z-index:4;' +
    'border:calc(var(--mp-u)*2) solid rgba(244,197,66,.75);border-radius:calc(var(--mp-u)*10);background:#14110e}' +
    // 2档：地图空白角轻贴片 inset（暖纸细金边轻卡片，0遮挡主路线，底部主持人稳驻不动；4:3 照片 50% 宽 / 16:9 动态实拍 56% 宽，支持 widthPct 按空角大小微调）
    '.mp-media[data-layout=inset]{width:50%;height:auto;aspect-ratio:4/3;z-index:5;padding:calc(var(--mp-u)*7);' +
    'background:#f5ebd4;border:calc(var(--mp-u)*2.2) solid rgba(212,172,82,.92);border-radius:calc(var(--mp-u)*10);' +
    'box-shadow:0 calc(var(--mp-u)*12) calc(var(--mp-u)*28) rgba(14,22,30,.42)}' +
    '.mp-media[data-layout=inset][data-kind=clip]{width:56%;aspect-ratio:16/9}' +
    '.mp-media[data-layout=inset][data-pos=bl]{left:calc(var(--mp-u)*18);bottom:calc(var(--mp-split-bot,38%) + var(--mp-u)*66)}' +
    '.mp-media[data-layout=inset][data-pos=br]{right:calc(var(--mp-u)*18);bottom:calc(var(--mp-split-bot,38%) + var(--mp-u)*66)}' +
    '.mp-media[data-layout=inset][data-pos=tl]{left:calc(var(--mp-u)*18);top:calc(var(--mp-u)*108)}' +
    '.mp-media[data-layout=inset][data-pos=tr]{right:calc(var(--mp-u)*18);top:calc(var(--mp-u)*108)}' +
    '.mp-media[data-layout=inset] .mp-media-stage{border-radius:calc(var(--mp-u)*5)}' +
    '.mp-media[data-layout=inset] .mp-media-label{left:calc(var(--mp-u)*14);top:calc(var(--mp-u)*12);bottom:auto;transform:none;' +
    'background:rgba(36,28,20,.88);border-left:0;border:calc(var(--mp-u)*1.2) solid rgba(235,194,92,.65);border-radius:calc(var(--mp-u)*5);' +
    'padding:calc(var(--mp-u)*3) calc(var(--mp-u)*11);font-size:calc(var(--mp-u)*16);color:#ffe494;white-space:nowrap}' +
    '.mp-media[data-layout=inset] .mp-media-credit{display:none}' +
    // 3档A：底部停靠实拍/档案 dock（默认 38%，支持 --mp-dock-top 双向自适应幕布升降，吃掉地图空白或退让露图；上地图 0 遮挡）
    '.mp-media[data-layout=dock]{left:0;right:0;top:var(--mp-dock-top, var(--mp-split-top,62%));bottom:0;z-index:5;' +
    'background:linear-gradient(180deg,#1a1612 0%,#120f0c 100%);' +
    'border-top:calc(var(--mp-u)*3) solid rgba(244,197,66,.88);' +
    'padding:0;box-shadow:0 calc(var(--mp-u)*-8) calc(var(--mp-u)*24) rgba(0,0,0,.45)}' +
    '.mp-media[data-layout=dock] .mp-media-stage{width:100%;height:100%;display:flex;align-items:center;justify-content:center}' +
    '.mp-media[data-layout=dock] .mp-media-label{left:calc(var(--mp-u)*20);top:auto;bottom:calc(var(--mp-safe-b,0px) + var(--mp-u)*58);border-radius:calc(var(--mp-u)*5);' +
    'background:rgba(24,18,13,.86);font-size:calc(var(--mp-u)*20);padding:calc(var(--mp-u)*5) calc(var(--mp-u)*14)}' +
    '.mp-media[data-layout=dock] .mp-media-credit{right:calc(var(--mp-u)*16);bottom:calc(var(--mp-safe-b,0px) + var(--mp-u)*52);border-radius:calc(var(--mp-u)*4)}' +
    // 3档B：底部 38% 重型版式组件 dock + 2档自适应地图空区版式组件 auto（共用暖羊皮纸高可读质感，消除底部留黑与地图空旷）
    '.mp-ov[data-slot=dock]{left:calc(var(--mp-u)*32)!important;right:calc(var(--mp-u)*32)!important;width:auto!important;' +
    'top:calc(var(--mp-split-top,62%) + (100% - var(--mp-split-top,62%)) * 0.5 + var(--mp-u)*8)!important;bottom:auto!important;' +
    'transform:translateY(-50%)!important;z-index:6;padding:calc(var(--mp-u)*28) calc(var(--mp-u)*24)!important}' +
    '.mp-ov[data-slot=auto]{bottom:auto!important;right:auto!important;z-index:6;padding:calc(var(--mp-u)*20) calc(var(--mp-u)*24)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]){border-radius:calc(var(--mp-u)*16)!important;' +
    'background:linear-gradient(180deg,#f7efdd 0%,#ece0c4 100%)!important;color:#241b12!important;' +
    'border:calc(var(--mp-u)*2.5) solid #d6a948!important;box-shadow:0 calc(var(--mp-u)*14) calc(var(--mp-u)*36) rgba(0,0,0,.44)!important;' +
    'font-variant-numeric:tabular-nums;overflow-wrap:anywhere;text-wrap:pretty;transform-origin:center;line-height:1.34}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-ov-title,.mp-cmp-col,.mp-vs-col,.mp-chain-step,.mp-rk-lbl,.mp-wall-card,.mp-vc-item){min-width:0;white-space:normal}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-ov-kicker,.mp-sh-num,.mp-rk-val){flex-shrink:0;white-space:nowrap}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-vs-val,.mp-chain-val,.mp-fact-stat,.mp-verd-stat){letter-spacing:-.01em;line-height:1.15}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-cmp-item,.mp-vs-bul,.mp-rk-lbl,.mp-sh-leg,.mp-vc-txt,.mp-note-line,.mp-ov-text){font-size:calc(var(--mp-u)*25);line-height:1.36}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-barchart-svg,.mp-line-svg,.mp-graph-svg,.mp-tree-svg){display:block;max-height:var(--mp-plot-max);margin:auto;text-rendering:geometricPrecision}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-np-stack{gap:calc(var(--mp-u)*10)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-np-card{box-shadow:0 2px 4px #241a1220;border-color:#cfbd98;border-left-color:#9e2018}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-np-src,.mp-np-date,.mp-quote-src,.mp-vc-who){font-size:calc(var(--mp-u)*21)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-cmp-head,.mp-vs-head,.mp-chain-lbl,.mp-np-head,.mp-quote-txt){font-size:calc(var(--mp-u)*29)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-tr-line,.mp-rk-val,.mp-chain-arr){font-size:calc(var(--mp-u)*26)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) :is(.mp-vs-col,.mp-cmp-col,.mp-chain-step){padding:calc(var(--mp-u)*18)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-top{flex-direction:column;align-items:center;gap:calc(var(--mp-u)*10)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-body{justify-content:center;gap:calc(var(--mp-u)*54)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-info{flex:0 1 auto}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto])[data-kind=fact],.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-step{text-align:center}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-fact-list{justify-content:center}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-text{margin-top:calc(var(--mp-u)*10)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-num{fill:#84291b}.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-svg{width:calc(var(--mp-u)*220);height:calc(var(--mp-u)*220)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:calc(var(--mp-u)*12);margin-bottom:calc(var(--mp-u)*14)}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-kicker{background:#241c14!important;color:#ffd76a!important;padding:calc(var(--mp-u)*5) calc(var(--mp-u)*16)!important;border-radius:calc(var(--mp-u)*7)!important;font-size:calc(var(--mp-u)*22)!important;font-weight:900!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-title{color:#23180f!important;font-size:calc(var(--mp-u)*26)!important;font-weight:900!important;margin:0!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-grid{gap:calc(var(--mp-u)*16)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-card{background:rgba(255,253,246,.92)!important;border:calc(var(--mp-u)*2) solid rgba(196,158,82,.65)!important;border-top:calc(var(--mp-u)*5) solid #c69534!important;opacity:1!important;transform:none!important;padding:calc(var(--mp-u)*20) calc(var(--mp-u)*14)!important;border-radius:calc(var(--mp-u)*12)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-card[data-focus="1"]{background:#fffdf6!important;border-color:#c98a22!important;border-top-color:#b8251e!important;box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*20) rgba(120,82,20,.22)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-tag{background:#261d14!important;color:#ffd76a!important;font-size:calc(var(--mp-u)*19)!important;padding:calc(var(--mp-u)*4) calc(var(--mp-u)*12)!important;margin-bottom:calc(var(--mp-u)*10)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-word{color:#1f160e!important;font-size:calc(var(--mp-u)*40)!important;margin:calc(var(--mp-u)*4) 0!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-wall-sub{color:#4b3b28!important;font-size:calc(var(--mp-u)*21)!important;margin-top:calc(var(--mp-u)*10)!important;line-height:1.4!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-verd-stat{color:#a8201a!important;text-shadow:none!important;font-size:calc(var(--mp-u)*54)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-verd-title{color:#1f160e!important;font-size:calc(var(--mp-u)*32)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-verd-line{color:#4b3b28!important;font-size:calc(var(--mp-u)*23)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-verd-rule{background:linear-gradient(90deg,rgba(184,132,38,0) 0%,#b88426 50%,rgba(184,132,38,0) 100%)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-fact-stat{color:#a8201a!important;text-shadow:none!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-fact-tag{background:#241c14!important;border-color:#c69534!important;color:#ffe494!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-quote-txt,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-text,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-bul,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-note-line{color:#2c2116!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-sub,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ov-src{color:#5a4733!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-cmp-col,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-col,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-step,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-row,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vc-item{' +
    'background:rgba(255,253,246,.92)!important;border-color:rgba(196,158,82,.65)!important;color:#241b12!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-col[data-win="1"],.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-step[data-lit="1"],.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-row[data-hl="1"]{' +
    'background:#fffdf6!important;border-color:#b8251e!important;box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*16) rgba(168,32,26,.16)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-cmp-head,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-head,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-lbl,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-lbl,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-lbl,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ask-line{color:#1f160e!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-cmp-item,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-bul,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-sh-leg,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vc-txt{color:#322518!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-sub,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-sub{color:#5b4834!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vs-val,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-val,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-val{color:#a8201a!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-chain-arr{color:#9a6d18!important}' +
    '.mp-ov[data-kind=chain]:is([data-slot=dock],[data-slot=auto]) .mp-chain-list{flex-direction:row!important;align-items:center!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-no,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-vc-who{background:#241c14!important;color:#ffd76a!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-rk-track{background:rgba(36,27,18,.14)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-ask-qm{color:rgba(184,132,38,.18)!important}' +
    '.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-barchart-svg,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-line-svg,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-graph-svg,.mp-ov:is([data-slot=dock],[data-slot=auto]) .mp-tree-svg{' +
    'background:#201914;border-radius:calc(var(--mp-u)*10);padding:calc(var(--mp-u)*10);box-sizing:border-box}' +
    '.mp-media[data-kind=doc]{flex-direction:column;background:#f6eedb;border-color:#7a5b32}' +
    '.mp-media[data-has-mast="1"]{flex-direction:column}' +
    '.mp-media-mast{flex:none;padding:calc(var(--mp-u)*8) calc(var(--mp-u)*16);background:#231b15;' +
    'border-bottom:calc(var(--mp-u)*3) solid #b8251e;color:#f7ebd0;font-family:"Noto Serif SC",serif;' +
    'font-weight:900;font-size:calc(var(--mp-u)*21);letter-spacing:.08em;display:flex;justify-content:space-between;align-items:center}' +
    '.mp-media-mast small{font-family:sans-serif;font-size:calc(var(--mp-u)*15);color:#ffd447;font-weight:700;letter-spacing:.04em}' +
    '.mp-media-stage{position:relative;flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}' +
    '.mp-media-imgwrap{position:relative;width:100%;height:100%;overflow:hidden}' +
    '.mp-media-el{width:100%;height:100%;object-fit:cover;display:block}' +
    '.mp-media-hl-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2}' +
    '.mp-media-spot{position:absolute;box-sizing:border-box;background:transparent;border-radius:calc(var(--mp-u)*4);' +
    'box-shadow:0 0 0 9999px rgba(18,13,9,.54);border:calc(var(--mp-u)*1.5) solid rgba(255,212,71,.72);opacity:0}' +
    '.mp-media-hl-layer{mix-blend-mode:multiply}' +
    '.mp-media-hl{position:absolute;box-sizing:border-box;background:rgba(255,224,71,.62);' +
    'border-radius:calc(var(--mp-u)*3);border-bottom:calc(var(--mp-u)*2.5) solid rgba(217,119,6,.8)}' +
    '.mp-media-label{position:absolute;left:0;top:0;z-index:3;padding:calc(var(--mp-u)*4) calc(var(--mp-u)*12);' +
    'background:rgba(20,15,12,.76);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);' +
    'border-left:calc(var(--mp-u)*3.5) solid #ffd447;color:#f8eed8;font-weight:800;font-size:calc(var(--mp-u)*17);letter-spacing:.04em;' +
    'box-shadow:0 calc(var(--mp-u)*3) calc(var(--mp-u)*10) rgba(0,0,0,.38)}' +
    '.mp-media-credit{position:absolute;right:0;bottom:0;z-index:3;max-width:88%;padding:calc(var(--mp-u)*2) calc(var(--mp-u)*8);' +
    'background:rgba(16,12,9,.62);color:rgba(245,235,214,.78);font-size:calc(var(--mp-u)*13);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.mp-media[data-has-mast="1"] .mp-media-label{top:auto;left:0;bottom:0}' +
    '.mp-media[data-layout=full] .mp-media-label{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*78);bottom:auto;border-radius:calc(var(--mp-u)*5)}' +
    '.mp-media[data-layout=full] .mp-media-credit{right:calc(var(--mp-u)*16);bottom:calc(var(--mp-u)*48 + var(--mp-safe-b,0px));border-radius:calc(var(--mp-u)*4)}' +
    '.mp-split .mp-media[data-layout=full],.mp-split .mp-media[data-layout=backdrop]{bottom:var(--mp-split-bot,36%)}' +
    '.mp-split .mp-media[data-layout=frame]{top:var(--mp-split-mid,32%);height:calc(var(--mp-split-top,64%) * 0.64)}' +
    // 数字人展示形态：单一持久化宿主节点（split/pip/window/morph 仅切换类名与几何，永不重挂载 <video>），统一由 presenterSpecAt 输出
    '.mp-presenter-split{position:absolute;box-sizing:border-box;z-index:8;background:#1b1612;overflow:hidden;display:none;' +
    'border:calc(var(--mp-u)*3) solid rgba(244,197,66,.78);border-radius:calc(var(--mp-u)*14);box-shadow:0 calc(var(--mp-u)*6) calc(var(--mp-u)*20) rgba(0,0,0,.45)}' +
    '.mp-presenter-window{position:absolute;box-sizing:border-box;z-index:8;background:#1b1612;overflow:hidden;display:none;' +
    'border:calc(var(--mp-u)*3) solid rgba(244,197,66,.88);border-radius:calc(var(--mp-u)*14);box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.55)}' +
    '.mp-presenter-morph{position:absolute;box-sizing:border-box;display:none;z-index:8;overflow:hidden;background:#1b1612;' +
    'border:calc(var(--mp-u)*3) solid rgba(244,197,66,.88);box-shadow:0 calc(var(--mp-u)*8) calc(var(--mp-u)*24) rgba(0,0,0,.55)}' +
    '.mp-presenter-split .mp-talk-slot,.mp-presenter-window .mp-talk-slot,.mp-pip .mp-talk-slot,.mp-presenter-morph .mp-talk-slot{width:100%;height:100%;aspect-ratio:auto;border:0;border-radius:0;box-shadow:none;background:transparent}' +
    // 通用趣味人物小气泡贴纸 bubbles[]（零外图纯矢量）
    '.mp-bub{position:absolute;display:none;z-index:6;align-items:flex-end;gap:calc(var(--mp-u)*8);pointer-events:none}' +
    '.mp-bub[data-side=right]{flex-direction:row-reverse}' +
    '.mp-bub[data-slot=br]{right:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*210 + var(--mp-safe-b,0px))}' +
    '.mp-bub[data-slot=bl]{left:calc(var(--mp-u)*22);bottom:calc(var(--mp-u)*210 + var(--mp-safe-b,0px))}' +
    '.mp-bub[data-slot=mr]{right:calc(var(--mp-u)*22);top:46%}' +
    '.mp-bub[data-slot=ml]{left:calc(var(--mp-u)*22);top:46%}' +
    '.mp-bub[data-slot=tr]{right:calc(var(--mp-u)*22);top:calc(var(--mp-u)*170)}' +
    '.mp-bub[data-slot=tl]{left:calc(var(--mp-u)*22);top:calc(var(--mp-u)*170)}' +
    '.mp-split .mp-bub[data-slot=br],.mp-split .mp-bub[data-slot=bl]{bottom:calc(var(--mp-split-bot,36%) + var(--mp-u)*42)}' +
    '.mp-split .mp-bub[data-slot=mr],.mp-split .mp-bub[data-slot=ml]{top:var(--mp-split-mid,34%)}' +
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
    // 与 MapStage 自带角标对齐（用与左上主题胶囊完全一致的 --mp-u 尺度）；右上圆窗出现时年代牌自动挪到左下角或左侧避让，绝不叠罗汉
    '.mp-root-active .ms-era-badge{top:calc(var(--mp-u)*20)!important;right:calc(var(--mp-u)*22)!important;' +
    'font-size:calc(var(--mp-u)*22)!important;padding:calc(var(--mp-u)*6) calc(var(--mp-u)*16)!important;border-radius:calc(var(--mp-u)*6)!important}' +
    '.mp-root-active[data-pip-tr="1"] .ms-era-badge{right:auto!important;left:calc(var(--mp-u)*22)!important;top:calc(var(--mp-u)*82)!important;' +
    'background:rgba(28,22,16,.84)!important;font-size:calc(var(--mp-u)*20)!important;padding:calc(var(--mp-u)*4) calc(var(--mp-u)*14)!important}' +
    '.mp-root-active[data-pip-tr="1"] .mp-call[data-style=headline]{top:calc(var(--mp-u)*348)!important}';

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

  /** 高精 110×122 多层手绘风 Q 版角色 SVG 头像（8 种内置原型 × 5 种神态表情 × 道具与渐变光影） */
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
      narrator:
        '<path d="M16 120 C16 88 94 88 94 120 Z" fill="#2c3a4c" stroke="#1b140e" stroke-width="3"/>' +
        '<polygon points="44,86 55,108 66,86" fill="#fffdf6" stroke="#1b140e" stroke-width="2"/>' +
        '<path d="M52 91 L55 112 L58 91 Z" fill="' + coat + '"/>' +
        '<circle cx="38" cy="102" r="3" fill="#ffd447" stroke="#1b140e" stroke-width="1.3"/>',
    }[kind] || '';

    // 内置帽饰与头发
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

    var mustache = (kind === 'general' || kind === 'emperor' || kind === 'official')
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
    var h = container.clientHeight || 1280;
    var sr = splitRatioOf(pack, w, h);
    var srTop = (sr * 100).toFixed(2) + '%';
    var srBot = ((1 - sr) * 100).toFixed(2) + '%';
    var srMid = (sr * 52).toFixed(2) + '%';
    container.style.setProperty('--mp-split-top', srTop);
    container.style.setProperty('--mp-split-bot', srBot);
    container.style.setProperty('--mp-split-mid', srMid);
    rootEl.style.setProperty('--mp-split-top', srTop);
    rootEl.style.setProperty('--mp-split-bot', srBot);
    rootEl.style.setProperty('--mp-split-mid', srMid);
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
    var heroFlashEl = el('div', 'mp-hero-flash');
    rootEl.appendChild(heroFlashEl);
    var heroMoments = [];
    var callMounts = (pack.callouts || []).map(function (c) {
      var style = c.style || 'headline';
      var wrap = el('div', 'mp-call');
      wrap.setAttribute('data-style', style);
      if (c.hero) {
        wrap.setAttribute('data-hero', '1');
        heroMoments.push(c.t0);
      }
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

    // 预解算 slot: "auto" 版式组件：地图放得下就留在地图空区（不挤走底部主持人），放不下才自动回落 dock
    var autoOvRects = Object.create(null);
    if (Array.isArray(pack.overlays) && pack.overlays.some(function (o) { return o && o.slot === 'auto'; })) {
      var resolvedOvs = pack.overlays.map(function (o, oi) {
        if (!o || o.slot !== 'auto') return o;
        if (opts.story) {
          var res = resolveOverlayLayout(o, opts.story, pack, {
            width: w, height: h, splitRatio: sr, layout: layout, pip: opts.pip,
          });
          if (res.mode === 'inset' && res.rect) {
            autoOvRects[oi] = res.rect;
            return o;
          }
        }
        return Object.assign({}, o, { slot: 'dock' });
      });
      pack = Object.assign({}, pack, { overlays: resolvedOvs });
    }

    // 预解算所有 dock（实拍 + 回落/显式 dock 图表）的自适应幕布目标高度（主持人时段严格不动）
    var dockPlans = [];
    var ovDockRatioByIdx = Object.create(null);
    if (opts.story) {
      var dockOpts = { width: w, height: h, splitRatio: sr, layout: layout, pip: opts.pip };
      (pack.media || []).forEach(function (m) {
        if (!m || m.layout !== 'dock' || !isNum(m.t0) || !isNum(m.t1)) return;
        var res = computeDockTop(m, opts.story, pack, dockOpts);
        dockPlans.push({ t0: m.t0, t1: m.t1, topRatio: res.topRatio });
      });
      (pack.overlays || []).forEach(function (o, oi) {
        if (!o || o.slot !== 'dock' || !isNum(o.t0) || !isNum(o.t1)) return;
        var res = computeDockTop(o, opts.story, pack, dockOpts);
        ovDockRatioByIdx[oi] = res.topRatio;
        dockPlans.push({ t0: o.t0, t1: o.t1, topRatio: res.topRatio });
      });
      dockPlans.sort(function (a, b) { return a.t0 - b.t0; });
    }

    // 5. 紧凑型补充卡片 overlays[]
    var ovMounts = (pack.overlays || []).map(function (ov, ovIdx) {
      // Accept legacy short forms without mutating pack data used by the editor.
      ov = Object.assign({}, ov);
      if (!ov.sparkline && Array.isArray(ov.spark)) ov.sparkline = { values: ov.spark };
      if (!ov.kicker && ov.year) ov.kicker = ov.year;
      if (!ov.sub && ov.note) ov.sub = ov.note;
      var box = el('div', 'mp-ov');
      var autoRect = autoOvRects[ovIdx] || null;
      var slot = ov.slot || ((ov.kind === 'verdict' || ov.kind === 'ask' || ov.kind === 'newspile') ? 'center' : 'tl');
      box.setAttribute('data-slot', slot);
      box.setAttribute('data-kind', ov.kind);
      if (ov.hero) {
        box.setAttribute('data-hero', '1');
        heroMoments.push(ov.t0);
      }
      var header = (slot === 'dock' || slot === 'auto') ? el('div', 'mp-ov-head') : box;
      if (ov.kicker) header.appendChild(el('div', 'mp-ov-kicker', ov.kicker));
      if (ov.title && ov.kind !== 'verdict' && ov.kind !== 'ask') header.appendChild(el('div', 'mp-ov-title', ov.title));
      if (header !== box && header.childNodes.length) box.appendChild(header);

      var barRefs = [];
      var sparkRef = null;
      var vsRefs = null;
      var chainRefs = null;
      var verdictRule = null;
      var newspileRefs = null;
      var shareRefs = null;
      var rankRefs = null;
      var lineRefs = null;
      var voicesRefs = null;
      var graphRefs = null;
      var wallRefs = null;
      var treeRefs = null;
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
        var labelChars = Math.max.apply(null, items.map(function (it) { return String(it.label || '').length; }).concat(0));
        xL = Math.min(164, Math.max(xL, labelChars * 13 + 12));
        var barMaxW = svgW - xL - 102;
        var svgH = items.length * rowH + 26;
        var bcUid = 'mpbc' + (++svgUidCounter);
        var defs = [];
        var grid = [];
        for (var gi = 0; gi <= 3; gi++) {
          var gx = (xL + (barMaxW * gi) / 3).toFixed(1);
          grid.push('<line x1="' + gx + '" y1="6" x2="' + gx + '" y2="' + (items.length * rowH + 2) + '" stroke="rgba(255,255,255,' + (gi === 0 ? '0.22' : '0.10') + ')"' + (gi > 0 ? ' stroke-dasharray="3 3"' : '') + '/>');
          var tickVal = Number(((maxV * gi) / 3).toPrecision(3));
          grid.push('<text x="' + gx + '" y="' + (svgH - 4) + '" text-anchor="middle" fill="rgba(245,235,214,0.55)" font-size="11">' + tickVal + '</text>');
        }
        var rowsHtml = [];
        items.forEach(function (it, idx) {
          var baseC = colorOf(it.color, idx === 0 ? '#d97706' : (idx === 1 ? '#ffd447' : '#38bdf8'));
          var gid = bcUid + '_' + idx;
          defs.push('<linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="' + baseC + '" stop-opacity="0.82"/><stop offset="100%" stop-color="' + baseC + '"/></linearGradient>');
          var cy = idx * rowH + 22;
          var valTxt = it.display || (isNum(it.value) ? (String(it.value) + (ov.unit || '')) : '');
          var fitLabel = String(it.label || '').length * 13 > xL - 10 ? ' textLength="' + (xL - 10) + '" lengthAdjust="spacingAndGlyphs"' : '';
          var fitValue = String(valTxt).length * 13 > 92 ? ' textLength="92" lengthAdjust="spacingAndGlyphs"' : '';
          rowsHtml.push(
            '<text' + fitLabel + ' x="' + (xL - 8) + '" y="' + (cy + 4) + '" text-anchor="end" fill="#f6ecd7" font-size="13" font-weight="700">' + escXml(it.label) + '</text>' +
            '<rect x="' + xL + '" y="' + (cy - 10) + '" width="' + barMaxW + '" height="19" rx="4" fill="rgba(255,255,255,0.08)"/>' +
            '<rect class="mp-svg-bar" data-idx="' + idx + '" x="' + xL + '" y="' + (cy - 10) + '" width="0" height="19" rx="4" fill="url(#' + gid + ')"/>' +
            '<text' + fitValue + ' class="mp-svg-val" data-idx="' + idx + '" x="' + (xL + 8) + '" y="' + (cy + 4) + '" fill="#ffd447" font-size="13" font-weight="900">' + escXml(valTxt) + '</text>'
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
        if (ov.text) box.appendChild(el('div', 'mp-ov-text', ov.text));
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
        if (slot !== 'dock' || ov.seal) box.appendChild(sealWrap);
      } else if (ov.kind === 'quote') {
        box.appendChild(el('div', 'mp-quote-txt', ov.text || ''));
      } else if (ov.kind === 'versus') {
        var vsGrid = el('div', 'mp-vs-grid');
        var cols = [];
        [
          { key: 'left', data: ov.left || {}, defColor: '#4dd8ff' },
          { key: 'right', data: ov.right || {}, defColor: '#ff5247' },
        ].forEach(function (entry, idx) {
          if (idx === 1) {
            var mid = el('div', 'mp-vs-mid');
            mid.appendChild(el('div', 'mp-vs-emblem', ov.vs || 'VS'));
            vsGrid.appendChild(mid);
          }
          var sd = entry.data;
          var col = el('div', 'mp-vs-col');
          col.style.borderTopColor = colorOf(sd.color, entry.defColor);
          if (ov.win === entry.key) col.appendChild(el('span', 'mp-vs-badge', '★ 胜出'));
          col.appendChild(el('div', 'mp-vs-head', sd.head || ''));
          if (sd.value) col.appendChild(el('div', 'mp-vs-val', sd.value));
          if (sd.sub) col.appendChild(el('div', 'mp-vs-sub', sd.sub));
          (sd.bullets || []).forEach(function (txt) {
            col.appendChild(el('div', 'mp-vs-bul', '· ' + txt));
          });
          vsGrid.appendChild(col);
          cols.push({ key: entry.key, el: col });
        });
        box.appendChild(vsGrid);
        vsRefs = { cols: cols, win: ov.win || null };
      } else if (ov.kind === 'chain') {
        var isRow = slot === 'bottom' || slot === 'center' || slot === 'dock';
        var cList = el('div', 'mp-chain-list');
        var stepEls = [];
        var arrEls = [];
        (ov.steps || []).forEach(function (st, idx) {
          if (idx > 0) {
            var ar = el('div', 'mp-chain-arr', isRow ? '→' : '↓');
            cList.appendChild(ar);
            arrEls.push(ar);
          }
          var node = el('div', 'mp-chain-step');
          if (st.color) node.style.borderLeftColor = colorOf(st.color, '#ffd447');
          var top = el('div', 'mp-chain-top');
          top.appendChild(el('span', 'mp-chain-num', String(idx + 1).padStart(2, '0')));
          top.appendChild(el('span', 'mp-chain-lbl', st.label || ''));
          node.appendChild(top);
          if (st.value) node.appendChild(el('div', 'mp-chain-val', st.value));
          if (st.sub) node.appendChild(el('div', 'mp-chain-sub', st.sub));
          cList.appendChild(node);
          stepEls.push(node);
        });
        box.appendChild(cList);
        chainRefs = { steps: stepEls, arrows: arrEls };
      } else if (ov.kind === 'verdict') {
        if (ov.stat) box.appendChild(el('div', 'mp-verd-stat', ov.stat));
        if (ov.title) box.appendChild(el('div', 'mp-verd-title', ov.title));
        verdictRule = el('div', 'mp-verd-rule');
        box.appendChild(verdictRule);
        var vLines = Array.isArray(ov.lines) && ov.lines.length ? ov.lines : (ov.text ? [ov.text] : (ov.bullets || []));
        vLines.forEach(function (txt) {
          var ln = el('div', 'mp-verd-line');
          appendRichText(ln, txt);
          box.appendChild(ln);
        });
      } else if (ov.kind === 'newspile') {
        var stack = el('div', 'mp-np-stack');
        var tilts = [-2.4, 2.0, -1.5, 1.7, -1.1];
        var npCards = [];
        (ov.items || []).forEach(function (it, idx) {
          var card = el('div', 'mp-np-card');
          if (it.color) card.style.borderLeftColor = colorOf(it.color, '#b8251e');
          var meta = el('div', 'mp-np-meta');
          meta.appendChild(el('span', 'mp-np-src', it.source || it.tag || ('史料 #' + (idx + 1))));
          if (it.date) meta.appendChild(el('span', 'mp-np-date', it.date));
          card.appendChild(meta);
          card.appendChild(el('div', 'mp-np-head', it.head || it.text || it.label || ''));
          stack.appendChild(card);
          npCards.push({ el: card, tilt: slot === 'dock' ? 0 : tilts[idx % tilts.length] });
        });
        var stampEl = null;
        if (ov.stamp) {
          stampEl = el('div', 'mp-np-stamp', ov.stamp);
          stack.appendChild(stampEl);
        }
        box.appendChild(stack);
        newspileRefs = { cards: npCards, stamp: stampEl };
      } else if (ov.kind === 'share') {
        var shBody = el('div', 'mp-sh-body');
        var rRing = 56;
        var circ = 2 * Math.PI * rRing;
        var segList = (Array.isArray(ov.segments) && ov.segments.length)
          ? ov.segments
          : [{ label: ov.label || ov.title || '占比', value: clamp01((Number(ov.value) || 0) / 100) * 100, color: ov.color || '#ffd447' }];
        var sumV = segList.reduce(function (a, s) { return a + Math.max(0, Number(s.value) || 0); }, 0);
        var totalBase = (Array.isArray(ov.segments) && ov.segments.length && sumV > 0) ? sumV : 100;
        var mainPct = isNum(ov.value) ? ov.value : Math.round((segList[0].value / totalBase) * 100);
        var shPalette = ['#ffd447', '#ff5247', '#4dd8ff', '#52d681', '#c084fc'];
        var arcsHtml = [];
        var accFrac = 0;
        var arcMeta = [];
        segList.forEach(function (sg, idx) {
          var frac = clamp01((Number(sg.value) || 0) / totalBase);
          var col = colorOf(sg.color, shPalette[idx % shPalette.length]);
          arcsHtml.push(
            '<circle class="mp-sh-arc" data-idx="' + idx + '" cx="75" cy="75" r="' + rRing + '" fill="none" stroke="' + col + '" ' +
            'stroke-width="16" stroke-linecap="butt" transform="rotate(' + (-90 + accFrac * 360).toFixed(2) + ' 75 75)" ' +
            'stroke-dasharray="0 ' + circ.toFixed(2) + '"/>'
          );
          arcMeta.push({ idx: idx, frac: frac, col: col, label: sg.label, value: sg.value });
          accFrac += frac;
        });
        var shWrap = document.createElement('div');
        shWrap.innerHTML = '<svg class="mp-sh-svg" viewBox="0 0 150 150" xmlns="http://www.w3.org/2000/svg">' +
          '<circle cx="75" cy="75" r="' + rRing + '" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="16"/>' +
          arcsHtml.join('') +
          '<text class="mp-sh-num" x="75" y="82" text-anchor="middle" fill="#ffd447" font-family="Noto Serif SC,serif" font-size="30" font-weight="900">0' + escXml(ov.unit || '%') + '</text>' +
          '</svg>';
        var shSvg = shWrap.firstChild;
        shBody.appendChild(shSvg);
        var shInfo = el('div', 'mp-sh-info');
        if (ov.label) shInfo.appendChild(el('div', 'mp-sh-lbl', ov.label));
        var leg = el('div', 'mp-sh-legend');
        arcMeta.forEach(function (am) {
          var row = el('div', 'mp-sh-leg');
          var dot = el('span', 'mp-sh-dot');
          dot.style.background = am.col;
          row.appendChild(dot);
          row.appendChild(el('span', '', am.label + ' · ' + am.value + (ov.unit || '%')));
          leg.appendChild(row);
        });
        shInfo.appendChild(leg);
        shBody.appendChild(shInfo);
        box.appendChild(shBody);
        shareRefs = {
          circ: circ, mainPct: mainPct, unit: ov.unit || '%',
          numEl: shSvg.querySelector('.mp-sh-num'),
          arcs: arcMeta.map(function (am) { return { el: shSvg.querySelector('.mp-sh-arc[data-idx="' + am.idx + '"]'), frac: am.frac }; }),
        };
      } else if (ov.kind === 'rank') {
        var rItems = ov.items || [];
        var rMax = ov.max || Math.max.apply(null, rItems.map(function (it) { return Number(it.value) || 0; }).concat([1]));
        var rList = el('div', 'mp-rk-list');
        var rRows = [];
        rItems.forEach(function (it, idx) {
          var row = el('div', 'mp-rk-row');
          if (it.hl) row.setAttribute('data-hl', '1');
          row.appendChild(el('div', 'mp-rk-no', String(idx + 1).padStart(2, '0')));
          row.appendChild(el('div', 'mp-rk-lbl', it.label || ''));
          var trk = el('div', 'mp-rk-track');
          var fl = el('div', 'mp-rk-fill');
          var bc = colorOf(it.color, it.hl ? '#ffd447' : '#6488b0');
          fl.style.background = it.hl ? 'linear-gradient(90deg,#d97706,#ffd447)' : ('linear-gradient(90deg,' + bc + ',' + bc + 'cc)');
          trk.appendChild(fl);
          row.appendChild(trk);
          row.appendChild(el('div', 'mp-rk-val', it.display || (isNum(it.value) ? (String(it.value) + (ov.unit || '')) : '')));
          rList.appendChild(row);
          rRows.push({ fill: fl, ratio: clamp01((Number(it.value) || 0) / rMax), idx: idx });
        });
        box.appendChild(rList);
        rankRefs = { rows: rRows };
      } else if (ov.kind === 'line') {
        var ptsData = ov.data || [];
        var vals = ptsData.map(function (d) { return Number(d.value) || 0; });
        var lMax = Math.max.apply(null, vals);
        var lMin = Math.min.apply(null, vals);
        if (Math.abs(lMax - lMin) < 1e-6) { lMax += 1; lMin = Math.max(0, lMin - 1); }
        var padMin = lMin >= 0 ? Math.max(0, lMin - (lMax - lMin) * 0.12) : (lMin - (lMax - lMin) * 0.12);
        var padMax = lMax + (lMax - lMin) * 0.14;
        var lw = 460, lh = 196, x0 = 52, x1 = 438, y0 = 24, y1 = 162;
        var lCoords = ptsData.map(function (d, idx) {
          var px = x0 + ((x1 - x0) * idx) / Math.max(1, ptsData.length - 1);
          var py = y1 - ((vals[idx] - padMin) / (padMax - padMin)) * (y1 - y0);
          return { x: Number(px.toFixed(1)), y: Number(py.toFixed(1)), label: d.label, value: vals[idx] };
        });
        var strokeC = colorOf(ov.color, ov.down ? '#ff5247' : '#ffd447');
        var lnUid = 'mpln' + (++svgUidCounter);
        var gLines = [];
        for (var gi2 = 0; gi2 <= 2; gi2++) {
          var gy = (y0 + ((y1 - y0) * gi2) / 2).toFixed(1);
          var gv = padMax - ((padMax - padMin) * gi2) / 2;
          gLines.push('<line x1="' + x0 + '" y1="' + gy + '" x2="' + x1 + '" y2="' + gy + '" stroke="rgba(255,255,255,0.12)" stroke-dasharray="3 3"/>');
          gLines.push('<text x="' + (x0 - 8) + '" y="' + (Number(gy) + 4).toFixed(1) + '" text-anchor="end" fill="rgba(245,235,214,0.6)" font-size="11">' + Math.round(gv) + (ov.unit || '') + '</text>');
        }
        var xIdxs = [0, Math.floor((lCoords.length - 1) / 2), lCoords.length - 1];
        var seenX = {};
        xIdxs.forEach(function (xi) {
          if (seenX[xi]) return; seenX[xi] = true;
          gLines.push('<text x="' + lCoords[xi].x + '" y="' + (lh - 8) + '" text-anchor="middle" fill="rgba(245,235,214,0.72)" font-size="12" font-weight="700">' + escXml(lCoords[xi].label) + '</text>');
        });
        var pStr = lCoords.map(function (c) { return c.x + ',' + c.y; }).join(' ');
        var aPath = 'M' + lCoords[0].x + ' ' + lCoords[0].y + lCoords.slice(1).map(function (c) { return ' L' + c.x + ' ' + c.y; }).join('') +
          ' L' + lCoords[lCoords.length - 1].x + ' ' + y1 + ' L' + lCoords[0].x + ' ' + y1 + ' Z';
        var dotsHtml = lCoords.map(function (c) {
          return '<circle cx="' + c.x + '" cy="' + c.y + '" r="3.6" fill="#1b1612" stroke="' + strokeC + '" stroke-width="2.2"/>';
        }).join('');
        var marksHtml = '';
        var markMeta = [];
        (ov.marks || []).forEach(function (mk, mIdx) {
          var ci = Math.max(0, Math.min(lCoords.length - 1, mk.index));
          var pt = lCoords[ci];
          var txt = mk.value ? (mk.label + ' ' + mk.value) : mk.label;
          var ty = pt.y > (y0 + 36) ? (pt.y - 16) : (pt.y + 24);
          var anc = ci === 0 ? 'start' : (ci === lCoords.length - 1 ? 'end' : 'middle');
          marksHtml += '<g class="mp-ln-mk" data-idx="' + mIdx + '" opacity="0">' +
            '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="5.5" fill="' + strokeC + '" stroke="#fff8ec" stroke-width="2"/>' +
            '<text x="' + pt.x + '" y="' + ty.toFixed(1) + '" text-anchor="' + anc + '" fill="#fff8ec" font-size="12" font-weight="900" paint-order="stroke" stroke="#1b1510" stroke-width="3.5">' + escXml(txt) + '</text></g>';
          markMeta.push({ idx: mIdx, frac: ci / Math.max(1, lCoords.length - 1) });
        });
        var bandsHtml = '';
        (ov.bands || []).forEach(function (bd) {
          var ia = Math.max(0, Math.min(lCoords.length - 1, bd.from));
          var ib = Math.max(ia, Math.min(lCoords.length - 1, bd.to));
          var bx0 = lCoords[ia].x;
          var bx1 = lCoords[ib].x;
          var bw2 = Math.max(16, bx1 - bx0);
          var bc = colorOf(bd.color, '#ff5247');
          bandsHtml += '<rect x="' + bx0.toFixed(1) + '" y="' + y0 + '" width="' + bw2.toFixed(1) + '" height="' + (y1 - y0) + '" fill="' + bc + '" fill-opacity="0.16" stroke="' + bc + '" stroke-opacity="0.45" stroke-dasharray="3 2"/>';
          if (bd.label) {
            bandsHtml += '<text x="' + ((bx0 + bx0 + bw2) * 0.5).toFixed(1) + '" y="' + (y0 + 13) + '" text-anchor="middle" fill="' + bc + '" font-size="11" font-weight="900">' + escXml(bd.label) + '</text>';
          }
        });
        var lnDiv = document.createElement('div');
        lnDiv.innerHTML = '<svg class="mp-line-svg" viewBox="0 0 ' + lw + ' ' + lh + '" xmlns="http://www.w3.org/2000/svg">' +
          '<defs><linearGradient id="' + lnUid + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + strokeC + '" stop-opacity="0.38"/><stop offset="100%" stop-color="' + strokeC + '" stop-opacity="0.02"/></linearGradient>' +
          '<clipPath id="' + lnUid + 'c"><rect class="mp-ln-clip" x="0" y="0" width="0" height="' + lh + '"/></clipPath></defs>' +
          bandsHtml + gLines.join('') +
          '<g clip-path="url(#' + lnUid + 'c)"><path d="' + aPath + '" fill="url(#' + lnUid + 'g)"/>' +
          '<polyline points="' + pStr + '" fill="none" stroke="' + strokeC + '" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>' +
          dotsHtml + '</g>' + marksHtml + '</svg>';
        var lnSvg = lnDiv.firstChild;
        box.appendChild(lnSvg);
        lineRefs = {
          x0: x0, width: lw,
          clipRect: lnSvg.querySelector('.mp-ln-clip'),
          marks: markMeta.map(function (mm) { return { el: lnSvg.querySelector('.mp-ln-mk[data-idx="' + mm.idx + '"]'), frac: mm.frac }; }),
        };
      } else if (ov.kind === 'ask') {
        box.appendChild(el('div', 'mp-ask-qm', '？'));
        var aLines = Array.isArray(ov.lines) && ov.lines.length ? ov.lines : [ov.title || ov.text || ''];
        aLines.forEach(function (txt) {
          var ln = el('div', 'mp-ask-line');
          appendRichText(ln, txt);
          box.appendChild(ln);
        });
      } else if (ov.kind === 'voices') {
        var vList = el('div', 'mp-vc-list');
        var vItems = [];
        (ov.items || []).forEach(function (it) {
          var row = el('div', 'mp-vc-item');
          if (it.color) row.style.borderLeftColor = colorOf(it.color, '#ffd447');
          row.appendChild(el('span', 'mp-vc-who', it.who || it.tag || '观点'));
          var tx = el('div', 'mp-vc-txt');
          appendRichText(tx, it.text || it.head || it.label || '');
          row.appendChild(tx);
          vList.appendChild(row);
          vItems.push(row);
        });
        box.appendChild(vList);
        var denyEl = null;
        if (ov.deny) {
          denyEl = el('div', 'mp-vc-deny', ov.deny);
          box.appendChild(denyEl);
        }
        voicesRefs = { items: vItems, deny: denyEl };
      } else if (ov.kind === 'graph') {
        function estTextW(str, fs) {
          var s = String(str || ''), acc = 0;
          for (var ci = 0; ci < s.length; ci++) acc += s.charCodeAt(ci) > 255 ? fs : fs * 0.58;
          return acc;
        }
        function fitSvgText(str, maxW, baseFs, minFs) {
          var w0 = estTextW(str, baseFs);
          if (w0 <= maxW) return { fs: baseFs, lines: [str] };
          var scaled = Math.max(minFs, Math.floor((baseFs * maxW) / Math.max(1, w0) * 10) / 10);
          if (estTextW(str, scaled) <= maxW) return { fs: scaled, lines: [str] };
          // 超长文本自动折成 2 行，避免冲出节点框
          var mid = Math.ceil(str.length / 2);
          var l1 = str.slice(0, mid), l2 = str.slice(mid);
          var w2 = Math.max(estTextW(l1, minFs), estTextW(l2, minFs));
          var fs2 = w2 <= maxW ? minFs : Math.max(7.5, Math.floor((minFs * maxW) / Math.max(1, w2) * 10) / 10);
          return { fs: fs2, lines: [l1, l2] };
        }
        var gw = 460, gh = 228;
        var gUid = 'mpgr' + (++svgUidCounter);
        var nodeMap = {};
        var gNodes = (ov.nodes || []).map(function (nd, idx) {
          var labelStr = String(nd.label || '');
          var subStr = String(nd.sub || '');
          var nw = Math.min(168, Math.max(84, Math.ceil(Math.max(estTextW(labelStr, 12.5), estTextW(subStr, 9.5))) + 20));
          var lblFit = fitSvgText(labelStr, nw - 12, 12.5, 9.5);
          var subFit = subStr ? fitSvgText(subStr, nw - 12, 9.5, 8) : null;
          var nh = (lblFit.lines.length > 1 ? 12 : 0) + (subFit ? (subFit.lines.length > 1 ? 50 : 44) : 34);
          var padX = nw * 0.5 + 8;
          var padY = nh * 0.5 + 8;
          var cx = padX + (clamp01(nd.x / 100) * Math.max(20, gw - padX * 2));
          var cy = padY + (clamp01(nd.y / 100) * Math.max(20, gh - padY * 2));
          var obj = { id: nd.id, idx: idx, cx: cx, cy: cy, w: nw, h: nh, raw: nd, lblFit: lblFit, subFit: subFit };
          nodeMap[nd.id] = obj;
          return obj;
        });
        function rectBorderPoint(nd, ux, uy, margin) {
          var hw = nd.w * 0.5 + margin;
          var hh = nd.h * 0.5 + margin;
          var tx = Math.abs(ux) > 1e-4 ? hw / Math.abs(ux) : 1e9;
          var ty = Math.abs(uy) > 1e-4 ? hh / Math.abs(uy) : 1e9;
          var k = Math.min(tx, ty);
          return [nd.cx + ux * k, nd.cy + uy * k];
        }
        var edgesHtml = '';
        var edgeMeta = [];
        (ov.edges || []).forEach(function (eg, eIdx) {
          var a = nodeMap[eg.from], b = nodeMap[eg.to];
          if (!a || !b) return;
          var dx = b.cx - a.cx, dy = b.cy - a.cy;
          var dist = Math.hypot(dx, dy) || 1;
          var ux = dx / dist, uy = dy / dist;
          var bend = isNum(eg.bend) ? eg.bend : 0;
          var ctrlX = (a.cx + b.cx) * 0.5 - uy * bend * dist * 0.34;
          var ctrlY = (a.cy + b.cy) * 0.5 + ux * bend * dist * 0.34;
          // 沿真实贝塞尔首尾切线计算矩形外沿精确交点 + 箭头留白，确保箭头绝不被节点矩形遮挡
          var sdx = ctrlX - a.cx, sdy = ctrlY - a.cy;
          var sLen = Math.hypot(sdx, sdy) || 1;
          var pStart = rectBorderPoint(a, sdx / sLen, sdy / sLen, eg.both ? 7 : 3);
          var edx = ctrlX - b.cx, edy = ctrlY - b.cy;
          var eLen = Math.hypot(edx, edy) || 1;
          var pEnd = rectBorderPoint(b, edx / eLen, edy / eLen, 7);
          var sx = pStart[0], sy = pStart[1], ex = pEnd[0], ey = pEnd[1];
          var ec = colorOf(eg.color, eg.style === 'dashed' ? '#ff6b61' : '#ffd447');
          var midId = gUid + '_m' + eIdx;
          var pathD = 'M' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ' Q' + ctrlX.toFixed(1) + ' ' + ctrlY.toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1);
          var lx = (sx + 2 * ctrlX + ex) * 0.25;
          var ly = (sy + 2 * ctrlY + ey) * 0.25;
          var lblW = eg.label ? (Math.ceil(estTextW(eg.label, 10.5)) + 14) : 0;
          edgesHtml += '<defs><marker id="' + midId + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M0,1 L9,5 L0,9 z" fill="' + ec + '"/></marker></defs>' +
            '<g class="mp-gr-edge" data-idx="' + eIdx + '" opacity="0">' +
            '<path d="' + pathD + '" fill="none" stroke="' + ec + '" stroke-width="2.4"' +
            (eg.style === 'dashed' ? ' stroke-dasharray="6 4"' : '') +
            ' marker-end="url(#' + midId + ')"' + (eg.both ? (' marker-start="url(#' + midId + ')"') : '') + '/>' +
            (eg.label ? (
              '<rect x="' + (lx - lblW * 0.5).toFixed(1) + '" y="' + (ly - 9).toFixed(1) + '" width="' + lblW.toFixed(1) + '" height="18" rx="4" fill="rgba(22,17,13,0.92)" stroke="' + ec + '" stroke-opacity="0.65" stroke-width="1"/>' +
              '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" text-anchor="middle" fill="#fff6dc" font-size="10.5" font-weight="800">' + escXml(eg.label) + '</text>'
            ) : '') + '</g>';
          edgeMeta.push({ idx: eIdx, from: eg.from, to: eg.to });
        });
        var nodesHtml = '';
        gNodes.forEach(function (nd) {
          var nc = colorOf(nd.raw.color, nd.raw.hl ? '#ffd447' : '#6488b0');
          var fillBg = nd.raw.hl ? 'rgba(255,212,71,0.18)' : 'rgba(30,24,19,0.94)';
          var lblY0 = nd.subFit ? (nd.cy - (nd.lblFit.lines.length > 1 ? 10 : 3)) : (nd.cy - (nd.lblFit.lines.length > 1 ? 3 : -4));
          var lblSvg = nd.lblFit.lines.map(function (ln, li) {
            return '<text x="' + nd.cx.toFixed(1) + '" y="' + (lblY0 + li * (nd.lblFit.fs + 2)).toFixed(1) + '" text-anchor="middle" fill="' + (nd.raw.hl ? '#ffd447' : '#fff8ec') + '" font-size="' + nd.lblFit.fs + '" font-weight="900">' + escXml(ln) + '</text>';
          }).join('');
          var subSvg = '';
          if (nd.subFit) {
            var subY0 = nd.cy + (nd.lblFit.lines.length > 1 ? 14 : 12);
            subSvg = nd.subFit.lines.map(function (ln, li) {
              return '<text x="' + nd.cx.toFixed(1) + '" y="' + (subY0 + li * (nd.subFit.fs + 1.5)).toFixed(1) + '" text-anchor="middle" fill="rgba(245,235,214,0.74)" font-size="' + nd.subFit.fs + '" font-weight="700">' + escXml(ln) + '</text>';
            }).join('');
          }
          nodesHtml += '<g class="mp-gr-node" data-id="' + escXml(nd.id) + '" data-idx="' + nd.idx + '" opacity="0">' +
            '<rect x="' + (nd.cx - nd.w * 0.5).toFixed(1) + '" y="' + (nd.cy - nd.h * 0.5).toFixed(1) + '" width="' + nd.w.toFixed(1) + '" height="' + nd.h.toFixed(1) + '" rx="7" fill="' + fillBg + '" stroke="' + nc + '" stroke-width="' + (nd.raw.hl ? '2.4' : '1.7') + '"/>' +
            lblSvg + subSvg + '</g>';
        });
        var grDiv = document.createElement('div');
        grDiv.innerHTML = '<svg class="mp-graph-svg" viewBox="0 0 ' + gw + ' ' + gh + '" xmlns="http://www.w3.org/2000/svg">' + nodesHtml + edgesHtml + '</svg>';
        var grSvg = grDiv.firstChild;
        box.appendChild(grSvg);
        graphRefs = {
          nodes: gNodes.map(function (nd) { return { id: nd.id, idx: nd.idx, el: grSvg.querySelector('.mp-gr-node[data-idx="' + nd.idx + '"]') }; }),
          edges: edgeMeta.map(function (em) { return { from: em.from, to: em.to, idx: em.idx, el: grSvg.querySelector('.mp-gr-edge[data-idx="' + em.idx + '"]') }; }),
          focus: Array.isArray(ov.focus) ? ov.focus : null,
        };
      } else if (ov.kind === 'wall') {
        var wCards = ov.cards || [];
        var wGrid = el('div', 'mp-wall-grid');
        wGrid.style.gridTemplateColumns = 'repeat(' + Math.min(4, Math.max(2, wCards.length)) + ', 1fr)';
        var wEls = [];
        wCards.forEach(function (cd, idx) {
          var card = el('div', 'mp-wall-card');
          if (cd.color) card.style.borderTopColor = colorOf(cd.color, '#ffd447');
          card.appendChild(el('div', 'mp-wall-tag', cd.tag || ('原因 ' + String(idx + 1).padStart(2, '0'))));
          card.appendChild(el('div', 'mp-wall-word', cd.word || ''));
          if (cd.badge) card.appendChild(el('div', 'mp-wall-badge', cd.badge));
          if (cd.sub) card.appendChild(el('div', 'mp-wall-sub', cd.sub));
          wGrid.appendChild(card);
          wEls.push(card);
        });
        box.appendChild(wGrid);
        wallRefs = { cards: wEls, focus: Array.isArray(ov.focus) ? ov.focus : null };
      } else if (ov.kind === 'tree') {
        function estTW(str, fs) {
          var s = String(str || ''), acc = 0;
          for (var ci = 0; ci < s.length; ci++) acc += s.charCodeAt(ci) > 255 ? fs : fs * 0.58;
          return acc;
        }
        function fitTreeText(str, maxW, baseFs, minFs) {
          var s = String(str || '');
          var w0 = estTW(s, baseFs);
          if (w0 <= maxW) return { fs: baseFs, lines: [s] };
          var scaled = Math.max(minFs, Math.floor((baseFs * maxW) / Math.max(1, w0) * 10) / 10);
          if (estTW(s, scaled) <= maxW) return { fs: scaled, lines: [s] };
          var mid = Math.ceil(s.length / 2);
          var l1 = s.slice(0, mid), l2 = s.slice(mid);
          var w2 = Math.max(estTW(l1, minFs), estTW(l2, minFs));
          var fs2 = w2 <= maxW ? minFs : Math.max(7.2, Math.floor((minFs * maxW) / Math.max(1, w2) * 10) / 10);
          return { fs: fs2, lines: [l1, l2] };
        }
        var tw = 460, th = 224;
        var rootNd = ov.root || { label: '' };
        var lvl1 = Array.isArray(rootNd.children) ? rootNd.children : [];
        var hasLvl2 = lvl1.some(function (c) { return Array.isArray(c.children) && c.children.length; });
        var yLevels = hasLvl2 ? [30, 112, 192] : [46, 156];
        var tNodes = [];
        var tEdges = [];
        var leafUnits = lvl1.map(function (c) { return Math.max(1, (Array.isArray(c.children) ? c.children.length : 0)); });
        var totalLeaves = Math.max(1, leafUnits.reduce(function (a, b) { return a + b; }, 0));
        var padX2 = 12;
        var usableW = tw - padX2 * 2;
        var rootW = Math.min(240, Math.max(146, Math.ceil(estTW(rootNd.label, 12.5)) + 24));
        var rootObj = { level: 0, cx: tw * 0.5, cy: yLevels[0], w: rootW, h: rootNd.sub ? 42 : 34, raw: rootNd };
        tNodes.push(rootObj);
        var cursor = 0;
        lvl1.forEach(function (c1, i1) {
          var span = leafUnits[i1];
          var cx1 = padX2 + ((cursor + span * 0.5) / totalLeaves) * usableW;
          var slotW1 = (span / totalLeaves) * usableW - 10;
          var w1 = Math.min(180, Math.max(74, slotW1));
          var h1 = (c1.sub || c1.value) ? 44 : 34;
          var n1 = { level: 1, cx: cx1, cy: yLevels[1], w: w1, h: h1, raw: c1 };
          tNodes.push(n1);
          tEdges.push({ level: 1, from: rootObj, to: n1, op: c1.op || '' });
          var ch2 = Array.isArray(c1.children) ? c1.children : [];
          ch2.forEach(function (c2, i2) {
            var cx2 = padX2 + ((cursor + i2 + 0.5) / totalLeaves) * usableW;
            var w2 = Math.min(126, Math.max(58, (usableW / totalLeaves) - 8));
            var h2 = (c2.sub || c2.value) ? 42 : 32;
            var n2 = { level: 2, cx: cx2, cy: yLevels[2], w: w2, h: h2, raw: c2 };
            tNodes.push(n2);
            tEdges.push({ level: 2, from: n1, to: n2, op: c2.op || '' });
          });
          cursor += span;
        });
        var tEdgeHtml = '';
        tEdges.forEach(function (eg, idx) {
          var y1b = eg.from.cy + eg.from.h * 0.5;
          var y2t = eg.to.cy - eg.to.h * 0.5;
          var ym = (y1b + y2t) * 0.5;
          var d = 'M' + eg.from.cx.toFixed(1) + ' ' + y1b.toFixed(1) + ' V' + ym.toFixed(1) + ' H' + eg.to.cx.toFixed(1) + ' V' + y2t.toFixed(1);
          tEdgeHtml += '<g class="mp-tr-edge" data-lvl="' + eg.level + '" data-idx="' + idx + '" opacity="0">' +
            '<path d="' + d + '" fill="none" stroke="rgba(255,212,71,0.72)" stroke-width="2"/>' +
            (eg.op ? (
              '<circle cx="' + eg.to.cx.toFixed(1) + '" cy="' + ym.toFixed(1) + '" r="9" fill="#ffd447" stroke="#1e1610" stroke-width="1.5"/>' +
              '<text x="' + eg.to.cx.toFixed(1) + '" y="' + (ym + 3.8).toFixed(1) + '" text-anchor="middle" fill="#1e1610" font-size="11" font-weight="900">' + escXml(eg.op) + '</text>'
            ) : '') + '</g>';
        });
        var tNodeHtml = '';
        tNodes.forEach(function (nd, idx) {
          var isRoot = nd.level === 0;
          var stroke = colorOf(nd.raw.color, isRoot ? '#ffd447' : (nd.level === 1 ? '#e2b453' : '#6488b0'));
          var fill = isRoot ? 'rgba(255,212,71,0.18)' : (nd.level === 1 ? 'rgba(34,27,22,0.95)' : 'rgba(24,20,17,0.92)');
          var subTxt = nd.raw.value || nd.raw.sub || '';
          var baseFs = nd.level === 2 ? 11 : 12.5;
          var lf = fitTreeText(nd.raw.label, nd.w - 10, baseFs, 8.5);
          var sf = subTxt ? fitTreeText(subTxt, nd.w - 10, 9.5, 7.5) : null;
          var ly0 = sf ? (nd.cy - (lf.lines.length > 1 ? 9 : 3)) : (nd.cy - (lf.lines.length > 1 ? 3 : -4));
          var lblHtml = lf.lines.map(function (ln, li) {
            return '<text x="' + nd.cx.toFixed(1) + '" y="' + (ly0 + li * (lf.fs + 1.5)).toFixed(1) + '" text-anchor="middle" fill="' + (isRoot ? '#ffd447' : '#fff8ec') + '" font-size="' + lf.fs + '" font-weight="900">' + escXml(ln) + '</text>';
          }).join('');
          var subHtml = sf ? sf.lines.map(function (ln, li) {
            var sy0 = nd.cy + (lf.lines.length > 1 ? 13 : 12);
            return '<text x="' + nd.cx.toFixed(1) + '" y="' + (sy0 + li * (sf.fs + 1.2)).toFixed(1) + '" text-anchor="middle" fill="' + (nd.raw.value ? '#ffd447' : 'rgba(245,235,214,0.74)') + '" font-size="' + sf.fs + '" font-weight="800">' + escXml(ln) + '</text>';
          }).join('') : '';
          tNodeHtml += '<g class="mp-tr-node" data-lvl="' + nd.level + '" data-idx="' + idx + '" opacity="0">' +
            '<rect x="' + (nd.cx - nd.w * 0.5).toFixed(1) + '" y="' + (nd.cy - nd.h * 0.5).toFixed(1) + '" width="' + nd.w.toFixed(1) + '" height="' + nd.h.toFixed(1) + '" rx="6" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (isRoot ? '2.2' : '1.5') + '"/>' +
            lblHtml + subHtml + '</g>';
        });
        var trDiv = document.createElement('div');
        trDiv.innerHTML = '<svg class="mp-tree-svg" viewBox="0 0 ' + tw + ' ' + th + '" xmlns="http://www.w3.org/2000/svg">' + tEdgeHtml + tNodeHtml + '</svg>';
        var trSvg = trDiv.firstChild;
        box.appendChild(trSvg);
        treeRefs = {
          maxLvl: hasLvl2 ? 2 : 1,
          nodes: Array.from(trSvg.querySelectorAll('.mp-tr-node')).map(function (el2) { return { el: el2, lvl: Number(el2.getAttribute('data-lvl')) }; }),
          edges: Array.from(trSvg.querySelectorAll('.mp-tr-edge')).map(function (el2) { return { el: el2, lvl: Number(el2.getAttribute('data-lvl')) }; }),
        };
      }

      if (ov.sub) box.appendChild(el('div', 'mp-ov-sub', ov.sub));
      if (ov.source) box.appendChild(el('div', 'mp-ov-src', '来源：' + ov.source));
      rootEl.appendChild(box);
      return {
        ov: ov, el: box, slot: slot, autoRect: autoRect, dockTopRatio: ovDockRatioByIdx[ovIdx] || sr,
        barRefs: barRefs, sparkRef: sparkRef,
        vsRefs: vsRefs, chainRefs: chainRefs, verdictRule: verdictRule,
        newspileRefs: newspileRefs, shareRefs: shareRefs, rankRefs: rankRefs,
        lineRefs: lineRefs, voicesRefs: voicesRefs,
        graphRefs: graphRefs, wallRefs: wallRefs, treeRefs: treeRefs,
      };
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

    // 5.6 实拍/档案素材层 media[]（帧序列 / 照片 / 档案截图 doc，支持硬切、报头与荧光笔划重点）
    function resolveMediaUrl(u) { return opts.baseUrl ? new URL(u, opts.baseUrl).href : u; }
    var allMedia = Array.isArray(pack.media) ? pack.media : [];
    var mediaMounts = allMedia.map(function (m) {
      var box = el('div', 'mp-media');
      box.setAttribute('data-layout', m.layout || 'frame');
      box.setAttribute('data-kind', m.kind);
      if (m.pos && m.pos !== 'auto') box.setAttribute('data-pos', m.pos);
      else if (m.layout === 'inset') box.setAttribute('data-pos', 'bl');
      if (m.layout === 'inset' && m.adaptive !== false && opts.story) {
        var insetRect = computeInsetRect(m, opts.story, pack, {
          width: w, height: h, splitRatio: sr, layout: layout, pip: opts.pip,
        });
        if (insetRect) {
          box.style.left = insetRect.x + 'px';
          box.style.top = insetRect.y + 'px';
          box.style.right = 'auto';
          box.style.bottom = 'auto';
          box.style.width = insetRect.w + 'px';
          box.style.height = insetRect.h + 'px';
          box.style.aspectRatio = 'auto';
          box.setAttribute('data-adaptive', '1');
        } else if (isNum(m.widthPct)) {
          box.style.width = (Math.max(0.34, Math.min(0.92, m.widthPct)) * 100).toFixed(1) + '%';
        }
      } else if (m.layout === 'inset' && isNum(m.widthPct)) {
        box.style.width = (Math.max(0.34, Math.min(0.92, m.widthPct)) * 100).toFixed(1) + '%';
      }
      if (m.fit) box.setAttribute('data-fit', m.fit);
      var hasMast = !!m.masthead;
      var hasHls = Array.isArray(m.highlights) && m.highlights.length > 0;
      var flexBox = m.kind === 'doc' || hasMast;
      if (hasMast) box.setAttribute('data-has-mast', '1');
      if (hasMast) {
        var mast = el('div', 'mp-media-mast');
        mast.appendChild(el('span', '', m.masthead));
        if (m.label) mast.appendChild(el('small', '', m.label));
        box.appendChild(mast);
      }
      var stage = el('div', 'mp-media-stage');
      var imgWrap = el('div', 'mp-media-imgwrap');
      var img = document.createElement('img');
      img.className = 'mp-media-el';
      img.alt = m.label || m.id || '';
      var effFit = m.kind === 'doc' && hasHls ? 'contain' : (m.fit || (m.kind === 'doc' ? 'contain' : 'cover'));
      img.style.objectFit = effFit;
      if (m.kind !== 'doc' && !hasHls && m.treatment==='paper') {
        img.style.filter='saturate(.82) sepia(.09) contrast(.96)';
        if (m.layout==='inset') {
          box.style.background='#efe3c5';
          box.style.border='none';
          box.style.boxShadow='0 3px 12px #34230e44';
        }
        if (m.focusPoint) img.style.objectPosition=m.focusPoint.map(function(n){return n*100+'%';}).join(' ');
      }
      if (m.kind === 'photo' || m.kind === 'doc') img.src = resolveMediaUrl(m.src);
      imgWrap.appendChild(img);

      var hlRefs = [];
      var spotEl = null;
      if (hasHls) {
        var hlLayer = el('div', 'mp-media-hl-layer');
        if (m.highlights.some(function (h) { return h && h.spot; })) {
          spotEl = el('div', 'mp-media-spot');
          hlLayer.appendChild(spotEl);
        }
        m.highlights.forEach(function (hl) {
          var hEl = el('div', 'mp-media-hl');
          if (hl.color) hEl.style.background = hl.color;
          hEl.style.opacity = '0';
          hEl.style.clipPath = 'inset(0 100% 0 0)';
          hlLayer.appendChild(hEl);
          hlRefs.push({ hl: hl, el: hEl, positioned: false });
        });
        imgWrap.appendChild(hlLayer);
      }
      stage.appendChild(imgWrap);
      box.appendChild(stage);
      if (m.label && !hasMast) box.appendChild(el('div', 'mp-media-label', m.label));
      if (m.credit) box.appendChild(el('div', 'mp-media-credit', m.credit));
      rootEl.appendChild(box);
      var rawPrefix = String(m.src || '').replace(/\/?$/, '/');
      var prefix = opts.baseUrl ? new URL(rawPrefix, opts.baseUrl).href : rawPrefix;
      // 相邻全屏素材（gap <= 0.15s）接缝处默认零闪动硬切，正间隙由 effectiveMediaSpan 延长前镜填平
      var effSpan = effectiveMediaSpan(allMedia, m);
      var hardIn = m.transition === 'cut' || (m.layout === 'full' && (m.t0 <= 0.05 || allMedia.some(function (o) {
        return o && o !== m && o.layout === 'full' && Math.abs(m.t0 - o.t1) <= 0.15 + 1e-6;
      })));
      var hardOut = m.transition === 'cut' || (m.layout === 'full' && allMedia.some(function (o) {
        return o && o !== m && o.layout === 'full' && Math.abs(o.t0 - m.t1) <= 0.15 + 1e-6;
      }));
      return {
        m: m, el: box, stage: stage, imgWrap: imgWrap, img: img,
        lastFrame: 0, prefix: prefix, flexBox: flexBox, effFit: effFit,
        hlRefs: hlRefs, spotEl: spotEl, effSpan: effSpan, hardIn: hardIn, hardOut: hardOut,
        usedNatW: 0, usedNatH: 0,
      };
    });

    // 6. 口播区 / 数字人（兼容旧 split 底区·悬浮窗；pip.shots[] 支持 split/pip/window；显式禁用优先级最高）
    if (pack && pack.pip && pack.pip.autoMode === 'dynamic' && (!Array.isArray(pack.pip.shots) || !pack.pip.shots.length)) {
      pack = Object.assign({}, pack, {
        pip: Object.assign({}, pack.pip, { shots: planPresenterShots(pack, opts.story) }),
      });
    }
    var pipDisabled = isPipDisabled(pack, opts.pip);
    var pipCfg = pack.pip ? Object.assign({}, pack.pip) : {};
    if (opts.pip != null) pipCfg.enabled = !!opts.pip;
    var hasShots = !pipDisabled && Array.isArray(pipCfg.shots) && pipCfg.shots.length > 0;
    var shotModes = hasShots ? pipShotsOf(pack).map(function (s) { return s.mode; }) : [];
    var pipVideo = null;
    var pipImage = null;
    var pipSlot = null;
    var pipTime = 0;
    var imageReady = null;
    var curSrc = null;
    var talkZoneEl = null;
    var presenterBoxEl = null;
    var slotEl = null;
    var morphEnabled = pipCfg.morph !== false;
    var MORPH_DUR = 0.40;
    var morphCuts = [];
    if (hasShots) {
      pipShotsOf(pack).forEach(function (s) {
        if (s.t0 > 0) morphCuts.push(s.t0);
        if (s.t1 < pack.duration) morphCuts.push(s.t1);
      });
    }
    // 合并相邻全屏或底部停靠素材（gap <= 0.15s）后在外边界加 morph 切点
    var mergedFullCuts = mergeIntervals(
      allMedia.filter(function (m) { return m && (m.layout === 'full' || m.layout === 'dock'); }).map(function (m) { return [m.t0, m.t1]; })
        .concat((pack.overlays || []).filter(function (ov) { return ov && ov.slot === 'dock'; }).map(function (ov) { return [ov.t0, ov.t1]; })),
      0.15 + 1e-6
    );
    mergedFullCuts.forEach(function (sp) {
      if (sp[0] > 0) morphCuts.push(sp[0]);
      if (sp[1] < pack.duration) morphCuts.push(sp[1]);
    });
    morphCuts.sort(function (a, b) { return a - b; });
    morphCuts = morphCuts.filter(function (v, idx, arr) { return idx === 0 || v - arr[idx - 1] > 0.02; });

    function resolvePresenterUrl(u) { return opts.baseUrl ? new URL(u, opts.baseUrl).href : u; }
    function isVideoSrc(u) { return /\.(mp4|webm|mov)([?#]|$)/i.test(u || ''); }

    function clampedPresenterTarget(v) {
      var durV = isFinite(v.duration) && v.duration > 0 ? Math.max(0, v.duration - 0.001) : pipTime;
      return Math.max(0, Math.min(durV, pipTime));
    }

    // Live rendering can run faster than video decoding. Keep the latest requested
    // time and catch up after seeked instead of cancelling a seek on every frame.
    function syncPresenter() {
      if (!pipVideo || pipVideo._mpWaitActive || pipVideo.readyState < 1 || pipVideo.seeking) return;
      var target = clampedPresenterTarget(pipVideo);
      if (Math.abs(pipVideo.currentTime - target) > 0.001) pipVideo.currentTime = target;
    }

    function waitPresenterFrame() {
      if (!pipVideo) return Promise.resolve();
      var v = pipVideo;
      if (v.error) return Promise.reject(new Error('口播视频加载失败：' + curSrc));
      if (presenterBoxEl && presenterBoxEl.style.display === 'none') {
        if (v.readyState >= 2) return Promise.resolve();
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () { done(new Error('口播视频加载超时：' + curSrc)); }, 15000);
          function done(err) {
            clearTimeout(timer);
            v.removeEventListener('loadeddata', onReady);
            v.removeEventListener('canplay', onReady);
            v.removeEventListener('error', onErr);
            if (err) reject(err); else resolve();
          }
          function onReady() { if (v.readyState >= 2) done(); }
          function onErr() { done(new Error('口播视频加载失败：' + curSrc)); }
          v.addEventListener('loadeddata', onReady);
          v.addEventListener('canplay', onReady);
          v.addEventListener('error', onErr);
        });
      }

      function waitMeta() {
        if (v.readyState >= 1) return Promise.resolve();
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () { done(new Error('口播视频加载超时：' + curSrc)); }, 15000);
          function done(err) {
            clearTimeout(timer);
            v.removeEventListener('loadedmetadata', onReady);
            v.removeEventListener('loadeddata', onReady);
            v.removeEventListener('error', onErr);
            if (err) reject(err); else resolve();
          }
          function onReady() { if (v.readyState >= 1) done(); }
          function onErr() { done(new Error('口播视频加载失败：' + curSrc)); }
          v.addEventListener('loadedmetadata', onReady);
          v.addEventListener('loadeddata', onReady);
          v.addEventListener('error', onErr);
        });
      }

      function waitSeekAndPresent(target, allowRetry) {
        return new Promise(function (resolve, reject) {
          var settled = false;
          var rvfcFired = false;
          var rvfcMediaTime = null;
          var rvfcHandle = null;
          var readyEvents = ['loadeddata', 'canplay', 'canplaythrough', 'seeked'];
          v._mpWaitActive = true;
          var timer = setTimeout(function () { finish(new Error('口播视频定帧超时：' + curSrc)); }, 15000);
          function armRvfc() {
            if (!v.requestVideoFrameCallback || rvfcHandle != null) return;
            rvfcHandle = v.requestVideoFrameCallback(function (now, meta) {
              rvfcHandle = null;
              if (settled) return;
              // 忽略 seek 尚未完成前的旧呈帧回调，重新挂钩等待目标帧真正呈出
              if (v.seeking || Math.abs(v.currentTime - target) > 0.015) {
                armRvfc();
                return;
              }
              rvfcFired = true;
              if (meta && isNum(meta.mediaTime)) {
                rvfcMediaTime = meta.mediaTime;
                v._mpPresentedTime = meta.mediaTime;
              }
            });
          }
          function finish(err) {
            if (settled) return;
            settled = true;
            v._mpWaitActive = false;
            clearTimeout(timer);
            readyEvents.forEach(function (ev) { v.removeEventListener(ev, check); });
            v.removeEventListener('error', onErr);
            if (rvfcHandle != null && v.cancelVideoFrameCallback) {
              try { v.cancelVideoFrameCallback(rvfcHandle); } catch (_) {}
              rvfcHandle = null;
            }
            if (err) reject(err); else resolve({ rvfcFired: rvfcFired, mediaTime: rvfcMediaTime });
          }
          function afterSeeked() {
            if (typeof requestAnimationFrame !== 'function') { finish(); return; }
            var startMs = Date.now();
            function waitPaint() {
              if (settled) return;
              if (rvfcFired || Date.now() - startMs >= 60) {
                requestAnimationFrame(function () { finish(); });
              } else {
                requestAnimationFrame(waitPaint);
              }
            }
            requestAnimationFrame(waitPaint);
          }
          function onErr() { finish(new Error('口播视频加载失败：' + curSrc)); }
          function check() {
            if (v.error) { onErr(); return; }
            if (v.seeking) return;
            if (Math.abs(v.currentTime - target) > 0.015) {
              armRvfc();
              v.currentTime = target;
              return;
            }
            if (v.readyState >= 2) afterSeeked();
          }
          readyEvents.forEach(function (ev) { v.addEventListener(ev, check); });
          v.addEventListener('error', onErr);
          if (Math.abs(v.currentTime - target) > 0.001 && !v.seeking) {
            armRvfc();
            v.currentTime = target;
          } else {
            if (v.seeking) armRvfc();
            check();
          }
        }).then(function (info) {
          var presented = info && isNum(info.mediaTime) ? info.mediaTime : v._mpPresentedTime;
          if (allowRetry && isNum(presented) && Math.abs(presented - target) > 0.12) {
            var nudge = target > 0.05 ? Math.max(0, target - 0.04) : Math.min(isFinite(v.duration) ? v.duration : target + 0.04, target + 0.04);
            return waitSeekAndPresent(nudge, false).then(function () {
              return waitSeekAndPresent(target, false);
            });
          }
          v._mpLastTarget = target;
        });
      }

      return waitMeta().then(function () {
        if (v !== pipVideo) return;
        var target = clampedPresenterTarget(v);
        return waitSeekAndPresent(target, true);
      });
    }

    function setPresenterMedia(src) {
      if (!pipSlot) return;
      src = src || '';
      if (src === curSrc) return;
      if (pipVideo) {
        pipVideo.removeEventListener('loadedmetadata', syncPresenter);
        pipVideo.removeEventListener('seeked', syncPresenter);
      }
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

    var needTalkZone = !pipDisabled && ((layout === 'split') || shotModes.indexOf('split') >= 0);
    if (needTalkZone) {
      talkZoneEl = el('div', 'mp-talk-zone');
      rootEl.appendChild(talkZoneEl);
    }
    var hasFullMedia = Array.isArray(pack.media) && pack.media.some(function (m) { return m && (m.layout === 'full' || m.layout === 'dock'); });
    var hasDockOv = Array.isArray(pack.overlays) && pack.overlays.some(function (ov) { return ov && ov.slot === 'dock'; });
    var needPipBox = !pipDisabled && (
      (layout !== 'split' && pipCfg.enabled) ||
      shotModes.indexOf('pip') >= 0 ||
      ((hasFullMedia || hasDockOv) && (layout === 'split' || hasShots || pipCfg.enabled))
    );
    var anyPresenter = !pipDisabled && (needTalkZone || needPipBox || shotModes.indexOf('window') >= 0);
    if (anyPresenter) {
      // 单一持久化宿主容器，切换 split/pip/window/morph 只改类名与定位，绝不跨父节点重挂载 <video>
      presenterBoxEl = el('div', needTalkZone ? 'mp-presenter-split' : 'mp-pip');
      slotEl = el('div', 'mp-talk-slot');
      presenterBoxEl.appendChild(slotEl);
      rootEl.appendChild(presenterBoxEl);
      mountPresenterMedia(slotEl);
    }

    var curPanoramaAlpha = 0;
    var lastArrangeT = null;

    function setPanoramaAlpha(v) {
      curPanoramaAlpha = clamp01(Number(v) || 0);
      if (curPanoramaAlpha > 0.5) rootEl.setAttribute('data-panorama', '1');
      else rootEl.removeAttribute('data-panorama');
    }

    // 地名防重叠排版（通用）：
    // 1. 只避让稳定前景 UI（主持人窗/画中画实拍/卡片/字幕/geoNotes）与相邻地名；
    //    绝不把每帧移动的载具(.ms-actor-body/.ms-actor-badge)或地面装饰精灵塞进障碍表，避免飞机掠过把地名逼得满屏乱跳；
    // 2. 连续帧采用滞回锁（退让 3px / 保持 0px / 归位 8px），彻底消除 MapLibre 整数像素舍入导致的 24fps 隔帧频闪；
    //    随机 seek（非连续时间）自动清锁，保持纯 t 确定性；
    // 3. 候选耗尽时仅在压住主持人窗或实拍画中画时收起，绝不让背景地名凭空闪灭。
    function arrangeLabels(tNow) {
      var map = container.querySelector('.ms-map');
      if (!map || curPanoramaAlpha >= 0.34) return;
      var continuous = isNum(tNow) && lastArrangeT != null && tNow >= lastArrangeT && (tNow - lastArrangeT) <= 0.25;
      if (isNum(tNow)) lastArrangeT = tNow;
      var box = map.getBoundingClientRect();
      var occupied = [];
      var hardHideRects = [];
      container.querySelectorAll('.ms-gn-box,.mp-media[data-layout=inset],.mp-ov,.mp-bub,.mp-call,.mp-topic,.mp-banner,.mp-pip,.mp-presenter-window,.mp-presenter-morph,.ms-era-badge,.ms-card,.mp-cap-wrap').forEach(function (node) {
        var rect = node.getBoundingClientRect();
        if (rect.width && rect.height && node.style.visibility !== 'hidden') {
          occupied.push(rect);
          if (node.classList.contains('mp-pip') || node.classList.contains('mp-presenter-window') || node.classList.contains('mp-presenter-morph') ||
              (node.classList.contains('mp-media') && node.getAttribute('data-layout') === 'inset')) {
            hardHideRects.push(rect);
          }
        }
      });
      var labels = Array.from(map.querySelectorAll('.ms-label,.ms-reg-label,.ms-ruler-label')).filter(function (node) {
        return node.style.visibility !== 'hidden';
      });
      labels.forEach(function (node) {
        node.style.translate = '';
        node.style.flexDirection = '';
        node.style.opacity = '';
        if (!continuous) node._msSlot = null;
      });
      var items = labels.map(function (node) {
        var point = node.classList.contains('ms-label') && !['geo', 'region'].includes(node.dataset.tier);
        return { node: node, rect: node.getBoundingClientRect(), point: point,
          priority: point ? (node.dataset.state === 'active' ? 0 : 1) : 2 };
      }).sort(function (a, b) { return a.priority - b.priority; });
      function inBounds(rect) {
        return rect.left >= box.left + 2 && rect.right <= box.right - 2 &&
          rect.top >= box.top + 2 && rect.bottom <= box.bottom - 2;
      }
      function hitsOccupied(rect, pad) {
        return occupied.some(function (b) {
          return rect.left < b.right + pad && rect.right > b.left - pad &&
            rect.top < b.bottom + pad && rect.bottom > b.top - pad;
        });
      }
      function applySlot(node, item, left, x, y, doFlip, rect) {
        if (item.point && doFlip) node.style.flexDirection = left ? 'row' : 'row-reverse';
        node.style.translate = x + 'px ' + y + 'px';
        node._msSlot = { x: x, y: y, flip: !!doFlip };
        occupied.push(rect);
      }
      items.forEach(function (item) {
        var node = item.node, r = item.rect;
        var side = node.dataset.side || 'right';
        var left = side === 'left';
        var verticalSide = side === 'top' || side === 'bottom';
        var anchor = (item.point && !verticalSide) ? (left ? r.right - 5 : r.left + 5) : (r.left + r.right) / 2;
        if (!r.width || anchor < box.left || anchor > box.right || r.bottom < box.top || r.top > box.bottom) return;
        var flip = (left ? 1 : -1) * (r.width - 10);
        var step = r.height + 6;
        var shifts;
        if (!item.point) {
          shifts = [[0, 0, false]];
          for (var k = 1; k <= 4; k++) {
            shifts.push([0, k * step, false], [0, -k * step, false]);
            shifts.push([k * 24, 0, false], [-k * 24, 0, false]);
          }
        } else if (side === 'top') {
          shifts = [[0, 0, false], [0, -step, false], [0, step, false], [0, -2 * step, false], [0, 2 * step, false]];
        } else if (side === 'bottom') {
          shifts = [[0, 0, false], [0, step, false], [0, -step, false], [0, 2 * step, false], [0, -2 * step, false]];
        } else if (r.left < box.left + 2 || r.right > box.right - 2) {
          // 水平越界时优先向画面内侧翻边，避免半截牌被裁切
          shifts = [[flip, 0, true], [0, -step, false], [0, step, false], [flip, -step, true], [flip, step, true], [0, -2 * step, false], [0, 2 * step, false]];
        } else {
          // 画面内优先垂直微让，避免动辄左右 200px 大幅翻跳
          shifts = [[0, 0, false], [0, -step, false], [0, step, false], [flip, 0, true], [0, -2 * step, false], [0, 2 * step, false], [flip, -step, true], [flip, step, true]];
        }
        // 连续帧滞回保持：避免 ±1px 舍入抖动导致隔帧反复跳档
        if (continuous && node._msSlot) {
          var prev = node._msSlot;
          var homeClear = inBounds(r) && !hitsOccupied(r, 8);
          if ((prev.x !== 0 || prev.y !== 0) && homeClear) {
            applySlot(node, item, left, 0, 0, false, r);
            return;
          }
          var prevRect = { left: r.left + prev.x, right: r.right + prev.x, top: r.top + prev.y, bottom: r.bottom + prev.y };
          if (inBounds(prevRect) && !hitsOccupied(prevRect, 0)) {
            applySlot(node, item, left, prev.x, prev.y, prev.flip, prevRect);
            return;
          }
        }
        for (var si = 0; si < shifts.length; si++) {
          var shift = shifts[si];
          var x = shift[0], y = shift[1], doFlip = !!shift[2];
          var rect = { left: r.left + x, right: r.right + x, top: r.top + y, bottom: r.bottom + y };
          if (!inBounds(rect) || hitsOccupied(rect, 3)) continue;
          applySlot(node, item, left, x, y, doFlip, rect);
          return;
        }
        if (node.dataset.state === 'active' && item.point) {
          for (var dist = 1; dist <= 3; dist++) {
            for (var sign of [-1, 1]) {
              var cx = Math.min(box.right - r.right - 6, Math.max(box.left - r.left + 6, 0));
              var cy = step * dist * sign;
              var moved = { left: r.left + cx, right: r.right + cx, top: r.top + cy, bottom: r.bottom + cy };
              if (moved.top < box.top + 2 || moved.bottom > box.bottom - 2) continue;
              if (hitsOccupied(moved, 2)) continue;
              applySlot(node, item, left, cx, cy, false, moved);
              return;
            }
          }
        }
        // 所有避让候选耗尽时，仅在仍压住主持人窗或实拍画中画时收起，避免背景地名无故闪灭
        var hitsHard = hardHideRects.some(function (b) {
          return r.left < b.right + 2 && r.right > b.left - 2 && r.top < b.bottom + 2 && r.bottom > b.top - 2;
        });
        if (hitsHard) {
          node.style.opacity = '0';
          node._msSlot = null;
          return;
        }
        node._msSlot = { x: 0, y: 0, flip: false };
        occupied.push(r);
      });
    }

    function render(t, extra) {
      t = Math.max(0, Math.min(pack.duration, t));
      if (extra && extra.panoramaAlpha != null) setPanoramaAlpha(extra.panoramaAlpha);
      var panoActive = curPanoramaAlpha > 0.05;
      var curLayoutMode = layoutAt(pack, t, layout, opts.pip, { panoramaActive: panoActive });
      rootEl.classList.toggle('mp-split', curLayoutMode === 'split');
      var curDockRatio = curLayoutMode === 'split' ? dockTopAt(pack, t, dockPlans, sr) : sr;
      rootEl.style.setProperty('--mp-dock-top', (curDockRatio * 100).toFixed(3) + '%');
      var hideInPanorama = pack.hideCardsInPanorama !== false;
      var cardPanoramaAlpha = hideInPanorama ? (1 - curPanoramaAlpha) : 1;

      if (bannerEl) {
        var bOn = inWindow(t, bannerWin[0], bannerWin[1], pack.duration);
        bannerEl.style.display = bOn ? 'block' : 'none';
      }

      // 全片唯一 hero: true 高潮金光冲击闪帧（0.04s 峰值，0.32s 柔和淡出）
      var flashAlpha = 0;
      for (var hi = 0; hi < heroMoments.length; hi++) {
        var hdt = t - heroMoments[hi];
        if (pack.heroFlash === true && hdt >= 0 && hdt < 0.32) {
          var fa = hdt < 0.04 ? (hdt / 0.04) : (1 - easeOutCubic((hdt - 0.04) / 0.28));
          if (fa > flashAlpha) flashAlpha = fa;
        }
      }
      if (flashAlpha > 0.005) {
        heroFlashEl.style.display = 'block';
        heroFlashEl.style.opacity = (flashAlpha * 0.85).toFixed(3);
      } else {
        heroFlashEl.style.display = 'none';
      }

      // 逐句动态视觉金句 callouts[]
      callMounts.forEach(function (m) {
        var c = m.c;
        var on = inWindow(t, c.t0, c.t1, pack.duration);
        m.el.style.display = on ? 'block' : 'none';
        if (!on) return;
        var enter = easeOutCubic((t - c.t0) / 0.28);
        var exit = (c.t1 < pack.duration && t > c.t1 - 0.18) ? clamp01((c.t1 - t) / 0.18) : 1;
        m.el.style.opacity = clamp01(enter * exit).toFixed(3);
        if (c.hero) {
          var scH = (1.12 - 0.12 * enter).toFixed(3);
          var rotH = m.style === 'stamp' ? (c.rotate != null ? c.rotate : -7) : 0;
          m.el.style.transform = 'translateX(-50%)' + (rotH ? (' rotate(' + rotH + 'deg)') : '') + ' scale(' + scH + ')';
        } else if (m.style === 'stamp') {
          var sc = (1.04 - 0.04 * easeOutCubic((t - c.t0) / 0.22)).toFixed(3);
          var rot = c.rotate != null ? c.rotate : -7;
          m.el.style.transform = 'translateX(-50%) rotate(' + rot + 'deg) scale(' + sc + ')';
        } else {
          var sc2 = (0.98 + 0.02 * enter).toFixed(3);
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
          var terms = (pack.terms || []).concat((opts.story && opts.story.sites || []).map(function(s){return s.name;}));
          captionGroups(cap,terms).forEach(function (parts) {
            var group=el('span','mp-term');
            group.style.whiteSpace='nowrap';
            parts.forEach(function(seg){
              var sp = el('span', 'mp-cap-seg', seg.text);
              if (seg.accent) sp.setAttribute('data-accent', seg.accent);
              else if (seg.color) sp.style.color = colorOf(seg.color, '#ffffff');
              group.appendChild(sp);
            });
            capBox.appendChild(group);
          });
          if (capBox.scrollWidth>capWrap.clientWidth && capWrap.clientWidth) {
            Array.from(capBox.children).forEach(function(group){
              if (group.getBoundingClientRect().width > capWrap.clientWidth-18*unit) group.style.whiteSpace='normal';
            });
          }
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
        if (m.slot === 'dock' && !m.fitted) {
          var top = h * (m.dockTopRatio || sr) + 44 * unit;
          var bottom = h - safePx - (chEls.length ? 64 : 24) * unit;
          var room = Math.max(1, bottom - top);
          m.el.style.setProperty('top', (top + bottom) / 2 + 'px', 'important');
          m.el.style.setProperty('--mp-plot-max', Math.max(1, room - 180 * unit) + 'px');
          var fit = Math.min(1, room / Math.max(1, m.el.scrollHeight + 6 * unit),
            m.el.clientWidth / Math.max(1, m.el.scrollWidth));
          m.el.style.setProperty('transform', 'translateY(-50%) scale(' + fit + ')', 'important');
          m.el.dataset.fit = fit.toFixed(3);
          m.fitted = true;
        } else if (m.slot === 'auto' && m.autoRect && !m.fitted) {
          var ar = m.autoRect;
          m.el.style.setProperty('left', ar.x + 'px', 'important');
          m.el.style.setProperty('width', ar.w + 'px', 'important');
          m.el.style.setProperty('top', (ar.y + ar.h * 0.5) + 'px', 'important');
          m.el.style.setProperty('--mp-plot-max', Math.max(1, ar.h - 140 * unit) + 'px');
          var fitA = Math.min(1, ar.h / Math.max(1, m.el.scrollHeight + 6 * unit),
            ar.w / Math.max(1, m.el.scrollWidth));
          m.el.dataset.fit = fitA.toFixed(3);
          m.autoFit = fitA;
          m.fitted = true;
        }
        var enter = easeOutCubic((t - ov.t0) / (ov.hero ? 0.30 : 0.28));
        var exit = (ov.t1 < pack.duration && t > ov.t1 - 0.2) ? clamp01((ov.t1 - t) / 0.2) : 1;
        m.el.style.opacity = (enter * exit * alphaPanorama).toFixed(3);
        var dx = m.slot === 'tl' || m.slot === 'bl' ? ((1 - enter) * -14).toFixed(1) : '0';
        var dy = m.slot === 'bottom' ? ((1 - enter) * 14).toFixed(1) : '0';
        var heroSc = ov.hero && m.slot !== 'dock' && m.slot !== 'auto' ? (0.98 + 0.02 * enter).toFixed(3) : null;
        if (m.slot === 'auto' && m.autoRect) {
          var scAuto = (m.autoFit || 1) * (0.97 + 0.03 * enter);
          m.el.style.setProperty('transform', 'translateY(-50%) scale(' + scAuto.toFixed(4) + ')', 'important');
        } else if (m.slot === 'bottom') m.el.style.transform = 'translateX(-50%) translateY(' + dy + 'px)' + (heroSc ? ' scale(' + heroSc + ')' : '');
        else if (m.slot === 'center') m.el.style.transform = 'translate(-50%,-50%)' + (heroSc ? ' scale(' + heroSc + ')' : '');
        else if (m.slot !== 'dock') m.el.style.transform = 'translateX(' + dx + 'px)' + (heroSc ? ' scale(' + heroSc + ')' : '');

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
        if (m.vsRefs) {
          var dtVs = t - ov.t0;
          var winOn = m.vsRefs.win && dtVs >= 0.32;
          m.vsRefs.cols.forEach(function (col, cIdx) {
            var colP = easeOutCubic((dtVs - cIdx * 0.14) / 0.24);
            col.el.style.opacity = (winOn && m.vsRefs.win !== col.key ? colP * 0.72 : colP).toFixed(3);
            if (winOn && m.vsRefs.win === col.key) col.el.setAttribute('data-win', '1');
            else col.el.removeAttribute('data-win');
            if (winOn && m.vsRefs.win !== col.key) col.el.setAttribute('data-lose', '1');
            else col.el.removeAttribute('data-lose');
          });
        }
        if (m.chainRefs) {
          var nSt = m.chainRefs.steps.length;
          var litWindow = Math.max(0.6, (ov.t1 - ov.t0) * 0.55);
          var litProg = clamp01((t - ov.t0) / litWindow);
          var litCount = Math.min(nSt, Math.floor(litProg * nSt) + 1);
          m.chainRefs.steps.forEach(function (stEl, sIdx) {
            stEl.setAttribute('data-lit', sIdx < litCount ? '1' : '0');
          });
          m.chainRefs.arrows.forEach(function (arEl, aIdx) {
            arEl.setAttribute('data-lit', aIdx + 1 < litCount ? '1' : '0');
          });
        }
        if (m.verdictRule) {
          var rp = easeOutCubic((t - ov.t0 - 0.08) / 0.36);
          m.verdictRule.style.width = (rp * 82).toFixed(1) + '%';
        }
        if (m.newspileRefs) {
          var nCards = m.newspileRefs.cards.length;
          var npSpan = Math.max(0.6, (ov.t1 - ov.t0) * 0.50);
          var dtNp = t - ov.t0;
          m.newspileRefs.cards.forEach(function (cr, idx) {
            var cStart = (npSpan * idx) / Math.max(1, nCards);
            var cp2 = easeOutCubic((dtNp - cStart) / 0.28);
            cr.el.style.opacity = cp2.toFixed(3);
            var dy2 = ((1 - cp2) * -6).toFixed(1);
            cr.el.style.transform = 'translateY(' + dy2 + 'px) rotate(' + cr.tilt + 'deg)';
          });
          if (m.newspileRefs.stamp) {
            var stAt = npSpan + 0.15;
            var sp2 = easeOutCubic((dtNp - stAt) / 0.22);
            m.newspileRefs.stamp.style.opacity = sp2.toFixed(3);
            var scS = (0.98 + 0.02 * sp2).toFixed(3);
            m.newspileRefs.stamp.style.transform = 'rotate(-8deg) scale(' + scS + ')';
          }
        }
        if (m.shareRefs) {
          var shP = easeOutCubic((t - ov.t0 - 0.06) / 0.65);
          m.shareRefs.arcs.forEach(function (ar) {
            var dash = ar.frac * shP * m.shareRefs.circ;
            if (ar.el) ar.el.setAttribute('stroke-dasharray', dash.toFixed(1) + ' ' + m.shareRefs.circ.toFixed(1));
          });
          if (m.shareRefs.numEl) {
            m.shareRefs.numEl.textContent = (ov.cumulative === true && shP < 1 ? Math.round(m.shareRefs.mainPct * shP) : m.shareRefs.mainPct) + m.shareRefs.unit;
          }
        }
        if (m.rankRefs) {
          var dtRk = t - ov.t0;
          m.rankRefs.rows.forEach(function (rr) {
            var rP = easeOutCubic((dtRk - 0.06 - rr.idx * 0.07) / 0.52);
            rr.fill.style.width = (rr.ratio * rP * 100).toFixed(1) + '%';
          });
        }
        if (m.lineRefs) {
          var lnP = easeOutCubic((t - ov.t0 - 0.06) / 0.80);
          var revealW = m.lineRefs.x0 + (m.lineRefs.width - m.lineRefs.x0) * lnP;
          if (m.lineRefs.clipRect) m.lineRefs.clipRect.setAttribute('width', revealW.toFixed(1));
          m.lineRefs.marks.forEach(function (mk) {
            var mp2 = clamp01((lnP - mk.frac * 0.88) / 0.12);
            if (mk.el) mk.el.setAttribute('opacity', mp2.toFixed(3));
          });
        }
        if (m.voicesRefs) {
          var vCount = m.voicesRefs.items.length;
          var vSpan = Math.max(0.6, (ov.t1 - ov.t0) * 0.52);
          var dtV = t - ov.t0;
          m.voicesRefs.items.forEach(function (itEl, idx) {
            var vp = easeOutCubic((dtV - (vSpan * idx) / Math.max(1, vCount)) / 0.24);
            itEl.style.opacity = vp.toFixed(3);
            itEl.style.transform = 'translateX(' + ((1 - vp) * -14).toFixed(1) + 'px)';
          });
          if (m.voicesRefs.deny) {
            var dp = easeOutCubic((dtV - vSpan - 0.14) / 0.24);
            m.voicesRefs.deny.style.opacity = dp.toFixed(3);
            m.voicesRefs.deny.style.transform = 'scale(' + (1.08 - 0.08 * dp).toFixed(3) + ')';
          }
        }
        if (m.graphRefs) {
          var dtG = t - ov.t0;
          var gSpan = Math.max(0.6, (ov.t1 - ov.t0) * 0.50);
          var nCnt = Math.max(1, m.graphRefs.nodes.length);
          var eCnt = Math.max(1, m.graphRefs.edges.length);
          var focusTarget = null;
          if (m.graphRefs.focus && m.graphRefs.focus.length) {
            m.graphRefs.focus.forEach(function (fk) { if (t >= Number(fk[0])) focusTarget = fk[1]; });
          }
          m.graphRefs.nodes.forEach(function (nd, idx) {
            var pN = easeOutCubic((dtG - (gSpan * 0.65 * idx) / nCnt) / 0.25);
            var dimN = (focusTarget != null && focusTarget !== -1 && focusTarget !== nd.id && focusTarget !== nd.idx) ? 0.38 : 1;
            if (nd.el) nd.el.setAttribute('opacity', (pN * dimN).toFixed(3));
          });
          m.graphRefs.edges.forEach(function (eg, idx) {
            var pE = easeOutCubic((dtG - gSpan * 0.35 - (gSpan * 0.55 * idx) / eCnt) / 0.28);
            var dimE = (focusTarget != null && focusTarget !== -1 && focusTarget !== eg.from && focusTarget !== eg.to) ? 0.32 : 1;
            if (eg.el) eg.el.setAttribute('opacity', (pE * dimE).toFixed(3));
          });
        }
        if (m.wallRefs) {
          var nW = m.wallRefs.cards.length;
          var focusIdx = -1;
          if (m.wallRefs.focus && m.wallRefs.focus.length) {
            m.wallRefs.focus.forEach(function (fk) { if (t >= Number(fk[0])) focusIdx = Number(fk[1]); });
          } else {
            var wProg = clamp01((t - ov.t0) / Math.max(0.5, ov.t1 - ov.t0));
            focusIdx = Math.min(nW - 1, Math.floor(wProg * nW));
          }
          m.wallRefs.cards.forEach(function (cEl, idx) {
            cEl.setAttribute('data-focus', (focusIdx === -1 || focusIdx === idx) ? '1' : '0');
          });
        }
        if (m.treeRefs) {
          var dtT = t - ov.t0;
          var stepT = Math.max(0.35, Math.min(0.75, (ov.t1 - ov.t0) * 0.28));
          m.treeRefs.nodes.forEach(function (nd) {
            var pT = easeOutCubic((dtT - nd.lvl * stepT) / 0.28);
            nd.el.setAttribute('opacity', pT.toFixed(3));
          });
          m.treeRefs.edges.forEach(function (eg) {
            var pTE = easeOutCubic((dtT - (eg.lvl - 0.35) * stepT) / 0.26);
            eg.el.setAttribute('opacity', pTE.toFixed(3));
          });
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
        var bob = '0';
        m.el.style.transform = 'scale(' + sc + ')';
        m.av.style.transform = 'translateY(' + bob + 'px)';
      });

      // 实拍/档案素材层：按有效时间窗显示照片/档案/帧序列，支持硬切、实体画框推展/收拢、contain/cover 精确坐标映射与聚光灯平滑过渡
      mediaMounts.forEach(function (mm) {
        var m = mm.m;
        var on = inWindow(t, mm.effSpan[0], mm.effSpan[1], pack.duration) && cardPanoramaAlpha > 0.03;
        mm.el.style.display = on ? 'flex' : 'none';
        if (!on) return;
        var isFull = m.layout === 'full';
        var dtIn = t - m.t0;
        var dtOut = mm.effSpan[1] - t;
        var useOut = !mm.hardOut && mm.effSpan[1] < pack.duration;
        if (isFull) {
          // 全屏实拍干脆直切（禁止进出时半透明叠化露出下方地图重影）
          mm.el.style.opacity = cardPanoramaAlpha.toFixed(3);
          mm.el.style.transform = '';
          mm.el.style.borderRadius = '';
          mm.el.style.boxShadow = '';
        } else {
          var enter = mm.hardIn ? 1 : easeOutCubic(clamp01(dtIn / 0.30));
          var exit = useOut && dtOut < 0.26 ? easeOutCubic(clamp01(dtOut / 0.26)) : 1;
          mm.el.style.opacity = (enter * exit * cardPanoramaAlpha).toFixed(3);
          if (isFull) {
            mm.el.style.transform = '';
            mm.el.style.borderRadius = '';
            mm.el.style.boxShadow = '';
          }
        }
        if (m.kind === 'clip') {
          var idx = mediaFrameAt(m, t);
          if (idx !== mm.lastFrame) {
            mm.lastFrame = idx;
            mm.img.src = mm.prefix + String(idx).padStart(4, '0') + '.' + (m.ext || 'jpg');
          }
        }
        // 荧光笔划重点：按原图比例拟合 imgWrap 盒（contain 与 cover 均精确对齐），确保 rect 像素坐标零偏移
        if (mm.hlRefs.length) {
          mm.usedNatW = mm.img.naturalWidth || 0;
          mm.usedNatH = mm.img.naturalHeight || 0;
          var iw = (Array.isArray(m.imgSize) && m.imgSize[0]) || mm.usedNatW || 1600;
          var ih = (Array.isArray(m.imgSize) && m.imgSize[1]) || mm.usedNatH || 1000;
          var stRect = { width: mm.stage.clientWidth, height: mm.stage.clientHeight };
          var sw = (stRect && stRect.width > 0 ? Math.floor(stRect.width) : mm.stage.clientWidth) || w;
          var sh = (stRect && stRect.height > 0 ? Math.floor(stRect.height) : mm.stage.clientHeight) || h;
          mm.usedStageW = sw;
          mm.usedStageH = sh;
          if (sw > 0 && sh > 0 && iw > 0 && ih > 0) {
            var rw, rh;
            if (mm.effFit === 'cover') {
              if (sw / sh > iw / ih) { rw = sw; rh = sw / (iw / ih); }
              else { rh = sh; rw = sh * (iw / ih); }
            } else {
              if (sw / sh > iw / ih) { rh = sh; rw = sh * (iw / ih); }
              else { rw = sw; rh = sw / (iw / ih); }
            }
            mm.imgWrap.style.width = Math.floor(rw) + 'px';
            mm.imgWrap.style.height = Math.floor(rh) + 'px';
            mm.imgWrap.style.flex = 'none';
            mm.img.style.objectFit = 'fill';
          }
          var spotList = [];
          mm.hlRefs.forEach(function (hr) {
            var r = hr.hl.rect;
            var norm = r[0] <= 1.001 && r[1] <= 1.001 && r[2] <= 1.001 && r[3] <= 1.001;
            var lx = norm ? r[0] * 100 : (r[0] / iw) * 100;
            var ly = norm ? r[1] * 100 : (r[1] / ih) * 100;
            var lw = norm ? r[2] * 100 : (r[2] / iw) * 100;
            var lh = norm ? r[3] * 100 : (r[3] / ih) * 100;
            hr.el.style.left = lx.toFixed(2) + '%';
            hr.el.style.top = ly.toFixed(2) + '%';
            hr.el.style.width = lw.toFixed(2) + '%';
            hr.el.style.height = lh.toFixed(2) + '%';
            if (t < hr.hl.t0) {
              hr.el.style.opacity = '0';
              hr.el.style.clipPath = 'inset(0 100% 0 0)';
            } else {
              var hp = easeOutCubic((t - hr.hl.t0) / Math.max(0.15, hr.hl.t1 - hr.hl.t0));
              hr.el.style.opacity = '1';
              hr.el.style.clipPath = 'inset(0 ' + ((1 - hp) * 100).toFixed(2) + '% 0 0)';
              if (hr.hl.spot) spotList.push({ lx: lx, ly: ly, lw: lw, lh: lh, p: hp });
            }
          });
          if (mm.spotEl) {
            if (spotList.length) {
              var curSp = spotList[spotList.length - 1];
              var prevSp = spotList.length > 1 ? spotList[spotList.length - 2] : null;
              var spX = prevSp ? (prevSp.lx + (curSp.lx - prevSp.lx) * curSp.p) : curSp.lx;
              var spY = prevSp ? (prevSp.ly + (curSp.ly - prevSp.ly) * curSp.p) : curSp.ly;
              var spW = prevSp ? (prevSp.lw + (curSp.lw - prevSp.lw) * curSp.p) : curSp.lw;
              var spH = prevSp ? (prevSp.lh + (curSp.lh - prevSp.lh) * curSp.p) : curSp.lh;
              var spOp = prevSp ? 1 : curSp.p;
              var padX = 0.8, padY = 0.8;
              mm.spotEl.style.left = Math.max(0, spX - padX).toFixed(2) + '%';
              mm.spotEl.style.top = Math.max(0, spY - padY).toFixed(2) + '%';
              mm.spotEl.style.width = Math.min(100, spW + padX * 2).toFixed(2) + '%';
              mm.spotEl.style.height = Math.min(100, spH + padY * 2).toFixed(2) + '%';
              mm.spotEl.style.opacity = spOp.toFixed(3);
            } else {
              mm.spotEl.style.opacity = '0';
            }
          }
        }
        if (isNum(m.zoom) && m.zoom > 1) {
          var ax = isNum(m.ax) ? m.ax : 0.5;
          var ay = isNum(m.ay) ? m.ay : 0.5;
          mm.imgWrap.style.transformOrigin = (ax * 100).toFixed(1) + '% ' + (ay * 100).toFixed(1) + '%';
          mm.imgWrap.style.transform = 'scale(' + m.zoom + ')';
        }
      });

      // 数字人 / 口播：单一持久化宿主容器按 presenterSpecAt 定位，永不跨父节点重挂载 <video>
      if (pipSlot && presenterBoxEl && !pipDisabled) {
        var specCfg = { baseLayout: layout, width: w, height: h, unit: unit, safePx: safePx, pipOverride: opts.pip, panoramaActive: panoActive };
        var curSpec = presenterSpecAt(pack, t, specCfg);
        var morphActive = false;
        // 仅当起止都非 split（如圆窗与侧窗同在画面上）才平滑几何位移；split ↔ pip 切换改用干净原地切换，严禁大方框横穿飞过地图正中！
        if (morphEnabled && morphCuts.length) {
          for (var mi = morphCuts.length - 1; mi >= 0; mi--) {
            var tb = morphCuts[mi];
            if (t >= tb && t < tb + MORPH_DUR) {
              var prevSp = presenterSpecAt(pack, tb - 0.002, specCfg);
              var nextSp = presenterSpecAt(pack, tb + 0.002, specCfg);
              if (prevSp && nextSp && prevSp.mode !== 'split' && nextSp.mode !== 'split' && (
                prevSp.left !== nextSp.left || prevSp.top !== nextSp.top ||
                prevSp.width !== nextSp.width || prevSp.height !== nextSp.height ||
                prevSp.radius !== nextSp.radius
              )) {
                var mp = easeOutCubic((t - tb) / MORPH_DUR);
                var ml = Math.round(prevSp.left + (nextSp.left - prevSp.left) * mp);
                var mt = Math.round(prevSp.top + (nextSp.top - prevSp.top) * mp);
                var mw = Math.round(prevSp.width + (nextSp.width - prevSp.width) * mp);
                var mh = Math.round(prevSp.height + (nextSp.height - prevSp.height) * mp);
                var mr = Math.round(prevSp.radius + (nextSp.radius - prevSp.radius) * mp);
                presenterBoxEl.className = 'mp-presenter-morph';
                presenterBoxEl.removeAttribute('data-shape');
                presenterBoxEl.removeAttribute('data-pos');
                presenterBoxEl.removeAttribute('data-side');
                presenterBoxEl.style.left = ml + 'px';
                presenterBoxEl.style.top = mt + 'px';
                presenterBoxEl.style.right = 'auto';
                presenterBoxEl.style.bottom = 'auto';
                presenterBoxEl.style.width = mw + 'px';
                presenterBoxEl.style.height = mh + 'px';
                presenterBoxEl.style.borderRadius = mr + 'px';
                presenterBoxEl.style.display = 'block';
                if (talkZoneEl) {
                  if (nextSp.mode === 'split') {
                    // 进入 split 时地图已切至 64%，底区保持实底不透明避免底部露出 36% 空黑底
                    talkZoneEl.style.display = 'flex';
                    talkZoneEl.style.opacity = '1';
                  } else if (prevSp.mode === 'split') {
                    // 离开 split 时地图已展开 100%，底区柔和淡出露出下方活地图
                    talkZoneEl.style.display = 'flex';
                    talkZoneEl.style.opacity = (1 - mp).toFixed(3);
                  } else {
                    talkZoneEl.style.display = 'none';
                    talkZoneEl.style.opacity = '1';
                  }
                }
                setPresenterMedia((nextSp.shot && nextSp.shot.src) || pipCfg.src);
                pipSlot.style.display = 'block';
                pipTime = hasShots ? presenterTimeAt(pack, nextSp.shot, t) : Math.max(0, Math.min(t, pipCfg.t1 != null ? pipCfg.t1 : pack.duration) - (pipCfg.t0 != null ? pipCfg.t0 : 0));
                syncPresenter();
                morphActive = true;
              }
              break;
            }
          }
        }
        if (!morphActive) {
          if (talkZoneEl) talkZoneEl.style.opacity = '1';
          if (!curSpec) {
            if (talkZoneEl) talkZoneEl.style.display = 'none';
            presenterBoxEl.style.display = 'none';
            pipSlot.style.display = 'none';
            pipTime = 0;
          } else {
            var activeMode = curSpec.mode;
            var dockNow = !!dockActiveAt(pack, t);
            if (talkZoneEl) talkZoneEl.style.display = (activeMode === 'split' || dockNow) ? 'flex' : 'none';
            if (activeMode === 'pip' && (curSpec.pos || 'tr') === 'tr') container.setAttribute('data-pip-tr', '1');
            else container.removeAttribute('data-pip-tr');
            if (activeMode === 'pip') {
              presenterBoxEl.className = 'mp-pip';
              presenterBoxEl.setAttribute('data-shape', curSpec.shape || 'rounded');
              presenterBoxEl.setAttribute('data-pos', curSpec.pos || 'tr');
              presenterBoxEl.removeAttribute('data-side');
            } else if (activeMode === 'window') {
              presenterBoxEl.className = 'mp-presenter-window';
              presenterBoxEl.setAttribute('data-side', curSpec.side || 'right');
              presenterBoxEl.removeAttribute('data-shape');
              presenterBoxEl.removeAttribute('data-pos');
            } else {
              presenterBoxEl.className = 'mp-presenter-split';
              presenterBoxEl.removeAttribute('data-shape');
              presenterBoxEl.removeAttribute('data-pos');
              presenterBoxEl.removeAttribute('data-side');
            }
            presenterBoxEl.style.left = curSpec.left + 'px';
            presenterBoxEl.style.top = curSpec.top + 'px';
            presenterBoxEl.style.right = 'auto';
            presenterBoxEl.style.bottom = 'auto';
            presenterBoxEl.style.width = curSpec.width + 'px';
            presenterBoxEl.style.height = curSpec.height + 'px';
            presenterBoxEl.style.borderRadius = curSpec.radius + 'px';
            presenterBoxEl.style.display = 'block';
            setPresenterMedia((curSpec.shot && curSpec.shot.src) || pipCfg.src);
            pipSlot.style.display = 'block';
            pipTime = hasShots
              ? presenterTimeAt(pack, curSpec.shot, t)
              : Math.max(0, Math.min(t, pipCfg.t1 != null ? pipCfg.t1 : pack.duration) - (pipCfg.t0 != null ? pipCfg.t0 : 0));
            syncPresenter();
          }
        }
      }
      if (pack.avoidLabelOverlap !== false) arrangeLabels(t);
      return t;
    }

    function waitMediaFrames() {
      var waits = [];
      mediaMounts.forEach(function (mm) {
        if (mm.el.style.display === 'none') return;
        var img = mm.img;
        var label = '素材加载失败：' + (mm.m.id || '') + ' (' + (mm.m.src || '') + ')';
        if (img.complete) {
          if (img.naturalWidth > 0) {
            if (img.decode) waits.push(img.decode().catch(function () {}));
            return;
          }
          waits.push(Promise.reject(new Error(label)));
          return;
        }
        waits.push(new Promise(function (resolve, reject) {
          var done = false;
          var timer = setTimeout(function () { finish(new Error('素材加载超时：' + (mm.m.id || '') + ' (' + (mm.m.src || '') + ')')); }, 8000);
          function finish(err) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            img.removeEventListener('load', onLoad);
            img.removeEventListener('error', onErr);
            if (err) reject(err);
            else resolve();
          }
          function onLoad() {
            if (img.naturalWidth > 0) {
              if (img.decode) img.decode().then(function () { finish(); }, function () { finish(); });
              else finish();
            } else {
              finish(new Error(label));
            }
          }
          function onErr() { finish(new Error(label)); }
          img.addEventListener('load', onLoad);
          img.addEventListener('error', onErr);
        }));
      });
      return Promise.all(waits);
    }

    var fontsSettled = false;
    async function seek(t, extra) {
      render(t, extra);
      await waitMediaFrames();
      if (!fontsSettled && typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
        if (document.fonts.status !== 'loaded') {
          await Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 4000); })]);
        }
        fontsSettled = document.fonts.status === 'loaded';
      }
      // 省略 imgSize 的档案图首次解码或字体就绪后，若真实宽高或舞台高度发生变化立即重排一次，确保首次与回拖像素完全一致
      var needRelayout = mediaMounts.some(function (mm) {
        if (mm.el.style.display === 'none' || !mm.hlRefs.length) return false;
        var sr = { width: mm.stage.clientWidth, height: mm.stage.clientHeight };
        var curSw = (sr && sr.width > 0 ? Math.floor(sr.width) : mm.stage.clientWidth) || 0;
        var curSh = (sr && sr.height > 0 ? Math.floor(sr.height) : mm.stage.clientHeight) || 0;
        return (mm.img.naturalWidth || 0) !== mm.usedNatW ||
          (mm.img.naturalHeight || 0) !== mm.usedNatH ||
          curSw !== mm.usedStageW || curSh !== mm.usedStageH;
      });
      if (needRelayout) render(t, extra);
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
      layoutAt: function (t, extra) { return layoutAt(pack, t, layout, opts.pip, extra); },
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
    captionGroups: captionGroups,
    captionAt: captionAt,
    calloutsAt: calloutsAt,
    chaptersStateAt: chaptersStateAt,
    activeOverlaysAt: activeOverlaysAt,
    activeBubblesAt: activeBubblesAt,
    activeMediaAt: activeMediaAt,
    mediaFrameAt: mediaFrameAt,
    computeInsetRect: computeInsetRect,
    resolveOverlayLayout: resolveOverlayLayout,
    computeDockTop: computeDockTop,
    maxSplitMapRatio: maxSplitMapRatio,
    dockTopAt: dockTopAt,
    pipShotAt: pipShotAt,
    layoutAt: layoutAt,
    splitRatioOf: splitRatioOf,
    mediaFullAt: mediaFullAt,
    presenterTimeAt: presenterTimeAt,
    presenterSpecAt: presenterSpecAt,
    planPresenterShots: planPresenterShots,
    pipShotsOf: pipShotsOf,
    pipRhythmIssues: pipRhythmIssues,
    rhythmIssues: rhythmIssues,
    productionGates: productionGates,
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
