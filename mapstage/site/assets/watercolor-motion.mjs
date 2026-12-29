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
