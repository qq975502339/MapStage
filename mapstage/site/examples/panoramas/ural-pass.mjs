import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, createRailway, loadRailwayStory, matchDistance, projectRailway, railwayLens,
  railwayLight, railwayPalette, railwayStock, smooth, startBuiltPanorama, waterInk } from './railway-paper.mjs';
import { paperDressing } from './paper-dressing.mjs';

// 1890 年代乌拉尔山口的示意纸景。路线和对位点取自同一份 story。
// 奶油卡纸底图、灰绿层山、铜红蒸汽机车，暖侧光从西北侧过来。
// 28° 镜头接住既有布景，再移向列车与纸桥。
const data = await loadRailwayStory();
const paper = data.look.paperPalette;
const C = railwayPalette(paper);
const bounds = { x0: -85, x1: 85, z0: -78, z1: 70 };
const H = createHarness({
  bounds, ground: C.ground, stock: railwayStock, autoOpen: false,
  view: { target: [0, 0, 0], dist: 102, pitch: 47, yaw: -10, fov: 28, closer: 1.06 },
  focus: [0, 2, 0],
  light: { ...railwayLight, leak: paper.shadow },
  lens: railwayLens,
});
const { P2 } = H;
const waterColor = waterInk(P2, C.river);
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
const rand = P2.rng(1081);
const pathDistance = (x, z, points) => Math.min(...points.map(([px, pz]) => Math.hypot(x - px, z - pz)));

const ground = H.printGround(({ g, X, Z, ppu, washes, torn, bandOf, water, line, drifts }) => {
  washes(['#b7b087', '#afa883', '#ccc29b', '#efe1b9']);
  for (const [x, z, w, d] of [[-27, -21, 33, 18], [31, -25, 37, 20], [19, 16, 24, 12], [-26, 23, 29, 17]]) {
    for (let k = 0; k < 4; k++) {
      const outline = Array.from({ length: 54 }, (_, i) => {
        const a = i * Math.PI * 2 / 53;
        const undulation = 1 + 0.10 * Math.cos(3 * a + k * 0.2) + 0.068 * Math.sin(7 * a);
        return [x + Math.cos(a) * (w - 2.2 * k) * undulation, z + Math.sin(a) * (d - k * 1.5) * undulation];
      });
      if (k === 0) torn(outline, 'rgba(111,123,83,.12)');
      line(outline, 0.085, 'rgba(113,91,62,.34)');
    }
  }
  const banks = bandOf(riverPlan, 2.85);
  water(banks, { rimPts: bandOf(riverPlan, 3.3), deepPts: bandOf(riverPlan, 1.47),
    colors: [waterColor, P2.shade(waterColor, -0.11)], rim: '#c6b690',
    markColor: 'rgba(221,230,206,.66)', density: 0.9, flow: 1.22 });
  const stationRoad = [[-44, 7], [-30, 4.2], [-22, 4.9], [-16, 4.6], [-7.5, 1.4], [-1.5, -1.1]];
  torn(bandOf(stationRoad, 1.6), '#c8b791', 'rgba(244,232,207,.53)');
  line(stationRoad, 0.11, 'rgba(129,99,66,.33)');
  for (const [x, z, w, d] of [[-17.1, 2.0, 6.5, 4.6], [-8.3, 0.8, 4.7, 2.8], [21.2, -13.9, 4.8, 3.8]]) {
    torn([[x - w / 2, z - d / 2], [x + w / 2, z - d * .44], [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2]], '#cebea0');
  }
  line(plan, 2.08, '#b49a72');
  line(plan, 0.65, C.rust);
  g.strokeStyle = C.light;
  g.lineWidth = 0.14 * ppu;
  for (let i = 0; i < span.length; i += 3) {
    const p = span[i], v = curve.getTangentAt(i / (span.length - 1));
    g.beginPath(); g.moveTo(X(p.x + v.z * 0.76), Z(p.z - v.x * 0.76));
    g.lineTo(X(p.x - v.z * 0.76), Z(p.z + v.x * 0.76)); g.stroke();
  }
  drifts((x, y) => {
    g.strokeStyle = 'rgba(88,102,72,.34)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 1.6, y - 4); g.lineTo(x + 1, y - 2); g.stroke();
  }, { n: 5200, inside: 0.43, outside: 0.04 });
});

const parts = createPaperParts(H, C);
const { board, printStone } = parts;
const dress = paperDressing(H, C, parts);

// Three to four cut layers give each slope a front, a darker fold and a higher ridge.
const ridges = [[-37, -17, 22, 12], [-22, -24, 26, 13], [-5, -30, 24, 12],
  [15, -30, 27, 15], [31, -23, 27, 13], [50, -13, 24, 11],
  [-34, 21, 17, 8], [-16, 21, 14, 5.6], [15, 23, 18, 7.5], [34, 11, 20, 7.8]];
