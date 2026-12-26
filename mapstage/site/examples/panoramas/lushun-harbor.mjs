import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, loadRailwayStory, matchDistance, projectRailway, smooth,
  startBuiltPanorama } from './railway-paper.mjs';

// ── 身份卡（对标 harbour-dusk.jpg 丰富度 + 1904 旅顺港真实物理炮战）───────────────
// 主题年代：1904 年 2 月日俄战争 · 旅顺口（亚瑟港）暮色军港与要塞炮战
// 地点地貌：高差明显的石砌海堤码头 + 拱形船坞栈桥 + 阶梯状港城天际线 + 环抱湾口的紫黛山脊炮台
// 丰富度：连排红砖库房/俄式暖窗建筑群、港务钟楼、红白条纹灯塔、铁架吊车、路灯排、沿港军列、货箱与官兵
// 真实物理：低英雄机位俯冲环绕（pitch 64°→31° / dist→54）、铁甲舰劈波斩浪长距离航行+动态V形尾流+随浪摇摆、
//          真实抛物线重力弹道火炮对射、落水冲天水柱、舰体中弹爆炸火球+持续顺风黑烟柱、探照灯海面扫射
// ─────────────────────────────────────────────────────────────────────────────
const data = await loadRailwayStory();
const C = {
  ground: '#9c8a92', light: '#fae1be', ink: '#221a28', rust: '#a64432',
  stone: '#b8aa95', rock: '#665b6e', rail: '#4a3838', river: '#263c63',
  deck: '#7c5b48', ochre: '#d79b54', cream: '#f3e5ce', moss: '#565955',
  ridge: ['#433a59', '#564b6a', '#6f617f', '#8e7d96'],
  brick: '#a34736', slate: '#445258', lamp: '#ffd46e', iron: '#283648',
  pine: ['#38354b', '#443f58', '#333045', '#4c465c'],
  coach: ['#495858', '#8c5a3e', '#5a4d44'],
};
const bounds = { x0: -88, x1: 88, z0: -94, z1: 94 };
const H = createHarness({
  bounds, ground: C.ground, stock: '#eae0d8', autoOpen: false,
  view: { target: [3, 1.8, -6], dist: 58, pitch: 31, yaw: -22, fov: 30, closer: 1.04 },
  focus: [3, 2.0, -5],
  light: { key: '#ffd29e', keyIntensity: 3.1, keyDir: [0.76, 0.42, 0.50], fill: '#8894d8',
    fillIntensity: 1.85, fillDir: [-0.52, 0.48, 1.0], sky: '#de9a88', ground: '#423754',
    skyIntensity: 0.62, leak: '#2e1c38', mapSize: 2048, shadowExtent: 64 },
  lens: { haze: '#c9939b', hazeStart: 28, hazeEnd: 92, hazeAmount: 0.24, focusBand: 0.36, ramp: 0.30,
    maxBlur: 12, nearGain: 0.9, tint: [1.01, 0.99, 1.02], saturation: 1.06, greenDesat: 0.16,
    exposure: 0.94, contrast: 1.15, vignette: 0.10, vignetteColor: '#150d22' },
});
const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, card, printStone } = parts;
const project = projectRailway([121.26, 38.787], 660);
const waterColor = P2.mix(C.river, '#576298', 0.32);
const rand = P2.rng(1904);

const shore = [
  [121.190, 38.705], [121.201, 38.731], [121.215, 38.753], [121.228, 38.766],
  [121.246, 38.786], [121.262, 38.791], [121.282, 38.796], [121.303, 38.796],
  [121.322, 38.820], [121.40, 38.854],
].map(project);
const shoreline = [[bounds.x0 - 4, bounds.z1 + 4], ...shore, [bounds.x1 + 4, shore.at(-1)[1]]];
const bay = [...shoreline, [bounds.x1 + 4, bounds.z1 + 8], [bounds.x0 - 4, bounds.z1 + 8]];

