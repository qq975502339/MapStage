/**
 * mapstage-3d.js
 * MapStage 通用多主题精美 3D 微缩模型与立体图标引擎（MapLibre Custom Layer + Three.js）
 *
 * 设计目标：
 *   1. 与 2D 地图视觉风格 100% 统一：自动继承地图皮肤/主题色板（paper / antique / battle / night），
 *      全部模型采用哑光微缩 PBR + 柔和三点暖光 + 深棕/炭灰细墨线勾边 + 软接触阴影。
 *   2. 雕塑级多部件低模：14 类通用 3D 模型（蒸汽火车、动态铺设 3D 铁轨/桥梁/隧道、破冰船/战舰、
 *      俄式/中式城池、要塞炮台、工业厂房、营地、多层松林、编队小人、坦克/火炮/战机、多层炮火爆炸、
 *      立体抛物线箭弧）+ 3D 浮雕 SVG 图标立牌（badge3d，兼容全部 21 种 64×64 SVG 及自定义 SVG）。
 *   3. 确定性时间轴：所有运动、建造、减员、烟雾与爆炸严格由 update(t) 驱动，完全兼容 seek(t) 与局部返修。
 *   4. 2D ↔ 3D 平滑交接：随镜头 pitch 自动弹出/收敛，pitch=0° 时平滑隐去让位给 2D 图标。
 *
 * 导出：window.MapStage3D / module.exports
 */
