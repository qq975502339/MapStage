import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, loadRailwayStory, matchDistance, projectRailway, smooth,
  startBuiltPanorama } from './railway-paper.mjs';

// ── 身份卡（按旁白：1900 年代初西伯利亚铁路沿贝加尔湖南岸绝壁）────────────────────────────
// 主题年代：1900 年代初，西伯利亚铁路贝加尔湖南岸段（斯柳江卡绝壁）
// 地点地貌：贝加尔湖南岸，高耸层叠绝壁直压湖面，窄岸铁路、隧道口与砌石挡墙
// 季节天气：初冬雪后放晴，湖面墨蓝、岸沿浮冰，远山覆雪
// 时段光线：清冷午光，冷白主光、深蓝投影，全场无暖色
// 主色：墨蓝 #24485f · 雪白 #e9f0f3 · 岩褐 #7d6a5c · 松墨 #223a35 · 列车朱红 #a8322a
// 建筑材质：不设镇子，只留砌石信号小屋、石券隧道口、石砌挡墙、臂板信号机
// 标志与主角：朱红蒸汽列车贴崖穿隧道；破冰渡轮划开浮冰；漂流冰块与细雪
// 镜头运动：2D 对位（yaw 194°、64°）后横向滑过崖线（yaw 194°→172°），俯角降到 46° 推近到 100，焦点跟列车
// ─────────────────────────────────────────────────────────────────────────────
const data = await loadRailwayStory();
const paper = data.look.paperPalette;
const C = {
  ground: '#dbe3e8', light: '#f2f7fa', ink: '#18262f', rust: '#a8322a',
  stone: '#a9b7bd', rock: '#66777f', rail: '#3f4d55', river: '#1f4259',
  deck: '#6f6252', ochre: '#c79a4a', cream: '#f4f7f8', moss: '#5d6e6c',
  coach: ['#2f5a66', '#9c2f28', '#5d7078'],
  ridge: ['#4a6477', '#6a8496', '#95aebb', '#c2d2da'],
  fir: ['#1a302c', '#243c35', '#2d473e'],
  cliff: ['#5c554e', '#76675b', '#90806f', '#b9c6cb'],
  snow: '#e9f0f3', ice: '#cfe2ea',
};
const stock = '#e8eef2';
const bounds = { x0: -88, x1: 90, z0: -100, z1: 100 };
const H = createHarness({
  bounds, ground: C.ground, stock, autoOpen: false,
  view: { target: [0, 1.6, 0], dist: 56, pitch: 31, yaw: 174, fov: 30, closer: 1.04 },
  focus: [0, 1.8, 0],
  light: { key: '#f2f7ff', keyIntensity: 3.3, keyDir: [-0.74, 0.76, -0.42], fill: '#b4cde0',
    fillIntensity: 1.05, fillDir: [0.45, 0.5, -1.0], sky: '#dcedf7', ground: '#7f97a4',
    skyIntensity: 0.55, leak: '#2c4658', mapSize: 2048, shadowExtent: 60 },
  lens: { haze: '#cfe0ec', hazeStart: 32, hazeEnd: 98, hazeAmount: 0.22, focusBand: 0.34, ramp: 0.30,
    maxBlur: 11, nearGain: 0.9, tint: [0.985, 1.0, 1.03], saturation: 1.04, greenDesat: 0.16,
    exposure: 0.96, contrast: 1.16, vignette: 0.07, vignetteColor: '#14222e' },
});
const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, card, printStone } = parts;
const random = P2.rng(1904);
const project = projectRailway([103.925, 51.605], 255);
function routeCurve(id) {
  const points = data.routes.find((route) => route.id === id).coords.map(project);
  return new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
}
const railCurve = routeCurve('baikal-cliff-rail');
const ferryCurve = routeCurve('baikal-ferry-seg');
const railPlan = railCurve.getSpacedPoints(180).map(({ x, z }) => [x, z]);

// 湖岸线：沿用 2D 底图的同一条路径，保证叠化对齐
const shoreline = [[103.63, 51.68], [103.68, 51.686], [103.702, 51.676], [103.754, 51.648],
  [103.806, 51.630], [103.858, 51.612], [103.910, 51.608], [103.962, 51.582], [104.014, 51.554],
  [104.066, 51.554], [104.118, 51.528], [104.170, 51.528], [104.222, 51.504], [104.33, 51.478]].map(project);
