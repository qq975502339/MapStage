import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, loadRailwayStory, matchDistance, projectRailway, smooth,
  startBuiltPanorama } from './railway-paper.mjs';

// ── 身份卡（按旁白：1904 年日俄战争旅顺口要塞与军港）────────────────────────────
// 主题年代：1904 年日俄战争旅顺口（亚瑟港）要塞与军港
// 地点地貌：旅顺口内湾军港，石砌炮台堡垒压住山脊，弧形码头、船坞与红砖仓库沿湾排开
// 季节天气：初春黄昏，海面暮霭，炮烟与炊烟斜斜压着港口
// 时段光线：落日贴海，低角度暖橙主光从西侧斜射；暮紫冷影与紫灰天空，港灯与舰窗透出暖光
// 主色：暮紫 #5a4f6e · 铁青舰体 #3a4a57 · 砖红 #9c4a38 · 石灰岩 #b9ac97 · 暖灯 #f2c06a
// 建筑材质：红砖仓库（铁皮斜顶）、灰绿顶石墙俄式营房、石砌炮台与胸墙、木栈桥码头、灯塔
// 标志与主角：铁甲舰（铁青舰体、双烟囱冒烟）、炮台与舰炮闪光烟团、码头吊车、货箱、暖窗灯
// 镜头运动：2D 对位（yaw 0°、64°）后环绕内湾（yaw 0°→-16°），俯角降到 50° 推近到 104，焦点压在要塞与舰船之间
// ─────────────────────────────────────────────────────────────────────────────
const data = await loadRailwayStory();
const C = {
  ground: '#9c8d95', light: '#f6ddc0', ink: '#241d2a', rust: '#a34a36',
  stone: '#b3a693', rock: '#655c6c', rail: '#4b3a3a', river: '#2c3f68',
  deck: '#7a5a48', ochre: '#d39a5a', cream: '#f0e2cc', moss: '#5d5a58',
  ridge: ['#463e5c', '#5a506c', '#736682', '#948298'],
  brick: '#9c4a38', slate: '#475250', lamp: '#f2c06a', iron: '#2f3d4d',
};
const bounds = { x0: -88, x1: 88, z0: -94, z1: 94 };
const H = createHarness({
  bounds, ground: C.ground, stock: '#e9dfd8', autoOpen: false,
  view: { target: [0, 0, 0], dist: 108, pitch: 50, yaw: -16, fov: 28, closer: 1.06 },
  focus: [4, 1.5, -6],
  light: { key: '#ffd0a0', keyIntensity: 2.9, keyDir: [0.78, 0.44, 0.48], fill: '#8a90d0',
    fillIntensity: 1.7, fillDir: [-0.5, 0.5, 1.0], sky: '#d99a8c', ground: '#443a54',
    skyIntensity: 0.55, leak: '#33203a', mapSize: 2048, shadowExtent: 58 },
  lens: { haze: '#cd9aa0', hazeStart: 22, hazeEnd: 78, hazeAmount: 0.32, focusBand: 0.30, ramp: 0.32,
    maxBlur: 16, nearGain: 1.05, tint: [1.0, 0.99, 1.025], saturation: 1.0, greenDesat: 0.2,
    exposure: 0.88, contrast: 1.17, vignette: 0.09, vignetteColor: '#170f24' },
});
const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, card, printStone } = parts;
const project = projectRailway([121.26, 38.787], 660);
const waterColor = P2.mix(C.river, '#5f6294', 0.34);
const rand = P2.rng(1904);
// 岸线：去掉自交的狭窄湾口，保留一条干净的单向内湾岸线（南向开口，镜头左下方全是海面）
const shore = [
  [121.190, 38.705], [121.201, 38.731], [121.215, 38.753], [121.228, 38.766],
  [121.246, 38.786], [121.262, 38.791], [121.282, 38.796], [121.303, 38.796],
  [121.322, 38.820], [121.40, 38.854],
].map(project);
const shoreline = [[bounds.x0 - 4, bounds.z1 + 4], ...shore, [bounds.x1 + 4, shore.at(-1)[1]]];
const bay = [...shoreline, [bounds.x1 + 4, bounds.z1 + 8], [bounds.x0 - 4, bounds.z1 + 8]];
const route = data.routes.find((item) => item.id === 'smr-rail');
const [north, harbor] = route.via.map((id) => data.sites.find((site) => site.id === id).lngLat);
const mercatorNorth = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const y0 = mercatorNorth(harbor[1]), y1 = mercatorNorth(north[1]);
const railLine = [0, .035, .07, .112].map((offset) => {
  const lat = harbor[1] + offset;
  const lng = THREE.MathUtils.lerp(harbor[0], north[0], (mercatorNorth(lat) - y0) / (y1 - y0));
  return project([lng, lat]);
});

