// Compile subject windows into plain story shots. No geocoding or topic vocabulary.
import { framingIssues, shift } from './framing.mjs';
import { industryIssues } from './industry-audit.mjs';
import MS from '../../tuner/assets/mapstage-story.js';
import Pack from '../../tuner/assets/mapstage-pack.js';
import { shoreline } from '../../site/assets/watercolor-motion.mjs';

const wrap = x => x - 360 * Math.floor((x+180)/360);
const actorsOf = story => {
  const sites = Object.fromEntries((story.sites || []).map(s => [s.id,s]));
  const routes = new Map((story.routes || []).map(r => [r.id,r]));
  return new Map((story.actors || []).map(a => {
    const r = routes.get(a.route);
    const path = a.coords ? MS.routeGeometry({ coords:a.coords, curve:'none' }, sites)
      : r && MS.routeGeometry(r, sites);
    return [a.id, { a, path, at(t) {
      return MS.sliceRoute(path, MS.actorAt(a, r, t, 0).frac).head;
    } }];
  }));
};

function subject(story, f, actors) {
  const site = (story.sites || []).find(s => s.id === f.site);
  const lead = actors.get(f.actor), peer = actors.get(f.partner);
  if (Number(!!f.site) + Number(!!f.actor) !== 1 || (f.site && !site) ||
      (f.actor && !(lead?.path?.length >= 2)) ||
      (f.partner && (!lead || !(peer?.path?.length >= 2) || peer === lead)))
    throw Error('Invalid focus subject ' + JSON.stringify(f));
  const moving = [lead, peer].filter(Boolean);
  if (![f.t0,f.t1].every(Number.isFinite) || f.t0 < 0 || f.t1 > story.duration ||
      f.t1-f.t0 < 4 || moving.some(({a}) => ![a.t0,a.t1].every(Number.isFinite) || a.t0 > f.t0 || a.t1 < f.t1))
    throw Error('Focus needs ≥4s inside the subject window');
  return { site, lead, peer, moving };
}

// Frame the closest approach rather than assuming two routes meet at half time.
function encounter(f, lead, peer) {
  let t = f.t0, min = Infinity;
  for (let i=0; i<=80; i++) {
    const at = f.t0 + (f.t1-f.t0)*i/80;
    const d = MS.haversineKm(lead.at(at),peer.at(at));
    if (d < min) { min = d; t = at; }
  }
  return t;
}

// Keep the lead inside a fraction of the usable frame even in compressed time.
function chase(lead,t0,t1,pack,width,height) {
  const dz=Math.min(shift(pack,true,width,height),shift(pack,false,width,height));
  const zoom=3.05-dz;
  const maxZoom=zoom+.85+Math.max(shift(pack,false,width,height),shift(pack,true,width,height));
  const room=Math.min(width,height*Pack.splitRatioOf(pack,width,height))*.29;
  let ahead=Math.min(.45,(t1-t0)/4);
  for (let i=0;i<=64;i++) {
    const t=t0+(t1-t0)*i/64;
    const here=lead.at(t);
    while(ahead>.001) {
      const pt=MS.projectGround(lead.at(Math.min(t+ahead,t1)),{center:here,zoom:maxZoom,pitch:0},width,height);
      if(pt && Math.hypot(pt.x-width/2,pt.y-height/2)<=room) break;
      ahead*=.8;
    }
  }
  return {zoom,lead:ahead,tracking:1,follow:lead.a.id};
}

// Replace only a declared route framing. Never pick an arbitrary branch of
// an ambiguous network, or silently discard extra places requested via fit.
export function regionalize(story,pack,width,height) {
  const actors=actorsOf(story);
  const sites=Object.fromEntries((story.sites||[]).map(s=>[s.id,s]));
  const routes=Object.fromEntries(story.routes.map(r=>[r.id,r]));
  for (const [i,s] of story.shots.entries()) {
    const ids=s.corridors??(typeof s.fit==='string'&&s.fit.startsWith('route:')?[s.fit.slice(6)]:null);
    if (!Array.isArray(ids)||ids.some(id=>!Object.hasOwn(routes,id)))continue;
    let tooWide=false;
    if (s.corridors) {
      try { MS.regionalPoints(s, routes, sites); }
      catch(e) { if(e.code!=='CORRIDOR_RANGE')throw e; tooWide=true; }
      if(!tooWide) {
        for(const split of [true,false]) {
          const h=split?Math.round(height*Pack.splitRatioOf(pack,width,height)):height;
          try {
            const cam=MS.directedShots({...story,shots:[s]},{w:width,h})[0];
            if(MS.effectiveZoom(cam.zoom,shift(pack,split,width,height))<2.5)tooWide=true;
          } catch(e) { if(e.code!=='CORRIDOR_RANGE')throw e; tooWide=true; }
        }
      }
    }
    const until=story.shots[i+1]?.t??story.duration;
    const active=[...actors.values()].filter(({a})=>ids.includes(a.route)&&a.t0<=s.t&&a.t1>=until);
    const selected=active.filter(({a})=>s.follow ? a.id===s.follow : routes[a.route].role==='primary');
    const main=selected.length===1?selected[0]:!s.follow&&active.length===1?active[0]:null;
    const long=main&&MS.sliceRoute(main.path,1).totalKm*Math.abs((main.a.motion?.toFrac??1)-(main.a.motion?.fromFrac??0))>=1200;
    if(!tooWide && (!long||s.corridors))continue;
    if(!main || s.partner || Array.isArray(s.fit)) throw Error('shot '+s.t+' 超出区域范围，请按主线拆分接力或明确 follow');
    delete s.corridors;delete s.fit;
    Object.assign(s,chase(main,s.t,until,pack,width,height),{center:main.at(s.t),drift:false});
    if(i>0)s.cut=true;
  }
}

