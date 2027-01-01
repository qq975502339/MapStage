/**
 * MapStage Story 运行时（story.json v1，规范见 references/story-spec.md）。
 *
 *   const stage = await MapStage.mount(el, { preset, story });
 *   stage.duration;  await stage.seek(t);  await stage.precache();  stage.check(t);
 *
 * 纯函数部分（几何、镜头、校验、同屏计数）Node 可测：mapstage-story.test.mjs。
 * 地图部分依赖 window.maplibregl（5.6.0）、AntiqueVectorPaint（vector-paint.js）、AntiqueMapFx（map-fx.js）；
 * 用到底图样式（look.basemap）时还要 AntiqueTunerVector（tuner-vector.js），没加载就从同目录自动加载。
 * Browser: window.MapStage   Node: module.exports
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MapStage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // tuner 根目录（脚本在 <root>/assets/ 下）：vector-paint 里的资源路径（assets/polar-ice.geojson）相对它
  var SCRIPT_DIR = (function () {
    try {
      if (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) {
        return new URL('../', document.currentScript.src).href;
      }
    } catch (e) { /* ignore */ }
    return '';
  })();

  /** 阵营色：颜色表示「谁的行动」 */
  var SIDE_COLORS = { red: '#c0272d', enemy: '#5f7182', ally: '#7a1430', neutral: '#6a5a48' };
  var SAFE_AREA = [0.06, 0.22, 0.94, 0.78];
  var SAFE_AREA_PORTRAIT = [0.07, 0.14, 0.93, 0.84];
  var EARTH_R = 6371.0088;
  var DEFAULT_MOVE = 2.2;
  var LIMITS = { primary: 1, reaction: 2, active: 2, names: 2 };
  var ROLES = ['primary', 'reaction', 'background', 'residual', 'callout'];
  var ROUTE_STYLES = ['march', 'rail', 'ruler', 'flow', 'cut', 'stitch', 'cordon', 'slash', 'river-glow'];
  var REGION_PATTERNS = ['hatch', 'frost', 'wetland', 'mud'];
  var SIDES = ['red', 'enemy', 'ally', 'neutral'];
  var TIERS = ['capital', 'large', 'medium', 'small', 'pass', 'station', 'ordos', 'geo', 'region'];
  var SITE_STYLES = ['ink', 'pill', 'clean', 'clean-dark'];
  var CARD_KINDS = ['place', 'name', 'stamp', 'pair', 'table', 'photo', 'telegram', 'doc'];
  var MARKER_KINDS = ['dot-cloud', 'pulse', 'cross', 'sprite', 'spark', 'storm'];
  var BRIGHT_PNG_ICONS = {
    train: 1, ship: 1, factory: 1, town: 1,
    bridge: 1, tunnel: 1, cannon: 1, fort: 1,
    cavalry: 1, tank: 1, plane: 1, wheat: 1,
  };
  var DEFAULT_PAPER_PALETTE = {
    ground: '#fbf7ed', water: '#49a6d4', cream: '#ffffff',
    ink: '#2c3540', rail: '#ff2e24', ridge: '#eadcc2', shadow: '#d4c2a3',
  };
  var CONFIDENCE = ['A', 'B', 'C'];

  // ── 几何（自 site/assets/stage-kit.js 迁入）──────────────
  function rad(d) { return (d * Math.PI) / 180; }
  function deg(r) { return (r * 180) / Math.PI; }

  function haversineKm(a, b) {
    var dLat = rad(b[1] - a[1]);
    var dLon = rad(b[0] - a[0]);
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function bearingDeg(a, b) {
    var y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
    var x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) -
      Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  function cumulative(coords) {
    var acc = [0];
    for (var i = 1; i < coords.length; i++) acc.push(acc[i - 1] + haversineKm(coords[i - 1], coords[i]));
    return acc;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function smoothstep(t) { t = clamp01(t); return t * t * (3 - 2 * t); }

  function validatePanoramas(story, errors) {
    if (story.panoramas === undefined) {
      if (story.mode === '2d-3d') errors.push('2d-3d 模式需要 panoramas');
      return;
    }
    if (!Array.isArray(story.panoramas)) {
      errors.push('panoramas 必须是数组');
      return;
    }
    if (story.mode === '2d' && story.panoramas.length) errors.push('2d 模式不能包含全景镜头');
    if (story.mode === '2d-3d' && !story.panoramas.length) errors.push('2d-3d 模式需要至少一个全景镜头');
    var ids = new Set();
    var end = 0;
    story.panoramas.forEach(function (clip, i) {
      var label = 'panoramas[' + i + ']';
      if (!clip || typeof clip !== 'object') { errors.push(label + ' 必须是对象'); return; }
      if (typeof clip.id !== 'string' || !clip.id.trim() || ids.has(clip.id)) errors.push(label + ' 需要唯一 id');
      ids.add(clip.id);
      if (clip.dependencies !== undefined && (!Array.isArray(clip.dependencies) ||
          clip.dependencies.some(function (url) { return typeof url !== 'string' || !url.trim(); }))) {
        errors.push(label + ' 的 dependencies 需要资源路径数组');
      }
      if (typeof clip.src !== 'string' || !clip.src.trim()) errors.push(label + ' 缺少 Papercraft 场景地址 src');
      if (!Number.isFinite(clip.t0) || !Number.isFinite(clip.t1) || clip.t0 < end ||
          clip.t1 <= clip.t0 || clip.t1 > story.duration) errors.push(label + ' 时间段必须有序、无重叠且在片长内');
      if (clip.fade !== undefined && (!Number.isFinite(clip.fade) || clip.fade < 0 || clip.fade * 2 > clip.t1 - clip.t0)) {
        errors.push(label + ' 的 fade 必须介于 0 和镜头时长的一半之间');
      }
      end = clip.t1;
    });
  }

  function mountPanoramas(container, clips, storyBase, map) {
    var sources = new Map();
    var timeline = clips.map(function (clip) {
      var url = new URL(clip.src, storyBase || document.baseURI);
      if (url.origin !== root.location.origin || !/^https?:$/.test(url.protocol)) {
        throw new Error('Papercraft 场景必须与 MapStage 同源：' + clip.src);
      }
      if (!sources.has(url.href)) {
        var frame = document.createElement('iframe');
        frame.className = 'ms-panorama';
        frame.title = clip.id;
        frame.tabIndex = -1;
        frame.setAttribute('aria-hidden', 'true');
        var source = { frame: frame, api: null, lastView: null, clips: [] };
        source.ready = new Promise(function (resolve, reject) {
          var timer = setTimeout(function () {
            root.removeEventListener('message', announced);
            reject(new Error('Papercraft 场景加载超时：' + clip.src));
          }, 90000);
          function loaded() {
            var api = frame.contentWindow.mapstagePanorama;
            if (!api || typeof api.seek !== 'function') return;
            clearTimeout(timer);
            root.removeEventListener('message', announced);
            source.api = api;
            resolve();
          }
          function announced(event) {
            if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
            if (event.data === 'mapstage-panorama-ready') {
              loaded();
            } else if (event.data && event.data.type === 'mapstage-panorama-error') {
              clearTimeout(timer);
              root.removeEventListener('message', announced);
              reject(new Error('3D 场景资源加载失败 [' + (event.data.id || clip.id) + '] ' + (event.data.url || clip.src) + ': ' + (event.data.message || 'unknown')));
            }
          }
          root.addEventListener('message', announced);
          frame.addEventListener('load', loaded, { once: true });
        });
        frame.src = url.href;
        container.appendChild(frame);
        sources.set(url.href, source);
      }
      var srcObj = sources.get(url.href);
      srcObj.clips.push(clip);
      return { clip: clip, source: srcObj };
    });
    function activeAt(t) {
      return timeline.find(function (item) { return t >= item.clip.t0 && t < item.clip.t1; });
    }
    function fadeOf(clip) {
      return clip.fade === undefined ? Math.min(0.4, (clip.t1 - clip.t0) / 2) : clip.fade;
    }
    function alphaAt(t, item) {
      item = item || activeAt(t);
      if (!item) return 0;
      var clip = item.clip;
      var fade = fadeOf(clip);
      return fade ? smoothstep(Math.min(t - clip.t0, clip.t1 - t) / fade) : 1;
    }
    function printAlphaFor(source, t, shared) {
      var best = 0;
      // Shared shoreline stays opaque through the dissolve, then clears in .65 s.
      var pad = shared ? .65 : 2.0;
      var edge = shared ? pad : .8;
      for (var i = 0; i < source.clips.length; i++) {
        var c = source.clips[i];
        var a0 = c.t0 - pad;
        var a1 = c.t1 + pad;
        if (t <= a0 || t >= a1) continue;
        var v = smoothstep(Math.min(t - a0, a1 - t) / edge);
        if (v > best) best = v;
      }
      return best;
    }
    return {
      ready: Promise.all(Array.from(sources.values(), function (source) { return source.ready; })),
      activeAt: activeAt,
      alphaAt: alphaAt,
      paperStock: function () {
        var first = sources.values().next().value;
        return first && first.api && first.api.paperStock ? first.api.paperStock() : null;
      },
      groundPrints: function () {
        return Array.from(sources.values()).filter(function (source) {
          return source.api && typeof source.api.groundPrint === 'function';
        }).map(function (source) {
          var p = source.api.groundPrint();
          p.source = source;
          p.alphaAt = function (t) { return printAlphaFor(source, t, p.sharedShore); };
          return p;
        });
      },
      render: function (t) {
        var item = activeAt(t);
        var alpha = alphaAt(t, item);
        sources.forEach(function (source) {
          var visible = item && item.source === source && source.api && alpha > 0;
          source.frame.style.visibility = visible ? 'visible' : 'hidden';
          if (!visible) return;
          var local = t - item.clip.t0;
          // 传递最终机位（包括分屏、fit、限幅），不依赖原始 shots 中的 zoom。
          var view = { center: map.getCenter().toArray(), zoom: map.getZoom(), pitch: map.getPitch(),
            bearing: map.getBearing(), fov: map.transform.fov || 36.86989765,
            width: container.clientWidth, height: container.clientHeight,
            fade: fadeOf(item.clip), duration: item.clip.t1 - item.clip.t0, id: item.clip.id };
          var key = JSON.stringify([local, view]);
          if (source.lastView !== key) {
            source.api.seek(local, view);
            if (source.api.verifyAlignment && view.fade && Math.min(local,view.duration-local)<=view.fade) {
              var hasTerrain = typeof map.getTerrain === 'function' && !!map.getTerrain();
              source.api.verifyAlignment(view, hasTerrain
                ? function (p) { return projectGround(p, view, view.width, view.height) || map.project(p); }
                : function (p) { return map.project(p); });
            }
            source.lastView = key;
          }
          source.frame.style.opacity = alpha.toFixed(4);
        });
      },
      destroy: function () { sources.forEach(function (source) { source.frame.remove(); }); },
    };
  }

  /** 路线进度切片：t∈[0,1] 按里程推进 */
  function sliceRoute(coords, t) {
    var acc = cumulative(coords);
    var total = acc[acc.length - 1];
    var target = clamp01(t) * total;
    if (coords.length < 2 || total === 0) {
      return { line: coords.slice(0, 1), head: coords[0], bearing: 0, km: 0, totalKm: total };
    }
    var i = 1;
    while (i < acc.length - 1 && acc[i] < target) i++;
    var segLen = acc[i] - acc[i - 1];
    var f = segLen > 0 ? (target - acc[i - 1]) / segLen : 0;
    var a = coords[i - 1];
    var b = coords[i];
    var head = [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
    return { line: coords.slice(0, i).concat([head]), head: head, bearing: bearingDeg(a, b), km: target, totalKm: total };
  }

  /** 按起止比例 [f0, f1] 截取路线子折线（供渐隐流光短段与尾迹使用） */
  function sliceRouteSpan(coords, f0, f1) {
    var a = clamp01(f0), b = clamp01(f1);
    if (!Array.isArray(coords) || coords.length < 2 || b <= a + 1e-6) return [];
    var acc = cumulative(coords);
    var total = acc[acc.length - 1];
    if (total <= 0) return [];
    var d0 = a * total, d1 = b * total;
    var i0 = 1;
    while (i0 < acc.length - 1 && acc[i0] < d0) i0++;
    var i1 = i0;
    while (i1 < acc.length - 1 && acc[i1] < d1) i1++;
    var s0 = acc[i0] - acc[i0 - 1];
    var t0 = s0 > 0 ? (d0 - acc[i0 - 1]) / s0 : 0;
    var p0 = [lerp(coords[i0 - 1][0], coords[i0][0], t0), lerp(coords[i0 - 1][1], coords[i0][1], t0)];
    var s1 = acc[i1] - acc[i1 - 1];
    var t1 = s1 > 0 ? (d1 - acc[i1 - 1]) / s1 : 0;
    var p1 = [lerp(coords[i1 - 1][0], coords[i1][0], t1), lerp(coords[i1 - 1][1], coords[i1][1], t1)];
    var out = [p0];
    for (var k = i0; k < i1; k++) out.push(coords[k]);
    out.push(p1);
    return out;
  }

  /** 将 #RGB / #RRGGBB / rgb(...) / rgba(...) 统一规范化为 rgba(r,g,b,ALPHA) 模板，避免径向渐变退化成硬边实心圆 */
  function normalizeWashColor(col) {
    var fallback = 'rgba(118,148,74,ALPHA)';
    if (typeof col !== 'string') return fallback;
    var s = col.trim();
    if (!s) return fallback;
    if (s.indexOf('ALPHA') >= 0) return s;
    var mHex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
    if (mHex) {
      var h = mHex[1];
      var r, g, b;
      if (h.length === 3) {
        r = parseInt(h[0] + h[0], 16);
        g = parseInt(h[1] + h[1], 16);
        b = parseInt(h[2] + h[2], 16);
      } else {
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
      }
      return 'rgba(' + r + ',' + g + ',' + b + ',ALPHA)';
    }
    var mRgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
    if (mRgb) {
      return 'rgba(' + Math.round(+mRgb[1]) + ',' + Math.round(+mRgb[2]) + ',' + Math.round(+mRgb[3]) + ',ALPHA)';
    }
    return fallback;
  }

  /** 两点加弧：bend 是弦长的比例，默认 0.12 */
  function arc(a, b, opts) {
    opts = opts || {};
    var bend = opts.bend != null ? opts.bend : 0.12;
    var n = opts.steps || 32;
    var cx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * bend;
    var cy = (a[1] + b[1]) / 2 + (b[0] - a[0]) * bend;
    var out = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]]);
    }
    return out;
  }

  /** 各点到首尾连线的最大垂距（度）。≤ 0.4° 视为近共线 */
  function maxDeviation(coords) {
    if (coords.length < 3) return 0;
    var a = coords[0];
    var b = coords[coords.length - 1];
    var dx = b[0] - a[0];
    var dy = b[1] - a[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var m = 0;
    for (var i = 1; i < coords.length - 1; i++) {
      var d = Math.abs((coords[i][0] - a[0]) * dy - (coords[i][1] - a[1]) * dx) / len;
      if (d > m) m = d;
    }
    return m;
  }

  /** curve:"auto"：只有两点或近共线才加弧；其余（真实线形）原样；opts.bend 可自定义弧度 */
  function shapeRoute(coords, curve, opts) {
    if (curve === 'none' || coords.length < 2) return coords.slice();
    if (coords.length === 2 || maxDeviation(coords) <= 0.4) return arc(coords[0], coords[coords.length - 1], opts);
    return coords.slice();
  }

  /** 确定性伪随机（0..1），用于锯齿裂谷 / 火花粒子，保证同 t 逐像素可复现 */
  function detRand(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  /** 生成锯齿裂谷线（给 style:'slash' 且 jitter>0 时用） */
  function jaggedLine(coords, ampDeg, steps) {
    if (coords.length < 2) return coords.slice();
    var n = steps || 28;
    var amp = ampDeg != null ? ampDeg : 0.14;
    var out = [coords[0].slice()];
    for (var i = 1; i < n; i++) {
      var s = sliceRoute(coords, i / n);
      var prev = sliceRoute(coords, Math.max(0, (i - 1) / n)).head;
      var dx = s.head[0] - prev[0];
      var dy = s.head[1] - prev[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len;
      var ny = dx / len;
      var sign = i % 2 === 0 ? 1 : -1;
      var mag = amp * (0.45 + 0.55 * detRand(i * 19.37 + coords[0][0]));
      out.push([s.head[0] + nx * sign * mag, s.head[1] + ny * sign * mag]);
    }
    out.push(coords[coords.length - 1].slice());
    return out;
  }

  /** 沿路线生成垂直法向缝合针脚 MultiLineString（给 style:'stitch' 用） */
  function stitchTicks(coords, count, halfDeg) {
    if (coords.length < 2) return [];
    var n = count || 18;
    var h = halfDeg != null ? halfDeg : 0.18;
    var segs = [];
    for (var i = 1; i < n; i++) {
      var p = i / n;
      var a = sliceRoute(coords, Math.max(0, p - 0.01)).head;
      var b = sliceRoute(coords, Math.min(1, p + 0.01)).head;
      var c = sliceRoute(coords, p).head;
      var dx = b[0] - a[0];
      var dy = b[1] - a[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len;
      var ny = dx / len;
      segs.push([[c[0] - nx * h, c[1] - ny * h], [c[0] + nx * h, c[1] + ny * h]]);
    }
    return segs;
  }

  /** 多边形 GeoJSON 质心估算（取面积最大外环包围盒中心，供区域大字标注默认落点） */
  function polygonCentroid(gj) {
    var rings = [];
    function collect(g) {
      if (!g) return;
      if (g.type === 'FeatureCollection') (g.features || []).forEach(collect);
      else if (g.type === 'Feature') collect(g.geometry);
      else if (g.type === 'Polygon' && g.coordinates && g.coordinates[0]) rings.push(g.coordinates[0]);
      else if (g.type === 'MultiPolygon') (g.coordinates || []).forEach(function (p) { if (p && p[0]) rings.push(p[0]); });
    }
    collect(gj);
    if (!rings.length) return null;
    var best = null, bestArea = -1;
    rings.forEach(function (r) {
      var b = bbox(r);
      var a = (b[2] - b[0]) * (b[3] - b[1]);
      if (a > bestArea) { bestArea = a; best = b; }
    });
    return [(best[0] + best[2]) / 2, (best[1] + best[3]) / 2];
  }

  function bbox(points) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    points.forEach(function (p) {
      if (p[0] < b[0]) b[0] = p[0];
      if (p[1] < b[1]) b[1] = p[1];
      if (p[0] > b[2]) b[2] = p[0];
      if (p[1] > b[3]) b[3] = p[1];
    });
    return b;
  }

  function safePadding(width, height, safe) {
    var s = safe || (height > width ? SAFE_AREA_PORTRAIT : SAFE_AREA);
    return {
      left: Math.round(s[0] * width),
      top: Math.round(s[1] * height),
      right: Math.round((1 - s[2]) * width),
      bottom: Math.round((1 - s[3]) * height),
    };
  }

  // ── 俯仰感知取景（纯数学，海平面 Web Mercator，复刻 MapLibre 5.6 透视：tileSize 512、fov 36.87°）──
  // 不读地形、不看瓦片加载状态：同输入同机位。
  var FOV = 0.6435011087932844;

  function mercX(lng) { return (lng + 180) / 360; }
  function mercY(lat) { var s = Math.sin(rad(lat)); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); }
  function unmercLng(x) { return x * 360 - 180; }
  function unmercLat(y) { return (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 2 - Math.PI / 2) * 180 / Math.PI; }

  /** 地面点 → 屏幕像素（相机 { center, zoom, pitch, bearing }，视口 w×h，画面中心即 center）；在地平线后返回 null */
  function projectGround(lngLat, cam, w, h) {
    var ws = 512 * Math.pow(2, cam.zoom);
    var dx = (mercX(lngLat[0]) - mercX(cam.center[0])) * ws;
    if (Math.abs(dx) > ws / 2) dx -= Math.round(dx / ws) * ws;
    var dy = (mercY(lngLat[1]) - mercY(cam.center[1])) * ws;
    var b = rad(cam.bearing || 0);
    var p = rad(cam.pitch || 0);
    var x = dx * Math.cos(b) + dy * Math.sin(b);
    var y = -dx * Math.sin(b) + dy * Math.cos(b);
    var D = 0.5 * h / Math.tan(FOV / 2);
    var depth = D - y * Math.sin(p);
    if (depth <= D * 0.05) return null;
    return { x: w / 2 + x * D / depth, y: h / 2 + y * Math.cos(p) * D / depth };
  }

  /** 屏幕像素 → 地面点（projectGround 的逆） */
  function unprojectGround(pt, cam, w, h) {
    var D = 0.5 * h / Math.tan(FOV / 2);
    var p = rad(cam.pitch || 0);
    var sx = pt.x - w / 2;
    var sy = pt.y - h / 2;
    var y = sy * D / (D * Math.cos(p) + sy * Math.sin(p));
    var x = sx * (D - y * Math.sin(p)) / D;
    var b = rad(cam.bearing || 0);
    var ws = 512 * Math.pow(2, cam.zoom);
    var dx = x * Math.cos(b) - y * Math.sin(b);
    var dy = x * Math.sin(b) + y * Math.cos(b);
    return [unmercLng(mercX(cam.center[0]) + dx / ws), unmercLat(mercY(cam.center[1]) + dy / ws)];
  }

  /**
   * 让 points 全部落进安全区（padding = {left,top,right,bottom} 像素）的相机，计入 pitch / bearing。
   * opts: { width, height, padding, pitch, bearing, maxZoom = 9 } → { center, zoom, pitch, bearing }
   */
  function fitCamera(points, opts) {
    var w = opts.width;
    var h = opts.height;
    var pad = opts.padding || { left: 0, top: 0, right: 0, bottom: 0 };
    var maxZoom = opts.maxZoom != null ? opts.maxZoom : 9;
    var L = pad.left, T = pad.top, R = w - pad.right, B = h - pad.bottom;
    var cam = { pitch: opts.pitch || 0, bearing: opts.bearing || 0 };
    var b = bbox(points);
    cam.center = [unmercLng((mercX(b[0]) + mercX(b[2])) / 2), unmercLat((mercY(b[1]) + mercY(b[3])) / 2)];
    cam.zoom = Math.min(maxZoom, 3);

    function extent() {
      var e = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (var i = 0; i < points.length; i++) {
        var q = projectGround(points[i], cam, w, h);
        if (!q) return null;
        if (q.x < e.x0) e.x0 = q.x;
        if (q.x > e.x1) e.x1 = q.x;
        if (q.y < e.y0) e.y0 = q.y;
        if (q.y > e.y1) e.y1 = q.y;
      }
      return e;
    }
    // 把点群屏幕包围盒的中心挪到安全区中心
    function recenter(e) {
      var off = { x: w / 2 + (e.x0 + e.x1) / 2 - (L + R) / 2, y: h / 2 + (e.y0 + e.y1) / 2 - (T + B) / 2 };
      cam.center = unprojectGround(off, cam, w, h);
    }

    for (var it = 0; it < 60; it++) {
      var e = extent();
      if (!e) { cam.zoom -= 0.5; continue; }
      var sw = e.x1 - e.x0, sh = e.y1 - e.y0;
      var k = Math.min(sw > 1e-9 ? (R - L) / sw : Infinity, sh > 1e-9 ? (B - T) / sh : Infinity);
      var dz = isFinite(k) ? Math.log(k) / Math.LN2 : maxZoom - cam.zoom;
      recenter(e);
      var nz = Math.min(maxZoom, cam.zoom + Math.max(-4, Math.min(4, dz)));
      var done = Math.abs(nz - cam.zoom) < 1e-7;
      cam.zoom = nz;
      if (done) break;
    }
    // 兜底：仍有点出安全区就小步拉远（确定性步长）
    for (var g = 0; g < 400; g++) {
      var f = extent();
      if (f) {
        recenter(f);
        f = extent();
        if (f && f.x0 >= L - 0.5 && f.x1 <= R + 0.5 && f.y0 >= T - 0.5 && f.y1 <= B + 0.5) break;
      }
      cam.zoom -= 1 / 64;
    }
    return cam;
  }

  /** padding 可以是数字或 {top,right,bottom,left}；统一成对象 */
  function normPadding(p) {
    if (typeof p === 'number') return { left: p, top: p, right: p, bottom: p };
    p = p || {};
    return { left: p.left || 0, top: p.top || 0, right: p.right || 0, bottom: p.bottom || 0 };
  }

  /**
   * 镜头插值：shots = [{t, center, zoom, pitch, bearing, move?, push?, tilt?, drift?}]（t 为到位时刻，升序）。
   * 一句一动：关键帧之间 smoothstep，到位后默认可配持续慢漂（opts.drift，如 0.044 ≈ 3.0%/s 缓推），防止停稳段画面死帧。
   */
  function cameraAt(shots, time, opts) {
    if (!shots.length) return null;
    var dur = opts && isNum(opts.duration) ? opts.duration : null;
    var defDrift = opts && isNum(opts.drift) ? opts.drift : 0;
    if (time <= shots[0].t) return pick(shots[0], 0, 0);
    for (var i = 1; i < shots.length; i++) {
      var a = shots[i - 1];
      var b = shots[i];
      if (b.cut) {
        if (time < b.t) return pick(a, (time - a.t) / Math.max(0.001, b.t - a.t), time - a.t);
        continue;
      }
      var moveStart = b.t - (b.move != null ? b.move : Math.min(DEFAULT_MOVE, b.t - a.t));
      if (time < moveStart) return pick(a, (time - a.t) / Math.max(0.001, moveStart - a.t), time - a.t);
      if (time <= b.t) {
        var k = smoothstep((time - moveStart) / Math.max(0.001, b.t - moveStart));
        var holdSpan = Math.max(0, moveStart - a.t);
        var pa = pick(a, 1, holdSpan);
        // Keep a moving subject in frame throughout the lens change. Sampling only
        // the endpoints cuts across bends and overshoots a stopped convoy.
        var live = a.follow && a.follow === b.follow && a.partner === b.partner;
        if (live && a.track) pa.center = a.track(time);
        var dest = b.track ? b.track(live ? time : b.t) : b.center;
        var targetLng = dest[0] + 360 * Math.round((pa.center[0] - dest[0]) / 360);
        // On long track transitions cover the distance at the wide end of the zoom.
        // Integrating the visible world span avoids scanning blank ground at high zoom.
        var dz = b.zoom - pa.zoom;
        var pan = (a.track || b.track) && Math.abs(dz) > 3
          ? Math.expm1(-Math.LN2 * dz * k) / Math.expm1(-Math.LN2 * dz) : k;
        return {
          center: [lerp(pa.center[0], targetLng, pan), lerp(pa.center[1], dest[1], pan)],
          zoom: lerp(pa.zoom, b.zoom, k),
          pitch: lerp(pa.pitch, b.pitch || 0, k),
          bearing: lerp(pa.bearing, b.bearing || 0, k),
        };
      }
    }
    var last = shots[shots.length - 1];
    var tailSec = Math.max(0, time - last.t);
    var tailSpan = dur != null ? Math.max(0.001, dur - last.t) : Math.max(0.001, tailSec);
    return pick(last, Math.min(1, tailSec / tailSpan), tailSec);

    function pick(s, holdT, holdSec) {
      var h = smoothstep(holdT);
      var dRate = s.drift === false ? 0
        : (isNum(s.drift) ? s.drift : ((s.push != null && s.push !== 0) ? 0 : defDrift));
      var hs = Math.max(0, holdSec || 0);
      var driftZ = dRate ? Math.max(-0.42, Math.min(0.42, dRate * hs)) : 0;
      var driftB = dRate ? Math.max(-2.0, Math.min(2.0, dRate * 3.4 * hs)) : 0;
      return {
        center: s.track ? s.track(s.t + hs) : s.center.slice(),
        zoom: s.zoom + (s.push || 0) * h + driftZ,
        pitch: (s.pitch || 0) + (s.tilt || 0) * h,
        bearing: (s.bearing || 0) + (s.orbit || 0) * h + driftB,
      };
    }
  }

  // ── Story 数据：规范化与时间窗 ────────────────────────────
  function indexById(list) {
    var m = {};
    (list || []).forEach(function (x) { if (x && x.id != null) m[x.id] = x; });
    return m;
  }

  function cutFadeAt(shots, time) {
    var best = 0;
    for (var i = 1; i < (shots || []).length; i++) {
      var b = shots[i];
      if (!b.cut) continue;
      var half = (b.fade != null ? b.fade : 0.44) * 0.5;
      if (half <= 0) continue;
      var d = Math.abs(time - b.t);
      if (d < half) {
        var op = smoothstep(1 - d / half) * 0.94;
        if (op > best) best = op;
      }
    }
    return best;
  }

  function moveOf(shot) { return shot.cut ? 0 : (shot.move != null ? shot.move : DEFAULT_MOVE); }

  /** 路线上图的时间窗 [from, to)；callout 不上图，返回 null */
  // Integrate the rate analytically so seeking, shards and inset prediction agree.
  // Adjacent keyframes interpolate linearly. Zero rate holds the convoy in place.
  function trafficAt(route, start, t) {
    var keys = route && route.traffic;
    if (!keys || !keys.length) return { elapsed: Math.max(0, t - start), rate: 1 };
    function integral(at) {
      var value = 0, prev = 0, rate = 1;
      for (var i = 0; i < keys.length; i++) {
        var end = keys[i][0], next = keys[i][1];
        if (at < end) {
          var current = lerp(rate, next, clamp01((at - prev) / (end - prev)));
          return { value: value + (at - prev) * (rate + current) / 2, rate: current };
        }
        value += (end - prev) * (rate + next) / 2;
        prev = end;
        rate = next;
      }
      return { value: value + (at - prev) * rate, rate: rate };
    }
    var now = integral(t);
    return { elapsed: Math.max(0, now.value - integral(start).value), rate: now.rate };
  }

  function actorAt(a, route, t, idx) {
    var m = a.motion || {}, queue = m.mode === 'queue';
    var start = isNum(m.start) ? m.start : a.t0;
    var end = isNum(m.end) ? m.end : a.t1;
    var span = Math.max(0.01, end - start);
    var clock = trafficAt(route, start, t);
    var from = isNum(m.fromFrac) ? m.fromFrac : 0;
    var to = isNum(m.toFrac) ? m.toFrac : 1;
    var dt = clock.elapsed;
    if (queue) {
      dt -= (idx || 0) * (isNum(m.spawnGap) ? m.spawnGap : 0.45);
      var stop = isNum(m.brakeAt) ? m.brakeAt : 0.94;
      var gap = isNum(m.gapFrac) ? m.gapFrac : 0.12;
      var sign = stop < from ? -1 : 1;
      to = stop - sign * (idx || 0) * Math.min(gap, Math.abs(stop - from) / Math.max(1, (m.count || 6) - 0.5));
      span = m.travelSec || Math.min(3, span * 0.65);
    }
    var ease = m.ease || (queue || m.mode === 'brake' ? 'outCubic' : 'inOut');
    var p = easeProgress(dt / span, ease);
    var speed = (easeProgress(dt / span + 0.005, ease) - easeProgress(dt / span - 0.005, ease)) * 100;
    return { visible: t >= start && dt >= 0, frac: lerp(from, to, p), direction: to < from ? -1 : 1,
      speed: dt >= span || dt < 0 ? 0 : clamp01(speed * clock.rate * Math.abs(to - from)) };
  }

  function unwrapPath(points) {
    if (!points.length) return [];
    var last = points[0][0];
    return points.map(function (p) {
      last = p[0] + 360 * Math.round((last - p[0]) / 360);
      return [last, p[1]];
    });
  }

  // DOM and Canvas overlays do not get MapLibre's automatic world copies.
  function projectNearest(map, ll) {
    var turns = Math.round((map.getCenter().lng - ll[0]) / 360);
    return map.project(turns ? [ll[0]+turns*360,ll[1]] : ll);
  }

  function routeGeometry(route, sites) {
    var points = routePoints(route, sites);
    if (points.some(function (p) { return !p; })) return [];
    return shapeRoute(unwrapPath(points), route.curve, route.bend != null ? { bend: route.bend } : undefined);
  }

  // Resolve a continuous camera path from the same authored motion as the actors.
  function directedShots(story, size) {
    var sites = indexById(story.sites), routes = indexById(story.routes), actors = indexById(story.actors);
    return resolveShots(story, null, sites, routes, size).map(function (shot) {
      if (!shot.follow) return shot;
      var a = actors[shot.follow];
      if (!a) return shot;
      function tracker(actor) {
        var route = routes[actor.route];
        var path = actor.coords ? unwrapPath(actor.coords) : routeGeometry(route, sites);
        return function (t) {
          var state = actorAt(actor, route, Math.min(actor.t1, Math.max(actor.t0, t)), 0);
          return sliceRoute(path, state.frac).head;
        };
      }
      var primary = tracker(a), peer = shot.partner && tracker(actors[shot.partner]);
      var wrap = 360 * Math.round((shot.center[0] - primary(a.t0)[0]) / 360);
      var lead = isNum(shot.lead) && shot.lead > 0 ? shot.lead : 0;
      shot.track = function (t) {
        var tSample = lead ? Math.min(a.t1, t + lead) : t;
        var pos = primary(tSample);
        if (peer) {
          var other = peer(tSample), delta = other[0] - pos[0];
          pos = [pos[0] + (delta - Math.round(delta / 360) * 360) / 2, (pos[1] + other[1]) / 2];
        }
        var weight = isNum(shot.tracking) ? shot.tracking : 1;
        var lng = pos[0] + wrap;
        return [lerp(shot.center[0], lng, weight), lerp(shot.center[1], pos[1], weight)];
      };
      return shot;
    });
  }

  function transportIssues(story) {
    var errors = [];
    if (!story || typeof story !== 'object') return ['需要 story 对象'];
    ['routes', 'actors', 'flows', 'shots', 'biomes'].forEach(function (name) {
      var items = story[name], seen = Object.create(null);
      if (items == null) return;
      if (!Array.isArray(items)) { errors.push(name + ' 必须是数组'); return; }
      items.forEach(function (item) {
        if (!item || typeof item !== 'object') errors.push(name + ' 必须包含对象');
        else if (item.id != null && seen[item.id]) errors.push(name + ' 重复 id ' + item.id);
        else if (item.id != null) seen[item.id] = true;
      });
    });
    if (errors.length) return errors;
    var routes = indexById(story.routes), actors = indexById(story.actors);
    (story.biomes || []).forEach(function (b) {
      if (b.upright != null && typeof b.upright !== 'boolean') errors.push('biome upright 需布尔值');
      if (b.upright && (!isNum(b.t0) || !isNum(b.t1) || b.t0 < 0 || b.t0 >= b.t1 || b.t1 > story.duration ||
          !Array.isArray(b.bounds) || b.bounds.length !== 4 || !b.bounds.every(isNum) ||
          b.bounds[2] <= b.bounds[0] || b.bounds[3] <= b.bounds[1] || !Array.isArray(b.items) ||
          b.items.some(function (it) { return !it || (it.kind === 'sprite' &&
            (!isLngLat(it.lngLat) || !Object.hasOwn(story.icons || {}, it.sprite) || /^\s*</.test(story.icons[it.sprite]) ||
            it.lngLat[0]<b.bounds[0] || it.lngLat[0]>b.bounds[2] || it.lngLat[1]<b.bounds[1] || it.lngLat[1]>b.bounds[3] ||
            (it.anchorY != null && (!isNum(it.anchorY) || it.anchorY<0 || it.anchorY>1)) ||
            (it.r != null && (!isNum(it.r) || it.r <= 0)) || (it.aspect != null && (!isNum(it.aspect) || it.aspect <= 0)))); })))
        errors.push('biome ' + b.id + ' upright 需要有效范围、锚点、尺寸与已注册的图像');
      if ((b.minZoom != null && !isNum(b.minZoom)) || (b.maxZoom != null && !isNum(b.maxZoom)) ||
          (isNum(b.minZoom) && isNum(b.maxZoom) && b.minZoom >= b.maxZoom) ||
          (b.depthWash != null && typeof b.depthWash !== 'boolean') ||
          (b.contactShadow != null && typeof b.contactShadow !== 'boolean')) errors.push('biome ' + b.id + ' 缩放范围或投影无效');
    });
    var unit = function (n) { return isNum(n) && n >= 0 && n <= 1; };
    (story.routes || []).forEach(function (r) {
      var tag = 'route ' + r.id;
      if (r.fade != null && (!Array.isArray(r.fade) || r.fade.length !== 2 || !r.fade.every(isNum) ||
          r.fade[0] < (r.draw || [0, 0])[1] || r.fade[1] <= r.fade[0] || r.fade[1] > story.duration))
        errors.push(tag + ' fade 需在画完后、片尾前淡出');
      if ((r.contextOpacity != null && !unit(r.contextOpacity)) || (r.opacity != null && !unit(r.opacity)) ||
          (r.head != null && typeof r.head !== 'boolean') || (r.protect != null && typeof r.protect !== 'boolean'))
        errors.push(tag + ' opacity / contextOpacity / head / protect 无效');
      var prev = -1;
      if (r.traffic != null && (!Array.isArray(r.traffic) || !r.traffic.every(function (pair) {
        if (!Array.isArray(pair) || pair.length !== 2 || !isNum(pair[0]) || pair[0] < 0 ||
          pair[0] <= prev || pair[0] > story.duration || !unit(pair[1])) return false;
        prev = pair[0]; return true;
      }))) errors.push(tag + ' traffic 需按时间递增，速度系数为 0–1');
    });
    (story.actors || []).forEach(function (a) {
      if (!a) return;
      var m = a.motion || {};
      if (a.route && !Object.hasOwn(routes, a.route)) errors.push('actor ' + a.id + ' 未知路线 ' + a.route);
      if ((m.mode != null && ['queue', 'glide', 'race', 'brake'].indexOf(m.mode) < 0) ||
        (m.start != null && !isNum(m.start)) || (m.end != null && !isNum(m.end)) ||
        (m.start != null && m.end != null && m.end <= m.start) ||
        (m.fromFrac != null && !unit(m.fromFrac)) || (m.toFrac != null && !unit(m.toFrac)) ||
        (m.brakeAt != null && !unit(m.brakeAt)) || (m.count != null && (!Number.isInteger(m.count) || m.count < 1)) ||
        (m.travelSec != null && !(isNum(m.travelSec) && m.travelSec > 0)) || (m.gapFrac != null && !(isNum(m.gapFrac) && m.gapFrac > 0)) ||
        (m.spawnGap != null && !(isNum(m.spawnGap) && m.spawnGap >= 0))) errors.push('actor ' + a.id + ' motion 范围错误');
    });
    (story.flows || []).forEach(function (f) {
      if (!f || (f.period != null && !(isNum(f.period) && f.period > 0)) ||
          (f.count != null && (!Number.isInteger(f.count) || f.count < 1)) || !(isNum(f.t0) && isNum(f.t1) && f.t0 >= 0 && f.t1 <= story.duration && f.t1 > f.t0) ||
          (f.route ? !Object.hasOwn(routes, f.route) : !(Array.isArray(f.coords) && f.coords.length >= 2 && f.coords.every(isLngLat))))
        errors.push('flow ' + (f && f.id) + ' 路线或时间窗无效');
    });
    (story.shots || []).forEach(function (shot) {
      if (shot.corridors != null) {
        try { regionalPoints(shot, routes, indexById(story.sites)); }
        catch (err) { errors.push(err.message); }
      }
      if (shot.partner != null && (!shot.follow || shot.partner === shot.follow || !Object.hasOwn(actors, shot.partner)))
        errors.push('shot ' + shot.t + ' partner 无效');
      if ((shot.follow && !Object.hasOwn(actors, shot.follow)) || (shot.tracking != null && !unit(shot.tracking)) ||
        (shot.orbit != null && !isNum(shot.orbit))) errors.push('shot ' + shot.t + ' follow / tracking / orbit 无效');
    });
    return errors;
  }

  function routeInkAt(route, t) {
    var opacity = isNum(route.opacity) ? route.opacity : 1;
    if (route.fade) opacity *= 1 - smoothstep((t - route.fade[0]) / (route.fade[1] - route.fade[0]));
    if (route.draw && isNum(route.contextOpacity)) opacity *= lerp(1, route.contextOpacity, smoothstep((t - route.draw[1]) / 0.6));
    return opacity;
  }

  function routeWindow(route, duration) {
    if (route.role === 'callout') return null;
    var d = route.draw || [0, 0];
    var role = route.role || 'primary';
    // residual 画完后一直留到片尾；其余按 hold（缺省 = 画完即收）
    var to = role === 'residual' ? duration + 1 : (route.fade ? route.fade[1] : (route.hold != null ? route.hold : d[1]));
    return [d[0], to];
  }

  function routePoints(route, sitesById) {
    if (route.coords) return route.coords.map(function (c) { return c.slice(); });
    return (route.via || []).map(function (id) { return sitesById[id] ? sitesById[id].lngLat.slice() : null; });
  }

  /** 每个地点在 t 时的三态：active 当句 · normal 讲过 · dim 还没讲到 */
  function labelStates(story, t) {
    var beats = (story.beats || []).slice().sort(function (a, b) { return a.t - b.t; });
    var mentioned = {};
    var later = {};
    var cur = null;
    beats.forEach(function (b) {
      (b.active || []).forEach(function (id) {
        if (b.t <= t) mentioned[id] = true;
        else later[id] = true;
      });
      if (b.t <= t) cur = b;
    });
    var active = {};
    var forcedDim = {};
    if (cur) {
      (cur.active || []).forEach(function (id) { active[id] = true; });
      (cur.dim || []).forEach(function (id) { forcedDim[id] = true; });
    }
    var out = {};
    (story.sites || []).forEach(function (s) {
      if (active[s.id]) out[s.id] = 'active';
      else if (forcedDim[s.id]) out[s.id] = 'dim';
      else if (mentioned[s.id]) out[s.id] = 'normal';
      else out[s.id] = later[s.id] ? 'dim' : 'normal';
    });
    return out;
  }

  /** 生效的同屏上限（默认 LIMITS，允许 story.limits 按题材显式覆盖） */
  function effectiveLimits(story) {
    var ov = (story && story.limits) || {};
    var out = {};
    Object.keys(LIMITS).forEach(function (k) { out[k] = ov[k] != null ? ov[k] : LIMITS[k]; });
    return out;
  }

  /** t 时刻命中的时代对象（eras[]） */
  function eraAt(story, t) {
    var eras = (story && story.eras) || [];
    var dur = story && story.duration;
    for (var i = 0; i < eras.length; i++) {
      var e = eras[i];
      if (t >= e.t0 && (t < e.t1 || (dur != null && t === dur && e.t1 === dur))) return e;
    }
    return null;
  }

  /** t 时刻某区域命中的渲染状态（regions[].states[]） */
  function regionStateAt(region, t, duration) {
    var states = (region && region.states) || [];
    for (var i = 0; i < states.length; i++) {
      var s = states[i];
      if (t >= s.t0 && (t < s.t1 || (duration != null && t === duration && s.t1 === duration))) return s;
    }
    return null;
  }

  /** 综合 beats + eras（改名 / 显隐）+ 缩放区间（minZoom / maxZoom）的地点视图状态 */
  function siteViewAt(story, t, zoom) {
    var st = labelStates(story, t);
    var era = eraAt(story, t);
    var eraShownSet = {};
    ((story && story.eras) || []).forEach(function (e) {
      (e.showSites || []).forEach(function (id) { eraShownSet[id] = true; });
    });
    var curShow = {};
    var curHide = {};
    if (era) {
      (era.showSites || []).forEach(function (id) { curShow[id] = true; });
      (era.hideSites || []).forEach(function (id) { curHide[id] = true; });
    }
    var curBeat = null;
    if (story && story.narrationOnlySites) {
      var sortedBeats = (story.beats || []).slice().sort(function (a, b) { return a.t - b.t; });
      for (var bi = 0; bi < sortedBeats.length; bi++) {
        if (sortedBeats[bi].t <= t) curBeat = sortedBeats[bi];
        else break;
      }
    }
    var curContext = {};
    if (curBeat && Array.isArray(curBeat.context)) {
      curBeat.context.forEach(function (id) { curContext[id] = true; });
    }
    var out = {};
    ((story && story.sites) || []).forEach(function (s) {
      var vis = true;
      if (eraShownSet[s.id] && !curShow[s.id]) vis = false;
      if (curHide[s.id]) vis = false;
      var state = st[s.id] || 'normal';
      if (story && story.narrationOnlySites) {
        if (state !== 'active' && !curContext[s.id]) vis = false;
      }
      var bypassZoom = !!(story && (story.spotlightActive || story.narrationOnlySites) && (state === 'active' || curContext[s.id]));
      if (vis && zoom != null && !bypassZoom) {
        if (s.minZoom != null && zoom < s.minZoom) vis = false;
        if (s.maxZoom != null && zoom > s.maxZoom) vis = false;
      }
      var name = (era && era.renames && era.renames[s.id] != null) ? String(era.renames[s.id]) : s.name;
      out[s.id] = { visible: vis, name: name, state: state };
    });
    return out;
  }

  /** t 时刻的同屏计数：primary / reaction / active / names（geo / region 自然与参照注记不占 active 上限） */
  function countsAt(story, t) {
    var dur = story.duration;
    var c = { primary: 0, reaction: 0, active: 0, names: 0 };
    (story.routes || []).forEach(function (r) {
      var w = routeWindow(r, dur);
      if (!w || t < w[0] || t >= w[1]) return;
      if (r.role === 'primary' || r.role == null) c.primary++;
      else if (r.role === 'reaction') c.reaction++;
    });
    var st = labelStates(story, t);
    var sitesById = indexById(story.sites);
    Object.keys(st).forEach(function (id) {
      var tier = sitesById[id] && sitesById[id].tier;
      if (st[id] === 'active' && tier !== 'geo' && tier !== 'region') c.active++;
    });
    (story.cards || []).forEach(function (k) { if (k.kind === 'name' && t >= k.t0 && t < k.t1) c.names++; });
    return c;
  }

  /** 采样所有时间窗端点，逐区间检查同屏上限（区间内计数恒定） */
  function limitErrors(story) {
    var errs = [];
    var dur = story.duration;
    var lim = effectiveLimits(story);
    var pts = { 0: true };
    (story.routes || []).forEach(function (r) {
      var w = routeWindow(r, dur);
      if (w) { pts[w[0]] = true; pts[w[1]] = true; }
    });
    (story.beats || []).forEach(function (b) { pts[b.t] = true; });
    (story.cards || []).forEach(function (k) { pts[k.t0] = true; pts[k.t1] = true; });
    var times = Object.keys(pts).map(Number).filter(function (t) { return t >= 0 && t < dur; }).sort(function (a, b) { return a - b; });
    var seen = {};
    times.forEach(function (t) {
      var c = countsAt(story, t);
      [['primary', '主线路线'], ['reaction', '次要路线'], ['active', '同屏 active 地名'], ['names', '主体名牌']].forEach(function (p) {
        if (c[p[0]] > lim[p[0]] && !seen[p[0]]) {
          seen[p[0]] = true;
          errs.push('t=' + t + 's：' + p[1] + ' 同屏 ' + c[p[0]] + ' 个，上限 ' + lim[p[0]]);
        }
      });
    });
    return errs;
  }

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isLngLat(p) { return Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90; }

  /** 返回错误数组（不抛）。空数组 = 通过 */
  function lintStory(story) {
    var errs = [];
    if (!story || typeof story !== 'object') return ['story 必须是对象'];
    if (story.version !== 1) errs.push('version 必须是 1');
    if (!isNum(story.duration) || story.duration <= 0) errs.push('duration 必须是正数（秒）');
    ['sites', 'regions', 'eras', 'routes', 'markers', 'beats', 'shots', 'cards', 'flows', 'actors', 'biomes'].forEach(function (k) {
      if (story[k] != null && !Array.isArray(story[k])) errs.push(k + ' 必须是数组');
      else if (story[k] && story[k].some(function (v) { return !v || typeof v !== 'object'; })) errs.push(k + ' 必须包含对象');
    });
    if (errs.length) return errs;
    var paperPalette = story.look && story.look.paperPalette;
    if (paperPalette && ['ground', 'water', 'cream', 'ink', 'rail', 'ridge', 'shadow'].some(function (key) {
      return !/^#[0-9a-f]{6}$/i.test(paperPalette[key]);
    })) errs.push('look.paperPalette 需要完整的七项十六进制印刷色');
    var dur = story.duration;
    var sites = story.sites || [];
    var regions = story.regions || [];
    var eras = story.eras || [];
    var routes = story.routes || [];
    var markers = story.markers || [];
    var siteIds = indexById(sites);
    var routeIds = indexById(routes);

    // 唯一 id
    [['sites', sites], ['regions', regions], ['routes', routes], ['markers', markers]].forEach(function (p) {
      var seen = {};
      p[1].forEach(function (x) {
        if (!x.id) errs.push(p[0] + ' 里有条目缺 id');
        else if (seen[x.id]) errs.push(p[0] + ' 里 id 重复：' + x.id);
        seen[x.id] = true;
      });
    });

    // sites
    sites.forEach(function (s) {
      if (!isLngLat(s.lngLat)) errs.push('site ' + s.id + '：lngLat 必须是 [经度, 纬度]');
      if (!s.name) errs.push('site ' + s.id + '：缺 name');
      if (s.tier && TIERS.indexOf(s.tier) < 0) errs.push('site ' + s.id + '：tier 不认识（' + s.tier + '）');
      if (s.style && SITE_STYLES.indexOf(s.style) < 0) errs.push('site ' + s.id + '：style 不认识（' + s.style + '）');
      if (s.confidence && CONFIDENCE.indexOf(s.confidence) < 0) errs.push('site ' + s.id + '：confidence 只能是 A / B / C');
      if (s.confidence === 'C' && s.approx !== true) errs.push('site ' + s.id + '：confidence C 的地点必须 approx: true（不得精确落点）');
    });

    // regions
    if (regions.length && story.compliance && story.compliance.regionFills === false) {
      errs.push('compliance.regionFills 为 false 时不允许声明 regions');
    }
    regions.forEach(function (reg) {
      var tag = 'region ' + reg.id + '：';
      var srcs = (reg.builtin ? 1 : 0) + (reg.builtins ? 1 : 0) + (reg.geojson ? 1 : 0) + (reg.coords ? 1 : 0);
      if (srcs !== 1) errs.push(tag + 'builtin / builtins / geojson / coords 必须且只能选一种');
      if (reg.builtins && (!Array.isArray(reg.builtins) || !reg.builtins.length)) errs.push(tag + 'builtins 必须是非空字符串数组');
      if (reg.coords && (!Array.isArray(reg.coords) || !reg.coords.length)) errs.push(tag + 'coords 必须是非空环数组');
      if (!Array.isArray(reg.states) || !reg.states.length) {
        errs.push(tag + '必须提供非空 states 数组');
      } else {
        reg.states.forEach(function (st, si) {
          if (!isNum(st.t0) || !isNum(st.t1) || st.t0 < 0 || st.t1 > dur || st.t0 >= st.t1) {
            errs.push(tag + 'states[' + si + '] 时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
          }
          if (st.labelLngLat && !isLngLat(st.labelLngLat)) errs.push(tag + 'states[' + si + '].labelLngLat 格式错误');
          if (st.pattern && REGION_PATTERNS.indexOf(st.pattern) < 0) errs.push(tag + 'states[' + si + '].pattern 不认识（' + st.pattern + '）');
        });
      }
      if (reg.labelLngLat && !isLngLat(reg.labelLngLat)) errs.push(tag + 'labelLngLat 格式错误');
    });

    // eras
    eras.forEach(function (er, ei) {
      var tag = 'eras[' + ei + ']：';
      if (!isNum(er.t0) || !isNum(er.t1) || er.t0 < 0 || er.t1 > dur || er.t0 >= er.t1) {
        errs.push(tag + '时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
      }
      if (!er.label) errs.push(tag + '缺 label');
      if (er.renames) {
        Object.keys(er.renames).forEach(function (id) {
          if (!siteIds[id]) errs.push(tag + 'renames 引用了不存在的地点 ' + id);
        });
      }
      ['showSites', 'hideSites'].forEach(function (k) {
        (er[k] || []).forEach(function (id) {
          if (!siteIds[id]) errs.push(tag + k + ' 引用了不存在的地点 ' + id);
        });
      });
    });

    // routes
    routes.forEach(function (r) {
      var tag = 'route ' + r.id + '：';
      var role = r.role || 'primary';
      if (ROLES.indexOf(role) < 0) errs.push(tag + 'role 不认识（' + r.role + '）');
      if (r.style && ROUTE_STYLES.indexOf(r.style) < 0) errs.push(tag + 'style 不认识（' + r.style + '）');
      if (r.side && SIDES.indexOf(r.side) < 0) errs.push(tag + 'side 不认识（' + r.side + '）');
      if ((r.via && r.coords) || (!r.via && !r.coords)) {
        errs.push(tag + 'via 和 coords 二选一');
      } else if (r.via) {
        r.via.forEach(function (id) { if (!siteIds[id]) errs.push(tag + 'via 引用了不存在的地点 ' + id); });
        if (r.via.length < 2) errs.push(tag + 'via 至少两个地点');
      } else if (!Array.isArray(r.coords) || r.coords.length < 2 || !r.coords.every(isLngLat)) {
        errs.push(tag + 'coords 必须是至少两个 [经度, 纬度]');
      }
      if (role !== 'callout' || r.draw) {
        var d = r.draw;
        if (!Array.isArray(d) || d.length !== 2 || !isNum(d[0]) || !isNum(d[1])) {
          if (role !== 'callout') errs.push(tag + 'draw 必须是 [t0, t1]');
        } else {
          if (d[0] < 0 || d[1] > dur || d[0] >= d[1]) errs.push(tag + 'draw ' + JSON.stringify(d) + ' 必须满足 0 ≤ t0 < t1 ≤ duration');
          if (r.hold != null && r.hold < d[1]) errs.push(tag + 'hold (' + r.hold + ') 不能早于画完时刻 ' + d[1]);
          if (r.hold != null && r.hold > dur) errs.push(tag + 'hold (' + r.hold + ') 超出 duration');
        }
      }
    });

    // markers
    markers.forEach(function (mk) {
      var tag = 'marker ' + mk.id + '：';
      if (MARKER_KINDS.indexOf(mk.kind) < 0) errs.push(tag + 'kind 不认识（' + mk.kind + '）');
      if (!isNum(mk.t0) || !isNum(mk.t1) || mk.t0 < 0 || mk.t1 > dur || mk.t0 >= mk.t1) {
        errs.push(tag + '时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
      }
      if (mk.kind === 'dot-cloud') {
        if (!Array.isArray(mk.points) || !mk.points.length || !mk.points.every(isLngLat)) {
          errs.push(tag + 'dot-cloud 必须提供有效的 points 坐标数组');
        }
      } else if (mk.kind === 'storm') {
        // 屏幕氛围遮罩不需要经纬度坐标
      } else if ((mk.kind === 'sprite' || mk.kind === 'spark') && mk.route) {
        if (!routeIds[mk.route]) errs.push(tag + 'route 引用了不存在的路线 ' + mk.route);
      } else if (!isLngLat(mk.lngLat)) {
        errs.push(tag + '必须提供有效的 lngLat');
      }
      var customIcons = (story.icons && typeof story.icons === 'object') ? story.icons : null;
      if (mk.icon && SPRITE_ICONS.indexOf(mk.icon) < 0 && !(customIcons && customIcons[mk.icon])) {
        errs.push(tag + 'icon 不认识（' + mk.icon + '）');
      }
    });

    // biomes[] 与 actors[] 强校验（防止拼错 sprite / icon / route 静默漏画）
    var storyIcons = (story.icons && typeof story.icons === 'object') ? story.icons : null;
    (story.biomes || []).forEach(function (bm, bi) {
      var tag = 'biomes[' + ((bm && bm.id) || bi) + ']：';
      if (!bm || typeof bm !== 'object') { errs.push(tag + '必须是对象'); return; }
      if (!isNum(bm.t0) || !isNum(bm.t1) || bm.t0 < 0 || bm.t1 > dur || bm.t0 >= bm.t1) {
        errs.push(tag + '时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
      }
      if (!Array.isArray(bm.bounds) || bm.bounds.length !== 4 || !bm.bounds.every(isNum)) {
        errs.push(tag + 'bounds 必须是 [wLng, sLat, eLng, nLat]');
      }
      if (!Array.isArray(bm.items) || !bm.items.length) {
        errs.push(tag + 'items 不能为空');
      } else {
        bm.items.forEach(function (it, ii) {
          if (it && it.kind === 'canal') {
            if (!Array.isArray(it.coords) || it.coords.length < 2 || !it.coords.every(isLngLat)) {
              errs.push(tag + 'items[' + ii + '] canal 缺有效 coords（至少 2 个坐标点）');
            }
          } else if (!it || !isLngLat(it.lngLat)) {
            errs.push(tag + 'items[' + ii + '] 缺有效 lngLat');
          }
          if (it && it.kind === 'sprite' && (!it.sprite || !(storyIcons && storyIcons[it.sprite]))) {
            errs.push(tag + 'items[' + ii + '].sprite 引用了不存在的 story.icons（' + (it.sprite || '') + '）');
          }
          if (it && it.kind === 'sprite' && isNum(it.rot) && Math.abs(it.rot) > 25 && !it.topDown) {
            errs.push(tag + 'items[' + ii + '] 3/4 轴测精灵严禁大角度侧转（rot=' + it.rot + '° 超出 ±25° 会破坏立体透视；请按地图走向出图以 rot:0/flipX 贴图，确属纯正俯视才设 topDown:true）');
          }
        });
      }
    });

    (story.actors || []).forEach(function (ac, ai) {
      var tag = 'actors[' + ((ac && ac.id) || ai) + ']：';
      if (!ac || typeof ac !== 'object') { errs.push(tag + '必须是对象'); return; }
      if (!isNum(ac.t0) || !isNum(ac.t1) || ac.t0 < 0 || ac.t1 > dur || ac.t0 >= ac.t1) {
        errs.push(tag + '时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
      }
      if (ac.route) {
        if (!routeIds[ac.route]) errs.push(tag + 'route 引用了不存在的路线 ' + ac.route);
      } else if (!Array.isArray(ac.coords) || ac.coords.length < 2 || !ac.coords.every(isLngLat)) {
        errs.push(tag + '必须提供有效 route 或 coords（至少 2 个坐标点）');
      }
      if (ac.icon && SPRITE_ICONS.indexOf(ac.icon) < 0 && !(storyIcons && storyIcons[ac.icon])) {
        errs.push(tag + 'icon 不认识（' + ac.icon + '）');
      }
    });

    transportIssues(story).forEach(function (issue) { errs.push(issue); });

    // hold 不越段：当角色上限为默认（primary=1 / reaction≤2 且未放宽 limits）时，后一段 draw 开始前前一段必须已收
    var lim = effectiveLimits(story);
    ['primary', 'reaction'].forEach(function (role) {
      if (story.limits && story.limits[role] != null && lim[role] > LIMITS[role]) return;
      var list = routes.filter(function (r) { return (r.role || 'primary') === role && Array.isArray(r.draw); })
        .sort(function (a, b) { return a.draw[0] - b.draw[0]; });
      for (var i = 0; i < list.length - 1; i++) {
        var a = list[i];
        var b = list[i + 1];
        var hold = a.hold != null ? a.hold : a.draw[1];
        if (hold > b.draw[0]) {
          errs.push('route ' + a.id + '：hold ' + hold + ' 越进下一段 ' + b.id + ' 的 draw（' + b.draw[0] + '），hold 要按段末收');
        }
      }
    });

    // beats
    (story.beats || []).forEach(function (b, i) {
      if (!isNum(b.t) || b.t < 0 || b.t > dur) errs.push('beats[' + i + ']：t 必须在 0..duration');
      ['active', 'dim'].forEach(function (k) {
        (b[k] || []).forEach(function (id) { if (!siteIds[id]) errs.push('beats[' + i + '].' + k + ' 引用了不存在的地点 ' + id); });
      });
    });

    // shots
    var shots = (story.shots || []);
    shots.forEach(function (s, i) {
      var tag = 'shots[' + i + ']：';
      if (!isNum(s.t) || s.t < 0 || s.t > dur) errs.push(tag + 't 必须在 0..duration');
      if (i > 0 && isNum(s.t) && isNum(shots[i - 1].t) && s.t <= shots[i - 1].t) errs.push(tag + 't 必须严格升序');
      if (s.fit == null && !s.center && !s.corridors) errs.push(tag + '需要 fit 或 center/zoom');
      if (typeof s.fit === 'string') {
        var m = /^route:(.+)$/.exec(s.fit);
        if (!m) errs.push(tag + 'fit 字符串必须是 route:<id>');
        else if (!routeIds[m[1]]) errs.push(tag + 'fit 引用了不存在的路线 ' + m[1]);
      } else if (Array.isArray(s.fit)) {
        if (!s.fit.length) errs.push(tag + 'fit 不能为空');
        s.fit.forEach(function (id) { if (!siteIds[id]) errs.push(tag + 'fit 引用了不存在的地点 ' + id); });
      }
      if (s.center && !isLngLat(s.center)) errs.push(tag + 'center 必须是 [经度, 纬度]');
      if (i > 0 && isNum(s.t) && isNum(shots[i - 1].t) && s.t > shots[i - 1].t && !s.cut) {
        var gap = s.t - shots[i - 1].t;
        if (gap < moveOf(s)) errs.push(tag + '与上一镜头只隔 ' + gap.toFixed(2) + 's，小于 move ' + moveOf(s) + 's（一句一动，动完停稳）');
      }
      if (i > 0 && !s.cut && shots[i - 1].center && s.center && (shots[i - 1].pitch || 0) >= 35 && (s.pitch || 0) >= 35) {
        var distKm = haversineKm(shots[i - 1].center, s.center);
        if (distKm > 80) {
          errs.push(tag + '与上一高俯角地图镜头相距 ' + Math.round(distKm) + 'km，需采用正俯视机位或设 cut:true');
        }
      }
    });

    // cards
    (story.cards || []).forEach(function (k, i) {
      var tag = 'cards[' + i + ']：';
      if (CARD_KINDS.indexOf(k.kind) < 0) errs.push(tag + 'kind 不认识（' + k.kind + '）');
      if (!isNum(k.t0) || !isNum(k.t1) || k.t0 < 0 || k.t1 > dur || k.t0 >= k.t1) errs.push(tag + '时间窗必须满足 0 ≤ t0 < t1 ≤ duration');
      if (!k.text) errs.push(tag + '缺 text');
      var isStrs = function (a) { return Array.isArray(a) && a.length > 0 && a.every(function (x) { return typeof x === 'string'; }); };
      if (k.kind === 'photo' && (typeof k.src !== 'string' || !k.src)) errs.push(tag + 'photo 必须给 src（没有可靠照片就用 name 名牌，不用 AI 生成人像）');
      if (k.kind === 'table') {
        var rows = k.rows;
        if (!Array.isArray(rows) || !rows.length || !rows.every(isStrs)) {
          errs.push(tag + 'table 必须给 rows（非空的字符串行数组）');
        } else {
          var cols = rows[0].length;
          if (!rows.every(function (r) { return r.length === cols; })) errs.push(tag + 'table 每行列数必须一致');
          if (k.header !== undefined && !(isStrs(k.header) && k.header.length === cols)) errs.push(tag + 'table.header 必须是 ' + cols + ' 个字符串');
        }
      }
      if (k.lines !== undefined && !isStrs(k.lines)) errs.push(tag + 'lines 必须是非空的字符串数组');
    });

    // compliance
    var comp = story.compliance;
    if (comp && comp.full) {
      comp.full.forEach(function (w, i) {
        if (!Array.isArray(w) || w.length !== 2 || w[0] < 0 || w[1] > dur || w[0] >= w[1]) errs.push('compliance.full[' + i + ']：必须是 [t0, t1] 且在 duration 内');
      });
    }
    if (comp && comp.tenDash !== undefined && typeof comp.tenDash !== 'boolean') errs.push('compliance.tenDash：必须是 true / false');

    // mode（双模式开关：'2d' 纯 2D | '2d-3d' 2D 转 3D）
    if (story.mode !== undefined && story.mode !== '2d' && story.mode !== '2d-3d') {
      errs.push('mode 必须是 "2d" 或 "2d-3d"');
    }
    validatePanoramas(story, errs);

    // look
    var look = story.look;
    if (look != null && (typeof look !== 'object' || Array.isArray(look))) errs.push('look 必须是对象');
    else if (look && look.basemap != null) {
      var TV = tunerVector();
      if (typeof look.basemap !== 'string') errs.push('look.basemap 必须是字符串');
      else if (TV && !TV.BASEMAP_STYLES.some(function (b) { return b.id === look.basemap; })) {
        errs.push('look.basemap 不认识（' + look.basemap + '），可选：' +
          TV.BASEMAP_STYLES.map(function (b) { return b.id; }).join(' / '));
      }
    }

    try {
      errs = errs.concat(limitErrors(story));
    } catch (e) {
      errs.push('同屏上限检查失败（数据结构不完整）：' + e.message);
    }
    return errs;
  }

  /** 渲染前校验：任何一条不过都抛错（error.errors 是数组），不带病出片 */
  function validateStory(story) {
    var errs = lintStory(story);
    if (errs.length) {
      var e = new Error('Story 校验未通过（' + errs.length + ' 条）：\n' + errs.map(function (m, i) { return '  ' + (i + 1) + '. ' + m; }).join('\n'));
      e.name = 'StoryValidationError';
      e.errors = errs;
      throw e;
    }
    return { ok: true, errors: [] };
  }

  // ── 合规自检 ─────────────────────────────────────────────
  var COMPLIANCE_POINTS = [
    { id: 'taiwan', label: '台湾完整', pts: [[121.5, 25.3], [120.85, 21.9], [121.9, 24.6], [120.1, 23.1]] },
    { id: 'hainan', label: '海南完整', pts: [[110.6, 20.1], [109.5, 18.2], [108.6, 19.2], [111.05, 19.6]] },
    { id: 'nanhai', label: '南海诸岛在画内', pts: [[112.28, 3.97], [111.2, 16.5], [114.3, 10.0], [117.8, 15.1]] },
  ];

  /**
   * 南海十段线（全图镜头必画，是「不画国界」的唯一例外）。
   * 第 2–10 段：Natural Earth 10m admin-0 maritime indicator, China POV（公共领域），每段取起点 / 中点 / 终点；
   * 第 1 段（台湾以东）NE 没有，按 2013 年版标准地图的位置手工示意。
   */
  var TEN_DASH = [
    [[122.97, 23.7], [122.83, 24.72]],
    [[121.838, 21.725], [121.455, 21.306], [121.082, 20.878]],
    [[119.834, 18.814], [119.568, 18.312], [119.391, 17.775]],
    [[112.699, 3.669], [112.139, 3.461], [111.544, 3.402]],
    [[108.432, 7.367], [108.304, 6.781], [108.39, 6.186]],
    [[110.397, 12.624], [110.292, 12.052], [110.087, 11.504]],
    [[109.316, 16.587], [109.592, 16.083], [109.869, 15.576]],
    [[116.51, 8.118], [116.095, 7.699], [115.678, 7.279]],
    [[119.04, 12.362], [118.815, 11.824], [118.589, 11.285]],
    [[119.025, 15.898], [119.018, 15.326], [119.011, 14.751]],
  ];
  var TEN_DASH_ID = 'ms-ten-dash';
  // 默认深色；海面太暗（与深色的对比度 < 1.65）时换浅色。实测：宣纸 / 绢本 / 羊皮的蓝海 1.8–2.0 → 深色；
  // 夜景色阶的近黑海 1.45、水墨灰海 1.52、暗夜皮肤的海 1.59 → 浅色
  var TEN_DASH_INK = '#3b2e24';
  var TEN_DASH_LIGHT = '#e6d6ae';
  var TEN_DASH_MIN_CONTRAST = 1.65;

  /** 加十段线图层（id 不含 boundary / admin，不触发「不画国界」自检）；默认隐藏，按镜头切换 */
  function addTenDash(map, opts) {
    opts = opts || {};
    if (map.getLayer(TEN_DASH_ID)) return TEN_DASH_ID;
    map.addSource(TEN_DASH_ID, {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: TEN_DASH } },
    });
    map.addLayer({
      id: TEN_DASH_ID,
      type: 'line',
      source: TEN_DASH_ID,
      layout: { 'line-cap': 'butt', visibility: opts.visible ? 'visible' : 'none' },
      paint: {
        // 全图缩放下压在蓝色海面上，要粗、要深，否则看不出来
        'line-color': opts.color || TEN_DASH_INK,
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2.8, 5, 3.6, 8, 4.4],
      },
    }, opts.beforeId);
    return TEN_DASH_ID;
  }

  function setTenDashVisible(map, on) {
    if (!map.getLayer(TEN_DASH_ID)) return;
    var v = on ? 'visible' : 'none';
    if (map.getLayoutProperty(TEN_DASH_ID, 'visibility') !== v) map.setLayoutProperty(TEN_DASH_ID, 'visibility', v);
  }

  function complianceCheck(map, opts) {
    opts = opts || {};
    var style = map.getStyle();
    var layers = (style && style.layers) || [];
    var out = [];
    var borders = layers.filter(function (l) { return /boundary|admin/.test(l.id) || l['source-layer'] === 'boundary'; });
    out.push({ id: 'no-borders', label: '不画省界 / 国界', ok: borders.length === 0, note: borders.map(function (l) { return l.id; }).join(', ') });
    out.push({ id: 'no-fog', label: '无雾化', ok: !(style && (style.fog || (style.sky && style.sky['fog-color']))) });
    out.push({ id: 'no-vignette', label: '无暗角', ok: !map.getContainer().querySelector('.ms-vignette, .vignette') });
    if (opts.full) {
      var b = map.getBounds();
      COMPLIANCE_POINTS.forEach(function (c) {
        out.push({ id: c.id, label: c.label, ok: c.pts.every(function (p) { return b.contains(p); }) });
      });
      // story 里显式写 compliance.tenDash: false 才跳过（自担审核风险）
      if (opts.tenDash !== false) {
        var on = !!map.getLayer(TEN_DASH_ID) && map.getLayoutProperty(TEN_DASH_ID, 'visibility') !== 'none';
        out.push({ id: 'ten-dash', label: '十段线已画出', ok: on });
      }
    }
    return out;
  }

  function inFull(story, t) {
    var full = (story.compliance && story.compliance.full) || [];
    return full.some(function (w) { return t >= w[0] && t <= w[1]; });
  }

  // ── DOM / 地图 ───────────────────────────────────────────
  // 录制要求只取决于 t：所有样式一律不写 transition / animation
  var CSS =
    '.ms-root{overflow:hidden;--ms-u:1px}' +
    '.ms-map{position:absolute;inset:0}' +
    '.ms-panorama-story .maplibregl-canvas-container::after{content:"";position:absolute;inset:0;pointer-events:none;' +
    'background-image:var(--ms-paper-stock,none);background-size:360px;mix-blend-mode:multiply;opacity:var(--ms-paper-stock-op,.32)}' +
    '.ms-panorama{position:absolute;inset:0;width:100%;height:100%;border:0;z-index:3;pointer-events:none;visibility:hidden}' +
    '.ms-cards{position:absolute;inset:0;pointer-events:none;z-index:5;font-family:"Noto Serif SC",serif}' +
    '.ms-label{display:flex;align-items:center;gap:6px;font:700 16px/1 "Noto Serif SC",serif;color:#241912;' +
    '-webkit-text-stroke:3px #f6eedc;paint-order:stroke fill;white-space:nowrap;pointer-events:none}' +
    '.ms-label i{width:9px;height:9px;border-radius:50%;background:#241912;box-shadow:0 0 0 2px #f6eedc;flex:none}' +
    '.ms-label[data-tier=capital]{font-size:19px}.ms-label[data-tier=capital] i{width:11px;height:11px;border-radius:2px}' +
    '.ms-label[data-tier=pass] i{border-radius:2px;transform:rotate(45deg)}' +
    '.ms-label[data-tier=geo]{font:700 14.5px/1.15 "Noto Serif SC",serif;font-style:italic;color:#4a3522;letter-spacing:.14em;-webkit-text-stroke:3px #f7efde;paint-order:stroke fill}' +
    '.ms-label[data-tier=geo] i{display:none}' +
    '.ms-label[data-tier=region]{font:900 22px/1 "Noto Serif SC",serif;color:#332215;letter-spacing:.26em;-webkit-text-stroke:4px #f7efde;paint-order:stroke fill}' +
    '.ms-label[data-tier=region] i{display:none}' +
    '.ms-label[data-style=pill]{background:rgba(28,20,15,.94);color:#fff9ec;padding:4px 10px;border-radius:4px;border:1.5px solid #d9b56c;-webkit-text-stroke:0;text-shadow:none;box-shadow:0 2px 5px rgba(20,14,10,.36);font-size:14.5px;font-weight:700;letter-spacing:.03em;-webkit-font-smoothing:antialiased}' +
    '.ms-label[data-style=pill] i{width:7px;height:7px;background:#f2c451;box-shadow:none}' +
    '.ms-label[data-style=pill][data-tier=capital]{background:rgba(28,20,15,.95);color:#fff8e6;border:1.8px solid #f0c451;font-size:15.5px;padding:4.5px 10.5px;box-shadow:0 2px 6px rgba(20,14,10,.38)}' +
    '.ms-label[data-style=pill][data-tier=capital] i{width:8px;height:8px;background:#ffd866}' +
    '.ms-label[data-style=pill][data-state=active],.ms-label[data-style=pill][data-tier=capital][data-state=active]{background:linear-gradient(180deg,#f53d2f,#c91f16);color:#ffffff;border-color:#ffe885;font-size:16px;padding:5px 11px;box-shadow:0 0 0 2px rgba(255,232,133,.6),0 3px 8px rgba(24,14,10,.42)}' +
    '.ms-label[data-style=pill][data-state=dim],.ms-label[data-style=pill][data-tier=capital][data-state=dim]{background:rgba(46,37,30,.54);color:rgba(240,230,212,.86);border-color:rgba(190,165,126,.4);box-shadow:none;font-size:13px;padding:3px 8px}' +
    '.ms-label[data-style=pill][data-tier=capital][data-state=dim] i{width:6px;height:6px;background:rgba(218,195,155,.72)}' +
    // 手绘地图册干净无框标注（如湖名/水域/地峡直接轻字排在图面，不贴厚黑红方牌）
    '.ms-label[data-style=clean]{font:700 15.5px/1.15 "Noto Serif SC","Microsoft YaHei",sans-serif;color:#fffdf6;letter-spacing:.06em;' +
    'text-shadow:0 1.5px 4px rgba(18,32,46,.82),0 0 2px rgba(18,32,46,.78);-webkit-text-stroke:0;background:transparent;border:0;padding:0;box-shadow:none}' +
    '.ms-label[data-style=clean] i{display:none}' +
    '.ms-label[data-style=clean][data-state=active]{color:#fff7d6;font-size:17px}' +
    '.ms-label[data-style=clean][data-state=dim]{opacity:.68;font-size:13.5px}' +
    '.ms-label[data-style=clean-dark]{font:700 15.5px/1.15 "Noto Serif SC","Microsoft YaHei",sans-serif;color:#3d2c1b;letter-spacing:.08em;' +
    'text-shadow:0 0 4px rgba(247,239,222,.92),0 1px 2px rgba(247,239,222,.95);-webkit-text-stroke:0;background:transparent;border:0;padding:0;box-shadow:none}' +
    '.ms-label[data-style=clean-dark] i{display:none}' +
    '.ms-marker[data-blend=ground] svg,.ms-marker[data-blend=ground] img{filter:none!important}' +
    // 大气景深层（淡金经纬网 + 视差云影 + 轻暗角 + 区域聚光灯）
    '.ms-fx-graticule{position:absolute;inset:0;pointer-events:none;z-index:2;background-image:linear-gradient(to right,rgba(255,248,224,.10) 1px,transparent 1px),linear-gradient(to bottom,rgba(255,248,224,.10) 1px,transparent 1px);background-size:128px 128px}' +
    '.ms-fx-clouds{position:absolute;inset:-18%;pointer-events:none;z-index:3;' +
    'background:radial-gradient(ellipse 36% 18% at 22% 26%,rgba(255,253,246,.30),rgba(255,253,246,0) 70%),' +
    'radial-gradient(ellipse 42% 20% at 78% 72%,rgba(20,38,54,.15),rgba(20,38,54,0) 72%),' +
    'radial-gradient(ellipse 28% 14% at 72% 20%,rgba(255,253,246,.22),rgba(255,253,246,0) 68%)}' +
    '.ms-fx-vignette{position:absolute;inset:0;pointer-events:none;z-index:3;background:radial-gradient(ellipse 84% 78% at 50% 48%,rgba(16,24,34,0) 58%,rgba(16,24,34,.28) 100%)}' +
    '.ms-fx-paper-sheet{position:absolute;inset:0;pointer-events:none;z-index:2;mix-blend-mode:multiply;background-repeat:repeat;background-size:384px 384px;opacity:.22}' +
    '.ms-fx-spotlight{position:absolute;inset:0;pointer-events:none;z-index:3;display:none}' +
    // 动态演戏实体 actors[] 与轻药丸里程标
    '.ms-actor{position:absolute;pointer-events:none;display:none;z-index:5;transform-origin:center center}' +
    '.ms-actor-body{position:relative;display:flex;align-items:center;justify-content:center}' +
    '.ms-actor-badge{position:absolute;left:50%;top:-34px;transform:translateX(-50%);white-space:nowrap;padding:4px 10px;border-radius:6px;' +
    'font:800 19px/1.15 "Noto Sans SC","Microsoft YaHei",sans-serif;color:#2b2116;background:rgba(250,243,226,.94);' +
    'border:1.5px solid rgba(196,158,82,.85);box-shadow:0 3px 10px rgba(14,22,30,.32)}' +
    '.ms-actor-badge[data-tone=red]{background:rgba(196,38,32,.92);color:#fff8ee;border-color:#ffd770}' +
    '.ms-actor-badge[data-tone=cyan]{background:rgba(14,116,144,.92);color:#f0fbff;border-color:#7dd3fc}' +
    // 坐标引出信息层 geoNotes[]（无黑盒透明大字 + 磨砂玻璃管实时水位计）
    '.ms-geonotes-layer{position:absolute;inset:0;pointer-events:none;z-index:6;overflow:hidden}' +
    '.ms-geonotes-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}' +
    '.ms-gn-box{position:absolute;display:none;pointer-events:none}' +
    '.ms-gn-stat{text-align:left;text-shadow:0 3px 14px rgba(12,26,40,.85),0 1px 3px rgba(10,20,30,.9)}' +
    '.ms-gn-stat-kicker{font:700 15px/1.2 "Noto Sans SC","Microsoft YaHei",sans-serif;color:rgba(244,248,255,.92);letter-spacing:.06em;margin-bottom:2px}' +
    '.ms-gn-stat-val{font:900 54px/1.02 "Noto Sans SC","Microsoft YaHei",sans-serif;color:#ffe16b;letter-spacing:-.02em;white-space:nowrap}' +
    '.ms-gn-stat-val[data-tone=red]{color:#ff7b72}.ms-gn-stat-val[data-tone=white]{color:#fffdf6}' +
    '.ms-gn-stat-unit{font-size:28px;font-weight:800;margin-left:4px;color:#fff7dc}' +
    '.ms-gn-stat-sub{font:800 23px/1.25 "Noto Sans SC","Microsoft YaHei",sans-serif;color:#fffdf6;margin-top:6px;white-space:nowrap}' +
    '.ms-gn-gauge{display:flex;flex-direction:column;align-items:flex-start;gap:8px}' +
    '.ms-gn-gauge-head{text-shadow:0 2px 10px rgba(14,26,38,.92),0 1px 3px rgba(0,0,0,.9)}' +
    '.ms-gn-gauge-kicker{font:900 23px/1.15 "Noto Sans SC","Microsoft YaHei",sans-serif;color:#ffffff;letter-spacing:.04em}' +
    '.ms-gn-gauge-num{font:900 28px/1.15 "Noto Sans SC","Microsoft YaHei",sans-serif;color:#fff8dc;margin-top:2px}' +
    '.ms-gn-gauge-row{display:flex;align-items:center;gap:12px}' +
    '.ms-gn-tube{position:relative;width:36px;height:196px;border-radius:18px;' +
    'background:linear-gradient(90deg,rgba(255,255,255,.34) 0%,rgba(230,242,250,.18) 45%,rgba(190,214,232,.28) 100%);' +
    'border:2px solid rgba(255,255,255,.82);box-shadow:inset 2px 0 6px rgba(255,255,255,.58),0 8px 20px rgba(12,26,40,.42);overflow:hidden}' +
    '.ms-gn-tube::after{content:"";position:absolute;left:5px;top:9px;bottom:9px;width:6px;border-radius:3px;background:linear-gradient(180deg,rgba(255,255,255,.72),rgba(255,255,255,.15));pointer-events:none;z-index:3}' +
    '.ms-gn-fill{position:absolute;left:2px;right:2px;bottom:2px;border-radius:0 0 15px 15px;' +
    'background:linear-gradient(180deg,#7dd3fc 0%,#2892c9 52%,#176294 100%);box-shadow:inset 0 2px 4px rgba(255,255,255,.55);z-index:1}' +
    '.ms-gn-ticks{position:absolute;inset:12px 4px 12px auto;width:10px;z-index:2;pointer-events:none;' +
    'background:repeating-linear-gradient(to bottom,rgba(255,255,255,.90) 0 1.8px,transparent 1.8px 12px)}' +
    '.ms-gn-thresh{position:absolute;left:0;right:0;border-top:2.2px dashed #ef4444;z-index:4}' +
    '.ms-gn-marks{position:relative;height:196px;width:74px;font:900 18px/1 "Noto Sans SC","Microsoft YaHei",sans-serif;text-shadow:0 2px 8px rgba(10,22,34,.96)}' +
    '.ms-gn-mark-thresh{position:absolute;left:0;color:#ff8478;transform:translateY(-50%);white-space:nowrap}' +
    '.ms-gn-mark-cur{position:absolute;left:0;color:#ffffff;transform:translateY(-50%);white-space:nowrap}' +
    '.ms-gn-tag{padding:6px 12px;border-radius:8px;background:rgba(248,240,220,.93);color:#2b2116;border:1.5px solid rgba(196,158,82,.82);' +
    'font:800 23px/1.25 "Noto Sans SC","Microsoft YaHei",sans-serif;box-shadow:0 6px 18px rgba(14,22,30,.28);white-space:nowrap}' +
    '.ms-label[data-state=active]{color:#9e1d16;font-size:1.15em}.ms-label[data-state=active] i{background:#c8251d;width:12px;height:12px}' +
    '.ms-label[data-state=dim]{color:rgba(105,88,70,.62)}.ms-label[data-state=dim] i{background:rgba(130,112,92,.6)}' +
    '.ms-label[data-approx] b::after{content:"（约）";font-weight:400;font-size:.8em}' +
    '.ms-label[data-side=left]{flex-direction:row-reverse}' +
    '.ms-reg-label{font:900 20px/1.18 "Noto Serif SC",serif;color:#2e1f14;letter-spacing:.16em;white-space:nowrap;pointer-events:none;text-align:center;' +
    '-webkit-text-stroke:3.5px #f7efde;paint-order:stroke fill;text-shadow:none}' +
    '.ms-ruler-label{background:rgba(28,20,15,.95);color:#ffe7a8;font:700 13.5px/1.2 "Noto Serif SC",sans-serif;padding:4px 10px;border-radius:4px;white-space:nowrap;' +
    'border:1.5px solid #e0b85c;box-shadow:0 2px 6px rgba(0,0,0,.38);pointer-events:none}' +
    '.ms-era-badge{position:absolute;right:calc(var(--ms-u)*28);top:calc(var(--ms-u)*24);display:none;background:rgba(28,22,17,.9);color:#f5ebd6;' +
    'font:700 calc(var(--ms-u)*26)/1.25 "Noto Serif SC",sans-serif;padding:calc(var(--ms-u)*8) calc(var(--ms-u)*20);border-radius:calc(var(--ms-u)*8);' +
    'border:1px solid rgba(240,196,81,.55);letter-spacing:.08em;box-shadow:0 2px 6px rgba(0,0,0,.35)}' +
    '.ms-panorama-story .ms-label[data-style=pill]{background:rgba(30,21,16,.94);color:#fff9ec;border:1.5px solid #d9b56c;border-bottom:2px solid #9e783d;' +
    'border-radius:3px;box-shadow:0 2px 5px rgba(42,26,16,.38);font-family:"Noto Serif SC","Songti SC",serif}' +
    '.ms-panorama-story .ms-era-badge,.ms-panorama-story .ms-marker-txt{' +
    'background:rgba(30,21,16,.94);color:#fff9ec;border:1.5px solid #d9b56c;border-bottom:2px solid #9e783d;' +
    'border-radius:3px;box-shadow:0 2px 5px rgba(42,26,16,.36);font-family:"Noto Serif SC","Songti SC",serif}' +
    '.ms-panorama-story .ms-label[data-style=pill] i{background:#f2c451;border-radius:1px;transform:rotate(45deg)}' +
    '.ms-panorama-story .ms-label[data-style=pill][data-tier=capital]{background:rgba(28,20,15,.95);color:#fff8e6;border:1.8px solid #f0c451;border-bottom:2px solid #b8882e;box-shadow:0 2px 6px rgba(28,18,12,.38)}' +
    '.ms-panorama-story .ms-label[data-style=pill][data-state=active],.ms-panorama-story .ms-label[data-style=pill][data-tier=capital][data-state=active]{' +
    'background:linear-gradient(180deg,#f23b2d,#c41d15);color:#ffffff;border-color:#ffe57f;border-bottom:2px solid #d49e2a;' +
    'box-shadow:0 0 0 2px rgba(255,229,127,.55),0 3px 7px rgba(42,20,12,.38)}' +
    '.ms-panorama-story .ms-label[data-style=pill][data-state=dim],.ms-panorama-story .ms-label[data-style=pill][data-tier=capital][data-state=dim]{background:rgba(54,41,32,.52);color:rgba(244,234,216,.86);border-color:rgba(185,155,115,.4);border-bottom-width:1.5px;box-shadow:none;font-size:13px;padding:3px 8px}' +
    '.ms-panorama-story .ms-label[data-style=pill][data-tier=capital][data-state=dim] i{width:6px;height:6px;background:rgba(218,195,155,.72)}' +
    '.ms-panorama-story .ms-reg-label{-webkit-text-stroke:3.5px #f7efde;paint-order:stroke fill;text-shadow:none;font-family:"Noto Serif SC",serif;' +
    'font-weight:900;letter-spacing:.15em;opacity:1}' +
    '.ms-panorama-story .ms-ruler-label{background:rgba(30,21,16,.95);color:#ffe7a8;border:1.5px solid #dfb763;border-bottom:2px solid #a87f35;' +
    'border-radius:3px;box-shadow:0 2px 6px rgba(42,26,16,.4);font-weight:700}' +
    '.ms-panorama-story .ms-marker svg{filter:drop-shadow(1px 2px 2px rgba(48,30,18,.42))}' +
    '.ms-paper-glow{position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 90% at 20% 10%,' +
    'rgba(255,250,235,.28),rgba(255,250,235,0) 58%),linear-gradient(155deg,rgba(255,248,230,.12),rgba(120,90,60,.05))}' +
    '.ms-marker{pointer-events:none;display:flex;flex-direction:column;align-items:center}' +
    '.ms-marker-txt{margin-top:2px;background:rgba(28,20,15,.94);color:#fff9ec;font:700 12.5px/1.2 "Noto Serif SC",sans-serif;padding:2px 7px;border-radius:3px;border:1px solid #d9b56c;white-space:nowrap;box-shadow:0 2px 5px rgba(0,0,0,.35)}' +
    '.ms-storm{position:absolute;inset:0;pointer-events:none;z-index:2;display:none}' +
    '.ms-head{width:0;height:0;border-left:11px solid transparent;border-right:11px solid transparent;border-bottom:24px solid currentColor;filter:drop-shadow(0 0 1.4px #1d140e) drop-shadow(0 0 2.4px #fff7e6) drop-shadow(0 2px 3px rgba(18,12,8,.55))}' +
    '.ms-head[data-role=reaction]{border-left-width:9.5px;border-right-width:9.5px;border-bottom-width:20px}' +
    // 字卡：不透明底，压缩后不糊
    '.ms-card{position:absolute;display:none;background:#f1e7d0;color:#2b2118;border:calc(var(--ms-u)*2) solid #3a2c1e;' +
    'box-shadow:calc(var(--ms-u)*4) calc(var(--ms-u)*4) 0 rgba(43,33,24,.35)}' +
    '.ms-card b{display:block;font-weight:900;letter-spacing:.06em}.ms-card small{display:block;font-weight:600;color:#6a5a48}' +
    '.ms-card[data-kind=place]{left:calc(var(--ms-u)*96);top:calc(var(--ms-u)*70);padding:calc(var(--ms-u)*14) calc(var(--ms-u)*34)}' +
    '.ms-card[data-kind=place] b{font-size:calc(var(--ms-u)*64)}.ms-card[data-kind=place] small{font-size:calc(var(--ms-u)*26);margin-top:calc(var(--ms-u)*4)}' +
    '.ms-card[data-kind=name]{left:calc(var(--ms-u)*96);bottom:calc(var(--ms-u)*90);padding:calc(var(--ms-u)*10) calc(var(--ms-u)*28);border-left-width:calc(var(--ms-u)*14);border-left-color:#8f1d16}' +
    '.ms-card[data-kind=name] b{font-size:calc(var(--ms-u)*44)}.ms-card[data-kind=name] small{font-size:calc(var(--ms-u)*24)}' +
    '.ms-card[data-kind=stamp]{right:calc(var(--ms-u)*42);top:calc(var(--ms-u)*96);width:calc(var(--ms-u)*120);padding:calc(var(--ms-u)*12) 0;text-align:center;' +
    'background:#a3231a;color:#f6ecd6;border-color:#7a1a12;transform:rotate(-6deg);box-shadow:none}' +
    '.ms-card[data-kind=stamp] b{font-size:calc(var(--ms-u)*46);writing-mode:vertical-rl;margin:0 auto;letter-spacing:.18em}' +
    '.ms-card[data-kind=pair]{right:calc(var(--ms-u)*110);bottom:calc(var(--ms-u)*90);padding:calc(var(--ms-u)*12) calc(var(--ms-u)*40);text-align:center}' +
    '.ms-card[data-kind=pair] b{font-size:calc(var(--ms-u)*120);line-height:1.05;color:#8f1d16}.ms-card[data-kind=pair] small{font-size:calc(var(--ms-u)*26)}' +
    '.ms-card[data-kind=table],.ms-card[data-kind=photo],.ms-card[data-kind=telegram],.ms-card[data-kind=doc]{left:50%;top:50%;transform:translate(-50%,-50%);' +
    'text-align:center;max-width:78%}' +
    '.ms-card[data-kind=table] small,.ms-card[data-kind=photo] small,.ms-card[data-kind=telegram] small,.ms-card[data-kind=doc] small{font-size:calc(var(--ms-u)*22);margin-top:calc(var(--ms-u)*8)}' +
    // table：表头常亮，格子按 t 逐格点亮（未点亮的格留位不显字），片尾整表定格
    '.ms-card[data-kind=table]{padding:calc(var(--ms-u)*20) calc(var(--ms-u)*34)}' +
    '.ms-card[data-kind=table] b{font-size:calc(var(--ms-u)*38)}' +
    '.ms-tbl{border-collapse:collapse;margin:calc(var(--ms-u)*12) auto 0}' +
    '.ms-tbl th,.ms-tbl td{border:calc(var(--ms-u)*2) solid #3a2c1e;padding:calc(var(--ms-u)*8) calc(var(--ms-u)*22);font-size:calc(var(--ms-u)*30);font-weight:700;white-space:nowrap}' +
    '.ms-tbl th{background:#3a2c1e;color:#f1e7d0}.ms-tbl td[data-lit="0"]{color:transparent;background:#e3d5b4}.ms-tbl td[data-lit="1"]{background:#f6eedb}' +
    // photo：相框 + 资料照角标，出处放 sub
    '.ms-card[data-kind=photo]{padding:calc(var(--ms-u)*14) calc(var(--ms-u)*14) calc(var(--ms-u)*12);background:#f8f2e3;transform:translate(-50%,-50%) rotate(-1.2deg)}' +
    '.ms-card[data-kind=photo] img{display:block;max-width:calc(var(--ms-u)*760);max-height:calc(var(--ms-u)*420);border:calc(var(--ms-u)*2) solid #3a2c1e;filter:sepia(.28) contrast(.96)}' +
    '.ms-card[data-kind=photo] b{font-size:calc(var(--ms-u)*34);margin-top:calc(var(--ms-u)*10);letter-spacing:.04em}' +
    '.ms-tag{position:absolute;z-index:1;left:calc(var(--ms-u)*26);top:calc(var(--ms-u)*26);background:#a3231a;color:#f6ecd6;font:700 calc(var(--ms-u)*20)/1.4 "Noto Serif SC",serif;padding:0 calc(var(--ms-u)*10);letter-spacing:.2em}' +
    // telegram：窄纸条、虚线边、等宽字，电文按 t 逐字出现（未出现的字留位）
    '.ms-card[data-kind=telegram]{padding:0 0 calc(var(--ms-u)*22);background:#e9e0c6;border-style:dashed;text-align:left;min-width:calc(var(--ms-u)*520);max-width:calc(var(--ms-u)*820);' +
    'font-family:"Courier New","Noto Sans Mono CJK SC","Noto Serif SC",monospace}' +
    '.ms-card[data-kind=telegram] .ms-head-bar{background:#3a2c1e;color:#f1e7d0;font-size:calc(var(--ms-u)*22);font-weight:700;letter-spacing:.7em;padding:calc(var(--ms-u)*6) calc(var(--ms-u)*24)}' +
    '.ms-card[data-kind=telegram] b{font-size:calc(var(--ms-u)*32);line-height:1.55;font-weight:700;letter-spacing:.02em;white-space:pre-wrap;padding:calc(var(--ms-u)*18) calc(var(--ms-u)*30) 0}' +
    '.ms-card[data-kind=telegram] b i{font-style:normal;color:transparent}' +
    '.ms-card[data-kind=telegram] small{padding:0 calc(var(--ms-u)*30);text-align:right}' +
    // doc：红头标题 + 正文行 + 落款 + 印章
    '.ms-card[data-kind=doc]{padding:calc(var(--ms-u)*26) calc(var(--ms-u)*56) calc(var(--ms-u)*30);background:#f4ecd8;text-align:left;min-width:calc(var(--ms-u)*560);max-width:calc(var(--ms-u)*820)}' +
    '.ms-card[data-kind=doc] b{font-size:calc(var(--ms-u)*40);color:#8f1d16;text-align:center;padding-bottom:calc(var(--ms-u)*10);border-bottom:calc(var(--ms-u)*4) double #8f1d16;margin-bottom:calc(var(--ms-u)*12)}' +
    '.ms-doc-line{font-size:calc(var(--ms-u)*26);line-height:1.75;font-weight:600}' +
    '.ms-card[data-kind=doc] small{text-align:right;margin-top:calc(var(--ms-u)*14);padding-right:calc(var(--ms-u)*70)}' +
    '.ms-seal{position:absolute;right:calc(var(--ms-u)*34);bottom:calc(var(--ms-u)*18);width:calc(var(--ms-u)*64);height:calc(var(--ms-u)*64);border:calc(var(--ms-u)*4) solid #a3231a;color:#a3231a;' +
    'font:900 calc(var(--ms-u)*34)/calc(var(--ms-u)*56) "Noto Serif SC",serif;text-align:center;transform:rotate(-8deg)}';

  function ensureCss() {
    if (typeof document === 'undefined' || document.getElementById('ms-story-css')) return;
    var s = document.createElement('style');
    s.id = 'ms-story-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function findSkin(id) {
    var VP = root.AntiqueVectorPaint;
    return VP.SKINS.filter(function (s) { return s.id === id; })[0] || VP.SKINS[0];
  }

  // ── 底图样式（look.basemap = Studio「底图样式」的 id）────────
  // 样式表与写参数的逻辑只在 tuner-vector.js 一处（BASEMAP_STYLES / applyBasemapParams），这里只做映射
  function tunerVector() {
    if (root && root.AntiqueTunerVector) return root.AntiqueTunerVector;
    if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./tuner-vector.js');
    return null;
  }

  var HILLSHADE_KEYS = ['exaggeration', 'shadowColor', 'highlightColor', 'accentColor'];
  var VECTOR_KEYS = ['relief', 'reliefOpacity', 'elevStops', 'landcover', 'lights', 'nightRaster', 'paint'];

  /** 这份 preset / story 是否用到底图样式（决定要不要加载 tuner-vector.js） */
  function wantsBasemap(preset, story) {
    var look = (story && story.look) || {};
    var ui = (preset && preset.ui) || {};
    var v = preset && preset.vector;
    return !!(look.basemap || (ui.basemapId && ui.basemapId !== 'satellite') ||
      (v && (v.relief || v.lights || v.nightRaster)));
  }

  /**
   * preset + story → 叙事运行时的外观（纯函数）。
   * 底图来源：story.look.basemap > preset.ui.basemapId；没有底图但 preset.vector 开了海拔设色 / 灯光（Studio 里改过色阶）
   * 就照 preset.vector 原样画。都没有 → basemap: null，保持原来的皮肤外观（不碰 relief / 山影）。
   * 叙事运行时没有卫星栅格：'satellite' 一律按原外观处理。
   */
  function resolveLook(preset, story, TV) {
    preset = preset || {};
    var look = (story && story.look) || {};
    var ui = preset.ui || {};
    var pv = preset.vector || null;
    var explicitSat = look.basemap === 'satellite';
    var id = look.basemap || ui.basemapId || null;
    if (id === 'satellite' && !explicitSat) id = null;
    var fromPreset = !!pv && (!look.basemap || look.basemap === ui.basemapId);
    var custom = !id && !!pv && !!(pv.relief || pv.lights || pv.nightRaster);
    if (!id && !custom) {
      return { basemap: null, skinId: ui.skinId || look.skin || 'parchment' };
    }
    if (explicitSat) {
      var satTiles = Array.isArray(look.satelliteTiles) && look.satelliteTiles.length
        ? look.satelliteTiles
        : ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'];
      return {
        basemap: 'satellite',
        satellite: true,
        satelliteTiles: satTiles,
        satelliteOpacity: look.satelliteOpacity != null ? look.satelliteOpacity : 0.96,
        skinId: look.skin || 'parchment',
        paint: null,
        relief: false,
        reliefOpacity: 0,
        elevStops: null,
        hillshade: { exaggeration: 0.52, shadowColor: '#1a2028', highlightColor: '#fff6e4', accentColor: '#485046' },
        landcover: false,
        water: false,
        lights: false,
        nightRaster: false,
        sea: '#18304a',
        dark: true,
      };
    }
    TV = TV || tunerVector();
    if (!TV) throw new Error('look.basemap 需要 tuner-vector.js（AntiqueTunerVector）');
    // 在一份草稿 params 上跑 Studio 同款 applyBasemapParams，再叠上 preset 里的实际值
    var p = { vector: {}, ui: {}, maplibre: { satellite: {}, hillshade: {} } };
    var style = null;
    if (id) {
      style = TV.applyBasemapParams(p, id);
      if (!style) throw new Error('look.basemap 不认识：' + id);
    }
    if (fromPreset || custom) {
      VECTOR_KEYS.forEach(function (k) { if (pv[k] !== undefined) p.vector[k] = pv[k]; });
      var hs = (preset.maplibre && preset.maplibre.hillshade) || {};
      HILLSHADE_KEYS.forEach(function (k) { if (hs[k] != null) p.maplibre.hillshade[k] = hs[k]; });
      if (typeof ui.showWater === 'boolean') p.ui.showWater = ui.showWater;
    }
    var skinId = look.basemap
      ? look.skin || (fromPreset && ui.skinId) || style.skinId
      : ui.skinId || look.skin || (style && style.skinId) || 'parchment';
    var v = p.vector;
    var hsOut = {};
    HILLSHADE_KEYS.forEach(function (k) { if (p.maplibre.hillshade[k] != null) hsOut[k] = p.maplibre.hillshade[k]; });
    var out = {
      basemap: id,
      skinId: skinId,
      paint: v.paint || null,
      relief: !!v.relief,
      reliefOpacity: v.reliefOpacity != null ? v.reliefOpacity : 1,
      elevStops: v.elevStops || null,
      hillshade: Object.keys(hsOut).length ? hsOut : null,
      landcover: !!v.landcover,
      water: p.ui.showWater !== false,
      lights: !!v.lights,
      nightRaster: !!v.nightRaster,
    };
    if (id === 'paper') {
      var paper = look.paperPalette || DEFAULT_PAPER_PALETTE;
      out.paperPalette = paper;
      out.paint = Object.assign({}, findSkinIn(vectorPaint(), skinId).paint, out.paint, {
        background: paper.ground, water: paper.water, waterOcean: paper.water,
        waterRiver: paper.water, waterPond: paper.water, waterway: paper.water,
      });
      out.elevStops = paperElevationStops(paper);
      out.reliefOpacity = 1;
      out.hillshade = {
        exaggeration: 0.38, illuminationDirection: 315, shadowColor: paper.shadow,
        highlightColor: paper.cream, accentColor: paper.ridge,
      };
    }
    if (id === 'editorial') {
      out.editorial = true;
      out.paint = Object.assign({}, findSkinIn(vectorPaint(), skinId).paint, out.paint, {
        background: '#ebd9b0',
        water: '#36759c',
        waterOcean: '#326d92',
        waterRiver: '#4997ba',
        waterPond: '#4590b4',
        waterway: '#4c98bc',
        highway: '#f3e5c2',
        major: '#f3e5c2',
        minor: '#f5e9cb',
        path: '#f5e9cb',
      });
      out.relief = true;
      out.reliefOpacity = 0.88;
      out.hillshade = {
        exaggeration: 0.24, illuminationDirection: 315, shadowColor: '#8b6e44',
        highlightColor: '#fff9e8', accentColor: '#c4ab80',
      };
    }
    // 暗底：按十段线底下实际的海面颜色判断（不看皮肤 id：夜景配别的皮肤，海面照样近黑）
    out.sea = seaColor(out);
    out.dark = contrastRatio(TEN_DASH_INK, out.sea) < TEN_DASH_MIN_CONTRAST;
    return out;
  }

  function paperElevationStops(paper) {
    function mix(from, to, t) {
      return '#' + [1, 3, 5].map(function (i) {
        var a = parseInt(from.slice(i, i + 2), 16), b = parseInt(to.slice(i, i + 2), 16);
        return Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
      }).join('');
    }
    var stops = [{ h: -4000, color: paper.water }, { h: -1, color: paper.water }, { h: 0, color: paper.ground }];
    var previous = paper.ground;
    // 纸雕层叠色阶：从暖白卡纸逐级压向深褐，与 3D 纸艺场景的层山一致
    var fills = ['#ecdfc4', '#e3d3b3', '#d9c6a1', '#ceb88f', '#c2a97e',
      '#b59a6e', '#a88b5f', '#9b7d52', '#8e7047', '#81633e'];
    [240, 480, 760, 1120, 1620, 2320, 3200, 4300, 5550, 6800].forEach(function (height, index) {
      var fill = fills[index];
      stops.push({ h: height - 15, color: previous });
      stops.push({ h: height, color: mix(fill, paper.ink, 0.16) });
      // 迎光面留出一道窄纸边，背光面保留上一档的暗线。
      stops.push({ h: height + 12, color: mix(fill, paper.cream, 0.68) });
      stops.push({ h: height + 32, color: fill });
      previous = fill;
    });
    return stops;
  }

  function vectorPaint() {
    if (root && root.AntiqueVectorPaint) return root.AntiqueVectorPaint;
    if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./vector-paint.js');
    return null;
  }

  /** 十段线（在海上）底下实际看到的颜色：画水系 → 海洋水面色；不画水系但开了海拔设色 → 色阶海面段；都没有 → 底色 */
  function seaColor(look) {
    var VP = vectorPaint();
    var paint = VP.normalizePaint(look.paint || findSkinIn(VP, look.skinId).paint);
    if (look.water) return paint.waterOcean || paint.water;
    if (look.relief) {
      var stops = look.elevStops || VP.DEFAULT_ELEVATION_STOPS;
      var sea = stops.filter(function (s) { return s.h < 0; });
      if (!sea.length) sea = stops.filter(function (s) { return s.h <= 0; });
      if (sea.length) {
        // 海面各段的平均亮度：十段线大多压在几千米深的海上
        var y = sea.reduce(function (a, s) { return a + luminance(s.color); }, 0) / sea.length;
        return greyOf(y);
      }
    }
    return paint.background;
  }

  function findSkinIn(VP, id) {
    return VP.SKINS.filter(function (s) { return s.id === id; })[0] || VP.SKINS[0];
  }

  /** WCAG 相对亮度 */
  function luminance(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(String(hex));
    if (!m) return 0;
    var c = [m[1], m[2], m[3]].map(function (h) {
      var x = parseInt(h, 16) / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  /** 相对亮度 → 同亮度的灰（只用来回传 sea，便于检查） */
  function greyOf(y) {
    var x = y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
    var h = Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16);
    if (h.length < 2) h = '0' + h;
    return '#' + h + h + h;
  }

  function contrastRatio(a, b) {
    var la = luminance(a);
    var lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** 夜光配置 → 数据源（同步）。等经纬全球图要在浏览器里重投影（见 prepareNight），这里返回 null */
  function nightSpec(input, base, TV) {
    TV = TV || tunerVector();
    var cfg = TV.resolveNightConfig(input);
    if (!cfg) return null;
    if (cfg.tiles.length) return TV.nightSourceSpec(cfg);
    if (!cfg.bounds) return null;
    base = base || SCRIPT_DIR;
    return TV.nightSourceSpec(cfg, base ? new URL(cfg.image, base).href : cfg.image);
  }

  /**
   * 把 resolveLook 的结果写进 VP.buildStyle 出来的 style（纯函数，就地改）。
   * opts.night = 夜光数据源（nightSpec / prepareNight 的结果），null = 不画夜光栅格（矢量灯光照画）。
   */
  function applyLookToStyle(style, look, opts) {
    opts = opts || {};
    if (!look || (!look.basemap && !look.relief && !look.lights && !look.nightRaster && !look.satellite)) return style;
    var VP = opts.VP || root.AntiqueVectorPaint;
    var TV = opts.TV || tunerVector();
    var hide = {};
    if (!look.landcover) VP.LANDCOVER_NATIVE_IDS.concat(['vl-building']).forEach(function (id) { hide[id] = true; });
    if (!look.water) VP.overlayParts({ groups: ['water'] }).ids.water.forEach(function (id) { hide[id] = true; });
    if (look.satellite) {
      // Sentinel-2 无云卫星图自带真实海陆湖泊，仅保留微弱河流/山影，隐藏纯色陆地/海洋填色避免盖住真实植被
      ['vl-water-ocean', 'vl-water-lake', 'vl-water-river', 'vl-ice', 'vl-sand', 'vl-wetland', 'vl-urban', 'vl-urban-far', 'vl-commercial', 'vl-industrial'].forEach(function (id) { hide[id] = true; });
    }
    style.layers.forEach(function (l) {
      if (hide[l.id]) { l.layout = l.layout || {}; l.layout.visibility = 'none'; }
      if (look.paperPalette) {
        var paper = look.paperPalette;
        if (l.id === 'vl-water') l.paint['fill-outline-color'] = paper.cream;
        if (l.id === 'vl-water-ocean' || l.id === 'vl-water' || l.id === 'vl-water-river' || l.id === 'vl-water-pond') {
          l.paint['fill-color'] = paper.water;
          l.paint['fill-opacity'] = 1;
        }
      }
      if (look.editorial) {
        if (l.id === 'vl-water-ocean') { l.paint['fill-color'] = '#326d92'; l.paint['fill-opacity'] = 1; }
        if (l.id === 'vl-water' || l.id === 'vl-water-pond' || l.id === 'vl-water-river') {
          l.paint['fill-color'] = '#428bb0';
          l.paint['fill-opacity'] = 1;
        }
        if (/^vl-waterway/.test(l.id)) {
          if (l.paint && l.paint['line-color']) l.paint['line-color'] = '#72b0c8';
          if (l.paint) l.paint['line-opacity'] = 0.45;
        }
        if (/^vl-road-|^vl-highway|^vl-major|^vl-minor/.test(l.id)) {
          if (l.paint && l.paint['line-color']) l.paint['line-color'] = '#f5e8c8';
          if (l.paint) l.paint['line-opacity'] = 0.48;
        }
      }
      if (l.id === 'vl-relief') {
        l.layout = l.layout || {};
        l.layout.visibility = look.relief ? 'visible' : 'none';
        l.paint['color-relief-color'] = VP.elevationColorExpr(look.elevStops || VP.DEFAULT_ELEVATION_STOPS);
        l.paint['color-relief-opacity'] = look.reliefOpacity;
      }
      if (l.id === 'vl-hillshade' && look.hillshade) {
        var h = look.hillshade;
        if (h.exaggeration != null) l.paint['hillshade-exaggeration'] = Math.min(1, Math.max(0, +h.exaggeration || 0));
        if (h.illuminationDirection != null) l.paint['hillshade-illumination-direction'] = +h.illuminationDirection;
        if (h.shadowColor) l.paint['hillshade-shadow-color'] = h.shadowColor;
        if (h.highlightColor) l.paint['hillshade-highlight-color'] = h.highlightColor;
        if (h.accentColor) l.paint['hillshade-accent-color'] = h.accentColor;
      }
    });
    if (look.paperPalette) {
      // 纸艺水域：湖蓝纸面外再垫一圈奶油纸切边和柔和纸片投影
      var waterIdx = style.layers.map(function (l) { return l.id; }).indexOf('vl-water-ocean');
      if (waterIdx >= 0) {
        style.layers.splice(waterIdx, 0,
          {
            id: 'ms-paper-shore-shadow', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: { 'line-color': '#6b4c38', 'line-width': 5.5, 'line-opacity': 0.2, 'line-blur': 2.5,
              'line-translate': [1.5, 2.5] },
          },
          {
            id: 'ms-paper-shore-rim', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: { 'line-color': look.paperPalette.cream, 'line-width': 3.2, 'line-opacity': 1 },
          });
      }
    }
    if (look.editorial) {
      // 手绘地图册 4 层海岸浅水光晕 + 奶油切边 + 极细棕墨岸线（精准复刻清澈加通湖手绘岸线质感）
      var edWaterIdx = style.layers.map(function (l) { return l.id; }).indexOf('vl-water-pond');
      if (edWaterIdx < 0) edWaterIdx = style.layers.map(function (l) { return l.id; }).indexOf('vl-water-ocean');
      if (edWaterIdx >= 0) {
        style.layers.splice(edWaterIdx + 1, 0,
          {
            id: 'ms-ed-shore-outer', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: {
              'line-color': '#62b0c6',
              'line-width': ['interpolate', ['linear'], ['zoom'], 3, 14, 7, 10, 9.5, 3.5],
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.34, 7, 0.24, 9.5, 0.08],
              'line-blur': ['interpolate', ['linear'], ['zoom'], 3, 10, 9.5, 3],
            },
          },
          {
            id: 'ms-ed-shore-inner', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: {
              'line-color': '#9dd7e3',
              'line-width': ['interpolate', ['linear'], ['zoom'], 3, 4.2, 7, 3.0, 9.5, 1.4],
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.42, 7, 0.28, 9.5, 0.12],
              'line-blur': ['interpolate', ['linear'], ['zoom'], 3, 2.4, 9.5, 0.8],
            },
          },
          {
            id: 'ms-ed-shore-rim', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: { 'line-color': '#f5ecd6', 'line-width': 1.2, 'line-opacity': 0.72 },
          },
          {
            id: 'ms-ed-shore-ink', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
            layout: { 'line-join': 'round' },
            paint: { 'line-color': '#7d6442', 'line-width': 0.9, 'line-opacity': 0.56 },
          });
      }
    }
    if (look.satellite) {
      style.sources['ms-satellite'] = {
        type: 'raster',
        tiles: look.satelliteTiles || ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'],
        tileSize: 256,
        maxzoom: 14,
      };
      var satLayer = {
        id: 'ms-satellite',
        type: 'raster',
        source: 'ms-satellite',
        paint: {
          'raster-opacity': look.satelliteOpacity != null ? look.satelliteOpacity : 0.96,
          'raster-fade-duration': 0,
          'raster-saturation': 0.16,
          'raster-contrast': 0.10,
          'raster-brightness-max': 0.96,
        },
      };
      var hsIdx = style.layers.map(function (l) { return l.id; }).indexOf('vl-hillshade');
      style.layers.splice(hsIdx >= 0 ? hsIdx : 1, 0, satLayer);
    }
    var night = look.nightRaster ? opts.night || null : null;
    if (night) {
      // 夜光栅格：山影之上（不被山影压暗）、水路之下
      style.sources[TV.NIGHT_SOURCE_ID] = night;
      var at = style.layers.map(function (l) { return l.id; }).indexOf('vl-hillshade');
      style.layers.splice(at >= 0 ? at + 1 : style.layers.length, 0, TV.nightLayerSpec(true));
    }
    if (look.lights) {
      TV.lightsParts(VP, { vector: { lights: true, nightRaster: !!night } }).layers.forEach(function (l) { style.layers.push(l); });
    }
    return style;
  }

  /**
   * 浏览器：建图前把夜光数据源准备好。图片源先整张载完（等经纬图顺带重投影），
   * 首帧 seek 时夜光已就位，不会出现「先暗后亮」的闪帧。失败 → null（只剩矢量灯光，逐帧仍确定）。
   */
  function prepareNight(input, base) {
    var TV = tunerVector();
    var cfg = TV.resolveNightConfig(input);
    if (!cfg) return Promise.resolve(null);
    if (cfg.tiles.length) return Promise.resolve(TV.nightSourceSpec(cfg));
    var url = new URL(cfg.image, base).href;
    return new Promise(function (resolve) {
      var img = new root.Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          resolve(TV.nightSourceSpec(cfg, cfg.bounds ? url : TV.equirectToMercator(img, root.document)));
        } catch (e) {
          root.console.warn('[mapstage] 夜光图重投影失败', e);
          resolve(null);
        }
      };
      img.onerror = function () { root.console.warn('[mapstage] 夜光图加载失败：' + url); resolve(null); };
      img.src = url;
    });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('加载失败：' + src)); };
      document.head.appendChild(s);
    });
  }

  /** 合规底图：删境界线图层、不加雾；preset 里的 vignetteStrength 在录制路径一律不使用 */
  function buildStyle(opts) {
    opts = opts || {};
    var VP = root.AntiqueVectorPaint;
    var look = opts.look;
    var night = opts.night;
    // 简写：buildStyle({ basemap: 'qinglv' })，皮肤取底图配套的（skin 可覆盖）；夜光只支持同步可得的源
    if (!look && opts.basemap) {
      look = resolveLook({}, { look: { basemap: opts.basemap, skin: opts.skin } });
      if (look.nightRaster && night === undefined) night = nightSpec(opts.nightLights, opts.assetBase);
    }
    var skin = findSkin(look && look.skinId ? look.skinId : opts.skin);
    var paint = look && look.paint ? VP.normalizePaint(look.paint) : skin.paint;
    var style = VP.buildStyle({ paint: paint, tileConfig: { terrain: VP.DEM_PRESETS.mapterhorn } });
    style.layers = style.layers.filter(function (l) { return !/^vl-boundary/.test(l.id); });
    applyLookToStyle(style, look, { VP: VP, night: night });
    if (style.sources.polarIce) {
      style.sources.polarIce.data = new URL(VP.POLAR_ICE_URL, opts.assetBase || SCRIPT_DIR || (typeof location !== 'undefined' ? location.href : 'http://localhost/')).href;
    }
    var ex = opts.terrain;
    if (ex === false) delete style.terrain;
    else {
      style.terrain = { source: 'terrain', exaggeration: ex || 1 };
      if (look && look.editorial) {
        style.sky = {
          'sky-color': '#5d95b8',
          'sky-horizon-blend': 0.45,
          'horizon-color': '#eae0c8',
          'horizon-fog-blend': 0.42,
          'fog-color': '#e2d7be',
          'fog-ground-blend': 0.14,
        };
      }
    }
    style.glyphs = VP.GLYPHS_URL;
    return style;
  }

  function applyGrade(container, skin, presetCss, lookCfg) {
    if (lookCfg && lookCfg.paperPalette) return;
    if (lookCfg && lookCfg.satellite) {
      // 真实卫星底图走电影纪录片自然调色，不盖发黄宣纸滤镜
      var satCanvas = container.querySelector('.maplibregl-canvas-container') || container;
      satCanvas.style.filter = 'saturate(1.14) contrast(1.06) brightness(0.99)';
      return;
    }
    var c = {};
    var base = skin.css || {};
    Object.keys(base).forEach(function (k) { c[k] = base[k]; });
    Object.keys(presetCss || {}).forEach(function (k) { c[k] = presetCss[k]; });
    var canvas = container.querySelector('.maplibregl-canvas-container') || container;
    canvas.style.filter = 'sepia(' + c.sepia + ') saturate(' + c.saturate + ') contrast(' + c.contrast + ') brightness(' + c.brightness + ') hue-rotate(' + c.hueRotate + 'deg)';
    var tint = document.createElement('div');
    tint.className = 'ms-tint';
    tint.style.cssText = 'position:absolute;inset:0;pointer-events:none;mix-blend-mode:soft-light;z-index:1';
    tint.style.background = c.warmTintColor;
    tint.style.opacity = c.warmTintAlpha;
    container.appendChild(tint);
  }

  // Minimise the enclosing longitude arc, including every turn, even across ±180°.
  function corridorPoints(points) {
    var xs=points.map(function(p){return (p[0]%360+360)%360;}).sort(function(a,b){return a-b;});
    var start=xs[0], gap=360+start-xs[xs.length-1];
    for (var i=1;i<xs.length;i++) if(xs[i]-xs[i-1]>gap) {
      gap=xs[i]-xs[i-1]; start=xs[i];
    }
    var shift=start+(360-gap)/2>180 ? 360 : 0;
    return points.map(function(p){
      var x=(p[0]%360+360)%360;
      return [x+(x<start?360:0)-shift,p[1]];
    });
  }

  // The limit is the diameter of the visible set, not the sum of route lengths.
  // Include the shaped geometry and additional fit sites, including across ±180°.
  function corridorRange(message) {
    var error = new Error(message);
    error.code = 'CORRIDOR_RANGE';
    return error;
  }
  function regionalPoints(shot, routes, sites) {
    var tag = 'shot ' + shot.t + ' corridors ';
    if (!Array.isArray(shot.corridors) || !shot.corridors.length || shot.center ||
        (shot.fit != null && !Array.isArray(shot.fit))) throw Error(tag + '需要路线列表和可选地点数组');
    var pts = [];
    shot.corridors.forEach(function (id) {
      if (!Object.hasOwn(routes, id)) throw Error(tag + '找不到路线 ' + id);
      var path = routeGeometry(routes[id], sites);
      if (path.length < 2) throw Error(tag + '路线缺少有效坐标 ' + id);
      pts = pts.concat(path);
    });
    (shot.fit || []).forEach(function (id) {
      if (!Object.hasOwn(sites, id)) throw Error(tag + '找不到地点 ' + id);
      pts.push(sites[id].lngLat);
    });
    pts = corridorPoints(pts);
    var bounds = bbox(pts);
    // The meridian + equator path provides an inexpensive conservative upper bound.
    if (EARTH_R * rad(bounds[2]-bounds[0]+bounds[3]-bounds[1]) > 3000) {
      for (var i = 1; i < pts.length; i++) for (var j = 0; j < i; j++) {
        if (haversineKm(pts[i],pts[j]) > 3000 + 1e-6)
          throw corridorRange(tag + '跨度超过 3000 km，请改用中景跟随或区域接力');
      }
    }
    return pts;
  }

  function effectiveZoom(zoom, delta) {
    return zoom + (delta || 0) * (1 - smoothstep((zoom - 6.5) / 2));
  }

  function resolveShots(story, map, sitesById, routesById, size) {
    var pad = safePadding(size.w, size.h, story.safeArea);
    return (story.shots || []).map(function (s) {
      var out = { t: s.t, move: s.move, push: s.push, tilt: s.tilt, cut: !!s.cut, fade: s.fade, follow: s.follow, partner: s.partner, tracking: s.tracking, lead: s.lead, drift: s.drift, orbit: s.orbit };
      var pitch = s.pitch != null ? s.pitch : 40;
      var bearing = s.bearing || 0;
      if (s.corridors || s.fit != null) {
        var pts;
        if (s.corridors) {
          pts = regionalPoints(s, routesById, sitesById);
        } else if (typeof s.fit === 'string') pts = routeGeometry(routesById[s.fit.slice(6)], sitesById);
        else pts = s.fit.map(function (id) { return sitesById[id].lngLat; });
        var cam = fitCamera(pts, { width: size.w, height: size.h, padding: pad, pitch: pitch, bearing: bearing, maxZoom: s.maxZoom != null ? s.maxZoom : 9 });
        var zoom = cam.zoom;
        var lat = cam.center[1];
        if (s.maxSpan) {
          // maxSpan = 画面横向最大跨度（km），顶住上限时拉不再远
          var zMin = Math.log(78271.52 * Math.cos(rad(lat)) * size.w / (s.maxSpan * 1000)) / Math.LN2;
          if (zoom < zMin) zoom = zMin;
        }
        if (s.corridors && zoom < 2.5) throw corridorRange('shot ' + s.t + ' corridors 取景过远，请拆分区域');
        out.center = cam.center;
        out.zoom = zoom;
      } else {
        out.center = s.center.slice();
        out.zoom = s.zoom != null ? s.zoom : 5;
      }
      out.pitch = pitch;
      out.bearing = bearing;
      return out;
    });
  }

  function lineFeature(coords) {
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } };
  }

  /** 角色画法 */
  var ROLE_STYLE = {
    primary: { width: 4.5, casing: true, head: true, ghost: true },
    reaction: { width: 2.5, band: 16, head: true, ghost: false },
    background: { width: 2.2, opacity: 0.55, static: true, ghost: false },
    residual: { width: 2.4, opacity: 0.6, ghost: false },
  };

  /** 解析单条 region 的 GeoJSON（支持 builtin / builtins / geojson / coords） */
  function resolveRegionGeoJSON(region, fetchedMap) {
    if (region.coords) {
      return { type: 'Feature', properties: { id: region.id }, geometry: { type: 'Polygon', coordinates: region.coords } };
    }
    if (region.geojson) {
      return fetchedMap[region.geojson] || { type: 'FeatureCollection', features: [] };
    }
    var regData = root.REGION_ISOLATE_DATA;
    var list = (regData && regData.regions) || [];
    var byId = {};
    list.forEach(function (r) { byId[r.id] = r; });
    var ids = region.builtins ? region.builtins : [region.builtin];
    var feats = [];
    ids.forEach(function (bid) {
      var item = byId[bid];
      if (!item || !item.feature) throw new Error('region ' + region.id + '：内置区域不存在（' + bid + '）');
      feats.push(item.feature);
    });
    return feats.length === 1 ? feats[0] : { type: 'FeatureCollection', features: feats };
  }

  /** 找到地图底图里水系之前的第一个图层 id，让疆域填色落在山影之上、水系之下 */
  function regionBeforeId(map) {
    var layers = (map.getStyle() && map.getStyle().layers) || [];
    for (var i = 0; i < layers.length; i++) {
      if (/^vl-water/.test(layers[i].id)) return layers[i].id;
    }
    return undefined;
  }

  /** 程序化生成无缝材质纹理（供 regions[].states[].pattern 使用，零外部图片依赖） */
  function registerRegionPatterns(map) {
    if (typeof document === 'undefined') return;
    function add(name, size, drawFn) {
      if (map.hasImage(name)) return;
      var c = document.createElement('canvas');
      c.width = size; c.height = size;
      var g = c.getContext('2d');
      drawFn(g, size);
      var img = g.getImageData(0, 0, size, size);
      map.addImage(name, { width: size, height: size, data: img.data });
    }
    // hatch：占领/争议斜线阴影
    add('ms-pat-hatch', 24, function (g, s) {
      g.strokeStyle = 'rgba(28,18,14,0.42)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(-4, s + 4); g.lineTo(s + 4, -4);
      g.moveTo(-4, 4); g.lineTo(4, -4);
      g.moveTo(s - 4, s + 4); g.lineTo(s + 4, s - 4);
      g.stroke();
    });
    // frost：永久冻土 / 冰霜冻结晶体网
    add('ms-pat-frost', 32, function (g, s) {
      g.strokeStyle = 'rgba(235,248,255,0.58)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(0, 16); g.lineTo(s, 16);
      g.moveTo(16, 0); g.lineTo(16, s);
      g.moveTo(6, 6); g.lineTo(26, 26);
      g.moveTo(26, 6); g.lineTo(6, 26);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.65)';
      g.fillRect(15, 15, 2, 2);
      g.fillRect(3, 3, 2, 2);
    });
    // wetland：沼泽水草短横与簇点
    add('ms-pat-wetland', 32, function (g) {
      g.strokeStyle = 'rgba(26,68,54,0.55)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(4, 12); g.lineTo(14, 12);
      g.moveTo(18, 24); g.lineTo(28, 24);
      g.moveTo(8, 12); g.lineTo(6, 7);
      g.moveTo(10, 12); g.lineTo(12, 7);
      g.moveTo(22, 24); g.lineTo(20, 19);
      g.moveTo(24, 24); g.lineTo(26, 19);
      g.stroke();
    });
    // mud：夏季融冻泥泞斑驳
    add('ms-pat-mud', 32, function (g) {
      g.fillStyle = 'rgba(66,42,22,0.38)';
      [[6, 8, 3.2], [20, 6, 2.4], [14, 18, 3.6], [26, 22, 2.8], [5, 26, 2.2]].forEach(function (d) {
        g.beginPath(); g.arc(d[0], d[1], d[2], 0, Math.PI * 2); g.fill();
      });
    });
  }

  function mountRegion(map, region, geojson, duration, beforeId, paper) {
    var sid = 'ms-reg-' + region.id;
    var fillId = sid + '-fill';
    var extrudeId = sid + '-extrude';
    var patId = sid + '-pat';
    var lineId = sid + '-line';
    var lineShadowId = sid + '-line-shadow';
    var lineCasingId = sid + '-line-casing';
    map.addSource(sid, { type: 'geojson', data: geojson });
    map.addLayer({
      id: fillId,
      type: 'fill',
      source: sid,
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#9e2a24', 'fill-opacity': 0.5 },
    }, beforeId);
    map.addLayer({
      id: extrudeId,
      type: 'fill-extrusion',
      source: sid,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': '#ebd9b0',
        'fill-extrusion-height': 0,
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.88,
        'fill-extrusion-vertical-gradient': true,
      },
    });
    map.addLayer({
      id: patId,
      type: 'fill',
      source: sid,
      layout: { visibility: 'none' },
      paint: { 'fill-pattern': 'ms-pat-hatch', 'fill-opacity': 0.72 },
    }, beforeId);
    map.addLayer({
      id: lineId,
      type: 'line',
      source: sid,
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': '#5c1410', 'line-width': 2, 'line-opacity': 0.9, 'line-blur': 0 },
    }, beforeId);
    if (paper) {
      var regLay = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' };
      map.addLayer({
        id: lineShadowId,
        type: 'line',
        source: sid,
        layout: JSON.parse(JSON.stringify(regLay)),
        paint: { 'line-color': paper.ink, 'line-width': 5, 'line-opacity': 0.22, 'line-blur': 2.4,
          'line-translate': [1.5, 2.5] },
      }, lineId);
      map.addLayer({
        id: lineCasingId,
        type: 'line',
        source: sid,
        layout: JSON.parse(JSON.stringify(regLay)),
        paint: { 'line-color': paper.cream, 'line-width': 4.2, 'line-opacity': 1 },
      }, lineId);
    }

    var defaultPos = region.labelLngLat || polygonCentroid(geojson);
    var labelEl = document.createElement('div');
    labelEl.className = 'ms-reg-label';
    labelEl.style.visibility = 'hidden';
    var marker = defaultPos
      ? new root.maplibregl.Marker({ element: labelEl, anchor: 'center' }).setLngLat(defaultPos).addTo(map)
      : null;

    var lastKey = '';
    return {
      id: region.id,
      marker: marker,
      render: function (t) {
        var st = regionStateAt(region, t, duration);
        var key = st ? JSON.stringify(st) : 'OFF';
        if (key === lastKey) return false;
        lastKey = key;
        if (!st) {
          map.setLayoutProperty(fillId, 'visibility', 'none');
          map.setLayoutProperty(extrudeId, 'visibility', 'none');
          map.setLayoutProperty(patId, 'visibility', 'none');
          map.setLayoutProperty(lineId, 'visibility', 'none');
          if (paper) {
            map.setLayoutProperty(lineShadowId, 'visibility', 'none');
            map.setLayoutProperty(lineCasingId, 'visibility', 'none');
          }
          labelEl.style.visibility = 'hidden';
          return true;
        }
        var hasExtrude = isNum(st.extrude) && st.extrude > 0;
        map.setLayoutProperty(extrudeId, 'visibility', hasExtrude ? 'visible' : 'none');
        if (hasExtrude) {
          map.setPaintProperty(extrudeId, 'fill-extrusion-color', st.extrudeColor || st.fill || '#e6cf9b');
          map.setPaintProperty(extrudeId, 'fill-extrusion-height', st.extrude);
          map.setPaintProperty(extrudeId, 'fill-extrusion-opacity', st.extrudeOpacity != null ? st.extrudeOpacity : 0.86);
        }
        var hasFill = !hasExtrude && st.fill && st.fill !== 'transparent' && st.opacity !== 0;
        map.setLayoutProperty(fillId, 'visibility', hasFill ? 'visible' : 'none');
        if (hasFill) {
          map.setPaintProperty(fillId, 'fill-color', st.fill);
          map.setPaintProperty(fillId, 'fill-opacity', st.opacity != null ? st.opacity : 0.52);
        }
        var hasPat = !!(st.pattern && map.hasImage('ms-pat-' + st.pattern));
        map.setLayoutProperty(patId, 'visibility', hasPat ? 'visible' : 'none');
        if (hasPat) {
          map.setPaintProperty(patId, 'fill-pattern', 'ms-pat-' + st.pattern);
          map.setPaintProperty(patId, 'fill-opacity', st.patternOpacity != null ? st.patternOpacity : 0.78);
        }
        var hasStroke = !!(st.stroke && st.strokeWidth !== 0);
        var strokeW = st.strokeWidth != null ? st.strokeWidth : 2;
        map.setLayoutProperty(lineId, 'visibility', hasStroke ? 'visible' : 'none');
        if (paper) {
          map.setLayoutProperty(lineShadowId, 'visibility', hasStroke ? 'visible' : 'none');
          map.setLayoutProperty(lineCasingId, 'visibility', hasStroke ? 'visible' : 'none');
        }
        if (hasStroke) {
          map.setPaintProperty(lineId, 'line-color', st.stroke);
          map.setPaintProperty(lineId, 'line-width', strokeW);
          map.setPaintProperty(lineId, 'line-opacity', st.strokeOpacity != null ? st.strokeOpacity : 0.92);
          map.setPaintProperty(lineId, 'line-blur', isNum(st.strokeBlur) ? st.strokeBlur : 0);
          map.setPaintProperty(lineId, 'line-dasharray', Array.isArray(st.strokeDash) ? st.strokeDash : undefined);
          if (paper) {
            map.setPaintProperty(lineCasingId, 'line-width', strokeW + 2.3);
            map.setPaintProperty(lineShadowId, 'line-width', strokeW + 3.1);
          }
        }
        if (marker && st.label) {
          labelEl.textContent = st.label;
          var col = st.labelColor || '#2e1f14';
          labelEl.style.color = col;
          // 按文字明度自动配反色描边，彻底杜绝浅色/白色字配白色描边糊成一团
          var hex = String(col).trim().replace(/^#/, '');
          var isLight = false;
          if (/^[0-9a-f]{3}$/i.test(hex)) {
            hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
          }
          if (/^[0-9a-f]{6}$/i.test(hex)) {
            var r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
            isLight = (0.299 * r + 0.587 * g + 0.114 * b) > 160;
          }
          labelEl.style.webkitTextStroke = isLight ? '4px rgba(24,17,13,0.94)' : '3.5px #f7efde';
          labelEl.style.fontSize = (st.labelSize || 18) + 'px';
          if (st.labelLngLat) marker.setLngLat(st.labelLngLat);
          else if (defaultPos) marker.setLngLat(defaultPos);
          labelEl.style.visibility = 'visible';
        } else {
          labelEl.style.visibility = 'hidden';
        }
        return true;
      },
    };
  }

  function mountRoute(map, route, sitesById, duration, paperRail) {
    var role = route.role || 'primary';
    var styleKind = route.style || 'march';
    var rs = ROLE_STYLE[role];
    var color = route.color || SIDE_COLORS[route.side || 'red'];
    var baseCoords = routeGeometry(route, sitesById);
    var coords = (styleKind === 'slash' && route.jitter) ? jaggedLine(baseCoords, route.jitter, 26) : baseCoords;
    var id = 'ms-r-' + route.id;
    var win = routeWindow(route, duration);
    var width = Math.round(((route.width || rs.width) * 1.62) * 10) / 10;
    map.addSource(id + '-full', { type: 'geojson', data: lineFeature(coords) });
    map.addSource(id + '-prog', { type: 'geojson', data: lineFeature(coords.slice(0, 1)) });
    var stitchAll = styleKind === 'stitch' ? stitchTicks(coords, route.stitchCount || 18, route.stitchSize || 0.22) : null;
    if (stitchAll) {
      map.addSource(id + '-ticks', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [] } } });
    }
    var layout = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' };
    function L(suffix, source, paint, customLayout) {
      map.addLayer({ id: id + suffix, type: 'line', source: id + source, layout: customLayout || JSON.parse(JSON.stringify(layout)), paint: paint });
    }
    var showGhost = route.ghost != null ? route.ghost : (styleKind === 'march' ? rs.ghost : false);
    if (showGhost) L('-ghost', '-full', { 'line-color': color, 'line-width': width * 0.55, 'line-opacity': 0.30, 'line-dasharray': [1.2, 1.6] });
    if (route.elevated) {
      L('-elev-shadow', '-prog', { 'line-color': 'rgba(18,26,36,0.44)', 'line-width': width + 5.0, 'line-blur': 3.2, 'line-opacity': 0.50, 'line-translate': [3, 5] });
    }

    if (styleKind === 'rail') {
      var railLay = { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' };
      if (paperRail) {
        // 高对比纸艺铁路：深墨投影 + 亮奶油描边 + 饱满朱红轨面 + 清晰奶油枕木
        L('-rail-shadow', '-prog', { 'line-color': '#362118', 'line-width': width + 6.2, 'line-opacity': 0.38, 'line-blur': 2.8, 'line-translate': [2, 3] }, JSON.parse(JSON.stringify(railLay)));
        L('-rail-casing', '-prog', { 'line-color': '#fff8e8', 'line-width': width + 4.8, 'line-opacity': 0.98 }, JSON.parse(JSON.stringify(railLay)));
      }
      L('-rail-bg', '-prog', { 'line-color': paperRail ? (route.color || paperRail.rail || '#ff2e24') : '#26201a', 'line-width': paperRail ? width + 2.0 : width + 2.6, 'line-opacity': 0.98 }, JSON.parse(JSON.stringify(railLay)));
      L('-rail-tie', '-prog', { 'line-color': paperRail ? '#fff8e8' : '#f6efe0', 'line-width': Math.max(2.0, width * 0.62), 'line-dasharray': [2.0, 2.2], 'line-opacity': 0.96 }, JSON.parse(JSON.stringify(railLay)));
    } else if (styleKind === 'ruler') {
      L('-casing', '-prog', { 'line-color': '#fff8e8', 'line-width': width + 3.6, 'line-opacity': 0.94 });
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-dasharray': [2.2, 1.6], 'line-opacity': 0.98 });
    } else if (styleKind === 'flow') {
      L('-glow', '-prog', { 'line-color': color, 'line-width': width * 2.8, 'line-opacity': 0.28, 'line-blur': 2.8 });
      L('-ink-border', '-prog', { 'line-color': '#1e140d', 'line-width': width + 4.8, 'line-opacity': 0.72 });
      L('-casing', '-prog', { 'line-color': '#fff9ec', 'line-width': width + 2.8, 'line-opacity': 0.96 });
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-opacity': 1 });
    } else if (styleKind === 'cut') {
      L('-casing', '-prog', { 'line-color': '#f5efe2', 'line-width': width + 3, 'line-opacity': 0.9 });
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-dasharray': [2.8, 1.8], 'line-opacity': 1 });
    } else if (styleKind === 'stitch') {
      L('-casing', '-prog', { 'line-color': '#f5efe2', 'line-width': width + 2.2, 'line-opacity': 0.75 });
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-dasharray': [1.8, 1.4], 'line-opacity': 0.95 });
      L('-ticks', '-ticks', { 'line-color': color, 'line-width': Math.max(2, width * 0.85), 'line-opacity': 0.98 });
    } else if (styleKind === 'cordon') {
      var cordLay = { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' };
      L('-rail-bg', '-prog', { 'line-color': '#1b1512', 'line-width': width + 3.0, 'line-opacity': 0.96 }, JSON.parse(JSON.stringify(cordLay)));
      L('-rail-tie', '-prog', { 'line-color': color, 'line-width': width + 0.6, 'line-dasharray': [1.6, 1.6], 'line-opacity': 1 }, JSON.parse(JSON.stringify(cordLay)));
    } else if (styleKind === 'slash') {
      L('-glow', '-prog', { 'line-color': color, 'line-width': width * 4.0, 'line-opacity': 0.45, 'line-blur': 4 });
      L('-casing', '-prog', { 'line-color': color, 'line-width': width + 2.5, 'line-opacity': 0.92 });
      L('-line', '-prog', { 'line-color': '#fffdf5', 'line-width': Math.max(1.8, width * 0.65), 'line-opacity': 1 });
    } else if (styleKind === 'river-glow') {
      L('-glow', '-prog', { 'line-color': color, 'line-width': width * 3.6, 'line-opacity': 0.34, 'line-blur': 4 });
      L('-casing', '-prog', { 'line-color': '#e0f7ff', 'line-width': width + 1.8, 'line-opacity': 0.7 });
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-opacity': 0.98 });
    } else {
      if (rs.band) L('-band', '-prog', { 'line-color': color, 'line-width': Math.max(rs.band * 0.75, width + 6), 'line-opacity': 0.24 });
      if (rs.casing || role === 'reaction') {
        L('-ink-border', '-prog', { 'line-color': '#1e140d', 'line-width': width + 4.6, 'line-opacity': 0.74 });
        L('-casing', '-prog', { 'line-color': '#fff9ec', 'line-width': width + 2.6, 'line-opacity': 0.96 });
      }
      L('-line', '-prog', { 'line-color': color, 'line-width': width, 'line-opacity': rs.opacity || 1 });
    }

    var layerIds = [id + '-ghost', id + '-elev-shadow', id + '-band', id + '-ink-border', id + '-casing', id + '-glow', id + '-rail-shadow', id + '-rail-casing', id + '-rail-bg', id + '-rail-tie', id + '-ticks', id + '-line']
      .filter(function (l) { return map.getLayer(l); });

    var headEl = null;
    var head = null;
    var needHead = route.head !== false && route.opacity !== 0 && ((styleKind === 'march' && rs.head) || styleKind === 'flow');
    if (needHead) {
      headEl = document.createElement('div');
      headEl.className = 'ms-head';
      headEl.setAttribute('data-role', role);
      headEl.style.color = color;
      headEl.style.visibility = 'hidden';
      head = new root.maplibregl.Marker({ element: headEl, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(coords[0]).addTo(map);
    }

    var rulerEl = null;
    var rulerMarker = null;
    if (styleKind === 'ruler' && route.label && route.label.mode !== 'hidden') {
      var mid = sliceRoute(coords, 0.5);
      rulerEl = document.createElement('div');
      rulerEl.className = 'ms-ruler-label';
      rulerEl.textContent = route.label.text === 'auto' ? ('约 ' + Math.round(mid.totalKm) + ' 公里') : (route.label.text || ('约 ' + Math.round(mid.totalKm) + ' 公里'));
      rulerEl.style.visibility = 'hidden';
      rulerMarker = new root.maplibregl.Marker({ element: rulerEl, anchor: 'center' }).setLngLat(mid.head).addTo(map);
    }

    var shown = null;
    var lastP = -1;
    return {
      id: route.id,
      coords: coords,
      route: route,
      head: head,
      rulerMarker: rulerMarker, layers: layerIds,
      render: function (t) {
        var atEnd = t === duration && win && win[1] === duration;
        var vis = !!win && t >= win[0] && (t < win[1] || atEnd);
        var ghostVis = !!win && showGhost && (t < win[1] || atEnd);
        var visChanged = (shown === null || shown.vis !== vis || shown.ghost !== ghostVis);
        if (visChanged) {
          layerIds.forEach(function (lid) {
            var on = /-ghost$/.test(lid) ? ghostVis : vis;
            map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none');
          });
          shown = { vis: vis, ghost: ghostVis };
        }
        var p;
        if (rs.static && !route.draw) p = 1;
        else p = route.draw ? clamp01((t - route.draw[0]) / (route.draw[1] - route.draw[0])) : 1;
        var pChanged = vis && (lastP < 0 || Math.abs(p - lastP) > 1e-4);
        if (pChanged || (visChanged && vis)) {
          lastP = p;
          var s = sliceRoute(coords, p);
          map.getSource(id + '-prog').setData(lineFeature(s.line));
          if (stitchAll) {
            var k = Math.floor(stitchAll.length * p);
            map.getSource(id + '-ticks').setData({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: stitchAll.slice(0, k) } });
          }
          if (head) {
            head.setLngLat(s.head).setRotation(s.bearing);
            var keepAtEnd = styleKind === 'flow' || route.head === true;
            headEl.style.visibility = vis && p > 0 && (keepAtEnd ? p <= 1 : p < 1) ? 'visible' : 'hidden';
          }
          if (rulerEl) {
            rulerEl.style.visibility = vis && p >= 0.45 ? 'visible' : 'hidden';
          }
        } else if (!vis && visChanged) {
          if (headEl) headEl.style.visibility = 'hidden';
          if (rulerEl) rulerEl.style.visibility = 'hidden';
        }
        return visChanged || pChanged;
      },
    };
  }

  /** 高精 64×64 多层手绘风矢量地图图标库（供 markers[].kind === 'sprite' 使用，支持 currentColor 阵营着色） */
  var SPRITE_SVG = {
    pin:
      '<ellipse cx="32" cy="56" rx="11" ry="3.5" fill="rgba(24,20,16,0.28)"/>' +
      '<path d="M32 54 L26 36 H38 Z" fill="#8b6914" stroke="#181410" stroke-width="2" stroke-linejoin="round"/>' +
      '<circle cx="32" cy="23" r="14" fill="currentColor" stroke="#181410" stroke-width="2.4"/>' +
      '<circle cx="32" cy="23" r="9.5" fill="none" stroke="#ffd447" stroke-width="1.8" opacity="0.85"/>' +
      '<ellipse cx="27" cy="18" rx="4.2" ry="2.6" transform="rotate(-30 27 18)" fill="#ffffff" opacity="0.55"/>',
    flag:
      '<ellipse cx="20" cy="56" rx="9" ry="3" fill="rgba(24,20,16,0.26)"/>' +
      '<rect x="16" y="10" width="4.2" height="46" rx="2" fill="#6b4423" stroke="#181410" stroke-width="1.8"/>' +
      '<circle cx="18.1" cy="9" r="4" fill="#f4c542" stroke="#181410" stroke-width="1.8"/>' +
      '<path d="M20 14 Q34 10 42 16 Q50 21 56 15 V36 Q48 41 40 36 Q32 32 20 36 Z" fill="currentColor" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M21 22 Q34 19 42 24 Q49 28 55 23" fill="none" stroke="#ffd447" stroke-width="2.4" opacity="0.88"/>' +
      '<path d="M21 29 Q33 27 41 31" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.45"/>',
    lock:
      '<path d="M20 28 V19 A12 12 0 0 1 44 19 V28" fill="none" stroke="#181410" stroke-width="7.2" stroke-linecap="round"/>' +
      '<path d="M20 28 V19 A12 12 0 0 1 44 19 V28" fill="none" stroke="#b8bec8" stroke-width="3.6" stroke-linecap="round"/>' +
      '<rect x="13" y="27" width="38" height="29" rx="5" fill="#d49a2a" stroke="#181410" stroke-width="2.4"/>' +
      '<rect x="17" y="31" width="30" height="21" rx="3" fill="#f0c451" stroke="#8a5a12" stroke-width="1.5"/>' +
      '<circle cx="32" cy="39" r="4.2" fill="#231b15"/>' +
      '<path d="M30 42 L29 49 H35 L34 42 Z" fill="#231b15"/>' +
      '<rect x="18" y="32" width="5" height="14" rx="2" fill="#fff8dc" opacity="0.45"/>',
    train:
      '<circle cx="48" cy="14" r="6" fill="#f7f4ec" stroke="#7d7263" stroke-width="1.4"/>' +
      '<circle cx="40" cy="11" r="5" fill="#fffdf8" stroke="#7d7263" stroke-width="1.3"/>' +
      '<circle cx="33" cy="14" r="3.5" fill="#f2ece0" stroke="#7d7263" stroke-width="1.2"/>' +
      '<path d="M44 19 H52 L50 29 H46 Z" fill="#2c3037" stroke="#181410" stroke-width="2"/>' +
      '<rect x="22" y="27" width="32" height="17" rx="4" fill="#353941" stroke="#181410" stroke-width="2.2"/>' +
      '<line x1="34" y1="27" x2="34" y2="44" stroke="#f4c542" stroke-width="2.2"/>' +
      '<line x1="45" y1="27" x2="45" y2="44" stroke="#f4c542" stroke-width="2.2"/>' +
      '<rect x="8" y="20" width="17" height="24" rx="2" fill="currentColor" stroke="#181410" stroke-width="2.2"/>' +
      '<path d="M5 20 H27 L25 17 H7 Z" fill="#231b15" stroke="#181410" stroke-width="1.8"/>' +
      '<rect x="12" y="24" width="9" height="8" rx="1.2" fill="#ffe699" stroke="#181410" stroke-width="1.6"/>' +
      '<polygon points="54,36 61,47 54,47" fill="currentColor" stroke="#181410" stroke-width="1.8"/>' +
      '<circle cx="55" cy="32" r="3" fill="#ffd447" stroke="#181410" stroke-width="1.5"/>' +
      '<rect x="7" y="43" width="48" height="4" rx="1.5" fill="#6b1a14" stroke="#181410" stroke-width="1.6"/>' +
      '<circle cx="16" cy="51" r="6" fill="currentColor" stroke="#181410" stroke-width="2"/><circle cx="16" cy="51" r="2.2" fill="#ffd447"/>' +
      '<circle cx="32" cy="51" r="6" fill="currentColor" stroke="#181410" stroke-width="2"/><circle cx="32" cy="51" r="2.2" fill="#ffd447"/>' +
      '<circle cx="46" cy="52" r="5" fill="currentColor" stroke="#181410" stroke-width="2"/><circle cx="46" cy="52" r="1.8" fill="#ffd447"/>' +
      '<line x1="16" y1="51" x2="46" y2="52" stroke="#efe6d2" stroke-width="2.4" stroke-linecap="round"/>',
    star:
      '<polygon points="32,6 39,22 57,23 43,34 48,52 32,42 16,52 21,34 7,23 25,22" fill="currentColor" stroke="#181410" stroke-width="2.4" stroke-linejoin="round"/>' +
      '<polygon points="32,12 37,24 50,25 40,33 43,45 32,38 21,45 24,33 14,25 27,24" fill="none" stroke="#ffd447" stroke-width="2"/>' +
      '<circle cx="32" cy="31" r="4.5" fill="#ffd447" stroke="#181410" stroke-width="1.4"/>',
    server:
      '<rect x="11" y="8" width="42" height="14" rx="3" fill="#334155" stroke="#181410" stroke-width="2.2"/>' +
      '<circle cx="19" cy="15" r="2.6" fill="#52d681"/><circle cx="27" cy="15" r="2.6" fill="#ffd447"/>' +
      '<line x1="35" y1="15" x2="47" y2="15" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>' +
      '<rect x="11" y="25" width="42" height="14" rx="3" fill="#334155" stroke="#181410" stroke-width="2.2"/>' +
      '<circle cx="19" cy="32" r="2.6" fill="#5ce1ff"/><circle cx="27" cy="32" r="2.6" fill="#52d681"/>' +
      '<line x1="35" y1="32" x2="47" y2="32" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>' +
      '<rect x="11" y="42" width="42" height="14" rx="3" fill="#1e293b" stroke="#181410" stroke-width="2.2"/>' +
      '<circle cx="19" cy="49" r="2.6" fill="currentColor"/>' +
      '<line x1="35" y1="49" x2="47" y2="49" stroke="#64748b" stroke-width="2.4" stroke-linecap="round"/>',
    factory:
      '<circle cx="49" cy="11" r="5.5" fill="#d1cdc5" stroke="#706960" stroke-width="1.3"/>' +
      '<circle cx="55" cy="9" r="4" fill="#e7e3da" stroke="#706960" stroke-width="1.2"/>' +
      '<circle cx="43" cy="14" r="3.5" fill="#bdb8ae"/>' +
      '<path d="M44 17 H51 L52 38 H43 Z" fill="#8f3a2b" stroke="#181410" stroke-width="2"/>' +
      '<line x1="44" y1="22" x2="51" y2="22" stroke="#f5ebd6" stroke-width="2"/>' +
      '<path d="M35 21 H41 L42 38 H34 Z" fill="#732e22" stroke="#181410" stroke-width="1.8"/>' +
      '<path d="M7 55 V32 L18 24 V32 L29 24 V32 L40 24 V36 H56 V55 Z" fill="#b86b35" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<rect x="7" y="49" width="49" height="6" fill="#5c4230" stroke="#181410" stroke-width="1.8"/>' +
      '<rect x="12" y="37" width="6" height="7" fill="#ffd447" stroke="#181410" stroke-width="1.5"/>' +
      '<rect x="23" y="37" width="6" height="7" fill="#ffd447" stroke="#181410" stroke-width="1.5"/>' +
      '<rect x="34" y="37" width="6" height="7" fill="#ffd447" stroke="#181410" stroke-width="1.5"/>' +
      '<rect x="45" y="40" width="6" height="9" rx="1" fill="#3a2c1e" stroke="#181410" stroke-width="1.5"/>',
    mine:
      '<path d="M8 54 L22 18 H42 L56 54 Z" fill="#6b5e50" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M21 54 V34 A11 11 0 0 1 43 34 V54 Z" fill="#1b1612" stroke="#181410" stroke-width="2"/>' +
      '<rect x="19" y="29" width="26" height="5" fill="#8b5a2b" stroke="#181410" stroke-width="1.8"/>' +
      '<path d="M22 44 H42 L39 52 H25 Z" fill="#475569" stroke="#181410" stroke-width="1.8"/>' +
      '<polygon points="24,44 29,37 35,38 40,44" fill="#1e293b" stroke="#181410" stroke-width="1.5"/>' +
      '<circle cx="27" cy="53" r="3" fill="#ffd447" stroke="#181410" stroke-width="1.4"/>' +
      '<circle cx="37" cy="53" r="3" fill="#ffd447" stroke="#181410" stroke-width="1.4"/>',
    tree:
      '<ellipse cx="32" cy="56" rx="19" ry="4" fill="rgba(24,20,16,0.22)"/>' +
      '<rect x="16" y="45" width="5" height="10" fill="#6b4423" stroke="#181410" stroke-width="1.5"/>' +
      '<polygon points="18.5,20 30,46 7,46" fill="#2d6a4f" stroke="#181410" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<rect x="42" y="45" width="5" height="10" fill="#6b4423" stroke="#181410" stroke-width="1.5"/>' +
      '<polygon points="44.5,22 56,46 33,46" fill="#2d6a4f" stroke="#181410" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<rect x="29" y="44" width="6" height="12" fill="#5c3a1e" stroke="#181410" stroke-width="1.8"/>' +
      '<polygon points="32,8 46,32 18,32" fill="#40916c" stroke="#181410" stroke-width="2" stroke-linejoin="round"/>' +
      '<polygon points="32,20 48,45 16,45" fill="#2b7a56" stroke="#181410" stroke-width="2" stroke-linejoin="round"/>',
    ship:
      '<path d="M4 51 Q12 47 20 51 T36 51 T52 51 T61 50" fill="none" stroke="#3b82b6" stroke-width="3" stroke-linecap="round"/>' +
      '<ellipse cx="33" cy="11" rx="8" ry="3.4" fill="#9ca3af" opacity="0.78"/>' +
      '<rect x="26" y="17" width="6" height="14" fill="#3a4552" stroke="#181410" stroke-width="1.8"/>' +
      '<rect x="26" y="20" width="6" height="3" fill="#d97706"/>' +
      '<rect x="35" y="19" width="5" height="12" fill="#3a4552" stroke="#181410" stroke-width="1.8"/>' +
      '<rect x="35" y="22" width="5" height="2.5" fill="#d97706"/>' +
      '<path d="M18 35 V24 H25 V35 Z" fill="#8898a8" stroke="#181410" stroke-width="1.8"/>' +
      '<rect x="20" y="26" width="3" height="2.5" fill="#ffe699"/>' +
      '<line x1="21" y1="13" x2="21" y2="24" stroke="#181410" stroke-width="1.8"/>' +
      '<polygon points="21,14 29,16.5 21,19" fill="currentColor"/>' +
      '<rect x="42" y="31" width="7" height="5" rx="1.5" fill="#475569" stroke="#181410" stroke-width="1.6"/>' +
      '<line x1="48" y1="32.5" x2="57" y2="29.5" stroke="#181410" stroke-width="2.4" stroke-linecap="round"/>' +
      '<path d="M6 36 H58 L52 48 H12 Z" fill="#536475" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M10 44 H54 L52 48 H12 Z" fill="#9e241d"/>' +
      '<circle cx="17" cy="40" r="1.4" fill="#ffe699"/><circle cx="24" cy="40" r="1.4" fill="#ffe699"/><circle cx="31" cy="40" r="1.4" fill="#ffe699"/>',
    wheat:
      '<ellipse cx="32" cy="52" rx="22" ry="6" fill="#6b8e3d" stroke="#181410" stroke-width="1.8"/>' +
      '<path d="M32 52 V14" stroke="#7c5312" stroke-width="2.6" stroke-linecap="round"/>' +
      '<ellipse cx="27" cy="22" rx="4.5" ry="2.6" transform="rotate(-35 27 22)" fill="#f4c542" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="37" cy="22" rx="4.5" ry="2.6" transform="rotate(35 37 22)" fill="#f4c542" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="26" cy="30" rx="5" ry="2.8" transform="rotate(-35 26 30)" fill="#e6a825" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="38" cy="30" rx="5" ry="2.8" transform="rotate(35 38 30)" fill="#e6a825" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="26" cy="38" rx="5" ry="2.8" transform="rotate(-35 26 38)" fill="#f4c542" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="38" cy="38" rx="5" ry="2.8" transform="rotate(35 38 38)" fill="#f4c542" stroke="#181410" stroke-width="1.5"/>' +
      '<ellipse cx="32" cy="14" rx="3.2" ry="5" fill="#ffd966" stroke="#181410" stroke-width="1.5"/>' +
      '<path d="M22 51 Q15 38 14 26" fill="none" stroke="#7c5312" stroke-width="2.2"/>' +
      '<ellipse cx="14" cy="28" rx="4" ry="2.5" transform="rotate(-55 14 28)" fill="#f4c542" stroke="#181410" stroke-width="1.4"/>' +
      '<path d="M42 51 Q49 38 50 26" fill="none" stroke="#7c5312" stroke-width="2.2"/>' +
      '<ellipse cx="50" cy="28" rx="4" ry="2.5" transform="rotate(55 50 28)" fill="#f4c542" stroke="#181410" stroke-width="1.4"/>',
    plane:
      '<path d="M32 8 L37 24 L58 31 V37 L37 34 L36 48 L44 53 V57 L32 54 L20 57 V53 L28 48 L27 34 L6 37 V31 L27 24 Z" fill="#64748b" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<ellipse cx="32" cy="23" rx="3.4" ry="7" fill="#bae6fd" stroke="#181410" stroke-width="1.6"/>' +
      '<circle cx="17" cy="32" r="3.2" fill="currentColor" stroke="#fff8ec" stroke-width="1.3"/>' +
      '<circle cx="47" cy="32" r="3.2" fill="currentColor" stroke="#fff8ec" stroke-width="1.3"/>' +
      '<line x1="25" y1="11" x2="39" y2="11" stroke="#181410" stroke-width="2.4" stroke-linecap="round"/>',
    town:
      '<rect x="32" y="30" width="22" height="22" fill="#c4955e" stroke="#181410" stroke-width="2"/>' +
      '<polygon points="29,31 43,19 57,31" fill="#8f3628" stroke="#181410" stroke-width="2" stroke-linejoin="round"/>' +
      '<rect x="41" y="37" width="6" height="6" fill="#ffe699" stroke="#181410" stroke-width="1.5"/>' +
      '<rect x="38" y="13" width="5" height="9" fill="#6b4e35" stroke="#181410" stroke-width="1.6"/>' +
      '<rect x="10" y="34" width="26" height="20" fill="#d9ad73" stroke="#181410" stroke-width="2.2"/>' +
      '<line x1="10" y1="40" x2="36" y2="40" stroke="#9e723d" stroke-width="1.4"/>' +
      '<line x1="10" y1="46" x2="36" y2="46" stroke="#9e723d" stroke-width="1.4"/>' +
      '<polygon points="6,35 23,21 40,35" fill="currentColor" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<rect x="14" y="39" width="7" height="7" fill="#ffd447" stroke="#181410" stroke-width="1.6"/>' +
      '<rect x="25" y="42" width="7" height="12" fill="#5c3a1e" stroke="#181410" stroke-width="1.6"/>' +
      '<polygon points="55,54 49,40 61,40" fill="#2d6a4f" stroke="#181410" stroke-width="1.6"/>' +
      '<polygon points="55,44 50,33 60,33" fill="#40916c" stroke="#181410" stroke-width="1.5"/>',
    tunnel:
      '<path d="M4 54 L20 18 L34 28 L46 14 L60 54 Z" fill="#8b7d6b" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<polygon points="20,18 14,30 22,27 26,31" fill="#f7f4ec"/>' +
      '<polygon points="46,14 40,26 47,23 52,27" fill="#f7f4ec"/>' +
      '<path d="M19 54 V39 A13 13 0 0 1 45 39 V54 Z" fill="#5c5346" stroke="#181410" stroke-width="2.2"/>' +
      '<path d="M23 54 V40 A9 9 0 0 1 41 40 V54 Z" fill="#181410"/>' +
      '<line x1="28" y1="54" x2="30" y2="43" stroke="#d4a748" stroke-width="2"/>' +
      '<line x1="36" y1="54" x2="34" y2="43" stroke="#d4a748" stroke-width="2"/>' +
      '<line x1="27" y1="51" x2="37" y2="51" stroke="#b59a70" stroke-width="1.6"/>',
    bridge:
      '<path d="M4 50 Q18 45 32 50 T60 50 V56 H4 Z" fill="#3b82b6" stroke="#181410" stroke-width="1.6"/>' +
      '<path d="M6 36 H58 M10 36 L18 22 L26 36 L34 22 L42 36 L50 22 L54 36 M18 22 H50" fill="none" stroke="#334155" stroke-width="2.6" stroke-linejoin="round"/>' +
      '<rect x="4" y="34" width="56" height="5" rx="1.5" fill="#475569" stroke="#181410" stroke-width="1.8"/>' +
      '<path d="M12 39 V50 M32 39 V50 M52 39 V50" stroke="#78716c" stroke-width="5.5"/>' +
      '<path d="M12 39 V50 M32 39 V50 M52 39 V50" stroke="#181410" stroke-width="1.6"/>',
    // ── 2.5D 立体沙盘·等轴站立微缩生态与建筑（无厚白边贴纸，带向阳/背阴立体面与柔和地面投影）──
    'ed-mountain':
      '<ellipse cx="34" cy="52" rx="28" ry="8" fill="rgba(48,38,24,0.22)"/>' +
      '<ellipse cx="32" cy="50" rx="27" ry="7.5" fill="rgba(122,144,86,0.34)"/>' +
      '<path d="M4 50 L18 22 L28 38 L42 12 L59 50 Z" fill="#6b8447"/>' +
      '<path d="M4 50 L18 22 L23 50 Z" fill="#a4b878"/>' +
      '<path d="M23 50 L18 22 L28 38 L31 50 Z" fill="#5b733b"/>' +
      '<path d="M27 50 L42 12 L46 50 Z" fill="#92aa68"/>' +
      '<path d="M42 12 L59 50 L46 50 Z" fill="#4f6632"/>' +
      '<path d="M42 12 L36 25 L42 22 L47 26 Z" fill="#e5e0c4" opacity="0.72"/>' +
      '<path d="M18 22 L13 31 L18 29 L22 32 Z" fill="#dde0be" opacity="0.62"/>' +
      '<path d="M6 49 L18 23 L27 38 M28 37 L42 13 L57 49" fill="none" stroke="#3c5025" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>',
    'ed-palms':
      '<ellipse cx="34" cy="52" rx="24" ry="8" fill="rgba(44,36,22,0.24)"/>' +
      '<ellipse cx="31" cy="49" rx="22" ry="9" fill="rgba(104,136,68,0.42)"/>' +
      '<circle cx="19" cy="47" r="8" fill="#6e8f44"/><circle cx="43" cy="48" r="8.5" fill="#547530"/><circle cx="31" cy="46" r="9" fill="#62853a"/>' +
      '<path d="M20 48 Q18 33 22 22" fill="none" stroke="#785634" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M22 22 Q11 20 8 27 M22 22 Q13 14 18 10 M22 22 Q29 13 34 18 M22 22 Q32 21 33 28" fill="none" stroke="#466c28" stroke-width="2.8" stroke-linecap="round"/>' +
      '<path d="M22 22 Q14 17 11 23 M22 22 Q27 15 31 20" fill="none" stroke="#7da34d" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M40 49 Q43 32 39 17" fill="none" stroke="#6b4b2b" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path d="M39 17 Q27 14 24 22 M39 17 Q31 7 37 5 M39 17 Q49 7 55 13 M39 17 Q52 17 53 25" fill="none" stroke="#3b6021" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M39 17 Q32 10 28 16 M39 17 Q46 11 51 16" fill="none" stroke="#7ca24b" stroke-width="1.6" stroke-linecap="round"/>',
    'ed-jungle':
      '<ellipse cx="35" cy="50" rx="26" ry="9.5" fill="rgba(42,36,22,0.24)"/>' +
      '<ellipse cx="32" cy="47" rx="25" ry="10.5" fill="rgba(96,130,62,0.44)"/>' +
      '<circle cx="15" cy="41" r="10.5" fill="#668940"/><circle cx="13" cy="38" r="5" fill="#92b262" opacity="0.55"/>' +
      '<circle cx="29" cy="34" r="12.5" fill="#577b34"/><circle cx="26" cy="30" r="6" fill="#89ab5a" opacity="0.55"/>' +
      '<circle cx="45" cy="38" r="11.5" fill="#62853d"/><circle cx="42" cy="34" r="5.5" fill="#8fb060" opacity="0.52"/>' +
      '<circle cx="38" cy="46" r="9.5" fill="#466828"/><circle cx="23" cy="46" r="9" fill="#4f722e"/>',
    'ed-locks':
      '<polygon points="6,36 32,20 58,34 32,50" fill="rgba(34,28,20,0.28)" transform="translate(2,4)"/>' +
      '<polygon points="6,34 32,18 58,32 32,48" fill="#c9c2b2" stroke="#645b4c" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<polygon points="6,34 32,48 32,54 6,40" fill="#8e8676" stroke="#574f42" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<polygon points="58,32 32,48 32,54 58,38" fill="#736b5d" stroke="#574f42" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<polygon points="14,33 32,22 44,29 26,40" fill="#3a9ac4" stroke="#246888" stroke-width="1"/>' +
      '<polygon points="29,41 47,30 52,33 34,44" fill="#54b2d8" stroke="#246888" stroke-width="1"/>' +
      '<line x1="21" y1="29" x2="33" y2="36" stroke="#ffd870" stroke-width="2.4"/>' +
      '<line x1="28" y1="25" x2="40" y2="32" stroke="#ffd870" stroke-width="2.4"/>' +
      '<rect x="29" y="13" width="9" height="10" fill="#f2ead6" stroke="#5a4f40" stroke-width="1.1"/>' +
      '<polygon points="28,13 33.5,9 39,13" fill="#b44234"/>',
    'ed-port':
      '<polygon points="6,46 32,32 58,44 32,56" fill="rgba(24,34,44,0.32)"/>' +
      '<polygon points="6,42 32,29 58,41 32,53" fill="#cfc6b4" stroke="#6b604e" stroke-width="1.3"/>' +
      '<polygon points="6,42 32,53 32,57 6,46" fill="#8c8372"/>' +
      '<polygon points="58,41 32,53 32,57 58,45" fill="#71695b"/>' +
      '<polygon points="14,38 22,34 29,37 21,41" fill="#d96b38" stroke="#5a2b16" stroke-width="0.9"/>' +
      '<polygon points="22,34 29,37 29,42 22,39" fill="#a84920"/>' +
      '<polygon points="24,42 33,38 40,41 31,45" fill="#2e7ea8" stroke="#184760" stroke-width="0.9"/>' +
      '<polygon points="33,38 40,41 40,46 33,43" fill="#1e5a7c"/>' +
      '<path d="M38 38 V15 H52 M42 36 V15 M38 22 L46 15 M38 15 L29 19" fill="none" stroke="#d9532f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<line x1="31" y1="19" x2="31" y2="31" stroke="#334155" stroke-width="1.2"/>',
    'ed-bridge':
      '<ellipse cx="32" cy="48" rx="26" ry="6" fill="rgba(16,42,60,0.28)"/>' +
      '<path d="M6 39 Q32 33 58 39" fill="none" stroke="#475569" stroke-width="4.5" stroke-linecap="round"/>' +
      '<path d="M12 38 Q32 10 52 38" fill="none" stroke="#94a3b8" stroke-width="3.6" stroke-linecap="round"/>' +
      '<path d="M12 38 Q32 10 52 38" fill="none" stroke="#e2e8f0" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path d="M18 37 V27 M25 36 V20 M32 35 V18 M39 36 V20 M46 37 V27" stroke="#64748b" stroke-width="1.4"/>' +
      '<rect x="10" y="38" width="4" height="11" fill="#78716c"/><rect x="50" y="38" width="4" height="11" fill="#78716c"/>',
    'ed-city':
      '<ellipse cx="34" cy="52" rx="24" ry="8" fill="rgba(46,36,24,0.25)"/>' +
      '<polygon points="10,44 21,38 30,43 19,49" fill="#c7543c"/><polygon points="10,44 19,49 19,55 10,50" fill="#efe3c8"/><polygon points="30,43 19,49 19,55 30,49" fill="#c8ba9c"/>' +
      '<polygon points="24,34 36,27 46,33 34,40" fill="#b54430"/><polygon points="24,34 34,40 34,52 24,46" fill="#f7eed9"/><polygon points="46,33 34,40 34,52 46,45" fill="#cfc0a0"/>' +
      '<polygon points="38,40 48,35 56,39 46,44" fill="#c7543c"/><polygon points="38,40 46,44 46,52 38,48" fill="#efe3c8"/><polygon points="56,39 46,44 46,52 56,47" fill="#c4b595"/>' +
      '<rect x="31" y="16" width="6" height="14" fill="#f5ecd6" stroke="#6e5a42" stroke-width="1"/><polygon points="30,16 34,10 38,16" fill="#a83226"/>',
    'ed-compass':
      '<circle cx="32" cy="32" r="24" fill="none" stroke="rgba(255,244,214,0.45)" stroke-width="1.4"/>' +
      '<circle cx="32" cy="32" r="19" fill="none" stroke="rgba(255,244,214,0.3)" stroke-width="1" stroke-dasharray="3 3"/>' +
      '<polygon points="32,6 36,28 32,32 28,28" fill="rgba(255,216,112,0.85)"/>' +
      '<polygon points="32,58 36,36 32,32 28,36" fill="rgba(255,248,228,0.55)"/>' +
      '<polygon points="6,32 28,28 32,32 28,36" fill="rgba(255,248,228,0.55)"/>' +
      '<polygon points="58,32 36,28 32,32 36,36" fill="rgba(255,248,228,0.55)"/>' +
      '<circle cx="32" cy="32" r="3" fill="#ffd870"/>',
    'ed-gulls':
      '<path d="M12 24 Q17 18 22 23 Q27 18 32 24" fill="none" stroke="#fffdf6" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M34 34 Q38 29 42 33 Q46 29 50 34" fill="none" stroke="#fffdf6" stroke-width="1.9" stroke-linecap="round"/>' +
      '<path d="M22 42 Q25 38 28 41 Q31 38 34 42" fill="none" stroke="#fffdf6" stroke-width="1.6" stroke-linecap="round" opacity="0.85"/>',
    'ed-cross':
      '<path d="M16 16 L48 48 M48 16 L16 48" stroke="rgba(239,68,68,0.44)" stroke-width="14" stroke-linecap="round"/>' +
      '<path d="M16 16 L48 48 M48 16 L16 48" stroke="#ef5350" stroke-width="8" stroke-linecap="round"/>' +
      '<path d="M16 16 L48 48 M48 16 L16 48" stroke="#ffb4ae" stroke-width="2.4" stroke-linecap="round" opacity="0.82"/>',
    'ed-ship-blue':
      '<path d="M4 37 Q16 44 34 44 T60 36" fill="none" stroke="rgba(220,248,255,0.55)" stroke-width="2.2" stroke-linecap="round"/>' +
      '<ellipse cx="33" cy="42" rx="25" ry="7.5" fill="rgba(10,28,42,0.38)"/>' +
      '<path d="M7 33 L15 41 H50 L58 31 L50 26 H15 Z" fill="#1b4973" stroke="#0d263d" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M11 37 H52 L50 41 H15 Z" fill="#b93a30"/>' +
      '<rect x="18" y="21" width="9" height="10" rx="1" fill="#38bdf8" stroke="#0f2942" stroke-width="1"/>' +
      '<rect x="28" y="20" width="9" height="11" rx="1" fill="#e86f3e" stroke="#0f2942" stroke-width="1"/>' +
      '<rect x="38" y="21" width="9" height="10" rx="1" fill="#1da8c9" stroke="#0f2942" stroke-width="1"/>' +
      '<rect x="21" y="16" width="8" height="5" rx="0.8" fill="#ffd447" stroke="#0f2942" stroke-width="0.8"/>' +
      '<rect x="12" y="17" width="6" height="14" rx="1" fill="#fbf7eb" stroke="#0f2942" stroke-width="1"/>',
    'ed-ship-red':
      '<path d="M5 38 Q18 44 34 44 T59 36" fill="none" stroke="rgba(220,248,255,0.52)" stroke-width="2" stroke-linecap="round"/>' +
      '<ellipse cx="33" cy="42" rx="24" ry="7.5" fill="rgba(10,28,42,0.38)"/>' +
      '<path d="M8 33 L15 42 H50 L57 31 L49 27 H15 Z" fill="#2f3944" stroke="#161b20" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M12 38 H52 L50 42 H15 Z" fill="#be2d26"/>' +
      '<rect x="18" y="23" width="25" height="9" rx="1.5" fill="#f7efdc" stroke="#2c241c" stroke-width="1.1"/>' +
      '<rect x="23" y="14" width="6" height="10" fill="#cc352a" stroke="#181c22" stroke-width="1"/>' +
      '<rect x="33" y="15" width="6" height="9" fill="#cc352a" stroke="#181c22" stroke-width="1"/>' +
      '<circle cx="28" cy="9" r="3.8" fill="rgba(244,242,236,0.78)"/><circle cx="20" cy="7" r="3" fill="rgba(244,242,236,0.55)"/>',
    'ed-freighter':
      '<path d="M6 37 Q18 43 34 43 T58 36" fill="none" stroke="rgba(214,246,255,0.48)" stroke-width="1.8" stroke-linecap="round"/>' +
      '<ellipse cx="33" cy="41" rx="23" ry="7" fill="rgba(10,28,42,0.36)"/>' +
      '<path d="M9 33 L16 40 H49 L56 32 L49 27 H16 Z" fill="#35495c" stroke="#15202b" stroke-width="1.3" stroke-linejoin="round"/>' +
      '<path d="M13 37 H51 L49 40 H16 Z" fill="#a2382c"/>' +
      '<rect x="20" y="22" width="7.5" height="9" rx="1" fill="#df7740" stroke="#17212b" stroke-width="0.9"/>' +
      '<rect x="28.5" y="21" width="7.5" height="10" rx="1" fill="#3284ad" stroke="#17212b" stroke-width="0.9"/>' +
      '<rect x="37" y="22" width="7.5" height="9" rx="1" fill="#cca246" stroke="#17212b" stroke-width="0.9"/>' +
      '<rect x="13" y="19" width="6" height="12" rx="1" fill="#f7f2e4" stroke="#17212b" stroke-width="0.9"/>',
    // ── 真正 45° 俯视航拍视角手绘水彩船模（无粗黑漫画描边，从上方看甲板与集装箱，自然融入海面）──
    'ed-ship-aerial':
      '<path d="M2 27 Q12 24 22 25 M2 37 Q12 40 22 39" fill="none" stroke="rgba(225,248,255,0.42)" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M12 25 L48 25 Q58 27 61 33 Q58 39 48 41 L12 41 Q8 33 12 25 Z" fill="rgba(10,30,46,0.34)" transform="translate(2,3.5)"/>' +
      '<path d="M11 24 L47 24 Q57 26 60 32 Q57 38 47 40 L11 40 Q8 32 11 24 Z" fill="#3c4c5c"/>' +
      '<path d="M13 25.5 L46 25.5 Q54 27 57 32 Q54 37 46 38.5 L13 38.5 Z" fill="#8b4238" opacity="0.88"/>' +
      '<rect x="22" y="26.8" width="7.5" height="4.8" rx="0.8" fill="#c76e42"/>' +
      '<rect x="22" y="32.4" width="7.5" height="4.8" rx="0.8" fill="#3c7d9c"/>' +
      '<rect x="30.5" y="26.8" width="7.5" height="4.8" rx="0.8" fill="#c99f4a"/>' +
      '<rect x="30.5" y="32.4" width="7.5" height="4.8" rx="0.8" fill="#b85442"/>' +
      '<rect x="39" y="26.8" width="7.5" height="4.8" rx="0.8" fill="#4f8fa8"/>' +
      '<rect x="39" y="32.4" width="7.5" height="4.8" rx="0.8" fill="#cf7f48"/>' +
      '<rect x="13.5" y="26.4" width="6.5" height="11.2" rx="1.2" fill="#f3ede0"/>' +
      '<rect x="15.2" y="28.4" width="3" height="7.2" rx="0.6" fill="#cfd6dc"/>' +
      '<path d="M12 25 L46 25 Q55 27 58 32" fill="none" stroke="rgba(255,250,238,0.52)" stroke-width="1"/>',
    'ed-ship-blue-aerial':
      '<path d="M2 26 Q12 23 22 25 M2 38 Q12 41 22 39" fill="none" stroke="rgba(186,238,255,0.58)" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M11 24 L48 24 Q58 26 61 32 Q58 38 48 40 L11 40 Q8 32 11 24 Z" fill="rgba(8,28,44,0.36)" transform="translate(2,3.5)"/>' +
      '<path d="M10 23.5 L48 23.5 Q57 26 60 32 Q57 38 48 40.5 L10 40.5 Q7 32 10 23.5 Z" fill="#1e4b72"/>' +
      '<path d="M12 25.2 L47 25.2 Q55 27 57.5 32 Q55 37 47 38.8 L12 38.8 Z" fill="#2c6794"/>' +
      '<rect x="21" y="26.5" width="8" height="5" rx="0.8" fill="#4cc3e8"/>' +
      '<rect x="21" y="32.5" width="8" height="5" rx="0.8" fill="#e07a45"/>' +
      '<rect x="30" y="26.5" width="8" height="5" rx="0.8" fill="#f0c85a"/>' +
      '<rect x="30" y="32.5" width="8" height="5" rx="0.8" fill="#3299c2"/>' +
      '<rect x="39" y="26.5" width="8" height="5" rx="0.8" fill="#3ab4d8"/>' +
      '<rect x="39" y="32.5" width="8" height="5" rx="0.8" fill="#d9673c"/>' +
      '<rect x="12.5" y="26" width="6.8" height="12" rx="1.2" fill="#f7f2e6"/>' +
      '<rect x="14.2" y="28.2" width="3.2" height="7.6" rx="0.6" fill="#c7d3de"/>' +
      '<path d="M11 24.5 L47 24.5 Q56 26.8 59 32" fill="none" stroke="rgba(225,248,255,0.62)" stroke-width="1.1"/>',
    'ed-ship-red-aerial':
      '<path d="M2 27 Q12 24 22 25.5 M2 37 Q12 40 22 38.5" fill="none" stroke="rgba(230,246,255,0.48)" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M12 25 L48 25 Q57 27 60 32 Q57 37 48 39 L12 39 Q9 32 12 25 Z" fill="rgba(10,26,40,0.36)" transform="translate(2,3.5)"/>' +
      '<path d="M11 24.5 L47 24.5 Q56 26.5 59 32 Q56 37.5 47 39.5 L11 39.5 Q8 32 11 24.5 Z" fill="#323b44"/>' +
      '<path d="M13 26.2 L46 26.2 Q54 27.8 56.5 32 Q54 36.2 46 37.8 L13 37.8 Z" fill="#c2a376"/>' +
      '<rect x="17" y="27.2" width="27" height="9.6" rx="3" fill="#f5eee0"/>' +
      '<circle cx="26" cy="32" r="3.4" fill="#c7392e"/><circle cx="26" cy="32" r="1.6" fill="#2c3036"/>' +
      '<circle cx="35.5" cy="32" r="3.2" fill="#c7392e"/><circle cx="35.5" cy="32" r="1.5" fill="#2c3036"/>' +
      '<circle cx="19" cy="29" r="4.5" fill="rgba(246,242,232,0.45)"/>' +
      '<path d="M12 25.5 L46 25.5 Q54.5 27.5 57.5 32" fill="none" stroke="rgba(255,248,232,0.58)" stroke-width="1"/>',
  };

  var SPRITE_ICONS = Array.from(new Set(Object.keys(SPRITE_SVG).concat(Object.keys(BRIGHT_PNG_ICONS))));

  function mountMarker(map, mk, routeMap, duration, overlayRoot, customIcons, storyBase) {
    var color = mk.color || '#c0272d';
    var size = mk.size || 32;
    if (mk.kind === 'storm') {
      var stEl = document.createElement('div');
      stEl.className = 'ms-storm';
      var dir = mk.dir || 'right';
      var gradDir = dir === 'left' ? 'to right' : dir === 'top' ? 'to bottom' : 'to left';
      var tint = mk.color || '24, 18, 14';
      stEl.style.background = 'linear-gradient(' + gradDir + ', rgba(' + tint + ',0.78) 0%, rgba(' + tint + ',0.52) 48%, rgba(' + tint + ',0) 100%)';
      (overlayRoot || map.getContainer()).appendChild(stEl);
      var enter = mk.reveal != null ? mk.reveal : Math.min(2.0, (mk.t1 - mk.t0) * 0.35);
      return {
        id: mk.id,
        render: function (t) {
          var on = t >= mk.t0 && (t < mk.t1 || (t === duration && mk.t1 === duration));
          if (!on) { stEl.style.display = 'none'; return; }
          stEl.style.display = 'block';
          var p = enter > 0 ? smoothstep((t - mk.t0) / enter) : 1;
          var exit = Math.min(0.8, (mk.t1 - mk.t0) * 0.2);
          var fadeOut = exit > 0 && t > mk.t1 - exit ? clamp01((mk.t1 - t) / exit) : 1;
          stEl.style.opacity = String((p * fadeOut).toFixed(3));
          var shift = Math.round((1 - p) * 35);
          stEl.style.transform = dir === 'left' ? 'translateX(-' + shift + '%)' : dir === 'top' ? 'translateY(-' + shift + '%)' : 'translateX(' + shift + '%)';
        },
      };
    }
    if (mk.kind === 'dot-cloud') {
      var sid = 'ms-mk-' + mk.id;
      var emptyFC = { type: 'FeatureCollection', features: [] };
      var allFeats = mk.points.map(function (pt, idx) {
        return { type: 'Feature', properties: { idx: idx }, geometry: { type: 'Point', coordinates: pt } };
      });
      map.addSource(sid, { type: 'geojson', data: emptyFC });
      map.addLayer({
        id: sid,
        type: 'circle',
        source: sid,
        layout: { visibility: 'none' },
        paint: {
          'circle-color': color,
          'circle-radius': mk.size || 4.5,
          'circle-opacity': 0.88,
          'circle-stroke-color': '#1f1a16',
          'circle-stroke-width': 1,
        },
      });
      var lastCount = -1;
      var reveal = mk.reveal != null ? mk.reveal : Math.min(2.0, (mk.t1 - mk.t0) * 0.3);
      return {
        id: mk.id,
        render: function (t) {
          var on = t >= mk.t0 && (t < mk.t1 || (t === duration && mk.t1 === duration));
          if (!on) {
            if (lastCount !== 0) {
              map.setLayoutProperty(sid, 'visibility', 'none');
              lastCount = 0;
            }
            return;
          }
          var count = reveal > 0 ? Math.ceil(allFeats.length * clamp01((t - mk.t0) / reveal)) : allFeats.length;
          if (lastCount <= 0) map.setLayoutProperty(sid, 'visibility', 'visible');
          if (count !== lastCount) {
            map.getSource(sid).setData({ type: 'FeatureCollection', features: allFeats.slice(0, count) });
            lastCount = count;
          }
        },
      };
    }

    var el = document.createElement('div');
    el.className = 'ms-marker';
    el.dataset.kind = mk.kind;
    if (mk.blend) el.setAttribute('data-blend', mk.blend);
    el.style.visibility = 'hidden';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    var spriteSz = mk.kind === 'sprite' ? Math.max(24, mk.size || 46) : size;
    svg.setAttribute('width', String(spriteSz));
    svg.setAttribute('height', String(spriteSz));
    svg.style.color = color;
    svg.style.filter = mk.blend === 'ground' ? 'none' : 'drop-shadow(0 2px 4px rgba(0,0,0,0.46))';
    if (isNum(mk.rotate)) svg.style.transform = 'rotate(' + mk.rotate + 'deg)';
    if (isNum(mk.opacity)) el.style.opacity = String(mk.opacity);
    el.appendChild(svg);

    var r1 = null, r2 = null, sparkBurst = null, sparkCore = null, sparkSmoke = null;
    if (mk.kind === 'pulse') {
      svg.setAttribute('viewBox', '0 0 64 64');
      svg.setAttribute('width', String(mk.size || 68));
      svg.setAttribute('height', String(mk.size || 68));
      r1 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      r2 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      [r1, r2].forEach(function (c) {
        c.setAttribute('cx', '32'); c.setAttribute('cy', '32');
        c.setAttribute('fill', 'none'); c.setAttribute('stroke', color); c.setAttribute('stroke-width', '2.5');
        svg.appendChild(c);
      });
      dot.setAttribute('cx', '32'); dot.setAttribute('cy', '32'); dot.setAttribute('r', '5');
      dot.setAttribute('fill', color); dot.setAttribute('stroke', '#fff8ec'); dot.setAttribute('stroke-width', '2');
      svg.appendChild(dot);
    } else if (mk.kind === 'spark') {
      svg.setAttribute('viewBox', '0 0 64 64');
      svg.setAttribute('width', String(Math.max(58, mk.size || 68)));
      svg.setAttribute('height', String(Math.max(58, mk.size || 68)));
      // 多层战火爆炸云（浓烟外圈 + 猩红冲击星 + 橙焰 + 亮黄核心）
      svg.innerHTML =
        '<g class="ms-spk-smoke">' +
          '<circle cx="16" cy="24" r="8" fill="#5c534c" stroke="#181410" stroke-width="1.8"/>' +
          '<circle cx="48" cy="22" r="7" fill="#5c534c" stroke="#181410" stroke-width="1.8"/>' +
          '<circle cx="32" cy="13" r="9" fill="#70665e" stroke="#181410" stroke-width="1.8"/>' +
        '</g>' +
        '<g class="ms-spk-burst">' +
          '<polygon points="32,7 38,21 53,16 44,29 58,37 43,41 47,55 34,46 25,57 23,43 8,44 19,33 10,20 25,23" fill="' + color + '" stroke="#181410" stroke-width="2.2" stroke-linejoin="round"/>' +
          '<polygon points="32,15 36,26 47,24 40,33 48,40 37,41 38,50 31,43 23,49 24,39 14,38 22,31 18,22 28,26" fill="#f77f00"/>' +
        '</g>' +
        '<g class="ms-spk-core">' +
          '<polygon points="32,22 35,30 42,29 36,34 40,41 33,38 28,42 28,36 22,34 28,31" fill="#fff3b0"/>' +
        '</g>';
      sparkSmoke = svg.querySelector('.ms-spk-smoke');
      sparkBurst = svg.querySelector('.ms-spk-burst');
      sparkCore = svg.querySelector('.ms-spk-core');
    } else if (mk.kind === 'cross') {
      svg.setAttribute('viewBox', '0 0 32 32');
      svg.innerHTML = '<path d="M6 6 L26 26 M26 6 L6 26" stroke="#fff8ec" stroke-width="8" stroke-linecap="round"/>' +
        '<path d="M6 6 L26 26 M26 6 L6 26" stroke="#181410" stroke-width="6.2" stroke-linecap="round"/>' +
        '<path d="M6 6 L26 26 M26 6 L6 26" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>';
    } else {
      // 优先使用按主题定制的图标：mk.src > mk.svg > story.icons[mk.icon] > 内置 PNG > 内置 SVG
      var customDef = mk.svg || (customIcons && mk.icon && customIcons[mk.icon]) || null;
      var builtinPng = (!mk.src && !customDef && mk.icon && BRIGHT_PNG_ICONS[mk.icon] && SCRIPT_DIR)
        ? new URL('assets/icons/' + mk.icon + '.png', SCRIPT_DIR).href
        : null;
      var imgSrc = mk.src || (typeof customDef === 'string' && !/^\s*</.test(customDef) ? customDef : null) || builtinPng;
      if (imgSrc) {
        svg.remove();
        var im = document.createElement('img');
        var imgSz = Math.max(24, mk.size || 68);
        im.src = builtinPng && imgSrc === builtinPng ? imgSrc : (storyBase ? new URL(imgSrc, storyBase).href : imgSrc);
        im.style.width = imgSz + 'px';
        im.style.height = 'auto';
        im.style.display = 'block';
        im.style.objectFit = 'contain';
        im.style.filter = mk.blend === 'ground' ? 'none' : 'drop-shadow(0 3px 3px rgba(24,14,8,0.36))';
        if (isNum(mk.rotate)) im.style.transform = 'rotate(' + mk.rotate + 'deg)';
        el.appendChild(im);
      } else if (typeof customDef === 'string' && /^\s*<svg[\s>]/i.test(customDef)) {
        var holder = document.createElement('div');
        holder.innerHTML = customDef.trim();
        var customSvg = holder.firstElementChild;
        if (customSvg) {
          customSvg.setAttribute('width', String(spriteSz));
          customSvg.setAttribute('height', String(spriteSz));
          customSvg.style.color = color;
          customSvg.style.display = 'block';
          customSvg.style.filter = 'drop-shadow(0 2px 4px rgba(0,0,0,0.46))';
          el.replaceChild(customSvg, svg);
        }
      } else if (typeof customDef === 'string') {
        svg.innerHTML = customDef;
      } else {
        svg.innerHTML = SPRITE_SVG[mk.icon || 'pin'] || SPRITE_SVG.pin;
      }
    }

    if (mk.text) {
      var lbl = document.createElement('div');
      lbl.className = 'ms-marker-txt';
      lbl.textContent = mk.text;
      el.appendChild(lbl);
    }

    var startPt = mk.lngLat || (mk.route && routeMap[mk.route] ? routeMap[mk.route].coords[0] : [0, 0]);
    var markerOpts = { element: el, anchor: mk.anchor || (mk.blend === 'ground' ? 'bottom' : 'center') };
    if (mk.pitchAlignment) markerOpts.pitchAlignment = mk.pitchAlignment;
    var marker = new root.maplibregl.Marker(markerOpts).setLngLat(startPt).addTo(map);
    var period = mk.period || 1.6;
    return {
      id: mk.id,
      marker: marker,
      render: function (t) {
        var on = t >= mk.t0 && (t < mk.t1 || (t === duration && mk.t1 === duration));
        el.style.visibility = on ? 'visible' : 'hidden';
        if (!on) return;
        if (mk.kind === 'pulse') {
          var p1 = ((t - mk.t0) % period) / period;
          var p2 = (((t - mk.t0) + period * 0.5) % period) / period;
          r1.setAttribute('r', String(6 + p1 * 24));
          r1.setAttribute('stroke-opacity', String((1 - p1).toFixed(3)));
          r2.setAttribute('r', String(6 + p2 * 24));
          r2.setAttribute('stroke-opacity', String((1 - p2).toFixed(3)));
        } else if (mk.kind === 'spark') {
          if (mk.route && routeMap[mk.route]) {
            var sp = clamp01(trafficAt(routeMap[mk.route].route, mk.t0, t).elapsed / Math.max(0.001, mk.t1 - mk.t0));
            marker.setLngLat(sliceRoute(routeMap[mk.route].coords, sp).head);
          }
          var dt = t - mk.t0;
          var scB = (0.90 + 0.14 * Math.abs(Math.sin(dt * 9.5))).toFixed(3);
          var rotB = (Math.sin(dt * 6.2) * 8).toFixed(1);
          var scC = (0.86 + 0.22 * Math.abs(Math.cos(dt * 13.0))).toFixed(3);
          var dyS = (-2.5 * Math.abs(Math.sin(dt * 4.5))).toFixed(1);
          if (sparkBurst) sparkBurst.setAttribute('transform', 'translate(32 32) rotate(' + rotB + ') scale(' + scB + ') translate(-32 -32)');
          if (sparkCore) sparkCore.setAttribute('transform', 'translate(32 32) scale(' + scC + ') translate(-32 -32)');
          if (sparkSmoke) sparkSmoke.setAttribute('transform', 'translate(0 ' + dyS + ')');
        } else if (mk.kind === 'sprite' && mk.route && routeMap[mk.route]) {
          var p = clamp01(trafficAt(routeMap[mk.route].route, mk.t0, t).elapsed / Math.max(0.001, mk.t1 - mk.t0));
          var rCoords = routeMap[mk.route].coords;
          var s = sliceRoute(rCoords, p);
          marker.setLngLat(s.head);
          if (mk.heading !== false && typeof map.project === 'function') {
            var pA = map.project(sliceRoute(rCoords, Math.max(0, p - 0.015)).head);
            var pB = map.project(sliceRoute(rCoords, Math.min(1, p + 0.015)).head);
            var spriteVis = el.querySelector('img, svg');
            if (spriteVis && (Math.hypot(pB.x - pA.x, pB.y - pA.y) > 0.01)) {
              spriteVis.style.transform = actorHeadingTransform(pB.x - pA.x, pB.y - pA.y, {
                isoFlip: mk.isoFlip !== false,
                naturalAngle: isNum(mk.naturalAngle) ? mk.naturalAngle : 0,
                rotateOffset: isNum(mk.rotateOffset) ? mk.rotateOffset : 0,
              }).css;
            }
          }
        }
      },
    };
  }

  // ── 地图肌理内嵌水彩手绘生态层 biomes[]（画到离屏 Canvas 后直接贴进 MapLibre 地表，位于水体之下自动被真海岸线裁切，彻底告别贴纸感！）──
  function biomeOpacity(bm, zoom) {
    return (isNum(bm.minZoom) ? smoothstep((zoom - bm.minZoom) / 0.5) : 1) *
      (isNum(bm.maxZoom) ? smoothstep((bm.maxZoom - zoom) / 0.5) : 1);
  }

  // The footprint is in map units. Derive apparent size from camera depth at
  // the actual foot point, keeping each silhouette vertical as the map tilts.
  function uprightBox(bm, it, pt, cam, w, h, aspect) {
    if (!pt || !bm.upright || it.flat || it.kind !== 'sprite') return null;
    var depthScale = 1 + (pt.y / h - 0.5) * 2 * Math.tan(FOV / 2) * Math.tan(rad(cam.pitch || 0));
    var width = 2 * (it.r || 0.04) * (bm.bounds[2] - bm.bounds[0]) / 360 * 512 * Math.pow(2, cam.zoom) * depthScale;
    var height = width / (aspect || it.aspect || 1);
    var alpha = biomeOpacity(bm, cam.zoom) * (bm.opacity == null ? 0.94 : bm.opacity) * (it.opacity == null ? 1 : it.opacity);
    if (!(width > 0 && alpha > 0)) return null;
    var y = pt.y - height * (it.anchorY == null ? 0.86 : it.anchorY);
    return { x: pt.x - width / 2, y: y, w: width, h: height, foot: pt.y, alpha: alpha };
  }

  function mountUprights(map, pieces) {
    if (!pieces.length) return function () {};
    var container = map.getContainer(), canvas = document.createElement('canvas');
    canvas.className = 'ms-upright';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
    container.appendChild(canvas);
    var g = canvas.getContext('2d');
    return function (t, fade) {
      var w = container.clientWidth, h = container.clientHeight;
      canvas.occupied = [];
      if (!w || !h) return;
      var ratio = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w*ratio)) canvas.width = Math.round(w*ratio);
      if (canvas.height !== Math.round(h*ratio)) canvas.height = Math.round(h*ratio);
      g.setTransform(canvas.width/w, 0, 0, canvas.height/h, 0, 0);
      g.clearRect(0, 0, w, h);
      if (!fade) return;
      var cam = { zoom: map.getZoom(), pitch: map.getPitch() }, visible = [];
      pieces.forEach(function (p) {
        if (!p.mount.vis) return;
        var b = uprightBox(p.mount.bm, p.it, projectNearest(map,p.it.lngLat), cam, w, h, p.img.naturalWidth / p.img.naturalHeight);
        if (b && b.x < w && b.x + b.w > 0 && b.y < h && b.y + b.h > 0) visible.push({ b: b, p: p });
      });
      visible.sort(function (a, b) { return a.b.foot - b.b.foot; });
      visible.forEach(function (v) {
        var b = v.b, it = v.p.it;
        if (b.alpha * fade > .05) canvas.occupied.push(b);
        g.save();
        g.globalAlpha = clamp01(fade * b.alpha);
        g.translate(b.x + b.w / 2, b.foot);
        if (v.p.mount.bm.contactShadow !== false && !v.p.embeddedShadow) {
          g.save();
          g.scale(b.w * 0.56, b.h * 0.16);
          var wash = g.createRadialGradient(0,0,0,0,0,1);
          wash.addColorStop(0,'rgba(58,40,21,.44)');
          wash.addColorStop(1,'rgba(85,60,28,0)');
          g.fillStyle = wash;
          g.fillRect(-1,-1,2,2);
          g.restore();
        }
        if (v.p.mount.bm.depthWash) {
          var far=clamp01(1-b.foot/h)*Math.sin(rad(cam.pitch));
          g.globalAlpha*=1-.29*far;
          g.filter='saturate('+(1-.42*far)+') contrast('+(1-.25*far)+') blur('+Math.min(1.25,far*1.3*ratio)+'px)';
        }
        if (it.rot) g.rotate(rad(it.rot));
        if (it.flipX) g.scale(-1,1);
        g.drawImage(v.p.img, -b.w/2, b.y-b.foot, b.w, b.h);
        g.restore();
      });
    };
  }

  function mountBiomes(map, list, duration, beforeWater, loadedIconImgs, loadedIconMeta) {
    if (!Array.isArray(list) || !list.length || typeof document === 'undefined') return { render: function () {} };
    var iconImgs = loadedIconImgs || {};
    var iconMeta = loadedIconMeta || {};
    var mounts = [];
    var pieces = [];
    list.forEach(function (bm, bi) {
      if (!bm || !Array.isArray(bm.bounds) || bm.bounds.length !== 4 || !Array.isArray(bm.items)) return;
      var wLng = bm.bounds[0], sLat = bm.bounds[1], eLng = bm.bounds[2], nLat = bm.bounds[3];
      var cw = Math.min(3072, Math.max(bm.canvasSize || 2200, 2200));
      var aspect = Math.max(0.4, Math.min(2.4, (mercY(sLat) - mercY(nLat)) / Math.max(1e-6, mercX(eLng) - mercX(wLng))));
      var ch = Math.round(cw * aspect);
      var canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      var mx0 = mercX(wLng), mx1 = mercX(eLng), my0 = mercY(nLat), my1 = mercY(sLat);
      function toPx(lngLat) {
        return [
          ((mercX(lngLat[0]) - mx0) / (mx1 - mx0)) * cw,
          ((mercY(lngLat[1]) - my0) / (my1 - my0)) * ch,
        ];
      }
      function paintWash(x, y, rx, ry, col, op, rot) {
        var tpl = normalizeWashColor(col);
        ctx.save();
        ctx.translate(x, y);
        if (rot) ctx.rotate(rot);
        ctx.scale(1, ry / Math.max(1, rx));
        var g = ctx.createRadialGradient(0, 0, rx * 0.06, 0, 0, rx);
        g.addColorStop(0, tpl.replace('ALPHA', (op).toFixed(3)));
        g.addColorStop(0.42, tpl.replace('ALPHA', (op * 0.62).toFixed(3)));
        g.addColorStop(0.76, tpl.replace('ALPHA', (op * 0.20).toFixed(3)));
        g.addColorStop(1, tpl.replace('ALPHA', '0'));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      function mkRand(s) {
        return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      }
      function paintRidge(x, y, rad, seed) {
        var r = mkRand(seed);
        // 1. 底层柔和青绿山麓晕染（与羊皮纸自然交融）
        paintWash(x, y + rad * 0.16, rad * 1.55, rad * 0.78, 'rgba(128,150,82,ALPHA)', 0.36, 0);
        // 2. 多峰连绵柔和有机丘陵山脊（3-4 个圆润起伏山肩，绝不画尖金字塔！）
        var humps = 3;
        for (var hi = 0; hi < humps; hi++) {
          var ox = x + (hi - 1) * rad * 0.56 + (r() - 0.5) * rad * 0.16;
          var oy = y + (hi === 1 ? -rad * 0.08 : rad * 0.12) + (r() - 0.5) * rad * 0.08;
          var hr = rad * (hi === 1 ? 0.74 : 0.54 + r() * 0.12);
          var hh = hr * (0.46 + r() * 0.12);
          var wL = hr * (1.05 + r() * 0.15);
          var wR = hr * (1.12 + r() * 0.18);
          var px = ox + (r() - 0.5) * hr * 0.14;
          var py = oy - hh;
          // 柔和圆润山顶曲线（向阳暖黄绿）
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ox - wL, oy + hr * 0.28);
          ctx.bezierCurveTo(ox - wL * 0.62, oy - hh * 0.25, px - hr * 0.28, py + hh * 0.06, px, py);
          ctx.bezierCurveTo(px + hr * 0.26, py + hh * 0.08, ox + wR * 0.62, oy - hh * 0.22, ox + wR, oy + hr * 0.28);
          ctx.quadraticCurveTo(ox, oy + hr * 0.42, ox - wL, oy + hr * 0.28);
          ctx.closePath();
          var gBase = ctx.createLinearGradient(ox - wL * 0.5, py, ox + wR * 0.5, oy + hr * 0.3);
          gBase.addColorStop(0, 'rgba(168,186,112,0.82)');
          gBase.addColorStop(0.48, 'rgba(122,148,76,0.78)');
          gBase.addColorStop(0.82, 'rgba(84,114,56,0.68)');
          gBase.addColorStop(1, 'rgba(116,142,78,0.02)');
          ctx.fillStyle = gBase;
          ctx.fill();
          // 右背阴水彩叠色（柔和斜坡暗面）
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.bezierCurveTo(px + hr * 0.26, py + hh * 0.08, ox + wR * 0.62, oy - hh * 0.22, ox + wR, oy + hr * 0.28);
          ctx.quadraticCurveTo(ox + hr * 0.28, oy + hr * 0.34, ox + hr * 0.05, oy + hr * 0.26);
          ctx.bezierCurveTo(ox + hr * 0.12, oy - hh * 0.10, px + hr * 0.04, py + hh * 0.25, px, py);
          ctx.closePath();
          var gSh = ctx.createLinearGradient(px, py, ox + wR * 0.85, oy + hr * 0.28);
          gSh.addColorStop(0, 'rgba(68,96,46,0.62)');
          gSh.addColorStop(0.65, 'rgba(78,108,52,0.34)');
          gSh.addColorStop(1, 'rgba(98,126,64,0)');
          ctx.fillStyle = gSh;
          ctx.fill();
          // 细腻手绘山脊折线 + 柔和迎光高光笔触
          ctx.beginPath();
          ctx.moveTo(ox - wL * 0.72, oy + hr * 0.14);
          ctx.quadraticCurveTo(ox - wL * 0.28, oy - hh * 0.45, px, py);
          ctx.quadraticCurveTo(ox + wR * 0.34, oy - hh * 0.40, ox + wR * 0.76, oy + hr * 0.14);
          ctx.strokeStyle = 'rgba(64,86,40,0.42)';
          ctx.lineWidth = Math.max(1.4, hr * 0.028);
          ctx.lineCap = 'round';
          ctx.stroke();
          // 脊线微折
          ctx.beginPath();
          ctx.moveTo(px, py + hh * 0.06);
          ctx.quadraticCurveTo(px + hr * 0.08, oy - hh * 0.15, ox + hr * 0.06, oy + hr * 0.16);
          ctx.strokeStyle = 'rgba(58,80,36,0.34)';
          ctx.lineWidth = Math.max(1.2, hr * 0.024);
          ctx.stroke();
          ctx.restore();
        }
      }
      function paintFoliage(x, y, rad, seed) {
        var r = mkRand(seed);
        // 底层苔绿水彩晕染
        paintWash(x + rad * 0.08, y + rad * 0.12, rad * 1.45, rad * 1.0, 'rgba(116,144,70,ALPHA)', 0.34, 0);
        // 细腻锯齿手绘灌木/树冠群（小簇错落 + 清晰叶冠暗边，彻底告别模糊空气刷绿球！）
        var clumps = 12 + Math.floor(r() * 6);
        var pts = [];
        for (var i = 0; i < clumps; i++) {
          var ang = (i / clumps) * Math.PI * 2 + (r() - 0.5) * 0.7;
          var dist = rad * (0.12 + r() * 0.68);
          pts.push({
            px: x + Math.cos(ang) * dist,
            py: y + Math.sin(ang) * dist * 0.76,
            pr: rad * (0.16 + r() * 0.16),
          });
        }
        pts.sort(function (a, b) { return a.py - b.py; });
        pts.forEach(function (c) {
          var px = c.px, py = c.py, pr = c.pr;
          ctx.save();
          // 柔和右下落影
          ctx.fillStyle = 'rgba(52,70,30,0.22)';
          ctx.beginPath();
          ctx.ellipse(px + pr * 0.25, py + pr * 0.38, pr * 0.96, pr * 0.68, 0, 0, Math.PI * 2);
          ctx.fill();
          // 手绘云朵状叶冠轮廓（4-5 个小花瓣叶簇）
          ctx.beginPath();
          var lobes = 5;
          for (var li = 0; li < lobes; li++) {
            var la = (li / lobes) * Math.PI * 2;
            var lx = px + Math.cos(la) * pr * 0.42;
            var ly = py + Math.sin(la) * pr * 0.34;
            ctx.moveTo(lx + pr * 0.56, ly);
            ctx.arc(lx, ly, pr * 0.56, 0, Math.PI * 2);
          }
          var g = ctx.createLinearGradient(px - pr * 0.6, py - pr * 0.7, px + pr * 0.6, py + pr * 0.7);
          g.addColorStop(0, 'rgba(154,178,92,0.92)');
          g.addColorStop(0.55, 'rgba(104,136,62,0.90)');
          g.addColorStop(1, 'rgba(66,94,38,0.90)');
          ctx.fillStyle = g;
          ctx.fill();
          // 底部半弧深绿叶影线条（精致插画感，零黑框）
          ctx.beginPath();
          ctx.arc(px, py + pr * 0.12, pr * 0.74, 0.25, Math.PI - 0.25);
          ctx.strokeStyle = 'rgba(56,80,32,0.48)';
          ctx.lineWidth = Math.max(1.2, pr * 0.11);
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();
        });
      }
      function paintPalm(x, y, rad, seed) {
        var r = mkRand(seed);
        paintWash(x + rad * 0.18, y + rad * 0.16, rad * 0.85, rad * 0.55, 'rgba(72,96,42,ALPHA)', 0.32, 0);
        var tx = x + (r() - 0.5) * rad * 0.22;
        var ty = y - rad * 0.78;
        ctx.save();
        // 纤细暖棕微弯树干 + 节纹
        ctx.beginPath();
        ctx.moveTo(x, y + rad * 0.08);
        ctx.quadraticCurveTo(x + (tx - x) * 0.35 - rad * 0.1, y - rad * 0.36, tx, ty);
        ctx.strokeStyle = 'rgba(122,90,54,0.90)';
        ctx.lineWidth = Math.max(2.0, rad * 0.10);
        ctx.lineCap = 'round';
        ctx.stroke();
        // 7 片修长拱形羽状水彩棕榈叶（主叶脉 + 柔羽叶瓣）
        var fronds = 7;
        for (var i = 0; i < fronds; i++) {
          var a = (i / fronds) * Math.PI * 2 + r() * 0.32;
          var len = rad * (0.56 + r() * 0.16);
          var ex = tx + Math.cos(a) * len;
          var ey = ty + Math.sin(a) * len * 0.80 + rad * 0.14;
          var cx1 = tx + Math.cos(a - 0.22) * len * 0.58;
          var cy1 = ty + Math.sin(a - 0.22) * len * 0.44 - rad * 0.12;
          // 柔和叶片体
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(cx1, cy1, ex, ey);
          ctx.quadraticCurveTo(tx + Math.cos(a + 0.18) * len * 0.48, ty + Math.sin(a + 0.18) * len * 0.42 + rad * 0.04, tx, ty);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(74,110,42,0.88)' : 'rgba(108,144,60,0.86)';
          ctx.fill();
          // 细叶脊
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(cx1, cy1, ex, ey);
          ctx.strokeStyle = 'rgba(54,84,30,0.65)';
          ctx.lineWidth = Math.max(1.2, rad * 0.05);
          ctx.stroke();
        }
        ctx.restore();
      }
      function paintLocksFlush(x, y, rad, rotDeg) {
        // 顺运河方向嵌在水里的精致水彩船闸（与参考图完全同款：淡蓝灰闸墙 + 浅青水面 + 奶油闸门，无黑描边！）
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(((rotDeg || 0) * Math.PI) / 180);
        var lw = rad * 1.9, lh = rad * 0.92;
        ctx.fillStyle = 'rgba(38,54,66,0.24)';
        ctx.fillRect(-lw * 0.5 + 3, -lh * 0.5 + 4, lw, lh);
        ctx.fillStyle = '#aeb9bf';
        ctx.fillRect(-lw * 0.5, -lh * 0.5, lw, lh);
        ctx.fillStyle = '#6eb0cc';
        ctx.fillRect(-lw * 0.44, -lh * 0.34, lw * 0.88, lh * 0.27);
        ctx.fillRect(-lw * 0.44, lh * 0.07, lw * 0.88, lh * 0.27);
        ctx.strokeStyle = 'rgba(246,240,224,0.92)';
        ctx.lineWidth = Math.max(2, rad * 0.09);
        [-0.22, 0.0, 0.22].forEach(function (f) {
          ctx.beginPath();
          ctx.moveTo(lw * f, -lh * 0.44);
          ctx.lineTo(lw * f, lh * 0.44);
          ctx.stroke();
        });
        ctx.strokeStyle = 'rgba(84,102,114,0.55)';
        ctx.lineWidth = Math.max(1.2, rad * 0.05);
        ctx.strokeRect(-lw * 0.5, -lh * 0.5, lw, lh);
        ctx.restore();
      }

      function paintCanal(coords, wPx, opts) {
        if (!Array.isArray(coords) || coords.length < 2) return;
        opts = opts || {};
        var pts = coords.map(toPx);
        function trace() {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (var i = 1; i < pts.length; i++) {
            var p0 = pts[i - 1], p1 = pts[i];
            if (i < pts.length - 1) {
              var mx = (p0[0] + p1[0]) * 0.5, my = (p0[1] + p1[1]) * 0.5;
              ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
            } else {
              ctx.lineTo(p1[0], p1[1]);
            }
          }
        }
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // 1. 外侧开挖土堤/浅沙岸坡
        trace();
        ctx.strokeStyle = opts.bankColor || 'rgba(232,212,168,0.88)';
        ctx.lineWidth = wPx * 1.95;
        ctx.stroke();
        // 2. 切岸阴影边（让运河像真正从陆地里挖下去的深槽）
        trace();
        ctx.strokeStyle = opts.edgeColor || 'rgba(118,92,56,0.72)';
        ctx.lineWidth = wPx * 1.24;
        ctx.stroke();
        // 3. 奶油纸切岸高光线
        trace();
        ctx.strokeStyle = 'rgba(247,238,214,0.85)';
        ctx.lineWidth = wPx * 1.12;
        ctx.stroke();
        // 4. 运河主水体（与加通湖/海洋一致的青蓝水彩）
        trace();
        ctx.strokeStyle = opts.waterColor || '#4697b8';
        ctx.lineWidth = wPx;
        ctx.stroke();
        // 5. 水心浅青高光波带
        trace();
        ctx.strokeStyle = opts.sheenColor || 'rgba(136,206,228,0.58)';
        ctx.lineWidth = wPx * 0.44;
        ctx.stroke();
        ctx.restore();
      }
      function stampIconImg(img, x, y, drawW, opts) {
        if (!img || !img.naturalWidth || !img.naturalHeight) return;
        opts = opts || {};
        var dw = drawW;
        var dh = dw * (img.naturalHeight / img.naturalWidth);
        var ay = isNum(opts.anchorY) ? opts.anchorY : (opts.flat ? 0.5 : 0.86);
        ctx.save();
        ctx.translate(x, y);
        if (opts.rot) ctx.rotate((opts.rot * Math.PI) / 180);
        if (opts.flipX) ctx.scale(-1, 1);
        if (isNum(opts.alpha)) ctx.globalAlpha = opts.alpha;
        if (!opts.flat && bm.contactShadow && !opts.embeddedShadow) {
          ctx.shadowColor = 'rgba(77,52,30,0.28)';
          ctx.shadowBlur = dw * 0.028;
          ctx.shadowOffsetX = dw * 0.016;
          ctx.shadowOffsetY = dw * 0.026;
        }
        ctx.drawImage(img, -dw * 0.5, -dh * ay, dw, dh);
        ctx.restore();
      }
      var hasCustomSprites = bm.items.some(function (it) { return it && it.kind === 'sprite' && it.sprite && iconImgs[it.sprite]; });
      var PP = root.MapStagePaperPieces || null;
      if (PP || hasCustomSprites) {
        // 官方 papercraft paperkit-2d.js 多层拼贴地景管线：
        // 1. 底层柔和苔绿/山麓地面晕染（自然融入羊皮纸，绝不生硬）
        // 2. 所有立面折纸物件按画布 y 从远到近（top -> bottom）深度排序，远山→中景树林→前景棕榈/灌木层叠遮挡 + 暖色轮廓投地影
        // 3. 嵌水船闸（locks-flush）按运河角度平贴水路
        var hillPalettes = [
          { back: '#a4b572', mid: '#879f55', front: '#6d8840' },
          { back: '#9eb16b', mid: '#809950', front: '#66823c' },
          { back: '#a8b778', mid: '#8ca259', front: '#718c44' },
        ];
        var treePalettes = [
          { leaf: '#6d8e46', accents: ['#a2bd62', '#4c6d2d'], berry: '#ecc862' },
          { leaf: '#5c7e3c', accents: ['#92b056', '#405f26'], berry: '#e2a654' },
          { leaf: '#77964d', accents: ['#adc66c', '#537332'], berry: '#f0d878' },
          { leaf: '#628341', accents: ['#99b55c', '#45652a'], berry: '#e6b85c' },
        ];
        var bushPalettes = [
          { leaf: '#63853f', inner: '#a5ba6a', flower: '#f4e6c2' },
          { leaf: '#567836', inner: '#95ae5e', flower: '#f0dfae' },
          { leaf: '#6e8f48', inner: '#b0c474', flower: '#f7eccb' },
        ];
        var canalPieces = [];
        var standing = [];
        var flatPieces = [];
        bm.items.forEach(function (it, idx) {
          if (it && it.kind === 'canal' && Array.isArray(it.coords)) {
            canalPieces.push({
              draw: function () {
                paintCanal(it.coords, (it.width || 0.018) * cw, it);
              },
            });
            return;
          }
          var pt = toPx(it.lngLat);
          var rPx = (it.r || 0.04) * cw;
          var baseSeed = (bi + 1) * 1000 + idx * 37 + 11;
          var r = mkRand(baseSeed);
          if (it.kind === 'wash') {
            paintWash(pt[0], pt[1], rPx, (it.ry || it.r || 0.04) * cw, it.color || 'rgba(118,148,74,ALPHA)', it.opacity != null ? it.opacity : 0.32, ((it.rot || 0) * Math.PI) / 180);
          } else if (it.kind === 'sprite' && it.sprite && iconImgs[it.sprite]) {
            var spImg = iconImgs[it.sprite];
            var spMeta = iconMeta[it.sprite] || null;
            var spEmb = it.embeddedShadow === true || (it.embeddedShadow !== false && !!(spMeta && spMeta.embeddedShadow));
            if (it.wash !== false && !it.flat && !(spEmb && it.wash !== true)) {
              paintWash(pt[0], pt[1] + rPx * 0.06, rPx * 1.15, rPx * 0.56, it.washColor || 'rgba(116,142,72,ALPHA)', isNum(it.washOpacity) ? it.washOpacity : 0.24, 0);
            }
            if (bm.upright && !it.flat) return; // wash stays on land
            var drawEntry = {
              y: pt[1],
              draw: function () {
                stampIconImg(spImg, pt[0], pt[1], rPx * 2.0, {
                  rot: it.rot || 0,
                  flipX: !!it.flipX,
                  flat: !!it.flat,
                  anchorY: it.anchorY,
                  alpha: it.opacity,
                  embeddedShadow: spEmb,
                });
              },
            };
            if (it.flat) flatPieces.push(drawEntry);
            else standing.push(drawEntry);
          } else if (PP && (it.kind === 'ridge' || it.kind === 'hill')) {
            // 严禁单三角：每座山脊由 3 层嵌套弯曲 shape.hill 纸帆前后错落堆叠 + 底层柔和草地晕染
            paintWash(pt[0], pt[1] + rPx * 0.10, rPx * 1.65, rPx * 0.72, 'rgba(124,146,78,ALPHA)', 0.30, 0);
            var hp = hillPalettes[idx % hillPalettes.length];
            var wBack = rPx * 2.35;
            var wMid = rPx * 1.95;
            var wFront = rPx * 1.50;
            standing.push({
              y: pt[1] - rPx * 0.24,
              draw: function () {
                var c = PP.makeHillCard((baseSeed % 6) + 1, { tone: hp.back, w: 6.8, h: 2.65 });
                PP.stampCard(ctx, c, pt[0] - rPx * 0.14, pt[1] - rPx * 0.24, wBack, { shadowAlpha: 0.24, lightDx: 0.32, shadowSquash: 0.30 });
              },
            });
            standing.push({
              y: pt[1] - rPx * 0.02,
              draw: function () {
                var c = PP.makeHillCard(((baseSeed + 2) % 6) + 7, { tone: hp.mid, w: 6.4, h: 2.45 });
                PP.stampCard(ctx, c, pt[0] + rPx * 0.12, pt[1] - rPx * 0.02, wMid, { shadowAlpha: 0.32, lightDx: 0.34, shadowSquash: 0.32 });
              },
            });
            standing.push({
              y: pt[1] + rPx * 0.20,
              draw: function () {
                var c = PP.makeHillCard(((baseSeed + 4) % 6) + 13, { tone: hp.front, w: 5.8, h: 2.15 });
                PP.stampCard(ctx, c, pt[0] - rPx * 0.06, pt[1] + rPx * 0.20, wFront, { shadowAlpha: 0.36, lightDx: 0.36, shadowSquash: 0.34 });
              },
            });
          } else if (it.kind === 'tree') {
            paintWash(pt[0], pt[1], rPx * 0.95, rPx * 0.52, 'rgba(104,132,64,ALPHA)', 0.24, 0);
            var tp = treePalettes[idx % treePalettes.length];
            var tSeed = (idx % 6) + 1;
            standing.push({
              y: pt[1],
              draw: function () {
                var c = PP.makeTreeCard(tSeed, tp);
                PP.stampCard(ctx, c, pt[0], pt[1], rPx * 1.48, { shadowAlpha: 0.38, lightDx: 0.36, shadowSquash: 0.34 });
              },
            });
          } else if (it.kind === 'palm') {
            paintWash(pt[0], pt[1], rPx * 0.92, rPx * 0.48, 'rgba(98,128,58,ALPHA)', 0.26, 0);
            var pSeed = (idx % 6) + 1;
            var pLeaf = idx % 2 === 0 ? '#5d863a' : '#6a9342';
            standing.push({
              y: pt[1],
              draw: function () {
                var c = PP.makePalmCard(pSeed, { leaf: pLeaf });
                PP.stampCard(ctx, c, pt[0], pt[1], rPx * 2.15, { shadowAlpha: 0.38, lightDx: 0.38, shadowSquash: 0.34 });
              },
            });
          } else if (it.kind === 'bush') {
            paintWash(pt[0], pt[1], rPx * 1.15, rPx * 0.58, 'rgba(110,138,68,ALPHA)', 0.24, 0);
            var bp = bushPalettes[idx % bushPalettes.length];
            var bSeed = (idx % 6) + 1;
            standing.push({
              y: pt[1],
              draw: function () {
                var c = PP.makeBushCard(bSeed, bp);
                PP.stampCard(ctx, c, pt[0], pt[1], rPx * 1.72, { shadowAlpha: 0.34, lightDx: 0.32, shadowSquash: 0.30 });
              },
            });
          } else if (it.kind === 'foliage') {
            // 热带林丛微组：底层晕染 + 1 棵多层剪纸热带树 + 2 簇带花草灌木丘，深度错落排布（绝非绿色圆球！）
            paintWash(pt[0], pt[1] + rPx * 0.08, rPx * 1.48, rPx * 0.88, 'rgba(112,140,68,ALPHA)', 0.30, 0);
            var tp1 = treePalettes[idx % treePalettes.length];
            var tp2 = treePalettes[(idx + 2) % treePalettes.length];
            var bp1 = bushPalettes[idx % bushPalettes.length];
            var bp2 = bushPalettes[(idx + 1) % bushPalettes.length];
            var ox1 = (r() - 0.5) * rPx * 0.42, oy1 = -rPx * 0.22;
            var ox2 = (r() > 0.5 ? 1 : -1) * rPx * 0.44, oy2 = rPx * 0.06;
            var ox3 = -ox2 * 0.72, oy3 = rPx * 0.22;
            standing.push({
              y: pt[1] + oy1,
              draw: function () {
                var c = PP.makeTreeCard((idx % 6) + 1, tp1);
                PP.stampCard(ctx, c, pt[0] + ox1, pt[1] + oy1, rPx * 1.05, { shadowAlpha: 0.36 });
              },
            });
            standing.push({
              y: pt[1] + oy2,
              draw: function () {
                var c = PP.makeTreeCard(((idx + 3) % 6) + 1, tp2);
                PP.stampCard(ctx, c, pt[0] + ox2, pt[1] + oy2, rPx * 0.86, { shadowAlpha: 0.34 });
              },
            });
            standing.push({
              y: pt[1] + oy3 - rPx * 0.08,
              draw: function () {
                var c = PP.makeBushCard((idx % 6) + 1, bp1);
                PP.stampCard(ctx, c, pt[0] + ox3, pt[1] + oy3 - rPx * 0.08, rPx * 1.12, { shadowAlpha: 0.32 });
              },
            });
            standing.push({
              y: pt[1] + oy3 + rPx * 0.14,
              draw: function () {
                var c = PP.makeBushCard(((idx + 2) % 6) + 1, bp2);
                PP.stampCard(ctx, c, pt[0] + ox1 * 0.6 + rPx * 0.16, pt[1] + oy3 + rPx * 0.14, rPx * 0.98, { shadowAlpha: 0.32 });
              },
            });
          } else if (it.kind === 'locks-flush') {
            flatPieces.push({
              draw: function () {
                var c = PP.makeLocksCard(1);
                PP.stampCard(ctx, c, pt[0], pt[1], rPx * 2.2, { flat: true, rot: it.rot || 0, shadowAlpha: 0.34 });
              },
            });
          }
        });
        canalPieces.forEach(function (cp) { cp.draw(); });
        standing.sort(function (a, b) { return a.y - b.y; });
        standing.forEach(function (s) { s.draw(); });
        flatPieces.forEach(function (f) { f.draw(); });
      } else {
        // 无 paperkit-2d.js 时的降级手绘管线
        var order = { wash: 0, ridge: 1, foliage: 2, palm: 3, 'locks-flush': 4 };
        bm.items.slice().sort(function (a, b) { return (order[a.kind] || 0) - (order[b.kind] || 0); }).forEach(function (it, idx) {
          var pt = toPx(it.lngLat);
          var rPx = (it.r || 0.04) * cw;
          if (it.kind === 'wash') paintWash(pt[0], pt[1], rPx, (it.ry || it.r || 0.04) * cw, it.color || 'rgba(118,148,74,ALPHA)', it.opacity != null ? it.opacity : 0.34, ((it.rot || 0) * Math.PI) / 180);
          else if (it.kind === 'ridge') paintRidge(pt[0], pt[1], rPx, (bi + 1) * 1000 + idx * 17 + 3);
          else if (it.kind === 'foliage') paintFoliage(pt[0], pt[1], rPx, (bi + 1) * 2000 + idx * 23 + 7);
          else if (it.kind === 'palm') paintPalm(pt[0], pt[1], rPx, (bi + 1) * 3000 + idx * 31 + 11);
          else if (it.kind === 'locks-flush') paintLocksFlush(pt[0], pt[1], rPx, it.rot || 0);
        });
      }

      var sid = 'ms-biome-' + (bm.id || bi);
      map.addSource(sid, {
        type: 'image',
        url: canvas.toDataURL('image/png'),
        coordinates: [[wLng, nLat], [eLng, nLat], [eLng, sLat], [wLng, sLat]],
      });
      var beforeId = bm.aboveWater ? undefined : beforeWater;
      map.addLayer({
        id: sid,
        type: 'raster',
        source: sid,
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': bm.opacity != null ? bm.opacity : 0.94, 'raster-fade-duration': 0 },
      }, beforeId);
      mounts.push({ bm: bm, sid: sid, vis: false, baseOp: bm.opacity != null ? bm.opacity : 0.94 });
      if (bm.upright) bm.items.forEach(function (it) {
        if (it.kind === 'sprite' && !it.flat && iconImgs[it.sprite]) {
          var meta = iconMeta[it.sprite] || null;
          var emb = it.embeddedShadow === true || (it.embeddedShadow !== false && !!(meta && meta.embeddedShadow));
          pieces.push({ mount: mounts[mounts.length-1], it: it, img: iconImgs[it.sprite], embeddedShadow: emb });
        }
      });
    });
    var drawUprights = mountUprights(map, pieces);
    return {
      render: function (t, fade) {
        mounts.forEach(function (m) {
          var bm = m.bm;
          var zoom = map.getZoom();
          var lod = biomeOpacity(bm, zoom);
          var on = lod > 0 && fade > 0.05 && t >= bm.t0 && (t < bm.t1 || (t === duration && bm.t1 === duration));
          if (on !== m.vis) {
            m.vis = on;
            if (map.getLayer(m.sid)) map.setLayoutProperty(m.sid, 'visibility', on ? 'visible' : 'none');
          }
          if (on && map.getLayer(m.sid)) {
            map.setPaintProperty(m.sid, 'raster-opacity', Number((m.baseOp * fade * lod).toFixed(3)));
          }
        });
        drawUprights(t, fade);
      },
    };
  }

  // ── 2D 动态叙事通用子系统：fx / spotlights / actors / flows / territoryFx / geoNotes ──
  function easeProgress(p, mode) {
    p = clamp01(p);
    if (mode === 'out' || mode === 'outCubic') return 1 - Math.pow(1 - p, 3);
    if (mode === 'inOut') return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    return p;
  }

  function routePointAndBearing(coords, frac) {
    var f = clamp01(frac);
    var s = sliceRoute(coords, f);
    var fNext = Math.min(1, f + 0.015);
    var fPrev = Math.max(0, f - 0.015);
    var a = sliceRoute(coords, fPrev).head;
    var b = sliceRoute(coords, fNext).head;
    return { lngLat: s.head, prev: a, next: b, bearing: bearingDeg(a, b), coords: s.coords };
  }

  /**
   * 计算移动物件在屏幕空间中的朝向变换（纯函数）：
   * - 一切会动的内容头部必须朝向屏幕上的实际移动方向 (dx, dy)；
   * - isoFlip=true（2.5D 立面/轴测物件如轮船、列车、马队）：向左移动自动水平镜像，再按目标方向与自身默认头角
   *   (naturalAngle，默认 -28° 右上轴测) 倾斜到移动方向，保持直立不倒扣；
   * - isoFlip=false（纯俯视物件）：360° 精准对齐屏幕运动向量。
   */
  function actorHeadingTransform(dx, dy, opts) {
    opts = opts || {};
    var isoFlip = !!opts.isoFlip;
    var natDeg = isNum(opts.naturalAngle) ? opts.naturalAngle : (isoFlip ? -28 : 0);
    var rotOff = isNum(opts.rotateOffset) ? opts.rotateOffset : 0;
    var sway = isNum(opts.sway) ? opts.sway : 0;
    if (Math.hypot(dx, dy) < 1e-6) {
      return { flipX: false, rotateDeg: sway, css: 'rotate(' + sway.toFixed(1) + 'deg)' };
    }
    if (isoFlip) {
      var flipX = dx < -1e-4;
      var targetDeg = (Math.atan2(dy, Math.abs(dx)) * 180) / Math.PI; // [-90, +90]
      var minRot = isNum(opts.minRot) ? opts.minRot : -48;
      var maxRot = isNum(opts.maxRot) ? opts.maxRot : 68;
      var rawRot = targetDeg - natDeg + rotOff;
      var clamped = Math.max(minRot, Math.min(maxRot, rawRot)) + sway;
      return {
        flipX: flipX,
        rotateDeg: clamped,
        css: 'scaleX(' + (flipX ? -1 : 1) + ') rotate(' + clamped.toFixed(1) + 'deg)',
      };
    }
    var screenDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    var rot = screenDeg - natDeg + rotOff + sway;
    return { flipX: false, rotateDeg: rot, css: 'rotate(' + rot.toFixed(1) + 'deg)' };
  }

  function wrapDeg180(deg) {
    var d = ((deg + 180) % 360 + 360) % 360 - 180;
    return d === -180 ? 180 : d;
  }

  /**
   * 8 方向共享 PNG 朝向选择器（纯函数）：
   * - 按屏幕实际移动向量 (dx, dy) 选出与 screenAngleDeg 最接近的预渲染方向图
   * - 仅施加极小微调角 (<= 12° + sway)，不做 scaleX(-1) 翻转或 28° 强行扭转
   */
  function selectSpriteDirection(dx, dy, dirEntries, opts) {
    opts = opts || {};
    var sway = isNum(opts.sway) ? opts.sway : 0;
    if (!Array.isArray(dirEntries) || !dirEntries.length) return null;
    if (Math.hypot(dx, dy) < 1e-6) {
      var first = dirEntries[0];
      return {
        key: first.key,
        url: first.url,
        screenAngleDeg: first.screenAngleDeg,
        residualDeg: sway,
        css: 'rotate(' + sway.toFixed(1) + 'deg)',
      };
    }
    var targetDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    var best = dirEntries[0];
    var bestDiff = Math.abs(wrapDeg180(targetDeg - best.screenAngleDeg));
    for (var i = 1; i < dirEntries.length; i++) {
      var diff = Math.abs(wrapDeg180(targetDeg - dirEntries[i].screenAngleDeg));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = dirEntries[i];
      }
    }
    var maxResid = isNum(opts.maxResidualDeg) ? opts.maxResidualDeg : 12;
    var rawResid = wrapDeg180(targetDeg - best.screenAngleDeg);
    var resid = Math.max(-maxResid, Math.min(maxResid, rawResid)) + sway;
    return {
      key: best.key,
      url: best.url,
      screenAngleDeg: best.screenAngleDeg,
      residualDeg: resid,
      css: 'rotate(' + resid.toFixed(1) + 'deg)',
    };
  }

  function makeActorVisual(icon, size, color, customIcons, storyBase, iconMetaMap) {
    var sz = Math.max(24, size || 56);
    var PP = root.MapStagePaperPieces || null;
    if (PP && (icon === 'ed-ship-aerial' || icon === 'ed-ship-blue-aerial' || icon === 'ed-ship-red-aerial')) {
      var variant = icon === 'ed-ship-blue-aerial' ? 'blue' : (icon === 'ed-ship-red-aerial' ? 'red' : 'cargo');
      var card = PP.makeAerialShipCard(variant, 1);
      var imShip = document.createElement('img');
      imShip.src = card.canvas.toDataURL('image/png');
      imShip.style.width = Math.round(sz * 1.15) + 'px';
      imShip.style.height = 'auto';
      imShip.style.display = 'block';
      imShip.style.filter = 'drop-shadow(3px 6px 4px rgba(14,42,58,0.46))';
      return imShip;
    }
    var meta = (iconMetaMap && icon && iconMetaMap[icon]) || null;
    var customDef = (customIcons && icon && customIcons[icon]) || null;
    if (!customDef && !SPRITE_SVG[icon] && Object.hasOwn(BRIGHT_PNG_ICONS, icon) && SCRIPT_DIR) {
      customDef = new URL('assets/icons/' + icon + '.png', SCRIPT_DIR).href;
    }
    var imgUrl = (meta && meta.url)
      || (typeof customDef === 'string' && !/^\s*</.test(customDef) ? (storyBase ? new URL(customDef, storyBase).href : customDef) : null)
      || (customDef && typeof customDef === 'object' && typeof customDef.file === 'string' ? (storyBase ? new URL(customDef.file, storyBase).href : customDef.file) : null);
    if (imgUrl) {
      var im = document.createElement('img');
      im.src = imgUrl;
      im.style.width = sz + 'px';
      im.style.height = 'auto';
      im.style.display = 'block';
      im.style.objectFit = 'contain';
      var hasEmbShadow = !!(meta && meta.embeddedShadow) || (customDef && typeof customDef === 'object' && customDef.embeddedShadow === true) || /\/models\/sprites\//.test(imgUrl);
      if (hasEmbShadow) {
        im.style.filter = 'contrast(1.03) saturate(1.05)';
        im.dataset.embeddedShadow = 'true';
      } else {
        im.style.filter = 'contrast(1.08) saturate(1.12) drop-shadow(0 1px 0.8px rgba(24,16,10,0.58)) drop-shadow(2px 4px 2.5px rgba(10,24,36,0.48))';
      }
      return im;
    }
    if (SPRITE_SVG[icon]) {
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 64 64');
      svg.setAttribute('width', String(sz));
      svg.setAttribute('height', String(sz));
      svg.style.display = 'block';
      svg.style.color = color || '#1e4e79';
      svg.innerHTML = SPRITE_SVG[icon];
      return svg;
    }
    var fb = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    fb.setAttribute('viewBox', '0 0 64 64');
    fb.setAttribute('width', String(sz));
    fb.setAttribute('height', String(sz));
    fb.innerHTML = SPRITE_SVG['ed-freighter'];
    return fb;
  }

  function mountFx(mapEl, fx, lookCfg) {
    var nodes = [];
    var PP = root.MapStagePaperPieces || null;
    if (lookCfg && lookCfg.editorial && PP && typeof PP.getSheet === 'function') {
      var sheetEl = document.createElement('div');
      sheetEl.className = 'ms-fx-paper-sheet';
      sheetEl.style.backgroundImage = 'url(' + PP.getSheet().toDataURL('image/png') + ')';
      mapEl.appendChild(sheetEl);
      nodes.push(sheetEl);
    }
    if (!fx || typeof fx !== 'object') {
      return {
        render: function (t, cam, fade) {
          nodes.forEach(function (n) { n.style.visibility = fade < 0.05 ? 'hidden' : 'visible'; });
        },
      };
    }
    if (fx.graticule) {
      var g = document.createElement('div');
      g.className = 'ms-fx-graticule';
      if (typeof fx.graticule === 'object' && isNum(fx.graticule.opacity)) g.style.opacity = String(fx.graticule.opacity);
      mapEl.appendChild(g);
      nodes.push(g);
    }
    var cloudEl = null;
    if (fx.cloudShadows) {
      cloudEl = document.createElement('div');
      cloudEl.className = 'ms-fx-clouds';
      var cop = typeof fx.cloudShadows === 'object' && isNum(fx.cloudShadows.opacity) ? fx.cloudShadows.opacity : 0.72;
      cloudEl.style.opacity = String(cop);
      mapEl.appendChild(cloudEl);
      nodes.push(cloudEl);
    }
    if (fx.vignette) {
      var v = document.createElement('div');
      v.className = 'ms-fx-vignette';
      var vop = typeof fx.vignette === 'object' && isNum(fx.vignette.opacity) ? fx.vignette.opacity : 0.7;
      v.style.opacity = String(vop);
      mapEl.appendChild(v);
      nodes.push(v);
    }
    return {
      render: function (t, cam, fade) {
        if (cloudEl) {
          var spd = (fx.cloudShadows && isNum(fx.cloudShadows.speed)) ? fx.cloudShadows.speed : 4;
          var depth = (fx.cloudShadows && isNum(fx.cloudShadows.depth)) ? fx.cloudShadows.depth : 1.2;
          var dx = ((t * spd) % 120) - 60 + (cam && cam.center ? ((cam.center[0] * depth) % 40) : 0);
          var dy = (cam && cam.center ? ((cam.center[1] * depth) % 30) : 0);
          cloudEl.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
        }
        nodes.forEach(function (n) { n.style.visibility = fade < 0.05 ? 'hidden' : 'visible'; });
      },
    };
  }

  function mountSpotlights(mapEl, list, map, duration) {
    if (!Array.isArray(list) || !list.length) return { render: function () {} };
    var el = document.createElement('div');
    el.className = 'ms-fx-spotlight';
    mapEl.appendChild(el);
    return {
      render: function (t, fade) {
        if (fade < 0.05) { el.style.display = 'none'; return; }
        var active = null;
        for (var i = 0; i < list.length; i++) {
          var sp = list[i];
          if (sp && t >= sp.t0 && (t < sp.t1 || (t === duration && sp.t1 === duration))) { active = sp; break; }
        }
        if (!active) { el.style.display = 'none'; return; }
        var aIn = smoothstep((t - active.t0) / 0.45);
        var aOut = active.t1 < duration ? smoothstep((active.t1 - t) / 0.45) : 1;
        var a = aIn * aOut * fade;
        if (a <= 0.01) { el.style.display = 'none'; return; }
        var cx = 50, cy = 50;
        if (active.center && typeof map.project === 'function') {
          var pt = map.project(active.center);
          var w = mapEl.clientWidth || 1, h = mapEl.clientHeight || 1;
          cx = (pt.x / w) * 100;
          cy = (pt.y / h) * 100;
        }
        var rad = active.radiusPct || 38;
        var dimOp = ((active.dim && isNum(active.dim.opacity)) ? active.dim.opacity : 0.34) * a;
        var haloOp = ((active.halo && isNum(active.halo.opacity)) ? active.halo.opacity : 0.16) * a;
        el.style.display = 'block';
        el.style.background =
          'radial-gradient(circle ' + rad + '% at ' + cx.toFixed(1) + '% ' + cy.toFixed(1) + '%,' +
          'rgba(255,226,138,' + haloOp.toFixed(3) + ') 0%,' +
          'rgba(18,32,48,0) 58%,' +
          'rgba(14,24,36,' + dimOp.toFixed(3) + ') 100%)';
      },
    };
  }

  function mountActors(map, list, routeMap, duration, mapEl, customIcons, storyBase, iconMetaMap) {
    if (!Array.isArray(list) || !list.length) return { render: function () {} };
    var mounts = [];
    list.forEach(function (a, ai) {
      if (!a) return;
      var coords = a.coords ? unwrapPath(a.coords) : (a.route && routeMap[a.route] ? routeMap[a.route].coords : null);
      if (!coords || coords.length < 2) return;
      var motion = a.motion || {};
      var mode = motion.mode || 'glide';
      var count = mode === 'queue' ? Math.max(1, motion.count || 6) : 1;
      var iconKey = a.icon || 'ed-freighter';
      var iconMeta = (iconMetaMap && iconMetaMap[iconKey]) || null;
      var dirEntries = (iconMeta && Array.isArray(iconMeta.dirEntries) && iconMeta.dirEntries.length >= 2) ? iconMeta.dirEntries : null;
      var units = [];
      for (var ui = 0; ui < count; ui++) {
        var wrap = document.createElement('div');
        wrap.className = 'ms-actor';
        var body = document.createElement('div');
        body.className = 'ms-actor-body';
        var visEl = makeActorVisual(iconKey, a.size || 56, a.color, customIcons, storyBase, iconMetaMap);
        body.appendChild(visEl);
        wrap.appendChild(body);
        var badgeEl = null;
        if (ui === 0 && a.badge && a.badge.text) {
          badgeEl = document.createElement('div');
          badgeEl.className = 'ms-actor-badge';
          if (a.badge.tone) badgeEl.setAttribute('data-tone', a.badge.tone);
          badgeEl.textContent = a.badge.text;
          wrap.appendChild(badgeEl);
        }
        mapEl.appendChild(wrap);
        units.push({ wrap: wrap, body: body, img: visEl && visEl.tagName === 'IMG' ? visEl : null, dirEntries: dirEntries, lastDirKey: '', badgeEl: badgeEl });
      }
      var wakeId = null;
      if (a.wake && mode !== 'queue') {
        wakeId = 'ms-actor-wake-' + (a.id || ai);
        map.addSource(wakeId, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: wakeId + '-glow', type: 'line', source: wakeId,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': a.wake.color || '#38bdf8',
            'line-width': (a.wake.width || 5) * 2.2,
            'line-blur': 6,
            'line-opacity': 0.42,
          },
        });
        map.addLayer({
          id: wakeId, type: 'line', source: wakeId,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': a.wake.color || '#7dd3fc',
            'line-width': a.wake.width || 4,
            'line-opacity': 0.92,
          },
        });
      }
      mounts.push({ a: a, route: a.route && routeMap[a.route] && routeMap[a.route].route, coords: coords, motion: motion, mode: mode, units: units, wakeId: wakeId });
    });

    function sliceSub(coords, f0, f1) {
      var n = 20;
      var pts = [];
      for (var i = 0; i <= n; i++) {
        var f = f0 + (f1 - f0) * (i / n);
        pts.push(sliceRoute(coords, clamp01(f)).head);
      }
      return pts;
    }

    return {
      render: function (t, fade) {
        var mw = mapEl.clientWidth || 1080;
        var scA = Math.max(0.45, Math.min(1.5, mw / 1080));
        mounts.forEach(function (m) {
          var a = m.a;
          var on = fade > 0.05 && t >= a.t0 && (t < a.t1 || (t === duration && a.t1 === duration));
          if (!on) {
            m.units.forEach(function (u) { u.wrap.style.display = 'none'; });
            if (m.wakeId && map.getSource(m.wakeId)) map.getSource(m.wakeId).setData({ type: 'FeatureCollection', features: [] });
            return;
          }
          var opIn = smoothstep((t - a.t0) / 0.25);
          var opOut = a.t1 < duration ? smoothstep((a.t1 - t) / 0.25) : 1;
          var alpha = opIn * opOut * fade;
          if (m.mode === 'queue') {
            m.units.forEach(function (u, idx) {
              var state = actorAt(a, m.route, t, idx);
              if (!state.visible) { u.wrap.style.display = 'none'; return; }
              var frac = state.frac;
              var rb = routePointAndBearing(m.coords, frac);
              var pt = projectNearest(map,rb.lngLat);
              var pPrev = projectNearest(map,rb.prev);
              var pNext = projectNearest(map,rb.next);
              var previous = actorAt(a, m.route, t, idx ? idx - 1 : 1);
              var neighbor = projectNearest(map,sliceRoute(m.coords, previous.frac).head);
              var gapPx = Math.hypot(pt.x - neighbor.x, pt.y - neighbor.y);
              var unitScale = m.units.length > 1 && previous.visible
                ? Math.max(scA * 0.42, Math.min(scA, gapPx / (a.size || 56))) : scA;
              var sway = (a.rock || 0) * state.speed * Math.sin(t * 2.8 + idx * 1.3);
              u.wrap.style.display = 'block';
              u.wrap.style.opacity = alpha.toFixed(3);
              u.wrap.style.left = pt.x.toFixed(1) + 'px';
              u.wrap.style.top = pt.y.toFixed(1) + 'px';
              u.wrap.style.transform = 'translate(-50%,-50%) scale(' + unitScale.toFixed(4) + ')';
              if (a.heading === false && !a.isoFlip) {
                u.body.style.transform = 'rotate(' + ((isNum(a.rotateOffset) ? a.rotateOffset : 0) + sway).toFixed(1) + 'deg)';
              } else if (u.dirEntries && u.img) {
                var selQ = selectSpriteDirection((pNext.x - pPrev.x) * state.direction, (pNext.y - pPrev.y) * state.direction, u.dirEntries, { sway: sway * 0.45 });
                if (selQ) {
                  if (u.lastDirKey !== selQ.key) { u.img.src = selQ.url; u.lastDirKey = selQ.key; u.img.dataset.dirKey = selQ.key; }
                  u.body.style.transform = selQ.css;
                }
              } else {
                u.body.style.transform = actorHeadingTransform((pNext.x - pPrev.x) * state.direction, (pNext.y - pPrev.y) * state.direction, {
                  isoFlip: !!a.isoFlip,
                  naturalAngle: a.naturalAngle,
                  rotateOffset: a.rotateOffset,
                  sway: a.isoFlip ? sway * 0.45 : sway,
                }).css;
              }
            });
          } else {
            var state = actorAt(a, m.route, t, 0);
            var frac1 = state.frac;
            var rb1 = routePointAndBearing(m.coords, frac1);
            var pt1 = projectNearest(map,rb1.lngLat);
            var pPrev1 = projectNearest(map,rb1.prev);
            var pNext1 = projectNearest(map,rb1.next);
            var rock = isNum(a.rock) ? Math.sin(t * 4.2) * a.rock * state.speed : 0;
            var u0 = m.units[0];
            u0.wrap.style.display = 'block';
            u0.wrap.style.opacity = alpha.toFixed(3);
            u0.wrap.style.left = pt1.x.toFixed(1) + 'px';
            u0.wrap.style.top = pt1.y.toFixed(1) + 'px';
            u0.wrap.style.transform = 'translate(-50%,-50%) scale(' + scA.toFixed(4) + ')';
            if (a.heading === false && !a.isoFlip) {
              u0.body.style.transform = 'rotate(' + ((isNum(a.rotateOffset) ? a.rotateOffset : 0) + rock).toFixed(1) + 'deg)';
            } else if (u0.dirEntries && u0.img) {
              var sel1 = selectSpriteDirection((pNext1.x - pPrev1.x) * state.direction, (pNext1.y - pPrev1.y) * state.direction, u0.dirEntries, { sway: rock * 0.45 });
              if (sel1) {
                if (u0.lastDirKey !== sel1.key) { u0.img.src = sel1.url; u0.lastDirKey = sel1.key; u0.img.dataset.dirKey = sel1.key; }
                u0.body.style.transform = sel1.css;
              }
            } else {
              u0.body.style.transform = actorHeadingTransform((pNext1.x - pPrev1.x) * state.direction, (pNext1.y - pPrev1.y) * state.direction, {
                isoFlip: !!a.isoFlip,
                naturalAngle: a.naturalAngle,
                rotateOffset: a.rotateOffset,
                sway: a.isoFlip ? rock * 0.45 : rock,
              }).css;
            }
            if (u0.badgeEl) {
              var showB = !(a.badge && isNum(a.badge.at)) || t >= a.badge.at;
              u0.badgeEl.style.display = showB ? 'block' : 'none';
              if (showB) {
                var padEdge = 68 * scA;
                if (pt1.x > mw - padEdge) u0.badgeEl.style.transform = 'translateX(-88%)';
                else if (pt1.x < padEdge) u0.badgeEl.style.transform = 'translateX(-12%)';
                else u0.badgeEl.style.transform = 'translateX(-50%)';
              }
            }
            if (m.wakeId && map.getSource(m.wakeId)) {
              var lenPct = isNum(a.wake.lenPct) ? a.wake.lenPct : 0.22;
              var origin = isNum(m.motion.fromFrac) ? m.motion.fromFrac : 0;
              var f0 = frac1 - state.direction * Math.min(Math.abs(frac1 - origin), lenPct * state.speed * alpha);
              if (Math.abs(frac1 - f0) < 0.001) {
                map.getSource(m.wakeId).setData({ type: 'FeatureCollection', features: [] });
              } else {
                map.getSource(m.wakeId).setData({
                  type: 'Feature',
                  geometry: { type: 'LineString', coordinates: sliceSub(m.coords, f0, frac1) },
                });
              }
            }
          }
        });
      },
    };
  }

  function mountFlows(map, list, routeMap, duration) {
    if (!Array.isArray(list) || !list.length) return { render: function () {} };
    var mounts = [];
    list.forEach(function (fl, idx) {
      if (!fl) return;
      var refRoute = (fl.route && routeMap[fl.route]) ? routeMap[fl.route] : null;
      var coords = fl.coords ? unwrapPath(fl.coords) : (refRoute ? refRoute.coords : null);
      if (!coords || coords.length < 2) return;
      var sid = 'ms-flow-' + (fl.id || idx);
      var lineId = sid + '-line';
      var baseColor = fl.color || '#ffd447';
      var coreColor = fl.coreColor || baseColor;
      var streakW = Math.max(1.8, Math.min(4.2, (isNum(fl.width) ? fl.width : (isNum(fl.headSize) ? fl.headSize * 0.55 : 3.0))));
      map.addSource(lineId, { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } } });
      map.addLayer({
        id: lineId + '-glow', type: 'line', source: lineId,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': baseColor, 'line-width': streakW * 2.8, 'line-blur': 6, 'line-opacity': 0.18 },
      });
      map.addLayer({
        id: lineId, type: 'line', source: lineId,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': baseColor, 'line-width': Math.max(1.4, streakW * 0.65), 'line-opacity': 0.24 },
      });
      // 用细长渐隐流光线段替代圆形粒子（零白圆圈，支持 tailPx/tailFrac 并自动跟随关联路线 draw 进度裁切）
      map.addSource(sid, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: sid + '-glow', type: 'line', source: sid,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': baseColor,
          'line-width': ['*', ['get', 'w'], 2.4],
          'line-blur': 4,
          'line-opacity': ['*', ['get', 'op'], 0.34],
        },
      });
      map.addLayer({
        id: sid, type: 'line', source: sid,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': coreColor,
          'line-width': ['get', 'w'],
          'line-opacity': ['get', 'op'],
        },
      });
      mounts.push({ fl: fl, refRoute: refRoute && refRoute.route, coords: coords, sid: sid, lineId: lineId, streakW: streakW, vis: false, lastMax: -1 });
    });
    var emptyFC = { type: 'FeatureCollection', features: [] };
    return {
      render: function (t, fade) {
        mounts.forEach(function (m) {
          var fl = m.fl;
          var clock = trafficAt(m.refRoute, fl.t0, t);
          var on = clock.rate > 0 && fade > 0.05 && t >= fl.t0 && (t < fl.t1 || (t === duration && fl.t1 === duration));
          if (on !== m.vis) {
            m.vis = on;
            var v = on ? 'visible' : 'none';
            [m.lineId + '-glow', m.lineId, m.sid + '-glow', m.sid].forEach(function (id) {
              if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
            });
          }
          if (!on) return;
          // 若关联了可见 route 且处于 draw 绘制阶段，自动裁切流光与底线至当前已画进度，避免冲到空白海面
          var maxFrac = 1.0;
          if (m.refRoute && m.refRoute.opacity !== 0 && m.refRoute.color !== 'transparent' &&
              Array.isArray(m.refRoute.draw) && isNum(m.refRoute.draw[0]) && isNum(m.refRoute.draw[1]) &&
              m.refRoute.draw[1] > m.refRoute.draw[0]) {
            maxFrac = clamp01((t - m.refRoute.draw[0]) / (m.refRoute.draw[1] - m.refRoute.draw[0]));
          }
          if (Math.abs(maxFrac - m.lastMax) > 0.004) {
            m.lastMax = maxFrac;
            var baseCoords = maxFrac >= 0.999 ? m.coords : (maxFrac > 0.02 ? sliceRoute(m.coords, maxFrac).line : []);
            var lineSrc = map.getSource(m.lineId);
            if (lineSrc) {
              lineSrc.setData(baseCoords.length >= 2
                ? { type: 'Feature', geometry: { type: 'LineString', coordinates: baseCoords } }
                : emptyFC);
            }
          }
          if (maxFrac < 0.05) {
            map.getSource(m.sid).setData(emptyFC);
            return;
          }
          var count = Math.max(1, Math.min(10, Math.round(fl.count || 6)));
          var period = Math.max(0.4, fl.period || 2.2);
          var tailFrac = isNum(fl.tailFrac)
            ? Math.max(0.02, Math.min(0.22, fl.tailFrac))
            : Math.max(0.035, Math.min(0.14, (fl.tailPx || 36) / 520));
          var feats = [];
          var bands = [
            [0.00, 0.45, 0.18, 0.58],
            [0.45, 0.80, 0.52, 0.84],
            [0.80, 1.00, 0.88, 1.00],
          ];
          for (var i = 0; i < count; i++) {
            var ph = ((clock.elapsed / period) + (i / count)) % 1;
            if (ph < 0) ph += 1;
            var head = ph * (1 + tailFrac);
            var tail = head - tailFrac;
            var segA = Math.max(0, tail);
            var segB = Math.min(maxFrac, head);
            if (segB - segA < 0.008) continue;
            var span = segB - segA;
            for (var bi = 0; bi < bands.length; bi++) {
              var b = bands[bi];
              var f0 = segA + span * b[0];
              var f1 = segA + span * b[1];
              var sub = sliceRouteSpan(m.coords, f0, f1);
              if (sub.length >= 2) {
                feats.push({
                  type: 'Feature',
                  properties: { op: +(b[2] * fade * clock.rate).toFixed(3), w: +(m.streakW * b[3]).toFixed(2) },
                  geometry: { type: 'LineString', coordinates: sub },
                });
              }
            }
          }
          map.getSource(m.sid).setData({ type: 'FeatureCollection', features: feats });
        });
      },
    };
  }

  function mountTerritoryFx(map, list, duration) {
    if (!Array.isArray(list) || !list.length) return { render: function () {} };
    var mounts = [];
    list.forEach(function (fx, idx) {
      if (!fx || !Array.isArray(fx.coords) || fx.coords.length < 2) return;
      var sid = 'ms-tfx-' + (fx.id || idx);
      map.addSource(sid, { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: fx.coords } } });
      map.addLayer({
        id: sid + '-glow', type: 'line', source: sid,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': fx.pulseColor || '#ffd447', 'line-width': 13, 'line-blur': 7, 'line-opacity': 0.72 },
      });
      map.addLayer({
        id: sid + '-core', type: 'line', source: sid,
        layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fffbe6', 'line-width': 3.5, 'line-opacity': 0.98 },
      });
      mounts.push({ fx: fx, sid: sid, vis: false });
    });
    return {
      render: function (t, fade) {
        mounts.forEach(function (m) {
          var fx = m.fx;
          var on = fade > 0.05 && t >= fx.t0 && (t < fx.t1 || (t === duration && fx.t1 === duration));
          if (on !== m.vis) {
            m.vis = on;
            var v = on ? 'visible' : 'none';
            [m.sid + '-glow', m.sid + '-core'].forEach(function (id) {
              if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
            });
          }
          if (!on) return;
          var pulse = 0.65 + 0.35 * Math.sin((t - fx.t0) * 6.0);
          if (map.getLayer(m.sid + '-glow')) map.setPaintProperty(m.sid + '-glow', 'line-opacity', Number((0.72 * pulse * fade).toFixed(3)));
        });
      },
    };
  }

  function interpKeyframes(kfs, t) {
    if (!Array.isArray(kfs) || !kfs.length) return 1;
    if (t <= kfs[0][0]) return kfs[0][1];
    for (var i = 1; i < kfs.length; i++) {
      if (t <= kfs[i][0]) {
        var a = kfs[i - 1], b = kfs[i];
        var p = smoothstep((t - a[0]) / Math.max(0.001, b[0] - a[0]));
        return a[1] + (b[1] - a[1]) * p;
      }
    }
    return kfs[kfs.length - 1][1];
  }

  // Shared by live notes and the inset / dock occupancy probes.
  function nearNote(pt,w,h,sc,nw,nh,occupied) {
    var gap=42*sc, best, score=Infinity;
    [[gap,gap],[-gap-nw,gap],[gap,-gap-nh],[-gap-nw,-gap-nh],
      [-nw/2,2*gap],[-nw/2,-nh-2*gap]].forEach(function(d,i){
      var x=Math.max(16*sc,Math.min(w-nw-16*sc,pt.x+d[0]));
      var y=Math.max(94*sc,Math.min(h-nh-108*sc,pt.y+d[1]));
      var cost=Math.hypot(x-pt.x-d[0],y-pt.y-d[1])+i*sc;
      if(pt.x>x-20*sc&&pt.x<x+nw+20*sc&&pt.y>y-20*sc&&pt.y<y+nh+20*sc) cost+=w+h;
      (occupied||[]).forEach(function(b){
        if(x<b.x+b.w+8*sc&&x+nw>b.x-8*sc&&y<b.y+b.h+8*sc&&y+nh>b.y-8*sc)cost+=2*(w+h);
      });
      if(cost<score){score=cost;best={x:x,y:y,w:nw,h:nh};}
    });
    return best;
  }

  function mountGeoNotes(mapEl, list, map, duration) {
    if (!Array.isArray(list) || !list.length) return { render: function () {} };
    var layer = document.createElement('div');
    layer.className = 'ms-geonotes-layer';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ms-geonotes-svg');
    layer.appendChild(svg);
    mapEl.appendChild(layer);

    var mounts = list.map(function (gn) {
      var box = document.createElement('div');
      box.className = 'ms-gn-box';
      var line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', 'rgba(255,253,246,0.92)');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      line.style.display = 'none';
      var halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      halo.setAttribute('r', '11');
      halo.setAttribute('fill', 'rgba(255,255,255,0.34)');
      halo.style.display = 'none';
      var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '5.2');
      dot.setAttribute('fill', '#ffffff');
      dot.style.display = 'none';
      svg.appendChild(line);
      svg.appendChild(halo);
      svg.appendChild(dot);

      var refs = {};
      if (gn.type === 'gauge') {
        box.classList.add('ms-gn-gauge');
        var head = document.createElement('div');
        head.className = 'ms-gn-gauge-head';
        var kicker = document.createElement('div');
        kicker.className = 'ms-gn-gauge-kicker';
        kicker.textContent = gn.kicker || '';
        var num = document.createElement('div');
        num.className = 'ms-gn-gauge-num';
        head.appendChild(kicker);
        head.appendChild(num);
        box.appendChild(head);

        var row = document.createElement('div');
        row.className = 'ms-gn-gauge-row';
        var tube = document.createElement('div');
        tube.className = 'ms-gn-tube';
        var fill = document.createElement('div');
        fill.className = 'ms-gn-fill';
        var ticks = document.createElement('div');
        ticks.className = 'ms-gn-ticks';
        var thresh = document.createElement('div');
        thresh.className = 'ms-gn-thresh';
        tube.appendChild(fill);
        tube.appendChild(ticks);
        tube.appendChild(thresh);

        var marks = document.createElement('div');
        marks.className = 'ms-gn-marks';
        var mThresh = document.createElement('div');
        mThresh.className = 'ms-gn-mark-thresh';
        var mCur = document.createElement('div');
        mCur.className = 'ms-gn-mark-cur';
        marks.appendChild(mThresh);
        marks.appendChild(mCur);

        row.appendChild(tube);
        row.appendChild(marks);
        box.appendChild(row);
        refs = { num: num, fill: fill, thresh: thresh, mThresh: mThresh, mCur: mCur };
      } else if (gn.type === 'tag') {
        box.classList.add('ms-gn-tag');
        box.textContent = gn.text || gn.value || '';
      } else {
        box.classList.add('ms-gn-stat');
        if (gn.kicker) {
          var sk = document.createElement('div');
          sk.className = 'ms-gn-stat-kicker';
          sk.textContent = gn.kicker;
          box.appendChild(sk);
        }
        var sv = document.createElement('div');
        sv.className = 'ms-gn-stat-val';
        if (gn.tone) sv.setAttribute('data-tone', gn.tone);
        sv.innerHTML = String(gn.value || '') + (gn.unit ? ('<span class="ms-gn-stat-unit">' + gn.unit + '</span>') : '');
        box.appendChild(sv);
        if (gn.sub) {
          var ss = document.createElement('div');
          ss.className = 'ms-gn-stat-sub';
          ss.textContent = gn.sub;
          box.appendChild(ss);
        }
      }
      layer.appendChild(box);
      return { gn: gn, box: box, line: line, halo: halo, dot: dot, refs: refs };
    });

    return {
      render: function (t, fade) {
        var w = mapEl.clientWidth || 1080;
        var h = mapEl.clientHeight || 1190;
        var sc = Math.max(0.45, Math.min(1.5, w / 1080));
        var placed=[];
        mounts.forEach(function (m) {
          var gn = m.gn;
          var on = fade > 0.05 && t >= gn.t0 && (t < gn.t1 || (t === duration && gn.t1 === duration));
          if (!on) {
            m.box.style.display = 'none';
            m.line.style.display = 'none';
            m.halo.style.display = 'none';
            m.dot.style.display = 'none';
            return;
          }
          var aIn = smoothstep((t - gn.t0) / 0.30);
          var aOut = gn.t1 < duration ? smoothstep((gn.t1 - t) / 0.25) : 1;
          var alpha = aIn * aOut * fade;
          var pt = gn.anchor && typeof map.project === 'function' ? map.project(gn.anchor) : { x: w * 0.5, y: h * 0.5 };
          var off = Array.isArray(gn.offset) ? gn.offset : [120, -90];
          var bx = Math.max(24 * sc, Math.min(w - 220 * sc, pt.x + off[0] * sc));
          var by = Math.max(88 * sc, Math.min(h - 210 * sc, pt.y + off[1] * sc));
          m.box.style.display = gn.type === 'gauge' ? 'flex' : 'block';
          m.box.style.opacity = alpha.toFixed(3);
          var noteWidth = m.box.offsetWidth * sc;
          var noteHeight = m.box.offsetHeight * sc;
          bx = Math.max(16 * sc, Math.min(w - noteWidth - 16 * sc, bx));
          by = Math.max(90 * sc, Math.min(h - noteHeight - 65 * sc, by));
          if(gn.near) {
            var close=nearNote(pt,w,h,sc,noteWidth,noteHeight,placed);
            bx=close.x; by=close.y;
          }
          placed.push({x:bx,y:by,w:noteWidth,h:noteHeight});
          m.box.style.left = bx.toFixed(1) + 'px';
          m.box.style.top = by.toFixed(1) + 'px';
          m.box.style.transformOrigin = 'top left';
          m.box.style.transform = 'scale(' + sc.toFixed(4) + ')';

          if (gn.leader !== false) {
            var targetX = Math.max(bx, Math.min(bx + noteWidth, pt.x));
            var targetY = Math.max(by, Math.min(by + noteHeight, pt.y));
            var midX = lerp(targetX, pt.x, 0.22);
            m.line.setAttribute('points', pt.x.toFixed(1) + ',' + pt.y.toFixed(1) + ' ' + midX.toFixed(1) + ',' + targetY.toFixed(1) + ' ' + targetX.toFixed(1) + ',' + targetY.toFixed(1));
            m.line.setAttribute('stroke-width', (2 * sc).toFixed(2));
            m.line.style.display = 'block';
            m.line.style.opacity = alpha.toFixed(3);
            var pr = 10 * sc;
            m.halo.setAttribute('cx', pt.x.toFixed(1));
            m.halo.setAttribute('cy', pt.y.toFixed(1));
            m.halo.setAttribute('r', pr.toFixed(1));
            m.halo.style.display = 'block';
            m.halo.style.opacity = alpha.toFixed(3);
            m.dot.setAttribute('cx', pt.x.toFixed(1));
            m.dot.setAttribute('cy', pt.y.toFixed(1));
            m.dot.setAttribute('r', (5.2 * sc).toFixed(2));
            m.dot.style.display = 'block';
            m.dot.style.opacity = alpha.toFixed(3);
          }

          if (gn.type === 'gauge') {
            var pVal = interpKeyframes(gn.keyframes, t);
            var fromV = isNum(gn.from) ? gn.from : 26.8;
            var toV = isNum(gn.to) ? gn.to : 23.9;
            var curV = fromV + (toV - fromV) * pVal;
            var minV = isNum(gn.min) ? gn.min : Math.min(fromV, toV) - 3.2;
            var maxV = isNum(gn.max) ? gn.max : Math.max(fromV, toV) + 1.8;
            var unitStr = gn.unit || 'm';
            var pct = clamp01((curV - minV) / Math.max(0.01, maxV - minV));
            m.refs.num.textContent = curV.toFixed(1) + unitStr + (toV < fromV ? ' ↓' : '');
            m.refs.fill.style.height = (pct * 100).toFixed(1) + '%';
            m.refs.mCur.textContent = curV.toFixed(1) + unitStr;
            m.refs.mCur.style.top = ((1 - pct) * 100).toFixed(1) + '%';
            if (isNum(gn.threshold)) {
              var tPct = clamp01((gn.threshold - minV) / Math.max(0.01, maxV - minV));
              m.refs.thresh.style.top = ((1 - tPct) * 100).toFixed(1) + '%';
              m.refs.mThresh.textContent = gn.threshold.toFixed(1) + unitStr;
              m.refs.mThresh.style.top = ((1 - tPct) * 100).toFixed(1) + '%';
            }
          }
        });
      },
    };
  }

  function mountLabel(map, site) {
    var el = document.createElement('div');
    el.className = 'ms-label';
    el.setAttribute('data-state', 'normal');
    el.setAttribute('data-tier', site.tier || 'medium');
    if (site.style) el.setAttribute('data-style', site.style);
    if (site.approx || site.confidence === 'C') el.setAttribute('data-approx', '');
    var side = (site.label && site.label.side) || 'right';
    if (side === 'left' || side === 'top' || side === 'bottom') el.setAttribute('data-side', side);
    var i = document.createElement('i');
    var b = document.createElement('b');
    b.textContent = site.name;
    el.appendChild(i);
    el.appendChild(b);
    var isCenter = site.tier === 'geo' || site.tier === 'region';
    var anchor = isCenter ? 'center'
      : (side === 'left' ? 'right'
        : (side === 'top' ? 'bottom'
          : (side === 'bottom' ? 'top' : 'left')));
    var offset = isCenter ? [0, 0]
      : (side === 'left' ? [5, 0]
        : (side === 'top' ? [0, -8]
          : (side === 'bottom' ? [0, 8] : [-5, 0])));
    var marker = new root.maplibregl.Marker({
      element: el,
      anchor: anchor,
      offset: offset,
    }).setLngLat(site.lngLat).addTo(map);
    return { id: site.id, el: el, textEl: b, marker: marker };
  }

  function mountCard(layer, card) {
    var el = document.createElement('div');
    el.className = 'ms-card';
    el.setAttribute('data-kind', card.kind);
    var draw = null;
    var ready = null;
    var span = card.t1 - card.t0;
    function div(cls, text) { var d = document.createElement('div'); d.className = cls; if (text != null) d.textContent = text; return d; }

    var b = document.createElement('b');
    if (card.kind === 'photo') {
      // 照片：相框 + 资料照角标；图没加载完 seek 不放行（见 ready）
      el.appendChild(div('ms-tag', '资料照'));
      var img = document.createElement('img');
      img.alt = card.text;
      ready = new Promise(function (res) { img.onload = img.onerror = function () { res(); }; });
      img.src = card.src;
      el.appendChild(img);
      b.textContent = card.text;
      el.appendChild(b);
    } else if (card.kind === 'telegram') {
      // 电报：报头条 + 电文，按 t 逐字出现（前 60% 时长，之后整段定格）
      el.appendChild(div('ms-head-bar', '电报'));
      var full = String(card.text);
      var shown = document.createTextNode('');
      var rest = document.createElement('i');
      rest.textContent = full;
      b.appendChild(shown);
      b.appendChild(rest);
      el.appendChild(b);
      draw = function (t) {
        var n = Math.ceil(full.length * Math.max(0, Math.min(1, (t - card.t0) / (span * 0.6))));
        shown.nodeValue = full.slice(0, n);
        rest.textContent = full.slice(n);
      };
    } else if (card.kind === 'doc') {
      // 文献：红头标题 + 正文行 + 落款 + 印章
      b.textContent = card.text;
      el.appendChild(b);
      (card.lines || []).forEach(function (ln) { el.appendChild(div('ms-doc-line', ln)); });
      el.appendChild(div('ms-seal', card.seal || '印'));
    } else if (card.kind === 'table') {
      // 速查表：表头常亮，格子按 t 逐格点亮（前 70% 时长），之后整表定格
      b.textContent = card.text;
      el.appendChild(b);
      var tbl = document.createElement('table');
      tbl.className = 'ms-tbl';
      var cells = [];
      if (card.header) {
        var hr = document.createElement('tr');
        card.header.forEach(function (h) { var th = document.createElement('th'); th.textContent = h; hr.appendChild(th); });
        tbl.appendChild(hr);
      }
      card.rows.forEach(function (row) {
        var tr = document.createElement('tr');
        row.forEach(function (c) { var td = document.createElement('td'); td.textContent = c; td.setAttribute('data-lit', '0'); tr.appendChild(td); cells.push(td); });
        tbl.appendChild(tr);
      });
      el.appendChild(tbl);
      draw = function (t) {
        cells.forEach(function (td, k) {
          td.setAttribute('data-lit', t >= card.t0 + span * 0.7 * (k + 1) / cells.length ? '1' : '0');
        });
      };
    } else {
      b.textContent = card.text;
      el.appendChild(b);
    }
    if (card.sub) {
      var s = document.createElement('small');
      s.textContent = card.sub;
      el.appendChild(s);
    }
    layer.appendChild(el);
    return { t0: card.t0, t1: card.t1, el: el, draw: draw, ready: ready };
  }

  function waitSource(map, id, timeoutMs) {
    if (!map.getSource(id) || map.isSourceLoaded(id)) return Promise.resolve();
    return new Promise(function (resolve) {
      var timer = setTimeout(done, timeoutMs);
      function on() { if (map.isSourceLoaded(id)) done(); }
      function done() { clearTimeout(timer); map.off('sourcedata', on); resolve(); }
      map.on('sourcedata', on);
    });
  }

  /**
   * 挂载。返回 Promise<stage>；story 不合格时 reject（error.errors 是问题清单），不会渲染。
   * opts: { preset, story, expose = true, verifyCompliance = true, assetBase, interactive = false, preserve = false,
   *         nightLights（夜光数据源，写法同 map-tiles.config 的 nightLights；false = 不画夜光图） }
   */
  function mount(el, opts) {
    opts = opts || {};
    var base = opts.assetBase || SCRIPT_DIR || (typeof location !== 'undefined' ? location.href : 'http://localhost/');
    var storyBase = opts.storyBase || (typeof location !== 'undefined' ? location.href : base);
    var needTV = wantsBasemap(opts.preset, opts.story);
    var regionsList = (opts.story && opts.story.regions) || [];
    var needRegionBuiltins = regionsList.some(function (r) { return !!(r && (r.builtin || r.builtins)); });
    var geoUrls = [];
    regionsList.forEach(function (r) {
      if (r && r.geojson && geoUrls.indexOf(r.geojson) < 0) geoUrls.push(r.geojson);
    });
    var fetchedGeo = {};
    var loadedIconImgs = {};
    var loadedIconMeta = {};
    var nightCredit = '';
    return Promise.resolve().then(function () {
      var tasks = [];
      if (needTV && !root.AntiqueTunerVector) tasks.push(loadScript(new URL('assets/tuner-vector.js', base).href));
      if (needRegionBuiltins && !root.REGION_ISOLATE_DATA) tasks.push(loadScript(new URL('assets/region-isolate-data.js', base).href));
      geoUrls.forEach(function (u) {
        tasks.push(fetch(new URL(u, storyBase).href).then(function (res) {
          if (!res.ok) throw new Error('region geojson 加载失败（' + res.status + '）：' + u);
          return res.json();
        }).then(function (json) { fetchedGeo[u] = json; }));
      });
      var iconDefs = (opts.story && opts.story.icons && typeof opts.story.icons === 'object') ? opts.story.icons : null;
      if (iconDefs && typeof root.Image === 'function') {
        var manifestUrls = {};
        if (opts.story && opts.story.spriteManifest) {
          var smu = new URL(opts.story.spriteManifest, storyBase).href;
          manifestUrls[smu] = true;
        }
        Object.keys(iconDefs).forEach(function (k) {
          var v = iconDefs[k];
          if (typeof v === 'string' && /\/models\/sprites\/[^/]+\.png$/i.test(v)) {
            manifestUrls[new URL('index.json', new URL(v, storyBase)).href] = true;
          } else if (v && typeof v === 'object' && v.spriteSet) {
            var mUrl = v.manifest ? new URL(v.manifest, storyBase).href : new URL('/assets/models/sprites/index.json', storyBase).href;
            manifestUrls[mUrl] = true;
          }
        });
        var fetchedManifests = {};
        var manifestKeys = Object.keys(manifestUrls);
        var loadManifestsPromise = Promise.all(manifestKeys.map(function (mu) {
          return fetch(mu).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
            if (j && j.sprites) fetchedManifests[mu] = j;
          }).catch(function () {});
        }));
        var DEFAULT_DIR_SCREEN_ANGLES = { d000: 0, d045: -26.57, d090: -90, d135: -153.43, d180: 180, d225: 153.43, d270: 90, d315: 26.57 };
        tasks.push(loadManifestsPromise.then(function () {
          var imgTasks = [];
          function preloadUrl(u, onDone) {
            imgTasks.push(new Promise(function (resolve) {
              var im = new root.Image();
              im.crossOrigin = 'anonymous';
              im.onload = function () { if (onDone) onDone(im); resolve(); };
              im.onerror = function () { resolve(); };
              im.src = u;
            }));
          }
          Object.keys(iconDefs).forEach(function (k) {
            var v = iconDefs[k];
            if (typeof v === 'string' && /^\s*</.test(v)) return;
            var mainUrl = null;
            var embeddedShadow = false;
            var dirMap = null;
            var dirAngles = null;
            var dirBase = storyBase;
            var naturalAngle = null;

            if (typeof v === 'string') {
              mainUrl = new URL(v, storyBase).href;
              embeddedShadow = /\/models\/sprites\//.test(mainUrl);
              var mMatch = mainUrl.match(/^(.*\/models\/sprites\/)([^/]+)\.png$/i);
              if (mMatch) {
                var mfUrl = mMatch[1] + 'index.json';
                var mf = fetchedManifests[mfUrl];
                var baseId = mMatch[2];
                // 仅当引用默认主图 (<id>.png) 时自动水合 8 方向；若手动点名 <id>-d000.png 则尊重固定方向
                if (mf && mf.sprites && mf.sprites[baseId]) {
                  var ent = mf.sprites[baseId];
                  embeddedShadow = ent.embeddedShadow !== false;
                  if (isNum(ent.naturalAngleDeg)) naturalAngle = ent.naturalAngleDeg;
                  if (ent.directions) {
                    dirMap = ent.directions;
                    dirAngles = ent.directionAngles || DEFAULT_DIR_SCREEN_ANGLES;
                    dirBase = mfUrl;
                  }
                }
              }
            } else if (v && typeof v === 'object') {
              if (v.spriteSet) {
                var mfU = v.manifest ? new URL(v.manifest, storyBase).href : new URL('/assets/models/sprites/index.json', storyBase).href;
                var mfObj = fetchedManifests[mfU];
                var entObj = mfObj && mfObj.sprites && mfObj.sprites[v.spriteSet];
                if (entObj) {
                  mainUrl = new URL(entObj.file, mfU).href;
                  embeddedShadow = v.embeddedShadow !== undefined ? !!v.embeddedShadow : (entObj.embeddedShadow !== false);
                  dirMap = entObj.directions || null;
                  dirAngles = entObj.directionAngles || DEFAULT_DIR_SCREEN_ANGLES;
                  dirBase = mfU;
                  if (isNum(entObj.naturalAngleDeg)) naturalAngle = entObj.naturalAngleDeg;
                }
              } else if (typeof v.file === 'string') {
                mainUrl = new URL(v.file, storyBase).href;
                embeddedShadow = v.embeddedShadow === true || (v.embeddedShadow !== false && /\/models\/sprites\//.test(mainUrl));
                dirMap = v.directions || null;
                dirAngles = v.directionAngles || DEFAULT_DIR_SCREEN_ANGLES;
                if (isNum(v.naturalAngle)) naturalAngle = v.naturalAngle;
              }
            }
            if (!mainUrl) return;
            var dirEntries = [];
            if (dirMap && typeof dirMap === 'object') {
              Object.keys(dirMap).forEach(function (dk) {
                var du = new URL(dirMap[dk], dirBase).href;
                var ang = (dirAngles && isNum(dirAngles[dk])) ? dirAngles[dk] : (isNum(DEFAULT_DIR_SCREEN_ANGLES[dk]) ? DEFAULT_DIR_SCREEN_ANGLES[dk] : 0);
                dirEntries.push({ key: dk, url: du, screenAngleDeg: ang });
                preloadUrl(du);
              });
            }
            loadedIconMeta[k] = {
              url: mainUrl,
              embeddedShadow: embeddedShadow,
              naturalAngle: naturalAngle,
              dirEntries: dirEntries,
            };
            preloadUrl(mainUrl, function (im) { loadedIconImgs[k] = im; });
          });
          return Promise.all(imgTasks);
        }));
      }
      return Promise.all(tasks);
    }).then(function () {
      if (!needTV) return null;
      validateStory(opts.story);
      if (!resolveLook(opts.preset, opts.story).nightRaster) return null;
      var sl = opts.story.look || {};
      var cfg = opts.nightLights !== undefined ? opts.nightLights
        : sl.nightLights !== undefined ? sl.nightLights
          : root.MAP_TILE_CONFIG && root.MAP_TILE_CONFIG.nightLights;
      var nc = tunerVector().resolveNightConfig(cfg);
      nightCredit = nc && nc.attribution ? '夜光：' + nc.attribution : '';
      return prepareNight(cfg, base);
    }).then(function (night) {
      var story = opts.story;
      validateStory(story);
      (story.biomes || []).forEach(function (b) {
        if (b.upright) b.items.forEach(function (it) {
          if (it.kind === 'sprite' && !loadedIconImgs[it.sprite]) throw Error('无法读取立体物件 ' + it.sprite);
        });
      });
      if (typeof el === 'string') el = document.getElementById(el);
      var VP = root.AntiqueVectorPaint;
      var Fx = root.AntiqueMapFx;
      if (!root.maplibregl || !VP || !Fx) throw new Error('MapStage.mount 需要先加载 maplibre-gl 5.6.0、vector-paint.js 与 map-fx.js');
      ensureCss();

      var preset = opts.preset || {};
      var lookCfg = resolveLook(preset, story);
      var skinId = lookCfg.skinId;
      var skin = findSkin(skinId);
      var presetCss = {};
      Object.keys(preset.css || {}).forEach(function (k) { if (k !== 'vignetteStrength') presetCss[k] = preset.css[k]; });
      var look = preset.mapstage || preset.maplibre;
      var terrainEx = look && look.terrainExaggeration;
      var panoramas = story.panoramas || [];
      var storyMode = panoramas.length ? '2d-3d' : '2d';
      var initTerrainOpt = story.look && story.look.terrain != null ? story.look.terrain : terrainEx;
      var cam0 = preset.camera || {};

      el.classList.add('ms-root');
      el.classList.toggle('ms-panorama-story', panoramas.length > 0);
      var paper = lookCfg.paperPalette;
      if (paper) ['cream', 'ink', 'rail'].forEach(function (key) {
        el.style.setProperty('--ms-paper-' + key, paper[key]);
      });
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      var mapEl = document.createElement('div');
      mapEl.className = 'ms-map';
      el.appendChild(mapEl);
      var cardLayer = document.createElement('div');
      cardLayer.className = 'ms-cards';
      el.appendChild(cardLayer);
      var size = { w: el.clientWidth, h: el.clientHeight };
      var unit = size.h > size.w ? Math.min(size.w, size.h) / 1080 : size.w / 1920;
      el.style.setProperty('--ms-u', unit + 'px');

      var sites = story.sites || [];
      var sitesById = indexById(sites);
      var showAttr = opts.attribution !== undefined ? opts.attribution
        : (story.look && story.look.attribution !== undefined ? story.look.attribution : true);

      var map = new root.maplibregl.Map({
        container: mapEl,
        canvasContextAttributes: opts.preserve ? { preserveDrawingBuffer: true } : undefined,
        style: buildStyle({ skin: skinId, look: lookCfg, night: night, terrain: initTerrainOpt, assetBase: opts.assetBase }),
        center: cam0.center || [104, 35.5],
        zoom: cam0.zoom != null ? cam0.zoom : 4,
        pitch: cam0.pitch || 0,
        bearing: cam0.bearing || 0,
        maxPitch: 80,
        interactive: opts.interactive === true,
        // 夜光图（image 源）不带署名字段，GeoNames CC BY 署名挂在这里；opts.attribution=false 可在纯视频出片时隐藏
        attributionControl: showAttr === false ? false : (night && nightCredit ? { compact: true, customAttribution: nightCredit } : { compact: true }),
        fadeDuration: 0,
      });

      return new Promise(function (resolve, reject) {
        map.once('error', function () { /* 瓦片错误不阻塞 load；idle 超时会告警 */ });
        map.once('load', function () {
          try {
            applyGrade(mapEl, skin, presetCss, lookCfg);
            if (paper) {
              // 左上暖光 + 纸边压暗，和 3D 纸景的暖侧光统一
              var glowEl = document.createElement('div');
              glowEl.className = 'ms-paper-glow';
              var canvasBox = mapEl.querySelector('.maplibregl-canvas-container');
              if (canvasBox) canvasBox.parentNode.insertBefore(glowEl, canvasBox.nextSibling);
            }
            registerRegionPatterns(map);
            var shots = directedShots(story, size);
            var zoomDelta = isNum(opts.zoomDelta) ? opts.zoomDelta : 0;
            var beforeWater = regionBeforeId(map);
            var biomeLayer = mountBiomes(map, story.biomes, story.duration, beforeWater, loadedIconImgs, loadedIconMeta);
            var regions = (story.regions || []).map(function (reg) {
              return mountRegion(map, reg, resolveRegionGeoJSON(reg, fetchedGeo), story.duration, beforeWater, paper);
            });
            // 十段线在路线之下，只在 compliance.full 时段显示
            var tenDash = !(story.compliance && story.compliance.tenDash === false);
            // 暗底（夜景 / 暗夜）上深色十段线看不见，换浅色
            if (tenDash) addTenDash(map, lookCfg.dark ? { color: TEN_DASH_LIGHT } : null);
            var routes = (story.routes || []).filter(function (r) { return r.role !== 'callout'; })
              .map(function (r) {
                return mountRoute(map, r, sitesById, story.duration, paper ||
                  (panoramas.length ? { rail: '#993e2e', cream: '#e9d7ad' } : null));
              });
            var routeMap = indexById(routes);
            var customIcons = (story.icons && typeof story.icons === 'object') ? story.icons : null;
            var markers = (story.markers || []).map(function (mk) { return mountMarker(map, mk, routeMap, story.duration, mapEl, customIcons, opts.storyBase); });
            var fxLayer = mountFx(mapEl, story.fx, lookCfg);
            var spotlightLayer = mountSpotlights(mapEl, story.spotlights, map, story.duration);
            var actorLayer = mountActors(map, story.actors, routeMap, story.duration, mapEl, customIcons, opts.storyBase, loadedIconMeta);
            var flowLayer = mountFlows(map, story.flows, routeMap, story.duration);
            var territoryFxLayer = mountTerritoryFx(map, story.territoryFx, story.duration);
            var geoNotesLayer = mountGeoNotes(mapEl, story.geoNotes, map, story.duration);
            var panorama = mountPanoramas(el, panoramas, opts.storyBase, map);
            var labels = sites.map(function (s) { return mountLabel(map, s); });
            var cards = (story.cards || []).map(function (c) { return mountCard(cardLayer, c); });
            var eraEl = null;
            if ((story.eras || []).length && story.eraBadge !== false) {
              eraEl = document.createElement('div');
              eraEl.className = 'ms-era-badge';
              cardLayer.appendChild(eraEl);
            }
            var cutVeil = document.createElement('div');
            cutVeil.className = 'ms-cut-veil';
            cutVeil.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:12;opacity:0;background:#1e1712;';
            el.appendChild(cutVeil);

            function clearTerrainRtt() {
              var tc = map.terrain && map.terrain.sourceCache;
              if (tc && tc.getRenderableTiles) tc.getRenderableTiles().forEach(function (tile) { tile.rtt = []; });
            }

            var lastRegChanged = false;
            var lastMapChanged = true;
            var lastCamChanged = true;
            var lastCamKey = '';
            var paperPrints = [];
            // 全景叠化期间把 2D 路线、标记、标签按 1 - alpha 淡出，避免和 3D 纸景双影。
            var routeOverlay = [];
            routes.forEach(function (r) {
              r.layers.forEach(function (id) {
                var op = map.getPaintProperty(id, 'line-opacity');
                routeOverlay.push({ id: id, base: typeof op === 'number' ? op : 1, route: r.route, last: -1 });
              });
            });
            var overlayMarkers = null;
            var overlayFade = 1;
            function setOverlayFade(fade, t) {
              fade = clamp01(fade);
              routeOverlay.forEach(function (layer) {
                var op = +(layer.base * fade * routeInkAt(layer.route, t)).toFixed(3);
                if (op !== layer.last) {
                  map.setPaintProperty(layer.id, 'line-opacity', op);
                  layer.last = op;
                }
              });
              if (Math.abs(fade - overlayFade) < 0.002) return;
              overlayFade = fade;
              if (!overlayMarkers) {
                overlayMarkers = [];
                labels.forEach(function (l) { if (l.marker) overlayMarkers.push(l.marker); });
                regions.forEach(function (r) { if (r.marker) overlayMarkers.push(r.marker); });
                markers.forEach(function (m) { if (m.marker) overlayMarkers.push(m.marker); });
                routes.forEach(function (r) {
                  if (r.head) overlayMarkers.push(r.head);
                  if (r.rulerMarker) overlayMarkers.push(r.rulerMarker);
                });
              }
              var op = fade < 0.999 ? fade.toFixed(3) : '1';
              overlayMarkers.forEach(function (m) {
                // 用 Marker.setOpacity，避免被 MapLibre 移动时的 _updateOpacity 重置回 1。
                if (typeof m.setOpacity === 'function') m.setOpacity(op);
                else m._element.style.opacity = op;
              });
            }
            // editorial 2.5D 地图默认开启 ~3.0%/s 缓推慢漂（对齐 wallstreet-explainer 防死帧区间，可显式设 cameraDrift: false 关闭）
            var camDrift = story.cameraDrift === false ? 0
              : (isNum(story.cameraDrift) ? story.cameraDrift : (story.look && story.look.basemap === 'editorial' ? 0.044 : 0));
            var camOpts = { drift: camDrift, duration: story.duration };
            function pitchAt(t) {
              var c = shots.length ? cameraAt(shots, Math.max(0, Math.min(story.duration, t)), camOpts) : null;
              return c ? (c.pitch || 0) : 0;
            }

            function render(t) {
              t = Math.max(0, Math.min(story.duration, t));
              var cam = shots.length ? cameraAt(shots, t, camOpts) : null;
              if (cam && zoomDelta) {
                // 仅作用于 2D 宏观/中景机位；进入 3D 全景俯冲区（zoom 6.5→8.5）时平滑归零，保证 3D 对位像素精确
                cam = Object.assign({}, cam, { zoom: effectiveZoom(cam.zoom, zoomDelta) });
              }
              var camChanged = false;
              if (cam) {
                var ck = cam.center[0].toFixed(5) + ',' + cam.center[1].toFixed(5) + ',' +
                  (cam.zoom != null ? cam.zoom.toFixed(5) : '') + ',' +
                  (cam.pitch || 0).toFixed(3) + ',' + (cam.bearing || 0).toFixed(3);
                if (ck !== lastCamKey) {
                  lastCamKey = ck;
                  camChanged = true;
                  map.jumpTo(Fx.cameraToOpts(cam));
                }
              }
              var curZoom = cam ? cam.zoom : map.getZoom();
              // 纸艺底图本身是干净卡纸，只留一点纤维纹理，避免古卷做旧感。
              if (paper) mapEl.style.setProperty('--ms-paper-stock-op', String(0.08 * (1 - smoothstep((curZoom - 7) / 2))));
              // Keep the legacy paper wash separate from opt-in local coastal prints.
              if (paperPrints.length) {
                var zOp = smoothstep((curZoom - 7) / 2);
                for (var pi = 0; pi < paperPrints.length; pi++) {
                  var pp = paperPrints[pi];
                  var opacity = pp.alphaAt(t);
                  if (pp.sharedShore && opacity > 0) {
                    var coverage = 0;
                    if (curZoom >= 9) {
                      // Use the current projected viewport, including bearing and pitch.
                      var corners = [[0,0],[size.w,0],[size.w,size.h],[0,size.h]];
                      coverage = pp.coverage(corners.map(function (p) { return map.unproject(p).toArray(); }));
                    }
                    // Never leak the rectangular edge into a wide shot. During
                    // a visible dissolve, insufficient coverage is an authoring error.
                    if (pp.source.clips.some(function (c) {
                      return t >= c.t0 && t <= c.t1 && Math.min(t-c.t0,c.t1-t) <=
                        (c.fade == null ? Math.min(.4,(c.t1-c.t0)/2) : c.fade);
                    }) && coverage < .999) throw Error('共享岸线叠化需 zoom ≥ 9 且底纸有效区覆盖四角，时间 '+t.toFixed(3)+'s');
                    opacity *= coverage;
                  } else if (!pp.sharedShore) opacity *= zOp;
                  var op = Number(opacity.toFixed(4));
                  if (op !== pp.lastOp) {
                    pp.lastOp = op;
                    if (map.getLayer(pp.id)) map.setPaintProperty(pp.id, 'raster-opacity', op);
                  }
                }
              }
              var regChanged = false;
              regions.forEach(function (reg) { if (reg.render(t)) regChanged = true; });
              if (tenDash) setTenDashVisible(map, inFull(story, t));
              var routeChanged = false;
              routes.forEach(function (r) { if (r.render(t)) routeChanged = true; });
              markers.forEach(function (mk) { mk.render(t); });
              panorama.render(t);
              var sv = siteViewAt(story, t, curZoom);
              var mw = mapEl.clientWidth || 0;
              var mh = mapEl.clientHeight || 0;
              labels.forEach(function (l) {
                var v = sv[l.id];
                var vis = v.visible;
                if (vis && mw > 0 && mh > 0 && l.marker && typeof map.project === 'function') {
                  var pt = map.project(l.marker.getLngLat());
                  // 靠画框边缘（会裁掉半个牌子或地球曲面扭曲压边）的非激活标签自动隐藏，绝不留半截残牌
                  var padX = v.state === 'active' ? 6 : 24;
                  var padY = v.state === 'active' ? 6 : 18;
                  if (pt.x < padX || pt.x > mw - padX || pt.y < padY || pt.y > mh - padY) vis = false;
                }
                l.el.setAttribute('data-state', v.state);
                l.el.style.visibility = vis ? 'visible' : 'hidden';
                if (l.textEl.textContent !== v.name) l.textEl.textContent = v.name;
              });
              var panoItem = panorama.activeAt(t);
              var panoAlpha = panoItem ? panorama.alphaAt(t, panoItem) : 0;
              var stageFade = 1 - smoothstep(Math.min(1, panoAlpha * 3));
              // 2D 路线/标记比底图更快退场：3D 叠到约 1/3 时 2D 叠加层已经没了，不会和纸景双影。
              setOverlayFade(stageFade, t);
              biomeLayer.render(t, stageFade);
              fxLayer.render(t, cam, stageFade);
              spotlightLayer.render(t, stageFade);
              actorLayer.render(t, stageFade);
              flowLayer.render(t, stageFade);
              territoryFxLayer.render(t, stageFade);
              geoNotesLayer.render(t, stageFade);
              if (eraEl) {
                var era = eraAt(story, t);
                if (era) { eraEl.textContent = era.label; eraEl.style.display = 'block'; }
                else eraEl.style.display = 'none';
              }
              var cf = cutFadeAt(shots, t);
              cutVeil.style.opacity = cf > 0.005 ? cf.toFixed(3) : '0';
              cards.forEach(function (c) {
                var on = t >= c.t0 && (t < c.t1 || (t === story.duration && c.t1 === story.duration));
                c.el.style.display = on ? 'block' : 'none';
                if (on && c.draw) c.draw(t);
              });
              // 区域填色/显隐变化时清掉 3D 地形贴图缓存并重绘，防止沿用上一时刻颜色
              lastRegChanged = regChanged;
              lastCamChanged = camChanged;
              lastMapChanged = camChanged || regChanged || routeChanged;
              if (regChanged) {
                clearTerrainRtt();
                map.triggerRepaint();
              }
              return t;
            }

            var cardsReady = Promise.all(cards.map(function (c) { return c.ready; }).filter(Boolean));

            function syncMarkers() {
              labels.forEach(function (l) {
                if (!l.marker) return;
                l.marker.setLngLat(l.marker.getLngLat());
                if (typeof l.marker._updateOpacity === 'function') l.marker._updateOpacity(true);
              });
              regions.forEach(function (reg) {
                if (!reg.marker) return;
                reg.marker.setLngLat(reg.marker.getLngLat());
                if (typeof reg.marker._updateOpacity === 'function') reg.marker._updateOpacity(true);
              });
              markers.forEach(function (mk) {
                if (!mk.marker) return;
                mk.marker.setLngLat(mk.marker.getLngLat());
                if (typeof mk.marker._updateOpacity === 'function') mk.marker._updateOpacity(true);
              });
              routes.forEach(function (r) {
                [r.head, r.rulerMarker].forEach(function (m) {
                  if (!m) return;
                  m.setLngLat(m.getLngLat());
                  if (typeof m._updateOpacity === 'function') m._updateOpacity(true);
                });
              });
            }

            function singleRaf() {
              return new Promise(function (res) {
                var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
                raf(res);
              });
            }

            function seek(t) {
              if (map.style && map.style.zoomHistory) map.style.zoomHistory.first = true;
              lastCamKey = '';
              clearTerrainRtt();
              var tt = render(t);
              if (panorama.alphaAt(tt) === 1) return singleRaf().then(function () { return tt; });
              var tout = opts.timeoutMs || 12000;
              return Fx.waitIdle(map, { force: true, timeoutMs: tout })
                .then(function () {
                  // 远景（尤其全图海洋瓦片）首次抵达时偶尔晚一拍，兜底等矢量水系与卫星源就绪
                  return waitSource(map, 'openmaptiles', Math.min(tout, 8000)).then(function () {
                    if (lookCfg.satellite) return waitSource(map, 'ms-satellite', Math.min(tout, 10000));
                  });
                })
                .then(function () {
                  if (regions.length && map.terrain) {
                    clearTerrainRtt();
                    map.triggerRepaint();
                    return Fx.waitIdle(map, { force: true, timeoutMs: tout });
                  }
                })
                .then(function () {
                  syncMarkers();
                  return cardsReady;
                })
                .then(function () {
                  if (night) return waitSource(map, tunerVector().NIGHT_SOURCE_ID, opts.timeoutMs || 12000);
                })
                .then(function () {
                  if (!lookCfg.lights) return;
                  map.triggerRepaint();
                  return Fx.waitIdle(map, { force: true, timeoutMs: opts.timeoutMs || 12000 });
                })
                .then(function () {
                  var d = root.document;
                  if (d && d.fonts && d.fonts.ready) { void cardLayer.offsetHeight; return d.fonts.ready; }
                })
                .then(function () { return tt; });
            }

            // 预热后，机位、区域或照明变化和瓦片未就绪时等待 idle，静止镜头只需单帧重绘。
            function seekFast(t) {
              var tt = render(t);
              if (panorama.alphaAt(tt) === 1) return singleRaf().then(function () { return tt; });
              syncMarkers();
              var tout = opts.timeoutMs || 12000;
              var tilesOk = (typeof map.areTilesLoaded === 'function' ? map.areTilesLoaded() : true) &&
                (!map.getSource('openmaptiles') || map.isSourceLoaded('openmaptiles'));
              // Immediately after jumpTo, areTilesLoaded can still describe the old viewport.
              // Let MapLibre register the new tile set before capturing a moving shot.
              if (lastCamChanged || lastRegChanged || !tilesOk || lookCfg.lights) {
                return Fx.waitIdle(map, { force: true, timeoutMs: tout }).then(function () {
                  if (lastCamChanged || !tilesOk) return waitSource(map, 'openmaptiles', Math.min(tout, 6000));
                }).then(function () {
                  if (lastRegChanged && regions.length && map.terrain) {
                    clearTerrainRtt();
                    map.triggerRepaint();
                    return Fx.waitIdle(map, { force: true, timeoutMs: tout });
                  }
                }).then(function () {
                  syncMarkers();
                  return singleRaf();
                }).then(function () { return tt; });
              }
              if (lastMapChanged) map.triggerRepaint();
              return singleRaf().then(function () { return tt; });
            }

            function sampleTimes(step) {
              var set = {};
              for (var x = 0; x <= story.duration + 1e-9; x += step) set[Math.min(story.duration, x)] = true;
              shots.forEach(function (s) { set[s.t] = true; });
              return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
            }

            function precache(popts) {
              popts = popts || {};
              var cams = sampleTimes(popts.step || 0.5).map(function (t) { return cameraAt(shots, t); });
              return Fx.precacheViewports(map, cams, { restore: false, timeoutMs: popts.timeoutMs }).then(function () {
                return seek(0);
              }).then(function () { return { count: cams.length }; });
            }

            function check(t) {
              render(t);
              var full = inFull(story, t);
              var issues = complianceCheck(map, { full: full, tenDash: tenDash });
              var counts = countsAt(story, t);
              var lim = effectiveLimits(story);
              ['primary', 'reaction', 'active', 'names'].forEach(function (k) {
                issues.push({ id: 'limit-' + k, label: '同屏 ' + k + ' ≤ ' + lim[k], ok: counts[k] <= lim[k], note: String(counts[k]) });
              });
              return { t: t, full: full, counts: counts, ok: issues.every(function (i) { return i.ok; }), issues: issues };
            }

            var stage = {
              duration: story.duration,
              fps: story.fps || 30,
              mode: storyMode,
              map: map,
              story: story,
              look: lookCfg,
              shots: shots,
              pitchAt: pitchAt,
              panoramaAlphaAt: panorama.alphaAt,
              eraAt: function (t) { return eraAt(story, t); },
              // 地名元素 { id: el }：交互页（Play）直接切 data-state，不经过 render(t)
              labels: labels.reduce(function (m, l) { m[l.id] = l.el; return m; }, {}),
              seek: seek,
              seekFast: seekFast,
              render: render,
              resize: function () {
                if (map && map.resize) map.resize();
                if (el.clientWidth && el.clientHeight && (size.w !== el.clientWidth || size.h !== el.clientHeight)) {
                  size = { w: el.clientWidth, h: el.clientHeight };
                  // Keep the exported array live when a split/full switch changes fit padding.
                  shots.splice(0, shots.length, ...directedShots(story, size));
                }
              },
              setZoomDelta: function (d) { zoomDelta = isNum(d) ? d : 0; },
              precache: precache,
              check: check,
              destroy: function () {
                map.remove();
                el.classList.remove('ms-root', 'ms-panorama-story');
                if (paper) ['cream', 'ink', 'rail'].forEach(function (key) { el.style.removeProperty('--ms-paper-' + key); });
                panorama.destroy();
                mapEl.remove();
                cardLayer.remove();
              },
            };

            // compliance.full：每秒自检一次，不过就拒绝渲染
            if (opts.verifyCompliance !== false && story.compliance && story.compliance.full) {
              var bad = [];
              story.compliance.full.forEach(function (w) {
                for (var x = w[0]; x <= w[1] + 1e-9; x += 1) {
                  var r = check(Math.min(x, w[1]));
                  r.issues.filter(function (i) { return !i.ok; }).forEach(function (i) { bad.push('t=' + r.t + 's：' + i.label + '未通过'); });
                }
              });
              if (bad.length) {
                map.remove();
                var e = new Error('合规自检未通过：\n' + bad.map(function (m, i) { return '  ' + (i + 1) + '. ' + m; }).join('\n'));
                e.name = 'StoryComplianceError';
                e.errors = bad;
                throw e;
              }
            }

            render(0);
            if (opts.expose !== false) {
              root.__mapstageSeek = seek;
              root.__mapstageSeekFast = seekFast;
              root.__mapstageDuration = story.duration;
            }
            panorama.ready.then(function () {
              var stock = paper && panorama.paperStock();
              if (stock && /^data:image\/(?:webp|png);base64,[a-z0-9+/=]+$/i.test(stock)) {
                mapEl.style.setProperty('--ms-paper-stock', 'url("' + stock + '")');
              }
              if (panoramas.length) {
                var firstRoute = map.getStyle().layers.find(function (layer) { return layer.id.indexOf('ms-r-') === 0; });
                panorama.groundPrints().forEach(function (print, index) {
                  if (!paper && !print.sharedShore) return;
                  var id = 'ms-paper-print-' + index;
                  map.addSource(id, { type: 'image', url: print.url, coordinates: print.coordinates });
                  var printPaint = { 'raster-opacity': 0, 'raster-fade-duration': 0 };
                  if (print.sharedShore) printPaint['raster-opacity-transition'] = {duration:0,delay:0};
                  map.addLayer({ id: id, source: id, type: 'raster', minzoom: print.sharedShore ? 9 : 7,
                    paint: printPaint }, firstRoute && firstRoute.id);
                  paperPrints.push({ id: id, alphaAt: print.alphaAt, sharedShore:print.sharedShore, coverage:print.coverage, source:print.source, lastOp: 0 });
                });
              }
              render(0);
              resolve(stage);
            }).catch(function (err) {
              stage.destroy();
              reject(err);
            });
          } catch (err) {
            reject(err);
          }
        });
      });
    });
  }

  return {
    mount: mount,
    validateStory: validateStory,
    lintStory: lintStory,
    countsAt: countsAt,
    effectiveLimits: effectiveLimits,
    labelStates: labelStates,
    eraAt: eraAt,
    regionStateAt: regionStateAt,
    siteViewAt: siteViewAt,
    polygonCentroid: polygonCentroid,
    jaggedLine: jaggedLine,
    stitchTicks: stitchTicks,
    transportIssues: transportIssues, trafficAt: trafficAt, actorAt: actorAt, routeGeometry: routeGeometry, directedShots: directedShots, routeInkAt: routeInkAt,
    routeWindow: routeWindow,
    shapeRoute: shapeRoute,
    complianceCheck: complianceCheck,
    COMPLIANCE_POINTS: COMPLIANCE_POINTS,
    TEN_DASH: TEN_DASH,
    addTenDash: addTenDash,
    setTenDashVisible: setTenDashVisible,
    LIMITS: LIMITS,
    SIDE_COLORS: SIDE_COLORS,
    SPRITE_ICONS: SPRITE_ICONS.slice(),
    SPRITE_SVG: SPRITE_SVG,
    SAFE_AREA: SAFE_AREA,
    SAFE_AREA_PORTRAIT: SAFE_AREA_PORTRAIT,
    TEN_DASH_INK: TEN_DASH_INK,
    TEN_DASH_LIGHT: TEN_DASH_LIGHT,
    contrastRatio: contrastRatio,
    haversineKm: haversineKm,
    bearingDeg: bearingDeg,
    actorHeadingTransform: actorHeadingTransform,
    selectSpriteDirection: selectSpriteDirection,
    sliceRoute: sliceRoute,
    sliceRouteSpan: sliceRouteSpan,
    normalizeWashColor: normalizeWashColor,
    arc: arc,
    bbox: bbox,
    safePadding: safePadding,
    normPadding: normPadding,
    projectGround: projectGround,
    projectNearest: projectNearest,
    nearNote: nearNote,
    corridorPoints: corridorPoints,
    regionalPoints: regionalPoints,
    effectiveZoom: effectiveZoom,
    uprightBox: uprightBox,
    unprojectGround: unprojectGround,
    fitCamera: fitCamera,
    smoothstep: smoothstep,
    cameraAt: cameraAt,
    buildStyle: buildStyle,
    wantsBasemap: wantsBasemap,
    resolveLook: resolveLook,
    applyLookToStyle: applyLookToStyle,
    nightSpec: nightSpec,
  };
});
