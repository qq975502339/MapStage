import { bindMapCamera } from '../../assets/panorama-camera.mjs';
export { matchDistance, mapPixelsPerUnit } from '../../assets/panorama-camera.mjs';
import * as THREE from 'three';
import { makeCard, paperMaterial } from 'papercraft/lib/paperkit-3d.js';

export async function loadRailwayStory() {
  const response = await fetch(new URL('../story-siberian-rail-3d.json', import.meta.url));
  if (!response.ok) throw new Error('西伯利亚铁路示意数据加载失败');
  return response.json();
}

export function railwayPalette(paper) {
  return {
    ground: paper.ground, light: paper.cream, ink: paper.ink, rust: paper.rail,
    stone: '#ac9471', rock: '#87755e', rail: '#69443a', river: paper.water,
    pine: ['#40594a', '#58704b', '#697856', '#4d6552'],
    ridge: ['#8d9876', '#a7a883', '#b8b28a', '#c4b58d'], deck: '#966747',
    cream: paper.cream, ochre: '#c08c53', coach: ['#47686b', '#a47347', '#586d4e'],
  };
}

export const railwayStock = '#f4efe8';
export const railwayLight = { key: '#fff4ea', keyDir: [-0.77, 0.94, 0.52], fill: '#f0efeb', mapSize: 1536, shadowExtent: 58 };
export const railwayLens = { hazeAmount: 0, focusBand: 0.51, ramp: 0.28, maxBlur: 10, exposure: 0.91,
  saturation: 1.02, tint: [1, 1, 1.07], vignette: 0, contrast: 1.11 };

// 补偿纸张底色和暖光对青蓝墨的影响，使印刷水面与地图上的同一墨色接近。
export function waterInk(P2, color) {
  return P2.mix(color, '#6a7d87', 0.49);
}

export function projectRailway(center, scale) {
  const longitudeScale = scale * Math.cos(center[1] * Math.PI / 180);
  const project = ([lng, lat]) => [(lng - center[0]) * longitudeScale, (center[1] - lat) * scale];
  project.scale = scale;
  project.unproject = ([x, z]) => [center[0] + x / longitudeScale, center[1] - z / scale];
  return project;
}

export function smooth(a, b, t) {
  const u = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

export function createPaperParts(H, C) {
  const { P2 } = H;
  const textures = new Map();
  function stock(color) {
    if (!textures.has(color)) textures.set(color, paperMaterial({ color, map: H.paper.map }));
    return textures.get(color);
  }
  function board(parent, w, h, d, color, x, y, z) {
    const object = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stock(color));
    object.position.set(x, y, z);
    object.castShadow = object.receiveShadow = true;
    parent.add(object);
    return object;
  }
  function card(points, paint, seed) {
    return makeCard(points, { paper: H.paper, paint, seed, pxPerUnit: 58, thickness: 0.075, edgeWidth: 0.055 });
  }
  const printStone = (color) => (P) => {
    P.fill(color);
    const { x0, w, h } = P.box;
    P.marks('brick', { color: C.ink, alpha: 0.26, size: 0.14 });
    P.layer((g) => P2.draw2.rect(g, x0 + 0.11, h * 0.31, w - 0.22, h * 0.13),
      P2.shade(color, 0.16), { depth: 0.38, rim: 0.15 });
  };
  return { stock, board, card, printStone };
}

