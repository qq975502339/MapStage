import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M3D = require('./mapstage-3d.js');
const MS = require('./mapstage-story.js');

// 1. 多主题色板自动映射与自定义色板覆盖
{
  const pPaper = M3D.resolveTheme('parchment');
  assert.equal(pPaper.id, 'paper');
  const pAnt = M3D.resolveTheme('qinglv');
  assert.equal(pAnt.id, 'antique');
  const pBattle = M3D.resolveTheme('battle');
  assert.equal(pBattle.id, 'battle');
  const pNight = M3D.resolveTheme('nightlights');
  assert.equal(pNight.id, 'night');

  const custom = M3D.resolveTheme('paper', { primary: '#123456', accent: '#abc' });
  assert.equal(custom.primary, 0x123456);
  assert.equal(custom.accent, 0xaabbcc);
}

// 2. 2D ↔ 3D 平滑弹出系数 revealFactor
{
  assert.equal(M3D.revealFactor(0), 0);
  assert.equal(M3D.revealFactor(10), 0);
  assert.ok(M3D.revealFactor(23) > 0.4 && M3D.revealFactor(23) < 0.6);
  assert.equal(M3D.revealFactor(40), 1);
  assert.equal(M3D.revealFactor(0, { alwaysShow: true }), 1);
}

// 3. 动态地形起伏随 pitch 联动（pitch=0 压平，pitch>=42 满起伏）
{
  assert.equal(M3D.dynamicTerrainExaggeration(0, 2.0), 0);
  assert.equal(M3D.dynamicTerrainExaggeration(5, 2.0), 0);
  const mid = M3D.dynamicTerrainExaggeration(24, 2.0);
  assert.ok(mid > 0.8 && mid < 1.2);
  assert.equal(M3D.dynamicTerrainExaggeration(50, 2.0), 2.0);
  assert.equal(M3D.dynamicTerrainExaggeration(0, 2.0, { fixed: true }), 2.0);
}

// 4. 折线采样与重采样（火车/铁轨沿线运动与建造）
{
  const coords = [[80, 55], [90, 55], [90, 60]];
  const s0 = M3D.samplePolyline(coords, 0);
  assert.deepEqual(s0.lngLat, [80, 55]);
  const sEnd = M3D.samplePolyline(coords, 1);
  assert.deepEqual(sEnd.lngLat, [90, 60]);
  const sMid = M3D.samplePolyline(coords, 0.5);
  assert.ok(sMid.lngLat[0] > 85 && sMid.lngLat[0] <= 90);
  const resampled = M3D.resamplePolyline(coords, 20);
  assert.equal(resampled.length, 21);
}

// 5. 自适应米制尺度（缩放级别越大，模型米制尺度越小以保持屏幕可读）
{
  const far = M3D.adaptiveScaleMeters(4, null, 1);
  const near = M3D.adaptiveScaleMeters(8, null, 1);
  assert.ok(far > near * 4);
  assert.equal(M3D.adaptiveScaleMeters(5, 1200, 1), 1200);
}

// 6. 模型库完整性与 story mode 双模式校验
{
  assert.ok(M3D.MODEL_KINDS.includes('train'));
  assert.ok(M3D.MODEL_KINDS.includes('icebreaker'));
  assert.ok(M3D.MODEL_KINDS.includes('warship'));
  assert.ok(M3D.MODEL_KINDS.includes('badge3d'));
  assert.ok(M3D.MODEL_KINDS.includes('city-ru'));
  assert.ok(M3D.MODEL_KINDS.includes('city-cn'));
  assert.ok(M3D.MODEL_KINDS.includes('column'));
  assert.ok(MS.SPRITE_SVG && Object.keys(MS.SPRITE_SVG).length >= 21);

  const base = {
    version: 1,
    duration: 10,
    sites: [{ id: 'a', name: '甲', lngLat: [100, 35], tier: 'large', confidence: 'A', source: 'OSM' }],
    shots: [{ t: 0, center: [100, 35], zoom: 5, pitch: 0 }],
  };
  assert.equal(MS.validateStory(Object.assign({}, base, { mode: '2d' })).ok, true);
  assert.equal(MS.validateStory(Object.assign({}, base, { mode: '2d-3d', scene3d: { theme: 'paper', actors: [] } })).ok, true);
  assert.throws(() => MS.validateStory(Object.assign({}, base, { mode: 'invalid-mode' })), /mode 必须是/);
}

