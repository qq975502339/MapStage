import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, loadRailwayStory, matchDistance, projectRailway, railwayLens,
  railwayLight, railwayPalette, railwayStock, smooth, startBuiltPanorama, waterInk } from './railway-paper.mjs';
import { paperDressing } from './paper-dressing.mjs';

// 贝加尔湖南岸的示意纸景。青蓝湖面占前景，山壁、隧道和沿岸列车占中景。
// 米色纤维卡纸和乌拉尔使用同一色板与 28° 镜头。全景从 64° 俯角接地图，缓降至 48°。
// 第一帧就是完整布景。镜头扫过湖岸时，轮船划水、列车过隧道，所有纸件保持立起。
const data = await loadRailwayStory();
const paper = data.look.paperPalette;
const C = railwayPalette(paper);
const bounds = { x0: -88, x1: 90, z0: -100, z1: 100 };
const H = createHarness({
  bounds, ground: C.ground, stock: railwayStock, autoOpen: false,
  view: { target: [0, 0, 0], dist: 108, pitch: 48, yaw: 194, fov: 28, closer: 1.06 },
  focus: [0, 2, 0],
  light: { ...railwayLight, keyDir: [-0.77, 0.94, -0.52], fillDir: [0.45, 0.5, -1.0], leak: paper.shadow },
  lens: railwayLens,
});
const { P2 } = H;
const waterColor = waterInk(P2, C.river);
const parts = createPaperParts(H, C);
const { stock, board, card, printStone } = parts;
const dress = paperDressing(H, C, parts);
const random = P2.rng(7850);
const project = projectRailway([103.925, 51.605], 255);
function routeCurve(id) {
  const points = data.routes.find((route) => route.id === id).coords.map(project);
  return new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)));
}
const railCurve = routeCurve('baikal-cliff-rail');
const ferryCurve = routeCurve('baikal-ferry-seg');
const railPlan = railCurve.getSpacedPoints(180).map(({ x, z }) => [x, z]);

// 在项目的 2D 底图上采样湖岸，再简化成纸面轮廓，和铁路共用经纬度投影。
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

const ground = H.printGround(({ g, X, Z, ppu, rnd, washes, water, line, torn, bandOf, drifts }) => {
  washes(['#bcb69a', '#c9bea0', paper.ground, paper.cream]);
  for (let i = 0; i < 6; i++) {
    const band = shoreline.map(([x, z], j) => [x, z + 6 + i * 3.35 + Math.sin(j * 1.85 + i * 0.4) * 2.2]);
    line(band, 0.09, 'rgba(104,83,60,.29)');
  }
  water(lake(0), {
    rimPts: lake(-1.0), deepPts: lake(4.0), colors: [waterColor, P2.shade(waterColor, -0.11)],
    rim: '#c1ad86', marks: 'none',
  });
  for (const [offset, alpha] of [[0.5, 0.76], [1.25, 0.48], [2.95, 0.31]]) {
    line(shoreline.map(([x, z]) => [x, z - offset]), 0.12, P2.rgba(C.light, alpha));
  }
  g.lineCap = 'round';
  for (let i = 0; i < 560; i++) {
    const x = bounds.x0 + rnd() * (bounds.x1 - bounds.x0), z = bounds.z0 + rnd() * (bounds.z1 - bounds.z0);
    if (z >= coastAt(x) - 3) continue;
    const w = 0.35 + rnd() * 2.7;
    g.strokeStyle = P2.rgba(i % 4 ? '#d5dfce' : '#2f5359', 0.26 + rnd() * 0.27);
    g.lineWidth = ppu * (0.055 + rnd() * 0.043);
    g.beginPath(); g.moveTo(X(x), Z(z));
    g.quadraticCurveTo(X(x + w * 0.54), Z(z - 0.13), X(x + w), Z(z + w * 0.04)); g.stroke();
  }
  // 河岸小道和凹湾货台沿曲线贴地印在纸面上。
  const towpath = shoreline.map(([x, z], i) => [x, z + 0.75 + Math.sin(i * 1.8) * 0.20]);
  line(towpath, 0.28, 'rgba(113,90,63,.52)');
  for (const x of [-28, 22]) {
    const z = coastAt(x) + 8.2;
    torn(bandOf([[x - 5, z + 0.8], [x - 1, z], [x + 5, z + 1]], 1.35), '#c3b391');
  }
  line(railPlan, 2.0, C.stone);
  line(railPlan, 0.65, C.rust);
  drifts((x, z) => {
    const wx = bounds.x0 + x / ppu, wz = bounds.z0 + z / ppu;
    if (wz < coastAt(wx) + 2) return;
    g.strokeStyle = 'rgba(108,100,76,.38)';
    g.beginPath(); g.moveTo(x, z); g.lineTo(x + 2, z - 4); g.stroke();
  }, { n: 3400, inside: 0.36, outside: 0.04 });
});

