#!/usr/bin/env node
// 声画地理对位自检：逐条检查 pack.captions 里提到的每个地名，在对应时刻是否：
//   1. 落在当前机位画面安全区内（排除已被 3D 全景或全屏实拍覆盖的时段）；
//   2. 满足 site.minZoom（不会因缩放级别太小被隐藏）；
//   3. 已被 beats.active 点亮（避免旁白讲圣彼得堡时画面只亮莫斯科）。
// 用法：node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--viewport 720x1280] [--fps 24]
import { framingIssues } from './lib/framing.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MS = require('../tuner/assets/mapstage-story.js');
const PK = require('../tuner/assets/mapstage-pack.js');

const args = process.argv.slice(2);
let packFile = '', storyFile = '', fps, W = 720, H = 794;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--story') storyFile = args[++i] || '';
  else if (a === '--fps') fps = Number(args[++i]);
  else if (a === '--viewport') {
    if (!/^[1-9]\d*x[1-9]\d*$/.test(args[++i])) { console.error('Expected --viewport WIDTHxHEIGHT'); process.exit(2); }
    [W,H] = args[i].split('x').map(Number);
  }
  else if (a === '--width') W = Number(args[++i]) || 720;
  else if (a === '--height') H = Number(args[++i]) || 794;
  else if (!packFile && !a.startsWith('--')) packFile = a;
}
if (!packFile || !storyFile) {
  console.error('用法: node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--viewport 720x1280] [--fps 24]');
  process.exit(2);
}

const pk = JSON.parse(fs.readFileSync(path.resolve(packFile), 'utf8'));
const st = JSON.parse(fs.readFileSync(path.resolve(storyFile), 'utf8'));
const sites = st.sites || [];
const ratio = PK.splitRatioOf(pk, W, args.includes('--viewport') ? H : Math.round(W * 16 / 9));
const fullH = args.includes('--viewport') ? H : args.includes('--height') ? Math.round(H / ratio) : Math.round(W * 16 / 9);
const splitH = Math.round(fullH * ratio);
let globalZoomIssues;
try {
  globalZoomIssues=framingIssues(st,pk,W,fullH,fps,splitH);
} catch (e) {
  console.error('镜头检查失败：'+e.message);
  process.exit(1);
}
const cameraPaths = new Map();
function cameraPath(height) {
  if (!cameraPaths.has(height)) cameraPaths.set(height,
    MS.directedShots(st, { w: W, h: height }).sort((a, b) => a.t - b.t));
  return cameraPaths.get(height);
}
const beats = (st.beats || []).slice().sort((a, b) => a.t - b.t);
const panoramas = st.panoramas || [];
const fullMedia = (pk.media || []).filter(m => (m.layout || 'full') === 'full');

function activeAt(t) {
  let a = [];
  for (const b of beats) {
    if (b.t <= t + 0.05) a = b.active || [];
    else break;
  }
  return a;
}
function isCoveredByFull(t) {
  return panoramas.some(p => t >= p.t0 && t <= p.t1) || fullMedia.some(m => t >= m.t0 && t <= m.t1);
}

// 从 site.name 自动提取可匹配别名（如「伯力（哈巴罗夫斯克）」→ ['伯力', '哈巴罗夫斯克']；「旅顺·大连」→ ['旅顺', '大连']）
const siteMatchers = sites
  .filter(s => s && s.id && s.name && Array.isArray(s.lngLat))
  .map(s => {
    const parts = s.name
      .split(/[（()）·、/\s]+/)
      .map(x => x.trim())
      .filter(x => x.length >= 2);
    return { site: s, names: [...new Set([s.name, ...parts])] };
  });

