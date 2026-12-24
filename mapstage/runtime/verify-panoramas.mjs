// node mapstage/runtime/verify-panoramas.mjs <site-root> <story> <pack>
// The same checks run on arbitrary clip names, lengths, camera poses and layouts.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from './lib/pw.mjs';
import { storyFingerprint } from './lib/fingerprint.mjs';

const [, , base = 'http://127.0.0.1:8770', story, pack] = process.argv;
assert.ok(story && pack, '请传入站点根地址、story 和 pack 相对路径');
const fp = await storyFingerprint(base, story);
const out = fileURLToPath(new URL('../../out/panorama-qa/', import.meta.url));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 630, height: 840 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Optional local, exact-version mirrors for offline CI. No runtime dependency.
  for (const [pkg, version, dir, files] of [
    ['three', '0.187.0', 'build', ['three.module.js', 'three.core.js']],
    ['maplibre-gl', '5.6.0', 'dist', ['maplibre-gl.js', 'maplibre-gl.css']],
  ]) {
    const root = fileURLToPath(new URL('../../.preview-tools/node_modules/' + pkg + '/', import.meta.url));
    if (!existsSync(root + 'package.json') || JSON.parse(readFileSync(root + 'package.json')).version !== version) continue;
    for (const file of files) {
      await page.route('**/' + pkg + '@' + version + '/' + dir + '/' + file,
        route => route.fulfill({ path: root + dir + '/' + file }));
    }
  }
  for (const layout of ['host', 'split', 'full']) {
    const isHost = layout === 'host';
    const params = new URLSearchParams(isHost ? { story } : { story, pack, layout });
    await page.goto(base + (isHost ? '/host.html?' : '/pack.html?') + params, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__mapstageReady || !!window.__mapstageError, null, { timeout: 150000 });
    assert.equal(await page.evaluate(() => window.__mapstageError || ''), '');
    const meta = await page.evaluate(() => ({ info: window.__mapstageInfo, clips: stage.story.panoramas }));
    assert.ok(meta.clips.length);
    if (isHost) assert.equal(meta.info.hash, fp.hash);
    else assert.equal(meta.info.layout, layout);
    for (const [i, clip] of meta.clips.entries()) {
      const span = clip.t1 - clip.t0;
      const fade = clip.fade ?? Math.min(0.4, span / 2);
      const start = clip.t0 + (fade ? fade / 2 : span * 0.1);
      const end = clip.t1 - (start - clip.t0);
      for (const [index, t] of [start, clip.t0 + span / 2, end, start].entries()) {
        const state = await page.evaluate(async time => {
          await window.__mapstageSeek(time);
          const frame = [...document.querySelectorAll('.ms-panorama')].find(f => f.style.visibility === 'visible');
          if (!frame) throw new Error('全景未显示 ' + time);
          const alpha = Number(frame.style.opacity);
          const hidden = selector => getComputedStyle(document.querySelector(selector)).visibility === 'hidden';
          document.documentElement.classList.add('ms-layer-hud');
          const hud = getComputedStyle(frame).visibility === 'hidden' && hidden('.ms-map');
          document.documentElement.classList.remove('ms-layer-hud');
          return { alpha, hud, src: frame?.src, layout: document.querySelector('#stage').dataset.layout };
        }, t);
        assert.equal(state.src, new URL(clip.src, new URL(story, base + '/')).href);
        assert.equal(state.alpha, fade && index !== 1 ? 0.5 : 1);
        if (isHost) assert.ok(state.hud, 'HUD must exclude both map and panorama');
        await page.screenshot({ path: out + layout + '-' + i + '-' + index + '.jpg', quality: 90 });
      }
    }
    console.log('verified', layout, meta.clips.length, 'clips');
    await page.goto('about:blank');
  }
  assert.deepEqual(errors, []);
  console.log('verify-panoramas ok', out);
} finally {
  await browser.close();
}