export function createRailway(H, curve, C, parts, { bridgeAt = null, cars = 3 } = {}) {
  const { P2 } = H;
  const { stock, board, card } = parts;
  const length = curve.getLength();
  const deckY = 0.43;
  const rail = new THREE.Group();
  H.scene.add(rail);
  const railParts = new Map();
  const baseParts = new Map();
  const modelMatrix = new THREE.Object3D();
  function railBoard(panel, w, h, d, color, x, y, z, group = railParts) {
    modelMatrix.position.set(x, y, z);
    modelMatrix.scale.set(w, h, d);
    modelMatrix.updateMatrix();
    if (!group.has(color)) group.set(color, []);
    group.get(color).push(new THREE.Matrix4().multiplyMatrices(panel, modelMatrix.matrix));
  }
  const railCounts = new Map();
  const ties = Math.ceil(length / 0.78);
  for (let i = 0; i < ties; i++) {
    const u = (i + 0.5) / ties;
    const p = curve.getPointAt(u), v = curve.getTangentAt(u);
    const panel = new THREE.Object3D();
    panel.position.copy(p);
    panel.rotation.y = Math.atan2(v.x, v.z);
    panel.updateMatrix();
    const step = length / ties;
    railBoard(panel.matrix, 1.93, 0.105, step * 0.98, C.stone, 0, deckY - 0.16, 0, baseParts);
    railBoard(panel.matrix, 1.88, 0.10, 0.21, C.deck, 0, deckY - 0.075, 0);
    for (const x of [-0.65, 0.65]) railBoard(panel.matrix, 0.095, 0.11, step * 1.09, C.rail, x, deckY, 0);
    if (bridgeAt != null && Math.abs(u - bridgeAt) < 0.078) {
      for (const x of [-1.05, 1.05]) {
        railBoard(panel.matrix, 0.16, 0.19, step * 1.07, C.ochre, x, deckY + 0.25, 0, baseParts);
        railBoard(panel.matrix, 0.16, 0.12, step * 1.06, C.rust, x, deckY + 0.85, 0, baseParts);
        railBoard(panel.matrix, 0.11, 0.72, 0.115, C.rail, x, deckY + 0.50, 0, baseParts);
      }
    }
    for (const [color, matrices] of railParts) {
      if (!railCounts.has(color)) railCounts.set(color, new Uint32Array(ties + 1));
      railCounts.get(color)[i + 1] = matrices.length;
    }
  }
  const batches = [];
  const unitBoard = new THREE.BoxGeometry(1, 1, 1);
  for (const group of [baseParts, railParts]) for (const [color, matrices] of group) {
    const batch = new THREE.InstancedMesh(unitBoard, stock(color), matrices.length);
    matrices.forEach((matrix, i) => batch.setMatrixAt(i, matrix));
    batch.castShadow = batch.receiveShadow = true;
    rail.add(batch);
    if (group === railParts) batches.push({ batch, counts: railCounts.get(color) });
    // Bounds are for the complete line, even when the first frame only contains a section.
    batch.computeBoundingSphere();
  }

  const train = new THREE.Group();
  H.scene.add(train);
  const sections = [];
  const wheelY = 0.40;
  function wheel(x, z, radius) {
    const disk = new THREE.Group();
    disk.position.set(x, wheelY + (radius - 0.4), z);
    const axis = new THREE.Group();
    axis.rotation.z = Math.PI / 2;
    disk.add(axis);
    for (const [r, depth, offset, color] of [[radius, 0.115, 0, C.cream],
      [radius * 0.8, 0.06, 0.065, C.rust], [radius * 0.26, 0.05, 0.108, C.ochre]]) {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, 18), stock(color));
      part.position.y = offset; part.castShadow = true; axis.add(part);
    }
    return disk;
  }
  function carriage(long, main, engine) {
    const car = new THREE.Group();
    train.add(car);
    board(car, 1.56, 0.11, long, C.rail, 0, 0.68, 0);
    board(car, 1.58, 0.07, long, C.ochre, 0, 0.77, 0);
    const cabDepth = engine ? 1.60 : long - 0.24;
    const cabLoc = engine ? -long / 2 + 0.93 : 0;
    const side = P2.shape.rect(cabDepth, 1.25);
    const sidePrint = (P) => {
      P.fill(main);
      P.layer((g) => P2.draw2.rect(g, -cabDepth / 2 + 0.08, 0.20, cabDepth - 0.16, 0.12), C.ochre);
      const windows = engine ? 1 : 3;
      for (let i = 0; i < windows; i++) {
        const center = (i - (windows - 1) / 2) * cabDepth / windows;
        P.layer((g) => P2.draw2.rect(g, center - 0.33, 0.51, 0.66, 0.50), C.cream, { depth: 0.62 });
        P.layer((g) => P2.draw2.rect(g, center - 0.245, 0.58, 0.49, 0.36), '#414e49', { depth: 0.22 });
        P.layer((g) => P2.draw2.rect(g, center - 0.03, 0.58, 0.06, 0.36), C.ochre);
      }
    };
    const wheels = [];
    for (const x of [-1, 1]) {
      const wall = card(side, sidePrint, 87 + x);
      wall.position.set(x * 0.755, 0.79, cabLoc);
      wall.rotation.y = x * Math.PI / 2;
      car.add(wall);
      const roof = board(car, 0.87, 0.085, cabDepth + 0.22, C.rust, x * 0.41, 2.13, cabLoc);
      roof.rotation.z = -x * 0.23;
      for (const z of [long * -0.32, long * 0.29]) {
        const disc = wheel(0.65, z, engine && z > 0 ? 0.50 : 0.40);
        if (x < 0) disc.rotation.y = Math.PI;
        disc.position.x *= x;
        car.add(disc);
        wheels.push(disc);
      }
    }
    for (const z of [cabLoc - cabDepth / 2, cabLoc + cabDepth / 2]) {
      board(car, 1.51, 1.25, 0.075, main, 0, 1.415, z);
    }
    if (engine) {
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI * 0.2;
        const x = Math.sin(a) * 0.45, y = 1.23 + Math.cos(a) * 0.45;
        board(car, 0.295, 0.072, 2.03, C.cream, x, y, 0.72).rotation.z = -a;
        for (const z of [-0.02, 0.73, 1.42]) board(car, 0.295, 0.083, 0.095, C.rust, x, y, z).rotation.z = -a;
      }
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.453, 0.453, 0.075, 10), stock(C.ink));
      cap.rotation.x = Math.PI / 2; cap.position.set(0, 1.23, 1.76); cap.castShadow = true; car.add(cap);
      board(car, 0.27, 0.59, 0.28, C.ink, 0, 1.82, 1.13);
      board(car, 0.42, 0.075, 0.42, C.ochre, 0, 2.13, 1.13);
      board(car, 1.64, 0.14, 0.22, C.rust, 0, 0.67, 1.98);
    }
    sections.push({ car, wheels, long });
  }
  carriage(4.1, C.rust, true);
  for (const color of C.coach.slice(0, cars)) carriage(3.15, color, false);

  const smoke = Array.from({ length: 4 }, (_, i) => {
    const puff = card(P2.shape.mound(P2.rng(80 + i), { w: 1.16, h: 1.18, lobes: 6, depth: 0.36 }),
      (P) => { P.fill('#e4d8b9'); P.marks('dot', { color: '#9a8d73', alpha: 0.29, size: 0.08 }); }, 90 + i);
    H.scene.add(puff);
    return puff;
  });
  function pose(progress, time) {
    let offset = 0;
    for (const [i, item] of sections.entries()) {
      if (i) offset += (item.long + sections[i - 1].long) / 2 + 0.18;
      const u = Math.max(0, progress - offset / length);
      const p = curve.getPointAt(u), v = curve.getTangentAt(u);
      item.car.position.set(p.x, deckY + 0.056, p.z);
      item.car.rotation.y = Math.atan2(v.x, v.z);
      for (const wheel of item.wheels) wheel.rotation.x = progress * length / wheelY;
    }
    for (const [i, puff] of smoke.entries()) {
      const f = (time * 0.70 + i / smoke.length) % 1;
      const p = curve.getPointAt(Math.max(0, progress - f * 0.058));
      puff.position.set(p.x - f * 1.5, 2.8 + f * 3.9, p.z - 1.25 * f);
      puff.rotation.y = 0.12 + f * 0.54;
      puff.scale.setScalar(Math.sin(Math.PI * f) * (0.72 + f));
    }
  }
  // Matrices were appended in route order. Advance the sleepers and rails together, independent of seek direction.
  function layTrack(progress) {
    const fraction = THREE.MathUtils.clamp(progress, 0, 1);
    const built = Math.round(ties * fraction);
    for (const { batch, counts } of batches) batch.count = counts[built];
  }
  return { pose, layTrack, engine: sections[0].car };
}