function cliffFace(color, w, h) {
  return (P) => {
    P.fill(color);
    const flat = P2.rgba(C.ink, 0.35);
    for (let row = 0; row < 4; row++) {
      const y = (0.14 + row * 0.17) * h;
      P.layer((g) => {
        g.moveTo(-w * 0.50, y + 0.1 * h);
        g.lineTo(-w * 0.24, y + 0.02 * h); g.lineTo(w * 0.03, y + 0.075 * h);
        g.lineTo(w * 0.33, y - 0.015 * h); g.lineTo(w * 0.50, y + 0.03 * h);
        g.lineTo(w * 0.49, y - 0.04 * h); g.lineTo(w * 0.1, y - 0.06 * h);
        g.lineTo(-w * 0.23, y - 0.045 * h); g.closePath();
      }, P2.shade(color, row % 2 ? -0.13 : 0.18), { depth: 0.48, rim: 0.15 });
    }
    P.marks('hatch', { color: flat, alpha: 0.31, density: 0.62, size: 0.045, angle: -0.33 });
  };
}

const cliffs = [[-52, 28, 24, 17], [-32, 27, 29, 19], [-14, 24, 26, 16],
  [7, 28, 28, 20], [28, 27, 29, 17], [49, 30, 34, 18]];
for (const [x, offset, w, h] of cliffs) {
  const z = coastAt(x) + offset;
  const colors = [paper.shadow, '#a28f73', '#b7a285', '#cab491'];
  const bend = (random() - 0.5) * w * 0.13;
  const peak = [[-0.55, 0], [-0.48, 0.40], [-0.33, 0.65], [-0.29, 0.81], [-0.08, 0.89],
    [0.04, 1], [0.26, 0.89], [0.39, 0.78], [0.44, 0.35], [0.55, 0]];
  H.stack(x, z, colors.map((color, i) => {
    const width = w * (1 - i * 0.12);
    const height = h * (1 - i * 0.15);
    return {
      pts: peak.map(([px, py]) => [px * width + py * bend, py * height]),
      paint: cliffFace(color, width, height), d: i * 1.68, dx: (i - 1) * bend * 0.29,
    };
  }), { yaw: Math.PI + (random() - 0.5) * 0.27, res: 0.7 });
}

const firs = C.pine.map((color, i) => {
  const w = 2.6 + i * 0.22, h = 4.1 + i * 0.55;
  const outline = [[-0.10 * w, 0], [0.10 * w, 0], [0.10 * w, h * 0.17], [w * 0.50, h * 0.22],
    [w * 0.29, h * 0.49], [w * 0.35, h * 0.43], [w * 0.12, h * 0.70],
    [w * 0.17, h * 0.65], [0, h], [-w * 0.2, h * 0.65], [-w * 0.11, h * 0.71],
    [-w * 0.34, h * 0.44], [-w * 0.25, h * 0.47], [-w * 0.48, h * 0.22], [-w * 0.10, h * 0.17]];
  const print = (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -0.13, 0, 0.26, h * 0.78), C.deck);
    for (let n = 0; n < 3; n++) {
      const y = h * (0.20 + n * 0.23), r = w * (0.46 - n * 0.115);
      P.layer((g) => {
        g.moveTo(-r, y); g.lineTo(-0.23 * r, y + h * 0.20); g.lineTo(0, y + h * 0.31);
        g.lineTo(r, y + 0.08); g.quadraticCurveTo(0, y + h * 0.065, -r, y); g.closePath();
      }, P2.shade(color, 0.13 + n * 0.065), { depth: 0.66, rim: 0.12 });
    }
    P.marks('tick', { color: C.light, alpha: 0.29, size: 0.055, density: 0.58, angle: 0.24 });
  };
  return { outline, materials: H.printed(outline, print) };
});
for (const gx of [-49, -36, -23, -8, 4, 17, 31, 45]) {
  for (let i = 0; i < 5; i++) {
    const x = gx + (random() - 0.5) * 9.8, z = coastAt(x) + 9 + random() * 10;
    if (railPlan.some(([px, pz]) => Math.hypot(x - px, z - pz) < 2.7)) continue;
    const fir = firs[(i + Math.floor(random() * 3)) % firs.length];
    H.popup(fir.outline, null, { x, z, cross: true, materials: fir.materials, scale: 0.72 + random() * 0.54, sway: 0.11 });
  }
}
for (let i = 0; i < 38; i++) {
  const x = -63 + random() * 122, z = coastAt(x) + 1.3 + random() * 16;
  if (railPlan.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < 1.17)) continue;
  const w = 0.7 + random() * 1.72, h = 0.44 + random() * 0.88;
  const rock = P2.shape.mound(random, { w, h, lobes: 4, depth: 0.36 });
  H.popup(rock, cliffFace(i % 4 === 0 ? '#a69a7b' : '#827764', w, h), { x, z, res: 0.55, yaw: Math.PI });
}

