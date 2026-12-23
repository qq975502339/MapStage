import * as THREE from 'three';
import { createHarness } from 'papercraft/template/harness.js';
import { boxFold } from 'papercraft/lib/paperkit-3d.js';
import { createPaperParts, loadRailwayStory, matchDistance, projectRailway, railwayLens, railwayLight,
  railwayPalette, railwayStock, smooth, startBuiltPanorama, waterInk } from './railway-paper.mjs';
import { paperDressing } from './paper-dressing.mjs';

// 旅顺港历史段落的示意纸景。港口轮廓取自同段 2D 底图，灰绿山层围住内湾，
// 蓝灰舰船与岸上琥珀色纸片闪光形成对比。28° 镜头从 64° 俯角接入，移到 49° 再返回。
const data = await loadRailwayStory();
const paper = data.look.paperPalette;
const C = railwayPalette(paper);
const bounds = { x0: -88, x1: 88, z0: -94, z1: 94 };
const H = createHarness({
  bounds, ground: C.ground, stock: railwayStock, autoOpen: false,
  view: { target: [0, 0, 0], dist: 111, pitch: 49, yaw: 0, fov: 28, closer: 1.06 },
  light: { ...railwayLight, leak: paper.shadow },
  lens: railwayLens,
});
const { P2 } = H;
const parts = createPaperParts(H, C);
const { board, card, printStone } = parts;
const dress = paperDressing(H, C, parts);
const project = projectRailway([121.26, 38.787], 660);
const waterColor = waterInk(P2, C.river);
const rand = P2.rng(1904);
const shore = [
  [121.190, 38.705], [121.201, 38.731], [121.215, 38.753], [121.216, 38.764],
  [121.228, 38.766], [121.237, 38.775], [121.246, 38.786], [121.252, 38.793],
  [121.250, 38.796], [121.244, 38.791], [121.236, 38.788], [121.227, 38.785],
  [121.219, 38.776], [121.216, 38.781], [121.217, 38.790], [121.221, 38.795],
  [121.226, 38.801], [121.235, 38.804], [121.243, 38.806], [121.252, 38.803],
  [121.255, 38.801], [121.255, 38.794], [121.262, 38.791], [121.272, 38.791],
  [121.282, 38.796], [121.293, 38.794], [121.303, 38.796], [121.312, 38.801],
  [121.321, 38.808], [121.322, 38.820], [121.335, 38.830], [121.40, 38.854],
].map(project);
const shoreline = [
  [bounds.x0 - 4, bounds.z1 + 4],
  ...shore,
  [bounds.x1 + 4, shore.at(-1)[1]],
];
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
  washes(['#bcb397', '#c7b895', paper.ground, paper.cream]);
  for (const [x, z, r] of [[-28, -24, 22], [26, -27, 21], [-26, 18, 14], [44, -8, 17]]) {
    for (let k = 0; k < 4; k++) {
      const contour = Array.from({ length: 45 }, (_, i) => {
        const a = i / 44 * Math.PI * 2;
        const f = r - k * 2.3 + Math.sin(a * 3.1 + 1) * 1.9;
        return [x + Math.cos(a) * f, z + Math.sin(a) * f * (0.59 + k * 0.035)];
      });
      line(contour, 0.095, 'rgba(105,86,57,.28)');
    }
  }
  const inside = water(bay, { colors: [waterColor], rim: null, marks: 'none' });
  line(shoreline, 0.47, '#c8b891');
  line(shoreline, 0.14, P2.rgba(C.light, 0.85));
  const waterfront = [[-29, -12.8], [-19, -15.8], [-9, -17.1], [0.8, -12.8], [8.2, -7.7],
    [15.6, -9.2], [25.2, -13], [32.1, -16.5]];
  const streets = [waterfront, [[-18, -28], [-15, -24], [-12, -20], [-9, -17.1]],
    [[3, -29], [4.6, -22.3], [5.1, -16.2], [8.2, -7.7]],
    [[24, -24.4], [21.5, -18], [18.5, -14.3], [15.6, -9.2]]];
  for (const street of streets) {
    torn(bandOf(street, 0.82), '#bca989', 'rgba(235,220,189,.55)');
    line(street, 0.11, 'rgba(112,83,58,.34)');
  }
  for (const [gx, gz] of [[-18, -18], [7, -12], [23, -15], [-16, 6]]) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        const x = gx + col * .86, z = gz + row * .59;
        if (inside(x, z)) continue;
        g.fillStyle = row % 2 ? 'rgba(153,127,87,.26)' : 'rgba(222,196,155,.64)';
        g.fillRect(X(x + (row % 2) * .32), Z(z), ppu * .65, ppu * .40);
      }
    }
  }
  for (let i = 0; i < 470; i++) {
    const x = bounds.x0 + rnd() * (bounds.x1 - bounds.x0);
    const z = bounds.z0 + rnd() * (bounds.z1 - bounds.z0);
    if (!inside(x, z)) continue;
    const w = 0.5 + rnd() * 2.45;
    g.strokeStyle = P2.rgba(i % 3 ? '#d5e0d5' : '#466366', 0.28 + rnd() * 0.28);
    g.lineWidth = ppu * (0.047 + rnd() * 0.05);
    g.beginPath(); g.moveTo(X(x), Z(z)); g.quadraticCurveTo(X(x + w * 0.53), Z(z - 0.14), X(x + w), Z(z + 0.04)); g.stroke();
  }
  line(railLine, 0.54, C.rust);
  g.beginPath();
  g.strokeStyle = C.light;
  g.setLineDash([0.24 * ppu, 0.55 * ppu]);
  g.lineWidth = 0.10 * ppu;
  railLine.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)));
  g.stroke();
  g.setLineDash([]);
});

