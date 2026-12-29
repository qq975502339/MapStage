import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import MS from './mapstage-story.js';
import Pack from './mapstage-pack.js';
import { planTransport } from '../../runtime/plan-transport.mjs';

const route = { id: 'r', coords: [[179, 20], [-179, 20]], curve: 'none',
  draw: [0, 1], hold: 10, traffic: [[2, 1], [3, 0], [5, 0], [6, 1]] };
assert.deepEqual(MS.routeGeometry(route, {}).at(-1), [181, 20]);
assert.deepEqual(MS.trafficAt(route, 0, 2.5), { elapsed: 2.375, rate: .5 });
assert.deepEqual(MS.trafficAt(route, 0, 4), { elapsed: 2.5, rate: 0 });
assert.deepEqual(MS.trafficAt(route, 4, 7), { elapsed: 1.5, rate: 1 });
assert.deepEqual(MS.trafficAt(route, 0, 10), { elapsed: 7, rate: 1 });
const actor = { id: 'a', route: 'r', t0: 0, t1: 10, motion: { fromFrac: .8, toFrac: .1 } };
assert.equal(MS.actorAt(actor, route, 0).frac, .8);
assert.equal(MS.actorAt(actor, route, 4).direction, -1);
assert.equal(MS.actorAt(actor, route, 4).speed, 0);
assert.ok(MS.actorAt(actor, route, 7).frac < MS.actorAt(actor, route, 4).frac);
const queue = { ...actor, motion: { mode: 'queue', count: 4, gapFrac: .08 } };
assert.equal(MS.actorAt(queue, route, .1, 1).visible, false);
assert.ok(MS.actorAt(queue, route, 10, 1).frac > MS.actorAt(queue, route, 10, 2).frac);
assert.equal(MS.routeInkAt({ ...route, contextOpacity: .5, fade: [6, 8] }, 7), .25);
assert.equal(MS.routeInkAt({ ...route, fade: [6, 8] }, 8), 0);
const story = { version: 1, duration: 10, actors: [actor], routes: [route],
  shots: [{ t: 0, center: [180,20], zoom: 3, follow: 'a', tracking: 1 }] };
const shots = MS.directedShots(story, { w: 720, h: 794 });
const before = MS.cameraAt(shots, 3.5);
assert.ok(before.center[0] > 180);
MS.cameraAt(shots, 9);
assert.deepEqual(MS.cameraAt(shots, 4.5), before);
assert.deepEqual(MS.transportIssues(story), []);
for (const patch of [
  { routes: [route, route] }, { actors: {} }, { flows: [null] }, { shots: [{ follow: 'missing' }] },
  { actors: [{ ...actor, motion: { mode: 'typo' } }] }, { biomes: [{ minZoom: 8, maxZoom: 3 }] },
  { routes: [{ ...route, traffic: [[1, 1], [1, 0]] }] }, { routes: [{ ...route, fade: [1, 0] }] },
  { flows: [{ route: 'missing', t0: 0, t1: 3 }] }, { flows: [{ route: 'r', t0: 0, t1: 3, period: 0 }] },
]) assert.ok(MS.transportIssues({ ...story, ...patch }).length);

const pack = { version: 1, id: 'test', layout: 'split', duration: 10 };
const inset = Pack.computeInsetRect({ t0: 2, t1: 6, layout: 'inset' }, {
  duration: 10, shots: [{ t: 0, center: [0, 0], zoom: 2 }],
  routes: [{ ...route, coords: [[-70,0],[70,0]] }],
}, pack, { MS });
assert.ok(inset && (inset.y > 397 || inset.y + inset.h < 397), 'protect the middle of two-point routes');
const doc = { id: 'doc', kind: 'doc', layout: 'dock', t0: 0, t1: 3, src: 'sheet.png',
  label: '原文', license: 'CC0', credit: '样张', imgSize: [640, 480] };