shoreline.unshift([bounds.x0 - 5, shoreline[0][1] - 14]);
shoreline.push([bounds.x1 + 5, shoreline.at(-1)[1] + 16]);
function coastAt(x) {
  if (x <= shoreline[0][0]) return shoreline[0][1];
  const right = shoreline.findIndex(([sx]) => sx >= x);
  if (right < 0) return shoreline.at(-1)[1];
  const [a, b] = [shoreline[right - 1], shoreline[right]];
  return THREE.MathUtils.lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
}
function lake(offset) {
  return [...shoreline.map(([x, z]) => [x, z - offset]), [bounds.x1 + 5, bounds.z0 - 5], [bounds.x0 - 5, bounds.z0 - 5]];
}
const lakeColor = P2.mix(C.river, '#5d7f96', 0.34);

const ground = H.printGround(({ g, X, Z, ppu, rnd, washes, water, line, torn, bandOf, drifts }) => {
  washes(['#a9b8c0', '#bfcdd4', '#e2ebef', '#f3f7f9']);
  // 雪坡等高线沿湖岸排开
  for (let i = 0; i < 7; i++) {
    const band = shoreline.map(([x, z], j) => [x, z + 6 + i * 3.1 + Math.sin(j * 1.85 + i * 0.4) * 2.1]);
    line(band, 0.095, i % 2 ? 'rgba(88, 104, 116, .34)' : 'rgba(238, 245, 248, .55)');
  }
  // 墨蓝湖面 + 冰岸
  water(lake(0), {
    rimPts: lake(-1.15), deepPts: lake(4.5), colors: [lakeColor, P2.shade(lakeColor, -0.14)],
    rim: '#e6eef1', marks: 'none',
  });
  for (const [offset, alpha] of [[0.55, 0.82], [1.35, 0.5], [3.1, 0.3]]) {
    line(shoreline.map(([x, z]) => [x, z - offset]), 0.13, P2.rgba('#f1f6f8', alpha));
  }
  // 湖面浮冰：近岸成片白冰与冰缝
  for (let i = 0; i < 46; i++) {
    const x = -58 + rnd() * 108, z = coastAt(x) - 1.8 - rnd() * 20;
    const w = 1.1 + rnd() * 2.8, d = w * (0.32 + rnd() * 0.25);
    const poly = [[x - w / 2, z], [x - w * 0.28, z - d], [x + w * 0.12, z - d * 1.15],
      [x + w / 2, z - d * 0.32], [x + w * 0.34, z + d * 0.22], [x - w * 0.22, z + d * 0.18]];
    torn(poly, i % 3 ? 'rgba(240, 246, 248, .92)' : 'rgba(214, 231, 238, .9)', 'rgba(190, 214, 224, .8)');
  }
  g.lineCap = 'round';
  for (let i = 0; i < 320; i++) {
    const x = bounds.x0 + rnd() * (bounds.x1 - bounds.x0), z = bounds.z0 + rnd() * (bounds.z1 - bounds.z0);
    if (z >= coastAt(x) - 2) continue;
    const w = 0.4 + rnd() * 2.4;
    g.strokeStyle = P2.rgba(i % 4 ? '#d3e4ec' : '#122a3b', 0.28 + rnd() * 0.26);
    g.lineWidth = ppu * (0.05 + rnd() * 0.045);
    g.beginPath(); g.moveTo(X(x), Z(z));
    g.quadraticCurveTo(X(x + w * 0.54), Z(z - 0.13), X(x + w), Z(z + w * 0.04)); g.stroke();
  }
  // 窄岸小道与砌石挡墙基线
  const towpath = shoreline.map(([x, z], i) => [x, z + 0.72 + Math.sin(i * 1.8) * 0.18]);
  line(towpath, 0.26, 'rgba(96, 108, 118, .55)');
  line(shoreline.map(([x, z]) => [x, z + 1.5]), 0.16, 'rgba(232, 239, 242, .68)');
  // 铁路道砟 + 轨面 + 枕木
  line(railPlan, 2.0, '#8f9ea6');
  line(railPlan, 0.65, C.rust);
  g.strokeStyle = C.light; g.lineWidth = 0.13 * ppu;
  for (let i = 0; i < railPlan.length; i += 2) {
    const [px, pz] = railPlan[i], [qx, qz] = railPlan[Math.min(railPlan.length - 1, i + 1)];
    const tx = qx - px, tz = qz - pz, n = Math.hypot(tx, tz) || 1;
    g.beginPath(); g.moveTo(X(px - tz / n * 0.74), Z(pz + tx / n * 0.74));
    g.lineTo(X(px + tz / n * 0.74), Z(pz - tx / n * 0.74)); g.stroke();
  }
  // 雪地细粒
  drifts((x, y) => {
    const wx = bounds.x0 + x / ppu, wz = bounds.z0 + y / ppu;
    if (wz < coastAt(wx) + 2) return;
    g.fillStyle = 'rgba(250, 253, 254, .55)';
    g.beginPath(); g.arc(x, y, 1.2, 0, Math.PI * 2); g.fill();
  }, { n: 3600, inside: 0.4, outside: 0.06 });
});