// ── 纸面底图：暮色港湾、石板码头街道、水面波光与暖灯倒影 ───────────────────────
const ground = H.printGround(({ g, X, Z, ppu, rnd, washes, water, line, torn, bandOf }) => {
  washes(['#7a6d82', '#8e7f8a', '#ae9796', '#cbb09e']);
  for (const [x, z, r] of [[-28, -24, 22], [26, -27, 21], [-26, 18, 14], [44, -8, 17]]) {
    for (let k = 0; k < 4; k++) {
      const contour = Array.from({ length: 45 }, (_, i) => {
        const a = i / 44 * Math.PI * 2;
        const f = r - k * 2.3 + Math.sin(a * 3.1 + 1) * 1.9;
        return [x + Math.cos(a) * f, z + Math.sin(a) * f * (0.59 + k * 0.035)];
      });
      line(contour, 0.09, 'rgba(58, 46, 60, .30)');
    }
  }
  const inside = water(bay, { colors: [waterColor, P2.shade(waterColor, -0.22)], rim: null,
    markColor: 'rgba(244, 198, 146, .42)', density: 0.72, flow: 0.06 });
  line(shoreline, 0.55, '#c7a98f');
  line(shoreline, 0.16, P2.rgba(C.light, 0.90));
  // 夕阳 + 港城暖灯在海面拉出的多层金色水波反光
  for (let i = 0; i < 42; i++) {
    const z = -6 + i * 1.15, w = 1.4 + rnd() * 3.2, x = -12 + rnd() * 44;
    if (!inside(x, z)) continue;
    g.strokeStyle = P2.rgba(i % 2 ? '#ffd285' : '#ffebb4', 0.28 + rnd() * 0.28);
    g.lineWidth = ppu * (0.09 + rnd() * 0.08);
    g.beginPath(); g.moveTo(X(x - w), Z(z)); g.quadraticCurveTo(X(x), Z(z - 0.22), X(x + w), Z(z)); g.stroke();
  }
  // 宽阔石板港前大道 + 支巷
  const quayRoad = [[-28, -11.5], [-18, -14.2], [-8, -14.0], [2, -10.5], [10, -7.8], [18, -9.2], [27, -12.6], [34, -15.5]];
  const streets = [quayRoad, [[-17, -28], [-14, -22], [-11, -16], [-8, -14.0]],
    [[2, -29], [4, -22], [6, -15], [10, -7.8]],
    [[22, -25], [20, -18], [18, -13], [18, -9.2]]];
  for (const street of streets) {
    torn(bandOf(street, 1.35), '#bda08a', 'rgba(248, 222, 186, .55)');
    line(street, 0.11, 'rgba(66, 50, 58, .42)');
  }
  // 码头石砖铺装纹理
  for (const [gx, gz] of [[-18, -16], [-6, -14], [4, -12], [14, -10], [23, -13]]) {
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 6; col++) {
        const x = gx + col * .85, z = gz + row * .56;
        if (inside(x, z)) continue;
        g.fillStyle = (row + col) % 2 ? 'rgba(104, 82, 82, .30)' : 'rgba(232, 204, 170, .52)';
        g.fillRect(X(x), Z(z), ppu * .74, ppu * .38);
      }
    }
  }
});

// ── 立体石砌海堤（模拟 harbour-dusk.jpg 的垂直海堤落差、石栏、系船柱与救生圈）─────
const seawallPts = [
  [-18.5, -9.6], [-12.0, -9.0], [-5.2, -7.2], [1.6, -5.6],
  [8.6, -4.6], [15.8, -5.6], [23.2, -8.2], [30.4, -10.8],
];
const seawall = new THREE.Group();
H.scene.add(seawall);
for (let i = 0; i < seawallPts.length - 1; i++) {
  const [x0, z0] = seawallPts[i], [x1, z1] = seawallPts[i + 1];
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const seg = new THREE.Group();
  seg.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  seg.rotation.y = -Math.atan2(dz, dx);
  seawall.add(seg);
  // 石砌海堤墙体 + 顶面石板压顶
  board(seg, len + 0.3, 1.35, 2.2, '#8d7f74', 0, 0.68, -1.0);
  board(seg, len + 0.4, 0.24, 2.55, '#c2b29a', 0, 1.42, -0.95);
  // 立面印刷砌石缝与救生圈
  const wallFace = card(P2.shape.rect(len + 0.2, 1.32), (P) => {
    P.fill('#9a8c7e');
    P.marks('brick', { color: C.ink, alpha: 0.36, size: 0.14 });
    P.layer((g) => P2.draw2.rect(g, P.box.x0, 0.0, P.box.w, 0.28), '#4d4854', { depth: 0.25 });
  }, 210 + i);
  wallFace.position.set(0, 0.04, 0.14);
  seg.add(wallFace);
  // 系船柱
  for (const bx of [-len * 0.32, 0, len * 0.32]) {
    board(seg, 0.28, 0.44, 0.28, '#463a3e', bx, 1.66, 0.05);
    board(seg, 0.36, 0.10, 0.36, '#625254', bx, 1.90, 0.05);
  }
}

// ── 暮紫层叠山脊背景（环抱海湾，压住地平线）──────────────────────────────────
const hills = [[-36, -28, 30, 14], [-14, -36, 30, 14.5], [7, -40, 26, 13], [26, -32, 26, 14],
  [44, -22, 28, 15], [-34, 12, 18, 10], [-29, 26, 18, 8.5], [38, -14, 18, 9]];
for (const [x, z, w, h] of hills) {
  const drift = (rand() - 0.5) * 0.18;
  const profile = [[-0.54, 0], [-0.44, 0.25], [-0.27, 0.48], [-0.18, 0.73], [drift, 1],
    [0.19, 0.88], [0.33, 0.58], [0.41, 0.38], [0.52, 0]];
  H.stack(x, z, C.ridge.slice(0, 3).map((color, i) => ({
    pts: profile.map(([px, py]) => [px * w * (1 - i * 0.14), py * h * (1 - i * 0.17)]),
    d: i * 1.24, dx: i * 0.52,
    paint: (P) => {
      P.fill(color);
      P.marks('hatch', { color: C.ink, alpha: 0.26, size: 0.09, density: 0.52, angle: 0.24 });
      P.layer((g) => {
        g.moveTo(-w * 0.36, 0.18); g.lineTo(-w * 0.16, h * 0.38);
        g.lineTo(w * 0.08, h * 0.56); g.lineTo(w * 0.27, h * 0.32); g.lineTo(w * 0.31, 0); g.closePath();
      }, P2.shade(color, -0.14), { depth: 0.34, rim: 0.15 });
    },
  })), { yaw: (rand() - 0.5) * 0.34, res: 0.66 });
}

