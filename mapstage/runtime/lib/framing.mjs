import MS from '../../tuner/assets/mapstage-story.js';
import Pack from '../../tuner/assets/mapstage-pack.js';

export const MIN_ZOOM = 2.5;
export function shift(pack,split,width,height) {
  const delta=pack.splitZoomDelta ?? -.45;
  return split ? delta : pack.fullZoomDelta ?? (height>width ? delta : 0);
}

// A map can still be visible under a dissolve. Only fully opaque material
// suppresses the scale check. Include both sides of every authored cut.
export function framingIssues(story,pack,width,height,fps=story.fps??24,splitHeight) {
  if(!story.shots?.length) return [];
  if(!Number.isFinite(fps)||fps<=0||!Number.isFinite(story.duration)||story.duration<=0)
    throw Error('无效时长或帧率');
  const scenes=story.panoramas||[];
  const splitH=splitHeight??Math.round(height*Pack.splitRatioOf(pack,width,height));
  const paths=new Map(), issues=[];
  const opts={duration:story.duration,drift:story.cameraDrift===false?0:
    (story.cameraDrift??(story.look?.basemap==='editorial' ? .044 : 0))};
  const times=new Set([0,story.duration]);
  for(let i=0;i<story.duration*fps;i++) times.add(i/fps);
  for(const entry of [...story.shots,...scenes,...(pack.media||[]),...(pack.overlays||[]),...(pack.pip?.shots||[])]) {
    for(const t of [entry.t,entry.t0,entry.t1,entry.t-entry.move,entry.t0+entry.fade,entry.t1-entry.fade]) {
      if(!Number.isFinite(t)||t<0||t>story.duration)continue;
      times.add(t);
      if(t>0)times.add(Math.max(0,t-.00001));
    }
  }
  let run=null;
  for(const t of [...times].sort((a,b)=>a-b)) {
    const scene=scenes.find(p=>t>=p.t0&&t<p.t1);
    const alpha=scene?opacity(scene,t):0;
    if(alpha>=1||Pack.mediaFullAt(pack,t)) {
      run=null; continue;
    }
    const split=Pack.layoutAt(pack,t,undefined,undefined,{panoramaActive:alpha>.05})==='split';
    const h=split?splitH:height;
    if(!paths.has(h))paths.set(h,MS.directedShots(story,{w:width,h}).sort((a,b)=>a.t-b.t));
    const raw=MS.cameraAt(paths.get(h),t,opts);
    const z=MS.effectiveZoom(raw.zoom,shift(pack,split,width,height));
    if(!Number.isFinite(z))throw Error('无效相机缩放 '+t+'s');
    if(z>=MIN_ZOOM-1e-8){run=null;continue;}
    if(!run) {
      run={start:t,lowest:Infinity};
      issues.push(run);
    }
    run.end=t;
    if(z<run.lowest)Object.assign(run,{lowest:z,at:t,raw:raw.zoom});
  }
  return issues.map(r=>({t:r.start.toFixed(3)+'-'+r.end.toFixed(3)+'s',
    effZ:+r.lowest.toFixed(4),rawZ:+r.raw.toFixed(4),text:'最低点 '+r.at.toFixed(3)+'s'}));
}

function opacity(clip,t) {
  const fade=clip.fade??Math.min(.4,(clip.t1-clip.t0)/2);
  return fade?MS.smoothstep(Math.min(t-clip.t0,clip.t1-t)/fade):1;
}
