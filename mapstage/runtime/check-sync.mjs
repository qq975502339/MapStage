#!/usr/bin/env node
// 声画地理对位自检：逐条检查 pack.captions 里提到的每个地名，在对应时刻是否：
//   1. 落在当前机位画面安全区内（排除已被 3D 全景或全屏实拍覆盖的时段）；
//   2. 满足 site.minZoom（不会因缩放级别太小被隐藏）；
//   3. 已被 beats.active 点亮（避免旁白讲圣彼得堡时画面只亮莫斯科）。
// 用法：node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--width 720] [--height 819]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MS = require('../tuner/assets/mapstage-story.js');

const args = process.argv.slice(2);
let packFile = '', storyFile = '', W = 720, H = 819;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--story') storyFile = args[++i] || '';
  else if (a === '--width') W = Number(args[++i]) || 720;
  else if (a === '--height') H = Number(args[++i]) || 819;
  else if (!packFile && !a.startsWith('--')) packFile = a;
}
if (!packFile || !storyFile) {
  console.error('用法: node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json> [--width 720] [--height 819]');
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
    const zoomOk = (st.spotlightActive && isActive) || site.minZoom == null || cam.zoom >= site.minZoom - 0.02;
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

if (!issues.length) {
  console.log('sync ok (0 caption-to-map mismatches)');
  process.exit(0);
}
console.log(`发现 ${issues.length} 处旁白与地图对位偏差：`);
for (const x of issues) {
  console.log(`  - [${x.t}] 旁白提「${x.site}」("${x.text}") -> inView=${x.inView} pt=${JSON.stringify(x.pt)} zoom=${x.zoom}/min=${x.minZoom} active=${x.isActive} (当前高亮=${JSON.stringify(x.actualActive)})`);
}
process.exit(1);