// ── 对标 harbour-dusk.jpg：连排暖窗港城建筑群（红砖库房 + 俄式连排营房 + 阶梯后排）
const facadePaint = (wallColor, litSeed = 0) => (P) => {
  P.fill(wallColor);
  P.marks('brick', { color: C.ink, alpha: 0.30, size: 0.11 });
  const { x0, w, h } = P.box;
  // 底座石脚线
  P.layer((g) => P2.draw2.rect(g, x0, 0, w, 0.45), P2.shade(wallColor, -0.22), { depth: 0.28 });
  // 两层暖黄十字格窗（高对比度点亮暮色港口）
  const cols = Math.max(2, Math.floor(w / 1.15));
  for (let row = 0; row < 2; row++) {
    const wy = row === 0 ? h * 0.26 : h * 0.62;
    for (let i = 0; i < cols; i++) {
      const wx = x0 + (i + 0.5) * w / cols - 0.26;
      const isLit = ((i + row + litSeed) % 3) !== 2;
      P.layer((g) => P2.draw2.rect(g, wx - 0.06, wy - 0.06, 0.64, 0.78), '#2e2532', { depth: 0.32 });
      P.layer((g) => P2.draw2.rect(g, wx, wy, 0.52, 0.66), isLit ? C.lamp : '#453a4a', { depth: 0.22 });
      if (isLit) {
        P.layer((g) => P2.draw2.rect(g, wx + 0.06, wy + 0.06, 0.40, 0.54), '#fff0b8', { depth: 0.14 });
        // 窗棂十字
        P.layer((g) => P2.draw2.rect(g, wx + 0.24, wy, 0.05, 0.66), '#523b2c', { depth: 0.10 });
        P.layer((g) => P2.draw2.rect(g, wx, wy + 0.31, 0.52, 0.05), '#523b2c', { depth: 0.10 });
      }
    }
  }
};

// 前排紧贴海堤的高密度连续港城天际线（12 栋错落建筑，彻底告别空荡沙漠感！）
const skyline = [
  // [x, z, w, d, wallH, roofH, yaw, wallCol, roofCol, seed]
  [-16.2, -13.2, 4.4, 3.0, 3.4, 1.35, -0.14, '#a64a38', '#464d56', 1],
  [-11.6, -12.6, 3.8, 2.8, 4.1, 1.45, -0.16, '#cdb490', '#6d443c', 2],
  [ -7.6, -11.6, 4.0, 2.9, 3.6, 1.30, -0.22, '#627386', '#3d4552', 0],
  [ -3.4, -10.6, 3.9, 2.8, 4.3, 1.50, -0.22, '#c89b58', '#7d4036', 3],
  [  0.8,  -9.6, 4.2, 3.0, 3.8, 1.35, -0.18, '#a44838', '#44504e', 1],
  [  5.2,  -8.8, 3.8, 2.9, 4.5, 1.60, -0.12, '#d5c09e', '#4c5864', 2],
  [  9.4,  -8.6, 4.4, 3.1, 3.7, 1.40,  0.08, '#9e4434', '#464a52', 0],
  [ 14.0,  -9.2, 3.9, 2.8, 4.2, 1.45,  0.18, '#72827c', '#6e4238', 1],
  [ 18.2, -10.4, 4.2, 3.0, 3.6, 1.35,  0.26, '#c69a5c', '#434b56', 2],
  [ 22.4, -12.0, 4.0, 2.8, 3.9, 1.40,  0.30, '#a84a38', '#4a5552', 3],
  // 后排高地错落营房与官署
  [-13.5, -18.6, 5.0, 3.2, 3.5, 1.30, -0.12, '#b9a68e', '#4c5750', 1],
  [ -5.8, -17.2, 5.2, 3.2, 4.0, 1.45, -0.15, '#9f4736', '#454e56', 2],
  [  3.6, -15.4, 5.4, 3.3, 4.2, 1.50, -0.08, '#c8b698', '#525e56', 0],
  [ 12.6, -15.2, 4.8, 3.0, 3.8, 1.40,  0.14, '#7d6e7e', '#6b433b', 3],
];
for (const [x, z, w, d, wallH, roofH, yaw, wCol, rCol, seed] of skyline) {
  const bld = boxFold({ w, d, wallH, roofH, paper: H.paper,
    paints: { front: facadePaint(wCol, seed), gable: printStone(P2.shade(wCol, -0.08)), roof: printStone(rCol) } });
  H.popup(null, null, { x, z, yaw, node: bld, height: wallH + roofH, level: true });
}

// ── 地标 1：港务钟楼（位于海堤中段右侧，标志性剪影）────────────────────────────
const clockTower = new THREE.Group();
clockTower.position.set(26.4, 0, -13.2);
clockTower.rotation.y = 0.25;
H.scene.add(clockTower);
const towerBody = boxFold({ w: 3.1, d: 3.1, wallH: 6.4, roofH: 2.2, paper: H.paper,
  paints: {
    front: (P) => {
      P.fill('#d4c1a0');
      P.marks('brick', { color: C.ink, alpha: 0.28, size: 0.12 });
      const { h } = P.box;
      // 钟盘
      P.layer((g) => P2.draw2.ell(g, 0, h * 0.78, 0.85, 0.85), '#fff6e0', { depth: 0.24 });
      P.layer((g) => P2.draw2.rect(g, -0.04, h * 0.78, 0.08, 0.56), C.ink, { depth: 0.12 });
      P.layer((g) => P2.draw2.rect(g, 0, h * 0.78 - 0.04, 0.44, 0.08), C.ink, { depth: 0.12 });
      // 下层暖窗与拱门
      P.layer((g) => P2.draw2.rect(g, -0.34, h * 0.42, 0.68, 0.86), C.lamp, { depth: 0.22 });
      P.layer((g) => P2.draw2.rect(g, -0.46, 0.0, 0.92, 1.45), '#3c3034', { depth: 0.26 });
    },
    gable: printStone('#c4b090'),
    roof: printStone('#475264'),
  } });
