import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, loadRailwayStory, matchDistance, projectRailway, smooth,
  startBuiltPanorama } from './railway-paper.mjs';
import { paperDressing } from './paper-dressing.mjs';

// ── 身份卡（按旁白：1893 年西伯利亚大铁路穿越乌拉尔山口）────────────────────────────
// 主题年代：1893 年沙俄西伯利亚大铁路乌拉尔山口段（兹拉托乌斯特峡谷）
// 地点地貌：南乌拉尔针叶林峡谷，两侧陡坡夹一条急流河，铁路经桁架桥跨河
// 季节天气：深秋阴晨，薄雾压着河面，空气湿冷
// 时段光线：清晨漫射冷光，冷灰蓝主光从西北侧斜照；暖色只来自车窗与站房的一点油灯
// 主色：雾松墨绿 #2e4b3e · 铁灰蓝 #4c5f66 · 白桦金 #c9a04a · 岩灰 #667268 · 雾白 #d5dbd2
// 建筑材质：原木叠井小站（深褐原木墙 + 青苔绿瓦顶）、木架水塔、煤堆、臂板信号机
// 标志与主角：铜红蒸汽机车牵引三节青绿/褐木车厢，过桁架桥；河边木筏与钓鱼人；白桦与冷杉林
// 镜头运动：2D 对位开场后压到低机位（64°→38°）贴近急流与桥，偏航 18° 让桥斜入画面，焦点跟机车
// ─────────────────────────────────────────────────────────────────────────────
const data = await loadRailwayStory();
const paper = data.look.paperPalette;
const C = {
  ground: '#c6d0c2', light: '#eef1e8', ink: '#22302c', rust: '#8e3a28',
  stone: '#8a978b', rock: '#5c6a60', rail: '#394244', river: '#34565f',
  deck: '#7c5f45', ochre: '#c08a3e', cream: '#eef0e4', moss: '#5a725e',
  coach: ['#3c5a50', '#6e5c42', '#48585e'],
  ridge: ['#345446', '#466553', '#5c7a66', '#78937e'],
  pine: ['#2c463c', '#365646', '#415f4c', '#2f4c42'],
  fir: ['#1f3a32', '#294838', '#33523f'],
  birch: ['#c9a04a', '#b98d3f', '#d6b25a'],
};
const stock = '#e9ede4';
const bounds = { x0: -85, x1: 85, z0: -78, z1: 70 };
const H = createHarness({
  bounds, ground: C.ground, stock, autoOpen: false,
  view: { target: [0, 1.5, 0], dist: 54, pitch: 30, yaw: -18, fov: 30, closer: 1.04 },
  focus: [0, 1.8, 0],
  light: { key: '#f7f2e6', keyIntensity: 3.15, keyDir: [-0.58, 0.72, 0.56], fill: '#b4cdd6',
    fillIntensity: 1.05, fillDir: [0.45, 0.5, 1.0], sky: '#e2eae6', ground: '#6e7e74',
    skyIntensity: 0.52, leak: '#283a36', mapSize: 2048, shadowExtent: 60 },
  lens: { haze: '#d6e0da', hazeStart: 28, hazeEnd: 84, hazeAmount: 0.22, focusBand: 0.34, ramp: 0.30,
    maxBlur: 11, nearGain: 0.9, tint: [0.99, 1.0, 0.985], saturation: 1.05, greenDesat: 0.10,
    exposure: 0.97, contrast: 1.15, vignette: 0.08, vignetteColor: '#16241f' },
});
const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, printStone } = parts;
const dress = paperDressing(H, C, parts);

const pass = data.sites.find((site) => site.id === 'zlatoust').lngLat;
const project = projectRailway(pass, 255);
const routePoints = data.routes.find((route) => route.id === 'ural-gorge-rail').coords.map(project);
const curve = new THREE.CatmullRomCurve3(routePoints.map(([x, z]) => new THREE.Vector3(x, 0, z)));
const length = curve.getLength();
const span = curve.getSpacedPoints(Math.ceil(length * 3));
const plan = span.map(({ x, z }) => [x, z]);
const bridgeAt = 0.49;
const crossing = curve.getPointAt(bridgeAt);
const river = [[-31, -76], [-25, -51], [-17, -42], [-21, -25], [-11, -15],
  [crossing.x, crossing.z], [crossing.x + 5, 14], [2, 27], [10, 43], [6, 69]];
