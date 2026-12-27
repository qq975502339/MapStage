// MapStage × official papercraft paperkit-2d.js layered collage renderer.
// Every piece follows papercraft/references/procedural-art.md (5 ingredients):
//   (a) 2-6 cut layers with lit pale lip + short warm drop shadow (P.layer)
//   (b) bold contrasting motifs (leaves, shingles, stones, planks, containers)
//   (c) shared quiet paper fibre (paperSheet + P.felt)
//   (d) thin dark-brown cut edge + lit-side highlight only (P.rim), never a white sticker rim
//   (e) projected warm-tinted silhouette cast shadow + contact darkening pool at the base.
import * as P2 from '/papercraft/lib/paperkit-2d.js';

const {
  rng, paperSheet, shape, roughen, printCard,
  fillLeaf, fillLimb, limbPoint, spanAt, motif,
  scallopTiles, fromDrawing, shade, mix, rgba, toRGB,
} = P2;

let _sharedSheet = null;
function getSheet() {
  if (!_sharedSheet) {
    _sharedSheet = paperSheet({
      size: 512, color: '#f8f2e4', seed: 19,
      fibres: 0.95, mottle: 0.055, grain: 0.04, tooth: 0.065, inclusions: 0.8,
    });
  }
  return _sharedSheet;
}

const _cache = new Map();

function cached(key, buildFn) {
  if (_cache.has(key)) return _cache.get(key);
  const val = buildFn();
  _cache.set(key, val);
  return val;
}