const ground = H.printGround(({ g, X, Z, ppu, rnd, washes, water, line, torn, bandOf }) => {
  washes(['#7b6f82', '#8a7d88', '#a89494', '#c7ab9b']);
  // 暮色里的山坡等高线
  for (const [x, z, r] of [[-28, -24, 22], [26, -27, 21], [-26, 18, 14], [44, -8, 17]]) {
    for (let k = 0; k < 4; k++) {
      const contour = Array.from({ length: 45 }, (_, i) => {
        const a = i / 44 * Math.PI * 2;
        const f = r - k * 2.3 + Math.sin(a * 3.1 + 1) * 1.9;
        return [x + Math.cos(a) * f, z + Math.sin(a) * f * (0.59 + k * 0.035)];
      });
      line(contour, 0.095, 'rgba(64, 50, 62, .32)');
    }
  }
  const inside = water(bay, { colors: [waterColor, P2.shade(waterColor, -0.16)], rim: null,
    markColor: 'rgba(236, 186, 136, .34)', density: 0.55, flow: 0.05 });
  line(shoreline, 0.47, '#c2a48c');
  line(shoreline, 0.14, P2.rgba(C.light, 0.85));
  // 落日在水面拉出的一道暖金反光
  for (let i = 0; i < 26; i++) {
    const z = -8 + i * 1.35, w = 1.6 + rnd() * 2.4, x = 5.5 + Math.sin(i * 0.7) * 2.4;
    g.strokeStyle = P2.rgba(i % 3 ? '#f6c78a' : '#f9dfa8', 0.30 + rnd() * 0.24);
    g.lineWidth = ppu * (0.10 + rnd() * 0.07);
    g.beginPath(); g.moveTo(X(x - w), Z(z)); g.quadraticCurveTo(X(x), Z(z - 0.25), X(x + w), Z(z)); g.stroke();
  }
  const waterfront = [[-29, -12.8], [-19, -15.8], [-9, -17.1], [0.8, -12.8], [8.2, -7.7],
    [15.6, -9.2], [25.2, -13], [32.1, -16.5]];
  const streets = [waterfront, [[-18, -28], [-15, -24], [-12, -20], [-9, -17.1]],
    [[3, -29], [4.6, -22.3], [5.1, -16.2], [8.2, -7.7]],
    [[24, -24.4], [21.5, -18], [18.5, -14.3], [15.6, -9.2]]];
  for (const street of streets) {
    torn(bandOf(street, 0.82), '#b4957f', 'rgba(240, 208, 170, .5)');
    line(street, 0.11, 'rgba(70, 52, 58, .4)');
  }
  // 码头货场铺装
  for (const [gx, gz] of [[-18, -18], [7, -12], [23, -15], [-16, 6]]) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        const x = gx + col * .86, z = gz + row * .59;
        if (inside(x, z)) continue;
        g.fillStyle = row % 2 ? 'rgba(112, 88, 84, .34)' : 'rgba(226, 194, 156, .58)';
        g.fillRect(X(x + (row % 2) * .4), Z(z), ppu * .7, ppu * .34);
      }
    }
  }
  // 港区一小段专用线（只画在城区一侧，避免一条长直线穿过整张底纸）
  const yard = railLine.filter(([, z]) => z > -30);
  line(yard, 0.4, 'rgba(92, 60, 54, .86)');
  g.beginPath();
  g.strokeStyle = C.light;
  g.setLineDash([0.24 * ppu, 0.55 * ppu]);
  g.lineWidth = 0.09 * ppu;
  yard.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
  g.stroke();
  g.setLineDash([]);
});