// ── 绝壁：整面崖壁占上半画面，底层岩褐、顶层积雪 ──────────────────────────────
function cliffFace(color, w, h, snowy) {
  return (P) => {
    P.fill(color);
    for (let row = 0; row < 4; row++) {
      const y = (0.12 + row * 0.16) * h;
      P.layer((g) => {
        g.moveTo(-w * 0.50, y + 0.10 * h);
        g.lineTo(-w * 0.24, y + 0.02 * h); g.lineTo(w * 0.03, y + 0.075 * h);
        g.lineTo(w * 0.33, y - 0.015 * h); g.lineTo(w * 0.50, y + 0.03 * h);
        g.lineTo(w * 0.49, y - 0.04 * h); g.lineTo(w * 0.1, y - 0.06 * h);
        g.lineTo(-w * 0.23, y - 0.045 * h); g.closePath();
      }, P2.shade(color, row % 2 ? -0.16 : 0.16), { depth: 0.48, rim: 0.15 });
    }
    P.marks('hatch', { color: C.ink, alpha: 0.34, density: 0.66, size: 0.045, angle: -0.33 });
    if (snowy) {
      P.layer((g) => {
        g.moveTo(-w * 0.52, h * 0.70); g.lineTo(-w * 0.30, h * 0.73); g.lineTo(-w * 0.12, h * 0.68);
        g.lineTo(w * 0.08, h * 0.74); g.lineTo(w * 0.30, h * 0.69); g.lineTo(w * 0.52, h * 0.73);
        g.lineTo(w * 0.55, h * 1.1); g.lineTo(-w * 0.55, h * 1.1); g.closePath();
      }, C.snow, { depth: 0.26, rim: 0.2 });
      P.marks('tick', { color: '#9db4c2', alpha: 0.35, size: 0.05, density: 0.4, angle: 0.4 });
    }
  };
}
const cliffSpecs = [];
for (let i = 0; i < 11; i++) {
  const x = -40 + i * 7.4 + (random() - 0.5) * 2.4;
  const w = 25 + random() * 9, h = 21 + random() * 9 + (i % 3 === 0 ? 4 : 0);
  cliffSpecs.push([x, coastAt(x) + 20 + random() * 9 + h * 0.2, w, h]);
}
for (const [x, z, w, h] of cliffSpecs) {
  const bend = (random() - 0.5) * w * 0.13;
  const peak = [[-0.55, 0], [-0.48, 0.40], [-0.33, 0.65], [-0.29, 0.81], [-0.08, 0.89],
    [0.04, 1], [0.26, 0.89], [0.39, 0.78], [0.44, 0.35], [0.55, 0]];
  H.stack(x, z, C.cliff.map((color, i) => {
    const width = w * (1 - i * 0.12), height = h * (1 - i * 0.14);
    return {
      pts: peak.map(([px, py]) => [px * width + py * bend, py * height]),
      paint: cliffFace(color, width, height, i >= 2), d: i * 2.1, dx: (i - 1) * bend * 0.26,
    };
  }), { yaw: Math.PI + (random() - 0.5) * 0.24, res: 0.62 });
}
// 崖后远山：层叠雪峰压满顶边
for (const [x, z, w, h, k] of [[-46, 56, 46, 28, 0], [-12, 66, 52, 34, 1], [26, 60, 48, 31, 2],
  [58, 54, 44, 27, 0], [-72, 50, 40, 25, 2], [4, 80, 58, 38, 0]]) {
  const peak = [[-0.55, 0], [-0.40, 0.42], [-0.22, 0.72], [-0.05, 0.92], [0.08, 1],
    [0.26, 0.80], [0.42, 0.46], [0.55, 0]];
  H.stack(x, z, [0, 1, 2].map((i) => {
    const color = C.ridge[k + i > 3 ? 3 : k + i];
    return {
      pts: peak.map(([px, py]) => [px * w * (1 - i * 0.16), py * h * (1 - i * 0.18)]),
      d: i * 2.4, dx: i * 1.1,
      paint: (P) => {
        P.fill(color);
        P.marks('hatch', { color: '#2e4252', alpha: 0.24, density: 0.5, size: 0.07, angle: -0.3 });
        P.layer((g) => {
          g.moveTo(-w, h * 0.62); g.lineTo(-w * 0.2, h * 0.68); g.lineTo(w * 0.18, h * 0.60);
          g.lineTo(w, h * 0.66); g.lineTo(w, h * 1.3); g.lineTo(-w, h * 1.3); g.closePath();
        }, '#eef4f7', { depth: 0.24, rim: 0.16 });
      },
    };
  }), { yaw: Math.PI + (random() - 0.5) * 0.2, res: 0.56 });
}