const splitZoom = pk.splitZoomDelta != null ? Number(pk.splitZoomDelta) : -0.45;
const issues = [];
for (const cap of (pk.captions || [])) {
  const txt = String(cap.text || '').replace(/[*=~]/g, '');
  const tMid = (cap.t0 + cap.t1) * 0.5;
  if (isCoveredByFull(tMid)) continue;
  const split = PK.layoutAt(pk, tMid) === 'split';
  const H = split ? splitH : fullH;
  const zoomDelta = split ? splitZoom : (pk.fullZoomDelta ?? (fullH > W ? splitZoom : 0));
  const rawCam = MS.cameraAt(cameraPath(H), tMid, { duration: st.duration,
    drift: st.cameraDrift === false ? 0 : (st.cameraDrift ?? (st.look?.basemap === 'editorial' ? 0.044 : 0)) });
  if (!rawCam) continue;
  const zdScale = 1 - MS.smoothstep((rawCam.zoom - 6.5) / 2);
  const cam = { ...rawCam, zoom: rawCam.zoom + zoomDelta * zdScale };
  const act = activeAt(tMid);
  // 若当前句内存在跟随镜头（follow）或跨区移镜，沿句窗多点采样判断是否平滑到达目标地点
  const capSamples = [];
  for (let si = 0; si <= 6; si++) {
    const ts = cap.t0 + (cap.t1 - cap.t0) * (si / 6);
    if (isCoveredByFull(ts)) continue;
    const rc = MS.cameraAt(cameraPath(H), ts, { duration: st.duration,
      drift: st.cameraDrift === false ? 0 : (st.cameraDrift ?? (st.look?.basemap === 'editorial' ? 0.044 : 0)) });
    if (!rc) continue;
    const zds = 1 - MS.smoothstep((rc.zoom - 6.5) / 2);
    capSamples.push({ t: ts, cam: { ...rc, zoom: rc.zoom + zoomDelta * zds } });
  }
  if (!capSamples.length) capSamples.push({ t: tMid, cam });
  // 区域中景（禁全球远景）下，若远端贸易起讫国已由当帧屏幕上的指向箭徽标 / geoNote / callout 明确标出，视作合法区域表达
  const onScreenText = [
    ...(st.actors || []).filter(a => a && a.badge && a.badge.text && a.t0 <= cap.t1 && a.t1 >= cap.t0).map(a => String(a.badge.text)),
    ...(st.geoNotes || []).filter(g => g && g.t0 <= cap.t1 && g.t1 >= cap.t0).map(g => `${g.text || ''} ${g.sub || ''} ${g.kicker || ''}`),
    ...(pk.callouts || []).filter(c => c && c.t0 <= cap.t1 && c.t1 >= cap.t0).map(c => `${c.tag || ''} ${c.text || ''}`),
  ].join(' ');
  for (const { site, names } of siteMatchers) {
    if (!names.some(n => txt.includes(n))) continue;
    let pt = MS.projectGround(site.lngLat, cam, W, H);
    let inView = pt && pt.x >= 16 && pt.x <= W - 16 && pt.y >= 36 && pt.y <= H - 24;
    if (!inView) {
      for (const s of capSamples) {
        const p2 = MS.projectGround(site.lngLat, s.cam, W, H);
        if (p2 && p2.x >= 16 && p2.x <= W - 16 && p2.y >= 36 && p2.y <= H - 24) {
          inView = true; pt = p2; break;
        }
      }
    }
    const viaRegionalArrow = !inView && cam.zoom >= 2.5 && names.some(n => onScreenText.includes(n));
    if (viaRegionalArrow) continue;
    const isActive = !beats.length || act.includes(site.id);
    const zoomOk = ((st.spotlightActive || st.narrationOnlySites) && isActive) || site.minZoom == null || cam.zoom >= site.minZoom - 0.02;
    if (!inView || !zoomOk || !isActive) {
      issues.push({
        t: `${cap.t0.toFixed(1)}-${cap.t1.toFixed(1)}s`,
        site: `${site.id}(${site.name})`,
        text: txt,
        inView: !!inView,
        pt: pt ? [Math.round(pt.x), Math.round(pt.y)] : null,
        zoom: +cam.zoom.toFixed(2),
        minZoom: site.minZoom ?? null,
        isActive,
        actualActive: act,
      });
    }
  }
}

