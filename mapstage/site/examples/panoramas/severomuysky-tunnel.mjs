import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, matchDistance, projectRailway, smooth,
  startBuiltPanorama } from './railway-paper.mjs';

// ── 身份卡（紧扣旁白：15公里北穆亚隧道 · 地震断裂带 · 涌水/塌方/极寒 · 26年 → 2003贯通）──
// 主题年代：1977–2003，贝阿铁路（BAM）北穆亚雪山隧道工程
// 地点地貌：高耸锯齿花岗岩雪山垭口、红色地震断裂带裂隙、巨型混凝土石拱隧道口与山谷引道
// 季节天气：高寒雪峰（中段暴雪+冰蓝涌水+岩块塌方；2003贯通时雪收灯亮）
// 主色：花岗岩灰褐 #6a6664 · 积雪冰白 #eef5f9 · 断裂警示红 #d93b2b · 涌水冰蓝 #42a8dc · 列车朱红 #c92b22
// 三幕演进：0–35% 地震断裂带发光显现 → 35–74% 涌水瀑布+山体塌方滚石+极寒暴雪 → 74–100% 隧道灯亮、重载列车呼啸冲出贯通！
// ─────────────────────────────────────────────────────────────────────────────
const C = {
  ground: '#dde6ec', light: '#f6fafd', ink: '#1d252e', rust: '#c92b22',
  stone: '#9aa5ad', rock: '#5f6368', rail: '#3d4750', river: '#2f84b8',
  deck: '#786652', ochre: '#e0a638', cream: '#f7f4ec', moss: '#4b645c',
  coach: ['#2d566b', '#b82d24', '#4d616e'],
  ridge: ['#58626e', '#76828e', '#99a8b5', '#c5d4df'],
  fir: ['#1c3631', '#26463e', '#32594e'],
  cliff: ['#565250', '#6d6763', '#88827d', '#c5d2da'],
  snow: '#f2f7fb', ice: '#46b2e6', fault: '#e63a28',
};

const bounds = { x0: -86, x1: 88, z0: -96, z1: 96 };
const H = createHarness({
  bounds, ground: C.ground, stock: '#edf3f7', autoOpen: false,
  view: { target: [0, 3.0, 4.0], dist: 52, pitch: 28, yaw: 16, fov: 30, closer: 1.04 },
  focus: [0, 2.8, 4.0],
  light: {
    key: '#fff9ef', keyIntensity: 3.1, keyDir: [-0.65, 0.78, 0.52],
    fill: '#9ec8e8', fillIntensity: 1.15, fillDir: [0.6, 0.45, -0.8],
    sky: '#d9ecf8', ground: '#7c8b96', skyIntensity: 0.65, leak: '#283c4e',
    mapSize: 2048, shadowExtent: 58,
  },
  lens: {
    haze: '#d4e4f0', hazeStart: 36, hazeEnd: 102, hazeAmount: 0.20,
    focusBand: 0.36, ramp: 0.28, maxBlur: 9, nearGain: 0.9,
    tint: [0.99, 1.0, 1.02], saturation: 1.08, greenDesat: 0.10,
    exposure: 1.0, contrast: 1.14, vignette: 0.06, vignetteColor: '#152330',
  },
});

const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, card, printStone } = parts;
const rng = P2.rng(2003);
const project = projectRailway([113.55, 56.22], 255);

