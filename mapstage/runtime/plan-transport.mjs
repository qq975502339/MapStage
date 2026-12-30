// Compile explicit, sourced transport beats into ordinary portable story/pack data.
// There is no per-film vocabulary or inferred geography in the renderer.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bufferedTargets } from './lib/industry-audit.mjs';
import MS from '../tuner/assets/mapstage-story.js';
import Pack from '../tuner/assets/mapstage-pack.js';
import { direct, directionIssues, regionalize } from './lib/direction.mjs';

const modes = {
  sea: { icon: 'tanker_vlcc', color: '#26738a', angle: -30 },
  air: { icon: 'cargo_plane', color: '#b16824', angle: -26 },
  road: { icon: 'container_truck', color: '#956636', angle: -25 },
  haul: { icon: 'haul_truck', color: '#aa602c', angle: -25 },
  pipe: { color: '#16735b' },
};

export function planTransport(input, { width = 720, height = 1280 } = {}) {
  const { story, pack, journeys = [], disruptions = [], direction } = structuredClone(input);
  if (!story || !pack || story.duration !== pack.duration || !Array.isArray(journeys) || !Array.isArray(disruptions))
    throw Error('Expected story and pack with the same duration, and arrays of journeys and disruptions');
  for (const key of ['actors', 'flows', 'routes', 'shots']) story[key] ??= [];
  story.icons ??= {};
  const routes = new Map(story.routes.map(r => [r.id, r]));
  for (const j of journeys) {
    const mode = Object.hasOwn(modes, j.mode) && modes[j.mode];
    if (!Number.isFinite(j.t0) || !Number.isFinite(j.t1) || j.t0 < 0 || j.t1 > story.duration ||
        (j.ease && !['inOut', 'outCubic', 'linear'].includes(j.ease)) ||
        (j.queue && !mode?.icon)) throw Error('Invalid journey parameters ' + j.id);
    if (!mode || !j.id || routes.has(j.id) || !(j.t1 > j.t0)) throw Error('Invalid journey ' + j.id);
    const { id, t0, t1, coords, via, mode: transport } = j;
    const draw = j.draw ?? [t0, t0 + (t1 - t0) * 0.6];
    const route = { id, draw, hold: t1, coords, via, transport, role: j.role || 'primary',
      color: j.color || mode.color, width: j.width || 3.2, head: false, ghost: false,
      curve: transport === 'air' ? 'auto' : 'none', contextOpacity: j.contextOpacity ?? 0.5 };
    routes.set(id, route);
    story.routes.push(route);
    const actorId = id + '-load';
    if (mode.icon) {
      const icon = j.icon || mode.icon;
      if (icon === mode.icon) story.icons[icon] ??= '/studio/assets/sprites-25d/' + icon + '.png';
      const motion = j.queue ? { ...j.queue, mode: 'queue' } : { mode: 'glide', ease: j.ease ?? 'inOut' };
      const actor = { id: actorId, route: id, t0, t1, icon, size: j.size ?? (direction ? undefined : 96),
        isoFlip: true, naturalAngle: j.naturalAngle ?? mode.angle, motion };
      if (!j.queue && ['sea', 'air'].includes(transport))
        actor.wake = { width: 3, color: '#f5eeda', lenPct: 0.14 };
      story.actors.push(actor);
    }
    if (!j.queue && (transport === 'pipe' || j.stream))
      story.flows.push({ id: id + '-stream', route: id, t0, t1, color: route.color,
        coreColor: '#fff2cd', period: 3.2, count: 3 });
    if (j.shot) {
      const shot = { t: t0, fit: 'route:' + id, pitch: 26, ...j.shot };
      if (mode.icon && shot.tracking > 0) shot.follow = actorId;
      story.shots.push(shot);
    }
  }
  for (const event of disruptions) {
    if (event.stages) {
      if (event.targets || (event.rate??0)!==0) throw Error('Stock delay applies to complete stoppages only');
      event.targets=bufferedTargets(event);
    }
    if (!Number.isFinite(event.t) || event.t < 0 || !Array.isArray(event.targets) || !event.targets.length ||
        (event.resume != null && !Number.isFinite(event.resume))) throw Error('Invalid disruption');
    for (const target of event.targets) {
      if (target.delay != null && (!Number.isFinite(target.delay) || target.delay < 0))
        throw Error('Invalid disruption delay');
      const route = routes.get(target.route);
      if (!route) throw Error('Unknown route ' + target.route);
      const t = event.t + (target.delay ?? 0);
      const ramp = event.ramp ?? 0.6;
      if (!(Number.isFinite(ramp) && ramp > 0 && t >= 0) || (event.resume != null && event.resume <= event.t + ramp))
        throw Error('Invalid disruption window');
      route.traffic ??= [];
      const prev = route.traffic.at(-1);
      route.traffic.push([t, prev ? prev[1] : 1], [t + ramp, event.rate ?? 0]);
      if (event.resume != null) {
        const resume = event.resume + (target.delay ?? 0);
        route.traffic.push([resume, event.rate ?? 0], [resume + ramp, 1]);
      }
    }
  }
  if (direction != null) {
    direct(story, pack, direction, width, height);
    for (const a of story.actors) a.size ??= 96;
  }
  story.shots.sort((a,b) => a.t - b.t);
  regionalize(story,pack,width,height);
  const errors = MS.lintStory(story);
  if (story.shots.some((s,i) => i && s.t === story.shots[i-1].t)) errors.push('Duplicate camera beat');
  if (errors.length) throw Error(errors.join('\n'));
  const adaptive = (pack.media || []).filter(m => m.layout === 'auto');
  for (const m of adaptive) m.layout = 'inset';
  for (const m of adaptive) {
    if (!Pack.computeInsetRect(m, story, pack, { MS, width, height })) {
      m.layout = 'dock';
      m.dockReason = 'no-safe-inset';
    }
  }
  for (const m of adaptive) {
    if (m.layout === 'inset' && !Pack.computeInsetRect(m, story, pack, { MS, width, height }))
      throw Error('Layout changed during inset ' + m.id + ', split or move this clip');
  }
  Pack.validatePack(pack);
  const gates = [...Pack.productionGates(pack, story), ...directionIssues(story, pack, width, height)];
  if (gates.length) throw Error(gates.join('\n'));
  return { story, pack };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , file, dir] = process.argv;
  if (!dir) throw Error('node plan-transport.mjs plan.json NEW_DIR');
  const result = planTransport(JSON.parse(readFileSync(file, 'utf8')));
  mkdirSync(dir, { recursive: true });
  for (const name of Object.keys(result)) {
    if (existsSync(join(dir, name + '.json'))) throw Error('Choose a new directory for story and pack');
  }
  for (const [name, data] of Object.entries(result))
    writeFileSync(join(dir, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}