// ── 雪松：墨绿层枝 + 枝头积雪 ──────────────────────────────────────────────
const firs = C.fir.map((color, i) => {
  const w = 2.7 + i * 0.24, h = 4.6 + i * 0.6;
  const outline = [[-0.10 * w, 0], [0.10 * w, 0], [0.10 * w, h * 0.17], [w * 0.50, h * 0.22],
    [w * 0.29, h * 0.49], [w * 0.35, h * 0.43], [w * 0.12, h * 0.70],
    [w * 0.17, h * 0.65], [0, h], [-w * 0.2, h * 0.65], [-w * 0.11, h * 0.71],
    [-w * 0.34, h * 0.44], [-w * 0.25, h * 0.47], [-w * 0.48, h * 0.22], [-w * 0.10, h * 0.17]];
  const print = (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -0.13, 0, 0.26, h * 0.78), '#4a3f36');
    for (let n = 0; n < 3; n++) {
      const y = h * (0.20 + n * 0.23), r = w * (0.46 - n * 0.115);
      P.layer((g) => {
        g.moveTo(-r, y); g.lineTo(-0.23 * r, y + h * 0.20); g.lineTo(0, y + h * 0.31);
        g.lineTo(r, y + 0.08); g.quadraticCurveTo(0, y + h * 0.065, -r, y); g.closePath();
      }, P2.shade(color, 0.16 + n * 0.07), { depth: 0.66, rim: 0.12 });
      // 每层枝梢一道积雪
      P.layer((g) => {
        g.moveTo(-r * 0.82, y + h * 0.04); g.quadraticCurveTo(0, y + h * 0.16, r * 0.72, y + h * 0.015);
        g.quadraticCurveTo(0, y + h * 0.09, -r * 0.82, y + h * 0.04); g.closePath();
      }, 'rgba(240, 246, 249, .88)', { depth: 0.5, rim: 0.12 });
    }
    P.marks('tick', { color: '#c9dbe4', alpha: 0.34, size: 0.055, density: 0.55, angle: 0.24 });
  };
  return { outline, materials: H.printed(outline, print) };
});
for (const gx of [-34, -24, -14, -4, 6, 16, 26, 36]) {
  for (let i = 0; i < 6; i++) {
    const x = gx + (random() - 0.5) * 8.5, z = coastAt(x) + 7.5 + random() * 11;
    if (railPlan.some(([px, pz]) => Math.hypot(x - px, z - pz) < 2.7)) continue;
    const fir = firs[(i + Math.floor(random() * 3)) % firs.length];
    H.popup(fir.outline, null, { x, z, cross: true, materials: fir.materials, scale: 0.72 + random() * 0.56, sway: 0.08 });
  }
}
// 岸边雪堆与碎岩
for (let i = 0; i < 54; i++) {
  const x = -42 + random() * 84, z = coastAt(x) + 1.0 + random() * 13;
  if (railPlan.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < 1.2)) continue;
  const w = 0.8 + random() * 1.8, h = 0.42 + random() * 0.8;
  const rock = P2.shape.mound(random, { w, h, lobes: 4, depth: 0.34 });
  H.popup(rock, cliffFace(i % 3 === 0 ? '#8a8072' : '#a7b6bb', w, h, i % 2 === 0), { x, z, res: 0.55, yaw: Math.PI });
}

