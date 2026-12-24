import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const Pack = require('./mapstage-pack.js');

// 1. parseCaptionText 行内双色/三色高亮解析
{
  const segs = Pack.parseCaptionText('摊开地图，**宁夏**只有 ==6.64万==，直连 ~~中卫~~！');
  assert.deepEqual(segs, [
    { text: '摊开地图，', accent: null },
    { text: '宁夏', accent: 'gold' },
    { text: '只有 ', accent: null },
    { text: '6.64万', accent: 'red' },
    { text: '，直连 ', accent: null },
    { text: '中卫', accent: 'cyan' },
    { text: '！', accent: null },
  ]);
  assert.deepEqual(Pack.parseCaptionText('纯白字幕'), [{ text: '纯白字幕', accent: null }]);
}

// 2. calloutsAt / captionAt / chaptersStateAt / activeOverlaysAt（含 t === duration 片尾端点）
{
  const sample = {
    version: 1,
    id: 'unit-pack',
    duration: 20,
    layout: 'split',
    topic: '测试主题',
    callouts: [
      { t0: 0, t1: 5, style: 'headline', text: '测试 **金句**' },
      { t0: 5, t1: 10, style: 'timeline', nodes: ['1929', '1954', '1958'] },
      { t0: 10, t1: 20, style: 'stamp', text: '定格' },
    ],
    chapters: [
      { label: '一', t0: 0, t1: 10 },
      { label: '二', t0: 10, t1: 20 },
    ],
    captions: [
      { t0: 0.5, t1: 5, text: '第一句 **高亮**' },
      { t0: 15, t1: 20, text: '片尾句' },
    ],
    overlays: [
      { id: 'ov1', kind: 'note', slot: 'tl', t0: 12, t1: 20, bullets: ['要点1'] },
      {
        id: 'ov2', kind: 'treaty', slot: 'bl', t0: 2, t1: 8, kicker: '1896 · 历史条约', title: '《中俄密约》',
        sides: [{ name: '大清', colors: ['#f4c542', '#d97706'] }, { name: '沙俄', colors: ['#fff', '#1d4ed8', '#c0272d'] }],
        bullets: ['借道东北修路'], seal: '密约',
      },
      {
        id: 'ov3', kind: 'fact', slot: 'tl', t0: 8, t1: 12, kicker: '逆袭', stat: '160万',
        sparkline: { values: [2, 15, 50, 110, 160], startLabel: '1893', endLabel: '今日' },
      },
    ],
    avatars: {
      'space-engineer': '<svg viewBox="0 0 110 122"><circle cx="55" cy="56" r="24" fill="#fde3c4"/></svg>',
    },
    bubbles: [
      { id: 'b1', archetype: 'noble', mood: 'smug', accent: '#5a4d94', slot: 'br', tag: '维也纳', t0: 6, t1: 20, text: '加利西亚归**维也纳**！' },
      { id: 'b2', archetype: 'space-engineer', slot: 'bl', tag: '航天总师', t0: 1, t1: 5, text: '按主题定制的**专属头像**！' },
    ],
  };
  assert.deepEqual(Pack.lintPack(sample), []);
  assert.equal(Pack.validatePack(sample), true);
  assert.equal(Pack.activeBubblesAt(sample, 5.9).length, 0);
  assert.equal(Pack.activeBubblesAt(sample, 20).length, 1);
  for (const arch of ['official', 'emperor', 'general', 'noble', 'scholar', 'worker', 'farmer', 'merchant', 'knight', 'narrator']) {
    const svg = Pack.buildAvatarSvg(arch, '#c0272d', 'shock', false);
    assert.ok(svg.includes('viewBox="0 0 110 122"'), arch + ' should use 110x122 high-detail viewBox');
  }
  assert.equal(Pack.calloutsAt(sample, 2).length, 1);
  assert.equal(Pack.calloutsAt(sample, 20)[0].text, '定格');
  assert.equal(Pack.captionAt(sample, 0.2), null);
  assert.equal(Pack.captionAt(sample, 20).text, '片尾句');

  const ch20 = Pack.chaptersStateAt(sample, 20);
  assert.equal(ch20.activeIndex, 1);
  assert.equal(ch20.items[0].done, true);
  assert.equal(ch20.items[1].progress, 1);
  assert.equal(Pack.activeOverlaysAt(sample, 20).length, 1);
}

// 3. lintPack 拦截非法配置
{
  assert.ok(Pack.lintPack({ version: 2, duration: 0, layout: 'weird' }).length >= 3);
  assert.ok(Pack.lintPack({
    version: 1, id: 'bad', duration: 10,
    callouts: [{ t0: 0, t1: 5, style: 'timeline' }],
    chapters: [{ label: 'A', t0: 0, t1: 6 }, { label: 'B', t0: 5, t1: 10 }],
    overlays: [{ id: 'x', kind: 'bar-chart', t0: 0, t1: 10 }],
  }).length >= 3);
}

// Recursively check the schema keywords used by pack.schema.json, including nested unknown fields.
function checkPack(value, spec, path) {
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  const types = [].concat(spec.type || type);
  assert.ok(types.includes(type) || (types.includes('integer') && Number.isInteger(value)), path + ' type');
  if (spec.enum) assert.ok(spec.enum.includes(value), path + ' enum');
  if ('const' in spec) assert.equal(value, spec.const, path);
  if ('minimum' in spec) assert.ok(value >= spec.minimum, path);
  if ('exclusiveMinimum' in spec) assert.ok(value > spec.exclusiveMinimum, path);
  if ('maximum' in spec) assert.ok(value <= spec.maximum, path);
  if ('minLength' in spec) assert.ok(value.length >= spec.minLength, path);
  if ('minItems' in spec) assert.ok(value.length >= spec.minItems, path);
  if (type === 'array' && spec.items) value.forEach((item, i) => checkPack(item, spec.items, path + '[' + i + ']'));
  if (type !== 'object') return;
  for (const key of spec.required || []) assert.ok(Object.hasOwn(value, key), path + ' missing ' + key);
  for (const [key, child] of Object.entries(value)) {
    const rule = spec.properties?.[key] ?? spec.additionalProperties;
    assert.notEqual(rule, false, path + ' unexpected ' + key);
    if (typeof rule === 'object') checkPack(child, rule, path + '.' + key);
  }
}
const schema = JSON.parse(readFileSync(join(here, '../../schemas/pack.schema.json'), 'utf8'));
const examples = join(here, '../../site/examples');
for (const file of readdirSync(examples).filter(name => /^pack-.*\.json$/.test(name))) {
  const pack = JSON.parse(readFileSync(join(examples, file), 'utf8'));
  assert.deepEqual(Pack.lintPack(pack), [], file + ' lint failed');
  checkPack(pack, schema, file);
}
const ov = { id: 'x', kind: 'fact', t0: 0, t1: 1, keepInPanorama: true };
checkPack(ov, schema.properties.overlays.items, 'overlay');
assert.throws(() => checkPack({ ...ov, keepIn3d: true }, schema.properties.overlays.items, 'overlay'), /unexpected/);
assert.throws(() => checkPack({ ...ov, keepInPanorama: 1 }, schema.properties.overlays.items, 'overlay'), /type/);

console.log('mapstage-pack.test ok');