/** Build silhouette shadow canvas (tinted in warm world shadow color, softly blurred). */
function makeShadowSprite(cardCanvas, shadowColor = '#5e4324') {
  const w = cardCanvas.width, h = cardCanvas.height;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(cardCanvas, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = shadowColor;
  g.fillRect(0, 0, w, h);
  return c;
}

function finalizeCard(pts, paintFn, { pxPerUnit = 48, seed = 1, shadowColor = '#664926', keepBase = true, rimDark = 'auto' } = {}) {
  const r = rng(seed);
  const cut = roughen(pts, r, { keepBase });
  const sheet = getSheet();
  const res = printCard(cut, {
    pxPerUnit,
    sheet,
    seed,
    paint: (P) => {
      paintFn(P);
      // Contact darkening right along the straight hinge base so every piece anchors into ground
      if (keepBase) {
        P.draw((g) => {
          const { box } = P;
          const gr = g.createLinearGradient(0, box.y0, 0, box.y0 + box.h * 0.22);
          gr.addColorStop(0, 'rgba(64,42,18,0.34)');
          gr.addColorStop(1, 'rgba(64,42,18,0)');
          g.fillStyle = gr;
          g.fillRect(box.x0 - 2, box.y0 - 2, box.w + 4, box.h * 0.24);
        });
      }
      P.rim({
        dark: rimDark,
        skip: keepBase ? (x0, y0, x1, y1) => Math.abs(y0) < 0.04 && Math.abs(y1) < 0.04 : null,
      });
    },
  });
  return {
    canvas: res.canvas,
    shadow: makeShadowSprite(res.canvas, shadowColor),
    w: res.canvas.width,
    h: res.canvas.height,
  };
}

// ── 1. Multi-layer curved hill sail (shape.hill — NEVER a single triangle!) ──
function makeHillCard(seed, { tone = '#8aa15a', accent = '#e4d596', w = 6.4, h = 2.45 } = {}) {
  return cached(`hill:${seed}:${tone}:${w}:${h}`, () => {
    const r = rng(seed);
    const pts = shape.hill(r, { w, h, bumps: 2 + (seed % 2) });
    return finalizeCard(pts, (P) => {
      const { pts: pp, box, U } = P;
      // P.gradient(bottom, top): darker olive at base, sunlit warm sage at crest
      P.gradient(shade(tone, -0.16), shade(tone, 0.16), 0.22);
      P.felt(0.95);
      P.marks('hatch', { color: shade(tone, -0.34), alpha: 0.16, size: 0.055, angle: 0.24 });
      // Subtle sunlit crest highlight glued along upper ridge contour (delicate, never a thick white rim)
      P.layer((gg) => {
        gg.beginPath();
        let first = true;
        for (const [x, y] of pp) {
          if (y < box.y0 + 1e-4) { first = true; continue; }
          if (first) { gg.moveTo(x, y); first = false; } else gg.lineTo(x, y);
        }
        gg.lineWidth = U * 0.10;
        gg.stroke();
      }, mix(tone, '#f2e8c0', 0.34), { rim: 0, lip: 0.65, shadow: 0.65, shade: 0 });
      // Stepped lower woodland apron layer with warm fold shadow
      P.layer((gg) => {
        gg.beginPath();
        let first = true;
        for (const [x, y] of pp) {
          if (y < box.y0 + 1e-4) { first = true; continue; }
          const yy = y - U * 0.26;
          if (first) { gg.moveTo(x, yy); first = false; } else gg.lineTo(x, yy);
        }
        gg.lineTo(box.x1 + 1, box.y0 - 1);
        gg.lineTo(box.x0 - 1, box.y0 - 1);
        gg.closePath();
        gg.fill();
      }, shade(tone, -0.10), { rim: 0, lip: 0.45, shadow: 0.9, shade: 0.35 });
      P.marks('dot', { color: accent, alpha: 0.42, size: 0.038, density: 0.20 });
      P.innerShade(shade(tone, -0.56), { alpha: 0.26, blurPx: 14, dy: -0.06 });
    }, { pxPerUnit: 46, seed, rimDark: mix(shade(tone, -0.5), '#5b5232', 0.5) });
  });
}

// ── 2. Layered Storybook Tropical Tree (countryside recipe: trunk/limbs + 20 contrasting fat leaves!) ──
function makeTreeCard(seed, { leaf = '#6d8d46', accents = ['#a0bc60', '#4b6c2c'], trunk = '#6c492a', berry = '#ebc760' } = {}) {
  return cached(`tree:${seed}:${leaf}`, () => {
    const r = rng(seed);
    const w = 3.1 + (r() - 0.5) * 0.5;
    const h = 4.0 + (r() - 0.5) * 0.55;
    const canopy = 0.68;
    const rx = w / 2, ry = (h * canopy) / 2, cy = h - ry;
    const pts = shape.radial(r, { cx: 0, cy, rx, ry, lobes: 6 + (seed % 2), depth: 0.16, wobble: 0.05, stalk: { w: w * 0.2, base: 0 } });
    return finalizeCard(pts, (P) => {
      const { box, r: pr, pts: pp } = P;
      const [acc1, acc2] = accents;
      const cy0 = box.y0 + box.h * 0.28, cx = (box.x0 + box.x1) / 2;
      const rx2 = box.w / 2, ry2 = (box.y1 - cy0) / 2, cy2 = cy0 + ry2;
      const st = spanAt(pp, box.y0 + box.h * 0.03);
      const T = Math.min(st ? (st[1] - st[0]) * 1.06 : box.w * 0.15, box.w * 0.16);
      P.gradient(shade(leaf, -0.14), shade(leaf, 0.16), 0.35);
      P.felt(1);
      const tips = [];
      const sx = cx + (pr() - 0.5) * T * 0.3, sy = cy0 + ry2 * 0.3;
      // Trunk + limbs + twigs as ONE cut layer
      P.layer((g) => {
        fillLimb(g, cx, box.y0 - box.h * 0.03, cx, (box.y0 + sy) / 2, sx, sy, T, T * 0.5);
        const n = 5;
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1) - 0.5, a = t * 2.15 + (pr() - 0.5) * 0.22;
          const len = 0.72 + pr() * 0.14;
          const ex = sx + Math.sin(a) * rx2 * len, ey = sy + Math.cos(a) * (cy2 + ry2 * 0.64 - sy) * len;
          const mx = sx + (ex - sx) * 0.3, my = sy + (ey - sy) * 0.72;
          fillLimb(g, sx, sy, mx, my, ex, ey, T * 0.36, T * 0.1);
          const ea = Math.atan2(ey - my, ex - mx);
          tips.push([ex, ey, ea]);
          for (const f of [0.46, 0.72]) {
            const [bx, by] = limbPoint(sx, sy, mx, my, ex, ey, f);
            const side = (f < 0.6 ? 1 : -1) * (a >= 0 ? 1 : -1);
            const ta = ea + side * (0.76 + pr() * 0.2);
            const tl = Math.min(rx2, ry2) * 0.28;
            const kx = bx + Math.cos(ta) * tl, ky = by + Math.sin(ta) * tl;
            fillLimb(g, bx, by, (bx + kx) / 2, (by + ky) / 2, kx, ky, T * 0.15, T * 0.06);
            tips.push([kx, ky, ta]);
          }
        }
      }, trunk, { lip: 0.8 });
      // 18-22 bold contrasting fat almond leaves spread to the rim
      const Lb = box.w * 0.155, placed = [];
      for (const [x, y, a] of tips) placed.push({ x, y, a: a + (pr() - 0.5) * 0.4, L: Lb * (0.9 + pr() * 0.25) });
      for (let guard = 0; placed.length < 20 && guard < 600; guard++) {
        const ang = pr() * Math.PI * 2, rr = Math.sqrt(pr()) * 0.85;
        const x = cx + Math.cos(ang) * rx2 * rr, y = cy2 + Math.sin(ang) * ry2 * rr;
        if (Math.abs(x - cx) < T * 0.65 && y < sy + ry2 * 0.14) continue;
        if (placed.some((q) => Math.hypot(q.x + Math.cos(q.a) * q.L * 0.5 - x, q.y + Math.sin(q.a) * q.L * 0.5 - y) < Lb * 0.88)) continue;
        const a = Math.atan2(y - sy, x - sx) + (pr() - 0.5) * 1.2;
        placed.push({ x: x - Math.cos(a) * Lb * 0.5, y: y - Math.sin(a) * Lb * 0.5, a, L: Lb * (0.86 + pr() * 0.28) });
      }
      const tones = [acc1, acc2, shade(leaf, -0.26)];
      const toneOf = (k) => (k % 10 < 5 ? 0 : k % 10 < 8 ? 1 : 2);
      P.layer((g) => {
        placed.forEach((q, i) => { g.fillStyle = tones[toneOf(i)]; fillLeaf(g, q.x, q.y, q.L, q.a); });
      }, acc1, { lip: 0.75, depth: 0.84 });
      P.draw((g) => {
        g.lineWidth = Lb * 0.036; g.lineCap = 'round';
        placed.forEach((q, i) => {
          const c = Math.cos(q.a), s = Math.sin(q.a);
          g.strokeStyle = rgba(shade(tones[toneOf(i)], -0.35), 0.48);
          g.beginPath(); g.moveTo(q.x + c * q.L * 0.15, q.y + s * q.L * 0.15); g.lineTo(q.x + c * q.L * 0.78, q.y + s * q.L * 0.78); g.stroke();
        });
      });
      // Warm tropical blossom/fruit accents
      P.layer((g) => {
        for (let i = 0; i < 4; i++) {
          const q = placed[Math.floor(pr() * placed.length)];
          const rad = box.w * 0.025;
          for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(q.x + (pr() - 0.5) * Lb * 0.5, q.y + (pr() - 0.5) * Lb * 0.5, rad, 0, Math.PI * 2); g.fill(); }
        }
      }, berry, { lip: 0.7, depth: 0.65 });
      P.innerShade(shade(leaf, -0.62), { alpha: 0.28, blurPx: 10 });
    }, { pxPerUnit: 52, seed });
  });
}

