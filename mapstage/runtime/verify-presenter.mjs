// node mapstage/runtime/verify-presenter.mjs http://127.0.0.1:8770 [optional video URL, >= 2s]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './lib/pw.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const Pack = require(join(here, '../tuner/assets/mapstage-pack.js'));

const [, , base = 'http://127.0.0.1:8770', video] = process.argv;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 630, height: 840 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Exercise the actual pack host without fetching fonts, map tiles or a story.
  await page.route('https://**/*', route => route.abort());
  const pack = { version: 1, id: 'sample', duration: 3,
    captions: [{ t0: 0.2, t1: 1.8, text: 'Hello' }], pip: { enabled: true, label: 'Presenter' } };
  await page.route('**/fixture.json', route => route.fulfill({ json: pack }));
  async function load(layout, extra = '') {
    await page.goto(base + '/pack.html?pack=fixture.json&layout=' + layout + extra);
    await page.waitForFunction(() => window.__mapstageReady || window.__mapstageError);
    assert.equal(await page.evaluate(() => window.__mapstageError || ''), '');
  }
  for (const layout of ['split', 'full']) {
    await load(layout);
    const slot = layout === 'split' ? page.locator('.mp-talk-slot') : page.locator('.mp-pip');
    assert.equal(await slot.locator('.mp-pip-ph').count(), 1);
    const initial = await slot.screenshot();
    for (const t of [0.6, 1.2, 2.9, 0.3]) {
      await page.evaluate(time => window.__mapstageSeekFast(time), t);
      assert.ok(initial.equals(await slot.screenshot()), layout + ' placeholder changed at ' + t);
    }
    await load(layout, '&pip=0');
    assert.equal(await page.locator('.mp-talk-slot, .mp-pip').count(), 0);
  }
  if (video) {
    pack.pip = { enabled: true, src: video, t0: 0.5, t1: 2.5 };
    await load('split');
    const media = page.locator('.mp-talk-slot video');
    assert.ok(await media.evaluate(v => v.readyState >= 2 && v.muted));
    for (const t of [1.75, 0.8]) {
      await page.evaluate(time => window.__mapstageSeek(time), t);
      assert.ok(await media.evaluate((v, time) => !v.seeking && Math.abs(v.currentTime - time) < 0.01, t - 0.5));
    }
    await page.evaluate(() => window.__mapstageRender(1.5));
    await page.waitForFunction(() => {
      const v = document.querySelector('.mp-talk-slot video');
      return !v.seeking && Math.abs(v.currentTime - 1) < 0.01;
    }, null, { timeout: 3000 });
    await page.evaluate(() => window.__mapstageSeek(2.6));
    assert.equal(await media.isVisible(), false);
  }

  // 多形态数字人（pip.shots[]）+ 实拍素材层（media[]）+ 底部安全区
  {
    const photo = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><rect width="80" height="50" fill="#d97706"/></svg>');
    const multi = {
      version: 1, id: 'multi', duration: 12, layout: 'full', safeArea: { bottomPct: 0.18 },
      captions: [{ t0: 0, t1: 12, text: '字幕' }],
      pip: {
        enabled: true, label: '数字人',
        shots: [
          { t0: 0, t1: 3, mode: 'split' },
          { t0: 3, t1: 6, mode: 'pip', position: 'tr', shape: 'circle', widthPct: 0.22 },
          { t0: 6, t1: 9, mode: 'window', side: 'right' },
          { t0: 9, t1: 12, mode: 'pip', position: 'bl', shape: 'rounded', widthPct: 0.22 },
        ],
      },
      media: [
        { id: 'photo-1', kind: 'photo', src: photo, t0: 4, t1: 7, layout: 'frame', label: '资料照', credit: '测试署名 / CC BY 4.0', license: 'cc-by' },
      ],
    };
    assert.deepEqual(Pack.lintPack(multi), []);
    assert.deepEqual(Pack.pipRhythmIssues(multi), []);
    await page.route('**/multi.json', route => route.fulfill({ json: multi }));
    await page.goto(base + '/pack.html?pack=multi.json&layout=full');
    await page.waitForFunction(() => window.__mapstageReady || window.__mapstageError);
    assert.equal(await page.evaluate(() => window.__mapstageError || ''), '');
    const slot = page.locator('.mp-talk-slot, .mp-presenter-slot');
    assert.equal(await slot.count(), 1);
    assert.equal(await slot.locator('.mp-pip-ph').count(), 1);
    const cases = [
      [1, '.mp-talk-zone', 'split', false],
      [4, '.mp-pip', 'full', true],
      [7, '.mp-presenter-window', 'full', false],
      [10, '.mp-pip', 'full', false],
    ];
    for (const [t, sel, wantLayout, hasMedia] of cases) {
      await page.evaluate(time => window.__mapstageSeekFast(time), t);
      assert.ok(await page.locator(sel).isVisible(), sel + ' should be visible at ' + t);
      assert.equal(await page.locator('.mp-media').isVisible(), hasMedia, '.mp-media at ' + t);
      assert.equal(await page.evaluate(() => document.getElementById('stage').getAttribute('data-layout')), wantLayout, 'layout at ' + t);
      assert.equal(await page.evaluate(() => document.querySelector('.mp-layer').classList.contains('mp-split')), wantLayout === 'split', 'mp-split class at ' + t);
    }
    const credit = await page.locator('.mp-media-credit').textContent();
    assert.ok(credit.includes('CC BY 4.0'));
    assert.equal(await page.locator('.mp-media-label').textContent(), '资料照');
    const safe = await page.evaluate(() => getComputedStyle(document.querySelector('.mp-layer')).getPropertyValue('--mp-safe-b').trim());
    assert.ok(parseFloat(safe) > 0, 'safe area should be applied');
  }
  assert.deepEqual(errors, []);
  console.log('verify-presenter ok', video ? '(including video)' : '(placeholder)');
} finally {
  await browser.close();
}
