#!/usr/bin/env node
// 声画地理对位自检：逐条检查 pack.captions 里提到的每个地名，在对应时刻是否：
//   1. 落在当前机位画面安全区内（排除已被 3D 全景或全屏实拍覆盖的时段）；
//   2. 满足 site.minZoom（不会因缩放级别太小被隐藏）；
//   3. 已被 beats.active 点亮（避免旁白讲圣彼得堡时画面只亮莫斯科）。
// 用法：node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--width 720] [--height 794]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MS = require('../tuner/assets/mapstage-story.js');

const args = process.argv.slice(2);
let packFile = '', storyFile = '', W = 720, H = 794;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--story') storyFile = args[++i] || '';
  else if (a === '--width') W = Number(args[++i]) || 720;
  else if (a === '--height') H = Number(args[++i]) || 794;
  else if (!packFile && !a.startsWith('--')) packFile = a;
}
if (!packFile || !storyFile) {
  console.error('用法: node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--width 720] [--height 794]');
  process.exit(2);
}

const pk = JSON.parse(fs.readFileSync(path.resolve(packFile), 'utf8'));
const st = JSON.parse(fs.readFileSync(path.resolve(storyFile), 'utf8'));
const sites = st.sites || [];
const shots = (st.shots || []).slice().sort((a, b) => a.t - b.t);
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

const zoomDelta = pk.splitZoomDelta != null ? Number(pk.splitZoomDelta) : -0.45;
const issues = [];
for (const cap of (pk.captions || [])) {
  const txt = String(cap.text || '').replace(/[*=~]/g, '');
  const tMid = (cap.t0 + cap.t1) * 0.5;
  if (isCoveredByFull(tMid)) continue;
  const rawCam = MS.cameraAt(shots, tMid);
  if (!rawCam) continue;
  const zdScale = 1 - Math.max(0, Math.min(1, (rawCam.zoom - 6.5) / 2));
  const cam = { ...rawCam, zoom: rawCam.zoom + zoomDelta * zdScale };
  const act = activeAt(tMid);
  for (const { site, names } of siteMatchers) {
    if (!names.some(n => txt.includes(n))) continue;
    const pt = MS.projectGround(site.lngLat, cam, W, H);
    const inView = pt && pt.x >= 16 && pt.x <= W - 16 && pt.y >= 36 && pt.y <= H - 24;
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
    const dlng = s.lngLat[0] - m.lngLat[0];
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

// 反向核验 3：空角优先留主持检测——检查每条 layout="dock" 实拍在当前时间窗内地图是否有完全空闲的角落可用 layout="inset"
const insetHints = [];
const routesById = Object.fromEntries((st.routes || []).filter(r => r && r.id).map(r => [r.id, r]));
for (const m of (pk.media || [])) {
  if (!m || m.layout !== 'dock' || m.dockReason) continue;
  const tMid = (Number(m.t0) + Number(m.t1)) * 0.5;
  const rawCam = MS.cameraAt(shots, tMid);
  if (!rawCam) continue;
  const zdScale = 1 - Math.max(0, Math.min(1, (rawCam.zoom - 6.5) / 2));
  const cam = { ...rawCam, zoom: rawCam.zoom + zoomDelta * zdScale };
  const activePts = [];
  const pushPt = (lngLat, pad = 28) => {
    const pt = MS.projectGround(lngLat, cam, W, H);
    if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) activePts.push({ x: pt.x, y: pt.y, pad });
  };
  const actIds = new Set(activeAt(tMid));
  for (const s of sites) { if (actIds.has(s.id) && Array.isArray(s.lngLat)) pushPt(s.lngLat, 44); }
  for (const ac of (st.actors || [])) {
    if (!ac || tMid < ac.t0 || tMid > ac.t1) continue;
    const coords = ac.coords || (ac.route && routesById[ac.route] ? routesById[ac.route].coords : null);
    if (Array.isArray(coords)) coords.forEach(c => pushPt(c, 36));
  }
  for (const mk of (st.markers || [])) {
    if (!mk || tMid < mk.t0 || tMid > mk.t1 || !Array.isArray(mk.lngLat)) continue;
    if (mk.icon === 'compass_rose') continue;
    pushPt(mk.lngLat, 34);
  }
  for (const gn of (st.geoNotes || [])) {
    if (!gn || tMid < gn.t0 || tMid > gn.t1 || !Array.isArray(gn.anchor)) continue;
    pushPt(gn.anchor, 30);
    const ap = MS.projectGround(gn.anchor, cam, W, H);
    const off = Array.isArray(gn.offset) ? gn.offset : [120, -90];
    const sc = W / 1080;
    if (ap) activePts.push({ x: ap.x + off[0] * sc + 70 * sc, y: ap.y + off[1] * sc + 90 * sc, pad: 95 * sc });
  }
  const boxW = W * (Number.isFinite(m.widthPct) ? Math.max(0.36, Math.min(0.64, m.widthPct)) : (m.kind === 'clip' ? 0.56 : 0.50));
  const boxH = boxW * (m.kind === 'clip' ? 9 / 16 : 3 / 4);
  const padX = W * 0.018, topY = H * 0.14, botY = H - boxH - H * 0.08;
  const corners = {
    tl: { x0: padX, y0: topY, x1: padX + boxW, y1: topY + boxH },
    tr: { x0: W - padX - boxW, y0: topY, x1: W - padX, y1: topY + boxH },
    bl: { x0: padX, y0: botY, x1: padX + boxW, y1: botY + boxH },
    br: { x0: W - padX - boxW, y0: botY, x1: W - padX, y1: botY + boxH },
  };
  const free = Object.entries(corners)
    .filter(([, b]) => !activePts.some(p => p.x + p.pad > b.x0 && p.x - p.pad < b.x1 && p.y + p.pad > b.y0 && p.y - p.pad < b.y1))
    .map(([k]) => k);
  if (free.length) {
    insetHints.push({ id: m.id, t: `${Number(m.t0).toFixed(1)}-${Number(m.t1).toFixed(1)}s`, free });
  }
}

if (!issues.length && !extraIssues.length && !pulseIssues.length) {
  console.log('sync ok (0 missing, 0 unmentioned active sites, 0 orphan pulses)');
  if (insetHints.length) {
    console.log('空角优先留主持提示（地图有空闲角，优先用 layout="inset" 保留底部主持人）：');
    for (const h of insetHints) {
      console.log(`  - [${h.t}] media(${h.id}) 存在空闲角 [${h.free.join(', ')}]，建议改用 layout="inset"（确需大图展示请设 dockReason）`);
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
process.exit(1);