const tunnelU = 0.64;
const arch = [[-2.35, 0], [-2.35, 2.74], [-1.76, 3.65], [1.82, 3.65], [2.35, 2.72], [2.35, 0],
  [1.30, 0], [1.30, 2.08], [1.16, 2.78], [0.70, 3.13], [0, 3.22], [-0.70, 3.13],
  [-1.16, 2.78], [-1.30, 2.08], [-1.30, 0]];
for (const [i, u] of [tunnelU - 0.04, tunnelU, tunnelU + 0.04].entries()) {
  const p = railCurve.getPointAt(u), v = railCurve.getTangentAt(u);
  const portal = card(arch, printStone(i === 0 ? '#ad9675' : '#8d7b60'), 170 + i);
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
    [w * 0.37, h * 0.63], [w * 0.50, 0]], cliffFace(['#8d775d', '#a89073', '#bca687'][i], w, h), 191 + i);
  rock.rotation.y = Math.PI / 2;
  rock.position.set(x, 0, i < 2 ? -0.24 : 0.18);
  tunnelShelter.add(rock);
}
H.scene.add(tunnelShelter);

const railHut = boxFold({ w: 3.1, d: 2.2, wallH: 1.95, roofH: 0.8, paper: H.paper,
  paints: { front: printStone(C.deck), gable: printStone(C.stone), roof: printStone(C.rust) } });
H.popup(null, null, { x: -26, z: coastAt(-26) + 6.4, yaw: 2.78, node: railHut, height: 2.75, level: true });
// 窄岸中的木栈桥、散货堆、栏杆与颗粒状护岸。
for (const [x, yaw] of [[-26.6, -.20], [21.6, .30]]) {
  const z = coastAt(x);
  dress.deck(x, z - 0.65, 1.50, 5.4, yaw, 0.33);
  dress.crates(x + 0.15, z - 1.72, yaw, 0.38, 2);
  dress.crates(x + 1.8, z + 8.3, yaw + 0.9);
  dress.timber(x - 2.5, z + 9.1, 1.32 + yaw, 2.35);
  dress.person(x - 0.35, z + 0.65, C.coach[0], Math.PI + yaw, 0.75);
  dress.person(x - 0.65, z + 9.1, C.rust, Math.PI - yaw, 0.76);
  dress.fence([[x + 4, coastAt(x + 4) + 1.02], [x + 5.8, coastAt(x + 5.8) + 0.92],
    [x + 7.6, coastAt(x + 7.6) + 0.95]], 0.61);
}
for (const center of [-37, -18, -5, 9, 30, 44]) {
  for (let i = 0; i < 4; i++) {
    const x = center + (random() - .5) * 5.9;
    const z = coastAt(x) + (i === 0 ? 0.82 : 6.5 + random() * 6.1);
    if (!railPlan.some(([rx, rz]) => Math.hypot(x - rx, z - rz) < 1.65)) {
      dress.scrub(x, z, i % 4, 0.63 + random() * .50, Math.PI - .35);
    }
  }
}
for (const [x, inset, scale] of [[-38, .8, .94], [-32, 1.1, 1.20], [-14, 1.02, .84], [-9, .82, 1.3],
  [9, 1.15, .92], [12, .92, 1.10], [35, .89, 1.09], [40, 1.2, 1.34]]) {
  dress.rockBank(x, coastAt(x) + inset, Math.PI - .27, scale);
}
dress.skiff(-22.8, coastAt(-22.8) - 3.85, -.48, C.coach[0], .91);
dress.skiff(20.2, coastAt(20.2) - 4.45, -.12, C.rust, .82);
dress.flock({ x: 32, y: 5.0, z: -10, dx: -4.4, dz: 1.25, count: 5, scale: .50 });
const railway = createRailway(H, railCurve, C, parts, { cars: 2 });