// ── 暮紫山丘与两处炮台高地 ──────────────────────────────────────────────────
const hills = [[-34, -28, 27, 12], [-15, -35, 26, 12], [5, -40, 22, 10.5], [24, -31, 22, 11.5],
  [43, -23, 26, 13], [-33, 13, 16, 9], [-29, 26, 16, 7.5], [34, -15, 16, 7.2]];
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
      }, P2.shade(color, -0.12), { depth: 0.34, rim: 0.15 });
    },
  })), { yaw: (rand() - 0.5) * 0.34, res: 0.66 });
}

// ── 红砖仓库：拱窗 + 铁皮斜顶 ───────────────────────────────────────────────
const brickWall = (lit = true) => (P) => {
  P.fill(C.brick);
  P.marks('brick', { color: C.ink, alpha: 0.34, size: 0.11 });
  const { x0, w, h } = P.box;
  P.layer((g) => P2.draw2.rect(g, x0 + 0.14, 0.08, w - 0.28, 0.5), P2.shade(C.brick, -0.2), { depth: 0.3 });
  const n = Math.max(2, Math.floor(w / 1.35));
  for (let i = 0; i < n; i++) {
    const wx = x0 + (i + 0.5) * w / n - 0.26;
    P.layer((g) => P2.draw2.rect(g, wx, h * 0.52, 0.52, 0.62), lit && i % 2 === 0 ? C.lamp : '#382c36', { depth: 0.36 });
    P.layer((g) => P2.draw2.rect(g, wx + 0.07, h * 0.55, 0.38, 0.5), lit && i % 2 === 0 ? '#f9dea0' : '#4a3c44', { depth: 0.2 });
  }
};
for (const [x, z, w, d, yaw] of [[-17.6, -19.4, 4.6, 2.8, -.48], [9.6, -18.2, 5.6, 3.3, .12], [25.6, -12.9, 4.2, 2.7, -.27], [-15.8, 8.2, 3.8, 2.4, -.36]]) {
  const store = boxFold({ w, d, wallH: 2.5, roofH: .92, paper: H.paper,
    paints: { front: brickWall(true), gable: brickWall(false), roof: printStone(C.slate) } });
  H.popup(null, null, { x, z, yaw, node: store, height: 3.42, level: true });
}
// ── 石墙俄式营房：灰绿铁皮顶 + 暖窗 ─────────────────────────────────────────
const stoneWall = (roofTint) => (P) => {
  P.fill('#a99a86');
  P.marks('brick', { color: '#4a3c3a', alpha: 0.3, size: 0.12 });
  const { x0, w, h } = P.box;
  const n = Math.max(1, Math.floor(w / 1.25));
  for (let i = 0; i < n; i++) {
    const wx = x0 + (i + 0.5) * w / n - 0.24;
    P.layer((g) => P2.draw2.rect(g, wx, h * 0.42, 0.48, 0.72), '#3c3444', { depth: 0.3 });
    P.layer((g) => P2.draw2.rect(g, wx + 0.08, h * 0.47, 0.32, 0.54), C.lamp, { depth: 0.2 });
  }
};
for (const [x, z, w, d, yaw, roof] of [[-22.4, -13.6, 4.2, 2.6, -0.42, '#525c48'], [-8.6, -12.2, 3.8, 2.7, -0.18, '#4a5550'],
  [3.6, -9.4, 3.6, 2.5, 0.22, '#515a4c'], [15.4, -6.6, 3.4, 2.3, -0.34, '#4a5550'], [22.4, -17.2, 3.8, 2.5, 0.2, '#515a4c']]) {
  const barracks = boxFold({ w, d, wallH: 2.35, roofH: 0.86, paper: H.paper,
    paints: { front: stoneWall(roof), gable: printStone('#94866f'), roof: printStone(roof) } });
  H.popup(null, null, { x, z, yaw, node: barracks, height: 3.21, level: true });
}
// ── 石砌炮台（山顶要塞）与第二炮台 ───────────────────────────────────────────
function bastion(px, pz, yaw, scale = 1) {
  const fort = new THREE.Group();
  fort.position.set(px, 0, pz);
  fort.rotation.y = yaw;
  fort.scale.setScalar(scale);
  H.scene.add(fort);
  board(fort, 8.4, 0.18, 3.8, C.stone, 0, 0.14, 0);
  for (const [x, z, w, d] of [[0, 1.66, 8.4, 0.34], [0, -1.62, 8.4, 0.34], [-4.05, 0, 0.32, 3.2], [4.05, 0, 0.32, 3.2]]) {
    board(fort, w, 1.02, d, C.rock, x, 0.62, z);
  }
  const face = card(P2.shape.rect(8.44, 1.05), printStone(C.stone), 402);
  face.position.set(0, 0.14, 1.86);
  fort.add(face);
  for (let i = 0; i < 13; i++) board(fort, 0.30, 0.26, 0.34, C.stone, -3.9 + 0.65 * i, 1.20, 1.68);
  // 胸墙后的火炮与旗帜
  for (const x of [-2.2, 1.4]) {
    board(fort, 0.24, 0.34, 1.5, '#3a3540', x, 1.36, 1.2);
    board(fort, 0.34, 0.34, 0.42, '#2e2a34', x, 1.34, 0.42);
  }
  board(fort, 0.09, 2.3, 0.09, '#3c3038', 3.3, 2.1, -0.9);
  const flag = card([[0, 0], [0.95, 0.10], [0.92, 0.58], [0, 0.5]], (P) => P.fill(C.cream), 440);
  flag.position.set(3.3, 2.72, -0.9);
  fort.add(flag);
  return { fort, flag };
}
const fortA = bastion(17.4, -15.6, 0.23, 1.16);
const fortB = bastion(-25.4, -20.6, -0.30, 0.86);
// 灯塔（岬角）
const lighthouse = new THREE.Group();
lighthouse.position.set(33.6, 0, -12.2);
H.scene.add(lighthouse);
const lampStone = parts.stock('#b6a892');
for (let i = 0; i < 3; i++) {
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.62 - i * 0.08, 0.72 - i * 0.08, 1.35, 10), lampStone);
  ring.position.y = 0.68 + i * 1.32; ring.castShadow = ring.receiveShadow = true; lighthouse.add(ring);
}
const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.62, 10), parts.stock('#f6c46a'));
lantern.position.y = 4.24; lighthouse.add(lantern);
const cap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.78, 10), parts.stock('#4a3c44'));
cap.position.y = 4.95; cap.castShadow = true; lighthouse.add(cap);