clockTower.add(towerBody);
board(clockTower, 0.14, 1.3, 0.14, '#2a2430', 0, 9.1, 0);

// ── 地标 2：红白条纹旅顺港灯塔（岬角制高点 + 暖黄发光灯笼）─────────────────────
const lighthouse = new THREE.Group();
lighthouse.position.set(31.8, 0, -11.4);
H.scene.add(lighthouse);
for (let i = 0; i < 5; i++) {
  const col = i % 2 === 0 ? '#a83c2e' : '#f2e6cf';
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.05 - i * 0.11, 1.18 - i * 0.11, 1.35, 12), parts.stock(col));
  ring.position.y = 0.68 + i * 1.30; ring.castShadow = ring.receiveShadow = true; lighthouse.add(ring);
}
board(lighthouse, 1.85, 0.20, 1.85, '#3b3340', 0, 6.70, 0);
const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffe58c' });
const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 1.05, 12), lanternMat);
lantern.position.y = 7.30; lighthouse.add(lantern);
const cap = new THREE.Mesh(new THREE.ConeGeometry(1.05, 1.25, 12), parts.stock('#8f3428'));
cap.position.y = 8.42; cap.castShadow = true; lighthouse.add(cap);

// ── 山脊重炮要塞（东西两座石砌炮台 + 胸墙重炮）─────────────────────────────────
function bastion(px, pz, yaw, scale = 1) {
  const fort = new THREE.Group();
  fort.position.set(px, 0, pz);
  fort.rotation.y = yaw;
  fort.scale.setScalar(scale);
  H.scene.add(fort);
  board(fort, 9.4, 0.28, 4.4, C.stone, 0, 0.16, 0);
  for (const [x, z, w, d] of [[0, 1.9, 9.4, 0.44], [0, -1.85, 9.4, 0.44], [-4.5, 0, 0.42, 3.7], [4.5, 0, 0.42, 3.7]]) {
    board(fort, w, 1.45, d, C.rock, x, 0.85, z);
  }
  const face = card(P2.shape.rect(9.45, 1.45), printStone(C.stone), 402);
  face.position.set(0, 0.18, 2.15);
  fort.add(face);
  for (let i = 0; i < 14; i++) board(fort, 0.34, 0.34, 0.44, C.stone, -4.3 + 0.66 * i, 1.72, 1.9);
  for (const x of [-2.4, 0.2, 2.6]) {
    const barrel = board(fort, 0.30, 0.32, 2.2, '#2d2834', x, 1.92, 1.5);
    barrel.rotation.x = -0.22;
    board(fort, 0.54, 0.46, 0.62, '#25202b', x, 1.75, 0.55);
  }
  board(fort, 0.11, 3.1, 0.11, '#3c3038', 3.7, 2.7, -1.0);
  const flag = card([[0, 0], [1.25, 0.12], [1.20, 0.72], [0, 0.64]], (P) => P.fill(C.cream), 440);
  flag.position.set(3.7, 3.5, -1.0);
  fort.add(flag);
  return { fort, flag };
}
const fortA = bastion(18.0, -19.2, 0.18, 1.22);
const fortB = bastion(-22.8, -21.2, -0.26, 1.05);

// ── 沿港军用补给铁路 + 持续行进喷白烟的蒸汽军列！────────────────────────────────
const quayRailCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-25.0, 1.15, -10.8),
  new THREE.Vector3(-12.0, 1.15, -10.2),
  new THREE.Vector3(  0.5, 1.15,  -7.2),
  new THREE.Vector3( 11.0, 1.15,  -6.2),
  new THREE.Vector3( 22.5, 1.15,  -9.6),
]);
const quayTrain = createRailway(H, quayRailCurve, C, parts, { cars: 3 });
quayTrain.layTrack(1);