export function direct(story, pack, windows, width, height) {
  if (!Array.isArray(windows) || !windows.length) throw Error('Expected direction windows');
  const actors = actorsOf(story);
  const pad = { left:width*.19, right:width*.19, top:height*.13, bottom:height*.13 };
  const fit = pts => MS.fitCamera(pts, { width, height, padding:pad, pitch:24, maxZoom:14 });
  let end = 0;
  story.focus = [];
  for (const f of windows) {
    const { site, lead, peer, moving } = subject(story,f,actors);
    if (f.t0 < end || story.shots.some(s => s.t >= f.t0 && s.t < f.t1))
      throw Error('Overlapping direction or manual shots');
    end = f.t1;
    const span = f.t1-f.t0;
    const path = site ? [site.lngLat] : Array.from({length:33}, (_,i) => lead.at(f.t0+span*i/32));
    const overview = site ? null : fit(path);
    const follow = !site && !peer && MS.sliceRoute(path,1).totalKm >= 1200
      ? chase(lead,f.t0,f.t1,pack,width,height) : null;
    const base = site ? f.zoom ?? 7 : follow?.zoom ?? overview.zoom;
    if (!Number.isFinite(base) || base < 0 || base > 16) throw Error('Invalid focus extent');
    const mid = peer ? encounter(f,lead,peer) : f.t0 + span*.53;
    const close = Math.max(f.t0+span*.34,Math.min(f.t1-span*.34,mid));
    const focus = { t0:f.t0, t1:f.t1, ...(site ? {site:f.site} : {actor:f.actor}), ...(peer ? {partner:f.partner} : {}) };
    story.focus.push(focus);
    // Values are design pixels at 1080 wide. Explicit sizes are preserved.
    for (const {a} of moving) if (a.size == null) a.size = peer ? 172 : 202;
    function frame(t, zoom, pitch, bearing, move, weight) {
      let center = site ? site.lngLat : peer || t !== f.t0 ? lead.at(t) : overview.center;
      if (peer) {
        const b = peer.at(t);
        const other = [center[0]+wrap(b[0]-center[0]),b[1]];
        zoom = Math.min(zoom,fit([center,other]).zoom);
        center = [(center[0]+other[0])/2,(center[1]+b[1])/2];
      }
      story.shots.push({ t, ...(move>0 && {move}), center:[wrap(center[0]),center[1]], zoom, pitch, bearing, drift:false,
        ...(!site && { follow:f.actor, tracking:follow?.tracking??weight }), ...(follow && {lead:follow.lead}), ...(peer && { partner:f.partner }) });
    }
    const wide = Math.max(0,Math.min(13,base - (peer ? .45 : 0)));
    let near = Math.min(17,wide + (peer ? 2.25 : follow ? .85 : 1.45));
    // The tight shot has a hold and two ramps. Limit magnification along
    // both ramps as well as at closest approach, including a moving pair.
    const exit = peer ? Math.min(f.t1-span*.08,close+2.35) : f.t1-span*.08;
    const push = Math.min(2.4,(close-f.t0)*.82), pull = peer ? exit-close-.15 : Math.min(2,(f.t1-close)*.72);
    if (peer) {
      for (let i=0; i<=64; i++) {
        const t = f.t0+span*i/64;
        const k = MS.smoothstep((t-close+push)/push)*MS.smoothstep((exit-t)/pull);
        if (k < .01) continue;
        const a = lead.at(t), b = peer.at(t);
        const limit = fit([a,[a[0]+wrap(b[0]-a[0]),b[1]]]).zoom;
        near = Math.min(near, (limit-(wide+.1)*(1-k))/k);
      }
    }
    if (near < wide+.55) throw Error('Insufficient room to frame this encounter');
    const first = f.t0 === 0;
    frame(f.t0,wide,23,0,0,peer ? 1 : .1);
    if (!first) story.shots.at(-1).cut = true;
    frame(close,near,34,12,push,1);
    frame(exit,peer || site ? wide+.1 : wide+.55,26,-5,pull,peer ? 1 : .86);
  }
  // Explicit presenter edits always win. No source means no vacant stage.
  if (!pack.pip?.shots?.length) {
    pack.pip ??= {};
    if (!pack.pip.src) {
      pack.pip.enabled = false;
      pack.layout = 'full';
    }
    else if (pack.pip.enabled !== false) {
      pack.pip.enabled = true;
      pack.pip.shots = Pack.planPresenterShots(pack,story);
    }
  }
}