// ── 隧道口与砌石挡墙 ───────────────────────────────────────────────────────
const tunnelU = 0.64;
const arch = [[-2.35, 0], [-2.35, 2.74], [-1.76, 3.65], [1.82, 3.65], [2.35, 2.72], [2.35, 0],
  [1.30, 0], [1.30, 2.08], [1.16, 2.78], [0.70, 3.13], [0, 3.22], [-0.70, 3.13],
  [-1.16, 2.78], [-1.30, 2.08], [-1.30, 0]];
for (const [i, u] of [tunnelU - 0.04, tunnelU, tunnelU + 0.04].entries()) {
  const p = railCurve.getPointAt(u), v = railCurve.getTangentAt(u);
  const portal = card(arch, printStone(i === 0 ? '#a8b4b6' : '#859297'), 170 + i);
  portal.position.copy(p);
  portal.rotation.y = Math.atan2(v.x, v.z);
  H.scene.add(portal);
}
const tpos = railCurve.getPointAt(tunnelU), tdir = railCurve.getTangentAt(tunnelU);
const tunnelShelter = new THREE.Group();
tunnelShelter.position.copy(tpos);
tunnelShelter.rotation.y = Math.atan2(tdir.x, tdir.z);
board(tunnelShelter, 4.1, 0.14, 6.4, C.rock, 0, 3.52, 0);
for (const [i, x] of [-2.1, -1.83, 1.86].entries()) {
  const h = i === 2 ? 5.9 : 8.4 - i * 0.8;
  const w = 7.7 + (2 - i) * 1.4;
  const rock = card([[-w / 2, 0], [-w * 0.30, h * 0.62], [-w * 0.12, h * 0.81], [0.40, h],
    [w * 0.37, h * 0.63], [w * 0.50, 0]], cliffFace(['#7d7062', '#96887a', '#b0a08f'][i], w, h, i === 2), 191 + i);
  rock.rotation.y = Math.PI / 2;
  rock.position.set(x, 0, i < 2 ? -0.24 : 0.18);
  tunnelShelter.add(rock);
}
H.scene.add(tunnelShelter);
// 隧道两翼的石砌挡墙
for (const [x0, x1] of [[-30, -12], [-4, 12], [20, 34]]) {
  for (let x = x0; x <= x1; x += 3.2) {
    const z = coastAt(x) + 3.0;
    const wall = parts.card(P2.shape.rect(3.3, 1.5), printStone('#93a1a5'), 260 + Math.round(x));
    wall.position.set(x, 0.72, z);
    wall.rotation.y = 0.05 * Math.sin(x);
    H.scene.add(wall);
  }
}
// ── 隧道工程营房群与暖黄工地灯塔（冷峻雪崖上的生命焦点，对标 harbour-dusk.jpg 暖冷对比）
const campPaint = (wallCol) => (P) => {
  printStone(wallCol)(P);
  const { x0, w, h } = P.box;
  const cols = Math.max(2, Math.floor(w / 1.25));
  for (let i = 0; i < cols; i++) {
    const wx = x0 + (i + 0.5) * w / cols - 0.25;
    P.layer((g) => P2.draw2.rect(g, wx - 0.05, h * 0.42, 0.60, 0.68), '#354046', { depth: 0.30 });
    P.layer((g) => P2.draw2.rect(g, wx, h * 0.47, 0.50, 0.56), '#ffd573', { depth: 0.18 });
    P.layer((g) => P2.draw2.rect(g, wx + 0.07, h * 0.51, 0.36, 0.44), '#fff3c4', { depth: 0.12 });
  }
};
for (const [bx, bzOff, bw, bd, bh, br, byaw, wCol, rCol] of [
  [-22, 6.2, 3.6, 2.5, 2.3, 0.92, 2.78, '#9c8f80', '#48565e'],
  [-17, 6.8, 4.2, 2.7, 2.6, 1.02, 2.86, '#87634c', '#525f64'],
  [-11, 7.2, 3.8, 2.6, 2.4, 0.96, 2.82, '#a89a88', '#42505a'],
  [ 18, 6.8, 4.4, 2.8, 2.6, 1.05, 2.94, '#8d5b44', '#4a5a60'],
  [ 24, 6.4, 3.8, 2.6, 2.4, 0.96, 2.90, '#9a8e7e', '#45545c'],
]) {
  const bld = boxFold({ w: bw, d: bd, wallH: bh, roofH: br, paper: H.paper,
    paints: { front: campPaint(wCol), gable: printStone(P2.shade(wCol, -0.08)), roof: printStone(rCol) } });
  H.popup(null, null, { x: bx, z: coastAt(bx) + bzOff, yaw: byaw, node: bld, height: bh + br, level: true });
}
// 隧道与崖岸暖黄工地灯柱
const baikalLampMat = new THREE.MeshBasicMaterial({ color: '#ffe690' });
for (const lx of [-20, -13, -5, 3, 12, 20]) {
  const post = new THREE.Group();
  post.position.set(lx, 0, coastAt(lx) + 3.4);
  H.scene.add(post);
  board(post, 0.12, 2.5, 0.12, '#3a464e', 0, 1.25, 0);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.40, 0.40), baikalLampMat);
  bulb.position.y = 2.62; post.add(bulb);
  board(post, 0.54, 0.08, 0.54, '#2d3940', 0, 2.88, 0);
}
// 臂板信号机（红臂）
for (const [x, yaw] of [[-14, 2.9], [14, 2.8]]) {
  const post = new THREE.Group();
  post.position.set(x, 0, coastAt(x) + 2.4);
  post.rotation.y = yaw;
  H.scene.add(post);
  board(post, 0.13, 4.6, 0.13, '#3f4a50', 0, 2.3, 0);
  board(post, 0.10, 0.36, 0.62, C.rust, 0.26, 3.96, 0);
  board(post, 0.09, 0.2, 0.3, C.cream, 0.22, 3.36, 0);
}
// 木栈桥与散货堆（窄岸上唯一的作业点）
for (const [x, yaw] of [[-22.4, -0.18], [21.2, 0.28]]) {
  const z = coastAt(x);
  const dock = new THREE.Group();
  dock.position.set(x, 0, z - 0.6);
  dock.rotation.y = yaw;
  H.scene.add(dock);
  for (let i = 0; i < 12; i++) board(dock, 1.5, 0.09, 0.40, i % 3 ? '#8a7a66' : '#6f6252', 0, 0.30, -2.6 + i * 0.46);
  for (const dx of [-0.62, 0.62]) for (const dz of [-2.3, 0, 2.3]) board(dock, 0.18, 0.66, 0.18, '#5c4d3d', dx, 0.16, dz);
  for (const [dx, dy, dz, col] of [[0.1, 0.62, -1.4, '#7a6a54'], [-0.2, 0.64, -1.0, '#8c7a60'], [0.2, 1.08, -1.2, '#b48a4a']]) {
    board(dock, 0.66, 0.48, 0.62, col, dx, dy, dz);
  }
}
// 岸边浮冰（平躺的纸片，随波轻晃）
const floes = [];
for (const [x, z, w, seed] of [[-18, -6.2, 2.8, 1], [-9, -8.4, 2.1, 2], [4, -7.2, 3.2, 3], [13, -9.5, 2.4, 4],
  [24, -8.1, 2.9, 5], [-28, -10.2, 2.2, 6], [18, -14.5, 3.4, 7], [-4, -13.4, 2.6, 8],
  [-14, -12.2, 3.0, 9], [-2, -15.4, 2.3, 10], [10, -13.6, 2.8, 11], [22, -16.4, 2.5, 12],
  [-22, -15.2, 2.6, 13], [6, -19.2, 3.2, 14], [16, -20.6, 2.2, 15]]) {
  const r = P2.rng(600 + seed);
  const pts = Array.from({ length: 9 }, (_, i) => {
    const a = i / 9 * Math.PI * 2, rad = 0.62 + r() * 0.5;
    return [Math.cos(a) * w * 0.5 * rad, Math.sin(a) * w * 0.32 * rad];
  });
  const floe = card(pts, (P) => {
    P.fill('#eef4f7');
    P.layer((g) => P2.draw2.ell(g, -w * 0.08, 0.02, w * 0.2, w * 0.06), '#c3d8e2', { depth: 0.22 });
    P.marks('tick', { color: '#9bb7c6', alpha: 0.5, size: 0.09, density: 0.4 });
  }, 610 + seed);
  floe.rotation.x = -Math.PI / 2;
  floe.rotation.z = r() * 1.2;
  floe.position.set(x, 0.07, z);
  H.scene.add(floe);
  floes.push({ floe, x, z, ph: r() * 6.28 });
}