// ── 栈桥码头、铁架吊车、货箱与一排发光路灯 ─────────────────────────────────────
const docks = new THREE.Group();
H.scene.add(docks);
for (const [x, z, w, d] of [[-12.2, -5.2, 2.4, 7.2], [-2.2, -3.4, 2.1, 6.2], [11.4, -2.0, 2.3, 6.0]]) {
  for (let i = 0; i < Math.round(d / 0.52); i++) {
    board(docks, w, 0.14, 0.44, i % 3 ? '#7c5b4a' : '#654a3e', x, 0.56, z - d / 2 + (i + 0.5) * d / Math.round(d / 0.52));
  }
  for (const dx of [-w * 0.42, w * 0.42]) for (const dz of [-d * 0.40, 0, d * 0.40]) {
    board(docks, 0.22, 0.85, 0.22, '#4a3634', x + dx, 0.25, z + dz);
  }
}
for (const [x, z, yaw, reach] of [[-11.2, -6.4, -.25, 1], [10.4, -4.4, .45, -1]]) {
  const crane = new THREE.Group();
  crane.position.set(x, 1.48, z);
  crane.rotation.y = yaw;
  H.scene.add(crane);
  board(crane, .82, .18, .82, C.rock, 0, .09, 0);
  board(crane, .22, 3.6, .22, '#543c36', 0, 1.8, 0);
  board(crane, 2.8 * reach, .20, .20, '#543c36', .9 * reach, 3.55, 0);
  const brace = board(crane, .15, 1.65, .16, C.ochre, .72 * reach, 3.0, 0);
  brace.rotation.z = -.85 * reach;
  board(crane, .06, 1.45, .06, '#2b2228', 2.15 * reach, 2.75, 0);
  board(crane, .44, .46, .44, C.ochre, 2.15 * reach, 1.75, 0);
}
// 暖光街灯（发光球罩 + 地面光晕）
for (const [x, z] of [[-15.6, -9.4], [-9.2, -8.4], [-2.8, -6.8], [3.8, -5.6], [10.2, -5.0], [16.8, -6.2], [23.2, -8.6]]) {
  const post = new THREE.Group();
  post.position.set(x, 1.50, z);
  H.scene.add(post);
  board(post, 0.13, 2.4, 0.13, '#332934', 0, 1.20, 0);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), lanternMat);
  bulb.position.y = 2.52; post.add(bulb);
  board(post, 0.56, 0.09, 0.56, '#2e2430', 0, 2.78, 0);
}
// 暮色松树点缀坡地
const duskTrees = ['#39334a', '#443c54', '#342f44'].map((color, i) => {
  const pts = P2.shape.mound(P2.rng(880 + i), { w: 1.7 + i * 0.2, h: 3.8 + (i % 2) * 0.7, lobes: 6, depth: 0.16 });
  const materials = H.printed(pts, (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -0.11, 0, 0.22, 1.1), '#282232', { depth: 0.4 });
    P.marks('leaf', { color: P2.shade(color, 0.36), alpha: 0.72, size: 0.16, density: 0.8 });
  });
  return { pts, materials };
});
for (const [gx, gz] of [[-21, -14], [-24, -4], [-19, 8], [29, -18], [34, -14], [-8, -22], [11, -22]]) {
  for (let i = 0; i < 4; i++) {
    const x = gx + (rand() - 0.5) * 5.2, z = gz + (rand() - 0.5) * 4.0;
    const tree = duskTrees[i % duskTrees.length];
    H.popup(tree.pts, null, { x, z, cross: true, materials: tree.materials, scale: 0.72 + rand() * 0.45, sway: 0.12 });
  }
}

// ── 铁甲舰队：大幅加大尺寸与清晰侧影 + 动态 V 形白色尾流 + 真实航行速度！──────────
function vessel({ x, z, yaw, scale, ink, speed, hitAt }) {
  const boat = new THREE.Group();
  boat.position.set(x, 0, z);
  boat.rotation.y = yaw;
  boat.scale.setScalar(scale);
  H.scene.add(boat);
  const profile = [[-5.6, 0.06], [-5.9, 0.46], [-5.3, 1.15],
    [-4.1, 1.42], [4.0, 1.42], [6.1, 1.65], [5.1, 0.70], [3.9, 0.16], [-4.8, 0.05]];
  for (const side of [-1, 1]) {
    const hull = card(profile, (P) => {
      P.fill(ink);
      P.layer((g) => P2.draw2.rect(g, -5.6, 0.18, 11.6, 0.26), C.rust, { depth: 0.38 });
      P.layer((g) => P2.draw2.rect(g, -5.6, 1.06, 11.6, 0.12), C.cream, { depth: 0.23 });
      for (let i = 0; i < 7; i++) {
        P.layer((g) => P2.draw2.rect(g, -3.7 + i * 1.12, 0.72, 0.46, 0.20), C.lamp, { depth: 0.16 });
      }
      P.marks('rivet', { color: '#aabbc8', alpha: 0.58, size: 0.05, density: 0.55 });
    }, 128 + side);
    hull.position.set(side * 1.24, 0, 0);
    hull.rotation.y = -Math.PI / 2;
    boat.add(hull);
  }
  const deck = card([[-1.28, -5.0], [-0.72, -5.6], [0.72, -5.6], [1.28, -5.0],
    [1.28, 4.1], [0, 5.9], [-1.28, 4.1]], printStone('#3c4558'), 131);
  deck.rotation.x = Math.PI / 2;
  deck.position.y = 1.32;
  boat.add(deck);
  // 上层建筑 + 赭黄双烟囱 + 前后主炮塔
  board(boat, 1.85, 0.92, 4.0, '#e5decb', 0, 1.82, 0.22);
  board(boat, 1.35, 0.58, 0.9, '#efe9d8', 0, 2.34, 1.65);
  board(boat, 1.48, 0.12, 1.0, '#222834', 0, 2.66, 1.65);
  for (const sz of [0.30, -1.25]) {
    const stack = board(boat, 0.62, 1.75, 0.60, '#d2a75c', 0, 2.95, sz);
    stack.rotation.x = -0.10;
    board(boat, 0.66, 0.26, 0.64, '#1a212e', 0, 3.82, sz - 0.08);
  }
  for (const z of [-4.0, 3.9]) {
    board(boat, 0.10, 2.45, 0.10, '#27232e', 0, 2.45, z);
    board(boat, 0.85, 0.09, 0.09, '#27232e', 0, 3.18, z);
  }
  for (const z of [4.8, -4.7]) board(boat, 0.22, 0.22, 1.25, '#25212d', 0, 1.72, z);
  // 醒目动态 V 形白色航迹波纹（随航行呼吸伸缩！）
  const wakeMat = new THREE.MeshBasicMaterial({ color: '#e8e2ec', transparent: true, opacity: 0.72 });
  const wakeBars = [];
  const wake = new THREE.Group();
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 5.2 - i * 0.55), wakeMat);
    bar.position.set(side * (0.85 + i * 0.68), 0.05, -6.5 - i * 1.15);
    bar.rotation.y = -side * (0.14 + i * 0.08);
    wake.add(bar);
    wakeBars.push({ bar, i, side });
  }
  boat.add(wake);
  // 舰体中弹起火光晕（hitAt 后持续燃烧冒黑烟）
  const fireMat = new THREE.MeshBasicMaterial({ color: '#ff8a2b', transparent: true, opacity: 0 });
  const fireCore = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.2, 7), fireMat);
  fireCore.position.set(0, 2.8, 0.4);
  boat.add(fireCore);
  return { boat, x, z, yaw, scale, speed, hitAt, wakeBars, fireCore, fireMat };
}