// 7. 3D 车头/船头朝向数学回归（8 方位全检，杜绝横推）
{
  const degs = [0, 45, 90, 135, 180, -135, -90, -45];
  for (const d of degs) {
    const rad = (d * Math.PI) / 180;
    const [nx, ny, nz] = M3D.noseDirInMercator(rad);
    const ex = Math.sin(rad);
    const ey = -Math.cos(rad);
    assert.ok(Math.abs(nx - ex) < 1e-6, `deg=${d}: nx=${nx} expected ${ex}`);
    assert.ok(Math.abs(ny - ey) < 1e-6, `deg=${d}: ny=${ny} expected ${ey}`);
    assert.equal(nz, 0);
  }
}

// 8. 防眩晕规则校验：禁止远距离 3D→3D 高俯角直飞（必须拉回 2D 或 cut:true）
{
  const dizzy = {
    version: 1,
    duration: 12,
    mode: '2d-3d',
    sites: [{ id: 'a', name: '甲', lngLat: [60, 55], tier: 'large', confidence: 'A', source: 'OSM' }],
    shots: [
      { t: 0, center: [60, 55], zoom: 10.6, pitch: 73, bearing: 60 },
      { t: 6, center: [104, 52], zoom: 10.6, pitch: 74, bearing: 160, move: 2.0 },
    ],
  };
  assert.throws(() => MS.validateStory(dizzy), /眩晕/);

  const withCut = JSON.parse(JSON.stringify(dizzy));
  withCut.shots[1].cut = true;
  assert.equal(MS.validateStory(withCut).ok, true);

  const via2d = {
    version: 1,
    duration: 12,
    mode: '2d-3d',
    sites: [{ id: 'a', name: '甲', lngLat: [60, 55], tier: 'large', confidence: 'A', source: 'OSM' }],
    shots: [
      { t: 0, center: [60, 55], zoom: 10.6, pitch: 73 },
      { t: 4, center: [82, 54], zoom: 3.0, pitch: 0, move: 1.5 },
      { t: 8, center: [104, 52], zoom: 10.6, pitch: 74, move: 1.8 },
    ],
  };
  assert.equal(MS.validateStory(via2d).ok, true);
}

// 9. 3D 物理碰撞检测回归（有重叠必检出，零重叠则通过；官方 3D 示例零碰撞）
{
  const crashStory = {
    version: 1,
    duration: 10,
    mode: '2d-3d',
    sites: [{ id: 'a', name: '甲', lngLat: [60, 55], tier: 'large', confidence: 'A', source: 'OSM' }],
    routes: [{ id: 'r1', role: 'primary', coords: [[59.95, 55.0], [60.05, 55.0]], draw: [0, 10] }],
    shots: [{ t: 0, center: [60, 55], zoom: 10.6, pitch: 72 }],
    scene3d: {
      actors: [
        { id: 'tr', kind: 'train', route: 'r1', move: [0, 10], show: [0, 10], scale: 1.3 },
        { id: 'st', kind: 'city-ru', lngLat: [60.0, 55.0], show: [0, 10], scale: 1.2 },
      ],
    },
  };
  const rBad = M3D.checkCollisions(crashStory);
  assert.equal(rBad.ok, false);
  assert.ok(rBad.collisions.length >= 1 && rBad.collisions[0].a === 'tr' && rBad.collisions[0].b === 'st');

  const safeStory = JSON.parse(JSON.stringify(crashStory));
  safeStory.scene3d.actors[1].lngLat = [60.0, 55.06];
  assert.equal(M3D.checkCollisions(safeStory).ok, true);
}

console.log('mapstage-3d.test.mjs ok');
