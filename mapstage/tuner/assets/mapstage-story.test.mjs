import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const M = require('./mapstage-story.js');
const hexi = JSON.parse(readFileSync(join(here, '..', '..', 'site', 'examples', 'story-hexi.json'), 'utf8'));
const schema = JSON.parse(readFileSync(join(here, '..', '..', 'schemas', 'story.schema.json'), 'utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));

// 极简 JSON Schema 子集校验（type/enum/const/required/properties/items/min/max/pattern/oneOf/$ref）
function check(sch, v, path, errs) {
  if (sch.$ref) sch = sch.$ref.split('/').slice(1).reduce((o, k) => o[k], schema);
  if (sch.oneOf) {
    const hits = sch.oneOf.filter((s) => { const e = []; check(s, v, path, e); return !e.length; });
    if (hits.length !== 1) errs.push(path + ': oneOf matched ' + hits.length);
    return;
  }
  if ('const' in sch && v !== sch.const) errs.push(path + ': const');
  if (sch.enum && !sch.enum.includes(v)) errs.push(path + ': enum ' + v);
  if (sch.type) {
    const ok = sch.type === 'array' ? Array.isArray(v) : sch.type === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : typeof v === sch.type;
    if (!ok) { errs.push(path + ': type ' + sch.type); return; }
  }
  if (typeof v === 'number') {
    if (sch.minimum != null && v < sch.minimum) errs.push(path + ': minimum');
    if (sch.maximum != null && v > sch.maximum) errs.push(path + ': maximum');
    if (sch.exclusiveMinimum != null && v <= sch.exclusiveMinimum) errs.push(path + ': exclusiveMinimum');
  }
  if (typeof v === 'string' && sch.pattern && !new RegExp(sch.pattern).test(v)) errs.push(path + ': pattern');
  if (Array.isArray(v)) {
    if (sch.minItems != null && v.length < sch.minItems) errs.push(path + ': minItems');
    if (sch.maxItems != null && v.length > sch.maxItems) errs.push(path + ': maxItems');
    if (sch.items) v.forEach((x, i) => check(sch.items, x, path + '[' + i + ']', errs));
  } else if (v && typeof v === 'object') {
    (sch.required || []).forEach((k) => { if (!(k in v)) errs.push(path + ': missing ' + k); });
    Object.keys(sch.properties || {}).forEach((k) => { if (k in v) check(sch.properties[k], v[k], path + '.' + k, errs); });
  }
}
function schemaErrors(story) { const e = []; check(schema, story, '$', e); return e; }

function rejects(story, re) {
  assert.throws(() => M.validateStory(story), (e) => {
    assert.equal(e.name, 'StoryValidationError');
    assert.ok(Array.isArray(e.errors) && e.errors.length > 0);
    assert.match(e.message, re, e.message);
    return true;
  });
}

// 示例 story 通过 schema 与 validateStory
assert.deepEqual(schemaErrors(hexi), [], 'hexi example matches story.schema.json');
assert.deepEqual(M.validateStory(hexi), { ok: true, errors: [] });
{
  const panoramaStory = JSON.parse(readFileSync(join(here, '..', '..', 'site', 'examples', 'story-siberian-rail-3d.json'), 'utf8'));
  assert.deepEqual(schemaErrors(panoramaStory), []);
  assert.equal(M.validateStory(panoramaStory).ok, true);
  const palette = panoramaStory.look.paperPalette;
  const look = M.resolveLook({}, panoramaStory);
  assert.equal(look.paint.water, palette.water);
  assert.equal(look.paint.background, palette.ground);
  assert.equal(look.elevStops[2].color, palette.ground);
  assert.equal(look.hillshade.shadowColor, palette.shadow);
  const overlapping = clone(panoramaStory);
  overlapping.panoramas.push({ id: 'overlap', src: 'panorama.html', t0: 10, t1: 16 });
  rejects(overlapping, /无重叠/);
  const tooLong = clone(panoramaStory);
  tooLong.panoramas[0].fade = 8;
  rejects(tooLong, /fade/);
}
{
  const bad = clone(hexi);
  bad.routes[0].role = 'main';
  assert.ok(schemaErrors(bad).length > 0, 'schema catches bad role enum');
}

// 引用完整
{
  const s = clone(hexi); s.routes[0].via[1] = 'nowhere';
  rejects(s, /不存在的地点 nowhere/);
  const b = clone(hexi); b.beats[0].active = ['ghost-city'];
  rejects(b, /beats\[0\]\.active.*ghost-city/);
  const f = clone(hexi); f.shots[1].fit = ['wuwei', 'ghost-city'];
  rejects(f, /shots\[1\].*ghost-city/);
  const r = clone(hexi); r.shots[1].fit = 'route:nope';
  rejects(r, /不存在的路线 nope/);
}

// C 级必须 approx
{
  const s = clone(hexi);
  s.sites.find((x) => x.id === 'yumen-han').approx = false;
  rejects(s, /confidence C.*approx/);
  const t = clone(hexi);
  delete t.sites.find((x) => x.id === 'yumen-han').approx;
  rejects(t, /confidence C.*approx/);
}

// 同屏上限
{
  const s = clone(hexi);
  s.routes.push({ id: 'p2', side: 'red', role: 'primary', via: ['wuwei', 'zhangye'], draw: [2, 5], hold: 5 });
  rejects(s, /主线路线 同屏 2 个，上限 1/);
  const r = clone(hexi);
  ['a', 'b'].forEach((id) => r.routes.push({ id, side: 'enemy', role: 'reaction', via: ['wuwei', 'zhangye'], draw: [4.6, 6], hold: 6.2 }));
  rejects(r, /次要路线 同屏 3 个，上限 2/);
  const a = clone(hexi);
  a.beats[2].active = ['jiuquan', 'jiayuguan', 'dunhuang'];
  rejects(a, /active 地名 同屏 3 个，上限 2/);
  const n = clone(hexi);
  for (let i = 0; i < 3; i++) n.cards.push({ t0: 14, t1: 15, kind: 'name', text: 'N' + i });
  rejects(n, /主体名牌 同屏 3 个，上限 2/);
}

// hold 不越段
{
  const s = clone(hexi);
  s.routes.push({ id: 'p2', side: 'red', role: 'primary', via: ['dunhuang', 'yumen-han'], draw: [12.5, 14], hold: 14 });
  s.routes[0].hold = 13; // 12.5 开始画下一段，上一段还没收
  rejects(s, /hold 13 越进下一段 p2/);
  const ok = clone(s); ok.routes[0].hold = 12.5;
  assert.equal(M.validateStory(ok).ok, true);
  const early = clone(hexi); early.routes[0].hold = 5;
  rejects(early, /hold \(5\) 不能早于画完时刻/);
}

// 一句一动
{
  const s = clone(hexi);
  s.shots[1].t = 1.5; // 与 t=0 只隔 1.5s < move 2.2
  rejects(s, /只隔 1\.50s，小于 move 2\.2s/);
  const m = clone(hexi); m.shots[2].move = 5; // 9.0-5.0=4.0 < 5
  rejects(m, /小于 move 5s/);
}

// 字卡专门版式的字段校验：四种卡都要通过 schema 与 validateStory，缺字段则拒绝
{
  const good = clone(hexi);
  good.cards.push(
    { t0: 1, t1: 5, kind: 'table', text: 'T', header: ['A', 'B'], rows: [['a1', 'b1'], ['a2', 'b2']] },
    { t0: 1, t1: 5, kind: 'photo', text: 'P', sub: '出处', src: 'x.jpg' },
    { t0: 1, t1: 5, kind: 'telegram', text: 'line1\nline2', sub: 'who · when' },
    { t0: 1, t1: 5, kind: 'doc', text: 'D', lines: ['l1', 'l2'], sub: '落款', seal: '章' },
  );
  assert.deepEqual(schemaErrors(good), [], 'new card fields match schema');
  assert.equal(M.validateStory(good).ok, true);

  const noSrc = clone(good); delete noSrc.cards[noSrc.cards.length - 3].src;
  rejects(noSrc, /photo 必须给 src/);
  const noRows = clone(good); delete noRows.cards[noRows.cards.length - 4].rows;
  rejects(noRows, /table 必须给 rows/);
  const ragged = clone(good); ragged.cards[ragged.cards.length - 4].rows[1] = ['only-one'];
  rejects(ragged, /table 每行列数必须一致/);
  const badHeader = clone(good); badHeader.cards[badHeader.cards.length - 4].header = ['A'];
  rejects(badHeader, /table\.header 必须是 2 个字符串/);
  const badLines = clone(good); badLines.cards[badLines.cards.length - 1].lines = 'not an array';
  rejects(badLines, /lines 必须是非空的字符串数组/);
}

// 一次列全
{
  const s = clone(hexi);
  s.routes[0].via = ['x1', 'x2'];
  s.shots[0].fit = ['x3'];
  try { M.validateStory(s); assert.fail('should throw'); } catch (e) { assert.ok(e.errors.length >= 3, 'every problem listed: ' + e.errors.length); }
  rejects({ version: 2, duration: 5 }, /version 必须是 1/);
  rejects(null, /story 必须是对象/);
}

// 地名三态
{
  const st0 = M.labelStates(hexi, 0);
  assert.equal(st0.wuwei, 'active');
  assert.equal(st0.zhangye, 'dim', 'not yet told');
  const st5 = M.labelStates(hexi, 5);
  assert.equal(st5.wuwei, 'normal', 'told labels stay');
  assert.equal(st5.zhangye, 'active');
  const st7 = M.labelStates(hexi, 7);
  assert.equal(st7.jiuquan, 'active');
  assert.equal(st7.jiayuguan, 'active');
  assert.equal(st7.zhangye, 'normal');
  assert.equal(M.labelStates(hexi, 15.9).wuwei, 'normal');
  assert.equal(M.labelStates(hexi, 15.9)['yumen-han'], 'active');
}

// 同屏计数 / 路线时间窗
{
  assert.deepEqual(M.countsAt(hexi, 0.5), { primary: 0, reaction: 0, active: 1, names: 1 });
  assert.equal(M.countsAt(hexi, 5).primary, 1);
  assert.equal(M.countsAt(hexi, 5).reaction, 1);
  assert.equal(M.countsAt(hexi, 12.5).primary, 0, 'hold 12 collected before 12.5');
  assert.deepEqual(M.routeWindow({ role: 'residual', draw: [2, 4] }, 10), [2, 11]);
  assert.equal(M.routeWindow({ role: 'callout', draw: [2, 4] }, 10), null);
}

// 几何（自 stage-kit 迁入）
{
  const w = [[102.64, 37.93], [100.45, 38.93], [98.49, 39.73], [94.66, 40.14]];
  const total = M.sliceRoute(w, 1).totalKm;
  assert.ok(total > 700 && total < 850);
  assert.ok(Math.abs(M.sliceRoute(w, 0.5).km - total / 2) < 1e-6, 'progress is by distance');
  assert.deepEqual(M.sliceRoute(w, 2).head, w[3]);
  assert.deepEqual(M.safePadding(1920, 1080), { left: 115, top: 238, right: 115, bottom: 238 });
  const shots = [{ t: 0, center: [100, 30], zoom: 4, push: 0.2 }, { t: 10, center: [110, 30], zoom: 6, move: 2 }];
  assert.ok(M.cameraAt(shots, 7.9).zoom > 4.19);
  const mid = M.cameraAt(shots, 9);
  assert.ok(mid.center[0] > 104 && mid.center[0] < 106);
  assert.deepEqual(M.cameraAt(shots, 99).center, [110, 30]);
  // curve:auto 只给两点 / 近共线加弧，真实线形不动
  assert.equal(M.shapeRoute([[100, 30], [110, 30]], 'auto').length, 33);
  assert.equal(M.shapeRoute(w, 'auto').length, 4);
  assert.equal(M.shapeRoute([[100, 30], [110, 30]], 'none').length, 2);
  assert.equal(M.shapeRoute([[100, 30], [105, 30.1], [110, 30]], 'auto').length, 33);
}

// 十段线：10 段，都在南海 / 台湾以东；compliance.tenDash 只接受布尔
{
  assert.equal(M.TEN_DASH.length, 10, 'ten dashes');
  M.TEN_DASH.forEach(function (l, i) {
    assert.ok(l.length >= 2, 'dash ' + i + ' has a segment');
    l.forEach(function (p) { assert.ok(p[0] > 107 && p[0] < 124 && p[1] > 3 && p[1] < 25, 'dash ' + i + ' in SCS: ' + p); });
  });
  assert.ok(M.TEN_DASH.some(function (l) { return l[0][0] > 122.5 && l[0][1] > 23; }), 'dash east of Taiwan');
  assert.ok(M.TEN_DASH.some(function (l) { return l.some(function (p) { return p[1] < 4; }); }), 'southern dash near Zengmu');
  const s = clone(hexi);
  s.compliance = Object.assign({}, s.compliance, { tenDash: 'no' });
  rejects(s, /compliance.tenDash/);
  s.compliance.tenDash = false;
  assert.equal(M.validateStory(s).ok, true);
  assert.deepEqual(schemaErrors(s), []);
}

// fitCamera：计入俯仰 / 朝向，所有点落进安全区；确定性
{
  const W = 661, H = 371;
  const pad = M.safePadding(W, H);
  const hexiRoute = [[102.64, 37.93], [100.45, 38.93], [98.49, 39.73], [94.66, 40.14]];
  const cam0 = { center: [98, 38], zoom: 6, pitch: 50, bearing: 20 };
  const back = M.unprojectGround(M.projectGround([100, 39], cam0, 800, 600), cam0, 800, 600);
  assert.ok(Math.abs(back[0] - 100) < 1e-9 && Math.abs(back[1] - 39) < 1e-9, 'unproject inverts project');
  const c = M.projectGround(cam0.center, cam0, 800, 600);
  assert.ok(Math.abs(c.x - 400) < 1e-9 && Math.abs(c.y - 300) < 1e-9, 'center at screen center');
  for (const pitch of [0, 20, 40, 60, 75]) {
    for (const bearing of [0, 30, -120]) {
      const cam = M.fitCamera(hexiRoute, { width: W, height: H, padding: pad, pitch, bearing });
      assert.equal(cam.pitch, pitch);
      assert.equal(cam.bearing, bearing);
      const px = hexiRoute.map((p) => M.projectGround(p, cam, W, H));
      px.forEach((q, i) => {
        assert.ok(q && q.x >= pad.left - 0.5 && q.x <= W - pad.right + 0.5 && q.y >= pad.top - 0.5 && q.y <= H - pad.bottom + 0.5,
          'pitch ' + pitch + ' bearing ' + bearing + ' pt ' + i + ' in safe area: ' + JSON.stringify(q));
      });
      // 贴边：至少一侧顶住安全区（没有无谓地拉远）
      const xs = px.map((q) => q.x), ys = px.map((q) => q.y);
      const gap = Math.min(Math.min(...xs) - pad.left, W - pad.right - Math.max(...xs), Math.min(...ys) - pad.top, H - pad.bottom - Math.max(...ys));
      assert.ok(gap < 1, 'tight fit pitch ' + pitch + ' bearing ' + bearing + ' gap ' + gap);
      assert.deepEqual(M.fitCamera(hexiRoute, { width: W, height: H, padding: pad, pitch, bearing }), cam, 'deterministic');
    }
  }
  // 单点 / maxZoom 封顶
  const one = M.fitCamera([[100, 38]], { width: W, height: H, padding: pad, pitch: 40, maxZoom: 7 });
  assert.equal(one.zoom, 7);
  const p1 = M.projectGround([100, 38], one, W, H);
  assert.ok(Math.abs(p1.x - W / 2) < 0.01 && Math.abs(p1.y - H / 2) < 0.01, 'single point centred');
  assert.deepEqual(M.normPadding(10), { left: 10, top: 10, right: 10, bottom: 10 });
}

// 历史疆域 regions / 时代状态机 eras / 路线新样式 / markers / 竖屏安全区与 limits
{
  const hist = {
    version: 1,
    id: 'hist-unit',
    duration: 20,
    fps: 30,
    limits: { primary: 3, active: 6 },
    sites: [
      { id: 'yc', name: '银川', lngLat: [106.27, 38.47], tier: 'capital', style: 'pill' },
      { id: 'lz', name: '兰州', lngLat: [103.83, 36.06], tier: 'large', style: 'pill', minZoom: 4, maxZoom: 9 },
      { id: 'hls', name: '贺兰山', lngLat: [105.9, 38.8], tier: 'geo' },
      { id: 'gs', name: '甘肃', lngLat: [103.5, 36.8], tier: 'region' },
    ],
    regions: [
      {
        id: 'nx',
        builtin: 'ningxia',
        states: [
          { t0: 0, t1: 10, fill: '#9e2a24', opacity: 0.6, stroke: '#5c1410', strokeWidth: 2, label: '宁夏' },
          { t0: 10, t1: 20, fill: 'transparent', opacity: 0, stroke: '#8f2b20', strokeDash: [4, 3], label: '旧界' },
        ],
      },
      {
        id: 'hedong',
        builtins: ['c3307138', 'c3307137'],
        states: [{ t0: 5, t1: 15, fill: '#b83227', opacity: 0.55 }],
      },
      {
        id: 'custom-box',
        coords: [[[104, 36], [107, 36], [107, 39], [104, 39], [104, 36]]],
        states: [{ t0: 0, t1: 20, fill: '#d6a442', opacity: 0.2 }],
      },
    ],
    eras: [
      { t0: 0, t1: 10, label: '1929年', renames: { yc: '宁夏县' }, hideSites: ['gs'] },
      { t0: 10, t1: 20, label: '1958年', renames: { yc: '银川' }, showSites: ['gs'] },
    ],
    routes: [
      { id: 'r1', role: 'primary', style: 'ruler', via: ['lz', 'yc'], draw: [0, 8], hold: 10, label: { text: 'auto', mode: 'visible' } },
      { id: 'r2', role: 'primary', style: 'rail', via: ['lz', 'yc'], draw: [2, 9], hold: 12 },
      { id: 'r3', role: 'primary', style: 'flow', color: '#38bdf8', bend: 0.2, via: ['lz', 'yc'], draw: [4, 10], hold: 15 },
      { id: 'r4', role: 'background', style: 'cut', color: '#c0272d', via: ['lz', 'yc'], draw: [10, 14], hold: 20 },
    ],
    markers: [
      { id: 'm-pulse', kind: 'pulse', lngLat: [106.27, 38.47], t0: 0, t1: 6, color: '#c0272d' },
      { id: 'm-cross', kind: 'cross', lngLat: [105.5, 38.0], t0: 6, t1: 12, text: '撤销' },
      { id: 'm-dots', kind: 'dot-cloud', points: [[106.2, 38.4], [106.1, 37.9], [106.2, 36.0]], t0: 8, t1: 18, color: '#2ea043' },
      { id: 'm-train', kind: 'sprite', icon: 'train', route: 'r2', t0: 2, t1: 9, color: '#f0c451' },
    ],
    beats: [
      { t: 0, active: ['yc', 'lz', 'hls', 'gs'] },
    ],
    shots: [
      { t: 0, fit: ['yc', 'lz'], pitch: 0 },
    ],
    look: { basemap: 'paper', terrain: false, attribution: false },
  };
  assert.deepEqual(schemaErrors(hist), [], 'extended historical story matches schema');
  assert.equal(M.validateStory(hist).ok, true);

  // eraAt + siteViewAt（含改名 / 显隐 / minZoom / maxZoom）
  assert.equal(M.eraAt(hist, 3).label, '1929年');
  assert.equal(M.eraAt(hist, 20).label, '1958年', 'duration boundary hits final era');
  const sv3 = M.siteViewAt(hist, 3, 5);
  assert.equal(sv3.yc.name, '宁夏县');
  assert.equal(sv3.gs.visible, false);
  assert.equal(sv3.lz.visible, true);
  assert.equal(M.siteViewAt(hist, 3, 3.2).lz.visible, false, 'below minZoom hidden');
  assert.equal(M.siteViewAt(hist, 12, 5).yc.name, '银川');
  assert.equal(M.siteViewAt(hist, 12, 5).gs.visible, true);

  // geo / region 不计入 active 上限
  assert.equal(M.countsAt(hist, 1).active, 2, 'geo and region excluded from active count');

  // regionStateAt + polygonCentroid
  assert.equal(M.regionStateAt(hist.regions[0], 5, 20).fill, '#9e2a24');
  assert.equal(M.regionStateAt(hist.regions[0], 20, 20).label, '旧界');
  assert.equal(M.regionStateAt(hist.regions[1], 1, 20), null);
  const cen = M.polygonCentroid({ type: 'Polygon', coordinates: hist.regions[2].coords });
  assert.deepEqual(cen, [105.5, 37.5]);

  // 竖屏安全区
  const pPad = M.safePadding(1080, 1440);
  assert.equal(pPad.left, Math.round(1080 * 0.07));
  assert.equal(pPad.top, Math.round(1440 * 0.14));

  // 校验拒绝坏数据
  const noFill = clone(hist);
  noFill.compliance = { regionFills: false };
  rejects(noFill, /compliance\.regionFills 为 false/);

  const badReg = clone(hist);
  badReg.regions[0].geojson = 'x.geojson';
  rejects(badReg, /必须且只能选一种/);

  const badEra = clone(hist);
  badEra.eras[0].renames.ghost = '无';
  rejects(badEra, /renames 引用了不存在的地点 ghost/);

  const badMk = clone(hist);
  badMk.markers[3].route = 'nope';
  rejects(badMk, /route 引用了不存在的路线 nope/);

  // 材质纹理 pattern / 新线形 stitch·cordon·slash·river-glow / spark·storm / jaggedLine·stitchTicks
  const fxStory = clone(hist);
  fxStory.regions[0].states[0].pattern = 'frost';
  fxStory.routes.push(
    { id: 'r-st', role: 'background', style: 'stitch', via: ['lz', 'yc'], draw: [0, 5], hold: 10 },
    { id: 'r-cd', role: 'background', style: 'cordon', via: ['lz', 'yc'], draw: [2, 6], hold: 10 },
    { id: 'r-sl', role: 'background', style: 'slash', jitter: 0.2, via: ['lz', 'yc'], draw: [3, 6], hold: 10 },
    { id: 'r-rg', role: 'background', style: 'river-glow', via: ['lz', 'yc'], draw: [4, 7], hold: 10 },
  );
  fxStory.markers.push(
    { id: 'm-sp', kind: 'spark', route: 'r2', t0: 2, t1: 8, color: '#f59e0b' },
    { id: 'm-stm', kind: 'storm', dir: 'left', t0: 10, t1: 16 },
    { id: 'm-fac', kind: 'sprite', icon: 'factory', lngLat: [106.2, 38.4], t0: 1, t1: 5 },
  );
  assert.deepEqual(schemaErrors(fxStory), [], 'map FX extensions match schema');
  assert.equal(M.validateStory(fxStory).ok, true);

  const jag = M.jaggedLine([[100, 30], [100, 40]], 0.2, 10);
  assert.equal(jag.length, 11);
  assert.deepEqual(jag[0], [100, 30]);
  assert.deepEqual(jag[10], [100, 40]);
  assert.ok(jag.slice(1, 10).some((p) => Math.abs(p[0] - 100) > 0.05), 'jaggedLine perturbs interior');

  const ticks = M.stitchTicks([[100, 30], [100, 40]], 8, 0.2);
  assert.equal(ticks.length, 7);
  assert.ok(Math.abs(ticks[0][0][0] - ticks[0][1][0]) > 0.35, 'stitch ticks are perpendicular');

  const badPat = clone(fxStory);
  badPat.regions[0].states[0].pattern = 'lava';
  rejects(badPat, /pattern 不认识/);

  // A few older rail scenes use PNG-only markers. Keep that artwork available.
  for (const name of ['cavalry','cannon','tank','fort']) {
    assert.ok(M.SPRITE_ICONS.includes(name));
    assert.ok(readFileSync(join(here,'icons',name+'.png')).length > 0);
  }
  assert.ok(Array.isArray(M.SPRITE_ICONS) && M.SPRITE_ICONS.length >= 21, 'has 21+ built-in sprite icons');
  assert.equal(new Set(M.SPRITE_ICONS).size, M.SPRITE_ICONS.length);
  for (const name of ['ship','bridge','train','tunnel','factory','mine','server','plane']) {
    assert.ok(M.SPRITE_ICONS.includes(name), name);
  }
  const customIconStory = clone(fxStory);
  customIconStory.icons = { rocket: '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#d97706"/></svg>' };
  customIconStory.markers.push({ id: 'm-rkt', kind: 'sprite', icon: 'rocket', lngLat: [106.2, 38.4], t0: 2, t1: 6 });
  assert.deepEqual(schemaErrors(customIconStory), [], 'custom story.icons matches schema');
  assert.equal(M.validateStory(customIconStory).ok, true, 'custom story.icons passes validateStory');

  // 移动物件朝向：一切会动的内容头部必须朝向屏幕移动方向，2.5D 物件镜像+适度倾斜且不倒扣
  const hSE = M.actorHeadingTransform(10, 5, { isoFlip: true, naturalAngle: -28 });
  assert.equal(hSE.flipX, false, 'SE motion faces right');
  assert.ok(hSE.rotateDeg > 45 && hSE.rotateDeg < 60, 'SE motion tilts bow down-right along vector');
  const hNW = M.actorHeadingTransform(-10, -5.8, { isoFlip: true, naturalAngle: -28 });
  assert.equal(hNW.flipX, true, 'NW motion mirrors horizontally');
  assert.ok(Math.abs(hNW.rotateDeg) < 6, 'NW motion aligns natural -28° bow with -30° mirrored vector');
  const hSW = M.actorHeadingTransform(-8, 7, { isoFlip: true, naturalAngle: -28 });
  assert.equal(hSW.flipX, true, 'SW motion mirrors horizontally');
  assert.ok(hSW.rotateDeg > 55 && hSW.rotateDeg <= 68, 'SW motion tilts bow down-left without flipping upside-down');
  const hTopDown = M.actorHeadingTransform(0, 10, { isoFlip: false });
  assert.equal(Math.round(hTopDown.rotateDeg), 90, 'top-down south motion points +90°');

  // biomes[] 与 actors[] 硬校验：拦截缺失 sprite / icon / route、畸形 canal、以及 3/4 轴测建筑侧转 > ±25°
  const badBiome = clone(fxStory);
  badBiome.biomes = [{ id: 'bm1', t0: 0, t1: 10, bounds: [100, 30, 110, 40], items: [{ kind: 'sprite', sprite: 'missing_hill', lngLat: [105, 35] }] }];
  rejects(badBiome, /missing_hill/);
  const badRotBiome = clone(customIconStory);
  badRotBiome.biomes = [{ id: 'bm-rot', t0: 0, t1: 10, bounds: [100, 30, 110, 40], items: [{ kind: 'sprite', sprite: 'rocket', lngLat: [105, 35], rot: 95 }] }];
  rejects(badRotBiome, /严禁大角度侧转/);
  const okTopDownBiome = clone(customIconStory);
  okTopDownBiome.biomes = [{
    id: 'bm-canal', t0: 0, t1: 10, bounds: [100, 30, 110, 40],
    items: [
      { kind: 'canal', coords: [[104, 36], [105, 37], [106, 38]], width: 0.02 },
      { kind: 'sprite', sprite: 'rocket', lngLat: [105, 35], rot: 95, topDown: true },
    ],
  }];
  assert.equal(M.validateStory(okTopDownBiome).ok, true, 'canal + topDown rotated sprite passes validateStory');

  // normalizeWashColor 兼容 hex / rgb / rgba 避免径向渐变退化成硬边实心圆
  assert.equal(M.normalizeWashColor('#d8a86a'), 'rgba(216,168,106,ALPHA)', '6-digit hex converts to ALPHA template');
  assert.equal(M.normalizeWashColor('#fc0'), 'rgba(255,204,0,ALPHA)', '3-digit hex converts to ALPHA template');
  assert.equal(M.normalizeWashColor('rgb(180, 120, 80)'), 'rgba(180,120,80,ALPHA)', 'rgb() converts to ALPHA template');
  assert.equal(M.normalizeWashColor('rgba(118,148,74,ALPHA)'), 'rgba(118,148,74,ALPHA)', 'ALPHA template preserved');

  // sliceRouteSpan 按起止比例截取连续流光短折线（取代白圆点流）
  const spanPts = M.sliceRouteSpan([[0, 0], [10, 0], [20, 0]], 0.25, 0.75);
  assert.equal(spanPts.length, 3, 'sliceRouteSpan preserves interior vertex');
  assert.ok(Math.abs(spanPts[0][0] - 5) < 0.05 && Math.abs(spanPts[2][0] - 15) < 0.05, 'sliceRouteSpan endpoints accurate');
  assert.deepEqual(M.sliceRouteSpan([[0, 0], [10, 0]], 0.5, 0.5), [], 'empty span returns []');

  const badActor = clone(fxStory);
  badActor.actors = [{ id: 'ac1', t0: 0, t1: 10, route: 'no_such_route', icon: 'missing_ship' }];
  rejects(badActor, /no_such_route/);
  rejects(badActor, /missing_ship/);

  // site.label.side 支持 left / right / top / bottom 四方位
  const fourSides = clone(hexi);
  fourSides.sites[0].label = { side: 'top' };
  fourSides.sites[1].label = { side: 'bottom' };
  assert.deepEqual(schemaErrors(fourSides), [], 'label.side top/bottom matches schema');
  assert.equal(M.validateStory(fourSides).ok, true, 'label.side top/bottom passes validateStory');

  // directedShots 跟拍前瞻 lead：机位提前对准载具前方航路且不越界
  const chaseStory = {
    version: 1, duration: 10, sites: [],
    routes: [{ id: 'r-chase', coords: [[115, -30], [118, 0], [122, 30]], draw: [0, 10] }],
    actors: [{ id: 'a-ship', route: 'r-chase', t0: 0, t1: 10, motion: { mode: 'glide', ease: 'linear', fromFrac: 0, toFrac: 1 } }],
    shots: [{ t: 0, center: [115, -30], zoom: 4, follow: 'a-ship', tracking: 1, lead: 1.0 }],
  };
  const ds = M.directedShots(chaseStory, { w: 720, h: 794 });
  const cMid = M.cameraAt(ds, 4.0, { duration: 10, drift: 0 });
  const cLead0 = M.cameraAt(M.directedShots({ ...chaseStory, shots: [{ t: 0, center: [115, -30], zoom: 4, follow: 'a-ship', tracking: 1 }] }, { w: 720, h: 794 }), 4.0, { duration: 10, drift: 0 });
  assert.ok(cMid.center[1] > cLead0.center[1] + 2, 'lead=1.0 should look ahead north of current actor latitude');
  const cEnd = M.cameraAt(ds, 10.0, { duration: 10, drift: 0 });
  assert.ok(Math.abs(cEnd.center[1] - 30) < 0.2, 'lead clamps cleanly at destination without overshooting');

  // 全部 7 个对标竖屏示例 story.json（含完整 8 章节西伯利亚）全部通过 schema 与 validateStory
  for (const name of [
    'story-ningxia-history.json',
    'story-siberian-rail.json',
    'story-siberian-rail-full.json',
    'story-east-slavs.json',
    'story-transnistria.json',
    'story-belarus-ukraine.json',
    'story-kyiv-capital.json',
  ]) {
    const demo = JSON.parse(readFileSync(join(here, '..', '..', 'site', 'examples', name), 'utf8'));
    assert.deepEqual(schemaErrors(demo), [], name + ' matches schema');
    assert.equal(M.validateStory(demo).ok, true, name + ' passes validateStory');
  }
}

console.log('mapstage-story.test ok');