const riverPlan = new THREE.CatmullRomCurve3(river.map(([x, z]) => new THREE.Vector3(x, 0, z)))
  .getSpacedPoints(160).map(({ x, z }) => [x, z]);
const rand = P2.rng(1893);
const pathDistance = (x, z, points) => Math.min(...points.map(([px, pz]) => Math.hypot(x - px, z - pz)));
const riverColor = P2.mix(C.river, '#7d989e', 0.36);

const ground = H.printGround(({ g, X, Z, ppu, washes, torn, bandOf, water, line, drifts }) => {
  washes(['#9fae9f', '#94a696', '#b8c6b6', '#dbe1d2']);
  // 湿冷的苔地与碎石坡
  for (const [x, z, w, d] of [[-30, -22, 36, 20], [32, -26, 38, 22], [19, 17, 26, 14], [-27, 24, 31, 18]]) {
    for (let k = 0; k < 4; k++) {
      const outline = Array.from({ length: 56 }, (_, i) => {
        const a = i * Math.PI * 2 / 55;
        const undulation = 1 + 0.10 * Math.cos(3 * a + k * 0.2) + 0.068 * Math.sin(7 * a);
        return [x + Math.cos(a) * (w - 2.3 * k) * undulation, z + Math.sin(a) * (d - k * 1.5) * undulation];
      });
      if (k === 0) torn(outline, 'rgba(66, 92, 74, .20)');
      line(outline, 0.095, 'rgba(72, 64, 48, .42)');
    }
  }
  const banks = bandOf(riverPlan, 2.85);
  water(banks, { rimPts: bandOf(riverPlan, 3.3), deepPts: bandOf(riverPlan, 1.47),
    colors: [riverColor, P2.shade(riverColor, -0.12)], rim: '#b7bfae',
    markColor: 'rgba(226, 238, 234, .68)', density: 0.95, flow: 1.16 });
  // 站前碎石路
  const stationRoad = [[-44, 7], [-30, 4.2], [-22, 4.9], [-16, 4.6], [-7.5, 1.4], [-1.5, -1.1]];
  torn(bandOf(stationRoad, 1.6), '#b3b6a8', 'rgba(230, 230, 214, .50)');
  line(stationRoad, 0.11, 'rgba(92, 86, 68, .34)');
  for (const [x, z, w, d] of [[-17.1, 2.0, 6.5, 4.6], [-8.3, 0.8, 4.7, 2.8], [21.2, -13.9, 4.8, 3.8]]) {
    torn([[x - w / 2, z - d / 2], [x + w / 2, z - d * .44], [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2]], '#b0b4a4');
  }
  // 纸上只印勘测路基。钢轨、枕木由 layTrack 按施工进度逐段落下。
  line(plan, 2.08, '#9aa093');
  // 雾带：河面与低洼处一层淡白
  for (const [x, z, w] of [[-6, -34, 22], [9, 2, 26], [-18, 30, 24], [14, 46, 28]]) {
    torn([[x - w, z - 3.2], [x - w * 0.4, z - 4.6], [x + w * 0.6, z - 3.4], [x + w, z - 2.2],
      [x + w * 0.5, z + 2.8], [x - w * 0.55, z + 3.4], [x - w, z + 1.6]], 'rgba(226, 232, 224, .34)', 'rgba(240, 242, 236, .45)');
  }
  drifts((x, y) => {
    g.strokeStyle = 'rgba(72, 92, 76, .34)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 1.5, y - 4.2); g.lineTo(x + 1, y - 2.2); g.stroke();
  }, { n: 5600, inside: 0.44, outside: 0.04 });
});