const hills = [[-33, -27, 26, 11], [-15, -34, 25, 11.2], [4, -39, 20, 9.5],
  [23, -30, 21, 10.5], [42, -22, 25, 12], [-32, 13, 15, 8.7],
  [-28, 25, 15, 7], [33, -14, 15, 6.8]];
for (const [x, z, w, h] of hills) {
  const drift = (rand() - 0.5) * 0.18;
  const profile = [[-0.54, 0], [-0.44, 0.25], [-0.27, 0.48], [-0.18, 0.73], [drift, 1],
    [0.19, 0.88], [0.33, 0.58], [0.41, 0.38], [0.52, 0]];
  H.stack(x, z, C.ridge.slice(0, 3).map((color, i) => ({
    pts: profile.map(([px, py]) => [px * w * (1 - i * 0.14), py * h * (1 - i * 0.17)]),
    d: i * 1.18, dx: i * 0.5,
    paint: (P) => {
      P.fill(color);
      P.marks('hatch', { color: C.ink, alpha: 0.22, size: 0.09, density: 0.52, angle: 0.24 });
      P.layer((g) => {
        g.moveTo(-w * 0.36, 0.18); g.lineTo(-w * 0.16, h * 0.38);
        g.lineTo(w * 0.08, h * 0.56); g.lineTo(w * 0.27, h * 0.32); g.lineTo(w * 0.31, 0); g.closePath();
      }, P2.shade(color, -0.09), { depth: 0.32, rim: 0.15 });
    },
  })), { yaw: (rand() - 0.5) * 0.36, res: 0.7 });
}

const buildingColors = [C.ochre, '#a59476', '#b28b64', '#938771'];
for (const [gx, gz, angle] of [[-13, -18, -0.28], [3.5, -14, 0.19], [14, -10, -0.46],
  [18, -18, 0.17], [-29, -15, -0.08], [-15, 5, 0.68]]) {
  for (let i = 0; i < 4; i++) {
    const w = 1.65 + rand() * 0.88, d = 1.45 + rand() * 0.70;
    const wallH = 1.15 + rand() * 0.50;
    const house = boxFold({
      w, d, wallH, roofH: 0.57, paper: H.paper, print: { pxPerUnit: 42 },
      paints: { front: printStone(buildingColors[i]), gable: printStone(buildingColors[i]),
        roof: printStone(i % 3 === 2 ? '#646b5b' : '#9a5844') },
    });
    H.popup(null, null, { node: house, x: gx + (i % 2) * 3.1 + rand() * .56,
      z: gz + Math.floor(i / 2) * 2.6 + rand() * .48,
      yaw: angle + rand() * 0.27, height: wallH + 0.57, level: true });
  }
}