// 反向核验：禁止 beats.active 亮出旁白在该节拍时间窗内压根没提到的地名（杜绝“地图冒出旁白没有的内容”）
const extraIssues = [];
const matcherById = Object.fromEntries(siteMatchers.map(m => [m.site.id, m]));
for (let bi = 0; bi < beats.length; bi++) {
  const b = beats[bi];
  const t0 = b.t;
  const t1 = bi + 1 < beats.length ? beats[bi + 1].t : (st.duration || pk.duration || t0 + 10);
  const segText = (pk.captions || [])
    .filter(c => c.t1 >= t0 - 0.6 && c.t0 <= t1 + 0.6)
    .map(c => String(c.text || '').replace(/[*=~]/g, ''))
    .join(' ');
  for (const id of (b.active || [])) {
    const m = matcherById[id];
    if (!m) continue;
    // 允许“乌拉尔”匹配“乌拉尔山脉”，“贝加尔”匹配“贝加尔湖”等核心词根
    const roots = [...m.names];
    for (const n of m.names) {
      if (n.endsWith('山脉') && n.length >= 4) roots.push(n.slice(0, -2));
      if (n.endsWith('湖') && n.length >= 3) roots.push(n.slice(0, -1));
    }
    if (!roots.some(n => segText.includes(n))) {
      extraIssues.push({
        t: `${t0.toFixed(1)}-${t1.toFixed(1)}s`,
        site: `${id}(${m.site.name})`,
        text: segText.slice(0, 72),
      });
    }
  }
}

// 反向核验 2：禁止无文字的孤立红圈脉冲（kind="pulse" 且无 text）悬空出现在未显示地名的空白处
const pulseIssues = [];
for (const m of (st.markers || [])) {
  if (m.kind !== 'pulse' || m.text || !Array.isArray(m.lngLat)) continue;
  const tMid = (Number(m.t0) + Number(m.t1)) * 0.5;
  if (isCoveredByFull(tMid)) continue;
  const act = activeAt(tMid);
  // 找该节拍的 context 锚点
  let ctx = [];
  for (const b of beats) {
    if (b.t <= tMid + 0.05) ctx = b.context || [];
    else break;
  }
  const visibleIds = new Set([...act, ...ctx]);
  const nearVisible = sites.some(s => {
    if (!Array.isArray(s.lngLat)) return false;
    if (st.narrationOnlySites && !visibleIds.has(s.id)) return false;
    const dlng = ((s.lngLat[0] - m.lngLat[0] + 540) % 360) - 180;
    const dlat = s.lngLat[1] - m.lngLat[1];
    return (dlng * dlng + dlat * dlat) <= 4.0;
  });
  if (!nearVisible) {
    pulseIssues.push({
      t: `${Number(m.t0).toFixed(1)}-${Number(m.t1).toFixed(1)}s`,
      id: m.id,
      lngLat: m.lngLat,
    });
  }
}

// 反向核验 3：自适应空区优先留主持检测——调用引擎同一个 computeInsetRect / resolveOverlayLayout 求解器，
// 检查每条无 dockReason 的 dock 实拍与 dock 版式组件是否有充裕无遮挡空区可放地图上、保留底部主持人
const insetHints = [];
const unsafe = [];
if (pk.mediaPolicy?.noFrameOverMap) {
  for (const m of (pk.media || [])) {
    if (m.layout !== 'inset') continue;
    const rect = PK.computeInsetRect(m, st, pk, { MS, width: W, height: fullH, splitRatio: ratio });
    if (m.adaptive === false || !rect) unsafe.push(m.id || m.t0);
  }
}
if (unsafe.length) {
  console.error('实拍无自适应安全空区，请改机位/时段或说明原因改用 dock', unsafe);
  process.exitCode = 1;
}
for (const m of (pk.media || [])) {
  if (!m || m.layout !== 'dock' || m.dockReason) continue;
  const rect = PK.computeInsetRect(
    { ...m, layout: 'inset', pos: 'auto' },
    st, { ...pk, media: pk.media.filter(entry => entry !== m) },
    { MS, width: W, height: fullH, splitRatio: ratio },
  );
  if (rect && rect.widthPct >= 0.48) {
    insetHints.push({
      kind: 'media',
      id: m.id,
      t: `${Number(m.t0).toFixed(1)}-${Number(m.t1).toFixed(1)}s`,
      size: `${Math.round(rect.widthPct * 100)}%×${Math.round(rect.heightPct * 100)}%`,
      suggest: 'layout="inset"',
    });
  }
}
for (const ov of (pk.overlays || [])) {
  if (!ov || ov.slot !== 'dock' || ov.dockReason || typeof PK.resolveOverlayLayout !== 'function') continue;
  const res = PK.resolveOverlayLayout(
    { ...ov, slot: 'auto' },
    st, pk,
    { MS, width: W, height: fullH, splitRatio: ratio },
  );
  if (res && res.mode === 'inset' && res.rect) {
    insetHints.push({
      kind: 'overlay',
      id: ov.id,
      t: `${Number(ov.t0).toFixed(1)}-${Number(ov.t1).toFixed(1)}s`,
      size: `${Math.round(res.rect.widthPct * 100)}%×${Math.round(res.rect.heightPct * 100)}%`,
      suggest: 'slot="auto"',
    });
  }
}