// ── 3. Layered Tropical Palm Card (Y-up! Curved banded trunk + 7 lush arching palm fronds + coconuts) ──
function makePalmCard(seed, { leaf = '#5d853a', trunk = '#8a623c' } = {}) {
  return cached(`palm:${seed}:${leaf}`, () => {
    const r = rng(seed);
    const lean = (r() - 0.5) * 0.48;
    const crownX = lean, crownY = 2.85;
    // Y-up angles: Math.PI is left, Math.PI/2 is up, 0 is right!
    const frondSpecs = [
      { a: Math.PI + 0.14, len: 1.48, droop: -0.52 },
      { a: Math.PI - 0.34, len: 1.56, droop: -0.36 },
      { a: Math.PI - 0.88, len: 1.38, droop: -0.22 },
      { a: Math.PI * 0.5 + (r() - 0.5) * 0.25, len: 1.15, droop: -0.10 },
      { a: 0.88, len: 1.40, droop: -0.22 },
      { a: 0.34, len: 1.56, droop: -0.36 },
      { a: -0.14, len: 1.48, droop: -0.52 },
    ];
    const pts = fromDrawing((g) => {
      g.fillStyle = '#000';
      // Sturdy flat-bottomed grass tuft base so the card stands solidly on y = 0
      g.fillRect(-0.55, 0, 1.1, 0.24);
      g.beginPath(); g.ellipse(0, 0.22, 0.62, 0.26, 0, 0, Math.PI * 2); g.fill();
      fillLimb(g, 0, 0, lean * 0.38, 1.45, crownX, crownY, 0.42, 0.24);
      frondSpecs.forEach(({ a, len, droop }) => {
        const mx = crownX + Math.cos(a) * len * 0.55;
        const my = crownY + Math.sin(a) * len * 0.55 + 0.42;
        const ex = crownX + Math.cos(a) * len;
        const ey = crownY + Math.sin(a) * len + droop;
        fillLimb(g, crownX, crownY, mx, my, ex, ey, 0.48, 0.18);
      });
    }, { w: 5.4, h: 5.4, res: 72 });
    return finalizeCard(pts, (P) => {
      const { box, r: pr } = P;
      P.gradient(shade(leaf, -0.14), shade(leaf, 0.16), 0.35);
      P.felt(1);
      // Curved banded trunk layer
      P.layer((g) => {
        fillLimb(g, 0, box.y0, lean * 0.38, 1.45, crownX, crownY, 0.42, 0.24);
      }, trunk, { lip: 0.78, depth: 0.85 });
      P.draw((g) => {
        g.strokeStyle = rgba(shade(trunk, -0.46), 0.56);
        g.lineWidth = 0.05;
        for (let k = 1; k <= 8; k++) {
          const t = k / 9;
          const [bx, by] = limbPoint(0, box.y0, lean * 0.38, 1.45, crownX, crownY, t);
          g.beginPath(); g.moveTo(bx - 0.17, by); g.lineTo(bx + 0.17, by + 0.04); g.stroke();
        }
      });
      // Layered sunlit & shaded arching palm fronds with central ribs
      const frondCols = [shade(leaf, -0.18), leaf, mix(leaf, '#bad06e', 0.44), mix(leaf, '#cad87a', 0.52), mix(leaf, '#b6ca6a', 0.38), leaf, shade(leaf, -0.18)];
      frondSpecs.forEach(({ a, len, droop }, i) => {
        const mx = crownX + Math.cos(a) * len * 0.55;
        const my = crownY + Math.sin(a) * len * 0.55 + 0.42;
        const ex = crownX + Math.cos(a) * len;
        const ey = crownY + Math.sin(a) * len + droop;
        P.layer((g) => {
          fillLimb(g, crownX, crownY, mx, my, ex, ey, 0.44, 0.16);
        }, frondCols[i % frondCols.length], { lip: 0.85, depth: 0.78 });
        P.draw((g) => {
          g.strokeStyle = rgba(shade(frondCols[i % frondCols.length], -0.4), 0.45);
          g.lineWidth = 0.04;
          g.beginPath(); g.moveTo(crownX, crownY); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
        });
      });
      // Coconuts cluster accent
      P.layer((g) => {
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          g.arc(crownX + (k - 1) * 0.15, crownY - 0.14 - (k % 2) * 0.08, 0.12, 0, Math.PI * 2);
          g.fill();
        }
      }, '#c78a36', { lip: 0.75, depth: 0.72 });
      // Grass tuft anchoring the base
      P.layer((g) => {
        for (let i = -2; i <= 2; i++) {
          fillLeaf(g, i * 0.18, box.y0, 0.58 + pr() * 0.16, Math.PI / 2 - i * 0.36, 0.22);
        }
      }, mix(leaf, '#93b058', 0.42), { lip: 0.65, depth: 0.72 });
      P.innerShade(shade(leaf, -0.58), { alpha: 0.26, blurPx: 9 });
    }, { pxPerUnit: 54, seed });
  });
}