(function (root) {
  'use strict';

  // ── 1. 多主题色板（与 2D 皮肤一一对应）─────────────────────────
  var THEMES = {
    paper: {
      id: 'paper',
      label: '暖纸地缘',
      ambient: 0xfff3de,
      ambientInt: 0.92,
      sun: 0xffe4b8,
      sunInt: 1.15,
      hemiSky: 0xfff8ea,
      hemiGround: 0x8f7453,
      hemiInt: 0.58,
      rim: 0xd8c3a2,
      rimInt: 0.35,
      stone: 0xe6dac4,
      stoneDark: 0xc5b293,
      wood: 0x7c5333,
      woodLight: 0xa6774e,
      roof: 0xa83b2d,
      roofAlt: 0x3b5878,
      metal: 0x454e59,
      metalLight: 0x8b95a3,
      brass: 0xd4a442,
      primary: 0xc0322b,
      secondary: 0x2d5b88,
      accent: 0xe6b43a,
      foliage: 0x5c7a52,
      foliageAlt: 0x748f5c,
      hull: 0x4a5564,
      hullRed: 0x9e322a,
      canvas: 0xf0e4cc,
      ice: 0xcfe3ec,
      water: 0x628ea8,
      windowGlow: 0xffd778,
      ink: 0x2a1d13,
      inkOpacity: 0.62,
      shadow: 'rgba(34, 22, 12, 0.38)',
    },
    antique: {
      id: 'antique',
      label: '古卷青绿',
      ambient: 0xf7ebd6,
      ambientInt: 0.88,
      sun: 0xffdca8,
      sunInt: 1.12,
      hemiSky: 0xf4ecd8,
      hemiGround: 0x7a6548,
      hemiInt: 0.55,
      rim: 0xc2bfa8,
      rimInt: 0.32,
      stone: 0xd8c7a3,
      stoneDark: 0xb29d76,
      wood: 0x5e4128,
      woodLight: 0x8a643d,
      roof: 0x364d4b,
      roofAlt: 0x8a3829,
      metal: 0x494942,
      metalLight: 0x868a7c,
      brass: 0xc4943a,
      primary: 0xa82e24,
      secondary: 0x2d6468,
      accent: 0xd8a840,
      foliage: 0x4b6e55,
      foliageAlt: 0x638462,
      hull: 0x564635,
      hullRed: 0x8a2e25,
      canvas: 0xe8d9b8,
      ice: 0xc6dad8,
      water: 0x4f7e82,
      windowGlow: 0xffca64,
      ink: 0x20160e,
      inkOpacity: 0.68,
      shadow: 'rgba(28, 18, 10, 0.42)',
    },
    battle: {
      id: 'battle',
      label: '战史沙盘',
      ambient: 0xeef4f8,
      ambientInt: 0.85,
      sun: 0xfff1d6,
      sunInt: 1.22,
      hemiSky: 0xdbeeff,
      hemiGround: 0x5e6b4a,
      hemiInt: 0.6,
      rim: 0xb8d4f0,
      rimInt: 0.36,
      stone: 0xd8d3c8,
      stoneDark: 0xa7a194,
      wood: 0x6f4d30,
      woodLight: 0x946b44,
      roof: 0x8d4034,
      roofAlt: 0x4c5f72,
      metal: 0x47505c,
      metalLight: 0x8e99a6,
      brass: 0xd9ad3c,
      primary: 0xc92a2a,
      secondary: 0x2563c8,
      accent: 0xf4c430,
      foliage: 0x467640,
      foliageAlt: 0x5f8f48,
      hull: 0x4b5c6e,
      hullRed: 0xa83028,
      canvas: 0xdad2b8,
      ice: 0xd6ebf5,
      water: 0x4782b0,
      windowGlow: 0xffd970,
      ink: 0x1a1e24,
      inkOpacity: 0.56,
      shadow: 'rgba(18, 22, 26, 0.40)',
    },
    night: {
      id: 'night',
      label: '暗夜金灯',
      ambient: 0x496088,
      ambientInt: 0.72,
      sun: 0xc2d6ff,
      sunInt: 0.92,
      hemiSky: 0x3b5480,
      hemiGround: 0x1c2230,
      hemiInt: 0.52,
      rim: 0xffc864,
      rimInt: 0.5,
      stone: 0x738299,
      stoneDark: 0x4b576b,
      wood: 0x5c4738,
      woodLight: 0x7d614a,
      roof: 0x8c3935,
      roofAlt: 0x365278,
      metal: 0x394454,
      metalLight: 0x7b8ca6,
      brass: 0xf0be48,
      primary: 0xe6453a,
      secondary: 0x458ae6,
      accent: 0xffd24d,
      foliage: 0x2c4a3e,
      foliageAlt: 0x3a5e4c,
      hull: 0x3c4b62,
      hullRed: 0x993530,
      canvas: 0x9ca6b5,
      ice: 0x7ba8c7,
      water: 0x234263,
      windowGlow: 0xffd86b,
      ink: 0x0b0f17,
      inkOpacity: 0.72,
      shadow: 'rgba(6, 10, 18, 0.55)',
    },
  };

  var SKIN_TO_THEME = {
    parchment: 'paper',
    aged: 'paper',
    paper: 'paper',
    atlas: 'paper',
    'geo-paper': 'paper',
    silk: 'antique',
    qinglv: 'antique',
    ink: 'antique',
    antique: 'antique',
    battle: 'battle',
    natural: 'battle',
    night: 'night',
    nightlights: 'night',
    dusk: 'night',
  };

  function resolveTheme(themeOrSkin, overrides) {
    var key = SKIN_TO_THEME[themeOrSkin] || (THEMES[themeOrSkin] ? themeOrSkin : 'paper');
    var base = THEMES[key] || THEMES.paper;
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    if (overrides && typeof overrides === 'object') {
      Object.keys(overrides).forEach(function (k) {
        if (overrides[k] != null) out[k] = parseHexColor(overrides[k], out[k]);
      });
    }
    return out;
  }

  function parseHexColor(val, fallback) {
    if (typeof val === 'number' && isFinite(val)) return val;
    if (typeof val === 'string') {
      var m = val.trim().match(/^#?([0-9a-f]{6})$/i);
      if (m) return parseInt(m[1], 16);
      var m3 = val.trim().match(/^#?([0-9a-f]{3})$/i);
      if (m3) {
        var s = m3[1];
        return parseInt(s[0] + s[0] + s[1] + s[1] + s[2] + s[2], 16);
      }
    }
    return fallback;
  }

  // ── 2. 纯数学工具（Node 单测也可直接调用）───────────────────────
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function smoothstep(e0, e1, x) {
    if (e1 <= e0) return x >= e1 ? 1 : 0;
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  function easeOutBack(x) {
    var t = clamp01(x);
    var c1 = 1.35;
    var c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  /** 根据镜头 pitch 计算 3D 模型弹出系数（0 = 纯 2D 隐藏，1 = 完全 3D 展现） */
  function revealFactor(pitch, opts) {
    opts = opts || {};
    if (opts.alwaysShow) return 1;
    var p0 = opts.revealPitchStart != null ? opts.revealPitchStart : 12;
    var p1 = opts.revealPitchEnd != null ? opts.revealPitchEnd : 34;
    return smoothstep(p0, p1, pitch || 0);
  }

  /** 根据镜头 pitch 计算 2D→3D 动态地形起伏系数 */
  function dynamicTerrainExaggeration(pitch, maxExaggeration, opts) {
    opts = opts || {};
    var maxEx = maxExaggeration != null ? maxExaggeration : 1.6;
    if (opts.fixed) return maxEx;
    var p0 = opts.startPitch != null ? opts.startPitch : 6;
    var p1 = opts.fullPitch != null ? opts.fullPitch : 42;
    return maxEx * smoothstep(p0, p1, pitch || 0);
  }

  /**
   * 计算 Three.js 局部模型（Y 上、-Z 为车头/船头）在 MapLibre 左手 Mercator（X 东、Y 南、Z 上）
   * 下的旋转欧拉角（order='ZYX'）：
   *   Rx(+π/2) 后局部 -Z 指向 +Y(南)，再绕 Z 旋转 (π + bearingRad) 使车头精确指向 (sin(b), -cos(b), 0)
   *   即：正北 b=0 → (0,-1,0)，正东 b=π/2 → (+1,0,0)，正南 b=π → (0,+1,0)，正西 b=-π/2 → (-1,0,0)。
   */
  function mercatorYawForBearing(bearingRad) {
    return Math.PI + (bearingRad || 0);
  }

  /** 将局部向量 (0, 0, -1) 按 (Rx=π/2, Ry=0, Rz=mercatorYawForBearing(b)) 变换后的 Mercator 方向（纯数学，供单测验证） */
  function noseDirInMercator(bearingRad) {
    var theta = mercatorYawForBearing(bearingRad);
    return [-Math.sin(theta), Math.cos(theta), 0];
  }
  /** 精确 3D 包围体尺寸表（单位模型坐标：r=水平碰撞半径，h=高度；供碰撞检测与自动避让使用） */
  var MODEL_BOUNDS = {
    train: { r: 1.25, h: 1.25 },
    ship: { r: 1.15, h: 1.45 },
    warship: { r: 1.15, h: 1.45 },
    icebreaker: { r: 1.15, h: 1.45 },
    'city-ru': { r: 0.98, h: 1.85 },
    'city-cn': { r: 0.98, h: 1.45 },
    fort: { r: 0.98, h: 1.15 },
    factory: { r: 0.95, h: 1.35 },
    camp: { r: 0.85, h: 0.50 },
    forest: { r: 0.88, h: 1.15 },
    column: { r: 0.82, h: 0.88 },
    tank: { r: 0.72, h: 0.62 },
    artillery: { r: 0.65, h: 0.55 },
    aircraft: { r: 0.85, h: 0.90, airborne: true },
    badge3d: { r: 0.55, h: 1.50 },
    explosion: { r: 0.65, h: 1.10, nonSolid: true },
    'rail-build': { r: 0.48, h: 0.16, nonSolid: true },
    arc: { r: 0.15, h: 1.0, nonSolid: true },
    tunnel: { r: 0.65, h: 0.80, nonSolid: true },
    bridge: { r: 0.70, h: 0.55, nonSolid: true },
  };

  function haversineMeters(a, b) {
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (b[1] - a[1]) * toRad;
    var dLng = (b[0] - a[0]) * toRad;
    var s1 = Math.sin(dLat * 0.5);
    var s2 = Math.sin(dLng * 0.5);
    var q = s1 * s1 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * s2 * s2;
    return 2 * R * Math.atan2(Math.sqrt(q), Math.sqrt(Math.max(0, 1 - q)));
  }

  /** 将 [lng, lat] 按东/北米偏移量移动（用于碰撞安全避让） */
  function offsetLngLatMeters(lngLat, eastM, northM) {
    var lat = lngLat[1];
    var dLat = northM / 111320;
    var dLng = eastM / (111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
    return [lngLat[0] + dLng, lat + dLat];
  }

  /** 点到折线的最近点、距离（米）与垂直外推单位向量（东/北） */
  function nearestPointOnPolyline(pt, coords) {
    var bestD = Infinity;
    var bestOut = { distM: Infinity, awayE: 0, awayN: 1, frac: 0 };
    if (!coords || coords.length < 2) return bestOut;
    var cosLat = Math.cos((pt[1] * Math.PI) / 180);
    for (var i = 0; i < coords.length - 1; i++) {
      var a = coords[i];
      var b = coords[i + 1];
      var ax = (a[0] - pt[0]) * cosLat * 111320;
      var ay = (a[1] - pt[1]) * 111320;
      var bx = (b[0] - pt[0]) * cosLat * 111320;
      var by = (b[1] - pt[1]) * 111320;
      var vx = bx - ax;
      var vy = by - ay;
      var len2 = vx * vx + vy * vy;
      var u = len2 > 1e-6 ? clamp01(-(ax * vx + ay * vy) / len2) : 0;
      var cx = ax + vx * u;
      var cy = ay + vy * u;
      var d = Math.hypot(cx, cy);
      if (d < bestD) {
        bestD = d;
        var awayE, awayN;
        if (d > 1e-3) {
          awayE = -cx / d;
          awayN = -cy / d;
        } else {
          var vl = Math.max(1e-6, Math.hypot(vx, vy));
          awayE = -vy / vl;
          awayN = vx / vl;
        }
        bestOut = { distM: d, awayE: awayE, awayN: awayN, frac: (i + u) / (coords.length - 1) };
      }
    }
    return bestOut;
  }

  /**
   * 3D 物理碰撞检测（纯函数，可用于单测 / 渲染前自检 / lint）
   * 检查 story.scene3d.actors 在整个时间轴上是否有任何两个实体（静态-静态 / 移动-静态 / 移动-移动）穿模重叠。
   */
  function checkCollisions(story, opts) {
    opts = opts || {};
    var scene3d = story && story.scene3d;
    if (!scene3d || !Array.isArray(scene3d.actors) || !scene3d.actors.length) {
      return { ok: true, collisions: [] };
    }
    var dur = story.duration || 30;
    var step = opts.step || 0.5;
    var sitesById = {};
    (story.sites || []).forEach(function (s) { if (s && s.id) sitesById[s.id] = s; });
    var routesById = {};
    (story.routes || []).forEach(function (r) {
      if (!r || !r.id) return;
      var c = r.coords || (r.via ? r.via.map(function (id) { return sitesById[id] && sitesById[id].lngLat; }).filter(Boolean) : null);
      if (c && c.length >= 2) routesById[r.id] = { coords: c };
    });

    function resolvePos(def, t) {
      var coords = Array.isArray(def.coords) && def.coords.length >= 2 ? def.coords
        : (def.route && routesById[def.route] ? routesById[def.route].coords : null);
      if (coords) {
        var vis = def.show || [0, dur];
        var mv = def.move || vis;
        var p = mv[1] > mv[0] ? clamp01((t - mv[0]) / (mv[1] - mv[0])) : 1;
        return samplePolyline(coords, p).lngLat;
      }
      if (Array.isArray(def.lngLat)) return def.lngLat;
      if (typeof def.site === 'string' && sitesById[def.site]) return sitesById[def.site].lngLat;
      return null;
    }

    function zoomAt(t) {
      var shots = story.shots || [];
      if (!shots.length) return 10;
      var z = shots[0].zoom != null ? shots[0].zoom : 10;
      for (var i = 0; i < shots.length; i++) {
        if (t >= shots[i].t && shots[i].zoom != null) z = shots[i].zoom;
      }
      return z;
    }

    function pitchAt(t) {
      var shots = story.shots || [];
      if (!shots.length) return 60;
      var p = shots[0].pitch || 0;
      for (var i = 0; i < shots.length; i++) {
        if (t >= shots[i].t) p = shots[i].pitch || 0;
      }
      return p;
    }

    var solids = scene3d.actors.filter(function (a) {
      var b = MODEL_BOUNDS[a.kind] || { r: 0.7 };
      return !b.nonSolid && !b.airborne && !a.allowOverlap;
    });

    var seenPairs = {};
    var collisions = [];
    for (var t = 0; t <= dur + 1e-6; t += step) {
      var tt = Math.min(dur, Number(t.toFixed(3)));
      var p = pitchAt(tt);
      if (p < 18) continue;
      var z = zoomAt(tt);
      var active = [];
      for (var i = 0; i < solids.length; i++) {
        var a = solids[i];
        var w = a.show || [0, dur];
        if (!(tt >= w[0] && (tt < w[1] || (tt === dur && w[1] === dur)))) continue;
        var pos = resolvePos(a, tt);
        if (!pos) continue;
        var bd = MODEL_BOUNDS[a.kind] || { r: 0.7 };
        var sc = adaptiveScaleMeters(z, a.meters, a.scale || 1);
        active.push({ id: a.id, kind: a.kind, pos: pos, rM: bd.r * sc * (a.collisionScale || 0.82) });
      }
      for (var m = 0; m < active.length; m++) {
        for (var n = m + 1; n < active.length; n++) {
          var A = active[m];
          var B = active[n];
          var minD = A.rM + B.rM;
          var d = haversineMeters(A.pos, B.pos);
          if (d < minD) {
            var pk = A.id < B.id ? (A.id + '|' + B.id) : (B.id + '|' + A.id);
            if (!seenPairs[pk] || (minD - d) > seenPairs[pk].overlapMeters) {
              seenPairs[pk] = {
                t: tt,
                a: A.id,
                b: B.id,
                distMeters: Math.round(d),
                minDistMeters: Math.round(minD),
                overlapMeters: Math.round(minD - d),
              };
            }
          }
        }
      }
    }
    Object.keys(seenPairs).forEach(function (k) { collisions.push(seenPairs[k]); });
    collisions.sort(function (x, y) { return x.t - y.t; });
    return { ok: collisions.length === 0, collisions: collisions };
  }

  /** 采样经纬度折线上的位置与方位角（弧度，0=正北，顺时针） */
  function samplePolyline(coords, progress) {
    if (!coords || !coords.length) return { lngLat: [0, 0], bearingRad: 0, segIndex: 0 };
    if (coords.length === 1) return { lngLat: coords[0], bearingRad: 0, segIndex: 0 };
    var p = clamp01(progress);
    var lens = [0];
    var total = 0;
    for (var i = 1; i < coords.length; i++) {
      var dx = coords[i][0] - coords[i - 1][0];
      var dy = coords[i][1] - coords[i - 1][1];
      total += Math.hypot(dx, dy);
      lens.push(total);
    }
    if (total <= 1e-12) return { lngLat: coords[0], bearingRad: 0, segIndex: 0 };
    var target = total * p;
    var idx = 1;
    while (idx < lens.length - 1 && lens[idx] < target) idx++;
    var segLen = Math.max(1e-12, lens[idx] - lens[idx - 1]);
    var k = clamp01((target - lens[idx - 1]) / segLen);
    var a = coords[idx - 1];
    var b = coords[idx];
    var lng = a[0] + (b[0] - a[0]) * k;
    var lat = a[1] + (b[1] - a[1]) * k;
    var cosLat = Math.cos(((a[1] + b[1]) * 0.5 * Math.PI) / 180);
    var east = (b[0] - a[0]) * cosLat;
    var north = b[1] - a[1];
    var bearingRad = Math.atan2(east, north);
    return { lngLat: [lng, lat], bearingRad: bearingRad, segIndex: idx - 1 };
  }

  /** 将折线重采样为等间距点列（用于 3D 铁轨/城墙动态建造） */
  function resamplePolyline(coords, stepCount) {
    if (!coords || coords.length < 2) return coords || [];
    var n = Math.max(2, Math.floor(stepCount));
    var out = [];
    for (var i = 0; i <= n; i++) {
      out.push(samplePolyline(coords, i / n));
    }
    return out;
  }

  /** 计算视口自适应米制尺度（保证远景可读、深入地形 zoom 10-12 时贴合真实山谷与峡湾比例） */
  function adaptiveScaleMeters(zoom, baseMeters, screenFactor) {
    var z = zoom != null ? zoom : 6;
    if (baseMeters != null && baseMeters > 0) return baseMeters;
    var sf = screenFactor != null ? screenFactor : 1;
    // zoom<=7 按温和比例缩放；深入地形 zoom>=9 时更贴近真实山谷尺度（约 1/2^z）
    if (z >= 9) {
      return 3400 * sf * Math.pow(2, (9 - z) * 0.92);
    }
    return 16000 * sf * Math.pow(2, (6 - z) * 0.78);
  }

  // ── 3. 统一美术材质、墨线与接触阴影工坊 ─────────────────────────
  var shadowTexCache = {};

  function getContactShadowTexture(THREE, rgba) {
    if (shadowTexCache[rgba]) return shadowTexCache[rgba];
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, rgba || 'rgba(30,20,10,0.40)');
    g.addColorStop(0.55, rgba ? rgba.replace(/[\d.]+\)$/, '0.20)') : 'rgba(30,20,10,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    shadowTexCache[rgba] = tex;
    return tex;
  }

  function addContactShadow(THREE, group, rx, rz, palette, yOffset) {
    var tex = getContactShadowTexture(THREE, palette.shadow);
    if (!tex) return null;
    var geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
    var mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    var m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = yOffset != null ? yOffset : 0.015;
    m.renderOrder = -1;
    group.add(m);
    return m;
  }

  function matteMat(THREE, hex, opts) {
    opts = opts || {};
    return new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.roughness != null ? opts.roughness : 0.82,
      metalness: opts.metalness != null ? opts.metalness : 0.06,
      emissive: opts.emissive != null ? opts.emissive : hex,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 0.07,
      flatShading: opts.flatShading !== false,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
      side: opts.side != null ? opts.side : THREE.FrontSide,
    });
  }

  function metalMat(THREE, hex, opts) {
    opts = opts || {};
    return new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.roughness != null ? opts.roughness : 0.42,
      metalness: opts.metalness != null ? opts.metalness : 0.52,
      emissive: hex,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 0.08,
      flatShading: !!opts.flatShading,
    });
  }

  function glowMat(THREE, hex, intensity) {
    return new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: intensity != null ? intensity : 0.85,
      roughness: 0.35,
      metalness: 0.05,
    });
  }

  function addInkEdges(THREE, mesh, palette, threshold, opacity) {
    if (!mesh || !mesh.geometry) return;
    try {
      var eg = new THREE.EdgesGeometry(mesh.geometry, threshold != null ? threshold : 26);
      var lm = new THREE.LineBasicMaterial({
        color: palette.ink,
        transparent: true,
        opacity: opacity != null ? opacity : palette.inkOpacity,
      });
      var seg = new THREE.LineSegments(eg, lm);
      mesh.add(seg);
    } catch (e) {
      /* ignore */
    }
  }

  function addPart(THREE, parent, geo, mat, pos, rot, palette, inkThreshold) {
    var m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (palette && inkThreshold !== false) addInkEdges(THREE, m, palette, inkThreshold != null ? inkThreshold : 28);
    parent.add(m);
    return m;
  }

  // ── 4. 14 类雕塑级精美 3D 微缩模型构建器（Y-up，标准跨度 ~2.0）───

  /** 1) 精雕蒸汽机车 + 煤水车 + 拱顶客/货车厢 + 立体蒸汽云（朝 -Z 行进） */
  function buildTrain(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var primary = parseHexColor(opts.color, palette.primary);
    var mMetal = metalMat(THREE, palette.metal, { roughness: 0.44, metalness: 0.48 });
    var mBrass = metalMat(THREE, palette.brass, { roughness: 0.34, metalness: 0.62 });
    var mRed = matteMat(THREE, primary, { roughness: 0.72 });
    var mWood = matteMat(THREE, palette.wood, { roughness: 0.84 });
    var mRoof = matteMat(THREE, palette.stoneDark, { roughness: 0.8 });
    var mGlow = glowMat(THREE, palette.windowGlow, 0.9);
    var mCoal = matteMat(THREE, 0x23201e, { roughness: 0.95 });
    var mSteam = matteMat(THREE, 0xf7f2e8, { roughness: 0.96, transparent: true, opacity: 0.84, flatShading: false });

    var cars = opts.cars != null ? Math.max(0, Math.min(3, opts.cars)) : 2;
    addContactShadow(THREE, root, 0.62, 1.35 + cars * 0.62, palette);

    var loco = new THREE.Group();
    // 底盘与车架
    addPart(THREE, loco, new THREE.BoxGeometry(0.56, 0.14, 1.56), mRed, [0, 0.24, 0], null, palette, 30);
    addPart(THREE, loco, new THREE.BoxGeometry(0.62, 0.08, 0.14), mRed, [0, 0.24, -0.82], null, palette, 30);
    // 缓冲器（黄铜）
    [-0.18, 0.18].forEach(function (bx) {
      addPart(THREE, loco, new THREE.CylinderGeometry(0.045, 0.045, 0.08, 8), mBrass, [bx, 0.25, -0.92], [Math.PI / 2, 0, 0], palette, false);
    });
    // 排障器（牛挡，斜楔形）
    var cow = new THREE.ConeGeometry(0.28, 0.34, 4);
    addPart(THREE, loco, cow, mMetal, [0, 0.14, -0.92], [-Math.PI / 2.2, Math.PI / 4, 0], palette, 24);

    // 主锅炉（卧式圆柱 + 烟箱盖 + 3 道黄铜箍环）
    addPart(THREE, loco, new THREE.CylinderGeometry(0.24, 0.24, 1.02, 14), mMetal, [0, 0.52, -0.22], [Math.PI / 2, 0, 0], palette, 38);
    addPart(THREE, loco, new THREE.SphereGeometry(0.23, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mMetal, [0, 0.52, -0.73], [-Math.PI / 2, 0, 0], palette, false);
    addPart(THREE, loco, new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), mBrass, [0, 0.56, -0.88], [Math.PI / 2, 0, 0], palette, false);
    // 车头暖光大灯
    addPart(THREE, loco, new THREE.CylinderGeometry(0.065, 0.065, 0.08, 10), mBrass, [0, 0.78, -0.68], [Math.PI / 2, 0, 0], palette, false);
    addPart(THREE, loco, new THREE.CircleGeometry(0.055, 10), mGlow, [0, 0.78, -0.73], [0, Math.PI, 0], null, false);
    [-0.52, -0.18, 0.14].forEach(function (bz) {
      addPart(THREE, loco, new THREE.TorusGeometry(0.246, 0.018, 6, 16), mBrass, [0, 0.52, bz], [0, 0, 0], null, false);
    });
    // 两侧黄铜扶手栏杆
    [-0.27, 0.27].forEach(function (hx) {
      addPart(THREE, loco, new THREE.CylinderGeometry(0.012, 0.012, 0.96, 6), mBrass, [hx, 0.62, -0.22], [Math.PI / 2, 0, 0], null, false);
    });
    // 蒸汽包与沙箱
    addPart(THREE, loco, new THREE.CylinderGeometry(0.11, 0.12, 0.16, 10), mBrass, [0, 0.80, -0.14], null, palette, 35);
    addPart(THREE, loco, new THREE.SphereGeometry(0.11, 10, 6), mBrass, [0, 0.88, -0.14], null, null, false);
    addPart(THREE, loco, new THREE.CylinderGeometry(0.09, 0.10, 0.13, 10), mMetal, [0, 0.78, 0.10], null, palette, 35);

    // 喇叭口高烟囱（LatheGeometry 车削轮廓）
    var stackPts = [
      new THREE.Vector2(0.05, 0),
      new THREE.Vector2(0.065, 0.12),
      new THREE.Vector2(0.075, 0.28),
      new THREE.Vector2(0.12, 0.42),
      new THREE.Vector2(0.10, 0.45),
      new THREE.Vector2(0.055, 0.40),
    ];
    addPart(THREE, loco, new THREE.LatheGeometry(stackPts, 12), mMetal, [0, 0.70, -0.56], null, palette, 36);
    addPart(THREE, loco, new THREE.TorusGeometry(0.105, 0.016, 6, 12), mBrass, [0, 1.13, -0.56], [Math.PI / 2, 0, 0], null, false);

    // 驾驶室（带暖光窗 + 拱形屋檐）
    addPart(THREE, loco, new THREE.BoxGeometry(0.60, 0.58, 0.50), mRed, [0, 0.60, 0.52], null, palette, 26);
    addPart(THREE, loco, new THREE.BoxGeometry(0.68, 0.09, 0.60), mRoof, [0, 0.92, 0.52], null, palette, 26);
    // 两侧暖黄亮窗
    [-0.305, 0.305].forEach(function (wx) {
      addPart(THREE, loco, new THREE.PlaneGeometry(0.24, 0.22), mGlow, [wx, 0.68, 0.52], [0, wx > 0 ? Math.PI / 2 : -Math.PI / 2, 0], null, false);
    });

    // 红色动轮 + 金属连杆
    var wheelZs = [-0.54, -0.14, 0.26, 0.60];
    var wheelRs = [0.14, 0.20, 0.20, 0.16];
    var wheels = [];
    for (var wi = 0; wi < wheelZs.length; wi++) {
      var wr = wheelRs[wi];
      [-0.30, 0.30].forEach(function (wx) {
        var w = addPart(THREE, loco, new THREE.CylinderGeometry(wr, wr, 0.055, 12), mRed, [wx, wr, wheelZs[wi]], [0, 0, Math.PI / 2], palette, 38);
        addPart(THREE, w, new THREE.CylinderGeometry(wr * 0.4, wr * 0.4, 0.07, 8), mBrass, [0, 0, 0], null, null, false);
        wheels.push(w);
      });
    }
    [-0.335, 0.335].forEach(function (rx) {
      addPart(THREE, loco, new THREE.BoxGeometry(0.025, 0.04, 0.86), mBrass, [rx, 0.18, 0.06], null, null, false);
    });
    root.add(loco);

    // 煤水车
    var tenderZ = 1.24;
    addPart(THREE, root, new THREE.BoxGeometry(0.54, 0.38, 0.72), mMetal, [0, 0.38, tenderZ], null, palette, 26);
    addPart(THREE, root, new THREE.BoxGeometry(0.58, 0.07, 0.76), mRed, [0, 0.20, tenderZ], null, palette, 28);
    addPart(THREE, root, new THREE.DodecahedronGeometry(0.24, 0), mCoal, [0, 0.62, tenderZ], [0.2, 0.5, 0], palette, false);
    [-0.22, 0.22].forEach(function (dz) {
      [-0.28, 0.28].forEach(function (wx) {
        addPart(THREE, root, new THREE.CylinderGeometry(0.12, 0.12, 0.05, 10), mRed, [wx, 0.12, tenderZ + dz], [0, 0, Math.PI / 2], palette, false);
      });
    });

    // 后续拱顶客/货车厢（ExtrudeGeometry 精确弧形屋檐 + 天窗脊）
    var roofShape = new THREE.Shape();
    roofShape.moveTo(-0.33, 0);
    roofShape.quadraticCurveTo(0, 0.16, 0.33, 0);
    roofShape.lineTo(0.33, -0.04);
    roofShape.lineTo(-0.33, -0.04);
    roofShape.closePath();
    var carRoofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1.06, bevelEnabled: false });
    carRoofGeo.translate(0, 0, -0.53);

    for (var ci = 0; ci < cars; ci++) {
      var cz = 2.26 + ci * 1.18;
      var carMat = ci % 2 === 0 ? mWood : matteMat(THREE, palette.roofAlt, { roughness: 0.78 });
      // 车厢底盘与连接钩
      addPart(THREE, root, new THREE.BoxGeometry(0.58, 0.07, 1.02), mRed, [0, 0.21, cz], null, palette, 28);
      addPart(THREE, root, new THREE.BoxGeometry(0.14, 0.05, 0.24), mMetal, [0, 0.22, cz - 0.58], null, null, false);
      // 车厢厢体
      addPart(THREE, root, new THREE.BoxGeometry(0.56, 0.44, 0.98), carMat, [0, 0.45, cz], null, palette, 26);
      // 精确拱形屋顶 + 天窗脊
      addPart(THREE, root, carRoofGeo, mRoof, [0, 0.69, cz], null, palette, 30);
      addPart(THREE, root, new THREE.BoxGeometry(0.24, 0.08, 0.86), mRoof, [0, 0.80, cz], null, palette, 28);
      // 暖光车窗排 + 黄铜窗框
      [-0.285, 0.285].forEach(function (wx) {
        [-0.30, 0, 0.30].forEach(function (wz) {
          addPart(THREE, root, new THREE.PlaneGeometry(0.17, 0.17), mGlow, [wx, 0.49, cz + wz], [0, wx > 0 ? Math.PI / 2 : -Math.PI / 2, 0], null, false);
        });
      });
      // 车厢转向架轮
      [-0.30, 0.30].forEach(function (dz) {
        [-0.28, 0.28].forEach(function (wx) {
          addPart(THREE, root, new THREE.CylinderGeometry(0.11, 0.11, 0.05, 10), mMetal, [wx, 0.11, cz + dz], [0, 0, Math.PI / 2], palette, false);
        });
      });
    }

    // 立体飘动蒸汽云（6 团球随 t 循环向后上方升腾）
    var puffs = [];
    for (var pi = 0; pi < 6; pi++) {
      var puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), mSteam.clone());
      puff.position.set(0, 1.24, -0.56);
      root.add(puff);
      puffs.push(puff);
    }

    root.userData.update = function (t) {
      for (var i = 0; i < puffs.length; i++) {
        var ph = (t * 0.85 + i / puffs.length) % 1;
        puffs[i].position.set(
          Math.sin(ph * 6.28 + i) * 0.08 * ph,
          1.22 + ph * 0.72,
          -0.56 + ph * 1.65
        );
        var sc = 0.55 + ph * 1.45;
        puffs[i].scale.set(sc, sc * 0.82, sc);
        puffs[i].material.opacity = (1 - ph) * 0.78;
      }
      for (var j = 0; j < wheels.length; j++) {
        wheels[j].rotation.x = -t * 5.0;
      }
    };
    root.userData.update(0);
    return root;
  }

  /** 2) 精雕战舰 / 破冰船 / 商船（朝 -Z 航行） */
  function buildShip(THREE, palette, opts) {
    opts = opts || {};
    var variant = opts.variant || 'warship'; // warship | icebreaker | merchant
    var root = new THREE.Group();
    var mHull = matteMat(THREE, parseHexColor(opts.color, variant === 'icebreaker' ? palette.secondary : palette.hull), { roughness: 0.72 });
    var mRed = matteMat(THREE, palette.hullRed, { roughness: 0.78 });
    var mDeck = matteMat(THREE, palette.woodLight, { roughness: 0.85 });
    var mSuper = matteMat(THREE, palette.stone, { roughness: 0.78 });
    var mMetal = metalMat(THREE, palette.metal);
    var mBrass = metalMat(THREE, palette.brass);
    var mGlow = glowMat(THREE, palette.windowGlow, 0.85);
    var mWake = matteMat(THREE, 0xf2f7fa, { roughness: 0.9, transparent: true, opacity: 0.62, flatShading: false });

    addContactShadow(THREE, root, 0.65, 1.45, palette, 0.01);

    // 尖首流线船体（ExtrudeGeometry）
    var shape = new THREE.Shape();
    shape.moveTo(0, 1.28);
    shape.quadraticCurveTo(0.38, 0.68, 0.36, -0.78);
    shape.quadraticCurveTo(0.32, -1.16, 0, -1.22);
    shape.quadraticCurveTo(-0.32, -1.16, -0.36, -0.78);
    shape.quadraticCurveTo(-0.38, 0.68, 0, 1.28);

    // 下船体吃水红底
    var redGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    redGeo.rotateX(Math.PI / 2);
    addPart(THREE, root, redGeo, mRed, [0, 0.18, 0], null, palette, 32);

    // 上船舷 + 甲板
    var hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 });
    hullGeo.rotateX(Math.PI / 2);
    addPart(THREE, root, hullGeo, mHull, [0, 0.42, 0], null, palette, 30);

    var deckGeo = new THREE.ShapeGeometry(shape);
    deckGeo.rotateX(-Math.PI / 2);
    addPart(THREE, root, deckGeo, mDeck, [0, 0.45, 0], null, null, false);

    // 多层舰桥
    addPart(THREE, root, new THREE.BoxGeometry(0.42, 0.26, 0.72), mSuper, [0, 0.58, -0.06], null, palette, 26);
    addPart(THREE, root, new THREE.BoxGeometry(0.34, 0.22, 0.42), mSuper, [0, 0.80, -0.14], null, palette, 26);
    addPart(THREE, root, new THREE.BoxGeometry(0.44, 0.08, 0.16), mSuper, [0, 0.90, -0.22], null, palette, 26);
    // 舰桥亮窗
    addPart(THREE, root, new THREE.BoxGeometry(0.36, 0.06, 0.17), mGlow, [0, 0.86, -0.22], null, null, false);

    // 双倾斜烟囱（带金/红识别带）
    [-0.02, 0.28].forEach(function (sz) {
      var stack = addPart(THREE, root, new THREE.CylinderGeometry(0.065, 0.08, 0.42, 10), mMetal, [0, 0.92, sz], [0.14, 0, 0], palette, 36);
      addPart(THREE, stack, new THREE.CylinderGeometry(0.072, 0.074, 0.09, 10), variant === 'icebreaker' ? mBrass : mRed, [0, 0.07, 0], null, null, false);
    });

    // 桅杆与旗帜
    addPart(THREE, root, new THREE.CylinderGeometry(0.018, 0.024, 0.68, 6), mBrass, [0, 1.18, -0.22], null, null, false);
    addPart(THREE, root, new THREE.BoxGeometry(0.28, 0.022, 0.022), mBrass, [0, 1.32, -0.22], null, null, false);
    var flagMat = matteMat(THREE, parseHexColor(opts.flagColor, palette.primary), { roughness: 0.75, side: THREE.DoubleSide });
    var flag = addPart(THREE, root, new THREE.PlaneGeometry(0.24, 0.13), flagMat, [0.12, 1.44, -0.22], null, null, false);

    if (variant === 'warship') {
      // 前后双联装炮塔
      [[-0.66, 0], [0.70, Math.PI]].forEach(function (cfg) {
        var tur = new THREE.Group();
        tur.position.set(0, 0.48, cfg[0]);
        tur.rotation.y = cfg[1];
        addPart(THREE, tur, new THREE.CylinderGeometry(0.14, 0.16, 0.12, 8), mMetal, [0, 0.05, 0], null, palette, 28);
        [-0.045, 0.045].forEach(function (gx) {
          addPart(THREE, tur, new THREE.CylinderGeometry(0.018, 0.022, 0.36, 6), mMetal, [gx, 0.08, -0.22], [Math.PI / 2 - 0.12, 0, 0], null, false);
        });
        root.add(tur);
      });
    } else if (variant === 'icebreaker') {
      // 破冰船后甲板搭载的火车车厢 + 强化船首撞角
      addPart(THREE, root, new THREE.BoxGeometry(0.28, 0.22, 0.56), matteMat(THREE, palette.primary), [0, 0.56, 0.62], null, palette, 26);
      addPart(THREE, root, new THREE.BoxGeometry(0.32, 0.05, 0.58), mSuper, [0, 0.69, 0.62], null, palette, 26);
    }

    // V 形白色尾迹
    var wakeL = addPart(THREE, root, new THREE.PlaneGeometry(0.18, 1.1), mWake, [-0.26, 0.03, 1.42], [-Math.PI / 2, 0, 0.22], null, false);
    var wakeR = addPart(THREE, root, new THREE.PlaneGeometry(0.18, 1.1), mWake, [0.26, 0.03, 1.42], [-Math.PI / 2, 0, -0.22], null, false);

    // 淡黑/白烟团
    var smokeMat = matteMat(THREE, 0xd8d3c9, { transparent: true, opacity: 0.65, flatShading: false });
    var smokes = [];
    for (var si = 0; si < 4; si++) {
      var sm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), smokeMat.clone());
      root.add(sm);
      smokes.push(sm);
    }

    root.userData.update = function (t) {
      root.rotation.z = Math.sin(t * 2.1) * 0.035;
      flag.rotation.y = Math.sin(t * 4.2) * 0.22;
      var wp = 0.85 + Math.sin(t * 3.5) * 0.15;
      wakeL.scale.set(1, wp, 1);
      wakeR.scale.set(1, wp, 1);
      for (var i = 0; i < smokes.length; i++) {
        var ph = (t * 0.6 + i / smokes.length) % 1;
        smokes[i].position.set(Math.sin(ph * 5 + i) * 0.06, 1.16 + ph * 0.55, 0.14 + ph * 1.25);
        var sc = 0.6 + ph * 1.3;
        smokes[i].scale.set(sc, sc * 0.8, sc);
        smokes[i].material.opacity = (1 - ph) * 0.62;
      }
    };
    root.userData.update(0);
    return root;
  }

  /** 3) 俄式洋葱顶大教堂 + 车站钟楼（如莫斯科/哈尔滨/海参崴） */
  function buildCityRu(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mStone = matteMat(THREE, palette.stone);
    var mDark = matteMat(THREE, palette.stoneDark);
    var mRoof = matteMat(THREE, parseHexColor(opts.color, palette.roof));
    var mDomeGold = metalMat(THREE, palette.brass, { roughness: 0.3, metalness: 0.68 });
    var mDomeAlt = matteMat(THREE, palette.secondary, { roughness: 0.55 });
    var mGlow = glowMat(THREE, palette.windowGlow, 0.88);

    addContactShadow(THREE, root, 1.05, 1.05, palette);

    // 阶梯台基
    addPart(THREE, root, new THREE.BoxGeometry(1.56, 0.14, 1.56), mDark, [0, 0.07, 0], null, palette, 28);
    addPart(THREE, root, new THREE.BoxGeometry(1.36, 0.10, 1.36), mStone, [0, 0.19, 0], null, palette, 28);
    // 主建筑方体
    addPart(THREE, root, new THREE.BoxGeometry(1.06, 0.66, 1.06), mStone, [0, 0.56, 0], null, palette, 26);
    // 红色檐口饰带
    addPart(THREE, root, new THREE.BoxGeometry(1.12, 0.08, 1.12), mRoof, [0, 0.90, 0], null, palette, 26);
    // 四面暖光拱窗
    for (var s = 0; s < 4; s++) {
      var ang = (s * Math.PI) / 2;
      var wx = Math.sin(ang) * 0.535;
      var wz = Math.cos(ang) * 0.535;
      addPart(THREE, root, new THREE.PlaneGeometry(0.24, 0.30), mGlow, [wx, 0.56, wz], [0, ang, 0], null, false);
    }

    // 车削洋葱头圆顶函数
    var onionPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.14, 0.04),
      new THREE.Vector2(0.24, 0.16),
      new THREE.Vector2(0.22, 0.28),
      new THREE.Vector2(0.10, 0.42),
      new THREE.Vector2(0.02, 0.54),
      new THREE.Vector2(0.0, 0.64),
    ];
    var onionGeo = new THREE.LatheGeometry(onionPts, 14);

    // 中央高塔 + 金色大洋葱顶
    addPart(THREE, root, new THREE.CylinderGeometry(0.24, 0.27, 0.56, 12), mStone, [0, 1.18, 0], null, palette, 36);
    addPart(THREE, root, new THREE.TorusGeometry(0.25, 0.024, 6, 14), mRoof, [0, 1.44, 0], [Math.PI / 2, 0, 0], null, false);
    var bigDome = addPart(THREE, root, onionGeo, mDomeGold, [0, 1.44, 0], null, palette, 40);
    bigDome.scale.set(1.25, 1.25, 1.25);

    // 四角小塔 + 蓝/红洋葱顶
    [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]].forEach(function (c, i) {
      addPart(THREE, root, new THREE.CylinderGeometry(0.13, 0.14, 0.36, 10), mStone, [c[0], 1.08, c[1]], null, palette, 36);
      var dm = addPart(THREE, root, onionGeo, i % 2 === 0 ? mDomeAlt : mRoof, [c[0], 1.25, c[1]], null, palette, 40);
      dm.scale.set(0.68, 0.72, 0.68);
    });

    return root;
  }

  /** 4) 中式飞檐城池 / 关隘 */
  function buildCityCn(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mWall = matteMat(THREE, palette.stone);
    var mDark = matteMat(THREE, palette.stoneDark);
    var mRoof = matteMat(THREE, parseHexColor(opts.color, palette.roofAlt));
    var mWood = matteMat(THREE, palette.primary);
    var mBrass = metalMat(THREE, palette.brass);
    var mGlow = glowMat(THREE, palette.windowGlow, 0.8);

    addContactShadow(THREE, root, 1.1, 1.1, palette);

    // 收分城台基座
    addPart(THREE, root, new THREE.CylinderGeometry(0.86, 1.02, 0.42, 4), mWall, [0, 0.21, 0], [0, Math.PI / 4, 0], palette, 24);
    // 门洞深色凹口
    addPart(THREE, root, new THREE.BoxGeometry(0.32, 0.28, 0.12), matteMat(THREE, palette.ink), [0, 0.14, 0.64], null, null, false);
    // 女墙垛口
    for (var i = -2; i <= 2; i++) {
      addPart(THREE, root, new THREE.BoxGeometry(0.14, 0.10, 0.08), mDark, [i * 0.25, 0.46, 0.58], null, palette, 28);
      addPart(THREE, root, new THREE.BoxGeometry(0.14, 0.10, 0.08), mDark, [i * 0.25, 0.46, -0.58], null, palette, 28);
    }
    // 一层红柱大殿
    addPart(THREE, root, new THREE.BoxGeometry(0.84, 0.34, 0.64), mWood, [0, 0.59, 0], null, palette, 26);
    addPart(THREE, root, new THREE.PlaneGeometry(0.46, 0.18), mGlow, [0, 0.58, 0.325], null, null, false);
    // 重檐歇山顶（下檐 + 上檐 + 脊饰）
    var roof1 = addPart(THREE, root, new THREE.ConeGeometry(0.76, 0.30, 4), mRoof, [0, 0.88, 0], [0, Math.PI / 4, 0], palette, 24);
    roof1.scale.set(1.12, 1, 0.86);
    addPart(THREE, root, new THREE.BoxGeometry(0.56, 0.22, 0.40), mWood, [0, 1.02, 0], null, palette, 26);
    var roof2 = addPart(THREE, root, new THREE.ConeGeometry(0.58, 0.34, 4), mRoof, [0, 1.26, 0], [0, Math.PI / 4, 0], palette, 24);
    roof2.scale.set(1.16, 1, 0.82);
    // 屋脊金饰
    addPart(THREE, root, new THREE.BoxGeometry(0.42, 0.06, 0.06), mBrass, [0, 1.43, 0], null, palette, false);
    return root;
  }

  /** 5) 海岸炮台要塞（如旅顺口） */
  function buildFort(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mStone = matteMat(THREE, palette.stoneDark);
    var mTop = matteMat(THREE, palette.stone);
    var mMetal = metalMat(THREE, palette.metal);
    var mFlag = matteMat(THREE, parseHexColor(opts.color, palette.primary), { side: THREE.DoubleSide });
    var mBrass = metalMat(THREE, palette.brass);

    addContactShadow(THREE, root, 1.08, 1.08, palette);

    // 八角斜坡要塞堡垒
    addPart(THREE, root, new THREE.CylinderGeometry(0.76, 0.98, 0.38, 8), mStone, [0, 0.19, 0], null, palette, 24);
    addPart(THREE, root, new THREE.CylinderGeometry(0.68, 0.72, 0.10, 8), mTop, [0, 0.42, 0], null, palette, 26);
    // 4 个角堡棱台
    for (var i = 0; i < 4; i++) {
      var a = (i * Math.PI) / 2 + Math.PI / 4;
      addPart(THREE, root, new THREE.CylinderGeometry(0.22, 0.28, 0.44, 6), mStone, [Math.cos(a) * 0.68, 0.22, Math.sin(a) * 0.68], null, palette, 26);
    }
    // 中央旋转海岸重炮塔
    var turret = new THREE.Group();
    turret.position.set(0, 0.48, 0);
    turret.rotation.y = -2.35;
    addPart(THREE, turret, new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mMetal, [0, 0, 0], null, palette, 36);
    [-0.07, 0.07].forEach(function (gx) {
      addPart(THREE, turret, new THREE.CylinderGeometry(0.032, 0.042, 0.68, 8), mMetal, [gx, 0.18, -0.34], [Math.PI / 2 - 0.24, 0, 0], palette, false);
    });
    root.add(turret);
    // 旗杆与军旗
    addPart(THREE, root, new THREE.CylinderGeometry(0.02, 0.024, 0.72, 6), mBrass, [0.46, 0.78, 0.34], null, null, false);
    var flag = addPart(THREE, root, new THREE.PlaneGeometry(0.32, 0.18), mFlag, [0.62, 1.02, 0.34], null, null, false);
    root.userData.update = function (t) {
      flag.rotation.y = Math.sin(t * 4.5) * 0.25;
      turret.rotation.y = -2.35 + Math.sin(t * 0.7) * 0.35;
    };
    return root;
  }

  /** 6) 近代工业厂房 / 矿场（锯齿采光屋顶 + 双高烟囱 + 升腾烟云） */
  function buildFactory(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mBrick = matteMat(THREE, parseHexColor(opts.color, palette.roof));
    var mRoof = matteMat(THREE, palette.metalLight);
    var mStone = matteMat(THREE, palette.stoneDark);
    var mGlow = glowMat(THREE, palette.windowGlow, 0.85);

    addContactShadow(THREE, root, 1.05, 0.92, palette);

    // 锯齿状厂房剖面 ExtrudeGeometry
    var s = new THREE.Shape();
    s.moveTo(-0.72, 0);
    s.lineTo(0.72, 0);
    s.lineTo(0.72, 0.42);
    s.lineTo(0.42, 0.64);
    s.lineTo(0.42, 0.44);
    s.lineTo(0.06, 0.64);
    s.lineTo(0.06, 0.44);
    s.lineTo(-0.30, 0.64);
    s.lineTo(-0.30, 0.44);
    s.lineTo(-0.72, 0.64);
    s.closePath();
    var hallGeo = new THREE.ExtrudeGeometry(s, { depth: 0.74, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
    hallGeo.translate(0, 0.06, -0.37);
    addPart(THREE, root, hallGeo, mBrick, [0, 0, 0.12], null, palette, 24);
    addPart(THREE, root, new THREE.BoxGeometry(1.56, 0.08, 0.92), mStone, [0, 0.04, 0.10], null, palette, 28);
    // 发光窗条
    [-0.42, 0, 0.42].forEach(function (wx) {
      addPart(THREE, root, new THREE.PlaneGeometry(0.24, 0.20), mGlow, [wx, 0.28, 0.51], null, null, false);
    });
    // 双高耸砖烟囱
    var stacks = [[-0.46, -0.44], [-0.14, -0.44]];
    stacks.forEach(function (st) {
      addPart(THREE, root, new THREE.CylinderGeometry(0.065, 0.105, 1.24, 10), mBrick, [st[0], 0.62, st[1]], null, palette, 36);
      addPart(THREE, root, new THREE.CylinderGeometry(0.078, 0.082, 0.09, 10), mRoof, [st[0], 1.06, st[1]], null, null, false);
    });
    // 储罐
    addPart(THREE, root, new THREE.CylinderGeometry(0.22, 0.22, 0.44, 12), mRoof, [0.46, 0.26, -0.42], null, palette, 36);

    var smokeMat = matteMat(THREE, 0xeae4d8, { transparent: true, opacity: 0.72, flatShading: false });
    var puffs = [];
    for (var i = 0; i < 4; i++) {
      var p = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), smokeMat.clone());
      root.add(p);
      puffs.push(p);
    }
    root.userData.update = function (t) {
      for (var i = 0; i < puffs.length; i++) {
        var ph = (t * 0.55 + i / puffs.length) % 1;
        var st = stacks[i % 2];
        puffs[i].position.set(st[0] + ph * 0.35, 1.28 + ph * 0.65, st[1] - ph * 0.22);
        var sc = 0.65 + ph * 1.3;
        puffs[i].scale.set(sc, sc * 0.85, sc);
        puffs[i].material.opacity = (1 - ph) * 0.68;
      }
    };
    root.userData.update(0);
    return root;
  }

  /** 7) 施工/行军营地（3 顶 A 字帆布帐篷 + 篝火） */
  function buildCamp(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mCanvas = matteMat(THREE, palette.canvas);
    var mWood = matteMat(THREE, palette.wood);
    var mAccent = matteMat(THREE, parseHexColor(opts.color, palette.primary));
    var mFlame = glowMat(THREE, 0xff8c2b, 1.1);

    addContactShadow(THREE, root, 0.95, 0.95, palette);

    function tent(x, z, ry, sc) {
      var g = new THREE.Group();
      var s = new THREE.Shape();
      s.moveTo(-0.28, 0);
      s.lineTo(0.28, 0);
      s.lineTo(0, 0.36);
      s.closePath();
      var geo = new THREE.ExtrudeGeometry(s, { depth: 0.48, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
      geo.translate(0, 0, -0.24);
      addPart(THREE, g, geo, mCanvas, [0, 0, 0], null, palette, 26);
      addPart(THREE, g, new THREE.BoxGeometry(0.04, 0.05, 0.54), mAccent, [0, 0.37, 0], null, null, false);
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      g.scale.setScalar(sc);
      root.add(g);
    }
    tent(-0.42, -0.22, 0.45, 1.08);
    tent(0.44, -0.18, -0.55, 0.96);
    tent(0.02, 0.42, 3.05, 0.92);

    // 中央石圈篝火
    addPart(THREE, root, new THREE.TorusGeometry(0.14, 0.035, 6, 8), matteMat(THREE, palette.stoneDark), [0, 0.04, 0.02], [Math.PI / 2, 0, 0], palette, false);
    addPart(THREE, root, new THREE.CylinderGeometry(0.03, 0.03, 0.24, 6), mWood, [0, 0.06, 0.02], [0.4, 0.2, 1.2], null, false);
    var flame = addPart(THREE, root, new THREE.ConeGeometry(0.09, 0.24, 6), mFlame, [0, 0.18, 0.02], null, null, false);
    root.userData.update = function (t) {
      var s = 0.88 + Math.sin(t * 9.0) * 0.16;
      flame.scale.set(1, s, 1);
    };
    return root;
  }

  /** 8) 风格化多层针叶林丛（泰加林 / 山地森林） */
  function buildForest(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mTrunk = matteMat(THREE, palette.wood);
    var mLeaf1 = matteMat(THREE, parseHexColor(opts.color, palette.foliage));
    var mLeaf2 = matteMat(THREE, palette.foliageAlt);
    var mSnow = opts.snow ? matteMat(THREE, palette.ice) : null;

    addContactShadow(THREE, root, 0.96, 0.96, palette);

    var trees = [
      [0, 0, 1.15, 0],
      [-0.48, -0.24, 0.92, 1],
      [0.46, -0.20, 0.98, 0],
      [-0.32, 0.44, 0.85, 1],
      [0.36, 0.38, 0.82, 0],
      [0.05, -0.54, 0.78, 1],
    ];
    trees.forEach(function (tr) {
      var g = new THREE.Group();
      var sc = tr[2];
      var mL = tr[3] === 0 ? mLeaf1 : mLeaf2;
      addPart(THREE, g, new THREE.CylinderGeometry(0.04, 0.065, 0.30, 6), mTrunk, [0, 0.15, 0], null, palette, false);
      addPart(THREE, g, new THREE.ConeGeometry(0.30, 0.42, 7), mL, [0, 0.44, 0], null, palette, 30);
      addPart(THREE, g, new THREE.ConeGeometry(0.24, 0.38, 7), mL, [0, 0.68, 0], null, palette, 30);
      addPart(THREE, g, new THREE.ConeGeometry(0.17, 0.34, 7), mSnow || mL, [0, 0.90, 0], null, palette, 30);
      g.position.set(tr[0], 0, tr[1]);
      g.scale.setScalar(sc);
      root.add(g);
    });
    return root;
  }

  /** 9) 风格化编队小人 / 军阵 / 施工队（支持阵营色、迈步动画、旗手与动态减员变灰） */
  function buildColumn(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var count = Math.max(3, Math.min(60, opts.count || 12));
    var cols = opts.cols || (count >= 16 ? 4 : 3);
    var rows = Math.ceil(count / cols);
    var colHex = parseHexColor(opts.color, palette.primary);
    var mAlive = matteMat(THREE, colHex, { roughness: 0.72 });
    var mGhost = matteMat(THREE, 0x9c9890, { roughness: 0.9, transparent: true, opacity: 0.34 });
    var mBrass = metalMat(THREE, palette.brass);
    var mMetal = metalMat(THREE, palette.metal);

    addContactShadow(THREE, root, cols * 0.24 + 0.2, rows * 0.26 + 0.2, palette);

    var soldiers = [];
    for (var i = 0; i < count; i++) {
      var r = Math.floor(i / cols);
      var c = i % cols;
      var sx = (c - (cols - 1) * 0.5) * 0.36;
      var sz = (r - (rows - 1) * 0.5) * 0.42;

      var s = new THREE.Group();
      var matBody = mAlive.clone();
      // 身体大衣锥体
      var body = addPart(THREE, s, new THREE.CylinderGeometry(0.068, 0.115, 0.32, 8), matBody, [0, 0.30, 0], null, palette, 42);
      // 头部 + 头盔
      var head = addPart(THREE, s, new THREE.SphereGeometry(0.075, 8, 6), matBody, [0, 0.54, 0], null, null, false);
      var helm = addPart(THREE, s, new THREE.SphereGeometry(0.088, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), matBody, [0, 0.56, 0], null, palette, 42);
      // 双腿（可迈步）
      var legL = addPart(THREE, s, new THREE.CylinderGeometry(0.028, 0.024, 0.18, 6), matBody, [-0.042, 0.09, 0], null, null, false);
      var legR = addPart(THREE, s, new THREE.CylinderGeometry(0.028, 0.024, 0.18, 6), matBody, [0.042, 0.09, 0], null, null, false);
      // 斜持步枪/工具
      var gear = addPart(THREE, s, new THREE.CylinderGeometry(0.012, 0.012, 0.46, 5), mMetal, [0.09, 0.40, -0.04], [0.35, 0, -0.22], null, false);

      s.position.set(sx, 0, sz);
      root.add(s);
      soldiers.push({ group: s, mat: matBody, legL: legL, legR: legR, gear: gear, body: body, head: head, helm: helm, phase: i * 0.65 });
    }

    // 排头军旗
    var flagPole = addPart(THREE, root, new THREE.CylinderGeometry(0.016, 0.02, 0.88, 6), mBrass, [0, 0.44, -((rows - 1) * 0.21) - 0.22], null, null, false);
    var flag = addPart(THREE, root, new THREE.PlaneGeometry(0.30, 0.17), matteMat(THREE, colHex, { side: THREE.DoubleSide }), [0.15, 0.78, flagPole.position.z], null, null, false);

    root.userData.update = function (t, aliveRatio) {
      var ratio = aliveRatio != null ? clamp01(aliveRatio) : 1;
      var aliveCount = Math.round(soldiers.length * ratio);
      flag.rotation.y = Math.sin(t * 4.5) * 0.26;
      for (var i = 0; i < soldiers.length; i++) {
        var sd = soldiers[i];
        var alive = i < aliveCount;
        var stride = alive ? Math.sin(t * 6.5 + sd.phase) : 0;
        sd.legL.rotation.x = stride * 0.45;
        sd.legR.rotation.x = -stride * 0.45;
        sd.group.position.y = alive ? Math.abs(stride) * 0.03 : 0;
        sd.mat.color.setHex(alive ? colHex : mGhost.color.getHex());
        sd.mat.transparent = !alive;
        sd.mat.opacity = alive ? 1 : 0.32;
        sd.gear.visible = alive;
      }
    };
    root.userData.update(0, 1);
    return root;
  }

  /** 10) 精致低模坦克 */
  function buildTank(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mArmor = matteMat(THREE, parseHexColor(opts.color, palette.secondary), { roughness: 0.72 });
    var mTrack = metalMat(THREE, palette.metal, { roughness: 0.6 });
    var mBrass = metalMat(THREE, palette.brass);

    addContactShadow(THREE, root, 0.62, 0.85, palette);
    // 左右履带
    [-0.34, 0.34].forEach(function (tx) {
      addPart(THREE, root, new THREE.BoxGeometry(0.18, 0.24, 1.18), mTrack, [tx, 0.14, 0], null, palette, 28);
    });
    // 倾斜装甲车体
    addPart(THREE, root, new THREE.BoxGeometry(0.58, 0.22, 1.06), mArmor, [0, 0.24, 0.02], null, palette, 26);
    addPart(THREE, root, new THREE.CylinderGeometry(0.16, 0.22, 0.20, 8), mArmor, [0, 0.44, -0.04], null, palette, 28);
    // 炮管 + 车长塔
    addPart(THREE, root, new THREE.CylinderGeometry(0.028, 0.036, 0.78, 8), mTrack, [0, 0.46, -0.48], [Math.PI / 2, 0, 0], palette, false);
    addPart(THREE, root, new THREE.CylinderGeometry(0.08, 0.09, 0.07, 8), mBrass, [0.06, 0.56, 0.04], null, null, false);
    return root;
  }

  /** 11) 牵引火炮 */
  function buildArtillery(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mGun = matteMat(THREE, parseHexColor(opts.color, palette.secondary));
    var mMetal = metalMat(THREE, palette.metal);
    addContactShadow(THREE, root, 0.55, 0.68, palette);
    [-0.30, 0.30].forEach(function (wx) {
      addPart(THREE, root, new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), mMetal, [wx, 0.22, 0], [0, 0, Math.PI / 2], palette, 36);
    });
    // 双驻锄架尾
    [-0.14, 0.14].forEach(function (ax, idx) {
      addPart(THREE, root, new THREE.BoxGeometry(0.06, 0.06, 0.76), mGun, [ax, 0.12, 0.34], [-0.18, idx === 0 ? -0.22 : 0.22, 0], palette, 28);
    });
    // 防盾 + 仰角炮管
    addPart(THREE, root, new THREE.BoxGeometry(0.52, 0.34, 0.05), mGun, [0, 0.32, -0.06], [-0.24, 0, 0], palette, 26);
    var barrel = addPart(THREE, root, new THREE.CylinderGeometry(0.032, 0.046, 0.88, 8), mMetal, [0, 0.40, -0.34], [Math.PI / 2 - 0.32, 0, 0], palette, false);
    root.userData.update = function (t) {
      var recoil = Math.pow(Math.max(0, Math.sin(t * 3.2)), 10) * 0.12;
      barrel.position.z = -0.34 + recoil;
    };
    return root;
  }

  /** 12) 螺旋桨战机 */
  function buildAircraft(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mBody = matteMat(THREE, parseHexColor(opts.color, palette.secondary));
    var mWing = matteMat(THREE, palette.stone);
    var mAccent = matteMat(THREE, palette.primary);
    var mProp = matteMat(THREE, palette.metalLight, { transparent: true, opacity: 0.45 });

    // 机身
    addPart(THREE, root, new THREE.CylinderGeometry(0.06, 0.12, 1.18, 10), mBody, [0, 0.68, 0], [Math.PI / 2, 0, 0], palette, 36);
    // 座舱盖
    addPart(THREE, root, new THREE.SphereGeometry(0.09, 8, 6), glowMat(THREE, palette.ice, 0.35), [0, 0.78, -0.06], null, null, false);
    // 主翼 + 尾翼
    addPart(THREE, root, new THREE.BoxGeometry(1.46, 0.035, 0.30), mWing, [0, 0.66, -0.10], null, palette, 26);
    addPart(THREE, root, new THREE.BoxGeometry(0.48, 0.03, 0.16), mBody, [0, 0.69, 0.46], null, palette, 26);
    addPart(THREE, root, new THREE.BoxGeometry(0.03, 0.24, 0.18), mAccent, [0, 0.80, 0.46], null, palette, 26);
    // 旋转螺旋桨盘
    var prop = addPart(THREE, root, new THREE.CylinderGeometry(0.18, 0.18, 0.015, 12), mProp, [0, 0.68, -0.62], [Math.PI / 2, 0, 0], null, false);
    root.userData.update = function (t) {
      prop.rotation.y = t * 24;
      root.rotation.z = Math.sin(t * 1.8) * 0.08;
    };
    return root;
  }

  /** 13) 多层立体炮火爆炸 + 黑烟柱 + 冲击波环 */
  function buildExplosion(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mCore = glowMat(THREE, 0xfff4b0, 1.45);
    var mFire = glowMat(THREE, 0xff7b1c, 1.05);
    var mCrimson = glowMat(THREE, 0xd83a1a, 0.82);
    var mSmoke = matteMat(THREE, 0x3b3532, { transparent: true, opacity: 0.85, flatShading: true });
    var mRing = glowMat(THREE, 0xffc85a, 0.9);
    mRing.transparent = true;
    mRing.opacity = 0.75;

    addContactShadow(THREE, root, 0.72, 0.72, palette);

    var core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), mCore);
    core.position.y = 0.30;
    root.add(core);

    var fireLobes = [];
    var fireOffsets = [
      [-0.22, 0.26, 0.15, 0.28, mFire],
      [0.24, 0.24, -0.10, 0.27, mFire],
      [0.02, 0.48, -0.06, 0.30, mFire],
      [-0.10, 0.34, 0.24, 0.24, mCrimson],
      [0.16, 0.38, 0.16, 0.25, mCrimson],
      [-0.18, 0.42, -0.18, 0.26, mCrimson],
    ];
    fireOffsets.forEach(function (o) {
      var fl = new THREE.Mesh(new THREE.DodecahedronGeometry(o[3], 0), o[4]);
      fl.position.set(o[0], o[1], o[2]);
      root.add(fl);
      fireLobes.push({ mesh: fl, base: o });
    });

    var smokes = [];
    for (var i = 0; i < 8; i++) {
      var sm = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), mSmoke.clone());
      root.add(sm);
      smokes.push(sm);
    }

    var ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.54, 24), mRing);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    root.add(ring);

    var speed = opts.speed || 0.75;
    root.userData.update = function (t) {
      var cyc = (t * speed) % 1;
      var flash = 0.35 + Math.sin(cyc * Math.PI) * 0.65;
      core.scale.setScalar(0.65 + flash * 0.75);
      for (var fi = 0; fi < fireLobes.length; fi++) {
        var f = fireLobes[fi];
        f.mesh.scale.setScalar(0.62 + flash * 0.72);
        f.mesh.position.set(f.base[0] * (0.75 + flash * 0.35), f.base[1] + flash * 0.15, f.base[2] * (0.75 + flash * 0.35));
      }
      ring.scale.setScalar(0.55 + cyc * 1.65);
      ring.material.opacity = (1 - cyc) * 0.78;
      for (var si = 0; si < smokes.length; si++) {
        var ph = (cyc + si / smokes.length) % 1;
        var ang = si * 0.95 + ph * 1.3;
        smokes[si].position.set(Math.cos(ang) * 0.26 * ph, 0.42 + ph * 1.18, Math.sin(ang) * 0.26 * ph);
        var sc = 0.68 + ph * 1.25;
        smokes[si].scale.setScalar(sc);
        smokes[si].material.opacity = (1 - ph) * 0.80;
      }
    };
    root.userData.update(0.35);
    return root;
  }

  /** 14) 精美 3D 浮雕 SVG 图标立牌棋子（badge3d）：兼容 21 种内置 64×64 SVG 及任意自定义 SVG */
  var badgeTexCache = {};

  function createSvgBadgeTexture(THREE, svgInner, colorHex, palette) {
    var key = colorHex + '|' + palette.id + '|' + svgInner.slice(0, 64) + '|' + svgInner.length;
    if (badgeTexCache[key]) return badgeTexCache[key];
    if (typeof document === 'undefined') return null;

    var c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    var ctx = c.getContext('2d');

    // 绘制精致暖纸/暗金底圆盘 + 内外双环
    ctx.clearRect(0, 0, 256, 256);
    var bgHex = palette.id === 'night' ? '#1f293a' : '#fbf4e4';
    var ringHex = '#' + palette.brass.toString(16).padStart(6, '0');
    var inkHex = '#' + palette.ink.toString(16).padStart(6, '0');

    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fillStyle = bgHex;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = ringHex;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = inkHex;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 1;

    var tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    // 异步将 64×64 SVG 光栅化进中央圆盘（支持浏览器立即绘制与离屏渲染）
    var fullSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="176" height="176" style="color:' +
      colorHex + ';">' + svgInner + '</svg>';
    var img = new Image();
    img.onload = function () {
      ctx.drawImage(img, 40, 40, 176, 176);
      tex.needsUpdate = true;
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(fullSvg);

    badgeTexCache[key] = tex;
    return tex;
  }

  function buildBadge3D(THREE, palette, opts) {
    opts = opts || {};
    var root = new THREE.Group();
    var mBrass = metalMat(THREE, palette.brass, { roughness: 0.34, metalness: 0.65 });
    var mStone = matteMat(THREE, palette.stoneDark);
    var colCss = typeof opts.color === 'string' ? opts.color : ('#' + (parseHexColor(opts.color, palette.primary)).toString(16).padStart(6, '0'));

    addContactShadow(THREE, root, 0.56, 0.56, palette);

    // 阶梯倒角金属棋子底座（LatheGeometry）
    var basePts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.42, 0),
      new THREE.Vector2(0.40, 0.08),
      new THREE.Vector2(0.32, 0.14),
      new THREE.Vector2(0.28, 0.20),
      new THREE.Vector2(0.08, 0.24),
      new THREE.Vector2(0.06, 0.44),
    ];
    addPart(THREE, root, new THREE.LatheGeometry(basePts, 20), mBrass, [0, 0, 0], null, palette, 38);

    // 立体圆盘立牌本体（openEnded 金属侧圈 + 双面浮雕贴图，彻底杜绝远景深度缓冲 Z-fighting）
    var plaque = new THREE.Group();
    plaque.position.set(0, 0.92, 0);
    addPart(THREE, plaque, new THREE.CylinderGeometry(0.54, 0.54, 0.12, 24, 1, true), mBrass, [0, 0, 0], [Math.PI / 2, 0, 0], palette, 38);
    addPart(THREE, plaque, new THREE.TorusGeometry(0.54, 0.038, 8, 24), mBrass, [0, 0, 0.055], null, null, false);
    addPart(THREE, plaque, new THREE.TorusGeometry(0.54, 0.038, 8, 24), mBrass, [0, 0, -0.055], null, null, false);

    // 查 SVG 源（支持 MapStage.SPRITE_SVG 或 opts.svg）
    var svgInner = opts.svg || null;
    if (!svgInner && opts.icon && root && typeof window !== 'undefined' && window.MapStage && window.MapStage.SPRITE_SVG) {
      svgInner = window.MapStage.SPRITE_SVG[opts.icon];
    }
    if (!svgInner && opts.icon && opts.spriteMap && opts.spriteMap[opts.icon]) {
      svgInner = opts.spriteMap[opts.icon];
    }
    if (!svgInner) {
      // 兜底精美星徽 SVG
      svgInner = '<polygon points="32,8 39,24 56,25 43,37 47,54 32,45 17,54 21,37 8,25 25,24" fill="currentColor" stroke="#181410" stroke-width="2.4" stroke-linejoin="round"/>';
    }
    var tex = createSvgBadgeTexture(THREE, svgInner, colCss, palette);
    var faceMat = tex
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      : matteMat(THREE, parseHexColor(colCss, palette.primary));

    var front = new THREE.Mesh(new THREE.CircleGeometry(0.50, 24), faceMat);
    front.position.z = 0.095;
    plaque.add(front);
    var back = new THREE.Mesh(new THREE.CircleGeometry(0.50, 24), faceMat);
    back.position.z = -0.095;
    back.rotation.y = Math.PI;
    plaque.add(back);

    root.add(plaque);
    root.userData.plaque = plaque;
    root.userData.update = function (t) {
      plaque.position.y = 0.92 + Math.sin(t * 2.2) * 0.04;
    };
    return root;
  }

  /** 砖石拱券隧道门（用于 3D 铁轨穿山段） */
  function buildTunnelPortal(THREE, palette) {
    var root = new THREE.Group();
    var mStone = matteMat(THREE, palette.stoneDark);
    var mTrim = matteMat(THREE, palette.stone);
    var mDark = matteMat(THREE, 0x16120f);
    var s = new THREE.Shape();
    s.moveTo(-0.56, 0);
    s.lineTo(-0.56, 0.72);
    s.lineTo(0.56, 0.72);
    s.lineTo(0.56, 0);
    s.lineTo(0.32, 0);
    s.lineTo(0.32, 0.34);
    s.absarc(0, 0.34, 0.32, 0, Math.PI, false);
    s.lineTo(-0.32, 0);
    s.closePath();
    var geo = new THREE.ExtrudeGeometry(s, { depth: 0.42, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    geo.translate(0, 0, -0.21);
    addPart(THREE, root, geo, mStone, [0, 0, 0], null, palette, 24);
    addPart(THREE, root, new THREE.BoxGeometry(1.22, 0.10, 0.50), mTrim, [0, 0.76, 0], null, palette, 26);
    addPart(THREE, root, new THREE.CylinderGeometry(0.30, 0.30, 0.36, 12), mDark, [0, 0.32, 0], [Math.PI / 2, 0, 0], null, false);
    return root;
  }

  /** 钢桁架铁路桥段（用于 3D 铁轨跨江/峡谷段） */
  function buildBridgeSpan(THREE, palette) {
    var root = new THREE.Group();
    var mSteel = metalMat(THREE, palette.metal);
    var mPier = matteMat(THREE, palette.stoneDark);
    // 桥墩
    [-0.78, 0.78].forEach(function (bz) {
      addPart(THREE, root, new THREE.CylinderGeometry(0.24, 0.32, 0.52, 6), mPier, [0, -0.22, bz], null, palette, 28);
    });
    // 桥面
    addPart(THREE, root, new THREE.BoxGeometry(0.62, 0.08, 1.80), mSteel, [0, 0.06, 0], null, palette, 28);
    // 两侧钢桁架斜撑
    [-0.30, 0.30].forEach(function (bx) {
      addPart(THREE, root, new THREE.BoxGeometry(0.04, 0.04, 1.66), mSteel, [bx, 0.48, 0], null, null, false);
      [-0.70, -0.24, 0.24, 0.70].forEach(function (bz) {
        addPart(THREE, root, new THREE.BoxGeometry(0.04, 0.42, 0.04), mSteel, [bx, 0.27, bz], null, null, false);
      });
      [-0.47, 0, 0.47].forEach(function (bz, idx) {
        addPart(THREE, root, new THREE.BoxGeometry(0.03, 0.56, 0.03), mSteel, [bx, 0.27, bz], [idx % 2 === 0 ? 0.68 : -0.68, 0, 0], null, false);
      });
    });
    // 顶部横梁
    [-0.70, 0, 0.70].forEach(function (bz) {
      addPart(THREE, root, new THREE.BoxGeometry(0.62, 0.035, 0.035), mSteel, [0, 0.48, bz], null, null, false);
    });
    return root;
  }

  /** 统一模型工厂 */
  var MODEL_KINDS = [
    'train', 'ship', 'warship', 'icebreaker', 'city-ru', 'city-cn',
    'fort', 'factory', 'camp', 'forest', 'column', 'tank', 'artillery',
    'aircraft', 'explosion', 'badge3d', 'tunnel', 'bridge',
  ];

  function createModel(THREE, kind, palette, opts) {
    opts = opts || {};
    var p = (palette && palette.stone != null) ? palette : resolveTheme(palette);
    switch (kind) {
      case 'train': return buildTrain(THREE, p, opts);
      case 'ship': return buildShip(THREE, p, Object.assign({ variant: 'merchant' }, opts));
      case 'warship': return buildShip(THREE, p, Object.assign({ variant: 'warship' }, opts));
      case 'icebreaker': return buildShip(THREE, p, Object.assign({ variant: 'icebreaker' }, opts));
      case 'city-ru': return buildCityRu(THREE, p, opts);
      case 'city-cn': return buildCityCn(THREE, p, opts);
      case 'fort': return buildFort(THREE, p, opts);
      case 'factory': return buildFactory(THREE, p, opts);
      case 'camp': return buildCamp(THREE, p, opts);
      case 'forest': return buildForest(THREE, p, opts);
      case 'column': return buildColumn(THREE, p, opts);
      case 'tank': return buildTank(THREE, p, opts);
      case 'artillery': return buildArtillery(THREE, p, opts);
      case 'aircraft': return buildAircraft(THREE, p, opts);
      case 'explosion': return buildExplosion(THREE, p, opts);
      case 'badge3d': return buildBadge3D(THREE, p, opts);
      case 'tunnel': return buildTunnelPortal(THREE, p, opts);
      case 'bridge': return buildBridgeSpan(THREE, p, opts);
      default: return buildBadge3D(THREE, p, Object.assign({ icon: kind }, opts));
    }
  }

  /** 3D 灯光配置（按当前主题统一布光） */
  function setupLights(THREE, scene, palette) {
    var amb = new THREE.AmbientLight(palette.ambient, palette.ambientInt);
    scene.add(amb);
    var hemi = new THREE.HemisphereLight(palette.hemiSky, palette.hemiGround, palette.hemiInt);
    scene.add(hemi);
    var sun = new THREE.DirectionalLight(palette.sun, palette.sunInt);
    sun.position.set(0.55, 1.15, 0.45).normalize();
    scene.add(sun);
    var rim = new THREE.DirectionalLight(palette.rim, palette.rimInt);
    rim.position.set(-0.65, 0.45, -0.60).normalize();
    scene.add(rim);
  }

  // ── 5. MapLibre Custom Layer 挂载与确定性 update(t) ──────────────
  function asFlat16(m) {
    if (!m || typeof m.length !== 'number' || m.length < 16) return null;
    var arr = [];
    for (var i = 0; i < 16; i++) {
      if (m[i] == null) return null;
      arr.push(m[i]);
    }
    return arr;
  }

  function extractMatrix(args) {
    if (!args) return null;
    if (args.defaultProjectionData) {
      return asFlat16(args.defaultProjectionData.mainMatrix) ||
        asFlat16(args.defaultProjectionData.projectionMatrix);
    }
    if (args.modelViewProjectionMatrix) return asFlat16(args.modelViewProjectionMatrix);
    return asFlat16(args);
  }

  function queryAlt(map, lng, lat, boost) {
    var alt = 0;
    try {
      if (map && typeof map.queryTerrainElevation === 'function') {
        var e = map.queryTerrainElevation({ lng: lng, lat: lat }, { exaggerated: true });
        if (typeof e === 'number' && isFinite(e)) alt = e;
      }
    } catch (err) { /* ignore */ }
    return alt + (boost || 0);
  }

  /**
   * 创建挂在 MapLibre 3D 地形上的通用 3D 叙事图层
   *
   * config:
   *   id?: string
   *   theme?: 'paper'|'antique'|'battle'|'night'
   *   palette?: object (自定义色板覆盖)
   *   actors?: Array<ActorDef>
   *   routesById?: Record<id, {coords}>
   *   sitesById?: Record<id, {lngLat}>
   *   customIcons?: Record<name, svgInner>
   *   spriteMap?: Record<name, svgInner>
   *   duration?: number
   *
   * ActorDef 示例：
   *   - 定点模型：{ id, kind:'city-ru'|'fort'|'badge3d'|..., lngLat:[lng,lat] | site:'port-arthur',
   *                 show:[t0,t1], scale?:1, meters?:..., altitude?:0, bearing?:0, color?, icon?, svg?, alwaysShow? }
   *   - 沿线运动：{ id, kind:'train'|'icebreaker'|'warship'|'column'|'aircraft', route:'main-line',
   *                 move:[t0,t1], show:[t0,t1], scale?:1, altitude?:0, color?, aliveCurve?:[[t,ratio],...] }
   *   - 动态铺设 3D 铁轨：{ id, kind:'rail-build', route:'main-line', draw:[t0,t1], show:[t0,t1],
   *                        steps?:48, railWidth?:..., tunnels?:[0.35,0.62], bridges?:[0.5] }
   *   - 3D 立体抛物线箭弧：{ id, kind:'arc', from:[lng,lat]|site, to:[lng,lat]|site, draw:[t0,t1], show:[t0,t1],
   *                          heightMeters?:80000, color? }
   */
  function createLayer(maplibregl, THREE, config) {
    config = config || {};
    var layerId = config.id || 'mapstage-3d-actors';
    var palette = resolveTheme(config.theme || 'paper', config.palette);
    var actorsDef = Array.isArray(config.actors) ? config.actors : [];
    var routesById = config.routesById || {};
    var sitesById = config.sitesById || {};
    var spriteMap = Object.assign({}, config.spriteMap || {}, config.customIcons || {});
    var duration = config.duration || 30;

    var state = {
      map: null,
      renderer: null,
      scene: null,
      camera: null,
      items: [],
      curT: 0,
      curPitch: 0,
      curZoom: 5,
    };

    function resolveLngLat(ref, fallback) {
      if (Array.isArray(ref) && ref.length >= 2) return ref;
      if (typeof ref === 'string' && sitesById[ref]) return sitesById[ref].lngLat;
      return fallback || [0, 0];
    }

    function resolveCoords(def) {
      if (Array.isArray(def.coords) && def.coords.length >= 2) return def.coords;
      if (def.route && routesById[def.route] && routesById[def.route].coords) {
        return routesById[def.route].coords;
      }
      if (def.from && def.to) return [resolveLngLat(def.from), resolveLngLat(def.to)];
      return null;
    }

    // 预索引 3D 铁轨路线与对应列车尺度，确保铁轨轨距与火车轮距 100% 精确啮合
    var railByRoute = {};
    var trainScaleByRoute = {};
    actorsDef.forEach(function (d) {
      if (d.kind === 'rail-build' && d.route) railByRoute[d.route] = d;
      if (d.kind === 'train' && d.route) trainScaleByRoute[d.route] = d.scale || 1;
    });

    // 预收集实体静态障碍与运动路线（用于运行时物理碰撞安全避让与防穿模停靠）
    var staticObstacles = [];
    var movingRoutes = [];
    actorsDef.forEach(function (d) {
      var bd = MODEL_BOUNDS[d.kind] || { r: 0.7 };
      var c = resolveCoords(d);
      if (c && (d.kind === 'train' || d.kind === 'ship' || d.kind === 'warship' || d.kind === 'icebreaker' || d.kind === 'rail-build')) {
        movingRoutes.push({ def: d, coords: c, rUnit: bd.r, scale: d.scale || 1, show: d.show || [0, duration] });
      } else if (!c && !bd.nonSolid && !bd.airborne && !d.allowOverlap) {
        staticObstacles.push({ def: d, pos: resolveLngLat(d.lngLat || d.site), rUnit: bd.r, scale: d.scale || 1, show: d.show || [0, duration] });
      }
    });

    function windowsOverlap(w1, w2) {
      return w1[0] < w2[1] && w2[0] < w1[1];
    }

    function placeGroup(g, lng, lat, altMeters, scaleMeters, yawRad, slopePitchRad) {
      var mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], altMeters);
      var mUnit = mc.meterInMercatorCoordinateUnits();
      var s = mUnit * scaleMeters;
      g.position.set(mc.x, mc.y, mc.z);
      // MapLibre Mercator: X 东、Y 南、Z 上；模型 Y 上、-Z 为车头/船头
      // ZYX 顺序：先 Rx(+π/2 + 坡度仰角) 再 Rz(π + yawRad)，确保车头/船头 100% 贴坡前进
      g.rotation.order = 'ZYX';
      g.rotation.set(Math.PI / 2 + (slopePitchRad || 0), 0, mercatorYawForBearing(yawRad));
      g.scale.set(s, s, s);
    }

    /** 构建 3D 动态铺设铁轨对象（与火车轮距 ±0.29 精确匹配的双钢轨 + 密排木枕 + 路基 + 坡度贴合 + 桥隧） */
    function mountRailBuild(def) {
      var coords = resolveCoords(def);
      if (!coords) return null;
      var steps = Math.max(16, Math.min(160, def.steps || 56));
      var samples = resamplePolyline(coords, steps);
      var group = new THREE.Group();
      var mTie = matteMat(THREE, palette.wood);
      var mBallast = matteMat(THREE, palette.stoneDark, { roughness: 0.92 });
      var mRail = metalMat(THREE, palette.metalLight, { roughness: 0.30, metalness: 0.76 });

      // 轨距精确对齐 buildTrain 的动轮轮距（±0.29），轨顶 y = 0.16
      var segGroups = [];
      for (var i = 0; i < samples.length - 1; i++) {
        var sg = new THREE.Group();
        addPart(THREE, sg, new THREE.BoxGeometry(0.96, 0.06, 1.04), mBallast, [0, 0.03, 0], null, null, false);
        addPart(THREE, sg, new THREE.BoxGeometry(0.84, 0.045, 0.22), mTie, [0, 0.082, -0.25], null, null, false);
        addPart(THREE, sg, new THREE.BoxGeometry(0.84, 0.045, 0.22), mTie, [0, 0.082, 0.25], null, null, false);
        [-0.29, 0.29].forEach(function (rx) {
          addPart(THREE, sg, new THREE.BoxGeometry(0.055, 0.06, 1.06), mRail, [rx, 0.13, 0], null, null, false);
        });
        sg.visible = false;
        group.add(sg);
        segGroups.push(sg);
      }

      // 沿线隧道口与钢桁架桥（按与火车一致的尺度放大，确保列车顺畅穿行）
      var features = [];
      (def.tunnels || []).forEach(function (frac) {
        var sp = samplePolyline(coords, frac);
        var m = buildTunnelPortal(THREE, palette);
        m.visible = false;
        group.add(m);
        features.push({ mesh: m, frac: frac, sample: sp, scaleMul: 1.55 });
      });
      (def.bridges || []).forEach(function (frac) {
        var sp = samplePolyline(coords, frac);
        var m = buildBridgeSpan(THREE, palette);
        m.visible = false;
        group.add(m);
        features.push({ mesh: m, frac: frac, sample: sp, scaleMul: 1.48 });
      });

      var linkedTrainScale = def.route && trainScaleByRoute[def.route] ? trainScaleByRoute[def.route] : null;
      var railAltBoost = def.altitude != null ? def.altitude : 25;

      return {
        def: def,
        group: group,
        update: function (t, pitch, zoom) {
          var visWin = def.show || [0, duration];
          var inWin = t >= visWin[0] && (t < visWin[1] || (t === duration && visWin[1] === duration));
          var rev = revealFactor(pitch, def);
          if (!inWin || rev <= 0.01) {
            group.visible = false;
            return;
          }
          group.visible = true;
          var dWin = def.draw || visWin;
          var prog = dWin[1] > dWin[0] ? clamp01((t - dWin[0]) / (dWin[1] - dWin[0])) : 1;
          var activeSegs = Math.floor(prog * segGroups.length);
          var wScale = adaptiveScaleMeters(zoom, def.widthMeters, linkedTrainScale || def.scale || 1) * rev;

          for (var i = 0; i < segGroups.length; i++) {
            var sg = segGroups[i];
            if (i >= activeSegs) {
              sg.visible = false;
              continue;
            }
            sg.visible = true;
            var a = samples[i].lngLat;
            var b = samples[i + 1].lngLat;
            var midLng = (a[0] + b[0]) * 0.5;
            var midLat = (a[1] + b[1]) * 0.5;
            var altA = queryAlt(state.map, a[0], a[1], railAltBoost);
            var altB = queryAlt(state.map, b[0], b[1], railAltBoost);
            var alt = (altA + altB) * 0.5;
            var segDistM = Math.max(1, haversineMeters(a, b));
            var segSlope = Math.max(-0.32, Math.min(0.32, Math.atan2(altB - altA, segDistM)));
            var mcA = maplibregl.MercatorCoordinate.fromLngLat(a, altA);
            var mcB = maplibregl.MercatorCoordinate.fromLngLat(b, altB);
            var segMerc = Math.hypot(mcB.x - mcA.x, mcB.y - mcA.y, mcB.z - mcA.z);
            var mcM = maplibregl.MercatorCoordinate.fromLngLat([midLng, midLat], alt);
            var mUnit = mcM.meterInMercatorCoordinateUnits();
            sg.position.set(mcM.x, mcM.y, mcM.z);
            sg.rotation.order = 'ZYX';
            sg.rotation.set(Math.PI / 2 + segSlope, 0, mercatorYawForBearing(samples[i].bearingRad));
            sg.scale.set(mUnit * wScale, mUnit * wScale, Math.max(segMerc, mUnit * wScale * 0.4));
          }

          for (var fi = 0; fi < features.length; fi++) {
            var f = features[fi];
            var showF = prog >= f.frac;
            f.mesh.visible = showF;
            if (showF) {
              var p0 = f.sample.lngLat;
              var fAlt = queryAlt(state.map, p0[0], p0[1], railAltBoost);
              placeGroup(f.mesh, p0[0], p0[1], fAlt, wScale * f.scaleMul, f.sample.bearingRad, 0);
            }
          }
        },
      };
    }

    /** 构建 3D 立体抛物线箭弧（如海上进攻/远程炮火/贸易航弧） */
    function mountArc(def) {
      var from = resolveLngLat(def.from);
      var to = resolveLngLat(def.to);
      var group = new THREE.Group();
      var colHex = parseHexColor(def.color, palette.primary);
      var mTube = glowMat(THREE, colHex, 0.55);
      var mHead = metalMat(THREE, palette.accent, { roughness: 0.35, metalness: 0.55 });
      var tubeMesh = null;
      var headMesh = new THREE.Mesh(new THREE.ConeGeometry(1, 2.4, 6), mHead);
      headMesh.visible = false;
      group.add(headMesh);
      var lastProg = -1;

      return {
        def: def,
        group: group,
        update: function (t, pitch, zoom) {
          var visWin = def.show || [0, duration];
          var inWin = t >= visWin[0] && (t < visWin[1] || (t === duration && visWin[1] === duration));
          var rev = revealFactor(pitch, def);
          if (!inWin || rev <= 0.01) {
            group.visible = false;
            return;
          }
          group.visible = true;
          var dWin = def.draw || visWin;
          var prog = dWin[1] > dWin[0] ? clamp01((t - dWin[0]) / (dWin[1] - dWin[0])) : 1;
          if (prog <= 0.01) {
            if (tubeMesh) tubeMesh.visible = false;
            headMesh.visible = false;
            return;
          }
          var qProg = Math.round(prog * 60) / 60;
          if (Math.abs(qProg - lastProg) > 1e-4 || !tubeMesh) {
            lastProg = qProg;
            if (tubeMesh) {
              group.remove(tubeMesh);
              tubeMesh.geometry.dispose();
            }
            var mc0 = maplibregl.MercatorCoordinate.fromLngLat(from, queryAlt(state.map, from[0], from[1], 100));
            var mc1 = maplibregl.MercatorCoordinate.fromLngLat(to, queryAlt(state.map, to[0], to[1], 100));
            var spanMerc = Math.hypot(mc1.x - mc0.x, mc1.y - mc0.y);
            var hMerc = def.heightMeters
              ? mc0.meterInMercatorCoordinateUnits() * def.heightMeters
              : spanMerc * 0.28;
            var pts = [];
            var segs = 28;
            for (var i = 0; i <= segs; i++) {
              var u = (i / segs) * qProg;
              var x = mc0.x + (mc1.x - mc0.x) * u;
              var y = mc0.y + (mc1.y - mc0.y) * u;
              var z = mc0.z + (mc1.z - mc0.z) * u + Math.sin(u * Math.PI) * hMerc * rev;
              pts.push(new THREE.Vector3(x, y, z));
            }
            var curve = new THREE.CatmullRomCurve3(pts);
            var rad = Math.max(spanMerc * 0.0085, mc0.meterInMercatorCoordinateUnits() * adaptiveScaleMeters(zoom, null, 0.14));
            var tGeo = new THREE.TubeGeometry(curve, 24, rad * rev, 8, false);
            tubeMesh = new THREE.Mesh(tGeo, mTube);
            group.add(tubeMesh);

            var tip = pts[pts.length - 1];
            var prev = pts[Math.max(0, pts.length - 2)];
            var dir = new THREE.Vector3().subVectors(tip, prev).normalize();
            headMesh.visible = true;
            headMesh.position.copy(tip);
            headMesh.scale.setScalar(rad * 2.4 * rev);
            headMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          }
        },
      };
    }

    /** 构建标准定点/沿线 3D 模型对象 */
    function mountActor(def) {
      if (def.kind === 'rail-build') return mountRailBuild(def);
      if (def.kind === 'arc') return mountArc(def);

      var modelOpts = Object.assign({ spriteMap: spriteMap }, def);
      var model = createModel(THREE, def.kind, palette, modelOpts);
      var wrapper = new THREE.Group();
      wrapper.add(model);
      var coords = resolveCoords(def);
      var fixedPos = resolveLngLat(def.lngLat || def.site);

      return {
        def: def,
        group: wrapper,
        update: function (t, pitch, zoom) {
          var visWin = def.show || [0, duration];
          var inWin = t >= visWin[0] && (t < visWin[1] || (t === duration && visWin[1] === duration));
          var rev = revealFactor(pitch, def);
          if (!inWin || rev <= 0.01) {
            wrapper.visible = false;
            return;
          }
          wrapper.visible = true;
          var pos = fixedPos;
          var yaw = ((def.bearing || 0) * Math.PI) / 180;
          var slopePitch = 0;
          var bdSelf = MODEL_BOUNDS[def.kind] || { r: 0.7 };
          var pop = easeOutBack(clamp01((t - visWin[0]) / 0.45));
          var sc = adaptiveScaleMeters(zoom, def.meters, def.scale || 1) * rev * pop;
          var railDef = (def.kind === 'train' && def.route && railByRoute[def.route]) ? railByRoute[def.route] : null;

          if (def.kind === 'badge3d' && def.bearing == null && state.map) {
            yaw = ((state.map.getBearing() || 0) * Math.PI) / 180;
          }

          if (coords) {
            var mWin = def.move || visWin;
            var mp = mWin[1] > mWin[0] ? clamp01((t - mWin[0]) / (mWin[1] - mWin[0])) : 1;
            // 1) 火车严禁冲出尚未铺设的 3D 铁轨前端（始终行驶在已铺好的双钢轨之上）
            if (railDef) {
              var rdWin = railDef.draw || railDef.show || visWin;
              var railProg = rdWin[1] > rdWin[0] ? clamp01((t - rdWin[0]) / (rdWin[1] - rdWin[0])) : 1;
              mp = Math.min(mp, Math.max(0.02, railProg - 0.06));
            }
            // 2) 运行时前向碰撞检测：靠近静态建筑/要塞时在安全缓冲距离外停稳，杜绝穿模撞墙
            if (!def.allowOverlap && !bdSelf.nonSolid && !bdSelf.airborne) {
              var selfRM = bdSelf.r * sc * 0.85;
              for (var oi = 0; oi < staticObstacles.length; oi++) {
                var ob = staticObstacles[oi];
                if (ob.def.id === def.id || !windowsOverlap(visWin, ob.show)) continue;
                var obRM = ob.rUnit * adaptiveScaleMeters(zoom, ob.def.meters, ob.scale) * 0.85;
                var safeM = selfRM + obRM;
                var cand = samplePolyline(coords, mp).lngLat;
                if (haversineMeters(cand, ob.pos) < safeM) {
                  // 二分回退至恰好贴近安全缓冲距离的位置
                  var lo = 0, hi = mp;
                  for (var bi = 0; bi < 8; bi++) {
                    var mid = (lo + hi) * 0.5;
                    if (haversineMeters(samplePolyline(coords, mid).lngLat, ob.pos) < safeM) hi = mid;
                    else lo = mid;
                  }
                  mp = lo;
                }
              }
            }
            var sp = samplePolyline(coords, mp);
            pos = sp.lngLat;
            yaw = sp.bearingRad + (((def.bearingOffset || 0) * Math.PI) / 180);

            // 3) 沿地形坡度自动俯仰（火车爬坡抬头、下坡低头，与 3D 铁轨严丝合缝）
            if (def.kind === 'train' || def.kind === 'tank' || def.kind === 'column') {
              var pBack = samplePolyline(coords, Math.max(0, mp - 0.025)).lngLat;
              var pFwd = samplePolyline(coords, Math.min(1, mp + 0.025)).lngLat;
              var dM = Math.max(10, haversineMeters(pBack, pFwd));
              var aBack = queryAlt(state.map, pBack[0], pBack[1], 0);
              var aFwd = queryAlt(state.map, pFwd[0], pFwd[1], 0);
              slopePitch = Math.max(-0.28, Math.min(0.28, Math.atan2(aFwd - aBack, dM)));
            }
          } else if (def.autoAvoidRoute !== false && !bdSelf.nonSolid && !bdSelf.airborne && !def.allowOverlap) {
            // 静态景物（松林/营地/教堂等）若与 3D 路线走廊碰撞，自动沿法线微移至轨外安全距离
            var propRM = bdSelf.r * sc * 0.85;
            for (var ri = 0; ri < movingRoutes.length; ri++) {
              var mr = movingRoutes[ri];
              if (!windowsOverlap(visWin, mr.show)) continue;
              var vehRM = mr.rUnit * adaptiveScaleMeters(zoom, mr.def.meters, mr.scale) * 0.72;
              var needM = propRM + vehRM;
              var near = nearestPointOnPolyline(pos, mr.coords);
              if (near.distM < needM) {
                var pushM = (needM - near.distM) * 1.12;
                pos = offsetLngLatMeters(pos, near.awayE * pushM, near.awayN * pushM);
              }
            }
          }

          // 火车高度精确锁定在 3D 钢轨顶面（railBaseAlt + 0.16 * sc），动轮底面紧贴钢轨不悬空不陷入
          var baseBoost = railDef ? (railDef.altitude != null ? railDef.altitude : 25) : (def.altitude != null ? def.altitude : 20);
          var railTopOffset = railDef ? (0.16 * sc) : 0;
          var alt = queryAlt(state.map, pos[0], pos[1], baseBoost) + railTopOffset;
          placeGroup(wrapper, pos[0], pos[1], alt, sc, yaw, slopePitch);

          if (model.userData && typeof model.userData.update === 'function') {
            var alive = 1;
            if (Array.isArray(def.aliveCurve) && def.aliveCurve.length) {
              alive = evalScalarCurve(def.aliveCurve, t);
            }
            model.userData.update(t, alive);
          }
        },
      };
    }

    function evalScalarCurve(curve, t) {
      if (t <= curve[0][0]) return curve[0][1];
      for (var i = 1; i < curve.length; i++) {
        if (t <= curve[i][0]) {
          var k = clamp01((t - curve[i - 1][0]) / Math.max(1e-6, curve[i][0] - curve[i - 1][0]));
          return curve[i - 1][1] + (curve[i][1] - curve[i - 1][1]) * k;
        }
      }
      return curve[curve.length - 1][1];
    }

    var layer = {
      id: layerId,
      type: 'custom',
      renderingMode: '3d',

      onAdd: function (map, gl) {
        state.map = map;
        state.camera = new THREE.Camera();
        state.scene = new THREE.Scene();
        setupLights(THREE, state.scene, palette);

        state.renderer = new THREE.WebGLRenderer({
          canvas: map.getCanvas(),
          context: gl,
          antialias: true,
        });
        state.renderer.autoClear = false;
        if ('outputColorSpace' in state.renderer && THREE.SRGBColorSpace) {
          state.renderer.outputColorSpace = THREE.SRGBColorSpace;
        }

        state.items = actorsDef.map(mountActor).filter(Boolean);
        state.items.forEach(function (it) { state.scene.add(it.group); });
        layer.update(state.curT);
      },

      render: function (gl, args) {
        if (!state.renderer || !state.scene || !state.camera) return;
        var flat = extractMatrix(args);
        if (!flat) return;
        // 每次绘制前按已加载的实时 DEM 刷新一次 3D 高程，防止冷缓存跳帧时模型沉入高海拔湖面/山体
        if (state.map && state.items.length) {
          layer.update(state.curT);
        }
        state.camera.projectionMatrix = new THREE.Matrix4().fromArray(flat);
        state.renderer.resetState();
        state.renderer.render(state.scene, state.camera);
      },

      update: function (t, cam) {
        state.curT = t;
        var pitch = cam && cam.pitch != null ? cam.pitch : (state.map ? state.map.getPitch() : 0);
        var zoom = cam && cam.zoom != null ? cam.zoom : (state.map ? state.map.getZoom() : 5);
        state.curPitch = pitch;
        state.curZoom = zoom;
        for (var i = 0; i < state.items.length; i++) {
          state.items[i].update(t, pitch, zoom);
        }
      },

      palette: palette,
      state: state,
    };

    return layer;
  }

  var SKY_BY_THEME = {
    paper: { 'sky-color': '#dfd2b8', 'sky-horizon-blend': 0.55, 'horizon-color': '#ece2cc', 'horizon-fog-blend': 0.55, 'fog-color': '#e2d6be', 'fog-ground-blend': 0.32 },
    antique: { 'sky-color': '#d2c8ae', 'sky-horizon-blend': 0.55, 'horizon-color': '#e3dac4', 'horizon-fog-blend': 0.55, 'fog-color': '#d8ceba', 'fog-ground-blend': 0.34 },
    battle: { 'sky-color': '#8eb2cf', 'sky-horizon-blend': 0.52, 'horizon-color': '#dce7ee', 'horizon-fog-blend': 0.50, 'fog-color': '#ccd9de', 'fog-ground-blend': 0.28 },
    night: { 'sky-color': '#0d1524', 'sky-horizon-blend': 0.60, 'horizon-color': '#1f2e48', 'horizon-fog-blend': 0.55, 'fog-color': '#182438', 'fog-ground-blend': 0.35 },
  };

  function getSkySpec(themeOrSkin) {
    var th = resolveTheme(themeOrSkin);
    return SKY_BY_THEME[th.id] || SKY_BY_THEME.paper;
  }

  var api = {
    THEMES: THEMES,
    SKIN_TO_THEME: SKIN_TO_THEME,
    SKY_BY_THEME: SKY_BY_THEME,
    MODEL_KINDS: MODEL_KINDS,
    MODEL_BOUNDS: MODEL_BOUNDS,
    resolveTheme: resolveTheme,
    getSkySpec: getSkySpec,
    parseHexColor: parseHexColor,
    revealFactor: revealFactor,
    dynamicTerrainExaggeration: dynamicTerrainExaggeration,
    mercatorYawForBearing: mercatorYawForBearing,
    noseDirInMercator: noseDirInMercator,
    haversineMeters: haversineMeters,
    nearestPointOnPolyline: nearestPointOnPolyline,
    checkCollisions: checkCollisions,
    samplePolyline: samplePolyline,
    resamplePolyline: resamplePolyline,
    adaptiveScaleMeters: adaptiveScaleMeters,
    createModel: createModel,
    setupLights: setupLights,
    createLayer: createLayer,
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MapStage3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