// 反向核验 4 & 5 & 7：禁止全球远景（effZ < 2.50）+ 镜头过远硬拦截（maxSpan < 24%）+ 跨区长程运输必须启用中景跟随运镜（follow+tracking）
const overWideIssues = [];
// Scale is checked across the entire timeline, independently of captions.
const chaseCamIssues = [];
const siteMap = Object.fromEntries(sites.map(s => [s.id, s]));
const routeMap = Object.fromEntries((st.routes || []).map(r => [r.id, r]));
const rawShots = (st.shots || []).slice().sort((a, b) => a.t - b.t);
function shotAt(t) {
  let cur = rawShots[0] || null;
  for (const s of rawShots) {
    if (s.t <= t + 0.05) cur = s;
    else break;
  }
  return cur;
}
function beatAt(t) {
  let cur = { active: [], context: [] };
  for (const b of beats) {
    if (b.t <= t + 0.05) cur = b;
    else break;
  }
  return cur;
}
for (const cap of (pk.captions || [])) {
  const tMid = (cap.t0 + cap.t1) * 0.5;
  if (isCoveredByFull(tMid)) continue;
  // 紧邻 3D 全景起止 0.6s 的过渡帧不拦截
  if (panoramas.some(p => tMid >= p.t0 - 0.6 && tMid <= p.t1 + 0.6)) continue;
  const curShot = shotAt(tMid);

  const split = PK.layoutAt(pk, tMid) === 'split';
  const H = split ? splitH : fullH;
  const zoomDelta = split ? splitZoom : (pk.fullZoomDelta ?? (fullH > W ? splitZoom : 0));
  const rawCam = MS.cameraAt(cameraPath(H), tMid, { duration: st.duration,
    drift: st.cameraDrift === false ? 0 : (st.cameraDrift ?? (st.look?.basemap === 'editorial' ? 0.044 : 0)) });
  if (!rawCam) continue;
  const zdScale = 1 - MS.smoothstep((rawCam.zoom - 6.5) / 2);
  const cam = { ...rawCam, zoom: rawCam.zoom + zoomDelta * zdScale };

  if (curShot && curShot.keepWide) continue;
  // 留白给地图内嵌实拍或 slot="auto" 图表的镜头，主动让出空区，不按紧凑构图或跟拍拦截
  const hasInset = (pk.media || []).some(m => m.layout === 'inset' && tMid >= m.t0 && tMid <= m.t1);
  const hasAutoOv = (pk.overlays || []).some(ov => ov.slot === 'auto' && tMid >= ov.t0 && tMid <= ov.t1);
  const hasDock = (pk.media || []).some(m => m.layout === 'dock' && tMid >= m.t0 && tMid <= m.t1);
  if (hasInset || hasAutoOv) continue;

  // 反向核验 7：跨区长程运输（单载具行驶里程 >= 1200km，无 inset/auto/dock 避让限制）必须启用中景跟随运镜 follow + tracking
  if (!(curShot && curShot.keepStatic) && !hasDock) {
    const isFollowing = !!(curShot && curShot.follow && (curShot.tracking == null || curShot.tracking >= 0.4));
    if (!isFollowing) {
      const longActors = (st.actors || []).filter(a => {
        if (!a || !(tMid >= a.t0 && tMid <= a.t1)) return false;
        const r = a.route ? routeMap[a.route] : null;
        const geom = a.coords ? MS.routeGeometry({ coords: a.coords, curve: 'none' }, siteMap) : (r ? MS.routeGeometry(r, siteMap) : []);
        if (!geom || geom.length < 2) return false;
        const totalKm = MS.sliceRoute(geom, 1).totalKm || 0;
        const f0 = a.motion?.fromFrac ?? 0;
        const f1 = a.motion?.toFrac ?? 1;
        return totalKm * Math.abs(f1 - f0) >= 1200;
      });
      if (longActors.length) {
        chaseCamIssues.push({
          t: `${cap.t0.toFixed(1)}-${cap.t1.toFixed(1)}s`,
          actor: longActors[0].id,
          text: String(cap.text || '').replace(/[*=~]/g, '').slice(0, 48),
        });
      }
    }
  }

  // 跟拍镜头或正在做「先立国界轮廓 → 推近产区」大幅推镜（zoom 跨度 >= 0.6）的过渡段，不按中点静止 bbox 误报
  if (curShot && curShot.follow && (curShot.tracking == null || curShot.tracking >= 0.4)) continue;
  const c0 = MS.cameraAt(cameraPath(H), cap.t0, { duration: st.duration, drift: 0 });
  const c1 = MS.cameraAt(cameraPath(H), cap.t1, { duration: st.duration, drift: 0 });
  if (c0 && c1 && (c1.zoom - c0.zoom) >= 0.6) continue;
  if (cam.zoom >= 6.5) continue;

  const b = beatAt(tMid);
  const fgPts = [];
  for (const id of [...(b.active || []), ...(b.context || [])]) {
    if (siteMap[id] && Array.isArray(siteMap[id].lngLat)) fgPts.push(siteMap[id].lngLat);
  }
  for (const reg of (st.regions || [])) {
    if (!reg || !Array.isArray(reg.states)) continue;
    const on = reg.states.some(s => s && tMid >= s.t0 && tMid <= s.t1 && (s.opacity == null || s.opacity > 0.05));
    if (!on) continue;
    const ring = Array.isArray(reg.coords) ? reg.coords : (reg.geojson?.geometry?.coordinates?.[0] || []);
    for (const c of ring) if (Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0])) fgPts.push(c);
  }
  const activeRouteIds = new Set();
  for (const r of (st.routes || [])) {
    if (r.draw && tMid >= r.draw[0] - 0.2 && tMid <= r.draw[1] + 0.5) activeRouteIds.add(r.id);
  }
  for (const a of (st.actors || [])) {
    if (tMid >= a.t0 && tMid <= a.t1 && a.route) activeRouteIds.add(a.route);
  }
  for (const rid of activeRouteIds) {
    const r = routeMap[rid];
    if (r && Array.isArray(r.coords)) for (const c of r.coords) fgPts.push(c);
  }
  const proj = fgPts.map(p => MS.projectGround(p, cam, W, H)).filter(Boolean);
  if (proj.length < 2) continue;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of proj) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  const sx = (maxX - minX) / W;
  const sy = (maxY - minY) / H;
  const maxSpan = Math.max(sx, sy);
  if (maxSpan < 0.24) {
    const recZoom = Math.min(8.5, rawCam.zoom + Math.log2(0.42 / Math.max(0.06, maxSpan)));
    overWideIssues.push({
      t: `${cap.t0.toFixed(1)}-${cap.t1.toFixed(1)}s`,
      span: `${Math.round(sx * 100)}%×${Math.round(sy * 100)}%`,
      effZ: +cam.zoom.toFixed(2),
      recZoom: +recZoom.toFixed(2),
      text: String(cap.text || '').replace(/[*=~]/g, '').slice(0, 48),
    });
  }
}

