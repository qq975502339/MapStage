#!/usr/bin/env node
// 导演节奏自检：检查 pack.json 的数字人形态节奏、实拍素材时长/占比/连续/冲突、30 秒总切换次数。
// 用法：node mapstage/runtime/check-rhythm.mjs <pack.json> [--allow-warnings]
// 退出码：lint 硬错误或节奏告警时 1；加 --allow-warnings 时告警不导致失败。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pack = require('../tuner/assets/mapstage-pack.js');

const args = process.argv.slice(2);
const allowWarnings = args.includes('--allow-warnings');
const file = args.find(a => !a.startsWith('--'));
if (!file) {
  console.error('用法: node mapstage/runtime/check-rhythm.mjs <pack.json> [--allow-warnings]');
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

const errors = Pack.lintPack(pack);
const warnings = Pack.rhythmIssues(pack);
if (errors.length) {
  console.log('错误（必须先修）：');
  errors.forEach(e => console.log('  - ' + e));
}
if (warnings.length) {
  console.log('节奏告警（调整分镜或在交付说明里写明保留理由）：');
  warnings.forEach(w => console.log('  - ' + w));
}
if (!errors.length && !warnings.length) {
  console.log('rhythm ok');
  process.exit(0);
}
if (errors.length) process.exit(1);
process.exit(allowWarnings ? 0 : 1);