// 峡谷两壁：冷绿层叠山，压住画面两侧与远脊，中间留出河谷（竖屏可见窗 x -20..30, z -60..30）
const ridges = [[-35, -16, 28, 18], [-37, -40, 30, 21], [-27, 7, 24, 15], [-31, 25, 24, 13],
  [37, -15, 30, 18], [35, -40, 30, 21], [33, 5, 26, 16], [31, 24, 26, 14],
  [-13, -62, 30, 19], [9, -64, 32, 21], [28, -58, 26, 17], [-31, -56, 26, 16],
  [-22, -36, 20, 10], [23, -37, 19, 9.5]];
for (const [x, z, w, h] of ridges) {
  const a = rand() - 0.5;
  const outline = [[-w * 0.52, 0], [-w * 0.42, h * 0.22], [-w * 0.34, h * 0.30],
    [-w * 0.22, h * 0.62], [-w * 0.15, h * 0.66], [-w * 0.05, h * 0.92],
    [w * a * 0.24, h], [w * 0.11, h * 0.83], [w * 0.22, h * 0.70],
    [w * 0.31, h * 0.36], [w * 0.44, h * 0.25], [w * 0.53, 0]];
  H.stack(x, z, C.ridge.map((color, i) => ({
    pts: outline.map(([px, py]) => [px * (1.04 - i * 0.105), py * (1 - i * 0.16)]),
    d: i * 1.15, dx: (i - 1) * 0.62,
    paint: (P) => {
      P.fill(color);
      P.marks('hatch', { color: '#2c4438', alpha: 0.26, density: 0.5, size: 0.10, angle: -0.42 });
      P.layer((g) => {
        g.moveTo(-w / 3, 0); g.lineTo(-w / 6, h * 0.40); g.lineTo(0, h * 0.31);
        g.lineTo(w / 4, h * 0.48); g.lineTo(w / 3, 0); g.closePath();
      }, P2.shade(color, -0.14), { depth: 0.44, rim: 0.14 });
    },
  })), { yaw: -0.12 + rand() * 0.24, res: 0.64 });
}

// 冷杉（窄高、四层、墨绿）
function firShape(w, h) {
  return [[-w * 0.085, 0], [w * 0.085, 0], [w * 0.085, h * 0.16], [w * 0.44, h * 0.20],
    [w * 0.27, h * 0.44], [w * 0.34, h * 0.42], [w * 0.18, h * 0.67],
    [w * 0.23, h * 0.65], [0, h], [-w * 0.22, h * 0.65], [-w * 0.15, h * 0.68],
    [-w * 0.33, h * 0.45], [-w * 0.25, h * 0.48], [-w * 0.43, h * 0.22], [-w * 0.085, h * 0.17]];
}
const firs = C.fir.map((color, i) => {
  const w = 2.5 + i * 0.24, h = 5.2 + (i % 2) * 0.95;
  const points = firShape(w, h);
  const paint = (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -w * 0.06, 0.04, w * 0.12, h * 0.64), '#54443a', { depth: 0.55 });
    for (let row = 0; row < 4; row++) {
      const y = h * (0.20 + row * 0.155), a = w * (0.42 - row * 0.085);
      P.layer((g) => {
        g.moveTo(-a, y); g.quadraticCurveTo(-a * 0.5, y + h * 0.11, 0, y + h * 0.34);
        g.quadraticCurveTo(a * 0.5, y + h * 0.10, a, y - 0.05);
        g.quadraticCurveTo(0, y + h * 0.03, -a, y); g.closePath();
      }, P2.shade(color, 0.15 + row * 0.08), { depth: 0.62, rim: 0.12 });
    }
    P.marks('tick', { color: '#9fb6a4', alpha: 0.30, size: 0.042, density: 0.5, angle: 0.8 });
  };
  return { points, materials: H.printed(points, paint) };
});