const ferry = new THREE.Group();
const hullProfile = [[-4.75, 0.11], [-4.92, 0.62], [-4.36, 1.33], [3.50, 1.42], [5.34, 1.29],
  [4.20, 0.66], [3.65, 0.15], [2.85, 0.05], [-3.68, 0.04]];
const hullColor = '#3e6268';
for (const side of [-1, 1]) {
  const hull = card(hullProfile, (P) => {
    P.fill(hullColor);
    P.layer((g) => P2.draw2.rect(g, -4.9, 0.87, 10.3, 0.24), C.cream, { depth: 0.42 });
    P.layer((g) => P2.draw2.rect(g, -4.9, 0.18, 10.3, 0.21), C.rust, { depth: 0.38 });
    P.marks('rivet', { color: '#a4b4ab', alpha: 0.73, size: 0.048, density: 0.5 });
  }, 230 + side);
  hull.rotation.y = -Math.PI / 2;
  hull.position.set(side * 1.13, 0, 0);
  ferry.add(hull);
}
board(ferry, 2.26, 0.10, 8.2, C.ochre, 0, 1.16, -0.4);
board(ferry, 1.88, 0.13, 1.03, C.deck, 0, 1.13, 4.08);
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
board(ferry, 0.48, 1.35, 0.51, C.ink, 0, 2.48, -2.22);
board(ferry, 0.51, 0.22, 0.53, C.ochre, 0, 2.94, -2.22);
board(ferry, 0.63, 0.10, 0.64, C.ink, 0, 3.13, -2.22);
board(ferry, 0.10, 2.04, 0.10, C.deck, 0, 2.02, 3.38);
const flag = card([[0, 0], [0.88, 0.09], [0.85, 0.54], [0, 0.47]], (P) => P.fill(C.rust), 235);
flag.position.set(0, 2.60, 3.41);
ferry.add(flag);
const wake = new THREE.Group();
for (const x of [-1, 1]) for (let i = 0; i < 3; i++) {
  const stripe = board(wake, 0.073 + i * 0.028, 0.009, 4.9 - i * 0.51, '#b9cbc0',
    x * (1.04 + i * 0.46), 0.012 + i * 0.003, -5.91 - i * 0.57);
  stripe.rotation.y = -x * (0.076 + i * 0.07);
  stripe.castShadow = false;
}
ferry.add(wake);
H.scene.add(ferry);

H.onStep((time) => {
  const move = smooth(0.35, 5.7, time);
  railway.pose(0.28 + 0.47 * move, time);
  const fraction = 0.22 + move * 0.53;
  const p = ferryCurve.getPointAt(fraction), v = ferryCurve.getTangentAt(fraction);
  ferry.position.set(p.x, Math.sin(time * 2.3) * 0.027, p.z);
  ferry.rotation.y = Math.atan2(v.x, v.z);
  flag.rotation.y = Math.sin(time * 2.38) * 0.17;
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const settled = 1 - smooth(4.74, 5.89, time);
  const tilt = smooth(0.08, 1.62, time) * settled;
  const glide = smooth(1.25, 5.15, time) * settled;
  // MapLibre bearing 166° 对应纸景从南向量起算的反向方位角。
  const yaw = THREE.MathUtils.degToRad(194 - 8 * tilt + 4 * glide);
  const down = THREE.MathUtils.degToRad(64 - 16 * tilt);
  // 开场/收尾距离对齐 2D 镜头（center [103.925,51.605]、zoom 9.86、scale 255），中段仍推近到 102。
  const dist0 = matchDistance(frame, 9.86, 51.605, 255);
  const push = (25 * tilt + 5 * glide) / 30;
  const distance = dist0 + (102 - dist0) * push;
  target.set(6.4 * glide, 1.0 * tilt, 4.5 * glide);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * distance,
    target.y + Math.sin(down) * distance, target.z + Math.cos(yaw) * Math.cos(down) * distance);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowAt);
  }
  const engine = railway.engine.position;
  setFocus(engine.x, 1.35, engine.z - 2.2);
});
startBuiltPanorama(H, 5.97, ground, project);