// 反向核验 6：2D 路线水陆校验（杜绝陆地卡车/列车开进海里、或海船穿越大片深陆）
const surfaceIssues = [];
const isSeaIcon = (ic) => /ship|tanker|warship|vessel|boat|freighter/i.test(ic);
const isAirIcon = (ic) => /plane|aircraft|jet|heli/i.test(ic);
const isLandIcon = (ic) => !isSeaIcon(ic) && !isAirIcon(ic) && /(?:truck|train|cavalry|tank_armor|excavator|convoy)/i.test(ic);
const landActors = (st.actors || []).filter(a => {
  const ic = String(a?.icon || '');
  const r = a?.route ? routeMap[a.route] : null;
  const tr = String(r?.transport || '');
  return (isLandIcon(ic) || ['road', 'haul', 'rail'].includes(tr)) && !isSeaIcon(ic) && !isAirIcon(ic);
});
const seaActors = (st.actors || []).filter(a => {
  const ic = String(a?.icon || '');
  const r = a?.route ? routeMap[a.route] : null;
  const tr = String(r?.transport || '');
  return (isSeaIcon(ic) || tr === 'sea') && !(r && (r.allowCanal || r.allowInland || r.style === 'canal'));
});
if (landActors.length || seaActors.length) {
  const lcPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../tuner/assets/landcover-lowzoom.geojson');
  if (fs.existsSync(lcPath)) {
    const lc = JSON.parse(fs.readFileSync(lcPath, 'utf8'));
    const landPolys = [];
    for (const ft of (lc.features || [])) {
      const geom = ft.geometry;
      if (!geom) continue;
      const list = geom.type === 'MultiPolygon' ? geom.coordinates : geom.type === 'Polygon' ? [geom.coordinates] : [];
      for (const poly of list) {
        const outer = poly[0];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const [x, y] of outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        landPolys.push({ poly, x0, x1, y0, y1 });
      }
    }
    const inRing = (pt, ring) => {
      let inside = false;
      const [x, y] = pt;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
      }
      return inside;
    };
    const isLand = (lng, lat) => {
      const L = ((lng + 540) % 360) - 180;
      for (const p of landPolys) {
        if (L < p.x0 || L > p.x1 || lat < p.y0 || lat > p.y1) continue;
        if (!inRing([L, lat], p.poly[0])) continue;
        let hole = false;
        for (let h = 1; h < p.poly.length; h++) if (inRing([L, lat], p.poly[h])) { hole = true; break; }
        if (!hole) return true;
      }
      return false;
    };
    const nbr = (d) => [[d, 0], [-d, 0], [0, d], [0, -d], [d * 0.7, d * 0.7], [-d * 0.7, d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, -d * 0.7]];
    const isLandNear = (lng, lat, d = 0.14) => isLand(lng, lat) || nbr(d).some(([dx, dy]) => isLand(lng + dx, lat + dy));
    const isDeepInland = (lng, lat, d = 0.25) => isLand(lng, lat) && nbr(d).every(([dx, dy]) => isLand(lng + dx, lat + dy));

    const checkActorPath = (a, mode) => {
      const r = a.route ? routeMap[a.route] : null;
      const geom = a.coords ? MS.routeGeometry({ coords: a.coords, curve: 'none' }, siteMap) : (r ? MS.routeGeometry(r, siteMap) : []);
      if (!geom || geom.length < 2) return;
      const f0 = Math.max(0.08, a.motion?.fromFrac ?? 0.08);
      const f1 = Math.min(0.92, a.motion?.toFrac ?? 0.92);
      if (f1 <= f0) return;
      for (let i = 0; i <= 20; i++) {
        const frac = f0 + (f1 - f0) * (i / 20);
        const pt = MS.sliceRoute(geom, frac).head;
        if (!pt) continue;
        const lng = ((pt[0] + 540) % 360) - 180;
        const lat = pt[1];
        if (mode === 'land' && !isLandNear(lng, lat, 0.14)) {
          surfaceIssues.push(`actor[${a.id}]（陆路载具 ${a.icon}）在 route[${a.route || 'inline'}] frac=${frac.toFixed(2)} @ [${lng.toFixed(2)}, ${lat.toFixed(2)}] 跑进海里了`);
          return;
        }
        if (mode === 'sea' && isDeepInland(lng, lat, 0.25)) {
          surfaceIssues.push(`actor[${a.id}]（海运船只 ${a.icon}）在 route[${a.route || 'inline'}] frac=${frac.toFixed(2)} @ [${lng.toFixed(2)}, ${lat.toFixed(2)}] 开上深陆了`);
          return;
        }
      }
    };
    landActors.forEach(a => checkActorPath(a, 'land'));
    seaActors.forEach(a => checkActorPath(a, 'sea'));
  }
}

