#!/usr/bin/env node
// 导演节奏自检：支持单查 pack.json，或传 --story <story.json> 做 story+pack 联合检查
//（开头 4 秒法则、防死屏、离开地图超时、主持人句界切换、快切组、全片唯一 hero: true、素材占比、30 秒切换密度）。
// 用法：node mapstage/runtime/check-rhythm.mjs <pack.json> [--story <story.json>] [--allow-warnings]
// 退出码：lint 硬错误或节奏告警时 1；加 --allow-warnings 时告警不导致失败。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { directionIssues } from './lib/direction.mjs';

const require = createRequire(import.meta.url);
const Pack = require('../tuner/assets/mapstage-pack.js');

const args = process.argv.slice(2);
const allowWarnings = args.includes('--allow-warnings');
let storyFile = '';
let file = '';
const usage = '用法: node mapstage/runtime/check-rhythm.mjs <pack.json> [--story <story.json>] [--viewport 720x1280] [--fps 24] [--require-evidence] [--allow-warnings]';
let viewport = [720,1280], fps;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--allow-warnings' || a === '--require-evidence') continue;
  if (a === '--fps') {
    fps=Number(args[++i]);
    if (!Number.isFinite(fps)||fps<=0) { console.error(usage); process.exit(2); }
    continue;
  }
  if (a === '--viewport') {
    if (!/^[1-9]\d*x[1-9]\d*$/.test(args[++i])) { console.error(usage); process.exit(2); }
    viewport = args[i].split('x').map(Number);
    continue;
  }
  if (a === '--story') {
    const next = args[i + 1];
    if (!next || next.startsWith('--')) {
      console.error('参数错误：--story 必须提供 story.json 路径\n' + usage);
      process.exit(2);
    }
    storyFile = args[++i];
    continue;
  }
  if (a.startsWith('--story=')) {
    const val = a.slice('--story='.length).trim();
    if (!val) {
      console.error('参数错误：--story= 不能为空\n' + usage);
      process.exit(2);
    }
    storyFile = val;
    continue;
  }
  if (a.startsWith('--')) {
    console.error('未知参数：' + a + '\n' + usage);
    process.exit(2);
  }
  if (!file) file = a;
  else {
    console.error('多余参数：' + a + '\n' + usage);
    process.exit(2);
  }
}
if (!file) {
  console.error(usage);
  process.exit(2);
}
const abs = path.resolve(file);
let pack;
try {
  pack = JSON.parse(fs.readFileSync(abs, 'utf8'));
} catch (err) {
  console.error('读不了 pack.json: ' + err.message);
  process.exit(2);
}
let story = null;
if (storyFile) {
  try {
    story = JSON.parse(fs.readFileSync(path.resolve(storyFile), 'utf8'));
  } catch (err) {
    console.error('读不了 story.json: ' + err.message);
    process.exit(2);
  }
}

const errors = [
  ...(args.includes('--require-evidence') && !story?.evidence?.claims?.length ?
    ['需要非空的 story.evidence.claims 和配套来源'] : []),
  ...(story ? directionIssues(story, pack, ...viewport, fps) : []),
  ...(story ? require('../tuner/assets/mapstage-story.js').transportIssues(story) : []),
  ...Pack.lintPack(pack),
  ...(story && typeof Pack.productionGates === 'function' ? Pack.productionGates(pack, story) : []),
];
const warnings = Pack.rhythmIssues(pack, story);
if (errors.length) {
  console.log('硬错误（必须先修，禁止起渲）：');
  errors.forEach(e => console.log('  - ' + e));
}
if (warnings.length) {
  console.log('节奏告警（调整分镜或在交付说明里写明保留理由）：');
  warnings.forEach(w => console.log('  - ' + w));
}
if (!errors.length && !warnings.length) {
  console.log(story ? 'rhythm ok (joint story+pack)' : 'rhythm ok');
  process.exit(0);
}
if (errors.length) process.exit(1);
process.exit(allowWarnings ? 0 : 1);