function highlights(rect, t1 = 2) {
  return Pack.lintPack({ ...pack, media: [{ ...doc, highlights: [{ rect, t0: 1, t1 }] }] });
}
assert.deepEqual(highlights([.1,.2,.3,.4]), []);
assert.match(highlights([.9,.1,.3,.4]).join(), /超出原图/);
assert.match(highlights([500,1,300,50]).join(), /超出原图/);
assert.match(highlights([1,1,40,20], 4).join(), /时间超出/);
assert.ok(Pack.lintPack({ ...pack, heroFlash: 1 }).length);
const dockIssues = t0 => Pack.productionGates({ ...pack, media: [doc], mediaPolicy: { noFrameOverMap: true },
  overlays: [{ id: 'x', slot: 'dock', kind: 'fact', stat: '1', t0, t1: 6 }] }, story).join();
assert.match(dockIssues(2), /重叠/);
assert.match(dockIssues(3.5), /短缝/);
assert.doesNotMatch(dockIssues(3), /重叠|短缝/);

const input = { story: { version: 1, duration: 10 }, pack,
  journeys: [{ id: 'r', coords: [[1,0],[2,1]], t0: 0, t1: 10, mode: 'road', stream: true, shot: { tracking: .2 } }],
  disruptions: [{ t: 2, ramp: .5, resume: 6, targets: [{ route: 'r', delay: 1 }] }] };
const output = planTransport(input);
assert.equal(output.story.actors[0].icon, 'container_truck');
assert.equal(output.story.shots[0].follow, output.story.actors[0].id);
assert.equal(output.story.flows[0].route, 'r');
assert.deepEqual(output.story.routes[0].traffic, [[3,1],[3.5,0],[7,0],[7.5,1]]);
assert.equal(input.story.routes, undefined);
assert.throws(() => planTransport({ ...input, journeys: [{ ...input.journeys[0], mode: 'unknown' }] }));
const readAsset = name => readFileSync(new URL('sprites-25d/' + name, import.meta.url));
const { sprites } = JSON.parse(readAsset('index.json'));
for (const key of ['chip_fab','silicon_wafer','data_center','gantry_crane','container_truck','open_pit',
  'gas_spheres','container_stack','cargo_plane','haul_truck','tanker_vlcc','lng_terminal']) {
  const { file, w, h } = sprites[key];
  const png = readAsset(file);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [w, h, 6], key);
}
const backwards = { ...queue, motion: { ...queue.motion, fromFrac: 1, brakeAt: .2 } };
assert.ok(MS.actorAt(backwards, route, 10, 1).frac > MS.actorAt(backwards, route, 10, 0).frac);
assert.equal(MS.actorAt(backwards, route, 10, 0).direction, -1);
const approach = MS.cameraAt([{ t: 0, center: [70, 40], zoom: 1 }, {
  t: 2, move: 2, zoom: 8, center: [5, 49], track: () => [5, 49] }], 1);
assert.ok(approach.center[0] < 12, 'wide end covers most of the distance');
const paused = { ...story, duration: 30, look: { basemap: 'editorial' }, biomes: [{}],
  actors: [], flows: [{ id: 'f', route: 'r', t0: 0, t1: 30 }], routes: [{ ...route, traffic: [[1,1],[2,0]] }] };
assert.match(Pack.productionGates({ ...pack, duration: 30 }, paused).join(), /静止死区/);
assert.doesNotMatch(Pack.productionGates({ ...pack, duration: 30 }, { ...paused, routes: [route] }).join(), /静止死区/);
assert.match(dockIssues(3.05), /短缝/);
assert.equal(Pack.layoutAt({ ...pack, media: [doc], pip: { enabled: false } }, 1), 'split');
assert.equal(Pack.computeInsetRect({ t0: 1, t1: 6 }, story, {
  ...pack, pip: { enabled: true, shots: [{ t0: 0, t1: 4, mode: 'split' }, { t0: 4, t1: 10, mode: 'pip' }] }
}, { MS }), null);
const auto = { ...doc, layout: 'auto' };
const fallback = planTransport({ ...input, pack: { ...pack, media: [auto] } }, { width: 70, height: 100 });
assert.equal(fallback.pack.media[0].layout, 'dock');
assert.equal(fallback.pack.media[0].dockReason, 'no-safe-inset');
assert.throws(() => planTransport({ ...input, disruptions: [{ t: 2, targets: [{ route: 'r', delay: -1 }] }] }));
assert.throws(() => planTransport({ ...input, journeys: [{ ...input.journeys[0], mode: 'constructor' }] }));
console.log('transport ok');