// ── 4. Banded Rainforest Bush Mound (countryside paintBush recipe — NEVER round balls!) ──
function makeBushCard(seed, { leaf = '#648540', inner = '#a3b868', flower = '#f3e5be' } = {}) {
  return cached(`bush:${seed}:${leaf}`, () => {
    const r = rng(seed);
    const w = 3.2 + (r() - 0.5) * 0.6, h = 1.65 + (r() - 0.5) * 0.3;
    const pts = shape.mound(r, { w, h, lobes: 5 + (seed % 2), depth: 0.14 });
    return finalizeCard(pts, (P) => {
      const { box, r: pr, U } = P, cx = (box.x0 + box.x1) / 2;
      P.gradient(shade(leaf, -0.14), shade(leaf, 0.16), 0.35);
      P.felt(1);
      const m = shape.mound(pr, { w: box.w * 0.74, h: box.h * 0.72, lobes: 5, depth: 0.12 })
        .map(([x, y]) => [x + cx, y + box.y0]);
      P.layer(m, inner, { rim: 0.75, lip: 0.85 });
      // Printed sprigs + cream blossoms
      P.layer((g) => {
        for (let i = 0; i < 3; i++) {
          const t = (i + 0.5) / 3 - 0.5;
          motif.sprig(g, cx + t * box.w * 0.24, box.y0 + box.h * 0.05, box.h * 0.56, -t * 0.9, shade(leaf, -0.32), pr);
        }
      }, shade(leaf, -0.32), { lip: 0.55, depth: 0.65 });
      P.layer((g) => {
        for (let i = 0; i < 3; i++) {
          motif.flower(g, cx + (i - 1) * box.w * 0.24, box.y0 + box.h * (0.48 + (i % 2) * 0.18), U * 0.12, flower, null);
        }
      }, flower, { lip: 0.6, depth: 0.7 });
      P.layer((g) => {
        for (let i = -2; i <= 2; i++) {
          fillLeaf(g, cx + i * box.w * 0.16, box.y0 - box.h * 0.03, box.h * 0.32, Math.PI / 2 - i * 0.45, 0.2);
        }
      }, mix(leaf, '#8aa654', 0.45), { lip: 0.65, depth: 0.72 });
      P.innerShade(shade(leaf, -0.58), { alpha: 0.28, blurPx: 9 });
    }, { pxPerUnit: 56, seed });
  });
}