for (const [x, z, w, h] of ridges) {
  const a = rand() - 0.5;
  const outline = [[-w * 0.51, 0], [-w * 0.41, h * 0.19], [-w * 0.33, h * 0.27],
    [-w * 0.22, h * 0.61], [-w * 0.16, h * 0.65], [-w * 0.06, h * 0.91],
    [w * a * 0.23, h], [w * 0.10, h * 0.82], [w * 0.21, h * 0.69],
    [w * 0.30, h * 0.34], [w * 0.43, h * 0.24], [w * 0.53, 0]];
  H.stack(x, z, C.ridge.map((color, i) => ({
    pts: outline.map(([px, py]) => [px * (1.04 - i * 0.105), py * (1 - i * 0.16)]),
    d: i * 1.05, dx: (i - 1) * 0.58,
    paint: (P) => {
      P.fill(color);
      P.marks('hatch', { color: '#72664d', alpha: 0.19, density: 0.44, size: 0.10, angle: -0.4 });
      P.layer((g) => {
        g.moveTo(-w / 3, 0); g.lineTo(-w / 6, h * 0.40); g.lineTo(0, h * 0.31);
        g.lineTo(w / 4, h * 0.48); g.lineTo(w / 3, 0); g.closePath();
      }, P2.shade(color, -0.13), { depth: 0.44, rim: 0.14 });
    },
  })), { yaw: -0.15 + rand() * 0.30, res: 0.64 });
}

function pineShape(w, h) {
  return [[-w * 0.09, 0], [w * 0.09, 0], [w * 0.09, h * 0.17], [w / 2, h * 0.22],
    [w * 0.31, h * 0.47], [w * 0.39, h * 0.45], [w * 0.21, h * 0.69],
    [w * 0.26, h * 0.67], [0, h], [-w * 0.24, h * 0.66], [-w * 0.16, h * 0.71],
    [-w * 0.38, h * 0.47], [-w * 0.28, h * 0.50], [-w / 2, h * 0.24], [-w * 0.09, h * 0.18]];
}
const pines = C.pine.map((color, i) => {
  const w = 2.8 + i * 0.24, h = 4.7 + (i % 3) * 0.74;
  const points = pineShape(w, h);
  const paint = (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -w * 0.063, 0.04, w * 0.126, h * 0.67), '#79503a', { depth: 0.55 });
    for (let row = 0; row < 3; row++) {
      const y = h * (0.23 + row * 0.19), a = w * (0.46 - row * 0.10);
      P.layer((g) => {
        g.moveTo(-a, y); g.quadraticCurveTo(-a * 0.57, y + h * 0.12, 0, y + h * 0.32);
        g.quadraticCurveTo(a * 0.55, y + h * 0.11, a, y - 0.05);
        g.quadraticCurveTo(0, y + h * 0.04, -a, y); g.closePath();
      }, P2.shade(color, 0.13 + row * 0.08), { depth: 0.62, rim: 0.12 });
    }
    P.marks('tick', { color: '#c5b485', alpha: 0.34, size: 0.045, density: 0.48, angle: 0.8 });
  };
  return { points, materials: H.printed(points, paint) };
});
const groves = [[-38, -6], [-23, -9], [-13, -9], [6, -12], [16, -17], [30, -16],
  [43, -7], [-25, 16], [-16, 9], [14, 9], [24, 10], [43, 14], [-5, 22], [6, 23]];
for (const [gx, gz] of groves) {
  for (let i = 0; i < 7; i++) {
    const x = gx + (rand() - 0.5) * 10, z = gz + (rand() - 0.5) * 8;
    if (pathDistance(x, z, plan) < 3.7 || pathDistance(x, z, riverPlan) < 3.5) continue;
    const tree = pines[(i + Math.floor(rand() * 4)) % 4];
    H.popup(tree.points, null, { x, z, cross: true, materials: tree.materials, scale: 0.65 + rand() * 0.55, sway: 0.30 });
  }
}
for (let i = 0; i < 55; i++) {
  const [gx, gz] = groves[i % groves.length];
  const x = gx + (rand() - 0.5) * 13, z = gz + (rand() - 0.5) * 12;
  if (pathDistance(x, z, plan) < 1.7 || pathDistance(x, z, riverPlan) < 2.8) continue;
  const rock = i % 3 === 0, w = 1.4 + rand() * 1.42, h = 0.62 + rand() * 0.9;
  const outline = P2.shape.mound(rand, { w, h, lobes: rock ? 4 : 6, depth: 0.27 });
  H.popup(outline, printStone(rock ? C.rock : C.pine[i % 4]), {
    x, z, res: 0.58, effects: 0, sway: rock ? 0 : 0.34,
  });
}

