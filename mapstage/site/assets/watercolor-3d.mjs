// 通用 2D 水彩羊皮纸 → 3D 立体水彩纸艺衔接底座
// 沿用西伯利亚铁路同款 bindMapCamera 真实经纬度贴地对位，默认不回灌 groundPrint 防止 2D 漏贴方块。
import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { imageCard, boxFold } from 'papercraft/lib/paperkit-3d.js';
import { bindMapCamera, matchDistance, mapPixelsPerUnit } from './panorama-camera.mjs';
import { projectRailway, smooth } from '../examples/panoramas/railway-paper.mjs';
import { setWatercolorTour, shoreline } from './watercolor-motion.mjs';
import { createMovingPieces } from './watercolor-pieces.mjs';

export { bindMapCamera, matchDistance, mapPixelsPerUnit, projectRailway, smooth };
export { createMovingPieces, setWatercolorTour };

// A declarative scene may mix existing upright prints with folded structures
// and working mechanisms. Check the shoreline before mounting anything.
export function composeWatercolor(H, { pieces, land, project, images = {} }) {
  const surfaceAt = land ? shoreline(land,project) : null;
  const plan = pieces.map(p => {
    const [x,z] = p.lngLat ? project(p.lngLat) : [p.x ?? 0,p.z ?? 0];
    if (![x,z,p.scale ?? 1].every(Number.isFinite) || p.scale <= 0)
      throw Error('Invalid placement '+p.kind);
    if (p.kind === 'card' && !images[p.sprite]) throw Error('Missing card '+p.sprite);
    const surface = p.surface ?? (['ship','ripples'].includes(p.kind) ? 'water' : 'land');
    if (p.surface && !surfaceAt) throw Error('Missing shoreline for '+p.kind);
    if (surfaceAt) {
      const check = (dx,dz) => {
        if (surfaceAt(x+dx,z+dz)!==surface) throw Error(p.kind+' crosses shoreline at '+[x+dx,z+dz]);
      };
      if (!p.path) check(0,0);
      else p.path.forEach((key,i) => {
        const [,ax,az] = p.path[i-1] || key, [,bx,bz] = key;
        const n = Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/.2));
        if (!Number.isFinite(n) || n>10000) throw Error('Invalid placement path');
        for (let j=0;j<=n;j++) check(ax+(bx-ax)*j/n,az+(bz-az)*j/n);
      });
    }
    return {...p,x,z};
  });
  const yard = createIndustrialYard(H), rig = createMovingPieces(H), card = createCardPlacer(H);
  return plan.map(p => {
    if (p.kind === 'card') return card(images[p.sprite],p);
    if (p.kind === 'building') return yard.place(p.type,p);
    return rig.place(p.kind,p);
  });
}