if (!unsafe.length && !issues.length && !extraIssues.length && !pulseIssues.length && !overWideIssues.length && !globalZoomIssues.length && !surfaceIssues.length && !chaseCamIssues.length) {
  console.log('sync ok (0 missing, 0 unmentioned active sites, 0 orphan pulses, framing, chase-cam & surface ok)');
  if (insetHints.length) {
    console.log('空区优先留主持提示（地图存在充裕无遮挡空区，优先放地图空区保留底部主持人）：');
    for (const h of insetHints) {
      console.log(`  - [${h.t}] ${h.kind}(${h.id}) 存在自适应可放空区（最大可撑至 ${h.size}），建议改用 ${h.suggest}（确需放底部请设 dockReason）`);
    }
  }
  process.exit(0);
}
if (issues.length) {
  console.log(`发现 ${issues.length} 处旁白提到但地图未对位：`);
  for (const x of issues) {
    console.log(`  - [${x.t}] 旁白提「${x.site}」("${x.text}") -> inView=${x.inView} pt=${JSON.stringify(x.pt)} zoom=${x.zoom}/min=${x.minZoom} active=${x.isActive} (当前高亮=${JSON.stringify(x.actualActive)})`);
  }
}
if (extraIssues.length) {
  console.log(`发现 ${extraIssues.length} 处地图点亮但旁白未提及的多余地名：`);
  for (const x of extraIssues) {
    console.log(`  - [${x.t}] 地图亮「${x.site}」，但同期旁白未提及 ("${x.text}...")`);
  }
}
if (pulseIssues.length) {
  console.log(`发现 ${pulseIssues.length} 处无文字孤立红圈（未挂靠任何当前可见地名）：`);
  for (const x of pulseIssues) {
    console.log(`  - [${x.t}] marker(${x.id}) @ ${JSON.stringify(x.lngLat)}`);
  }
}
if (overWideIssues.length) {
  console.log(`发现 ${overWideIssues.length} 处镜头拉得过远（主线实体占比 <24%，露出大片无关邻国/洲际区域）：`);
  for (const x of overWideIssues) {
    console.log(`  - [${x.t}] 主线仅占 ${x.span} (effZ=${x.effZ})，建议推近至 rawZoom≈${x.recZoom}（确需远景请设 shot.keepWide=true）("${x.text}")`);
  }
}
if (globalZoomIssues.length) {
  console.log(`发现 ${globalZoomIssues.length} 处禁止的全球远景（effZ < 2.50，Web Mercator 全世界拉变形难看）：`);
  for (const x of globalZoomIssues) {
    console.log(`  - [${x.t}] effZ=${x.effZ} (rawZ=${x.rawZ})，请改用区域/走廊中景（effZ≥2.50）+ 边境指向粗箭或两拍接力 ("${x.text}")`);
  }
}
if (surfaceIssues.length) {
  console.log(`发现 ${surfaceIssues.length} 处 2D 载具水陆穿帮（陆车下海或海船上陆）：`);
  for (const x of surfaceIssues) {
    console.log(`  - ${x}`);
  }
}
if (chaseCamIssues.length) {
  console.log(`发现 ${chaseCamIssues.length} 处长程运输未启用中景跟随镜头（follow + tracking）：`);
  for (const x of chaseCamIssues) {
    console.log(`  - [${x.t}] actor[${x.actor}] 为长程跨区航段（≥1200km），请给对应 shot 加上 follow="${x.actor}"、tracking: 0.85–1.0 与 lead: 0.4–0.6 全程跟拍（确需固定机位请设 keepStatic=true）("${x.text}")`);
  }
}
process.exit(1);