// ── 列车（朱红机车 + 两节青灰/朱红车厢）与破冰渡轮 ───────────────────────────
const railway = createRailway(H, railCurve, C, parts, { cars: 2 });

const ferry = new THREE.Group();
const hullProfile = [[-4.75, 0.11], [-4.92, 0.62], [-4.36, 1.33], [3.50, 1.42], [5.34, 1.29],
  [4.20, 0.66], [3.65, 0.15], [2.85, 0.05], [-3.68, 0.04]];
const hullColor = '#2f5364';
for (const side of [-1, 1]) {
  const hull = card(hullProfile, (P) => {
    P.fill(hullColor);
    P.layer((g) => P2.draw2.rect(g, -4.9, 0.87, 10.3, 0.24), C.snow, { depth: 0.42 });
    P.layer((g) => P2.draw2.rect(g, -4.9, 0.18, 10.3, 0.21), C.rust, { depth: 0.38 });
    P.marks('rivet', { color: '#aac0cc', alpha: 0.7, size: 0.048, density: 0.5 });
  }, 230 + side);
  hull.rotation.y = -Math.PI / 2;
  hull.position.set(side * 1.13, 0, 0);
  ferry.add(hull);
}
board(ferry, 2.26, 0.10, 8.2, '#46606b', 0, 1.16, -0.4);
board(ferry, 1.88, 0.13, 1.03, C.deck, 0, 1.13, 4.08);
// 船艏甲板上的窄轨与两轴货车，跟随船体整体运动。
for (const x of [-0.48, 0.48]) board(ferry, 0.09, 0.08, 2.86, C.ink, x, 1.26, 3.0);
for (const z of [2.35, 3.58]) board(ferry, 1.33, 0.33, 0.32, C.ink, 0, 1.45, z);
board(ferry, 1.52, 1.14, 2.12, '#b53726', 0, 2.12, 2.96);
board(ferry, 1.73, 0.13, 2.22, '#e3c299', 0, 2.75, 2.96);
for (const x of [-0.77, 0.77]) {
  for (const z of [2.19, 2.94, 3.69]) board(ferry, 0.06, 0.81, 0.42, '#73352e', x, 2.1, z);
}
ferry.scale.setScalar(1.14);
const cabin = boxFold({ w: 2.05, d: 3.16, wallH: 1.18, roofH: 0.32, paper: H.paper,
  paints: {
    front: (P) => {
      P.fill(C.cream);
      for (let x = -0.75; x < 0.7; x += 0.47) {
        P.layer((g) => P2.draw2.rect(g, x, 0.43, 0.30, 0.43), hullColor, { depth: 0.51 });
      }
    },
    gable: printStone(C.cream), roof: printStone(hullColor),
  } });