// 与 tuner-vector.js editorial 底图逐色对齐的暖羊皮纸水彩调色板
export const EDITORIAL_3D = {
  land: '#ebd9b0',
  landMid: '#e5d0a1',
  landHigh: '#dac08c',
  landInk: '#5c4226',
  shoreCream: '#f5ecd4',
  oceanDeep: '#326d92',
  oceanMid: '#36759c',
  waterCanal: '#4c98bc',
  waterShallow: '#6fb3ca',
  // Papercraft multiplies stock into an already warm painted land layer.
  // Keep the substrate close to neutral to avoid tinting water and paper twice.
  stock: '#f6f7fa',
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
      tint: [0.985, 0.99, 1.01], saturation: 0.96, greenDesat: 0.04,
      exposure: 0.95, contrast: 1.01, vignette: 0.06, vignetteColor: '#3a2d1e',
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

// Folded, matte paper buildings in map units. Local +Z is the loading face.
// Cache prints per harness. Instances share geometry/materials, never transforms.
export function createIndustrialYard(H) {
  const cache = new Map();
  const inks = {
    fab: ['#e2e4d8', '#40637a', '#a3b6b3'],
    logistics: ['#dfcba5', '#9f4e35', '#967456'],
    data: ['#bcc9c9', '#354c64', '#8899a6'],
    energy: ['#ddcdb0', '#28746f', '#9eac9d'],
    mine: ['#d0a06d', '#713e30', '#967661'],
    port: ['#d3c6a5', '#305e68', '#768b90'],
  };
  function print(colors, face, bays) {
    return P => {
      const { x0, y0, w, h } = P.box;
      const roof = face === 'roof';
      P.fill(colors[roof ? 2 : 0]);
      function layer(color, draw) {
        P.layer(g => {
          const rect = (x, y, width, height) => g.fillRect(x0 + x*w, y0 + y*h, width*w, height*h);
          draw(rect);
        }, color, { lip: 0.65, depth: 0.55, shade: 0.42 });
      }
      layer('#f2e4c7', rect => {
        for (let i = 0; i < bays; i++) rect((i + 0.1)/bays, 0, 0.05/bays, 1);
        rect(0, 0.9, 1, 0.05);
      });
      layer(colors[1], rect => {
        for (let i = 0; i < bays; i++) {
          rect((i+0.21)/bays, 0.58, 0.72/bays, 0.23);
          if (face === 'front') rect((i+0.27)/bays, 0, 0.61/bays, 0.40);
        }
        if (!roof) rect(0, 0.45, 1, 0.05);
      });
      layer('#b8ccce', rect => {
        for (let i = 0; i < bays; i++) {
          rect((i+0.24)/bays, 0.68, 0.63/bays, 0.065);
          if (face === 'front') rect((i+0.35)/bays, 0.04, 0.45/bays, 0.28);
        }
      });
      P.innerShade('#6f573d', { alpha: 0.18, blurPx: 6 });
    };
  }
  function building(kind, bays) {
    if (!Object.hasOwn(inks, kind)) throw new Error('Unknown industrial kit ' + kind);
    const key = kind + '/' + bays;
    if (!cache.has(key)) {
      const colors = inks[kind];
      const fold = (w, d, wallH, roofH, n) => boxFold({
        paper: H.paper, w, d, wallH, roofH, overhang: 0.055,
        thickness: 0.045, edgeWidth: 0.032, print: { pxPerUnit: 80 },
        paints: { front: print(colors, 'front', n), gable: print(colors, 'side', 3),
          roof: print(colors, 'roof', n) },
      });
      const group = new THREE.Group();
      const width = bays * 1.55;
      const hall = fold(width, 3.7, 2.4, kind === 'logistics' || kind === 'mine' ? 0.6 : 0.14, bays);
      hall.position.z = 1.85;
      group.add(hall);
      if (!['logistics', 'mine'].includes(kind)) {
        const plant = fold(1.16, 1.15, 0.46, 0.035, 3);
        for (let i = 0; i < bays; i += kind === 'data' ? 1 : 2) {
          const unit = plant.clone();
          unit.position.set(1.55 * (i + 0.5) - width/2, 2.53, 0.60);
          group.add(unit);
        }
      }
      cache.set(key, group);
    }
    return cache.get(key).clone();
  }

  function place(kind, { x = 0, y = 0, z = 0, yaw = 0, scale = 1, bays = 5, parent = H.scene } = {}) {
    const instance = building(kind, THREE.MathUtils.clamp(Math.round(bays), 2, 10));
    instance.position.set(x, y, z);
    instance.rotation.y = yaw;
    instance.scale.setScalar(scale);
    parent.add(instance);
    return instance;
  }
  return { place };
}

// Anchors the top of each cable to the travelling trolley while the load descends.
// Local height is absolute, so any seek gives exactly the same rig.
export function setHoistHeight(cables, top, load, attach = 0) {
  const length = Math.max(0.001, top - load - attach);
  for (const cable of cables) {
    cable.scale.y = length / cable.geometry.parameters.height;
    cable.position.y = attach + length * 0.5;
  }
}

// Reusable water wash in print space. Deterministic stroke groups, no time noise.
export function paintWaterWash(g, { shallow = EDITORIAL_3D.oceanMid, deep = EDITORIAL_3D.oceanDeep, seed = 1 } = {}) {
  const { width: w, height: h } = g.canvas;
  const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  g.save();
  const gradient = g.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, deep);
  gradient.addColorStop(0.64, shallow);
  gradient.addColorStop(1, deep);
  g.fillStyle = gradient;
  g.fillRect(0, 0, w, h);
  g.lineCap = 'round';
  for (let i = 0; i < 2900; i++) {
    const x = w * random(), y = h * random(), len = (0.002 + random() * 0.011) * w;
    g.strokeStyle = i % 4 ? 'rgba(247,235,207,0.14)' : 'rgba(25,65,93,0.18)';
    g.lineWidth = w * (0.00032 + random() * 0.00065);
    g.beginPath();
    g.moveTo(x,y);
    g.quadraticCurveTo(x + 0.45*len, y + 0.085*len, x + len, y - 0.045*len);
    g.stroke();
  }
  g.restore();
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
  if (opts.pieces) composeWatercolor(H, { ...opts, project });
  if (opts.tour) setWatercolorTour(H, opts.tour);
  if (!H.cameraController && opts.bindCamera !== false) {
    const { target, dist, pitch, yaw } = H.view;
    const pose = { target: Array.isArray(target) ? target : H.target.toArray(), distance:dist, pitch, yaw };
    setWatercolorTour(H, [{ ...pose, t:0 }, { ...pose, t:duration }]);
  }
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
      const ratio = view && view.duration > 0 ? duration / view.duration : 1;
      setView(view ? { ...view, duration, fade: (view.fade || 0) * ratio } : null);
      const target = THREE.MathUtils.clamp(seconds * ratio, 0, duration);
      if (target < timeline.time) timeline.restart();
      timeline.step(target - timeline.time, 1);
      if (opts.checkBounds ?? !!opts.pieces) {
        // Each corner ray must intersect the printed page, even during the
        // map-bound dissolve. A distant blank background is not coverage.
        const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0,1,0),0);
        const {x0,x1,z0,z1} = H.bounds;
        for (const x of [-1,1]) for (const y of [-1,1]) {
          ray.setFromCamera({x,y},H.camera);
          const pt = ray.ray.intersectPlane(plane,new THREE.Vector3());
          if (!pt || pt.x<x0 || pt.x>x1 || pt.z<z0 || pt.z>z1)
            throw Error('Watercolor camera outside printed page at '+seconds+'s');
        }
      }
      return target / ratio;
    },
  };
  if (window.parent !== window) api.seek(0);
  window.mapstagePanorama = api;
  if (window.parent !== window) window.parent.postMessage('mapstage-panorama-ready', window.location.origin);
}
