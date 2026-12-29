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
      { id: 'b1', archetype: 'merchant', mood: 'smug', accent: '#5a4d94', slot: 'br', tag: '货主', t0: 6, t1: 20, text: '这批货改走**铁路**！' },
      { id: 'b2', archetype: 'space-engineer', slot: 'bl', tag: '航天总师', t0: 1, t1: 5, text: '按主题定制的**专属头像**！' },
    ],
  };
  assert.deepEqual(Pack.lintPack(sample), []);
  assert.equal(Pack.validatePack(sample), true);
  assert.equal(Pack.activeBubblesAt(sample, 5.9).length, 0);
  assert.equal(Pack.activeBubblesAt(sample, 20).length, 1);
  for (const arch of ['official', 'emperor', 'general', 'scholar', 'worker', 'farmer', 'merchant', 'narrator']) {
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
  if ('maxItems' in spec) assert.ok(value.length <= spec.maxItems, path);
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
    version: 1, id: 'long-media', duration: 16, genre: 'modern',
    media: [
      { id: 'short', kind: 'photo', src: 'a.jpg', t0: 0, t1: 1, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
      { id: 'long', kind: 'clip', src: 'b', t0: 2, t1: 11, layout: 'frame', frames: 270, label: '资料画面', credit: 'c', license: 'l' },
    ],
  };
  const longIssues = Pack.rhythmIssues(longMedia);
  assert.ok(longIssues.some(m => m.includes('过短')));
  assert.ok(longIssues.some(m => m.includes('过长')));
  assert.ok(longIssues.some(m => m.includes('超过建议上限 60%')));
  assert.ok(Pack.lintPack({ ...longMedia, genre: 'ancient' }).some(m => m.includes('pack.genre')));
  for (const genre of ['history','modern','current']) {
    assert.ok(!Pack.lintPack({ ...longMedia, genre }).some(m => m.includes('pack.genre')));
  }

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

// 5. 借鉴 wallstreet 节奏与组件升级：versus / chain / verdict / doc+highlights / hero / morph / 联合 story+pack 导演节奏检查
{
  const upgraded = {
    version: 1, id: 'ws-upgrade', duration: 30, layout: 'split',
    topic: '联合节奏测试',
    captions: [
      { t0: 0.2, t1: 4.8, text: '开篇第一句，先把**问题**立住。' },
      { t0: 5.0, t1: 10.0, text: '第二句切到**右侧竖窗**，展开对比。' },
      { t0: 10.2, t1: 15.0, text: '第三句看三步**因果链**。' },
      { t0: 15.2, t1: 20.0, text: '第四句翻开==原件档案==划重点。' },
      { t0: 20.2, t1: 24.5, text: '第五句切两镜实拍快切。' },
      { t0: 24.8, t1: 29.5, text: '最后定调：**地理决定命运**。' },
    ],
    callouts: [
      { t0: 0.2, t1: 4.5, style: 'headline', text: '为何**改道**？' },
    ],
    overlays: [
      {
        id: 'vs1', kind: 'versus', slot: 'bottom', t0: 5.2, t1: 9.8,
        kicker: '双线对比', title: '绕行 vs 借道', win: 'right', vs: 'VS',
        left: { head: '北线绕行', value: '2,100 km', sub: '冻土施工难', color: '#4dd8ff', bullets: ['多绕近 600 公里'] },
        right: { head: '东北直穿', value: '1,520 km', sub: '直线省工期', color: '#ffd447', bullets: ['直插海参崴'] },
        source: '俄国交通部 1896 勘测档案',
      },
      {
        id: 'ch1', kind: 'chain', slot: 'bottom', t0: 10.3, t1: 14.8,
        kicker: '因果推进', title: '为何必须借道',
        steps: [
          { label: '缺出海口', value: '海参崴冰封', sub: '冬季 4 个月停航' },
          { label: '绕行太慢', value: '+580 km', sub: '预算翻倍' },
          { label: '签密约借道', value: '1896', sub: '中东铁路落地' },
        ],
      },
      {
        id: 'vd1', kind: 'verdict', slot: 'center', t0: 25.0, t1: 29.5, hero: true,
        kicker: '核心结论', stat: '580 km', title: '一条铁路改变东北百年格局',
        lines: ['不是省路费，而是抢**不冻港**与**时间窗口**'],
        source: '历史地理档案汇总',
      },
    ],
    pip: {
      enabled: true, morph: true, src: 'out/avatar.mp4',
      shots: [
        { t0: 0, t1: 5.0, mode: 'split' },
        { t0: 5.0, t1: 15.0, mode: 'window', side: 'right', widthPct: 0.30 },
        { t0: 15.0, t1: 25.0, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
        { t0: 25.0, t1: 30.0, mode: 'split' },
      ],
    },
    media: [
      {
        id: 'doc1', kind: 'doc', src: 'assets/docs/treaty.png', t0: 15.4, t1: 19.6,
        layout: 'frame', masthead: '1896 · 圣彼得堡公报', imgSize: [1600, 1000],
        highlights: [{ t0: 16.0, t1: 17.5, rect: [180, 320, 680, 64] }],
        label: '档案原件', credit: '公版历史报刊', license: 'public-domain',
      },
      {
        id: 'cut1', kind: 'photo', src: 'assets/photos/a.jpg', t0: 20.5, t1: 22.0,
        layout: 'full', transition: 'cut', label: '资料照', credit: '作者A', license: 'cc-by-sa',
      },
      {
        id: 'cut2', kind: 'photo', src: 'assets/photos/b.jpg', t0: 22.0, t1: 23.8,
        layout: 'full', transition: 'cut', label: '资料照', credit: '作者B', license: 'cc-by-sa',
      },
    ],
  };
  const jointStory = {
    version: 1, id: 'ws-story', duration: 30,
    shots: [
      { t: 0, center: [120, 45], zoom: 4.5 },
      { t: 5.0, center: [126, 46], zoom: 5.5 },
      { t: 10.2, center: [130, 44], zoom: 6.0 },
      { t: 15.2, center: [125, 43], zoom: 5.8 },
      { t: 20.2, center: [122, 41], zoom: 5.5 },
      { t: 25.0, center: [126, 45], zoom: 4.8 },
    ],
    routes: [{ id: 'r1', draw: [1.0, 9.0] }],
    markers: [],
    panoramas: [],
  };
  assert.deepEqual(Pack.lintPack(upgraded), []);
  checkPack(upgraded, schema, 'ws-upgrade');
  assert.deepEqual(Pack.rhythmIssues(upgraded, jointStory), []);

  // presenterSpecAt 确定性计算 split / window / pip / auto-pip 矩形
  const spSplit = Pack.presenterSpecAt(upgraded, 2.0, { width: 720, height: 1280 });
  const spWin = Pack.presenterSpecAt(upgraded, 7.0, { width: 720, height: 1280 });
  const spAutoPip = Pack.presenterSpecAt(upgraded, 21.0, { width: 720, height: 1280 });
  assert.equal(spSplit.mode, 'split');
  assert.equal(spWin.mode, 'window');
  assert.equal(spAutoPip.mode, 'pip');
  assert.equal(spAutoPip.shape, 'circle');
  assert.ok(spWin.width > spAutoPip.width);

  // 反向测试：句中切形态 + 开头 4 秒堆叠 + 死屏 + 离开地图超时 + 缺/多 hero + 超 3 镜快切组
  const midSentenceSwitch = {
    ...upgraded,
    pip: {
      shots: [
        { t0: 0, t1: 7.5, mode: 'split' }, // 7.5s 落在第二句 [5.0, 10.0] 中间！
        { t0: 7.5, t1: 30, mode: 'pip' },
      ],
    },
  };
  assert.ok(Pack.rhythmIssues(midSentenceSwitch).some(m => m.includes('半句话中间切换形态')));

  const crowdedOpening = {
    version: 1, id: 'crowd', duration: 20,
    callouts: [
      { t0: 0.2, t1: 3, style: 'headline', text: 'A', hero: true },
      { t0: 1.5, t1: 3.5, style: 'pill', text: 'B', hero: true },
    ],
    overlays: [{ id: 'o1', kind: 'note', t0: 2.0, t1: 5, bullets: ['x'] }],
    bubbles: [{ id: 'b1', t0: 2.5, t1: 5, text: 'hi' }],
  };
  const crowdIssues = Pack.rhythmIssues(crowdedOpening);
  assert.ok(crowdIssues.some(m => m.includes('开头 4 秒内最大同时并发')));
  assert.ok(crowdIssues.some(m => m.includes('处 hero: true')));

  const noHeroDeadScreen = {
    version: 1, id: 'dead', duration: 25,
    callouts: [{ t0: 0.2, t1: 3, style: 'headline', text: '开场' }],
    media: [{ id: 'f1', kind: 'photo', src: 'a.jpg', t0: 14, t1: 19.5, layout: 'full', label: '资料照', credit: 'c', license: 'l' }],
  };
  const deadStory = { version: 1, id: 's', duration: 25, shots: [{ t: 0, center: [100, 35], zoom: 4 }] };
  const deadIssues = Pack.rhythmIssues(noHeroDeadScreen, deadStory);
  assert.ok(deadIssues.some(m => m.includes('死屏风险')));
  assert.ok(deadIssues.some(m => m.includes('连续离开地图主舞台')));
  assert.ok(deadIssues.some(m => m.includes('未标 hero: true')));

  // 4 镜连续快切组告警
  const fourCutBlock = {
    version: 1, id: 'four-cut', duration: 30,
    callouts: [{ t0: 0.2, t1: 3, style: 'headline', text: 'A', hero: true }],
    media: [0, 1, 2, 3].map(i => ({
      id: 'c' + i, kind: 'photo', src: 'p' + i + '.jpg',
      t0: 8 + i * 1.2, t1: 8 + (i + 1) * 1.2,
      layout: 'frame', transition: 'cut', label: '资料照', credit: 'c', license: 'l',
    })),
  };
  assert.ok(Pack.rhythmIssues(fourCutBlock).some(m => m.includes('超过 3 镜建议上限')));

  // lint 拦截非法 versus / chain / verdict / highlights
  const badNew = Pack.lintPack({
    version: 1, id: 'bad-new', duration: 10,
    overlays: [
      { id: 'v1', kind: 'versus', t0: 0, t1: 5, win: 'middle' },
      { id: 'c1', kind: 'chain', t0: 0, t1: 5, steps: [{ label: 'only one' }] },
      { id: 'd1', kind: 'verdict', t0: 0, t1: 5 },
    ],
    media: [{
      id: 'm1', kind: 'doc', src: 'x.png', t0: 0, t1: 5, layout: 'frame', transition: 'wipe',
      imgSize: [0, 100], highlights: [{ t0: 3, t1: 2, rect: [1, 2] }],
      label: '档案', credit: 'c', license: 'l',
    }],
  });
  assert.ok(badNew.some(e => e.includes('versus 必须提供 left 与 right')));
  assert.ok(badNew.some(e => e.includes('chain 必须提供至少 2 条 steps')));
  assert.ok(badNew.some(e => e.includes('verdict 必须提供')));
  assert.ok(badNew.some(e => e.includes('transition 只能是')));
  assert.ok(badNew.some(e => e.includes('imgSize')));
  assert.ok(badNew.some(e => e.includes('highlights[0]')));

  // 6 个新增 vpro 版式组件（newspile / share / rank / line / ask / voices）：lint + schema
  const extraComponents = {
    version: 1, id: 'ws-extra-6', duration: 30, layout: 'full',
    overlays: [
      {
        id: 'ask1', kind: 'ask', slot: 'center', t0: 0.2, t1: 4.0, kicker: '开篇悬念',
        lines: ['为什么修一条铁路，', '竟然要绕开**本国领土**？'],
      },
      {
        id: 'np1', kind: 'newspile', slot: 'center', t0: 4.5, t1: 9.0, stamp: '各方震动',
        items: [
          { source: '圣彼得堡公报', date: '1896.06', head: '远东铁路获准直穿满洲腹地' },
          { source: '伦敦泰晤士报', date: '1896.09', head: '俄国借道东北，远东均势改写' },
          { source: '东京朝日新闻', date: '1896.10', head: '不冻港之争提前打响' },
        ],
      },
      {
        id: 'sh1', kind: 'share', slot: 'bottom', t0: 9.5, t1: 14.0,
        kicker: '运力占比', title: '中东铁路占东北外贸货运比重', value: 68, label: '占全区运力三分之二',
        segments: [
          { label: '中东铁路干线', value: 68, color: '#ffd447' },
          { label: '水运与传统驿道', value: 32, color: '#4dd8ff' },
        ],
      },
      {
        id: 'rk1', kind: 'rank', slot: 'bottom', t0: 14.5, t1: 19.0,
        kicker: '里程排行', title: '1900 年代主要干线里程', unit: ' km',
        items: [
          { label: '西伯利亚主干', value: 9288 },
          { label: '中东铁路干支线', value: 2489, hl: true },
          { label: '南满铁路支线', value: 1129 },
        ],
      },
      {
        id: 'ln1', kind: 'line', slot: 'bottom', t0: 19.5, t1: 24.5,
        kicker: '人口爆发', title: '哈尔滨人口十年跃升（万人）', unit: '万',
        data: [
          { label: '1898', value: 1 },
          { label: '1903', value: 4 },
          { label: '1907', value: 8 },
          { label: '1912', value: 16 },
        ],
        marks: [{ index: 1, label: '通车', value: '4万' }, { index: 3, label: '枢纽成型', value: '16万' }],
        source: '东北历史人口统计',
      },
      {
        id: 'vc1', kind: 'voices', slot: 'bottom', t0: 25.0, t1: 29.5, hero: true,
        kicker: '朝野争论', title: '借道前夕的三方表态',
        items: [
          { who: '维特', text: '直线穿行可省 **580 公里**，必须借道！', color: '#ffd447' },
          { who: '清廷主和派', text: '以路换援，可制衡日本。', color: '#4dd8ff' },
        ],
        deny: '现实结果：铁路修通，主权却随铁轨一并流失',
      },
    ],
  };
  assert.deepEqual(Pack.lintPack(extraComponents), []);
  checkPack(extraComponents, schema, 'ws-extra-6');
  const badExtra = Pack.lintPack({
    version: 1, id: 'bad-extra', duration: 10,
    overlays: [
      { id: 'a', kind: 'newspile', t0: 0, t1: 2 },
      { id: 'b', kind: 'share', t0: 0, t1: 2 },
      { id: 'c', kind: 'rank', t0: 0, t1: 2 },
      { id: 'd', kind: 'line', t0: 0, t1: 2, data: [{ label: '1', value: 1 }] },
      { id: 'e', kind: 'ask', t0: 0, t1: 2 },
      { id: 'f', kind: 'voices', t0: 0, t1: 2 },
      { id: 'g', kind: 'graph', t0: 0, t1: 2, nodes: [{ id: 'x', label: 'A', x: 50, y: 50 }] },
      { id: 'h', kind: 'wall', t0: 0, t1: 2, cards: [{ word: '仅一张' }] },
      { id: 'i', kind: 'tree', t0: 0, t1: 2 },
    ],
  });
  assert.ok(badExtra.length >= 9);

  // 精选 3 个 xiaolin 组件（graph / wall / tree）+ 2 处增强（line.bands / doc.spot）：lint + schema
  const xlPack = {
    version: 1, id: 'xl-curated', duration: 30, layout: 'full',
    overlays: [
      {
        id: 'gr1', kind: 'graph', slot: 'bottom', t0: 0.5, t1: 7.0,
        kicker: '势力博弈', title: '1900 远东四方格局',
        nodes: [
          { id: 'ru', label: '沙俄', sub: '南下修路', x: 20, y: 24, color: '#ff5247', hl: true },
          { id: 'cn', label: '大清', sub: '东北腹地', x: 50, y: 55, color: '#ffd447' },
          { id: 'jp', label: '日本', sub: '争夺半岛', x: 82, y: 26, color: '#4dd8ff' },
          { id: 'uk', label: '英国', sub: '远东制衡', x: 82, y: 80, color: '#52d681' },
        ],
        edges: [
          { from: 'ru', to: 'cn', label: '中俄密约', style: 'solid' },
          { from: 'jp', to: 'uk', label: '英日同盟', style: 'solid', both: true },
          { from: 'ru', to: 'jp', label: '不冻港冲突', style: 'dashed', both: true, bend: -0.2 },
        ],
      },
      {
        id: 'wl1', kind: 'wall', slot: 'bottom', t0: 7.5, t1: 14.0,
        kicker: '核心成因', title: '为何非借道东北不可？',
        cards: [
          { tag: '原因 01', word: '省里程', badge: '-580 km', sub: '直线穿行避开黑龙江大弯' },
          { tag: '原因 02', word: '避冻土', sub: '北岸永冻土造价翻倍' },
          { tag: '原因 03', word: '抢海港', sub: '南接旅顺大连不冻港' },
        ],
        focus: [[7.5, 0], [9.8, 1], [12.0, 2]],
      },
      {
        id: 'tr1', kind: 'tree', slot: 'bottom', t0: 14.5, t1: 21.0,
        kicker: '结构拆解', title: '中东铁路路权架构',
        root: {
          label: '中东铁路公司', sub: '沙俄实控',
          children: [
            { label: '北干线', value: '满洲里—绥芬河', op: '→', children: [{ label: '直达海参崴' }] },
            { label: '南支线', value: '哈尔滨—旅顺', op: '→', children: [{ label: '旅顺军港' }, { label: '大连商港' }] },
          ],
        },
      },
      {
        id: 'ln2', kind: 'line', slot: 'bottom', t0: 21.5, t1: 29.0, hero: true,
        kicker: '历史走势', title: '中东铁路年货运量（万吨）', unit: '万',
        data: [
          { label: '1903', value: 45 },
          { label: '1904', value: 180 },
          { label: '1905', value: 210 },
          { label: '1908', value: 130 },
          { label: '1913', value: 260 },
        ],
        bands: [{ from: 1, to: 2, label: '日俄战争', color: '#ff5247' }],
        marks: [{ index: 2, label: '军运高峰', value: '210万' }],
      },
    ],
    media: [{
      id: 'doc-spot', kind: 'doc', src: 'assets/docs/t.png', t0: 22.0, t1: 25.0, layout: 'frame',
      masthead: '1896 · 公报', imgSize: [1600, 1000],
      highlights: [{ t0: 22.4, t1: 23.6, rect: [96, 326, 1340, 56], spot: true }],
      label: '档案原件', credit: '公版', license: 'public-domain',
    }],
  };
  assert.deepEqual(Pack.lintPack(xlPack), []);
  checkPack(xlPack, schema, 'xl-curated');

  // 审计回归单测：P0-1 地图主舞台总占比预算 + P1-1 串行不算并发 + P1-2 短片死屏/移镜不误报 + P1-3 混合组回图 + P1-6/7/8/12 + P2-5 精度
  // P0-1: 30s 中全屏 8s + 全景 8s（地图仅 46.7% < 65%）必报
  const lowMapPack = {
    version: 1, id: 'low-map', duration: 30,
    callouts: [{ t0: 0.2, t1: 3, style: 'headline', text: 'A', hero: true }],
    media: [
      { id: 'f1', kind: 'photo', src: 'a.jpg', t0: 4, t1: 8, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'f2', kind: 'photo', src: 'b.jpg', t0: 14, t1: 18, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  const lowMapStory = {
    version: 1, id: 'low-map-s', duration: 30,
    shots: [{ t: 0, center: [100, 35], zoom: 4 }, { t: 29, center: [110, 40], zoom: 5, move: 29 }],
    panoramas: [{ t0: 9, t1: 13 }, { t0: 20, t1: 24 }],
  };
  assert.ok(Pack.rhythmIssues(lowMapPack, lowMapStory).some(m => m.includes('地图主舞台总占比仅 46.7%')));

  // P1-1: 4 个串行不重叠事件 [0,0.9), [1,1.9), [2,2.9), [3,3.9) 最大并发=1，不误报
  const serialOpen = {
    version: 1, id: 'serial-open', duration: 20,
    callouts: [
      { t0: 0, t1: 0.9, style: 'headline', text: '1', hero: true },
      { t0: 1, t1: 1.9, style: 'pill', text: '2' },
      { t0: 2, t1: 2.9, style: 'pill', text: '3' },
      { t0: 3, t1: 3.9, style: 'pill', text: '4' },
    ],
  };
  assert.ok(!Pack.rhythmIssues(serialOpen).some(m => m.includes('开头 4 秒')));

  // P1-2: 8s 静止短片必报死屏；8s 连续移镜不误报死屏
  const short8 = { version: 1, id: 's8', duration: 8 };
  const static8 = { version: 1, id: 'st8', duration: 8, shots: [{ t: 0, center: [100, 35], zoom: 4 }] };
  const moving8 = { version: 1, id: 'mv8', duration: 8, shots: [{ t: 0, center: [100, 35], zoom: 4 }, { t: 8, center: [108, 35], zoom: 4, move: 8 }] };
  assert.ok(Pack.rhythmIssues(short8, static8).some(m => m.includes('死屏风险')));
  assert.ok(!Pack.rhythmIssues(short8, moving8).some(m => m.includes('死屏风险')));

  // P1-3: 两段全屏间插一张 frame 卡（实际仅回地图 2.2s）仍须报 <2.5s
  const mixedGap = {
    version: 1, id: 'mgap', duration: 20,
    callouts: [{ t0: 0.2, t1: 3, style: 'headline', text: 'A', hero: true }],
    media: [
      { id: 'f1', kind: 'photo', src: 'a.jpg', t0: 5, t1: 6.5, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'fr', kind: 'photo', src: 'b.jpg', t0: 6.9, t1: 8.4, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
      { id: 'f2', kind: 'photo', src: 'c.jpg', t0: 8.7, t1: 10.2, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  assert.ok(Pack.rhythmIssues(mixedGap).some(m => m.includes('两段全屏素材间仅回地图 2.2 秒')));

  // P1-6 / P1-7 / P1-8: pip.enabled=false 最高优先级 + window 按宽成比例 + 正间隙硬切不露底
  const disabledPip = {
    version: 1, id: 'dis-pip', duration: 20, layout: 'split',
    pip: { enabled: false, shots: [{ t0: 0, t1: 10, mode: 'window', widthPct: 0.2 }] },
  };
  assert.equal(Pack.presenterSpecAt(disabledPip, 2, { width: 720, height: 1280 }), null);
  assert.equal(Pack.layoutAt(disabledPip, 2, 'split'), 'full');
  const narrowWin = {
    version: 1, id: 'nwin', duration: 20,
    pip: { enabled: true, shots: [{ t0: 0, t1: 10, mode: 'window', widthPct: 0.2 }] },
  };
  const nwSpec = Pack.presenterSpecAt(narrowWin, 2, { width: 720, height: 1280 });
  assert.equal(nwSpec.width, 144);
  assert.equal(nwSpec.height, Math.round(144 * (4.6 / 3)));
  const posGapFull = {
    version: 1, id: 'pgap', duration: 40,
    media: [
      { id: 'a', kind: 'photo', src: 'a.jpg', t0: 31.1, t1: 33.0, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'b', kind: 'photo', src: 'b.jpg', t0: 33.1, t1: 34.8, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  assert.ok(Pack.mediaFullAt(posGapFull, 33.05));

  // P2-5: 临界值 4.51s 保留两位小数不自相矛盾
  const edge451 = {
    version: 1, id: 'e451', duration: 30,
    callouts: [{ t0: 0.2, t1: 2, style: 'headline', text: 'A', hero: true }],
    media: [{ id: 'm1', kind: 'photo', src: 'a.jpg', t0: 5, t1: 9.51, layout: 'full', label: '资料照', credit: 'c', license: 'l' }],
  };
  assert.ok(Pack.rhythmIssues(edge451).some(m => m.includes('4.51 秒')));

  // P1-12: 非法输入不崩溃且被 lintPack 拦截（null shot / 非整数 band / 悬空边 / 超上限 wall&chain / 孤根 tree / 非布尔 hero&morph&spot / share>100）
  const edgeInvalid = Pack.lintPack({
    version: 1, id: 'edge-inv', duration: 20,
    callouts: [{ t0: 0, t1: 2, text: 'x', hero: 'yes' }],
    pip: { morph: 'no', widthPct: 1.5, shots: [null, { t0: 0, t1: 5, mode: 'pip' }] },
    overlays: [
      { id: 'c6', kind: 'chain', t0: 0, t1: 4, steps: [1, 2, 3, 4, 5, 6].map(n => ({ label: 's' + n })) },
      { id: 'w5', kind: 'wall', t0: 0, t1: 4, cards: [1, 2, 3, 4, 5].map(n => ({ word: 'w' + n })) },
      { id: 'shx', kind: 'share', t0: 0, t1: 4, value: 150 },
      { id: 'lnb', kind: 'line', t0: 0, t1: 4, data: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }], bands: [{ from: 0.5, to: 1 }] },
      { id: 'grd', kind: 'graph', t0: 0, t1: 4, nodes: [{ id: 'a', label: 'A', x: 10, y: 10 }, { id: 'b', label: 'B', x: 90, y: 90 }], edges: [{ from: 'a', to: 'missing' }] },
      { id: 'tro', kind: 'tree', t0: 0, t1: 4, root: { label: '孤根' } },
    ],
    media: [{ id: 'd1', kind: 'doc', src: 'x.png', t0: 0, t1: 4, layout: 'frame', highlights: [{ t0: 1, t1: 2, rect: [0, 0, 10, 10], spot: 'true' }], label: '档案', credit: 'c', license: 'l' }],
  });
  assert.ok(edgeInvalid.some(e => e.includes('hero 必须是布尔值')));
  assert.ok(edgeInvalid.some(e => e.includes('pip.morph 必须是布尔值')));
  assert.ok(edgeInvalid.some(e => e.includes('pip.widthPct')));
  assert.ok(edgeInvalid.some(e => e.includes('pip.shots[0] 必须是对象')));
  assert.ok(edgeInvalid.some(e => e.includes('不宜超过 5 步')));
  assert.ok(edgeInvalid.some(e => e.includes('不宜超过 4 张')));
  assert.ok(edgeInvalid.some(e => e.includes('share.value 应在 0–100')));
  assert.ok(edgeInvalid.some(e => e.includes('bands[0]')));
  assert.ok(edgeInvalid.some(e => e.includes('edges[0]')));
  assert.ok(edgeInvalid.some(e => e.includes('children 分支')));
  assert.ok(edgeInvalid.some(e => e.includes('spot 必须是布尔值')));

  // Recheck P0-A: 硬切延长段（<=0.15s 接缝）必须计入地图总占比预算（原始 7.0s + 2×0.15s = 7.3s → 地图仅 63.5% < 65%）
  const seamBudgetPack = {
    version: 1, id: 'seams', duration: 20,
    callouts: [{ t0: 0.2, t1: 2.0, style: 'headline', text: 'A', hero: true }],
    media: [
      { id: 'f1', kind: 'photo', src: 'a.jpg', t0: 4.0, t1: 5.75, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'f2', kind: 'photo', src: 'b.jpg', t0: 5.90, t1: 7.65, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'f3', kind: 'photo', src: 'c.jpg', t0: 12.0, t1: 13.75, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
      { id: 'f4', kind: 'photo', src: 'd.jpg', t0: 13.90, t1: 15.65, layout: 'full', label: '资料照', credit: 'c', license: 'l' },
    ],
  };
  assert.ok(Pack.rhythmIssues(seamBudgetPack).some(m => m.includes('地图主舞台总占比仅 63.5%')));

  // Recheck P1-A: 省略 shot.move 与显式写 move: 2.2 的死屏检查完全等价（7.2s 到位 → 5.0s 开始移镜，0–5.0s <= 5.5s 不误报）
  const camBasePack = {
    version: 1, id: 'cam-eq', duration: 10,
    callouts: [{ t0: 0.2, t1: 2.0, style: 'headline', text: 'A', hero: true }],
  };
  const camDefaultStory = {
    version: 1, id: 's-def', duration: 10,
    shots: [
      { t: 0, center: [90, 35], zoom: 4 },
      { t: 7.2, center: [100, 35], zoom: 5 },
    ],
  };
  const camExplicitStory = {
    version: 1, id: 's-exp', duration: 10,
    shots: [
      { t: 0, center: [90, 35], zoom: 4 },
      { t: 7.2, center: [100, 35], zoom: 5, move: 2.2 },
    ],
  };
  assert.deepEqual(Pack.rhythmIssues(camBasePack, camDefaultStory), Pack.rhythmIssues(camBasePack, camExplicitStory));
  assert.ok(!Pack.rhythmIssues(camBasePack, camDefaultStory).some(m => m.includes('死屏风险')));

  // Recheck P1-B: rank / voices / newspile / bar-chart / chain / wall / tree 嵌套空项必须被 lintPack 拦截
  const blankNested = Pack.lintPack({
    version: 1, id: 'blank-nested', duration: 10,
    overlays: [
      { id: 'rk1', kind: 'rank', t0: 0, t1: 3, items: [{ label: '缺值项' }] },
      { id: 'vc1', kind: 'voices', t0: 0, t1: 3, items: [{}] },
      { id: 'np1', kind: 'newspile', t0: 0, t1: 3, items: [{}] },
      { id: 'bc1', kind: 'bar-chart', t0: 0, t1: 3, items: [{ label: '缺值' }] },
      { id: 'ch1', kind: 'chain', t0: 0, t1: 3, steps: [{ label: 'A' }, { label: '' }] },
      { id: 'wl1', kind: 'wall', t0: 0, t1: 3, cards: [{ word: '一' }, { word: '' }] },
      { id: 'tr1', kind: 'tree', t0: 0, t1: 3, root: { label: '根', children: [{ label: '' }] } },
    ],
  });
  assert.ok(blankNested.some(e => e.includes('overlays[rk1].items[0]')));
  assert.ok(blankNested.some(e => e.includes('overlays[vc1].items[0]')));
  assert.ok(blankNested.some(e => e.includes('overlays[np1].items[0]')));
  assert.ok(blankNested.some(e => e.includes('overlays[bc1].items[0]')));
  assert.ok(blankNested.some(e => e.includes('overlays[ch1].steps[1]')));
  assert.ok(blankNested.some(e => e.includes('overlays[wl1].cards[1]')));
  assert.ok(blankNested.some(e => e.includes('overlays[tr1].root.children[0]')));

  // Self-audit catches: mediaFullAt 末帧 t===duration 保持一致 + 全部 18 种 overlay 空内容/嵌套空项均被拦截
  const endFullPack = {
    version: 1, id: 'end-full', duration: 10, layout: 'split',
    media: [{ id: 'm1', kind: 'photo', src: 'a.jpg', t0: 7, t1: 10, layout: 'full', label: '资料照', credit: 'c', license: 'l' }],
  };
  assert.ok(Pack.mediaFullAt(endFullPack, 10));
  assert.equal(Pack.layoutAt(endFullPack, 10, 'split'), 'full');
  assert.equal(Pack.presenterSpecAt(endFullPack, 10, { width: 720, height: 1280 }).mode, 'pip');
  for (const kind of Pack.OVERLAY_KINDS) {
    const e18 = Pack.lintPack({ version: 1, id: 'k-' + kind, duration: 10, overlays: [{ id: 'o1', kind, t0: 0, t1: 3 }] });
    assert.ok(e18.length > 0, `lintPack failed to reject empty kind=${kind}`);
  }
  const deepTreeErr = Pack.lintPack({
    version: 1, id: 'tr2', duration: 10,
    overlays: [{ id: 't1', kind: 'tree', t0: 0, t1: 3, root: { label: '根', children: [{ label: '一层', children: [{ label: '   ' }] }] } }],
  });
  assert.ok(deepTreeErr.some(e => e.includes('children[0].children[0]')));

  // 动态主持人形态规划（按画面内容自适应占比：常规地图/小缩放/小卡片 → 稳放底部 split；仅全屏实拍、满幅大墙/大折线/大树图、3D 全景 → 右上圆窗 circle；平稳间隔 ≥15s 才落回底部，杜绝频繁上下跳）
  const dynPack = {
    version: 1, id: 'dyn-host', duration: 90, layout: 'split',
    captions: [
      { t0: 0.2, t1: 8.5, text: '先平稳铺垫地理背景。' },
      { t0: 8.6, t1: 17.8, text: '地图上慢慢推拉看清大势与小饼图。' },
      { t0: 18.0, t1: 24.0, text: '冬天极寒风雪呼啸！' },
      { t0: 24.2, t1: 32.5, text: '冬季硬冻，夏季泥汤，铁轨两年就报废。' },
      { t0: 33.0, t1: 55.0, text: '回到平稳地图继续讲后续因果。' },
      { t0: 55.5, t1: 68.0, text: '日俄战争爆发，进入旅顺港3D炮战！' },
      { t0: 68.5, t1: 89.5, text: '最后平稳总结历史教训。' },
    ],
    media: [
      { id: 'm-snow', kind: 'clip', src: 'snow', frames: 180, fps: 30, t0: 18.0, t1: 24.0, layout: 'full', label: '资料画面', credit: 'c', license: 'l' },
    ],
    overlays: [
      { id: 'ov-small', kind: 'share', slot: 'bl', t0: 8.6, t1: 15.0, value: 82 },
      { id: 'ov-wall', kind: 'wall', slot: 'bottom', t0: 24.2, t1: 32.5, cards: [{ word: '冬季硬冻' }, { word: '夏季泥汤' }] },
    ],
    pip: { enabled: true, morph: true },
  };
  const dynStory = {
    duration: 90,
    shots: [
      { t: 0, center: [90, 55], zoom: 3.0 },
      { t: 10, center: [95, 54], zoom: 4.8, move: 2.0 }, // 轻微地图缩放不应把主持人惊跳到圆窗！
    ],
    panoramas: [{ id: 'lushun', src: 'p.html', t0: 58.0, t1: 66.0 }],
  };
  const planned = Pack.planPresenterShots(dynPack, dynStory);
  assert.equal(planned.length, 5, '90秒片应克制分为 5 个稳态大段（split-circle-split-circle-split）');
  assert.equal(planned[0].t0, 0);
  assert.equal(planned[planned.length - 1].t1, 90);
  const pCalm = { ...dynPack, pip: { enabled: true, shots: planned } };
  assert.equal(Pack.pipShotAt(pCalm, 5.0).mode, 'split');          // 平稳铺垫 → 底部
  assert.equal(Pack.pipShotAt(pCalm, 11.0).mode, 'split');         // 轻微镜头缩放 + 左下小饼图 → 依然稳放底部不乱跳！
  assert.equal(Pack.pipShotAt(pCalm, 20.0).mode, 'pip');           // 全屏实拍 → 圆窗
  assert.equal(Pack.pipShotAt(pCalm, 20.0).shape, 'circle');
  assert.equal(Pack.pipShotAt(pCalm, 28.0).mode, 'pip');           // 冬季硬冻/夏季泥汤 wall → 顺滑保持圆窗不跳回底部
  assert.equal(Pack.pipShotAt(pCalm, 28.0).shape, 'circle');
  assert.equal(Pack.pipShotAt(pCalm, 44.0).mode, 'split');         // 回到平稳地图 ≥15s → 稳放底部
  assert.equal(Pack.pipShotAt(pCalm, 61.0).mode, 'pip');           // 3D 全景 → 圆窗
  assert.equal(Pack.pipShotAt(pCalm, 80.0).mode, 'split');         // 结尾平稳总结 → 稳放底部
  assert.deepEqual(Pack.pipRhythmIssues(pCalm), []);
  // 运行时 3D 全景在播时，即使显式写了 split 也自动满屏 + 右上圆窗
  const splitInPano = { version: 1, id: 'sp-pano', duration: 20, layout: 'split', pip: { enabled: true, shots: [{ t0: 0, t1: 20, mode: 'split' }] } };
  assert.equal(Pack.layoutAt(splitInPano, 5, 'split', undefined, { panoramaActive: true }), 'full');
  const spPano = Pack.presenterSpecAt(splitInPano, 5, { width: 720, height: 1280, panoramaActive: true });
  assert.equal(spPano.mode, 'pip');
  assert.equal(spPano.shape, 'circle');

  // 硬质量门禁：未知顶层字段（如误写 titles）与长片满配下限 / 3D fade / 裸图空档必须被硬拦截
  const badKeyErrs = Pack.lintPack({ version: 1, id: 'bad-key', duration: 20, titles: [{ t0: 0, t1: 5, text: '误写' }] });
  assert.ok(badKeyErrs.some(e => e.includes('"titles"')), 'lintPack 必须拦截未知顶层字段 titles');

  const lazyLongPack = {
    version: 1, id: 'lazy-long', duration: 360, layout: 'split',
    captions: [{ t0: 100, t1: 112, text: '正在讲3D全景高潮。' }],
    callouts: [],
    overlays: [{ id: 'o1', kind: 'fact', t0: 5, t1: 12, stat: '1' }],
    media: [],
    pip: { enabled: true, morph: false, shots: [{ t0: 0, t1: 100, mode: 'split' }, { t0: 100, t1: 360, mode: 'pip', shape: 'circle' }] },
  };
  const lazyLongStory = {
    duration: 360,
    markers: [],
    routes: [],
    panoramas: [{ id: 'p1', src: 'p.html', t0: 100, t1: 108, fade: 1.1 }],
  };
  const gateErrs = Pack.productionGates(lazyLongPack, lazyLongStory);
  assert.ok(gateErrs.some(e => e.includes('fade=1.10s')), '必须拦住过大的 3D fade');
  assert.ok(gateErrs.some(e => e.includes('提前结束')), '必须拦住 3D 截断旁白');
  assert.ok(gateErrs.some(e => e.includes('callouts')), '必须拦住长片大标题不足');
  assert.ok(gateErrs.some(e => e.includes('markers')), '必须拦住长片 2D 精灵不足');
  assert.ok(gateErrs.some(e => e.includes('routes')), '必须拦住长片路线不足');
  assert.ok(gateErrs.some(e => e.includes('media')), '必须拦住长片缺档案/历史资料件');
  assert.ok(gateErrs.some(e => e.includes('clip/photo')), '必须拦住长片缺实拍素材/历史照片');
  assert.ok(gateErrs.some(e => e.includes('真素材占比不足')), '必须拦住近现代长片真素材低于 40%');
  assert.ok(gateErrs.some(e => e.includes('widthPct')), '必须拦住 pip 缺 widthPct');
  assert.ok(gateErrs.some(e => e.includes('裸图空档')), '必须拦住大段裸图空档');

  // 实拍尾帧静止门禁 + 全屏开场闪地图门禁
  const freezeGateErrs = Pack.productionGates({
    version: 1, id: 'freeze-test', duration: 20, layout: 'split',
    media: [
      { id: 'open-flash', kind: 'clip', src: 'c', frames: 90, fps: 30, t0: 0.25, t1: 4.5, layout: 'full', label: '资料', credit: 'c', license: 'l' },
    ],
  }, { duration: 20 });
  assert.ok(freezeGateErrs.some(e => e.includes('闪现底图')), '必须拦住全屏开场 t0=0.25 闪底图');
  assert.ok(freezeGateErrs.some(e => e.includes('尾帧将静止')), '必须拦住 clip 时长超帧数导致尾帧静止');

  // editorial 2.5D 地图硬门禁：自动禁止 layout="frame" 遮挡地图 & 拦截缺 biomes[] 的光秃裸图
  const edGateErrs = Pack.productionGates({
    version: 1, id: 'ed-gate-test', duration: 20, layout: 'split',
    media: [
      { id: 'bad-frame', kind: 'photo', src: 'a.jpg', t0: 2, t1: 8, layout: 'frame', label: '资料照', credit: 'c', license: 'l' },
    ],
  }, { duration: 20, look: { basemap: 'editorial' } });
  assert.ok(edGateErrs.some(e => e.includes('layout="frame"')), 'editorial 必须默认拦截居中挡地图的 frame');
  assert.ok(edGateErrs.some(e => e.includes('biomes[]')), 'editorial 必须拦截缺 biomes[] 的光秃裸图');
}

// 13. computeInsetRect 自适应空区求解器：避开正在变化的元素，空区多大就撑多大
{
  const MS = require('./mapstage-story.js');
  const basePack = { version: 1, id: 'adapt-test', duration: 20, layout: 'split' };
  const baseShot = [{ t: 0, center: [0, 0], zoom: 5, pitch: 0, bearing: 0 }];
  const mClip = { id: 'm1', kind: 'clip', src: 'c/', t0: 2, t1: 10, layout: 'inset', label: '资料', credit: 'c', license: 'l' };

  // (a) 仅上半图有活跃水位计 → 自动算出下半图大块空区并撑满（>= 70% 宽）
  const stTopBusy = {
    duration: 20,
    shots: baseShot,
    sites: [{ id: 'lake', name: '湖', lngLat: [-1.5, 2.5] }],
    beats: [{ t: 0, active: ['lake'] }],
    geoNotes: [{ id: 'g1', type: 'gauge', anchor: [-1.5, 2.5], offset: [260, -110], t0: 2, t1: 10, kicker: '水位' }],
  };
  const rBot = Pack.computeInsetRect(mClip, stTopBusy, basePack, { MS, width: 720, height: 1280 });
  assert.ok(rBot && rBot.widthPct >= 0.70, '上半图忙碌时应在下半图自适应撑出 >=70% 宽的大窗，实得 ' + (rBot && rBot.widthPct));
  assert.ok(rBot.y >= 340, '大窗应位于下半空区，不压上半图水位计，实得 y=' + rBot.y);

  // (b) 仅下半图有活跃地名/红叉 → 自动放到上半图空区
  const stBotBusy = {
    duration: 20,
    shots: baseShot,
    markers: [
      { id: 'mk1', lngLat: [-2, -2.5], t0: 2, t1: 10 },
      { id: 'mk2', lngLat: [2, -2.5], t0: 2, t1: 10 },
      { id: 'mk3', lngLat: [0, -1.2], t0: 2, t1: 10 },
    ],
  };
  const rTop = Pack.computeInsetRect(mClip, stBotBusy, basePack, { MS, width: 720, height: 1280 });
  assert.ok(rTop && rTop.widthPct >= 0.65, '下半图忙碌时应在上半图算出大空区，实得 ' + (rTop && rTop.widthPct));
  assert.ok(rTop.y <= 140, '大窗应位于上半空区，实得 y=' + rTop.y);

  // (c) 显式 widthPct 作为上限生效
  const rCap = Pack.computeInsetRect({ ...mClip, widthPct: 0.50 }, stTopBusy, basePack, { MS, width: 720, height: 1280 });
  assert.ok(rCap && rCap.widthPct <= 0.51, '显式 widthPct=0.50 应限制最大宽度，实得 ' + (rCap && rCap.widthPct));

  // (d) 地图全屏布满活跃红叉（无任何 >=34% 宽空区）→ 返回 null
  const crowdedMarkers = [];
  for (let gx = -8; gx <= 8; gx += 2) {
    for (let gy = -10; gy <= 10; gy += 2) {
      crowdedMarkers.push({ id: `c_${gx}_${gy}`, lngLat: [gx, gy], t0: 0, t1: 20 });
    }
  }
  const rNone = Pack.computeInsetRect(mClip, { duration: 20, shots: baseShot, markers: crowdedMarkers }, basePack, { MS, width: 720, height: 1280 });
  assert.equal(rNone, null, '全图布满活跃元素时应返回 null 提示改用 dock');
}

// 14. editorial 静止死区 / 真素材大空档 / 静态结论卡硬门禁 + cameraAt 慢漂
{
  const MS = require('./mapstage-story.js');
  const deadPack = {
    version: 1, id: 'dead-test', duration: 60, layout: 'split',
    media: [{ id: 'm0', kind: 'clip', src: 'a/', frames: 180, fps: 30, t0: 0, t1: 6, layout: 'full', label: '资料', credit: 'c', license: 'l' }],
    overlays: [{ id: 'v1', kind: 'verdict', slot: 'dock', t0: 52, t1: 60, title: '结论' }],
  };
  const deadStory = {
    duration: 60,
    look: { basemap: 'editorial' },
    biomes: [{ kind: 'sprite', sprite: 'hill_a', lngLat: [0, 0] }],
    shots: [{ t: 0, center: [0, 0], zoom: 5 }],
  };
  const errs = Pack.productionGates(deadPack, deadStory);
  assert.ok(errs.some(e => e.includes('静态大卡停留')), '必须拦截 >5s 的静态结论卡');
  assert.ok(errs.some(e => e.includes('实拍/照片连续空档过长')), '必须拦截 >26s 的真素材连续空档');
  assert.ok(errs.some(e => e.includes('画面内容静止死区')), '必须拦截 >6.5s 的画面静止死区');

  // cameraAt 慢漂：默认 2 参数调用兼容旧行为（不变）；传 drift 选项时平滑递增
  const s = [{ t: 0, center: [0, 0], zoom: 5, pitch: 20, bearing: 0 }];
  assert.equal(MS.cameraAt(s, 5).zoom, 5, '无 opts 时 cameraAt 保持严格向后兼容');
  assert.ok(MS.cameraAt(s, 5, { drift: 0.044, duration: 10 }).zoom > 5.20, '开启 drift 后停稳段应持续缓推');
  assert.equal(MS.cameraAt([{ t: 0, center: [0, 0], zoom: 5, drift: false }], 5, { drift: 0.044 }).zoom, 5, '单镜 drift:false 应可关闭慢漂');
}

// 15. 版式组件 slot="auto" 自适应地图空区求解 + pos="bottom" 方位不误判为 top
{
  const MS = require('./mapstage-story.js');
  const baseShot = [{ t: 0, center: [0, 0], zoom: 5, pitch: 0, bearing: 0 }];
  // 中部有一排横贯元素，上下两半各有对称空区 → pos="bottom" 必须选下半空区（y > 380），不得被 'bottom'.includes('t') 误判到顶部
  const midStory = {
    duration: 20,
    shots: baseShot,
    sites: [
      { id: 'w', name: '西点', lngLat: [-3, 0] },
      { id: 'c', name: '中点', lngLat: [0, 0] },
      { id: 'e', name: '东点', lngLat: [3, 0] },
    ],
    beats: [{ t: 0, active: ['w', 'c', 'e'] }],
  };
  const autoPack = {
    version: 1, id: 'ov-auto-test', duration: 20, layout: 'split', splitRatio: 0.62,
    overlays: [{
      id: 'ov1', kind: 'verdict', slot: 'auto', pos: 'bottom', t0: 10, t1: 15,
      kicker: '结论', title: '空区自适应卡片', stat: '100%',
    }],
  };
  assert.deepEqual(Pack.lintPack(autoPack), []);
  checkPack(autoPack, schema, 'ov-auto-test');
  const resInset = Pack.resolveOverlayLayout(autoPack.overlays[0], midStory, autoPack, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.equal(resInset.mode, 'inset', '中部有节点、上下各有空区时应命中地图空区 inset');
  assert.ok(resInset.rect && resInset.rect.y > 420, 'pos="bottom" 应落在地图下半空区，实得 y=' + (resInset.rect && resInset.rect.y));
  assert.ok(resInset.rect.widthPct >= 0.70, '下半空区应撑开宽卡，实得 ' + resInset.rect.widthPct);

  // 全图布满活跃元素时自动回落 dock
  const crowded = [];
  for (let gx = -8; gx <= 8; gx += 2) {
    for (let gy = -10; gy <= 10; gy += 2) {
      crowded.push({ id: `k_${gx}_${gy}`, lngLat: [gx, gy], t0: 0, t1: 20 });
    }
  }
  const resDock = Pack.resolveOverlayLayout(autoPack.overlays[0], { duration: 20, shots: baseShot, markers: crowded }, autoPack, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.equal(resDock.mode, 'dock', '地图无空区时 slot="auto" 应自动回落 dock');
}

// 16. 主持人稳态不动 + dock 实拍/图表双向自适应幕布（computeDockTop / maxSplitMapRatio / dockTopAt）
{
  const MS = require('./mapstage-story.js');
  const baseShot = [{ t: 0, center: [0, 0], zoom: 5, pitch: 0, bearing: 0 }];
  const basePack = {
    version: 1, id: 'dock-curtain-test', duration: 20, layout: 'split', splitRatio: 0.62,
    media: [{
      id: 'm-dock', kind: 'clip', src: 'clips/a/', frames: 120, fps: 30,
      t0: 5, t1: 11, layout: 'dock', label: '资料画面', credit: 'c', license: 'l',
      dockReason: 'climax',
    }],
    overlays: [{
      id: 'ov-dock', kind: 'verdict', slot: 'dock', t0: 12, t1: 16,
      title: '紧凑底卡', dockReason: 'crowded-map',
    }],
  };
  assert.deepEqual(Pack.lintPack(basePack), []);
  checkPack(basePack, schema, 'dock-curtain-test');

  // (a) 地图活跃元素全在上半（lat=+5），下半空旷 → 高潮 dock 应自动往上扩（topRatio < 0.62，封顶 >= 0.46）
  const topOnlyStory = {
    duration: 20, shots: baseShot,
    sites: [{ id: 'n', name: '北点', lngLat: [0, 5] }],
    beats: [{ t: 0, active: ['n'] }],
  };
  const upRes = Pack.computeDockTop(basePack.media[0], topOnlyStory, basePack, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.equal(upRes.direction, 'up', '地图下半空旷时 dock 应自动上扩吃掉空白');
  assert.ok(upRes.topRatio >= 0.46 && upRes.topRatio < 0.56, '上扩应落在 [0.46, 0.56)，实得 ' + upRes.topRatio);

  // (b) 显式 adaptiveDock: false 锁定标准 62/38
  const fixedRes = Pack.computeDockTop({ ...basePack.media[0], adaptiveDock: false }, topOnlyStory, basePack, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.equal(fixedRes.direction, 'fixed');
  assert.equal(fixedRes.topRatio, 0.62);

  // (c) 地图下半满（lat=-11 贴近 62% 线）+ 紧凑 dock 图表 → 应自动下退多露地图（direction='down', topRatio > 0.62, <= 0.72）
  const botFullStory = {
    duration: 20, shots: baseShot,
    sites: [{ id: 's', name: '南点', lngLat: [0, -11] }],
    beats: [{ t: 0, active: ['s'] }],
  };
  const downRes = Pack.computeDockTop(basePack.overlays[0], botFullStory, basePack, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.equal(downRes.direction, 'down', '地图下半满且为紧凑 dock 图表时应适度下退多露地图');
  assert.ok(downRes.topRatio > 0.62 && downRes.topRatio <= 0.72, '下退应落在 (0.62, 0.72]，实得 ' + downRes.topRatio);
  const maxMap = Pack.maxSplitMapRatio(basePack, botFullStory, { MS, width: 720, height: 1280, splitRatio: 0.62 });
  assert.ok(maxMap > 0.62 && maxMap <= 0.72, 'maxSplitMapRatio 应反映下退所需底图最大高度');

  // (d) dockTopAt 纯 t 确定性：主持人时段严格等于 0.62 不动，进入/退出 dock 时平滑过渡，段内绝对稳态
  const plans = [{ t0: 5, t1: 11, topRatio: 0.48 }];
  assert.equal(Pack.dockTopAt(basePack, 2.0, plans, 0.62), 0.62, '主持人时段底栏绝不动');
  assert.equal(Pack.dockTopAt(basePack, 15.0, plans, 0.62), 0.62, '退出 dock 后主持人时段严格回归 0.62');
  const midEnter = Pack.dockTopAt(basePack, 5.18, plans, 0.62);
  assert.ok(midEnter > 0.48 && midEnter < 0.62, '进入 dock 过程应平滑上推，实得 ' + midEnter);
  assert.equal(Pack.dockTopAt(basePack, 8.0, plans, 0.62), 0.48, 'dock 段内保持绝对稳态 0.48');
  const midExit = Pack.dockTopAt(basePack, 10.82, plans, 0.62);
  assert.ok(midExit > 0.48 && midExit < 0.62, '退出 dock 过程应平滑退回，实得 ' + midExit);

  // (e) computeInsetRect：末尾 <=0.65s 跨入下一镜头快速飞入段时，不被短暂甩尾误杀整片下半大空区
  const tailShotStory = {
    duration: 20,
    shots: [
      { t: 0, center: [0, 0], zoom: 5, pitch: 0, bearing: 0 },
      { t: 10.2, center: [0, 5], zoom: 8, pitch: 0, bearing: 0, move: 0.8 }, // 9.4s 起飞猛推，把 lat=2 甩向下方
    ],
    sites: [{ id: 'mid', name: '中点', lngLat: [0, 2] }],
    beats: [{ t: 0, active: ['mid'] }],
  };
  const tailRect = Pack.computeInsetRect(
    { id: 'm-tail', kind: 'clip', t0: 6.0, t1: 9.8, layout: 'inset' },
    tailShotStory, basePack, { MS, width: 720, height: 1280, splitRatio: 0.62 },
  );
  assert.ok(tailRect && tailRect.y >= 340 && (tailRect.y + tailRect.h) >= 700 && tailRect.widthPct >= 0.60,
    '不被最后 0.4s 下一镜头甩尾误杀，应稳稳落在下半大空区并撑大，实得 ' + JSON.stringify(tailRect));
}

// 17. productionGates：僵死载具（被 traffic=0 停运）+ 片尾最后 8 秒防干晾硬门禁
{
  const deadTailStory = {
    version: 1, duration: 40, look: { basemap: 'editorial' },
    biomes: [{ id: 'b1', t0: 0, t1: 40, bounds: [100, 20, 125, 35], items: [] }],
    routes: [{ id: 'r-halted', draw: [1, 10], hold: 40, traffic: [[20, 1], [21, 0]], coords: [[110, 25], [120, 30]] }],
    actors: [{ id: 'a-frozen', route: 'r-halted', t0: 32, t1: 40, motion: { fromFrac: 0.1, toFrac: 0.9 } }],
    flows: [], geoNotes: [], markers: [],
    beats: [{ t: 0, active: [] }, { t: 32, active: [] }],
    shots: [{ t: 0, center: [115, 28], zoom: 5 }],
  };
  const deadTailPack = {
    version: 1, id: 'dead-tail', duration: 40, layout: 'split',
    overlays: [{ id: 'v1', kind: 'verdict', slot: 'auto', t0: 36, t1: 39.8, title: '结论' }],
    media: [{ id: 'c1', kind: 'clip', t0: 12, t1: 18, layout: 'inset', frames: 200, fps: 30 }],
  };
  const errs = Pack.productionGates(deadTailPack, deadTailStory);
  assert.ok(errs.some(e => e.includes('被 traffic 停运，载具完全僵死不动')), '必须拦截被 traffic=0 冻死的载具: ' + JSON.stringify(errs));
  assert.ok(errs.some(e => e.includes('片尾最后 8 秒缺乏真实前景运动')), '必须拦截片尾 8 秒缺乏真实前景运动: ' + JSON.stringify(errs));

  // 给尾段补上未停运的活跃路线与载具后，两条错误均应消除
  const liveTailStory = JSON.parse(JSON.stringify(deadTailStory));
  liveTailStory.routes.push({ id: 'r-live', draw: [32.5, 36.5], hold: 40, coords: [[112, 26], [121, 30]] });
  liveTailStory.actors = [{ id: 'a-live', route: 'r-live', t0: 32.5, t1: 39.8, motion: { fromFrac: 0.05, toFrac: 0.95 } }];
  const errsLive = Pack.productionGates(deadTailPack, liveTailStory);
  assert.ok(!errsLive.some(e => e.includes('载具完全僵死不动')), '活跃载具不应误报: ' + JSON.stringify(errsLive));
  assert.ok(!errsLive.some(e => e.includes('片尾最后 8 秒缺乏真实前景运动')), '有真实前景运动时尾段应放行: ' + JSON.stringify(errsLive));
}

console.log('mapstage-pack.test ok');
