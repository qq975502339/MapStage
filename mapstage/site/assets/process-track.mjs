// One clock for schematic optics, conveyors, fluid lines and cutaways.
// Coordinates are local 3-D paper units. No inferred industrial parameters.
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function processTrack(spec) {
  const {path,t0,t1,rate=1,count=8,mode,stops=[]}=spec;
  if (!['beam','pipe','belt','sort','lift','assemble'].includes(mode) ||
    !Array.isArray(path)||path.length<2||!path.every(vector)||
    ![t0,t1,rate].every(Number.isFinite)||t0<0||t1<=t0||rate<=0||
    !Number.isInteger(count)||count<1||count>96||!Array.isArray(stops)||
    stops.some((s,i)=>!Array.isArray(s)||s.length!==2||!s.every(Number.isFinite)||
      s[0]<(i?stops[i-1][1]:t0)||s[0]>=s[1]||s[1]>t1)) throw Error('Invalid process track');
  if (mode==='sort' && (!vector(spec.reject)||path.length<3)) throw Error('Missing separation branch');
  const lengths=path.map((v,i)=>i?Math.hypot(...v.map((x,j)=>x-path[i-1][j])):0);
  if (lengths.slice(1).some(x=>x<1e-6)) throw Error('Zero length segment');
  const total=lengths.reduce((a,b)=>a+b);
  function at(u,reject=false) {
    let d=Math.min(1,Math.max(0,u))*total;
    let i=1;
    while(i<path.length-1&&d>lengths[i]) d-=lengths[i++];
    const end=reject&&i===path.length-1?spec.reject:path[i];
    return end.map((x,j)=>path[i-1][j]+(x-path[i-1][j])*d/lengths[i]);
  }
  return {count,at,phase(t){
    const sec=Math.max(t0,Math.min(t1,t));
    const moving=sec-t0-stops.reduce((v,[a,b])=>v+Math.max(0,Math.min(sec,b)-a),0);
    return moving*rate;
  }};
}
