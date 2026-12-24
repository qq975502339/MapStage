import assert from 'node:assert/strict';
import { matchVideos } from '../serve.mjs';
import { bindMapCamera, mapPixelsPerUnit, transitionAt } from './panorama-camera.mjs';
import { fingerprint, sceneFingerprint } from './story-fingerprint.mjs';

const projects = [{ id: 'demo' }, { id: 'demo-full', storyId: 'demo-complete' }, { id: 'demo-3d' }];
assert.deepEqual(matchVideos(projects, []), ['', '', '']);
assert.deepEqual(matchVideos(projects, ['demo-complete.mp4']), ['', 'demo-complete.mp4', '']);
assert.deepEqual(matchVideos(projects, ['demo-3d.mp4']), ['', '', 'demo-3d.mp4']);
assert.deepEqual(matchVideos(projects, ['demo.mp4', 'demo-complete.mp4', 'demo-3d.mp4', 'demo-full.mp4']),
  ['demo.mp4', 'demo-full.mp4', 'demo-3d.mp4']);
assert.deepEqual(matchVideos([{ id: 'a', storyId: 'same' }, { id: 'b', storyId: 'same' }], ['same.mp4']), ['', '']);
assert.deepEqual(matchVideos([{ id: 'a' }, { id: 'a-complete' }], ['a-complete.mp4']), ['', 'a-complete.mp4']);

const H = {
  cameraController(t, dt, { camera, target }) {
    Object.assign(camera.position, { x: 0, y: 100, z: 0 });
    Object.assign(target, { x: 0, y: 0, z: 0 });
  },
  setCameraController(f) { this.cameraController = f; },
};
const vector = () => ({ lerp(v, k) { for (const axis of 'xyz') this[axis] += (v[axis] - this[axis]) * k; } });
const camera = { position: vector(), updateProjectionMatrix() {}, lookAt() {} };
const ctx = { camera, target: vector(), frame: { fovY: 28 } };
const update = bindMapCamera(H, ([lng, lat]) => [lng - 20, 40 - lat], 250, 6);
for (const [height, zoom] of [[840, 10], [538, 9.55], [1080, 11]]) {
  const view = { center: [21, 45], zoom, height, fade: 0.5, duration: 6, pitch: 30, bearing: 90, fov: 36.87 };
  update(view);
  for (const t of [0.25, 5.75, 0.25]) {
    H.cameraController(t, 0, ctx);
    assert.equal(camera.fov, view.fov);
    const d = Math.hypot(camera.position.x - 1, camera.position.y, camera.position.z + 5);
    const ppu = height / (2 * d * Math.tan(camera.fov * Math.PI / 360));
    assert.ok(Math.abs(ppu - mapPixelsPerUnit(zoom, 45, 250)) < 1e-8);
    assert.ok(camera.position.x < 1 && Math.abs(camera.position.z + 5) < 1e-8);
  }
  H.cameraController(3, 0, ctx);
  assert.equal(camera.fov, 28);
  assert.equal(camera.position.y, 100);
}
assert.deepEqual(transitionAt(2, { duration: 4, fade: 0 }, 4), { time: 2, mix: 0 });
assert.equal(transitionAt(1, { duration: 2, fade: 1 }, 2).mix, 1);

const url = 'https://local.test/examples/scene.json';
const files = {
  '/examples/view.html': '<script type="importmap">{"imports":{"kit/":"../lib/"}}</script><script type="module" src="./scene.mjs"></script>',
  '/examples/scene.mjs': "import {\n x } from 'kit/helper.js'; import './more.js';",
  '/examples/more.js': "import './scene.mjs';",
  '/lib/helper.js': "export const x = 0;",
  '/examples/sheet.bin': new Uint8Array([255, 254]),
};
const load = async href => {
  const body = files[new URL(href).pathname];
  return new Response(body, { status: body == null ? 404 : 200 });
};
const clip = { src: 'view.html', dependencies: ['sheet.bin'] };
const story = JSON.stringify({ panoramas: [clip, clip] });
const hash = () => sceneFingerprint(url, story, '{}', load);
assert.equal(await sceneFingerprint(url, '{}', '{}', load), fingerprint('{}\n{}'));
const before = await hash();
assert.equal(before, await hash());
files['/lib/helper.js'] += ' // changed';
const after = await hash();
assert.notEqual(after, before);
files['/examples/sheet.bin'][0] = 253;
assert.notEqual(after, await hash());
delete files['/examples/more.js'];
await assert.rejects(hash, /more.js/);
console.log('panorama.test ok');