// ── 左侧坡地：暮色树丛与营帐，填住空旷的坡面 ─────────────────────────────────
const duskTrees = ['#39334a', '#443c54', '#342f44'].map((color, i) => {
  const pts = P2.shape.mound(P2.rng(880 + i), { w: 1.5 + i * 0.16, h: 3.3 + (i % 2) * 0.6, lobes: 6, depth: 0.16 });
  const materials = H.printed(pts, (P) => {
    P.fill(color);
    P.layer((g) => P2.draw2.rect(g, -0.1, 0, 0.2, 1.0), '#2c2636', { depth: 0.4 });
    P.marks('leaf', { color: P2.shade(color, 0.34), alpha: 0.7, size: 0.16, density: 0.8 });
    P.marks('dot', { color: '#c9a06a', alpha: 0.3, size: 0.06, density: 0.4 });
  });
  return { pts, materials };
});
for (const [gx, gz] of [[-18.4, 0.8], [-17.6, 11.2], [-13.2, 3.4], [-21.4, 8.6], [-30, 12], [-36, -4]]) {
  for (let i = 0; i < 4; i++) {
    const x = gx + (rand() - 0.5) * 5.0, z = gz + (rand() - 0.5) * 4.2;
    const tree = duskTrees[i % duskTrees.length];
    H.popup(tree.pts, null, { x, z, cross: true, materials: tree.materials, scale: 0.62 + rand() * 0.42, sway: 0.12 });
  }
}
const tentShape = [[-1.15, 0], [0, 1.55], [1.15, 0]];
const tentPrint = (P) => {
  P.fill('#9c8c88');
  P.layer((g) => P2.draw2.rect(g, -1.15, 0, 2.3, 0.2), '#5c4e52', { depth: 0.3 });
  P.layer((g) => { g.moveTo(0, 1.55); g.lineTo(0.44, 0); g.lineTo(-0.52, 0); g.closePath(); }, '#b5a299', { depth: 0.3 });
};
for (const [x, z, yaw, s] of [[-19.2, 4.2, 0.3, 0.95], [-17.2, 2.6, -0.2, 1.05], [-20.6, 10.2, 0.5, 0.86], [-13.6, 5.2, 0.1, 0.9], [-12.6, -4.2, 0.2, 0.94], [-10.2, 2.0, -0.25, 0.88]]) {
  H.popup(tentShape, tentPrint, { x, z, yaw, cross: 'half', scale: s, res: 0.7 });
}
// ── 码头、吊车、货箱与灯柱 ─────────────────────────────────────────────────
const docks = new THREE.Group();
H.scene.add(docks);
for (const [x, z, w, d] of [[-10.5, 6.2, 2.2, 5.6], [-6.2, 1.0, 1.7, 4.5], [8.4, -4.4, 5.3, 1.78]]) {
  for (let i = 0; i < Math.round(d / 0.5); i++) board(docks, w, 0.1, 0.42, i % 3 ? '#79594a' : '#63483d', x, 0.27, z - d / 2 + (i + 0.5) * d / Math.round(d / 0.5));
  for (const dx of [-w * 0.40, w * 0.40]) for (const dz of [-d * 0.39, 0, d * 0.39]) board(docks, 0.19, 0.46, 0.19, '#4f3a36', x + dx, 0.16, z + dz);
}
for (const [x, z, yaw, base] of [[-12.1, -11.5, .18, 0], [-7.8, -9.9, .26, 0],
  [8.7, -5.2, -.18, 0], [9.8, -6.2, .09, 0], [-14.5, -14.1, -.25, 0], [23.8, -10.6, -.32, 0],
  [-10.4, 8.5, -.14, .30], [-6.2, 1.6, .22, .30], [-10.6, 4.4, .12, .30]]) {
  const pile = new THREE.Group();
  pile.position.set(x, base, z);
  pile.rotation.y = yaw;
  H.scene.add(pile);
  for (let i = 0; i < 4; i++) {
    const bx = (i % 2 - 0.5) * 0.68, bz = (Math.floor(i / 2) - 0.5) * 0.58;
    board(pile, 0.62, 0.48, 0.56, i === 3 ? C.ochre : '#7c5c48', bx, 0.24 + (i === 3 ? 0.48 : 0), bz);
  }
}
for (const [x, z, yaw, reach] of [[-8.8, 3.0, -.30, 1], [6.8, -5.7, .96, -1]]) {
  const crane = new THREE.Group();
  crane.position.set(x, 0.32, z);
  crane.rotation.y = yaw;
  H.scene.add(crane);
  board(crane, .66, .14, .66, C.rock, 0, .07, 0);
  board(crane, .17, 2.7, .17, '#5a4038', 0, 1.35, 0);
  board(crane, 2.1 * reach, .16, .17, '#5a4038', .7 * reach, 2.68, 0);
  const brace = board(crane, .12, 1.25, .15, C.ochre, .56 * reach, 2.28, 0);
  brace.rotation.z = -.86 * reach;
  board(crane, .048, 1.08, .048, '#332a2e', 1.65 * reach, 2.05, 0);
  board(crane, .32, .34, .33, C.ochre, 1.65 * reach, 1.32, 0);
}
// 暖色灯柱（沿码头）
for (const [x, z] of [[-15.2, -13.4], [-4.6, -9.4], [5.6, -6.2], [13.4, -8.6], [21.4, -11.4], [28.8, -14.4]]) {
  const post = new THREE.Group();
  post.position.set(x, 0, z);
  H.scene.add(post);
  board(post, 0.11, 1.9, 0.11, '#3c3038', 0, 0.95, 0);
  board(post, 0.36, 0.3, 0.36, C.lamp, 0, 2.04, 0);
  board(post, 0.44, 0.07, 0.44, '#3c3038', 0, 2.24, 0);
}
for (const [x, z, color, yaw, scale] of [[-13.9, -13.1, '#3a3444', .45, .64], [-8.2, -12.6, '#4a3c50', .36, .74],
  [4.6, -8.1, '#3a3444', .4, .74], [10.0, -5.5, '#5a3c3c', .11, .69], [16.45, -8.75, '#3a3444', .2, .72]]) {
  const figure = parts.card(
    [[-.34, 0], [-.36, .82], [-.53, .96], [-.50, 1.43], [-.32, 1.69], [-.18, 1.93], [-.30, 2.02],
      [-.19, 2.16], [.27, 2.18], [.35, 2.04], [.20, 1.94], [.34, 1.70], [.48, 1.46], [.51, 1.01],
      [.34, .93], [.40, 0], [.11, 0], [.015, .67], [-.09, 0]],
    (P) => {
      P.fill(C.ink);
      P.layer((g) => P2.draw2.rect(g, -.36, .78, .71, .87), color, { depth: 0.35 });
      P.layer((g) => P2.draw2.ell(g, .01, 1.79, .21, .24), '#c59c78', { depth: 0.34 });
      P.layer((g) => P2.draw2.rect(g, -.26, 1.99, .61, .17), '#2e2836');
    }, 470);
  figure.scale.setScalar(scale);
  figure.rotation.y = yaw;
  figure.position.set(x, 0.02, z);
  figure.castShadow = true;
  H.scene.add(figure);
}

