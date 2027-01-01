// 通用 2D 水彩羊皮纸 → 3D 立体水彩纸艺衔接底座
// 沿用西伯利亚铁路同款 bindMapCamera 真实经纬度贴地对位，默认不回灌 groundPrint 防止 2D 漏贴方块。
import * as THREE from 'three';
import { installProcess } from './watercolor-process.mjs';
export { installProcess };
import { patchWatercolorMaterial, watercolorStyleKey, addContactShadow } from './watercolor-materials.mjs';
export { patchWatercolorMaterial, watercolorStyleKey, addContactShadow };
import {
  findControlPivots,
  getLocalSocket,
  getWorldSocket,
  snapBySockets,
  mountShipMotion,
  mountVehicleMotion,
  mountCraneTransfer,
  mountConveyorMotion,
  mountRotaryKiln,
  mountPipeFlow,
  mountRotorMotion,
  measureSubjectVisibility,
  planSubjectTour,
} from './watercolor-mechanics.mjs';
export {
  findControlPivots,
  getLocalSocket,
  getWorldSocket,
  snapBySockets,
  mountShipMotion,
  mountVehicleMotion,
  mountCraneTransfer,
  mountConveyorMotion,
  mountRotaryKiln,
  mountPipeFlow,
  mountRotorMotion,
  measureSubjectVisibility,
  planSubjectTour,
};
import { createHarness } from 'papercraft/template/harness.js';
import { imageCard, boxFold } from 'papercraft/lib/paperkit-3d.js';
import { bindMapCamera, matchDistance, mapPixelsPerUnit, shoreCoverage } from './panorama-camera.mjs';
import { projectRailway, smooth, groundPrint } from '../examples/panoramas/railway-paper.mjs';
import { setWatercolorTour, shoreline, transferTrack } from './watercolor-motion.mjs';
import { createMovingPieces } from './watercolor-pieces.mjs';

export { bindMapCamera, matchDistance, mapPixelsPerUnit, projectRailway, smooth };
export { createMovingPieces, setWatercolorTour };

// A declarative scene may mix existing upright prints with folded structures
// and working mechanisms. Check the shoreline before mounting anything.
export function composeWatercolor(H, { pieces, land, project, images = {}, transfers = [] }) {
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
  const carriers = new Set();
  const tracks = transfers.map(spec=>{
    const track=transferTrack(plan,spec);
    for (const id of [spec.from,spec.to]) {
      if (plan.filter(p=>p.id===id).length!==1 || carriers.has(id))
        throw Error('Duplicate transfer socket '+id);
      carriers.add(id);
    }
    if (surfaceAt) {
      const {pick,drop,span}=track;
      const base=spec.base==='to'?drop:pick;
      const dx=(drop.x-pick.x)/span, dz=(drop.z-pick.z)/span;
      for(const a of [-1.24,1.24]) for(const b of [-1.57,1.57])
        if(surfaceAt(base.x+a*dx-b*dz,base.z+a*dz+b*dx)!=='land') throw Error('Crane foot in water');
    }
    return {track,spec};
  });
  const yard = createIndustrialYard(H), rig = createMovingPieces(H), card = createCardPlacer(H);
  const roots = plan.map(p => {
    if (p.kind === 'card') return card(images[p.sprite],p);
    if (p.kind === 'building') return yard.place(p.type,p);
    return rig.place(p.kind, carriers.has(p.id) ? {...p, empty:true} : p);
  });
  for (const {track,spec} of tracks) rig.transfer(track,spec);
  return roots;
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

// 统一加载由 Blender (vendor/blender-skills) 导出的轻量化 GLB 3D 资产（三层洁净缓存）：
//   1) GLTFLoader 单例缓存
//   2) 绝对 URL -> Promise<GLTF> 原始洁净资产缓存（永不原地污染原始材质，失败自动剔除缓存并上报错误）
//   3) 实例创建：独立变换、独立阴影设置；按 (原始材质 + 水彩参数键) 共享或独立克隆并完整绑定水彩着色器
let _gltfLoaderPromise = null;
const _gltfCache = new Map();
const _manifestCache = new Map();
const _styledMaterialCache = new WeakMap(); // baseMat -> Map<styleKey, styledMat>

async function getGLTFLoader() {
  if (!_gltfLoaderPromise) {
    _gltfLoaderPromise = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader());
  }
  return _gltfLoaderPromise;
}

export function reportPanoramaError(err, meta = {}) {
  const payload = {
    type: 'mapstage-panorama-error',
    id: meta.id || '',
    url: meta.url || '',
    message: err && err.message ? err.message : String(err),
  };
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage(payload, window.location.origin);
    } catch (_) {}
  }
  return payload;
}

