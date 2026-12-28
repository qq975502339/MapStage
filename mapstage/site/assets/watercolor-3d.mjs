// 通用 2D 水彩羊皮纸 → 3D 立体水彩纸艺衔接底座（与 tuner-vector.js editorial 底图 100% 同色系同画风）
// 沿用西伯利亚铁路同款 bindMapCamera 真实经纬度贴地对位，默认不回灌 groundPrint 防止 2D 漏贴方块。
import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { imageCard } from 'papercraft/lib/paperkit-3d.js';
import { bindMapCamera, matchDistance, mapPixelsPerUnit } from './panorama-camera.mjs';
import { projectRailway, smooth } from '../examples/panoramas/railway-paper.mjs';

export { bindMapCamera, matchDistance, mapPixelsPerUnit, projectRailway, smooth };

// 与 tuner-vector.js editorial 底图逐色对齐的暖羊皮纸水彩调色板
export const EDITORIAL_3D = {
  land: '#ebd9b0',
  landMid: '#e5d0a1',
  landHigh: '#dac08c',
  landInk: '#5c4226',
  shoreCream: '#f5ecd4',
  oceanDeep: '#2e6588',
  oceanMid: '#3d799e',
  waterCanal: '#4c94b8',
  waterShallow: '#6fb3ca',
  stock: '#ebd9b0',
  edgeColor: '#dbc596',
  concrete: '#e7dac0',
  concreteTop: '#f3ead6',
  concreteTrim: '#c89b44',
  timber: '#6e553b',
  foliageWash: 'rgba(154, 182, 122, 0.42)',
};

export function createWatercolorHarness(opts = {}) {
  const bounds = opts.bounds || { x0: -92, x1: 92, z0: -104, z1: 104 };
  return createHarness({
    bounds,
    ground: opts.ground || EDITORIAL_3D.oceanMid,
    stock: opts.stock || EDITORIAL_3D.stock,
    autoOpen: false,
    roam: opts.roam !== false,
    view: opts.view || { target: [0, 2.2, 0], dist: 42, pitch: 31, yaw: 14, fov: 30, closer: 1.04 },
    focus: opts.focus || [0, 2.2, 0],
    light: Object.assign({
      key: '#fff5df', keyIntensity: 2.75, keyDir: [-0.62, 0.84, 0.48],
      fill: '#d8e7f0', fillIntensity: 1.15, fillDir: [0.58, 0.56, -0.58],
      sky: '#f3ead6', ground: '#d5c198', skyIntensity: 0.72, leak: '#786246',
      mapSize: 2048, shadowExtent: 64,
    }, opts.light || {}),
    lens: Object.assign({
      haze: '#efe3c8', hazeStart: 62, hazeEnd: 162, hazeAmount: 0.11,
      focusBand: 0.46, ramp: 0.30, maxBlur: 7, nearGain: 0.82,
      tint: [1.01, 0.995, 0.96], saturation: 1.04, greenDesat: 0.04,
      exposure: 0.98, contrast: 1.06, vignette: 0.06, vignetteColor: '#3a2d1e',
    }, opts.lens || {}),
  });
}

// 统一加载 sprites-25d（或选题专属）柔边水彩透明 PNG
export async function loadWatercolorSprites(entries) {
  const out = {};
  await Promise.all(Object.entries(entries).map(async ([key, url]) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    out[key] = img;
  }));
  return out;
}