// ── 铁甲舰：铁青舰体 + 锈红水线 + 暖色舷窗 + 双烟囱冒烟 ────────────────────────
function vessel({ x, z, yaw, scale, ink }) {
  const boat = new THREE.Group();
  boat.position.set(x, 0, z);
  boat.rotation.y = yaw;
  boat.scale.setScalar(scale);
  H.scene.add(boat);
  const profile = [[-5.43, 0.06], [-5.69, 0.43], [-5.2, 1.03],
    [-4.11, 1.28], [3.96, 1.28], [5.86, 1.49], [5.0, 0.65], [3.84, 0.15], [-4.70, 0.05]];
  for (const side of [-1, 1]) {
    const hull = card(profile, (P) => {
      P.fill(ink);
      P.layer((g) => P2.draw2.rect(g, -5.5, 0.19, 11.4, 0.21), C.rust, { depth: 0.38 });
      P.layer((g) => P2.draw2.rect(g, -5.5, 0.98, 11.4, 0.105), C.cream, { depth: 0.23 });
      // 一排暖色舷窗
      for (let i = 0; i < 7; i++) {
        P.layer((g) => P2.draw2.rect(g, -3.6 + i * 1.1, 0.70, 0.42, 0.16), C.lamp, { depth: 0.16 });
      }
      P.marks('rivet', { color: '#9fb0bc', alpha: 0.55, size: 0.048, density: 0.55 });
    }, 128 + side);
    hull.position.set(side * 1.12, 0, 0);
    hull.rotation.y = -Math.PI / 2;
    boat.add(hull);
  }
  const deck = card([[-1.16, -4.88], [-0.65, -5.46], [0.65, -5.46], [1.16, -4.88],
    [1.16, 4.04], [0, 5.72], [-1.16, 4.04]], printStone('#3b4354'), 131);
  deck.rotation.x = Math.PI / 2;
  deck.position.y = 1.20;
  boat.add(deck);
  // 沙俄舰队涂装：黑蓝舰体 + 奶白上层建筑 + 赭黄烟囱
  board(boat, 1.67, 0.78, 3.7, '#dfd8c6', 0, 1.64, 0.24);
  board(boat, 1.23, 0.45, 0.7, '#e8e2d2', 0, 2.04, 1.55);
  board(boat, 1.34, 0.095, 0.8, '#222834', 0, 2.30, 1.55);
  for (const sz of [0.24, -1.16]) {
    const stack = board(boat, 0.54, 1.45, 0.52, '#c9a25c', 0, 2.54, sz);
    stack.rotation.x = -0.10;
    board(boat, 0.57, 0.22, 0.54, '#1c2330', 0, 3.26, sz - 0.07);
  }
  for (const z of [-3.85, 3.74]) {
    board(boat, 0.081, 2.0, 0.081, '#2a2630', 0, 2.16, z);
    board(boat, 0.65, 0.073, 0.073, '#2a2630', 0, 2.73, z);
  }
  // 舰艏舰艉主炮
  for (const z of [4.6, -4.5]) board(boat, 0.16, 0.16, 0.9, '#2a2630', 0, 1.56, z);
  const wake = new THREE.Group();
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const ripple = board(wake, 0.087, 0.013, 3.7 - i * 0.43, '#b096a0',
      side * (0.64 + i * 0.35), 0.02, -6.0 - i * 0.43);
    ripple.rotation.y = -side * (0.09 + i * 0.095);
    ripple.castShadow = false;
  }
  boat.add(wake);
  return { boat, x, z, yaw };
}
const ships = [
  vessel({ x: 6.7, z: 12.5, yaw: -0.53, scale: 1.06, ink: '#1b2434' }),
  vessel({ x: 18.4, z: 9.6, yaw: -0.76, scale: 0.78, ink: '#212c3e' }),
  vessel({ x: 18.7, z: 23.3, yaw: -0.70, scale: 0.58, ink: '#263246' }),
  vessel({ x: -17.2, z: 17.4, yaw: 0.92, scale: 0.62, ink: '#1a2332' }),
  vessel({ x: -4.2, z: 19.8, yaw: 0.42, scale: 0.52, ink: '#1f2a3c' }),
  vessel({ x: 28.6, z: 6.2, yaw: -0.88, scale: 0.5, ink: '#222e42' }),
];
// 浮标与系泊灯
for (const [x, z, col] of [[-22, 10, '#a34a36'], [3.2, 8.4, '#d39a5a'], [12.6, 18.4, '#a34a36'], [-9.4, 12.2, '#d39a5a']]) {
  const buoy = new THREE.Group();
  buoy.position.set(x, 0, z);
  H.scene.add(buoy);
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.8, 8), parts.stock(col));
  body.position.y = 0.36; body.castShadow = true; buoy.add(body);
  board(buoy, 0.09, 0.42, 0.09, '#2a2630', 0, 0.95, 0);
}
// 舰烟：持续冒出的灰紫烟团
const smokeShape = P2.shape.mound(P2.rng(88), { w: 3.2, h: 2.7, lobes: 6, depth: 0.24 });
const stacks = ships.map(({ boat, scale }) => {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const puff = card(smokeShape, (P) => {
      P.fill(['#9a8d9a', '#b0a1a8', '#c4b4b4'][i]);
      P.marks('dot', { color: '#5c525e', alpha: 0.26, density: 0.66, size: 0.075 });
    }, 560 + i);
    puff.castShadow = false;
    H.scene.add(puff);
    out.push(puff);
  }
  return { boat, scale, puffs: out };
});
// 炮口闪光与烟团
const flashShape = [[-0.48, 0], [-1.19, 0.58], [-0.53, 0.65], [-0.76, 1.54],
  [-0.10, 1.16], [0.18, 2.05], [0.52, 1.09], [1.21, 1.28], [0.76, 0.50], [1.35, 0.39], [0.43, 0]];