// 铁路从隧道深处 (z = -24) 穿出巨型山体隧道口 (z = -4) 沿雪谷引道一路驶向远景前景 (z = +36)
const railPts = [
  [0, -24], [0, -14], [0, -4], [0.2, 4], [1.2, 13], [3.2, 23], [6.0, 34], [9.5, 44],
];
const railCurve = new THREE.CatmullRomCurve3(railPts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
const railPlan = railCurve.getSpacedPoints(120).map(({ x, z }) => [x, z]);

const ground = H.printGround(({ g, X, Z, ppu, rnd, washes, line, torn }) => {
  washes(['#b9c7d1', '#cfdce4', '#e6eff5', '#f5f9fc']);
  // 雪山谷地等高线
  for (let i = 0; i < 8; i++) {
    const z0 = -30 + i * 9;
    const band = [[-70, z0 - 6], [-26, z0 + 2], [0, z0 + 5], [28, z0 + 1], [72, z0 - 7]];
    line(band, 0.11, i % 2 ? 'rgba(92, 108, 122, .30)' : 'rgba(255, 255, 255, .65)');
  }
  // 碎石路基 + 涌水排洪沟痕迹
  torn([[-10, -6], [-4, 16], [8, 38], [16, 36], [4, 14], [10, -6]], 'rgba(138, 146, 152, .42)', 'rgba(102, 110, 118, .28)');
  line(railPlan, 2.3, '#808b94');
  line(railPlan, 0.72, C.rust);
  g.strokeStyle = C.light;
  g.lineWidth = 0.14 * ppu;
  for (let i = 0; i < railPlan.length; i += 2) {
    const [px, pz] = railPlan[i], [qx, qz] = railPlan[Math.min(railPlan.length - 1, i + 1)];
    const tx = qx - px, tz = qz - pz, n = Math.hypot(tx, tz) || 1;
    g.beginPath();
    g.moveTo(X(px - tz / n * 0.78), Z(pz + tx / n * 0.78));
    g.lineTo(X(px + tz / n * 0.78), Z(pz - tx / n * 0.78));
    g.stroke();
  }
  // 工地压实雪地与砾石点
  for (let i = 0; i < 240; i++) {
    const x = -50 + rnd() * 100, z = -30 + rnd() * 80;
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.65)' : 'rgba(84,96,108,.22)';
    g.fillRect(X(x), Z(z), ppu * (0.14 + rnd() * 0.22), ppu * (0.10 + rnd() * 0.16));
  }
});

// ── 1. 高耸锯齿花岗岩雪山主峰（围合巨型隧道口）─────────────────────────────────
function makePeak(x, z, w, h, col, snowFrac, seed, yaw = 0) {
  const shape = [
    [-w * 0.52, 0], [-w * 0.40, h * 0.44], [-w * 0.22, h * 0.78],
    [-w * 0.05, h * 0.94], [w * 0.08, h], [w * 0.24, h * 0.76],
    [w * 0.40, h * 0.46], [w * 0.52, 0],
  ];
  const m = card(shape, (P) => {
    P.fill(col);
    // 顶部积雪层
    P.layer((g) => {
      g.beginPath();
      g.moveTo(-w * 0.28, h * (1 - snowFrac));
      g.lineTo(-w * 0.05, h * 0.95);
      g.lineTo(w * 0.08, h);
      g.lineTo(w * 0.28, h * (1 - snowFrac * 0.92));
      g.lineTo(w * 0.12, h * (1 - snowFrac * 0.65));
      g.lineTo(-w * 0.06, h * (1 - snowFrac * 0.78));
      g.closePath();
      g.fill();
    }, C.snow, { depth: 0.25 });
    P.marks('hatch', { color: '#394048', alpha: 0.28, density: 0.55, size: 0.08 });
  }, seed);
  m.position.set(x, 0, z);
  m.rotation.y = yaw;
  H.scene.add(m);
  return m;
}

// 主隧道背后的巍峨北穆亚山脉（前中远三层，留出正中 z=-4 的隧道洞口！）
makePeak(-18, -9,  26, 22, C.cliff[0], 0.48, 101,  0.14);
makePeak( 18, -9,  26, 23, C.cliff[1], 0.50, 102, -0.14);
makePeak(  0, -16, 36, 31, C.cliff[0], 0.54, 103,  0.02);
makePeak(-34, -18, 32, 26, C.ridge[0], 0.52, 104,  0.22);
makePeak( 34, -18, 32, 27, C.ridge[1], 0.50, 105, -0.22);
makePeak(-14, -30, 44, 36, C.ridge[2], 0.58, 106,  0.06);
makePeak( 18, -32, 46, 38, C.ridge[2], 0.60, 107, -0.08);
// 两侧山坡翼墙
makePeak(-22,  4,  18, 12, C.cliff[2], 0.40, 108,  0.38);
makePeak( 23,  5,  19, 13, C.cliff[2], 0.42, 109, -0.36);