// 白桦：白干 + 金黄树冠，乌拉尔唯一的大片暖色
function birchShape(seed) {
  const r = P2.rng(seed);
  const pts = [[-0.15, 0], [0.15, 0], [0.12, 1.75]];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const a = -0.22 + i / n * (Math.PI + 0.44);
    const rad = 1 + 0.12 * Math.sin(a * 5 + seed) + (r() - 0.5) * 0.08;
    pts.push([Math.cos(a) * 1.42 * rad, 3.05 + Math.sin(a) * 1.38 * rad]);
  }
  pts.push([-0.11, 1.75]);
  return pts;
}
const birches = C.birch.map((color, i) => {
  const points = birchShape(310 + i);
  const paint = (P) => {
    P.fill(color);
    P.marks('leaf', { color: P2.shade(color, 0.42), alpha: 0.72, size: 0.14, density: 0.9 });
    P.marks('dot', { color: '#f1e6c2', alpha: 0.35, size: 0.05, density: 0.5 });
    P.layer((g) => P2.draw2.rect(g, -0.13, 0, 0.26, 2.0), '#e4e0d0', { depth: 0.2 });
    for (let k = 0; k < 6; k++) {
      P.layer((g) => P2.draw2.rect(g, -0.13 + (k % 2) * 0.06, 0.20 + k * 0.30, 0.11, 0.045), '#3a3832');
    }
  };
  return { points, materials: H.printed(points, paint) };
});

const groves = [[-22, -20, 'fir'], [-14, -10, 'fir'], [-8, -21, 'fir'], [0, -16, 'fir'], [10, -14, 'fir'],
  [18, -18, 'fir'], [24, -8, 'fir'], [28, -25, 'fir'], [-18, 11, 'fir'], [-8, 15, 'fir'], [4, 10, 'fir'],
  [14, 6, 'fir'], [22, 12, 'fir'], [-4, -29, 'fir'], [8, -33, 'fir'], [20, -35, 'fir'], [-12, 25, 'fir'],
  [10, 24, 'fir'], [24, 24, 'fir'], [-18, 2.5, 'birch'], [-9, 4, 'birch'], [16, -4, 'birch'],
  [20, 4, 'birch'], [-2, 18, 'birch'], [12, 16, 'birch'], [26, 18, 'birch'], [-22, 17, 'birch']];
for (const [gx, gz, kind] of groves) {
  const count = kind === 'birch' ? 3 : 6;
  for (let i = 0; i < count; i++) {
    const x = gx + (rand() - 0.5) * (kind === 'birch' ? 7 : 9), z = gz + (rand() - 0.5) * (kind === 'birch' ? 5 : 8);
    if (pathDistance(x, z, plan) < 3.4 || pathDistance(x, z, riverPlan) < 3.2) continue;
    if (kind === 'birch') {
      const tree = birches[i % birches.length];
      H.popup(tree.points, null, { x, z, cross: true, materials: tree.materials, scale: 0.62 + rand() * 0.38, sway: 0.24 });
    } else {
      const tree = firs[(i + Math.floor(rand() * 3)) % firs.length];
      H.popup(tree.points, null, { x, z, cross: true, materials: tree.materials, scale: 0.66 + rand() * 0.58, sway: 0.26 });
    }
  }
}
// 湿石与苔丘补空
for (let i = 0; i < 64; i++) {
  const [gx, gz] = groves[i % groves.length];
  const x = gx + (rand() - 0.5) * 14, z = gz + (rand() - 0.5) * 12;
  if (pathDistance(x, z, plan) < 1.8 || pathDistance(x, z, riverPlan) < 3.0) continue;
  const rock = i % 3 === 0, w = 1.5 + rand() * 1.5, h = 0.62 + rand() * 0.86;
  const outline = P2.shape.mound(rand, { w, h, lobes: rock ? 4 : 6, depth: 0.27 });
  H.popup(outline, printStone(rock ? C.rock : C.moss), { x, z, res: 0.58, effects: 0, sway: rock ? 0 : 0.30 });
}