// 木片码头、仓库和山坡上的卫城用折纸薄片构成。
const docks = new THREE.Group();
H.scene.add(docks);
for (const [x, z, w, d] of [[-12.1, -10.7, 2.2, 4.9], [-7.8, -9.9, 1.7, 4.3], [8.4, -3.5, 5.3, 1.78]]) {
  board(docks, w, 0.11, d, C.ochre, x, 0.27, z);
  for (const dx of [-w * 0.40, w * 0.40]) for (const dz of [-d * 0.39, 0, d * 0.39]) {
    board(docks, 0.19, 0.37, 0.19, C.deck, x + dx, 0.16, z + dz);
  }
}
for (const [x, z, w, d, yaw] of [[-17.6, -19.2, 4.2, 2.7, -.48], [9.6, -18.2, 5.3, 3.2, .12], [25.6, -12.6, 3.9, 2.6, -.27]]) {
  const warehouse = boxFold({ w, d, wallH: 2.4, roofH: .89, paper: H.paper, print: { pxPerUnit: 44 },
    paints: { front: (P) => {
      printStone('#b18b66')(P);
      P.layer((g) => P2.draw2.rect(g, -.43, .05, .86, 1.63), C.ink, { depth: .36 });
      for (const side of [-1, 1]) {
        P.layer((g) => P2.draw2.rect(g, side * 1.05 - .22, 1.69, .44, .43), C.cream);
        P.layer((g) => P2.draw2.rect(g, side * 1.05 - .15, 1.75, .30, .31), '#52635d');
      }
    }, gable: printStone('#bd9e7d'), roof: printStone('#635b4c') } });
  H.popup(null, null, { x, z, yaw, node: warehouse, height: 3.29, level: true });
}
for (const [x, z, yaw, base] of [[-12.1, -11.5, .18, .32], [-7.8, -8.9, .26, .32],
  [8.7, -3.55, -.18, .32], [9.8, -6.2, .09, 0], [-14.5, -14.1, -.25, 0], [23.8, -10.6, -.32, 0]]) {
  dress.crates(x, z, yaw, base, base ? 2 : 5);
}
for (const [x, z, yaw] of [[-12.05, -12.3, -.30], [7.0, -3.7, .91]]) {
  const crane = dress.prop(x, z, yaw, .32);
  board(crane, .64, .14, .64, C.rock, 0, .07, 0);
  board(crane, .16, 2.55, .16, C.deck, 0, 1.27, 0);
  board(crane, 2.05, .15, .16, C.deck, .68, 2.52, 0);
  const brace = board(crane, .12, 1.23, .14, C.ochre, .53, 2.14, 0);
  brace.rotation.z = -.87;
  board(crane, .045, 1.04, .045, C.ink, 1.61, 1.93, 0);
  board(crane, .30, .32, .31, C.ochre, 1.61, 1.25, 0);
}
dress.timber(-15.5, -14.2, 1.08, 2.4);
dress.timber(10.7, -7.7, -.18, 2.3);
dress.fence([[-19.5, -10.9], [-17.8, -11.6], [-16.1, -12.0], [-14.8, -12.1]], .63);
dress.fence([[11.1, -6.6], [13.0, -7.4], [15.2, -7.6], [17.2, -8.4]], .66);
for (const [x, z, color, yaw, scale] of [[-13.9, -13.1, C.coach[0], .45, .64],
  [-8.2, -12.6, C.rust, .36, .74], [-5.5, -13.1, C.ochre, -.38, .68],
  [4.6, -8.1, C.coach[2], .4, .74], [10.0, -5.5, C.coach[0], .11, .69],
  [16.45, -8.75, C.rust, .2, .72], [22.8, -9.7, C.coach[0], -.34, .69]]) {
  dress.person(x, z, color, yaw, scale);
}
for (const [gx, gz] of [[-31, -18], [-20, -25], [1.7, -26], [23, -23.2], [32.7, -15], [-26, 10.3], [-23, 18]]) {
  for (let i = 0; i < 4; i++) {
    dress.scrub(gx + (rand() - .5) * 5.3, gz + (rand() - .5) * 4.1, i, 0.63 + rand() * .47, rand() - .5);
  }
}
for (const [x, z, scale] of [[-29.1, 16.0, 1.34], [-31.8, 19.6, 1.55], [-34.5, 24.0, 1.50],
  [29, -10.9, 1.26], [31.6, -11.95, 1.10], [34.7, -13.7, 1.46]]) {
  dress.rockBank(x, z, -.41, scale);
}
dress.skiff(-4.25, .65, -1.31, C.rust, .85);
dress.skiff(7.15, -.85, -.92, C.coach[0], .80);
dress.skiff(27.0, 7.5, .71, C.deck, .68);
dress.flock({ x: -6, y: 6.7, z: 7.9, dx: 3.2, dz: -.91, count: 5, scale: .46 });
const fort = new THREE.Group();
fort.position.set(18, 0, -15.8);
fort.rotation.y = 0.23;
H.scene.add(fort);
board(fort, 7.5, 0.16, 3.5, C.stone, 0, 0.12, 0);
for (const [x, z, w, d] of [[0, 1.52, 7.5, 0.30], [0, -1.5, 7.5, 0.30], [-3.6, 0, 0.27, 2.9], [3.6, 0, 0.27, 2.9]]) {
  board(fort, w, 0.88, d, C.rock, x, 0.54, z);
}
const fortFace = card(P2.shape.rect(7.54, 0.91), printStone(C.stone), 402);
fortFace.position.set(0, 0.12, 1.69);
fort.add(fortFace);
for (let i = 0; i < 12; i++) {
  const wall = board(fort, 0.27, 0.24, 0.31, C.stone, -3.48 + 0.62 * i, 1.02, 1.53);
  wall.rotation.y = 0.03;
}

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
      P.marks('rivet', { color: '#a9bbb0', alpha: 0.59, size: 0.048, density: 0.55 });
    }, 128 + side);
    hull.position.set(side * 1.12, 0, 0);
    hull.rotation.y = -Math.PI / 2;
    boat.add(hull);
  }
  const deck = card([[-1.16, -4.88], [-0.65, -5.46], [0.65, -5.46], [1.16, -4.88],
    [1.16, 4.04], [0, 5.72], [-1.16, 4.04]], printStone('#a8946e'), 131);
  deck.rotation.x = Math.PI / 2;
  deck.position.y = 1.20;
  boat.add(deck);
  board(boat, 1.67, 0.72, 3.5, '#8e9a92', 0, 1.60, 0.24);
  board(boat, 1.23, 0.41, 0.64, C.cream, 0, 2.02, 1.45);
  board(boat, 1.34, 0.095, 0.74, ink, 0, 2.27, 1.45);
  for (const sz of [0.33, -1.05]) {
    const stack = board(boat, 0.48, 1.23, 0.46, C.ink, 0, 2.44, sz);
    stack.rotation.x = -0.10;
    board(boat, 0.51, 0.12, 0.48, C.ochre, 0, 3.03, sz - 0.06);
  }
  for (const z of [-3.85, 3.74]) {
    board(boat, 0.081, 2.0, 0.081, C.ink, 0, 2.16, z);
    board(boat, 0.65, 0.073, 0.073, C.ink, 0, 2.73, z);
  }
  const wake = new THREE.Group();
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const ripple = board(wake, 0.087, 0.013, 3.7 - i * 0.43, '#bdcdc4',
      side * (0.64 + i * 0.35), 0.02, -6.0 - i * 0.43);
    ripple.rotation.y = -side * (0.09 + i * 0.095);
    ripple.castShadow = false;
  }
  boat.add(wake);
  return { boat, x, z, yaw };
}
const ships = [
  vessel({ x: 6.7, z: 14, yaw: -0.53, scale: 1.00, ink: '#495d63' }),
  vessel({ x: 18.4, z: 10.6, yaw: -0.76, scale: 0.74, ink: '#52686c' }),
  vessel({ x: 18.7, z: 25.3, yaw: -0.70, scale: 0.55, ink: '#667674' }),
  vessel({ x: -13.7, z: -2.8, yaw: 0.98, scale: 0.63, ink: '#4b646b' }),
];