// 计算任意嵌套父级变换（平移/旋转/缩放）下 Socket_* 相对 root 根节点的精确坐标
export function extractAssetSockets(root) {
  const sockets = {};
  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();
  const pos = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.name || !obj.name.startsWith('Socket_')) return;
    const key = obj.name.slice('Socket_'.length);
    const keyLower = key.charAt(0).toLowerCase() + key.slice(1);
    pos.setFromMatrixPosition(obj.matrixWorld).applyMatrix4(invRoot);
    const arr = [
      Math.abs(pos.x) < 1e-6 ? 0 : +pos.x.toFixed(6),
      Math.abs(pos.y) < 1e-6 ? 0 : +pos.y.toFixed(6),
      Math.abs(pos.z) < 1e-6 ? 0 : +pos.z.toFixed(6),
    ];
    sockets[keyLower] = arr;
    sockets[obj.name] = arr;
  });
  return sockets;
}

function getStyledVariant(baseMat, H, styleOpts, cloneIndependent) {
  if (!baseMat || !baseMat.isMeshStandardMaterial) return baseMat;
  if (cloneIndependent) {
    const fresh = baseMat.clone();
    fresh.userData = { ...fresh.userData, _wcPatched: false, _wcCompiled: false };
    return patchWatercolorMaterial(fresh, H, { ...styleOpts, force: true });
  }
  const activePaperMap = (styleOpts.usePaperMap && H?.paper?.map) ? H.paper.map : null;
  const key = watercolorStyleKey({
    ...styleOpts,
    hasPaperMap: !!activePaperMap,
    paperMapId: activePaperMap ? (activePaperMap.uuid || 'tex') : '',
  });
  let byKey = _styledMaterialCache.get(baseMat);
  if (!byKey) {
    byKey = new Map();
    _styledMaterialCache.set(baseMat, byKey);
  }
  let styled = byKey.get(key);
  if (!styled) {
    const copy = baseMat.clone();
    copy.userData = { ...copy.userData, _wcPatched: false, _wcCompiled: false };
    styled = patchWatercolorMaterial(copy, H, { ...styleOpts, force: true });
    byKey.set(key, styled);
  }
  return styled;
}

export function styleBlenderModel(root, H, {
  castShadow = true,
  receiveShadow = true,
  cloneMaterials = false,
  minRoughness = 0.78,
  maxMetalness = 0.18,
  washAmp = 0.16,
  fiberAmp = 0.075,
  edgePool = 0.24,
  paperTint = 0.07,
  usePaperMap = true,
} = {}) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;
    const hasUv = !!(obj.geometry && obj.geometry.attributes && obj.geometry.attributes.uv);
    const styleOpts = {
      minRoughness,
      maxMetalness,
      washAmp,
      fiberAmp,
      edgePool,
      paperTint,
      usePaperMap: usePaperMap && hasUv,
    };
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => getStyledVariant(m, H, styleOpts, cloneMaterials));
    } else if (obj.material) {
      obj.material = getStyledVariant(obj.material, H, styleOpts, cloneMaterials);
    }
  });
  return root;
}

export async function loadBlenderAsset(url, H, opts = {}) {
  const absUrl = (typeof window !== 'undefined' && window.location)
    ? new URL(url, window.location.href).href
    : String(url);
  let pending = _gltfCache.get(absUrl);
  if (!pending) {
    pending = getGLTFLoader()
      .then((loader) => loader.loadAsync(absUrl))
      .catch((err) => {
        _gltfCache.delete(absUrl);
        reportPanoramaError(err, { id: opts.id || '', url: absUrl });
        throw err;
      });
    _gltfCache.set(absUrl, pending);
  }
  const gltf = await pending;
  // 原始 gltf.scene 永远保持洁净，先克隆实例再按本次调用参数独立应用材质与阴影
  const root = gltf.scene.clone(true);
  styleBlenderModel(root, H, opts);
  root.userData.animations = gltf.animations || [];
  root.userData.sockets = extractAssetSockets(root);
  root.userData.sourceUrl = absUrl;
  return root;
}