// 按逻辑别名或原名加载常驻通用水彩库（自动读 /studio/assets/sprites-25d/index.json，支持短别名防拼错）
const SHARED_ALIASES = {
  hill_a: 'hill_range_a',
  hill_b: 'hill_range_b',
  jungle_a: 'jungle_grove_a',
  jungle_b: 'jungle_grove_b',
  palm_cluster: 'palm_bush_cluster',
  forest_pine: 'forest_pine_oak',
  ship_blue: 'ship_container_blue',
  ship_cargo: 'ship_freighter',
  ship_1914: 'ship_steam_1914',
};
export async function loadSharedSprites(names, base = '/studio/assets/sprites-25d/') {
  const idx = await fetch(base + 'index.json').then((r) => r.json());
  const sprites = (idx && idx.sprites) || idx || {};
  const map = {};
  for (const k of names) {
    const canon = SHARED_ALIASES[k] || k;
    const entry = sprites[canon] || sprites[k];
    const file = (entry && entry.file) || (typeof entry === 'string' ? entry : (canon.endsWith('.png') ? canon : `${canon}.png`));
    map[k] = file.startsWith('/') || file.startsWith('http') ? file : (base + file);
  }
  return loadWatercolorSprites(map);
}

// 柔边暖羊皮纸立牌挂载器（无 4px 纯白硬边，与 2.5D 水彩底图自然融合）
export function createCardPlacer(H) {
  const cache = new Map();
  return function putCard(img, {
    x = 0, z = 0, y = 0, height = 4, yaw = 0, flipX = false,
    cross = false, thickness = 0.07, parent = null,
  } = {}) {
    const key = `${img.src}|${height.toFixed(2)}|${thickness.toFixed(3)}|${cross ? 1 : 0}|${flipX ? 1 : 0}`;
    let proto = cache.get(key);
    if (!proto) {
      proto = imageCard(img, {
        height,
        paper: H.paper,
        thickness,
        cross,
        flipX,
        contact: 0.03,
        tooth: 0.05,
        edgeColor: EDITORIAL_3D.edgeColor,
        back: 'mirror',
        rim: 0,
      });
      cache.set(key, proto);
    }
    const card = proto.clone();
    card.position.set(x, y, z);
    card.rotation.y = yaw;
    (parent || H.scene).add(card);
    return card;
  };
}

// 绘制真实 GeoJSON 海岸线水彩羊皮纸底图（与 editorial 2D 地图同色系）
export function drawEditorialLandGeo(g, X, Z, geo, project) {
  g.beginPath();
  for (const feat of (geo && geo.features) || []) {
    const geom = feat.geometry;
    if (!geom) continue;
    const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
    for (const poly of polys) {
      for (const ring of poly) {
        ring.forEach((pt, idx) => {
          const [wx, wz] = project(pt);
          if (idx === 0) g.moveTo(X(wx), Z(wz));
          else g.lineTo(X(wx), Z(wz));
        });
        g.closePath();
      }
    }
  }
}

// 启动水彩 3D 全景：默认启用西伯利亚同款 bindMapCamera 真经纬度对位，默认不回灌 groundPrint 防 2D 漏方块
export function startWatercolorPanorama(H, duration, sheet, project, opts = {}) {
  function standEverything() {
    for (const hinge of H.hinges) {
      hinge.swayAmp = 0;
      hinge.sway = 0;
      hinge.reset(1);
    }
  }
  standEverything();
  H.onRestart(standEverything);
  const setView = opts.bindCamera === false ? () => {} : bindMapCamera(H, project, project.scale, duration);
  H.start();
  const timeline = window.__papercraft;
  window.addEventListener('resize', () => {
    if (timeline && typeof timeline.step === 'function') timeline.step(0, 1);
  });
  const api = {
    paperStock: () => H.paper.sheet.toDataURL('image/webp', 0.85),
    seek(seconds, view) {
      const ratio = view ? duration / view.duration : 1;
      setView(view ? { ...view, duration, fade: view.fade * ratio } : null);
      const target = THREE.MathUtils.clamp(seconds * ratio, 0, duration);
      if (target < timeline.time) timeline.restart();
      timeline.step(target - timeline.time, 1);
      return target / ratio;
    },
  };
  if (window.parent !== window) api.seek(0);
  window.mapstagePanorama = api;
  if (window.parent !== window) window.parent.postMessage('mapstage-panorama-ready', window.location.origin);
}