const flashes = [[21.4, -12.6, 0.72], [-16.2, -16.8, 1.52], [19.2, -11.4, 2.42]].map(([x, z, at], i) => {
  const flash = card(flashShape, (P) => {
    P.fill('#d98a48');
    P.layer((g) => P2.draw2.ell(g, 0.17, 0.53, 0.48, 0.78), '#fbe2a0', { depth: 0.25 });
  }, 415 + i);
  flash.position.set(x, 1.3, z);
  H.scene.add(flash);
  const plume = Array.from({ length: 3 }, (_, j) => {
    const cloud = card(smokeShape, (P) => {
      P.fill(['#8f8494', '#a4979f', '#b9a9aa'][j]);
      P.marks('dot', { color: '#5a505c', alpha: 0.3, density: 0.7, size: 0.075 });
    }, 510 + i * 3 + j);
    H.scene.add(cloud);
    return cloud;
  });
  return { x, z, at, flash, plume };
});

H.onStep((time) => {
  ships.forEach(({ boat, x, z, yaw }, i) => {
    const drift = smooth(0.35, 4.0, time) * (i === 3 ? 0.42 : 1.5 - i * 0.34);
    boat.position.set(x + Math.sin(yaw) * drift, Math.sin(time * 1.8 + i) * 0.022, z + Math.cos(yaw) * drift);
  });
  stacks.forEach(({ boat, scale, puffs }, si) => {
    const tx = boat.position.x + Math.sin(boat.rotation.y) * (-0.05), tz = boat.position.z + Math.cos(boat.rotation.y) * (-0.05);
    puffs.forEach((puff, i) => {
      const f = (time * 0.34 + i / puffs.length + si * 0.17) % 1;
      puff.position.set(tx - f * 2.6 * scale + Math.sin(f * 5 + si) * 0.3, 3.4 * scale + f * 4.2, tz - f * 1.7);
      puff.rotation.y = 0.15 + f * 0.6;
      puff.scale.setScalar(Math.sin(Math.PI * f) * (0.6 + f * 0.9) * scale);
    });
  });
  for (const { x, z, at, flash, plume } of flashes) {
    const phase = (time - at) / 0.5;
    flash.visible = phase > 0 && phase < 1;
    if (flash.visible) flash.scale.setScalar(Math.sin(phase * Math.PI) * 1.7);
    plume.forEach((cloud, i) => {
      const p = (time - at - i * 0.12) / 1.6;
      cloud.visible = p > 0 && p < 1;
      if (!cloud.visible) return;
      cloud.position.set(x + p * (1.2 + i * 0.66), 1.5 + p * 4.8 + i * 0.52, z - i * 0.5 - p * 0.9);
      cloud.rotation.y = 0.19 + i * 0.26;
      cloud.scale.setScalar(Math.sin(Math.PI * p) * (1.0 + i * 0.15));
    });
  }
  fortA.flag.rotation.y = Math.sin(time * 2.2) * 0.22;
  fortB.flag.rotation.y = Math.sin(time * 2.0 + 1.2) * 0.2;
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const sweep = smooth(0, 1.40, time) * (1 - smooth(3.32, 4.44, time));
  const down = THREE.MathUtils.degToRad(64 - 14 * sweep);
  // 环绕内湾：yaw 从 0° 转到 -22°，机位压向湾头要塞
  const yaw = THREE.MathUtils.degToRad(-16 * sweep);
  // 开场/收尾距离对齐 2D 镜头（center [121.26,38.787]、zoom 11.8、scale 660），中段推近到 104
  const dist0 = matchDistance(frame, 11.8, 38.787, 660);
  const distance = dist0 + (104 - dist0) * sweep;
  target.set(9.0 * sweep, 1.4 * sweep, -8.0 * sweep);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * distance,
    target.y + Math.sin(down) * distance, target.z + Math.cos(yaw) * Math.cos(down) * distance);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowTarget);
  }
  setFocus(6.7, 1.4, -2.0);
});
startBuiltPanorama(H, 4.45, ground, project);