// ── 2. 醒目「地震断裂带」发光裂隙（第一幕 0–38% 高亮脉动！）──────────────────
const faultMat = new THREE.MeshBasicMaterial({ color: '#ff3b24', transparent: true, opacity: 0.92, side: THREE.DoubleSide });
const faultGlowMat = new THREE.MeshBasicMaterial({ color: '#ffaa3b', transparent: true, opacity: 0.55, side: THREE.DoubleSide });
const faultLines = [];
function addFaultCrack(pts3d) {
  const grp = new THREE.Group();
  for (let i = 0; i < pts3d.length - 1; i++) {
    const a = new THREE.Vector3(...pts3d[i]);
    const b = new THREE.Vector3(...pts3d[i + 1]);
    const len = a.distanceTo(b);
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.42, len, 0.30), faultMat);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(1.05, len, 0.16), faultGlowMat);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    seg.position.copy(mid); seg.quaternion.copy(quat);
    glow.position.copy(mid); glow.quaternion.copy(quat);
    grp.add(glow, seg);
  }
  H.scene.add(grp);
  faultLines.push(grp);
}
// 三条纵贯雪峰的红色地震断裂裂纹（紧扣「穿过多条地震断裂带」）
addFaultCrack([[-11, 21, -8.2], [-8.5, 14.5, -7.2], [-10.5, 8.8, -6.4], [-6.8, 3.2, -5.2]]);
addFaultCrack([[  9.5, 22.5, -8.4], [ 6.8, 15.2, -7.2], [ 9.0, 9.2, -6.2], [ 6.2, 3.0, -5.0]]);
addFaultCrack([[ -1.2, 27.5, -14.5], [ 1.8, 20.0, -12.8], [-1.0, 13.0, -10.5], [ 1.2, 8.2, -7.0]]);

// ── 3. 巨型石拱混凝土「北穆亚隧道口」+ 工地龙门架 + 照明灯柱 + 营房 ───────────
const portal = new THREE.Group();
portal.position.set(0, 0, -4.2);
// 隧道外立面石砌挡墙（中间留半圆拱洞）
const portalFace = card([
  [-7.2, 0], [-7.2, 7.6], [-5.8, 8.5], [5.8, 8.5], [7.2, 7.6], [7.2, 0],
  [3.4, 0], [3.4, 3.4], [2.8, 5.1], [1.4, 6.1], [0, 6.4], [-1.4, 6.1], [-2.8, 5.1], [-3.4, 3.4], [-3.4, 0],
], (P) => {
  P.fill('#b8bec4');
  P.layer((g) => P2.draw2.rect(g, -7.2, 7.2, 14.4, 1.3), '#dde4ea', { depth: 0.25 });
  P.marks('brick', { color: '#6b747d', alpha: 0.42, density: 0.65, size: 0.14 });
}, 201);
portal.add(portalFace);
// 隧道顶檐与两侧厚石墩 + 深黑隧道洞腔
board(portal, 14.8, 0.9, 2.8, '#cfd7de', 0, 8.3, -1.0);
board(portal, 3.6, 7.8, 4.2, '#96a0a8', -5.4, 3.9, -1.8);
board(portal, 3.6, 7.8, 4.2, '#96a0a8',  5.4, 3.9, -1.8);
board(portal, 7.4, 6.6, 12.0, '#14181e', 0, 3.3, -6.5);
// 隧道口贯通信号灯（第三幕 2003 贯通时转为璀璨暖金绿灯！）
const beaconMat = new THREE.MeshBasicMaterial({ color: '#ff4838' });
const beaconL = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 10), beaconMat);
const beaconR = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 10), beaconMat);
beaconL.position.set(-4.3, 6.6, 0.4);
beaconR.position.set( 4.3, 6.6, 0.4);
portal.add(beaconL, beaconR);
H.scene.add(portal);

// 工地龙门吊架（跨在隧道口前方）
const gantry = new THREE.Group();
gantry.position.set(0, 0, 2.4);
for (const sx of [-5.2, 5.2]) board(gantry, 0.48, 7.2, 0.48, '#d98f2b', sx, 3.6, 0);
board(gantry, 11.4, 0.56, 0.62, '#e6a638', 0, 7.1, 0);
H.scene.add(gantry);