cabin.position.set(0, 1.22, 0.34);
ferry.add(cabin);
for (const [w, h, d, col, x, y, z] of [[0.48, 1.35, 0.51, C.ink, 0, 2.48, -2.22], [0.51, 0.22, 0.53, C.ochre, 0, 2.94, -2.22],
  [0.63, 0.10, 0.64, C.ink, 0, 3.13, -2.22], [0.10, 2.04, 0.10, C.deck, 0, 2.02, 3.38]]) {
  board(ferry, w, h, d, col, x, y, z);
}
const flag = card([[0, 0], [0.88, 0.09], [0.85, 0.54], [0, 0.47]], (P) => P.fill(C.rust), 235);
flag.position.set(0, 2.60, 3.41);
ferry.add(flag);
const wake = new THREE.Group();
for (const x of [-1, 1]) for (let i = 0; i < 3; i++) {
  const stripe = board(wake, 0.073 + i * 0.028, 0.009, 4.9 - i * 0.51, '#d8e6ec',
    x * (1.04 + i * 0.46), 0.012 + i * 0.003, -5.91 - i * 0.57);
  stripe.rotation.y = -x * (0.076 + i * 0.07);
  stripe.castShadow = false;
}
ferry.add(wake);
H.scene.add(ferry);
const ferrySmokeShape = P2.shape.mound(P2.rng(64), { w: 1.5, h: 1.3, lobes: 6, depth: 0.28 });
const ferrySmoke = Array.from({ length: 4 }, (_, i) => {
  const puff = card(ferrySmokeShape, (P) => {
    P.fill(['#e3eaec', '#cfd9dd', '#bcc8cd', '#a9b8bf'][i]);
    P.marks('dot', { color: '#7f9098', alpha: 0.22, size: 0.07 });
  }, 240 + i);
  puff.castShadow = false;
  H.scene.add(puff);
  return puff;
});
// 细雪
const flakeShape = P2.shape.ngon(6, 0.16);
const snowFlakes = Array.from({ length: 26 }, (_, i) => {
  const flake = card(flakeShape, (P) => P.fill('#f4fafc'), 300 + i);
  flake.castShadow = false; flake.receiveShadow = false;
  H.scene.add(flake);
  return { flake, x: -24 + (i * 5.7) % 52, y0: 2 + (i * 1.37) % 9, z: -8 + (i * 3.1) % 22, sp: 0.5 + (i % 5) * 0.09 };
});

