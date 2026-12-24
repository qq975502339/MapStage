#!/usr/bin/env node
// 从 pack.json 的 media[] 生成 CREDITS.md 出处清单。
//   node mapstage/runtime/make-credits.mjs <pack.json> [-o CREDITS.md]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function fmt(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

export function creditsMarkdown(pack) {
  const media = Array.isArray(pack && pack.media) ? pack.media : [];
  const lines = [`# 素材出处（${pack.id || 'pack'}）`, ''];
  if (!media.length) {
    lines.push('本片未使用实拍/档案素材。', '');
    return lines.join('\n');
  }
  lines.push('| 时间 | id | 类型 | 标注 | 署名 / 出处 | 许可 | 链接 |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const m of media) {
    lines.push(`| ${fmt(m.t0)}–${fmt(m.t1)} | ${m.id} | ${m.kind} | ${m.label} | ${m.credit} | ${m.license} | ${m.source || ''} |`);
  }
  lines.push('', '> 仅作评论、解读性引用；新闻画面需裁台标；如版权方提出异议，请替换或删除对应片段。', '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (!args[0] || args[0].startsWith('-')) {
    console.error('用法：node make-credits.mjs <pack.json> [-o CREDITS.md]');
    process.exit(1);
  }
  const packPath = path.resolve(args[0]);
  const outIdx = args.indexOf('-o');
  const outPath = outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : path.join(path.dirname(packPath), 'CREDITS.md');
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  fs.writeFileSync(outPath, creditsMarkdown(pack), 'utf8');
  console.log(outPath);
}