const ships = [
  // 全部严格在开放深水航道内（z >= 7）平行/斜向高速机动，零撞堤、零互撞，符合真实海战航线！
  vessel({ x:  19.5, z:  7.2, yaw: -1.38, scale: 1.18, ink: '#1b2638', speed: 11.5, hitAt: 1.45 }),
  vessel({ x: -14.5, z: 13.2, yaw:  1.32, scale: 1.02, ink: '#212e42', speed: 12.0, hitAt: 2.65 }),
  vessel({ x:  24.5, z: 18.4, yaw: -1.48, scale: 0.90, ink: '#263448', speed: 14.5, hitAt: null }),
  vessel({ x: -20.5, z: 22.5, yaw:  1.42, scale: 0.84, ink: '#1d293c', speed: 15.0, hitAt: null }),
];

// ── 克制、精致的纸艺舰烟与中弹轻烟（绝不遮挡港口天际线！）────────────────────────
const smokeShape = P2.shape.mound(P2.rng(88), { w: 1.85, h: 1.55, lobes: 6, depth: 0.22 });
const stacks = ships.map((sh) => {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const puff = card(smokeShape, (P) => {
      P.fill(['#766f80', '#8d8594', '#a49aa6', '#bbb2ba'][i]);
      P.marks('dot', { color: '#4c4556', alpha: 0.22, density: 0.55, size: 0.065 });
    }, 560 + i);
    puff.castShadow = false;
    H.scene.add(puff);
    out.push(puff);
  }
  return { sh, puffs: out };
});

// ── 真实抛物线炮弹弹道 + 纸艺水花浪柱 + 纸艺炮口火光（统一纸雕美学，零塑料球！）──
const shellGeo = new THREE.SphereGeometry(0.22, 8, 8);
const shellMat = new THREE.MeshBasicMaterial({ color: '#ffe89c' });
const trailGeo = new THREE.SphereGeometry(0.14, 6, 6);
const trailMat = new THREE.MeshBasicMaterial({ color: '#f28c38', transparent: true, opacity: 0.72 });
const flashShape = [[-0.45, 0], [-1.05, 0.56], [-0.48, 0.62], [-0.70, 1.48],
  [-0.10, 1.08], [0.16, 1.95], [0.48, 1.02], [1.14, 1.20], [0.72, 0.48], [1.24, 0.36], [0.40, 0]];
const sprayShape = [[-0.62, 0], [-0.95, 0.75], [-0.42, 1.25], [-0.65, 2.35],
  [-0.16, 2.05], [0.06, 3.45], [0.28, 2.15], [0.70, 2.45], [0.46, 1.20], [0.96, 0.70], [0.58, 0]];