const stationPaint = (P) => {
  P.fill('#b48760');
  P.marks('brick', { color: C.ink, alpha: 0.31, size: 0.09 });
  for (const x of [-2.01, -0.99, 0.42, 1.44]) {
    P.layer((g) => P2.draw2.rect(g, x, 1.01, 0.63, 0.76), C.cream, { depth: 0.65 });
    P.layer((g) => P2.draw2.rect(g, x + 0.095, 1.10, 0.44, 0.59), '#424f48', { depth: 0.25 });
  }
};
for (const [x, z, w, d, yaw] of [[-15, 1, 6.4, 3.6, -0.27], [-21, 3.4, 3.4, 2.6, -0.41], [20, -15, 3.8, 2.6, -0.18]]) {
  const station = boxFold({ w, d, wallH: 2.55, roofH: 0.96, paper: H.paper,
    paints: { front: stationPaint, gable: printStone('#a97c58'), roof: printStone('#8d503b') } });
  H.popup(null, null, { x, z, yaw, node: station, height: 3.6, level: true });
}
// 山口货场与集木地。工作平台、木料和人物沿轨道外缘，露出通往车站的小路。
dress.deck(-15.9, 4.75, 1.45, 8.1, Math.PI / 2 - 0.18, 0.21);
dress.crates(-13.25, 3.0, -0.16, 0, 5);
dress.crates(-8.9, 2.65, 0.32);
dress.crates(17.5, -13.2, -0.18, 0, 3);
dress.timber(-24.25, 3.4, 1.18, 2.5);
dress.timber(-23.2, 4.6, 1.18, 2.1);
dress.timber(21.65, -12.0, -1.15, 2.6);
dress.fence([[-25.5, 5.8], [-23.9, 5.6], [-22.3, 5.2], [-20.5, 4.9]]);
dress.fence([[17.5, -11.2], [19.7, -11.6], [22, -12.05], [23.8, -12.3]], 0.66);
for (const [x, z, color, yaw, scale] of [[-17.5, 4.2, C.rust, 0.37, 0.82], [-14.7, 4.25, C.coach[0], 0.78, 0.90],
  [-10.9, 3.9, C.coach[2], -0.15, 0.83], [-22.4, 5.35, C.ochre, 0.26, 0.72], [16.2, -12.0, C.coach[0], 0.09, 0.85]]) {
  dress.person(x, z, color, yaw, scale);
}
for (const [gx, gz] of [[-33, 12], [-20, 10], [-7, 17], [1.6, -11], [15, 7.5], [26, -5.5], [34, -13]]) {
  for (let i = 0; i < 5; i++) {
    const x = gx + (rand() - 0.5) * 6.1, z = gz + (rand() - 0.5) * 3.7;
    if (pathDistance(x, z, plan) > 2.2 && pathDistance(x, z, riverPlan) > 3.3) {
      dress.scrub(x, z, i % 4, 0.65 + rand() * 0.57, rand() - 0.5);
    }
  }
}
for (const [x, z, yaw, scale] of [[-7, 14.4, .18, 1.30], [-6, 17.8, -.16, 1.1], [9.1, 13.3, -.66, 1.16],
  [10.3, 8.9, -.54, .96], [6.9, 3.3, -.73, .67], [-12.4, -8.7, .62, .94], [13.9, -10.2, -.38, 1.24]]) {
  if (pathDistance(x, z, riverPlan) >= 2.8 && pathDistance(x, z, plan) > 2.4) dress.rockBank(x, z, yaw, scale);
}
for (const t of [bridgeAt - 0.058, bridgeAt + 0.057]) {
  const p = curve.getPointAt(t), direction = curve.getTangentAt(t);
  const footing = dress.prop(p.x, p.z, Math.atan2(direction.x, direction.z));
  board(footing, 2.20, 0.27, .62, C.rock, 0, .13, 0);
  board(footing, 2.07, 0.09, .58, C.stone, 0, .30, 0);
}
dress.flock({ x: -22, y: 7.2, z: -14, dx: 3.0, dz: .22, count: 4, scale: .48 });

const railway = createRailway(H, curve, C, parts, { bridgeAt });
H.onStep((time) => railway.pose(0.26 + smooth(0.65, 6.9, time) * 0.49, time));

const shadowTarget = new THREE.Vector3();
H.setCameraController((t, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const settled = 1 - smooth(6.45, 7.82, t);
  const tilt = smooth(0, 1.55, t) * settled;
  const glide = smooth(1.7, 6.8, t) * settled;
  const yaw = THREE.MathUtils.degToRad(0 - 13 * tilt + 4 * glide);
  const down = THREE.MathUtils.degToRad(64 - 17 * tilt);
  // 开场距离按 2D 镜头（center [59.67,55.17]、zoom 9.85、scale 255）反算，叠化首帧与地图同尺度同中心；
  // 之后仍按原节奏推近到 90，片尾回到同一视角再淡出。
  const dist0 = matchDistance(frame, 9.85, 55.17, 255);
  const push = (22 * tilt + 9 * glide) / 31;
  const dist = dist0 + (90 - dist0) * push;
  target.set(7.5 * glide, 0.7 * tilt, -1.9 * glide);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * dist,
    target.y + Math.sin(down) * dist, target.z + Math.cos(yaw) * Math.cos(down) * dist);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowAt);
  }
  const engine = railway.engine.position;
  setFocus(engine.x, 1.35, engine.z);
});
startBuiltPanorama(H, 7.9, ground, project);