// ── 对标 harbour-dusk.jpg 丰富度：暖灯原木站房群 + 铁路小镇 + 站台雨棚 + 发光路灯 ──
const warmCabin = (wallCol, litSeed = 0) => (P) => {
  P.fill(wallCol);
  const { x0, w, h } = P.box;
  for (let row = 0; row < 6; row++) {
    P.layer((g) => P2.draw2.rect(g, x0, 0.10 + row * (h * 0.14), w, h * 0.13),
      row % 2 ? P2.shade(wallCol, 0.08) : P2.shade(wallCol, -0.05), { depth: 0.24, rim: 0.08 });
  }
  const cols = Math.max(2, Math.floor(w / 1.35));
  for (let i = 0; i < cols; i++) {
    const wx = x0 + (i + 0.5) * w / cols - 0.32;
    const isLit = ((i + litSeed) % 3) !== 2;
    P.layer((g) => P2.draw2.rect(g, wx - 0.06, h * 0.36, 0.76, 0.86), C.cream, { depth: 0.55 });
    P.layer((g) => P2.draw2.rect(g, wx + 0.04, h * 0.42, 0.56, 0.70), isLit ? '#ffd46e' : '#3a4a44', { depth: 0.22 });
    if (isLit) P.layer((g) => P2.draw2.rect(g, wx + 0.10, h * 0.46, 0.44, 0.58), '#fff1bf', { depth: 0.14 });
  }
};
const villageSpecs = [
  [-15.0,  1.0, 6.6, 3.6, 2.8, 1.15, -0.27, '#72503a', '#4d6654', 0],
  [-21.4,  3.4, 3.9, 2.8, 2.6, 1.05, -0.34, '#8b5e40', '#6d4536', 1],
  [-10.2,  4.6, 4.2, 2.8, 2.7, 1.10, -0.22, '#6c5a46', '#46585e', 2],
  [ 14.2, -9.8, 4.8, 3.0, 2.9, 1.15, -0.26, '#84563c', '#526856', 0],
  [ 19.6,-12.2, 4.4, 2.8, 3.1, 1.20, -0.22, '#9a6e4a', '#744034', 1],
  [ 10.6, -5.8, 3.8, 2.6, 2.5, 1.00, -0.30, '#6a4d3b', '#475c58', 2],
  [-18.8, -5.6, 4.6, 2.9, 2.6, 1.05, -0.24, '#7d5b42', '#4c6154', 1],
];
for (const [x, z, w, d, wallH, roofH, yaw, wCol, rCol, seed] of villageSpecs) {
  const station = boxFold({ w, d, wallH, roofH, paper: H.paper,
    paints: { front: warmCabin(wCol, seed), gable: printStone(P2.shade(wCol, -0.08)), roof: printStone(rCol) } });
  H.popup(null, null, { x, z, yaw, node: station, height: wallH + roofH, level: true });
}
// 站台暖黄路灯排
const uralLampMat = new THREE.MeshBasicMaterial({ color: '#ffe58c' });
for (const [x, z] of [[-13.2, -1.6], [-8.8, -0.2], [8.4, -5.2], [13.5, -7.2], [18.2, -9.6]]) {
  const post = dress.prop(x, z, 0);
  board(post, 0.12, 2.3, 0.12, '#3a3430', 0, 1.15, 0);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), uralLampMat);
  bulb.position.y = 2.42; post.add(bulb);
  board(post, 0.50, 0.08, 0.50, '#3a3430', 0, 2.66, 0);
}
// 站房烟囱冒出的薄烟
const puffShape = P2.shape.mound(P2.rng(71), { w: 1.25, h: 1.1, lobes: 6, depth: 0.32 });
const chimneySmoke = Array.from({ length: 4 }, (_, i) => {
  const puff = parts.card(puffShape, (P) => {
    P.fill(['#d9e0da', '#c9d3cc', '#bcc8c2', '#aebcb6'][i]);
    P.marks('dot', { color: '#7e8f88', alpha: 0.22, size: 0.07 });
  }, 92 + i);
  puff.castShadow = false;
  return puff;
});
// 木架水塔
const tower = dress.prop(-25.4, 1.1, 0.28);
for (const [dx, dz] of [[-0.62, -0.62], [0.62, -0.62], [-0.62, 0.62], [0.62, 0.62]]) {
  board(tower, 0.16, 3.0, 0.16, C.deck, dx, 1.5, dz);
}
board(tower, 1.75, 0.13, 1.75, C.ochre, 0, 3.0, 0);
const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 1.15, 12), parts.stock('#7a5c43'));
tank.position.set(0, 3.62, 0); tank.castShadow = tank.receiveShadow = true; tower.add(tank);
const tankRoof = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.62, 12), parts.stock('#556b56'));
tankRoof.position.set(0, 4.50, 0); tankRoof.castShadow = true; tower.add(tankRoof);
board(tower, 0.72, 0.09, 0.09, C.deck, 0.86, 3.15, 0.28).rotation.z = -0.35;
// 煤堆与臂板信号机
H.popup(P2.shape.mound(P2.rng(52), { w: 2.6, h: 1.15, lobes: 5, depth: 0.24 }), (P) => {
  P.fill('#3b413f');
  P.marks('dot', { color: '#161c1b', alpha: 0.5, density: 0.9, size: 0.08 });
}, { x: -18.9, z: 0.1, res: 0.7 });
for (const [x, z, yaw] of [[-9.4, 2.3, 0.35], [14.6, -9.6, -0.4]]) {
  const post = dress.prop(x, z, yaw);
  board(post, 0.13, 4.3, 0.13, '#4a4038', 0, 2.15, 0);
  board(post, 0.10, 0.34, 0.56, C.rust, 0.28, 3.72, 0);
  board(post, 0.09, 0.20, 0.30, C.cream, 0.24, 3.18, 0);
}
// 原木堆
for (const [x, z, yaw, len] of [[-24.0, 3.9, 1.16, 2.6], [-22.6, 4.9, 1.06, 2.2], [21.9, -12.6, -1.1, 2.5]]) {
  dress.timber(x, z, yaw, len);
}
// 河边木排与钓鱼人
const raft = dress.prop(-9.6, 20.5, 0.32, 0.06);
for (let i = 0; i < 5; i++) board(raft, 0.42, 0.13, 2.6, i % 2 ? C.deck : '#8a6a4c', (i - 2) * 0.46, 0.10, 0);
board(raft, 1.0, 0.30, 0.42, C.moss, 0.15, 0.32, -0.5);
dress.person(-8.7, 16.2, '#384b52', -0.6, 0.78);
dress.person(-17.4, 3.9, C.rust, 0.35, 0.80);
dress.person(16.4, -11.5, C.coach[0], 0.12, 0.82);
dress.fence([[-25.2, 5.6], [-23.6, 5.4], [-22.0, 5.0], [-20.2, 4.7]], 0.76);
dress.fence([[17.8, -10.8], [20.0, -11.2], [22.2, -11.6], [24.0, -11.9]], 0.64);
// 桥墩与河心石
for (const t of [bridgeAt - 0.058, bridgeAt + 0.057]) {
  const p = curve.getPointAt(t), direction = curve.getTangentAt(t);
  const footing = dress.prop(p.x, p.z, Math.atan2(direction.x, direction.z));
  board(footing, 2.24, 0.30, 0.66, C.rock, 0, 0.15, 0);
  board(footing, 2.10, 0.10, 0.60, C.stone, 0, 0.34, 0);
}
for (const [x, z, yaw, scale] of [[-6.4, 12.8, 0.3, 1.0], [-5.2, 15.4, -0.2, 1.15], [3.4, 30.2, 0.5, 1.3],
  [7.6, 38.6, -0.4, 1.1], [2.2, 24.4, 0.2, 0.9], [-12.2, 11.0, 0.7, 0.95], [9.8, 41.4, -0.3, 1.25]]) {
  if (pathDistance(x, z, riverPlan) < 2.4) continue;
  const rock = P2.shape.mound(P2.rng(400 + Math.round(x)), { w: 2.3, h: 1.25, lobes: 5, depth: 0.32 });
  H.popup(rock, printStone(C.rock), { x, z, yaw, scale, res: 0.58 });
}
dress.flock({ x: -26, y: 8.2, z: -16, dx: 3.4, dz: 0.4, count: 5, scale: 0.46 });