// 8 轮交错炮火（炮台↔敌舰、敌舰→海面水柱，遵循真实抛物线重力弹道）
const salvos = [
  { from: [18.0, 2.4, -17.5], to: [ 6.5, 0.1, 11.5], at: 0.18, flight: 0.65, sea: true  },
  { from: [20.0, 2.0,  18.0], to: [13.5, 1.6,  8.5], at: 0.82, flight: 0.60, sea: false },
  { from: [-22.5, 2.4, -19.5], to: [-4.5, 0.1, 16.5], at: 1.25, flight: 0.68, sea: true  },
  { from: [ 2.5, 2.0,  21.0], to: [12.0, 2.0, -9.5], at: 1.72, flight: 0.65, sea: false },
  { from: [18.0, 2.4, -17.5], to: [15.5, 0.1, 14.5], at: 2.18, flight: 0.60, sea: true  },
  { from: [14.5, 2.0,  18.5], to: [-6.5, 1.6, 14.5], at: 2.58, flight: 0.62, sea: false },
  { from: [-22.5, 2.4, -19.5], to: [ 3.0, 0.1, 11.0], at: 3.05, flight: 0.65, sea: true  },
  { from: [-2.0, 2.0,  22.0], to: [17.2, 2.4, -17.8], at: 3.48, flight: 0.65, sea: false },
].map((sv, idx) => {
  const shell = new THREE.Mesh(shellGeo, shellMat);
  H.scene.add(shell);
  const trails = Array.from({ length: 5 }, () => {
    const dot = new THREE.Mesh(trailGeo, trailMat);
    H.scene.add(dot);
    return dot;
  });
  // 纯纸艺海面浪花柱 或 纯纸艺火光（风格 100% 统一！）
  const impact = new THREE.Group();
  impact.position.set(sv.to[0], sv.to[1], sv.to[2]);
  H.scene.add(impact);
  if (sv.sea) {
    const sp1 = card(sprayShape, (P) => {
      P.fill('#dce6f2');
      P.layer((g) => P2.draw2.ell(g, 0, 1.2, 0.42, 1.1), '#ffffff', { depth: 0.18 });
    }, 600 + idx);
    const sp2 = sp1.clone();
    sp2.rotation.y = Math.PI * 0.42;
    sp2.scale.set(0.85, 0.88, 0.85);
    impact.add(sp1, sp2);
  } else {
    const fl1 = card(flashShape, (P) => {
      P.fill('#df762c');
      P.layer((g) => P2.draw2.ell(g, 0.12, 0.56, 0.46, 0.78), '#fff0b0', { depth: 0.22 });
    }, 620 + idx);
    const fl2 = fl1.clone();
    fl2.rotation.y = Math.PI * 0.45;
    impact.add(fl1, fl2);
  }
  const plumes = Array.from({ length: 3 }, (_, j) => {
    const cloud = card(smokeShape, (P) => {
      P.fill(['#5c5464', '#79707e', '#988e9a'][j]);
      P.marks('dot', { color: '#393240', alpha: 0.28, density: 0.58, size: 0.07 });
    }, 710 + idx * 3 + j);
    cloud.castShadow = false;
    H.scene.add(cloud);
    return cloud;
  });
  return { ...sv, shell, trails, impact, plumes };
});

// ── 轻柔通透的海岸探照光束（极细、极柔，绝不出现生硬黄三角块！）─────────────────
const beamMat = new THREE.MeshBasicMaterial({
  color: '#fff4cc', transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide,
});
function makeSearchlight(x, y, z, baseYaw) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  H.scene.add(pivot);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 30, 16, 1, true), beamMat);
  cone.rotation.x = -Math.PI / 2 + 0.18;
  cone.position.set(0, -2.6, 15.0);
  pivot.add(cone);
  return { pivot, baseYaw };
}
const beamA = makeSearchlight(18.2, 3.2, -16.2, -0.25);
const beamB = makeSearchlight(31.8, 7.3, -11.4, -0.68);