// 隧道施工营房与探照工灯（两侧）
function makeBarrack(x, z, yaw) {
  const b = boxFold({
    w: 5.4, d: 3.4, wallH: 2.3, roofH: 1.0, paper: H.paper,
    paints: {
      front: (P) => {
        P.fill('#c79c6b');
        for (const wx of [-1.6, 0, 1.6]) P.layer((g) => P2.draw2.rect(g, wx - 0.42, 0.85, 0.84, 0.72), '#ffe082', { depth: 0.25 });
      },
      gable: printStone('#b88c5c'),
      roof: printStone('#eef5fa'),
    },
  });
  b.position.set(x, 0, z);
  b.rotation.y = yaw;
  H.scene.add(b);
}
makeBarrack(-11.2, 6.5, 0.24);
makeBarrack( 11.5, 8.2, -0.22);
makeBarrack(-13.8, 15.0, 0.12);

// 雪松林带（簇状排在山脚，留出正中隧道与引道视野）
const firShape = [
  [-0.22, 0], [-0.22, 0.7], [-1.25, 0.7], [-0.62, 1.8], [-1.05, 1.8], [-0.46, 2.9],
  [-0.78, 2.9], [-0.28, 3.9], [0, 4.8], [0.28, 3.9], [0.78, 2.9], [0.46, 2.9],
  [1.05, 1.8], [0.62, 1.8], [1.25, 0.7], [0.22, 0.7], [0.22, 0],
];
for (let i = 0; i < 34; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  const x = side * (9.5 + rng() * 24);
  const z = -4 + rng() * 34;
  if (Math.abs(x - (side < 0 ? -11.2 : 11.5)) < 4.5 && Math.abs(z - 7.5) < 3.5) continue;
  const sc = 0.75 + rng() * 0.65;
  const tree = card(firShape, (P) => {
    P.fill(C.fir[i % 3]);
    P.layer((g) => P2.draw2.ell(g, 0, 3.7, 0.55, 0.55), C.snow, { depth: 0.18 });
  }, 300 + i);
  tree.position.set(x, 0, z);
  tree.scale.setScalar(sc);
  tree.rotation.y = (rng() - 0.5) * 0.7;
  H.scene.add(tree);
}

// ── 4. 第二幕动态灾害演进：「涌水 + 塌方滚石 + 极寒暴雪」───────────────────────
// 4a. 涌水冰蓝瀑布浪柱（从断裂带山崖与隧道口底部狂涌而出）
const waterShape = [[-0.9, 0], [-1.3, 1.4], [-0.7, 3.2], [-1.0, 5.2], [0, 6.4], [1.0, 5.2], [0.7, 3.2], [1.3, 1.4], [0.9, 0]];
const waterJets = Array.from({ length: 6 }, (_, i) => {
  const jet = card(waterShape, (P) => {
    P.fill(i % 2 ? '#3faae0' : '#7ad2f5');
    P.layer((g) => P2.draw2.ell(g, 0, 2.8, 0.42, 2.1), '#ffffff', { depth: 0.20 });
  }, 420 + i);
  jet.castShadow = false;
  jet.visible = false;
  H.scene.add(jet);
  return { jet, side: i % 2 === 0 ? -1 : 1, idx: i };
});

// 4b. 塌方巨岩滚石 + 烟尘（沿断裂崖壁滚落到隧道两侧）
const rockShape = P2.shape.ngon(7, 1.05);
const boulders = Array.from({ length: 9 }, (_, i) => {
  const b = card(rockShape, (P) => {
    P.fill(i % 2 ? '#595553' : '#736d68');
    P.marks('hatch', { color: '#2b2826', alpha: 0.4, density: 0.6, size: 0.1 });
  }, 450 + i);
  b.visible = false;
  H.scene.add(b);
  return { b, side: i % 2 === 0 ? -1 : 1, x0: (i % 2 === 0 ? -1 : 1) * (5.5 + (i % 4) * 2.2), phase: (i * 0.27) % 1 };
});

// 4c. 极寒暴雪粒子（密集斜掠大雪）
const flakeShape = P2.shape.ngon(6, 0.20);
const snowFlakes = Array.from({ length: 46 }, (_, i) => {
  const f = card(flakeShape, (P) => P.fill('#ffffff'), 500 + i);
  f.castShadow = false; f.receiveShadow = false;
  H.scene.add(f);
  return { f, x: -24 + (i * 4.3) % 48, y0: 2 + (i * 1.9) % 14, z: -6 + (i * 2.7) % 34, sp: 0.7 + (i % 5) * 0.18 };
});

// ── 5. 第三幕主角：2003 贯通重载朱红列车（从隧道口呼啸冲出！）──────────────────
const railway = createRailway(H, railCurve, C, parts, { cars: 3 });