const railway = createRailway(H, curve, C, parts, { bridgeAt });
// 桥头工班。避开桥跨和列车限界。
for (const [u, side, coat] of [[0.33, 1, '#bb652d'], [0.36, 1, '#30485c'],
  [0.39, -1, '#b35b2b'], [0.61, 1, '#925029'], [0.64, -1, '#30485c']]) {
  const p = curve.getPointAt(u), v = curve.getTangentAt(u);
  dress.person(p.x + side * v.z * 1.9, p.z - side * v.x * 1.9, coat, -0.24, 0.91);
}
const fogBanks = Array.from({ length: 5 }, (_, i) => {
  const shape = P2.shape.cloud(P2.rng(180 + i), { w: 9 + i * 1.6, h: 2.4 + (i % 2) * 0.7 });
  const mist = parts.card(shape, (P) => {
    P.fill(i % 2 ? '#dde5df' : '#e6ece6');
    P.marks('wave', { color: '#c3cfc8', alpha: 0.28, size: 0.05, density: 0.45 });
  }, 200 + i);
  mist.castShadow = false;
  mist.receiveShadow = false;
  return { mist, x0: [-30, 6, 28, -12, 16][i], z0: [-26, -6, 16, 36, 50][i], speed: 0.5 + i * 0.12 };
});