export function directionIssues(story, pack, width=720, height=1280, fps) {
  const errors = new Set(), paths = new Map();
  try {
    for (const message of industryIssues(story,pack)) errors.add(message);
    for (const b of story.biomes || []) {
      if (!b.upright) continue;
      const surfaceAt = b.land && shoreline(b.land);
      for (const it of b.items) {
        if (it.surface && (!surfaceAt || surfaceAt(...it.lngLat) !== it.surface))
          errors.add('biome '+b.id+' '+it.sprite+' 缺少岸线或锚点与水陆不符');
      }
    }
    for (const issue of framingIssues(story,pack,width,height,fps))
      errors.add(issue.t+' 有效 zoom '+issue.effZ+' < 2.50，请用区域接力或中景跟随');
    if (story.focus == null) return [...errors];
    if (!Array.isArray(story.focus)) return [...errors,'focus must be an array'];
    const actors = actorsOf(story);
    let end = 0;
    for (const f of story.focus) {
      const { site, moving } = subject(story,f,actors);
      const name = f.actor || f.site;
      const fail = msg => errors.add(name + ' ' + f.t0 + '–' + f.t1 + 's ' + msg);
      if (f.t0 < end) fail('焦点时间重叠');
      end = f.t1;
      if ((pack.media || []).some(m => m.layout === 'full' && m.t0 < end && m.t1 > f.t0) ||
          (story.panoramas || []).some(p => p.t0 < end && p.t1 > f.t0)) fail('全屏素材遮住地图主体');
      let min = Infinity, max = -Infinity, turns = 0, sign = 0, prev;
      const drift = story.cameraDrift === false ? 0 : (story.cameraDrift ?? (story.look?.basemap === 'editorial' ? .044 : 0));
      const n = Math.ceil((end-f.t0)*8);
      for (let i=0; i<=n; i++) {
        const t = f.t0+(end-f.t0)*i/(n+.001);
        const split = Pack.layoutAt(pack,t) === 'split';
        const h = split ? Math.round(height*Pack.splitRatioOf(pack,width,height)) : height;
        if (!paths.has(h)) paths.set(h, MS.directedShots(story,{w:width,h}));
        const raw = MS.cameraAt(paths.get(h),t,{duration:story.duration,drift});
        const dz = split || (height>width && pack.fullZoomDelta == null) ? pack.splitZoomDelta ?? -.45 : pack.fullZoomDelta ?? 0;
        const zoom = raw.zoom + dz*(1-MS.smoothstep((raw.zoom-6.5)/2));
        min = Math.min(min,zoom); max = Math.max(max,zoom);
        if (prev != null && Math.abs(raw.zoom-prev) > .006) {
          const d = Math.sign(raw.zoom-prev);
          if (sign && d !== sign) turns++;
          sign = d;
        }
        prev = raw.zoom;
        const presenter = Pack.presenterSpecAt(pack,t,{width,height,safePx:height*(pack.safeArea?.bottomPct || 0)});
        const boxes = [];
        for (const target of site ? [null] : moving) {
          const pt = MS.projectGround(site ? site.lngLat : target.at(t),{...raw,zoom},width,h);
          const r = site ? 18 : (target.a.size || 56)*Math.max(.45,Math.min(1.5,width/1080))*.5;
          if (!site && r*2 < width*.09) fail('主体过小');
          if (!pt || pt.x < r || pt.x > width-r || pt.y < .08*h+r || pt.y > .94*h-r) fail('主体出框或侵入字幕区');
          if (!pt) continue;
          if (presenter && presenter.mode !== 'split' && pt.x+r > presenter.left && pt.x-r < presenter.left+presenter.width &&
            pt.y+r > presenter.top && pt.y-r < presenter.top+presenter.height) fail('主持人遮挡主体');
          if (boxes.some(b => Math.hypot(pt.x-b.x,pt.y-b.y) < .56*(r+b.r))) fail('交会主体相互遮挡');
          boxes.push({...pt,r});
        }
      }
      if (max-min < .55) fail('景别单一');
      if (turns > 1) fail('反复无效推拉');
    }
  } catch (e) { errors.add('focus: '+e.message); }
  return [...errors];
}