const smokeShape = P2.shape.mound(P2.rng(88), { w: 3.6, h: 3.0, lobes: 6, depth: 0.24 });
const flashShape = [[-0.48, 0], [-1.19, 0.58], [-0.53, 0.65], [-0.76, 1.54],
  [-0.10, 1.16], [0.18, 2.05], [0.52, 1.09], [1.21, 1.28], [0.76, 0.50], [1.35, 0.39], [0.43, 0]];
const flashes = [[12.7, -6.8, 0.83], [-17.5, -15.1, 1.63], [20.2, -11.2, 2.56]].map(([x, z, at], i) => {
  const flash = card(flashShape, (P) => {
    P.fill('#c78145');
    P.layer((g) => P2.draw2.ell(g, 0.17, 0.53, 0.48, 0.78), '#f0d18b', { depth: 0.25 });
  }, 415 + i);
  flash.position.set(x, 1.03, z);
  H.scene.add(flash);
  const plume = Array.from({ length: 3 }, (_, j) => {
    const cloud = card(smokeShape, (P) => {
      P.fill(['#a19784', '#b1a48e', '#c2b49b'][j]);
      P.marks('dot', { color: '#655c51', alpha: 0.29, density: 0.69, size: 0.075 });
    }, 510 + i * 3 + j);
    H.scene.add(cloud);
    return cloud;
  });
  return { x, z, at, flash, plume };
});