export async function loadIndustrialManifest(base = '/assets/models/') {
  const absBase = (typeof window !== 'undefined' && window.location)
    ? new URL(base, window.location.href).href
    : String(base);
  const url = absBase.endsWith('index.json') ? absBase : (absBase.replace(/\/?$/, '/') + 'index.json');
  let pending = _manifestCache.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} loading ${url}`);
        return r.json();
      })
      .catch((err) => {
        _manifestCache.delete(url);
        reportPanoramaError(err, { id: 'models-manifest', url });
        throw err;
      });
    _manifestCache.set(url, pending);
  }
  return pending;
}

export async function loadIndustrialAsset(id, H, { base = '/assets/models/', ...opts } = {}) {
  const manifest = await loadIndustrialManifest(base);
  const entry = manifest?.assets?.[id];
  if (!entry || !entry.file) {
    const err = new Error(`Unknown industrial asset id: ${id}`);
    reportPanoramaError(err, { id, url: base });
    throw err;
  }
  const baseDir = base.replace(/index\.json$/, '').replace(/\/?$/, '/');
  const root = await loadBlenderAsset(baseDir + entry.file, H, { ...opts, id });
  root.userData.meta = entry;
  return root;
}

export function clearBlenderAssetCache() {
  _gltfCache.clear();
  _manifestCache.clear();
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
  const matrix=g.getTransform();
  const w=g.canvas.width/matrix.a, h=g.canvas.height/matrix.d;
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
  for (const feat of geo?.features ?? (geo ? [geo] : [])) {
    const geom = feat.geometry || feat;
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

// Print the same polygons used to check paths. Roads are clipped to the bank.
export function printShore(H, {land,project,roads=[],ppu=22,water={},seed=5}) {
  shoreline(land,project);
  const sheet=H.printGround(({g,X,Z,line,washes})=>{
    paintWaterWash(g,{seed,...water});
    drawEditorialLandGeo(g,X,Z,land,project);
    g.strokeStyle='rgba(157,190,178,.58)'; g.lineWidth=.55*ppu; g.stroke();
    g.fillStyle=EDITORIAL_3D.land; g.fill('evenodd');
    g.strokeStyle=EDITORIAL_3D.shoreCream; g.lineWidth=.105*ppu; g.stroke();
    g.save();
    g.clip('evenodd');
    washes(['#d4b883','#acac7b','#c89b62','#f7e9cc']);
    for(const {points,width=.65} of roads) {
      const pts=points.map(p=>project(p));
      line(pts,width+.12,'#af9368');
      line(pts,width,'#e9dbbf');
      g.setLineDash([ppu*.35,ppu*.3]);
      line(pts,.035,'#a48658');
      g.setLineDash([]);
    }
    g.restore();
  },{ppu,seed});
  sheet.userData.shore={land,project};
  return sheet;
}

// 启动水彩 3D 全景：默认启用西伯利亚同款 bindMapCamera 真经纬度对位，默认不回灌 groundPrint 防 2D 漏方块
export function startWatercolorPanorama(H, duration, sheet, project, opts = {}) {
  if (opts.sharedShore && (sheet.userData.shore?.project!==project ||
      sheet.userData.shore?.land!==opts.land || !project.unproject ||
      !(Number.isFinite(project.scale) && project.scale > 0) || opts.bindCamera===false))
    throw Error('Shared shore needs the printed land, projection with scale and bound camera');
  if (opts.transfers?.some(v=>v.t1>duration) || (opts.transfers?.length && !opts.pieces))
    throw Error('Transfer outside scene');
  const initial=new Set(H.scene.children);
  for (const spec of opts.processes || []) {
    if(spec.t1>duration) throw Error('Process outside scene');
    installProcess(H,spec);
  }
  if (opts.pieces) composeWatercolor(H, { ...opts, project });
  if (opts.sharedShore) {
    const detail=new THREE.Group();
    const extraSet = new Set(opts.details || []);
    for (const child of [...H.scene.children]) {
      if (!initial.has(child) || extraSet.has(child)) detail.add(child);
    }
    H.scene.add(detail);
    let fade=0;
    H.onStep(t=>{
      const u=fade ? Math.min(1,Math.max(0,Math.min(t,duration-t)/fade)) : 1;
      detail.scale.y=.01+.99*u*u*(3-2*u);
    });
    H.setShoreFade=v=>{fade=v;};
  }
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
      if (view && view.width > 0 && view.height > 0 && typeof window !== 'undefined' &&
          H.frame && (Math.abs(H.frame.w - view.width) > 1 || Math.abs(H.frame.h - view.height) > 1)) {
        window.dispatchEvent(new Event('resize'));
      }
      const ratio = view && view.duration > 0 ? duration / view.duration : 1;
      H.setShoreFade?.((view?.fade||0)*ratio);
      setView(view ? { ...view, duration, fade: (view.fade || 0) * ratio } : null);
      const target = THREE.MathUtils.clamp(seconds * ratio, 0, duration);
      if (target < timeline.time) timeline.restart();
      timeline.step(target - timeline.time, 1);
      if (opts.sharedShore || (opts.checkBounds ?? !!opts.pieces)) {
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
  if (project && typeof project.unproject === 'function') {
    api.verifyAlignment=(view,screen)=>{
      if(opts.sharedShore && view.zoom<9)throw Error('Shared shore needs zoom >= 9 during fade');
      const {width:w,height:h}=view;
      const [cx,cz]=project(view.center);
      const r=Math.min(w,h)*.22/mapPixelsPerUnit(view.zoom,view.center[1],project.scale);
      let max=0;
      for(const [x,z] of [[cx,cz],[cx-r,cz],[cx+r,cz],[cx,cz-r],[cx,cz+r]]) {
        const p=new THREE.Vector3(x,0,z).project(H.camera);
        const q=screen(project.unproject([x,z]));
        max=Math.max(max,Math.hypot((1+p.x)*w/2-q.x,(1-p.y)*h/2-q.y));
      }
      if(!Number.isFinite(max)||max>2) throw Error('Misaligned ground projection: '+max+'px');
      return max;
    };
  }
  if (opts.sharedShore) {
    api.groundPrint=()=>({...groundPrint(H,sheet,project),sharedShore:true,
      coverage: corners=>shoreCoverage(H.bounds,corners.map(p=>project(p))) });
  }
  if (window.parent !== window) api.seek(0);
  window.mapstagePanorama = api;
  if (window.parent !== window) window.parent.postMessage('mapstage-panorama-ready', window.location.origin);
}
