import * as THREE from 'three';

export function paperDressing(H, C, parts) {
  const { P2 } = H;
  const { board, stock, card, printStone } = parts;
  const root = new THREE.Group();
  H.scene.add(root);

  function prop(x, z, yaw, base = 0) {
    const group = new THREE.Group();
    group.position.set(x, base, z);
    group.rotation.y = yaw;
    root.add(group);
    return group;
  }

  function crates(x, z, yaw, base = 0, count = 4) {
    const pile = prop(x, z, yaw, base);
    for (let i = 0; i < count; i++) {
      const px = (i % 3 - 1) * 0.69;
      const y = i > 2 ? 0.72 : 0.24;
      const depth = i % 2 ? 0.74 : 0.55;
      board(pile, 0.64, 0.48, depth, i > 2 ? C.ochre : C.deck, px, y, i > 2 ? -0.04 : 0);
      for (const side of [-1, 1]) {
        board(pile, 0.58, 0.069, 0.035, C.stone, px, y - 0.112, side * depth / 2);
        board(pile, 0.058, 0.44, 0.038, C.ink, px - 0.20, y, side * depth / 2);
      }
    }
    return pile;
  }

  function timber(x, z, yaw, length = 2.2) {
    const pile = prop(x, z, yaw);
    for (const [px, y] of [[-0.38, 0.15], [0, 0.15], [0.38, 0.15], [-0.18, 0.43], [0.18, 0.43], [0, 0.70]]) {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, length, 8),
        [stock(C.deck), stock(C.ochre), stock(C.ochre)]);
      roll.rotation.x = Math.PI / 2;
      roll.position.set(px, y, px * 0.38);
      roll.castShadow = roll.receiveShadow = true;
      pile.add(roll);
    }
  }

  function deck(x, z, w, length, yaw = 0, height = 0.32) {
    const base = prop(x, z, yaw);
    const count = Math.max(3, Math.round(length / 0.46));
    for (let i = 0; i < count; i++) {
      const plank = length / count;
      board(base, w, 0.09, plank - 0.018, i % 3 === 0 ? C.stone : C.ochre,
        0, height, -length / 2 + (i + 0.5) * plank);
    }
    for (const side of [-1, 1]) for (const p of [-0.42, 0, 0.42]) {
      board(base, 0.18, height + 0.31, 0.21, C.deck, side * w * 0.44, height * 0.42, length * p);
    }
    return base;
  }

  function fence(points, height = 0.80) {
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i];
      board(root, 0.13, height + 0.16, 0.13, C.deck, x, (height + 0.16) / 2, z);
      if (!i) continue;
      const [px, pz] = points[i - 1], len = Math.hypot(x - px, z - pz);
      for (const y of [height * 0.52, height]) {
        const rail = board(root, len, 0.095, 0.10, C.stone, (x + px) / 2, y, (z + pz) / 2);
        rail.rotation.y = -Math.atan2(z - pz, x - px);
      }
    }
  }

  const peoplePrints = new Map();
  const figureShape = [[-.34, 0], [-.36, .82], [-.53, .96], [-.50, 1.43], [-.32, 1.69],
    [-.18, 1.93], [-.30, 2.02], [-.19, 2.16], [.27, 2.18], [.35, 2.04], [.20, 1.94],
    [.34, 1.70], [.48, 1.46], [.51, 1.01], [.34, .93], [.40, 0], [.11, 0], [.015, .67], [-.09, 0]];
  function person(x, z, color, yaw = 0, scale = 1) {
    if (!peoplePrints.has(color)) {
      peoplePrints.set(color, H.printed(figureShape, (P) => {
        P.fill(C.ink);
        P.layer((g) => P2.draw2.rect(g, -.36, .78, .71, .87), color, { depth: 0.35 });
        P.layer((g) => P2.draw2.ell(g, .01, 1.79, .21, .24), '#c59c78', { depth: 0.34 });
        P.layer((g) => P2.draw2.rect(g, -.26, 1.99, .61, .17), '#473d32');
        P.layer((g) => P2.draw2.rect(g, .025, .89, .20, .26), C.ochre, { depth: 0.32 });
        P.layer((g) => P2.draw2.rect(g, -.21, 1.43, .43, .13), C.cream, { depth: 0.20 });
      }));
    }
    H.popup(figureShape, null, { x, z, yaw, scale, materials: peoplePrints.get(color), level: true });
  }

  const foliagePrints = new Map();
  function scrub(x, z, variant, scale, yaw = 0) {
    if (!foliagePrints.has(variant)) {
      const colors = [C.pine[1], '#a79152', '#737c60', '#9b6849'];
      const outline = P2.shape.mound(P2.rng(45 + variant), {
        w: 2.0 + variant * .21, h: .94 + variant * .16, lobes: 6, depth: .39,
      });
      const color = colors[variant];
      const materials = H.printed(outline, (P) => {
        P.fill(color);
        P.marks('leaf', { color: P2.shade(color, .48), alpha: 0.67, size: .23, density: .64 });
        P.marks('dot', { color: C.cream, alpha: .42, size: .081, density: .55 });
      });
      foliagePrints.set(variant, { outline, materials });
    }
    const { outline, materials } = foliagePrints.get(variant);
    H.popup(outline, null, { x, z, yaw, scale, materials, cross: 'half' });
  }

  function rockBank(x, z, yaw, scale = 1) {
    const layers = [C.rock, C.stone, '#c1ac86'];
    H.stack(x, z, layers.map((color, i) => {
      const w = 3.9 - i * .72, h = 1.77 - i * .37;
      return { pts: [[-w / 2, 0], [-w * .31, h * .54], [-w * .08, h],
        [w * .19, h * .82], [w * .38, h * .44], [w / 2, 0]],
      paint: printStone(color), d: i * .44, dx: .27 * i };
    }), { yaw, scale, res: 0.56 });
  }

  function skiff(x, z, yaw, color, scale = 1) {
    const boat = prop(x, z, yaw);
    boat.scale.setScalar(scale);
    const lengths = [[-1.33, 0], [-1.57, .23], [-1.21, .47], [.87, .44], [1.68, .52], [1.24, .17], [.93, 0]];
    for (const side of [-1, 1]) {
      const hull = card(lengths, (P) => {
        P.fill(color);
        P.layer((g) => P2.draw2.rect(g, -1.58, .30, 3.25, .085), C.cream);
      }, 170 + side);
      hull.position.x = side * .43;
      hull.rotation.y = -Math.PI / 2;
      boat.add(hull);
    }
    board(boat, .83, .08, 2.32, C.deck, 0, .23, -.1);
    for (const z0 of [-.78, .12, .63]) board(boat, .85, .065, .17, C.ochre, 0, .46, z0);
  }

  function flock({ x, y, z, dx, dz, count = 4, scale = 1 }) {
    const silhouette = [[0, 0], [-.46, .32], [-1.62, .94], [-1.27, .33], [-.59, .08],
      [-.30, -.12], [0, -.31], [.30, -.11], [.61, .11], [1.39, .40], [1.65, .84], [.44, .32]];
    const bird = card(silhouette, (P) => {
      P.fill(C.cream);
      P.layer((g) => P2.draw2.ell(g, -.71, .38, .62, .10), '#a49f8c');
      P.layer((g) => P2.draw2.ell(g, .69, .38, .63, .10), '#a49f8c');
    }, 602);
    bird.castShadow = false;
    const birds = Array.from({ length: count }, (_, i) => {
      const wing = bird.clone();
      wing.scale.setScalar(scale * (0.92 - i * .095));
      root.add(wing);
      return wing;
    });
    H.onStep((time) => birds.forEach((wing, i) => {
      const t = time - i * .36;
      wing.position.set(x + dx * t, y + .26 * Math.sin(t * 1.15 + i) - i * .22, z + dz * t + i * .64);
      wing.rotation.set(-.78 + .21 * Math.sin(t * 3.1 + i), dx < 0 ? -.34 : .38, Math.sin(t * .82 + i) * .14);
    }));
  }

  return { crates, timber, deck, fence, person, scrub, prop, rockBank, skiff, flock };
}
