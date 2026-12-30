import * as T from 'three';
import { processTrack } from './process-track.mjs';

// Exploded and cutaway views use the scene camera, occlusion and paper palette.
export function installProcess(H,spec) {
  const track=processTrack(spec);
  const {mode,path,radius:r=.18,color='#bb532a'}=spec;
  if (!Number.isFinite(r)||r<=0) throw Error('Invalid process radius');
  const root=new T.Group();
  root.name='process:'+mode;
  const steel='#395568', brass='#c89142', ivory='#f7e8c8';
  function mesh(shape,p,ink,opacity=1) {
    const mat=new T.MeshStandardMaterial({color:ink,roughness:.87,transparent:opacity<1,opacity,depthWrite:opacity===1});
    const o=new T.Mesh(shape,mat);
    o.position.set(...p);o.receiveShadow=true;o.castShadow=opacity===1;
    root.add(o);
    return o;
  }
  const box=(p,w,h,d,c)=>mesh(new T.BoxGeometry(w,h,d),p,c);
  function tube(a,b,width,ink,opacity=1) {
    const delta=new T.Vector3(...b).sub(new T.Vector3(...a));
    const o=mesh(new T.CylinderGeometry(width,width,delta.length(),16),b.map((x,j)=>(x+a[j])/2),ink,opacity);
    o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize());
    return o;
  }
  const beam=mode==='beam', belt=mode==='belt'||mode==='sort';
  const offset=(p,x,y,z)=>[p[0]+x,p[1]+y,p[2]+z];
  const rollers=[];
  function connect(a,b) {
    if(beam) tube(a,b,r*.16,brass);
    else if(belt){
      for (const side of [-1,1]) tube(offset(a,0,-r,side*r*1.6),offset(b,0,-r,side*r*1.6),r*.32,steel);
      const n=Math.min(80,Math.ceil(Math.hypot(...a.map((v,j)=>b[j]-v))/(1.25*r)));
      for(let i=0;i<n;i++){
        const p=a.map((v,j)=>v+(b[j]-v)*i/n);
        rollers.push(tube(offset(p,0,-1.42*r,-1.5*r),offset(p,0,-1.42*r,1.5*r),r*.53,brass));
      }
    } else if(mode==='pipe') {
      tube(a,b,r*1.54,steel,.26);
      const axis=new T.Vector3(...b).sub(new T.Vector3(...a)).normalize();
      const outer=new T.Vector3(0,0,1).cross(axis);
      if(outer.lengthSq()<.001)outer.set(1,0,0);
      outer.normalize().multiplyScalar(1.48*r);
      for(const side of [-1,1]) {
        const off=outer.clone().multiplyScalar(side).toArray();
        tube(offset(a,...off),offset(b,...off),r*.105,steel);
      }
      for(const p of [a,b]) mesh(new T.SphereGeometry(r*1.65,16,10),p,steel,.43);
    } else if(mode==='lift') tube(a,b,r*.16,steel);
  }
  path.slice(1).forEach((p,i)=>connect(path[i],p));
  if(mode==='sort')connect(path.at(-2),spec.reject);
  if(belt||mode==='pipe'||beam) {
    for(const p of [...path,...(mode==='sort'?[spec.reject]:[])]) {
      const h=p[1]-r*(belt?1.6:1);
      if(h<=0)continue;
      box([p[0],h/2,p[2]],.12,h,.2,steel);
      box([p[0],.08,p[2]],.95,.16,.72,brass);
      if(mode==='pipe')box([p[0],h,p[2]],.54,.18,1.1,steel);
    }
  }
  if(beam) path.forEach((p,i)=>{
    const mirror=box(p,r*5,r*.55,r*3,steel);
    if(i>0&&i<path.length-1) {
      const dir=j=>new T.Vector3(...path[j]).sub(new T.Vector3(...p)).normalize();
      const normal=dir(i+1).add(dir(i-1));
      if(normal.lengthSq()<1e-8) throw Error('Beam needs a turning point');
      mirror.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),normal.normalize());
    } else mirror.rotation.z=Math.PI/2;
  });
  const single=mode==='lift'||mode==='assemble';
  const items=Array.from({length:single?1:track.count},(_,i)=>{
    const ink=mode==='sort'&&i%2?steel:color;
    if(belt||single)return box(path[0],1.65*r,1.6*r,2*r,ink);
    const o=mesh(new T.SphereGeometry(r*(beam?.54:.85),16,10),path[0],beam?ivory:ink);
    if(beam)o.material.emissive.set('#ec922d');
    return o;
  });
  function update(t) {
    const phase=track.phase(t);
    root.visible=t>=spec.t0&&(t<=spec.t1||!!spec.hold);
    rollers.forEach(o=>{
      o.userData.home??=o.quaternion.clone();
      o.quaternion.copy(o.userData.home);
      o.rotateY(phase*Math.PI*2);
    });
    items.forEach((o,i)=>{
      const u=single?Math.min(1,phase):(phase+i/items.length)%1;
      o.position.set(...track.at(u,mode==='sort'&&i%2===1));
    });
  }
  H.scene.add(root);H.onStep(update);H.onRestart(()=>update(0));update(0);
  return root;
}
