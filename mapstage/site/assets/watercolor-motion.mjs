// Absolute-time scene mechanics. Local coordinates are [east, south] in paper units.
const mix = (a,b,k) => a+(b-a)*k;
const smooth = x => { const u = Math.min(1,Math.max(0,x)); return u*u*(3-2*u); };
const point = (p,n) => Array.isArray(p) && p.length === n && p.every(Number.isFinite);

// Prepare a local coastline once. Use the same projection as the painted page.
export function shoreline(geo, project = p => p) {
  const polygons = [];
  function collect(g) {
    if (g?.type === 'FeatureCollection') g.features.forEach(collect);
    else if (g?.type === 'Feature') collect(g.geometry);
    else if (g?.type === 'MultiPolygon') g.coordinates.forEach(coordinates=>collect({type:'Polygon',coordinates}));
    else if (g?.type === 'Polygon' && g.coordinates.length) polygons.push(g.coordinates.map(ring => {
      const pts = ring.map(p=>project(p));
      if (pts.length<4 || pts.some(p=>!point(p,2)) || pts[0].some((v,i)=>v!==pts.at(-1)[i]))
        throw Error('Invalid shoreline ring');
      return pts;
    }));
    else throw Error('Expected land polygons');
  }
  collect(geo);
  if (!polygons.length) throw Error('Empty shoreline');
  function inside(ring,x,z) {
    let hit = false;
    for (let i=1;i<ring.length;i++) {
      const [ax,az] = ring[i-1], [bx,bz] = ring[i];
      if ((az>z)!==(bz>z) && x < ax+(bx-ax)*(z-az)/(bz-az)) hit = !hit;
    }
    return hit;
  }
  return (x,z) => polygons.some(([outer,...holes]) =>
    inside(outer,x,z) && !holes.some(r=>inside(r,x,z))) ? 'land' : 'water';
}

export function movement(keys) {
  if (!Array.isArray(keys) || keys.length < 2 || keys.some((p,i) =>
    !point(p,3) || p[0] < 0 || (i && p[0] <= keys[i-1][0]))) throw Error('Expected increasing [seconds,x,z] path');
  let distance = 0;
  const segments = keys.slice(1).map(([end,x,z],i) => {
    const [start,x0,z0] = keys[i], dx = x-x0, dz = z-z0;
    const length = Math.hypot(dx,dz), offset = distance;
    distance += length;
    return { start,end,x0,z0,dx,dz,length,offset,speed:length/(end-start), yaw:Math.atan2(-dz,dx) };
  });
  return t => {
    const s = segments.find(s => t < s.end) || segments.at(-1);
    const u = Math.min(1,Math.max(0,(t-s.start)/(s.end-s.start)));
    const tangent = s.speed ? s : segments.findLast(p => p.end <= s.start && p.speed) || segments.find(p => p.speed);
    return { x:s.x0+s.dx*u, z:s.z0+s.dz*u, yaw:tangent?.yaw || 0,
      distance:s.offset+s.length*u, speed:t >= s.start && t < s.end ? s.speed : 0 };
  };
}

// The carrier origin, deck socket and crane rail use the same ground coordinates.
// Sample at absolute times so backwards seeking cannot duplicate a payload.
export function carrierSocket(p) {
  const path = p.path && movement(p.path);
  const socket = p.socket ?? ({ship:[.9,1.44,.36], truck:[-.36,.53,0], platform:[0,.22,0]})[p.kind];
  if (!point(socket,3) || ![p.t0??0,p.t1??6,p.scale??1].every(Number.isFinite) ||
      (p.t0??0)>=(p.t1??6) || (p.scale??1)<=0) throw Error('Invalid deck socket');
  return t => {
    const v = path?.(Math.max(0,Math.min(t,p.t1??6)-(p.t0??0)));
    const yaw = (p.yaw??0)+(v?.yaw??0), c=Math.cos(yaw), s=Math.sin(yaw);
    const [x,y,z] = socket.map(a=>a*(p.scale??1));
    return { x:(p.x??0)+(v?.x??0)+c*x+s*z, y:(p.y??0)+y,
      z:(p.z??0)+(v?.z??0)+c*z-s*x, yaw };
  };
}

