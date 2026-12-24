// node mapstage/runtime/verify-presenter.mjs http://127.0.0.1:8770 [optional video URL, >= 2s]
import assert from 'node:assert/strict';
import { chromium } from './lib/pw.mjs';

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
    const slot = page.locator('.mp-talk-slot, .mp-pip');
    assert.equal(await slot.locator('.mp-pip-ph').count(), 1);
    const initial = await slot.screenshot();
    for (const t of [0.6, 1.2, 2.9, 0.3]) {
      await page.evaluate(time => window.__mapstageSeekFast(time), t);
      assert.ok(initial.equals(await slot.screenshot()), layout + ' placeholder changed at ' + t);
    }
    await load(layout, '&pip=0');
    assert.equal(await slot.count(), 0);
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
  assert.deepEqual(errors, []);
  console.log('verify-presenter ok', video ? '(including video)' : '(placeholder)');
} finally {
  await browser.close();
}