H.onStep((time) => {
  const u = THREE.MathUtils.clamp(time / 7.9, 0, 1);
  // 紧扣旁白「1891年第一根枕木落下，贴南边一路向东推进」：枕木与钢轨从近端逐根向前铺展，1891蒸汽工程列车紧随新轨稳步推进！
  railway.layTrack(0.08 + 0.92 * smooth(0.0, 0.72, u));
  railway.pose(0.05 + 0.85 * smooth(0.06, 0.96, u), time * 1.45);
  for (const puff of chimneySmoke) {
    const i = chimneySmoke.indexOf(puff);
    const f = (time * 0.30 + i / chimneySmoke.length) % 1;
    puff.position.set(-14.4 - f * 2.6 - i * 0.1, 4.35 + f * 3.2, 0.4 - f * 1.3);
    puff.rotation.y = 0.1 + f * 0.5;
    puff.scale.setScalar(Math.sin(Math.PI * f) * (0.45 + f * 0.65));
  }
  for (const { mist, x0, z0, speed } of fogBanks) {
    mist.position.set(x0 + Math.sin(time * speed * 0.4) * 3.2 + time * speed * 0.6, 1.2, z0);
    mist.rotation.y = 0.04 * Math.sin(time * 0.5);
    mist.scale.set(1, 0.85 + 0.12 * Math.sin(time * 0.7 + x0), 1);
  }
  raft.position.z = 20.5 + Math.sin(time * 0.8) * 1.2 + u * 5.0;
  raft.position.x = -9.6 + u * 2.4;
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((t, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const u = THREE.MathUtils.clamp(t / 7.9, 0, 1);
  const dive = smooth(0.0, 0.24, u) * (1 - smooth(0.80, 1.0, u));
  // 英雄低机位：从 2D 的 64° 一路顺滑压低到 30°，dist 推近到 54，紧贴桁架桥与行进列车环绕！
  const yaw = THREE.MathUtils.degToRad(-24 * smooth(0.04, 0.90, u) * (1 - 0.55 * smooth(0.82, 1.0, u)));
  const down = THREE.MathUtils.degToRad(64 - 34 * dive);
  const dist0 = matchDistance(frame, 9.85, 55.17, 255);
  const dist = dist0 + (54 - dist0) * dive;
  const engine = railway.engine.position;
  target.set(
    THREE.MathUtils.lerp(0, engine.x * 0.52, dive),
    1.5 * dive,
    THREE.MathUtils.lerp(0, engine.z * 0.52, dive),
  );
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * dist,
    target.y + Math.sin(down) * dist, target.z + Math.cos(yaw) * Math.cos(down) * dist);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowTarget);
  }
  setFocus(engine.x, 1.4, engine.z);
});
startBuiltPanorama(H, 7.9, ground, project);