export function transferTrack(plan, spec) {
  const {from,to,t0,t1,clearance=2.68} = spec;
  const a = plan.find(p=>p.id===from), b = plan.find(p=>p.id===to);
  if (!a || !b || !from || !to || from===to || ![t0,t1,clearance].every(Number.isFinite) ||
      t0<0 || t1<=t0 || a.parent || b.parent || a.scale!==undefined && a.scale!==1 ||
      b.scale!==undefined && b.scale!==1) throw Error('Invalid transfer carriers or window');
  const start = carrierSocket(a), end = carrierSocket(b), pick=start(t0), drop=end(t1);
  const span=Math.hypot(drop.x-pick.x,drop.z-pick.z);
  if (!(span>=1 && span<=9 && clearance>=Math.max(pick.y,drop.y)+.2 && clearance<=3.1))
    throw Error('Invalid crane clearance or span');
  // Around contact, both endpoints must wait for the spreader to clear.
  for (const [p,pose,t] of [[a,start,t0],[b,end,t1]]) {
    const expected = pose(t), margin = Math.min(.25,(t1-t0)/8);
    for (const sec of [t-margin,t+margin,...(p.path||[]).map(k=>k[0]+(p.t0??0))]) {
      if (Math.abs(sec-t)>margin+1e-6) continue;
      const now=pose(sec);
      if (Math.hypot(now.x-expected.x,now.z-expected.z,now.yaw-expected.yaw)>.001)
        throw Error('Moving carrier at handoff '+p.id);
    }
  }
  const yawDelta=Math.atan2(Math.sin(drop.yaw-pick.yaw),Math.cos(drop.yaw-pick.yaw));
  return {pick,drop,span,at(t) {
    const u=(t-t0)/(t1-t0), k=smooth((u-.28)/.44);
    const rail = {x:mix(pick.x,drop.x,k),z:mix(pick.z,drop.z,k),yaw:pick.yaw+k*yawDelta};
    const y = u<.5 ? mix(pick.y,clearance,smooth(u/.28)) : mix(clearance,drop.y,smooth((u-.72)/.28));
    const owner = u<0 ? from : u>1 ? to : 'hoist';
    const cargo = u<0 ? start(t) : u>1 ? end(t) : {...rail,y};
    const raised = smooth(Math.max(-u,u-1)*5);
    return {owner,cargo,hook:{...rail,y:mix(y+.68,clearance+.68,raised)}};
  }};
}

export function liftAt(u, from=-2, to=2, clearance=2.7) {
  return { x:mix(from,to,smooth((u-.28)/.44)), y:clearance*(smooth(u/.28)-smooth((u-.72)/.28)) };
}

// pitch = degrees down from the horizon. The host handles the map projection during fades.
export function tourPose(keys) {
  if (!Array.isArray(keys) || keys.length < 2 || keys.some((p,i) => !p || !point(p.target,3) ||
      ![p.t,p.pitch,p.yaw,p.distance].every(Number.isFinite) || p.distance <= 0 ||
      p.pitch < 1 || p.pitch >= 90 || p.t < 0 || (i && p.t <= keys[i-1].t)))
    throw Error('Invalid camera tour');
  return t => {
    const i = keys.findIndex((k,j) => j && k.t >= t);
    const b = i<0 ? keys.at(-1) : keys[i], a = i<0 ? keys.at(-2) : keys[i-1];
    const k = smooth((t-a.t)/(b.t-a.t));
    const target = a.target.map((v,j) => mix(v,b.target[j],k));
    const pitch = mix(a.pitch,b.pitch,k)*Math.PI/180;
    const delta = b.yaw-a.yaw;
    const yaw = (a.yaw + k*(delta-360*Math.round(delta/360)))*Math.PI/180;
    const d = mix(a.distance,b.distance,k), r = d*Math.cos(pitch);
    return { target, position:[target[0]+r*Math.sin(yaw),target[1]+d*Math.sin(pitch),target[2]+r*Math.cos(yaw)] };
  };
}

export function setWatercolorTour(H, keys) {
  const pose = tourPose(keys);
  H.setCameraController((t,dt,{camera,target,setFocus,lights,shadowAt,fitShadow}) => {
    const p = pose(t);
    target.set(...p.target);
    camera.position.set(...p.position);
    camera.lookAt(target);
    setFocus(...p.target);
    shadowAt.copy(target);
    fitShadow(lights,shadowAt);
  });
}