// MapLibre receives the same painted ground sheet as the panorama, with a soft
// margin so the framed print blends into the wider atlas during the approach.
function groundPrint(H, sheet, project) {
  const image = sheet.material.map.image;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
  const w = canvas.width = Math.round(image.width * scale);
  const h = canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.filter = 'brightness(1.035)';
  ctx.drawImage(image, 0, 0, w, h);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'destination-out';
  for (const [ax, ay, bx, by] of [[0, 0, w * .12, 0], [w, 0, w * .88, 0], [0, 0, 0, h * .12], [0, h, 0, h * .88]]) {
    const fade = ctx.createLinearGradient(ax, ay, bx, by);
    fade.addColorStop(0, 'black');
    fade.addColorStop(1, 'transparent');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, w, h);
  }
  const { x0, x1, z0, z1 } = H.bounds;
  return {
    url: canvas.toDataURL('image/webp', 0.90),
    coordinates: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(project.unproject),
  };
}

export function startBuiltPanorama(H, duration, sheet, project, opts = {}) {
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
  // When pack.html switches split <-> full, the iframe's resize event fires after seek() and
  // renderer.setSize() clears the WebGL canvas; immediately re-render the current paused frame.
  window.addEventListener('resize', () => {
    if (timeline && typeof timeline.step === 'function') timeline.step(0, 1);
  });
  const embedGround = opts.embedGround !== undefined ? opts.embedGround : opts.bindCamera !== false;
  const api = {
    paperStock: () => H.paper.sheet.toDataURL('image/webp', 0.85),
    ...(embedGround ? { groundPrint: () => groundPrint(H, sheet, project) } : {}),
    seek(seconds, view) {
      // A clip may be reused with a different duration. Drive actors and camera by the same clock.
      const ratio = view ? duration / view.duration : 1;
      setView(view ? { ...view, duration, fade: view.fade * ratio } : null);
      const target = THREE.MathUtils.clamp(seconds * ratio, 0, duration);
      if (target < timeline.time) timeline.restart();
      timeline.step(target - timeline.time, 1);
      return target / ratio;
    },
  };
  if (window.parent !== window) api.seek(0);
  window.mapstagePanorama = api;
  if (window.parent !== window) window.parent.postMessage('mapstage-panorama-ready', window.location.origin);
}