// ── 5. Layered Paper Masonry Canal Lock (stone courses + stepped aqua chambers + brass gates) ──
function makeLocksCard(seed = 1) {
  return cached(`locks:${seed}`, () => {
    const pts = [[-2.0, -0.95], [2.0, -0.95], [2.0, 0.95], [-2.0, 0.95]];
    return finalizeCard(pts, (P) => {
      const { box } = P;
      P.gradient('#c2bab0', '#9e9589', 0.45);
      P.felt(1);
      // Masonry stone courses along walls
      P.layer((g) => {
        g.fillStyle = '#d4ccb8';
        for (let i = 0; i < 6; i++) {
          const x = box.x0 + 0.12 + i * 0.64;
          g.fillRect(x, box.y0 + 0.08, 0.54, 0.18);
          g.fillRect(x, box.y1 - 0.26, 0.54, 0.18);
        }
      }, '#d4ccb8', { lip: 0.7, depth: 0.65 });
      // Twin turquoise water chambers
      P.layer((g) => {
        g.fillRect(box.x0 + 0.16, box.y0 + 0.32, box.w - 0.32, 0.52);
        g.fillRect(box.x0 + 0.16, box.y0 + 1.04, box.w - 0.32, 0.52);
      }, '#52a3c4', { lip: 0.6, depth: 0.85 });
      // Water ripple slivers
      P.draw((g) => {
        g.fillStyle = 'rgba(232,248,255,0.58)';
        for (let i = 0; i < 4; i++) {
          g.fillRect(box.x0 + 0.4 + i * 0.85, box.y0 + 0.52, 0.42, 0.07);
          g.fillRect(box.x0 + 0.6 + i * 0.82, box.y0 + 1.26, 0.42, 0.07);
        }
      });
      // Cream-brass lock mitre gates
      P.layer((g) => {
        [-0.95, 0.0, 0.95].forEach((gx) => {
          g.fillRect(gx - 0.07, box.y0 + 0.2, 0.14, box.h - 0.4);
        });
      }, '#efe4c4', { lip: 0.85, depth: 0.9 });
      P.innerShade('#4a4134', { alpha: 0.22, blurPx: 6 });
    }, { pxPerUnit: 58, seed, shadowColor: '#284a5e', keepBase: false });
  });
}