H.onStep((time) => {
  const u = THREE.MathUtils.clamp(time / 5.97, 0, 1);
  // 列车与破冰船首帧即起行，全程持续沿绝壁穿隧道、破浮冰，零静止僵直！
  railway.pose(0.08 + 0.82 * smooth(0.02, 0.96, u), time * 1.35);
  const fraction = 0.08 + 0.82 * smooth(0.02, 0.96, u);
  const p = ferryCurve.getPointAt(fraction), v = ferryCurve.getTangentAt(fraction);
  ferry.position.set(p.x, Math.sin(time * 2.8) * 0.08, p.z);
  ferry.rotation.y = Math.atan2(v.x, v.z);
  ferry.rotation.z = Math.sin(time * 2.1) * 0.035;
  flag.rotation.y = Math.sin(time * 3.0) * 0.24;
  for (const [i, puff] of ferrySmoke.entries()) {
    const f = (time * 0.5 + i / ferrySmoke.length) % 1;
    const back = ferryCurve.getPointAt(Math.max(0, fraction - f * 0.03));
    puff.position.set(back.x + Math.sin(f * 4 + i) * 0.4, 3.2 + f * 3.4, back.z - 0.8 * f);
    puff.rotation.y = 0.1 + f * 0.5;
    puff.scale.setScalar(Math.sin(Math.PI * f) * (0.48 + f * 0.56));
  }
  for (const { floe, x, z, ph } of floes) {
    floe.position.x = x + Math.sin(time * 0.55 + ph) * 0.35;
    floe.position.z = z + Math.cos(time * 0.45 + ph) * 0.28;
    floe.rotation.z = ph + Math.sin(time * 0.6 + ph) * 0.07;
  }
  for (const { flake, x, y0, z, sp } of snowFlakes) {
    const f = (time * sp * 0.32 + (y0 * 0.31)) % 1;
    flake.position.set(x + Math.sin(time * 0.9 + y0) * 0.9, y0 + 0.6 - f * 4.2 + 2.4, z);
    flake.rotation.y = time * 0.5 + y0;
  }
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const u = THREE.MathUtils.clamp(time / 5.97, 0, 1);
  const dive = smooth(0.0, 0.24, u) * (1 - smooth(0.80, 1.0, u));
  // 英雄低机位横向掠过绝壁隧道与破冰航道：yaw 194° → 166°，俯角 64° → 31°，dist 推近到 56！
  const yaw = THREE.MathUtils.degToRad(194 - 28 * smooth(0.04, 0.90, u) * (1 - 0.55 * smooth(0.82, 1.0, u)));
  const down = THREE.MathUtils.degToRad(64 - 33 * dive);
  const dist0 = matchDistance(frame, 9.86, 51.605, 255);
  const distance = dist0 + (56 - dist0) * dive;
  const engine = railway.engine.position;
  target.set(
    THREE.MathUtils.lerp(0, engine.x * 0.45 + 3.0, dive),
    1.6 * dive,
    THREE.MathUtils.lerp(0, engine.z * 0.45 + 2.0, dive),
  );
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * distance,
    target.y + Math.sin(down) * distance, target.z + Math.cos(yaw) * Math.cos(down) * distance);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowTarget);
  }
  const follow = smooth(0.30, 0.60, u);
  const focus = ferry.position.clone().lerp(engine, follow);
  setFocus(focus.x, 1.65, focus.z);
});
startBuiltPanorama(H, 5.97, ground, project);