// ── 逐帧物理驱动（每一秒都有清晰可辨、克制耐看的真实物理动态！）──────────────────
const DUR = 4.45;
H.onStep((time) => {
  const u = THREE.MathUtils.clamp(time / DUR, 0, 1);

  // 1. 沿港蒸汽军列持续行进
  quayTrain.pose(0.10 + 0.78 * u, time * 1.4);

  // 2. 铁甲舰在开放航道交战：前段高速突袭 → 中段接连中弹起火 → 末段「太平洋舰队全军覆没」中弹俄舰明显倾斜下沉！
  ships.forEach((sh, i) => {
    const hitU = sh.hitAt != null ? Math.min(1, sh.hitAt / DUR) : 2.0;
    // 中弹后逐渐失速，末段下沉倾斜
    const effU = sh.hitAt != null && u > hitU ? hitU + (u - hitU) * 0.25 : u;
    const travel = effU * sh.speed;
    const nx = sh.x + Math.sin(sh.yaw) * travel;
    const nz = sh.z + Math.cos(sh.yaw) * travel;
    const sink = sh.hitAt != null ? smooth(hitU + 0.08, 0.96, u) : 0;
    sh.boat.position.set(nx, Math.sin(time * 2.8 + i * 1.3) * 0.10 - sink * 0.82, nz);
    sh.boat.rotation.z = Math.sin(time * 2.3 + i) * 0.04 + sink * (i % 2 === 0 ? 0.34 : -0.32);
    sh.boat.rotation.x = Math.cos(time * 2.0 + i * 0.8) * 0.02 + sink * 0.14;
    sh.wakeBars.forEach(({ bar, i: wi }) => {
      bar.scale.z = (1 - sink * 0.75) * (0.85 + 0.24 * Math.sin(time * 5.0 - wi * 1.1 + i));
    });
    if (sh.hitAt != null && time >= sh.hitAt) {
      const f = Math.min(1, (time - sh.hitAt) / 0.35);
      sh.fireMat.opacity = f * (0.72 + 0.24 * Math.sin(time * 14 + i));
      sh.fireCore.scale.set(0.85 + sink * 0.35, 0.85 + 0.35 * Math.sin(time * 16 + i) + sink * 0.45, 0.85 + sink * 0.35);
    } else {
      sh.fireMat.opacity = 0;
    }
  });

  // 3. 精致克制的舰烟顺风轻升（永不挡画面！）
  stacks.forEach(({ sh, puffs }, si) => {
    const burning = sh.hitAt != null && time >= sh.hitAt;
    const bx = sh.boat.position.x, bz = sh.boat.position.z;
    puffs.forEach((puff, i) => {
      const f = (time * (burning ? 0.52 : 0.38) + i / puffs.length + si * 0.19) % 1;
      const gain = burning ? 1.05 : 0.68;
      puff.position.set(bx - f * 3.4 * sh.scale + Math.sin(f * 5 + si) * 0.25,
        3.5 * sh.scale + f * 4.4 * gain, bz - f * 1.6);
      puff.rotation.y = 0.2 + f * 0.6;
      puff.scale.setScalar(Math.sin(Math.PI * f) * (0.45 + f * 0.62) * sh.scale * gain);
    });
  });

  // 4. 真实重力抛物线炮弹弹道 + 落点纸艺水花/火光 + 轻硝烟
  for (const sv of salvos) {
    const p = (time - sv.at) / sv.flight;
    const inFlight = p >= 0 && p <= 1;
    sv.shell.visible = inFlight;
    const arcH = 10.5;
    if (inFlight) {
      const sx = THREE.MathUtils.lerp(sv.from[0], sv.to[0], p);
      const sz = THREE.MathUtils.lerp(sv.from[2], sv.to[2], p);
      const sy = THREE.MathUtils.lerp(sv.from[1], sv.to[1], p) + 4 * arcH * p * (1 - p);
      sv.shell.position.set(sx, sy, sz);
    }
    sv.trails.forEach((dot, ti) => {
      const tp = p - (ti + 1) * 0.045;
      dot.visible = inFlight && tp >= 0 && tp <= 1;
      if (!dot.visible) return;
      const tx = THREE.MathUtils.lerp(sv.from[0], sv.to[0], tp);
      const tz = THREE.MathUtils.lerp(sv.from[2], sv.to[2], tp);
      const ty = THREE.MathUtils.lerp(sv.from[1], sv.to[1], tp) + 4 * arcH * tp * (1 - tp);
      dot.position.set(tx, ty, tz);
      dot.scale.setScalar(Math.max(0.25, 1 - ti * 0.16));
    });
    const hitT = time - (sv.at + sv.flight);
    const impSpan = sv.sea ? 0.90 : 0.68;
    const ip = hitT / impSpan;
    sv.impact.visible = ip > 0 && ip < 1;
    if (sv.impact.visible) {
      const rise = Math.sin(ip * Math.PI);
      if (sv.sea) sv.impact.scale.set(0.68 + 0.35 * ip, Math.max(0.08, rise * 1.15), 0.68 + 0.35 * ip);
      else sv.impact.scale.setScalar(Math.max(0.1, rise * 1.18));
    }
    sv.plumes.forEach((cloud, j) => {
      const cp = (hitT - j * 0.14) / 1.55;
      cloud.visible = cp > 0 && cp < 1;
      if (!cloud.visible) return;
      cloud.position.set(sv.to[0] - cp * (2.0 + j * 0.55), 1.3 + cp * 4.5 + j * 0.4, sv.to[2] - cp * 1.0);
      cloud.rotation.y = 0.25 + j * 0.3;
      cloud.scale.setScalar(Math.sin(Math.PI * cp) * (0.58 + cp * 0.45));
    });
  }

  // 5. 探照灯扫射 + 要塞旗帜在「旅顺陷落」(u >= 0.62) 时降旗
  beamA.pivot.rotation.y = beamA.baseYaw + Math.sin(time * 1.45) * 0.52;
  beamB.pivot.rotation.y = beamB.baseYaw + Math.cos(time * 1.25 + 0.6) * 0.45;
  const fall = smooth(0.62, 0.84, u);
  fortA.flag.rotation.y = Math.sin(time * 3.4) * 0.28 * (1 - fall * 0.7);
  fortA.flag.position.y = 2.75 - fall * 1.35;
  fortB.flag.rotation.y = Math.sin(time * 3.1 + 1.1) * 0.26 * (1 - fall * 0.7);
  fortB.flag.position.y = 2.75 - fall * 1.15;
});

// ── 无卡顿英雄机位：一进场顺势压低到 pitch 30° / dist 56 贴港环绕，全程不刹停！────
const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const u = THREE.MathUtils.clamp(time / DUR, 0, 1);
  // 顺滑拱形深入曲线：进场快速压低到英雄视角并持续横移环绕，尾段顺势拉高交还给 2D
  const dive = smooth(0.0, 0.24, u) * (1 - smooth(0.80, 1.0, u));
  const down = THREE.MathUtils.degToRad(64 - 33 * dive); // 64° → 31° 低英雄视角！
  const orbit = -28 * smooth(0.04, 0.92, u) * (1 - 0.55 * smooth(0.82, 1.0, u));
  const yaw = THREE.MathUtils.degToRad(orbit);
  const dist0 = matchDistance(frame, 11.8, 38.787, 660);
  const distance = dist0 + (54 - dist0) * dive; // 一路扎进港口近景（dist 116 → 54）！
  target.set(
    THREE.MathUtils.lerp(0, 5.5, dive) + Math.sin(u * Math.PI) * 3.0,
    1.8 * dive,
    THREE.MathUtils.lerp(0, -4.5, dive),
  );
  camera.position.set(
    target.x + Math.sin(yaw) * Math.cos(down) * distance,
    target.y + Math.sin(down) * distance,
    target.z + Math.cos(yaw) * Math.cos(down) * distance,
  );
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowTarget);
  }
  setFocus(target.x, 1.8, target.z);
});
startBuiltPanorama(H, DUR, ground, project);