// ── 6. 45° Aerial Paper Collage Ship (layered hull + multi-tone containers + bridge + paper fibre!) ──
function makeAerialShipCard(variant = 'cargo', seed = 1) {
  return cached(`ship:${variant}:${seed}`, () => {
    const pts = [
      [-1.9, -0.58], [1.1, -0.58], [1.75, -0.34], [2.15, 0.0],
      [1.75, 0.34], [1.1, 0.58], [-1.9, 0.58], [-2.12, 0.34], [-2.12, -0.34],
    ];
    const hullCol = variant === 'blue' ? '#235782' : (variant === 'red' ? '#3a424c' : '#3a5063');
    const deckCol = variant === 'blue' ? '#3678a6' : (variant === 'red' ? '#c8ab7c' : '#8f473b');
    return finalizeCard(pts, (P) => {
      P.gradient(shade(hullCol, 0.16), shade(hullCol, -0.18), 0.5);
      P.felt(0.9);
      // Inner deck layer
      P.layer((g) => {
        g.beginPath();
        g.moveTo(-1.72, -0.44); g.lineTo(1.0, -0.44); g.lineTo(1.75, 0);
        g.lineTo(1.0, 0.44); g.lineTo(-1.72, 0.44); g.closePath(); g.fill();
      }, deckCol, { lip: 0.7, depth: 0.72 });
      if (variant === 'red') {
        // Vintage 1914 steamship superstructure + twin crimson funnels
        P.layer((g) => {
          g.beginPath(); g.roundRect(-1.35, -0.34, 2.25, 0.68, 0.22); g.fill();
        }, '#f3ebd8', { lip: 0.85, depth: 0.85 });
        P.layer((g) => {
          g.beginPath(); g.arc(-0.35, 0, 0.24, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(0.32, 0, 0.22, 0, Math.PI * 2); g.fill();
        }, '#c43b2e', { lip: 0.8, depth: 0.9 });
      } else {
        // Layered colorful cut-paper cargo containers
        const cols = variant === 'blue'
          ? ['#4bc0e6', '#e07a45', '#f0c656', '#3398c2', '#d6683c', '#57cbe8']
          : ['#c96f40', '#3d7e9e', '#cfa24a', '#b65442', '#4f8fa8', '#d2824a'];
        const rects = [
          [-0.85, -0.35], [-0.85, 0.04],
          [-0.12, -0.35], [-0.12, 0.04],
          [0.60, -0.35],  [0.60, 0.04],
        ];
        P.layer((g) => {
          rects.forEach(([x, y], i) => {
            g.fillStyle = cols[i % cols.length];
            g.fillRect(x, y, 0.64, 0.31);
          });
        }, cols[0], { lip: 0.75, depth: 0.85 });
        // White bridge house at stern
        P.layer((g) => {
          g.fillRect(-1.62, -0.38, 0.58, 0.76);
        }, '#f6f0e2', { lip: 0.85, depth: 0.92 });
      }
      P.innerShade(shade(hullCol, -0.6), { alpha: 0.24, blurPx: 5 });
    }, { pxPerUnit: 52, seed, shadowColor: '#123247', keepBase: false });
  });
}

/** Draw a paper card onto a MapLibre biome canvas with projected directional warm cast shadow + contact pool. */
function stampCard(ctx, card, x, y, drawW, { rot = 0, flat = false, shadowAlpha = 0.36, lightDx = 0.34, shadowSquash = 0.34 } = {}) {
  const scale = drawW / card.w;
  const dw = drawW, dh = card.h * scale;
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (flat) {
    // Flat map-aligned piece (canal locks): warm directional drop shadow to lower-right
    ctx.save();
    ctx.globalAlpha = shadowAlpha * 0.85;
    ctx.filter = 'blur(3px)';
    ctx.drawImage(card.shadow, -dw / 2 + dw * 0.05, -dh / 2 + dh * 0.08, dw, dh);
    ctx.restore();
    ctx.drawImage(card.canvas, -dw / 2, -dh / 2, dw, dh);
  } else {
    // Standing hinged card lit from upper-left NW: projected silhouette falls toward lower-right SE!
    // Base (y = 0) stays pinned at (0, 0); top (y = -dh) maps to (+lightDx * dh, +shadowSquash * dh).
    ctx.save();
    ctx.globalAlpha = shadowAlpha;
    ctx.filter = 'blur(3.2px)';
    ctx.transform(1, 0, -lightDx, -shadowSquash, 0, 0);
    ctx.drawImage(card.shadow, -dw / 2, -dh, dw, dh);
    ctx.restore();
    // Contact darkening pool right along hinge foot
    const gr = ctx.createRadialGradient(0, 0, dw * 0.05, 0, 0, dw * 0.50);
    gr.addColorStop(0, 'rgba(66,44,18,0.44)');
    gr.addColorStop(0.58, 'rgba(66,44,18,0.18)');
    gr.addColorStop(1, 'rgba(66,44,18,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.ellipse(dw * 0.06, 2, dw * 0.50, Math.max(4, dh * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();
    // The layered paper card standing upright on its base (y = 0)
    ctx.drawImage(card.canvas, -dw / 2, -dh, dw, dh);
  }
  ctx.restore();
}

const api = {
  getSheet,
  makeHillCard,
  makeTreeCard,
  makePalmCard,
  makeBushCard,
  makeLocksCard,
  makeAerialShipCard,
  stampCard,
};

if (typeof window !== 'undefined') window.MapStagePaperPieces = api;
export default api;
