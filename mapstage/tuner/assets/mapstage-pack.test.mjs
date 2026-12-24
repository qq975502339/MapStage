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

// 4. media[] 与 pip.shots[]：lint、时间窗查询、帧号、节奏告警、schema
{
  const showcase = {
    version: 1, id: 'media-pack', duration: 30, layout: 'full',
    safeArea: { bottomPct: 0.18 },
    pip: {
      enabled: true, src: 'out/avatar.mp4',
      shots: [
        { t0: 0, t1: 5, mode: 'window', side: 'right' },
        { t0: 5, t1: 10, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
        { t0: 10, t1: 15, mode: 'window', side: 'left' },
        { t0: 18, t1: 26, mode: 'pip', position: 'br', shape: 'rounded', widthPct: 0.22 },
      ],
    },
    media: [
      {
        id: 'clip-1', kind: 'clip', src: 'assets/clips/archival', t0: 3, t1: 6.5,
        layout: 'frame', fit: 'contain', frames: 90, fps: 30, zoom: 1.2, ax: 0.85, ay: 0,
        label: '资料画面', credit: '央视新闻 / 评论引用', source: 'https://example.com/a', license: 'editorial-reference',
      },
      {
        id: 'photo-1', kind: 'photo', src: 'assets/photos/xxx.jpg', t0: 20, t1: 24,
        layout: 'full', label: '资料照', credit: '作者 / CC BY-SA 4.0', license: 'cc-by-sa',
      },
    ],
  };
  assert.deepEqual(Pack.lintPack(showcase), []);
  checkPack(showcase, schema, 'media-pack');
  assert.deepEqual(Pack.pipRhythmIssues(showcase), []);

  // 帧序列：从 1 开始，按 fps 取帧并夹在 frames 内
  const clip = showcase.media[0];
  assert.equal(Pack.mediaFrameAt(clip, 3), 1);
  assert.equal(Pack.mediaFrameAt(clip, 3.1), 4);
  assert.equal(Pack.mediaFrameAt(clip, 6.4), 90);
  assert.equal(Pack.activeMediaAt(showcase, 4).map(m => m.id).join(','), 'clip-1');
  assert.equal(Pack.activeMediaAt(showcase, 7).length, 0);

  // 数字人出镜段：按时间取段；无 shots 时回落到旧行为
  assert.equal(Pack.pipShotAt(showcase, 2).mode, 'window');
  assert.equal(Pack.pipShotAt(showcase, 7).mode, 'pip');
  assert.equal(Pack.pipShotAt(showcase, 12).mode, 'window');
  assert.equal(Pack.pipShotAt(showcase, 16), null);
  assert.equal(Pack.pipShotAt(showcase, 20).mode, 'pip');
  const legacy = { version: 1, id: 'legacy', duration: 10, layout: 'split', pip: { enabled: true, t0: 1, t1: 5 } };
  assert.equal(Pack.pipShotAt(legacy, 0.5), null);
  assert.equal(Pack.pipShotAt(legacy, 3).mode, 'split');
  const oldFull = { version: 1, id: 'old-full', duration: 10, layout: 'full', pip: { enabled: true, position: 'br' } };
  assert.equal(Pack.pipShotAt(oldFull, 3).mode, 'pip');

  // 节奏告警：少于 3 秒、30 秒内换超过 5 次
  const rushed = {
    version: 1, id: 'rushed', duration: 40,
    pip: { shots: [0, 2, 4, 6, 8, 10, 12].map((t0, i) => ({ t0, t1: t0 + 2, mode: i % 2 ? 'pip' : 'split' })) },
  };
  assert.ok(Pack.pipRhythmIssues(rushed).some(msg => msg.includes('少于 3 秒')));
  assert.ok(Pack.pipRhythmIssues(rushed).some(msg => msg.includes('超过 4–5 次')));

  // 导演节奏检查：正常的数字人 + 实拍组合没有告警
  const cleanRhythm = {
    version: 1, id: 'clean-rhythm', duration: 30, layout: 'full',
    pip: {
      shots: [
        { t0: 0, t1: 10, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
        { t0: 14, t1: 20, mode: 'window', side: 'right' },
        { t0: 20, t1: 26, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
      ],
    },
    media: [{ id: 'p1', kind: 'photo', src: 'a.jpg', t0: 10, t1: 14, layout: 'frame', label: '资料照', credit: 'c', license: 'cc-by-sa' }],
  };
  assert.deepEqual(Pack.rhythmIssues(cleanRhythm), []);

  // 节奏告警：素材过短/偏长/占比超限/同素材紧挨/30 秒切换过多
  const longMedia = {
    version: 1, id: 'long-media', duration: 20,
    media: [
      { id: 'short', kind: 'photo', src: 'a.jpg', t0: 0, t1: 1, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
      { id: 'long', kind: 'clip', src: 'b', t0: 2, t1: 11, layout: 'frame', frames: 270, label: '资料画面', credit: 'c', license: 'l' },
    ],
  };
  const longIssues = Pack.rhythmIssues(longMedia);
  assert.ok(longIssues.some(m => m.includes('过短')));
  assert.ok(longIssues.some(m => m.includes('过长')));
  assert.ok(longIssues.some(m => m.includes('超过历史/地理类建议上限')));

  const adjacentSame = {
    version: 1, id: 'adjacent', duration: 30,
    media: [
      { id: 'm1', kind: 'photo', src: 'same.jpg', t0: 5, t1: 8, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
      { id: 'm2', kind: 'photo', src: 'same.jpg', t0: 8.2, t1: 11, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  assert.ok(Pack.rhythmIssues(adjacentSame).some(m => m.includes('同一 src 且紧挨')));

  const manyCuts = {
    version: 1, id: 'many-cuts', duration: 40, genre: 'current',
    media: [0, 3.5, 7, 10.5, 14, 17.5].map((t0, i) => ({
      id: 'm' + i, kind: 'photo', src: 'p' + i + '.jpg', t0, t1: t0 + 2.5,
      layout: 'frame', label: '资料照', credit: 'c', license: 'l',
    })),
  };
  assert.ok(Pack.rhythmIssues(manyCuts).some(m => m.includes('次切换')));
  assert.ok(!Pack.rhythmIssues(manyCuts).some(m => m.includes('建议上限')));

  assert.ok(Pack.lintPack({ version: 1, id: 'bad-genre', duration: 10, genre: 'x' }).some(e => e.includes('genre')));

  // lint 拦截：重叠、非法形态、素材缺署名/许可、clip 缺 frames、时间越界
  assert.ok(Pack.lintPack({
    version: 1, id: 'bad-pip', duration: 20,
    pip: { shots: [{ t0: 0, t1: 6, mode: 'split' }, { t0: 5, t1: 10, mode: 'weird' }] },
  }).length >= 2);
  assert.ok(Pack.lintPack({
    version: 1, id: 'no-full', duration: 20,
    pip: { shots: [{ t0: 0, t1: 6, mode: 'full' }] },
  }).some(e => e.includes('mode 只能是 split / pip / window')));
  // 一条片里可以按段落自由混用 split / pip / window：主持人形态决定当时版式
  const mixed = {
    version: 1, id: 'mixed', duration: 30, layout: 'split',
    pip: {
      shots: [
        { t0: 0, t1: 10, mode: 'split' },
        { t0: 10, t1: 16, mode: 'window', side: 'right' },
        { t0: 16, t1: 22, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
        { t0: 24, t1: 30, mode: 'split' },
      ],
    },
  };
  assert.deepEqual(Pack.lintPack(mixed), []);
  assert.equal(Pack.layoutAt(mixed, 2, 'split'), 'split');
  assert.equal(Pack.layoutAt(mixed, 12, 'split'), 'full');
  assert.equal(Pack.layoutAt(mixed, 18, 'split'), 'full');
  assert.equal(Pack.layoutAt(mixed, 23, 'split'), 'full');
  assert.equal(Pack.layoutAt(mixed, 26, 'split'), 'split');
  assert.equal(Pack.layoutAt(legacy, 3, 'split'), 'split');
  assert.equal(Pack.layoutAt(oldFull, 3, 'full'), 'full');
  // 全屏实拍在播时强制满屏（用于主持人自动缩右上圆窗），结束后回到原段落版式
  const withFullMedia = {
    version: 1, id: 'full-media', duration: 30,
    pip: { shots: [{ t0: 0, t1: 30, mode: 'split' }] },
    media: [{
      id: 'm1', kind: 'photo', src: 'a.jpg', t0: 10, t1: 14,
      layout: 'full', label: '资料照', credit: 'c', license: 'l',
    }],
  };
  assert.deepEqual(Pack.lintPack(withFullMedia), []);
  assert.equal(Pack.layoutAt(withFullMedia, 12, 'split'), 'full');
  assert.equal(Pack.layoutAt(withFullMedia, 20, 'split'), 'split');
  // 片头 t=0 就是全屏实拍时，layoutAt(0) 也应直接判定为 full
  const openingFullMedia = {
    version: 1, id: 'opening-full', duration: 20, layout: 'split',
    pip: { shots: [{ t0: 0, t1: 20, mode: 'split' }] },
    media: [{ id: 'm0', kind: 'photo', src: 'a.jpg', t0: 0, t1: 3, layout: 'full', label: '资料照', credit: 'c', license: 'l' }],
  };
  assert.equal(Pack.layoutAt(openingFullMedia, 0, 'split'), 'full');
  // 共用顶层 pip.src 切形态时视频时间应连续播放，不跳回 0；仅各段独立 shot.src 才从 shot.t0 起算
  const sharedSrcPack = {
    version: 1, id: 'shared-src', duration: 30,
    pip: {
      src: 'out/avatar.mp4', t0: 1.0,
      shots: [
        { t0: 0, t1: 10, mode: 'split' },
        { t0: 10, t1: 20, mode: 'pip', position: 'tr', shape: 'circle' },
        { t0: 20, t1: 30, mode: 'window', side: 'right', widthPct: 0.3, src: 'out/s3.mp4' },
      ],
    },
  };
  assert.equal(Pack.presenterTimeAt(sharedSrcPack, sharedSrcPack.pip.shots[1], 14.5), 13.5);
  assert.equal(Pack.presenterTimeAt(sharedSrcPack, sharedSrcPack.pip.shots[2], 24.5), 4.5);
  const badMedia = {
    version: 1, id: 'bad-media', duration: 10,
    media: [
      { id: 'a', kind: 'clip', src: 'x', t0: 0, t1: 5, layout: 'frame', label: '资料画面' },
      { id: 'a', kind: 'photo', src: 'y.jpg', t0: 8, t1: 12, layout: 'grid', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  const badErrs = Pack.lintPack(badMedia);
  assert.ok(badErrs.some(e => e.includes('id 重复')));
  assert.ok(badErrs.some(e => e.includes('frames')));
  assert.ok(badErrs.some(e => e.includes('缺 credit')));
  assert.ok(badErrs.some(e => e.includes('缺 license')));
  assert.ok(badErrs.some(e => e.includes('layout 只能是')));
  assert.ok(badErrs.some(e => e.includes('t0/t1 不合法')));
}

console.log('mapstage-pack.test ok');