const DUR = 10.0;
H.onStep((time) => {
  const u = THREE.MathUtils.clamp(time / DUR, 0, 1);

  // Act 1 (0.00–0.42): 地震断裂带红光脉动警示
  const faultPulse = (1 - smooth(0.68, 0.82, u)) * (0.55 + 0.45 * Math.abs(Math.sin(time * 5.2)));
  faultMat.opacity = Math.max(0.15, faultPulse);
  faultGlowMat.opacity = faultPulse * 0.62;

  // Act 2 (0.30–0.76): 涌水 + 塌方滚石 + 暴雪肆虐（紧扣「涌水、塌方、极寒轮番上阵，挖了26年」）
  const hazard = smooth(0.26, 0.36, u) * (1 - smooth(0.70, 0.80, u));
  for (const { jet, side, idx } of waterJets) {
    jet.visible = hazard > 0.03;
    if (!jet.visible) continue;
    const wave = 0.72 + 0.35 * Math.sin(time * 8.5 + idx * 1.4);
    jet.position.set(side * (3.6 + (idx % 3) * 1.8), 0.1, -3.4 + (idx % 3) * 1.6);
    jet.scale.set(0.75 + 0.25 * hazard, Math.max(0.08, hazard * wave * 1.25), 1);
  }
  for (const { b, side, x0, phase } of boulders) {
    b.visible = hazard > 0.04;
    if (!b.visible) continue;
    const f = (time * 0.55 + phase) % 1;
    b.position.set(x0 + side * f * 3.8, Math.max(0.55, 11.5 * (1 - f * f)), -6.5 + f * 12.0);
    b.rotation.z = f * 7.2 * side;
    b.scale.setScalar((0.65 + 0.45 * (1 - f * 0.3)) * hazard);
  }
  const blizzard = 0.35 + 1.35 * hazard;
  for (const { f, x, y0, z, sp } of snowFlakes) {
    const p = (time * sp * 0.48 * blizzard + y0 * 0.23) % 1;
    f.position.set(x - p * 8.5 * blizzard, y0 + 2.0 - p * 11.0, z);
    f.scale.setScalar(0.55 + 0.65 * hazard);
  }

  // Act 3 (0.72–1.00): 2003 全线贯通！信号灯转金绿，钢轨铺全，重载列车轰然冲出隧道口！
  const open2003 = smooth(0.70, 0.78, u);
  beaconMat.color.set(open2003 > 0.5 ? '#52e078' : '#ff4030');
  railway.layTrack(0.42 + 0.58 * smooth(0.52, 0.76, u));
  // 列车在 u < 0.68 时藏于深隧中，u = 0.68..0.98 呼啸冲出洞口驶过全景！
  const trainProg = u < 0.66 ? 0.02 : (0.08 + 0.86 * smooth(0.66, 0.98, u));
  railway.pose(trainProg, time * 1.6);
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const u = THREE.MathUtils.clamp(time / DUR, 0, 1);
  const dive = smooth(0.0, 0.22, u) * (1 - smooth(0.84, 1.0, u));
  // 英雄低机位贴近巨型隧道口与断裂带雪峰：pitch 64° → 27°、dist → 50，横移扫过山体再迎接列车冲出！
  const yaw = THREE.MathUtils.degToRad(24 - 46 * smooth(0.05, 0.92, u));
  const down = THREE.MathUtils.degToRad(64 - 37 * dive);
  const dist0 = matchDistance(frame, 9.86, 56.22, 255);
  const dist = dist0 + (50 - dist0) * dive;
  const trainFocus = smooth(0.72, 0.92, u);
  const eng = railway.engine.position;
  target.set(
    THREE.MathUtils.lerp(0, eng.x * 0.5, trainFocus),
    THREE.MathUtils.lerp(4.2 * dive, 2.0, trainFocus),
    THREE.MathUtils.lerp(2.0 * dive, eng.z * 0.55, trainFocus),
  );
  camera.position.set(
    target.x + Math.sin(yaw) * Math.cos(down) * dist,
    target.y + Math.sin(down) * dist,
    target.z + Math.cos(yaw) * Math.cos(down) * dist,
  );
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowTarget);
  }
  setFocus(target.x, Math.max(1.8, target.y), target.z);
});

startBuiltPanorama(H, DUR, ground, project);