H.onStep((time) => {
  ships.forEach(({ boat, x, z, yaw }, i) => {
    const drift = smooth(0.35, 4.0, time) * (i === 3 ? 0.45 : 1.55 - i * 0.35);
    boat.position.set(x + Math.sin(yaw) * drift, Math.sin(time * 1.8 + i) * 0.022, z + Math.cos(yaw) * drift);
  });
  for (const { x, z, at, flash, plume } of flashes) {
    const phase = (time - at) / 0.53;
    flash.visible = phase > 0 && phase < 1;
    if (flash.visible) flash.scale.setScalar(Math.sin(phase * Math.PI) * 1.74);
    plume.forEach((cloud, i) => {
      const p = (time - at - i * 0.12) / 1.65;
      cloud.visible = p > 0 && p < 1;
      if (!cloud.visible) return;
      cloud.position.set(x + p * (1.22 + i * 0.67), 1.25 + p * 5.0 + i * 0.54, z - i * 0.55 - p * 0.95);
      cloud.rotation.y = 0.19 + i * 0.26;
      cloud.scale.setScalar(Math.sin(Math.PI * p) * (1.05 + i * 0.16));
    });
  }
});

const shadowTarget = new THREE.Vector3();
H.setCameraController((time, _dt, { camera, target, lights, fitShadow, setFocus, shadowAt, frame }) => {
  const sweep = smooth(0, 1.40, time) * (1 - smooth(3.32, 4.44, time));
  const down = THREE.MathUtils.degToRad(64 - 15 * sweep);
  const yaw = THREE.MathUtils.degToRad(-9 * sweep);
  // 开场/收尾距离对齐 2D 镜头（center [121.26,38.787]、zoom 11.8、scale 660），中段推近到 111。
  const dist0 = matchDistance(frame, 11.8, 38.787, 660);
  const distance = dist0 + (111 - dist0) * sweep;
  target.set(0.75 * sweep, 1.12 * sweep, -2.4 * sweep);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(down) * distance,
    target.y + Math.sin(down) * distance, target.z + Math.cos(yaw) * Math.cos(down) * distance);
  camera.lookAt(target);
  shadowTarget.set(Math.round(target.x), 0, Math.round(target.z));
  if (!shadowAt.equals(shadowTarget)) {
    shadowAt.copy(shadowTarget);
    fitShadow(lights, shadowAt);
  }
  setFocus(6.7, 1.2, 6.0);
});
startBuiltPanorama(H, 4.45, ground, project);
