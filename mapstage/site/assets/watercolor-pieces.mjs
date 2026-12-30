// Die-cut equipment in local paper units. The timeline owns every transform.
import * as THREE from 'three';
import { makeCard, prismFold } from 'papercraft/lib/paperkit-3d.js';
import { movement, liftAt } from './watercolor-motion.mjs';

const timber = '#82553d', steel = '#345969', ochre = '#c58438', cream = '#f2e4c6';
function ink(color, detail) {
  return P => {
    P.fill(color);
    const {x0,y0,w,h} = P.box;
    P.layer(g => {
      g.fillRect(x0,y0+h*.09,w,h*.05);
      if (detail === 'glass') {
        for (let i=0;i<4;i++) g.fillRect(x0+w*(i+.12)/4,y0+h*.5,w*.19,h*.32);
      } else if (detail === 'rib') {
        for (let i=0;i<10;i++) g.fillRect(x0+w*(i+.4)/10,y0+h*.17,w*.018,h*.77);
      }
    }, detail === 'glass' ? steel : '#695441', { lip:.52, depth:.45, shade:.34 });
    P.innerShade('#6f573d',{alpha:.22,blurPx:4});
  };
}
const rect = (w,d) => [[-w/2,d/2],[w/2,d/2],[w/2,-d/2],[-w/2,-d/2]];
const ring = (r,n) => Array.from({length:n},(_,i) => [r*Math.sin(2*Math.PI*i/n),r*Math.cos(2*Math.PI*i/n)]);

export function createMovingPieces(H) {
  const cache = new Map(), updates = [];
  function add(parent,obj,x=0,y=0,z=0) {
    parent.add(obj);
    obj.position.set(x,y,z);
    return obj;
  }
  function copy(key,make) {
    const id = JSON.stringify(key);
    if (!cache.has(id)) cache.set(id,make());
    return cache.get(id).clone();
  }
  function fold(fp,h,color,detail,roof=cream) {
    return copy(['fold',fp,h,color,detail,roof],() => prismFold(fp, {
      paper:H.paper,h,center:true,thickness:.024,edgeWidth:.016,print:{pxPerUnit:72},
      paints:{wall:ink(color,detail),roof:ink(roof)},
    }));
  }
  function card(shape,color,thickness=.035) {
    return copy(['card',shape,color,thickness],() => makeCard(shape,{
      paper:H.paper,paint:ink(color),back:'mirror',thickness,edgeWidth:.013,pxPerUnit:76,
    }));
  }
  function beam(parent,x,y,x1,y1,z,w,color) {
    const len = Math.hypot(x1-x,y1-y);
    const panel = add(parent,card([[-w/2,0],[w/2,0],[w/2,len],[-w/2,len]],color,w*.65),x,y,z);
    panel.rotation.z = -Math.atan2(x1-x,y1-y);
    return panel;
  }
  function cargo(parent,x,y,z,color) {
    return add(parent,fold(rect(1.54,.68),.68,color,'rib',color),x,y,z);
  }
  // Soft occlusion at the waterline / underbody. The depth buffer keeps foreground
  // structures opaque. Mesh lighting continues to supply the directional shadow.
  let wash;
  function contact(root,w,d) {
    if (!wash) {
      const c=document.createElement('canvas'); c.width=c.height=96;
      const g=c.getContext('2d'), gradient=g.createRadialGradient(48,48,0,48,48,48);
      gradient.addColorStop(0,'rgba(42,36,22,.56)');
      gradient.addColorStop(.56,'rgba(52,47,31,.32)');
      gradient.addColorStop(1,'rgba(78,63,40,0)');
      g.fillStyle=gradient; g.fillRect(0,0,96,96);
      wash=new THREE.CanvasTexture(c);
    }
    const plane=add(root,new THREE.Mesh(new THREE.PlaneGeometry(w,d),
      new THREE.MeshBasicMaterial({map:wash,transparent:true,depthWrite:false})),0,.018);
    plane.rotation.x=-Math.PI/2;
  }

  function transfer(track,spec) {
    const {pick,drop,span}=track;
    const rig=add(H.scene,new THREE.Group(),pick.x,0,pick.z);
    rig.rotation.y=Math.atan2(pick.z-drop.z,drop.x-pick.x);
    const base=spec.base ?? 'from';
    if (!['from','to'].includes(base)) throw Error('Invalid crane base');
    const land = x=>base==='from'?x:span-x;
    for (const z of [-1.57,1.57]) {
      for (const sign of [-1,1]) {
        const x=land(sign*1.24);
        beam(rig,x,0,land(sign*.85),4.35,z,.2,steel);
        add(rig,fold(rect(.67,.4),.25,steel),x,0,z);
        beam(rig,land(sign*.96),3.25,land(-sign*.75),4.35,z,.11,ochre);
      }
      beam(rig,-1.8,4.35,span+.76,4.35,z,.22,ochre);
      beam(rig,land(-.85),4.4,land(-.7),6,z,.16,steel);
      for (const x of [-1.7,span*.55,span+.68])
        beam(rig,land(-.7),6,land(x),4.42,z,.044,timber);
      beam(rig,-1.8,4.78,span+.76,4.78,z,.08,steel);
      const n=Math.ceil((span+2.56)/.5);
      for(let i=0;i<=n;i++) {
        const x=-1.8+(span+2.56)*i/n;
        beam(rig,x,4.42,x,4.78,z,.04,steel);
      }
    }
    add(rig,fold(rect(.92,3.45),.66,cream,'glass'),land(-1.32),4.5);
    const trolley=add(rig,fold(rect(.69,3.38),.28,steel),0,4.07);
    const hook=add(H.scene,new THREE.Group());
    add(hook,fold(rect(1.45,.63),.13,ochre));
    const load=cargo(H.scene,0,0,0,spec.color??'#b84a24');
    load.name='transfer:'+spec.from+'→'+spec.to;
    const ropes=[-.5,.5].map(x=>beam(hook,x,.13,x,1.13,0,.045,timber));
    function update(t) {
      const v=track.at(t);
      for(const [obj,p] of [[load,v.cargo],[hook,v.hook]]) {
        obj.position.set(p.x,p.y,p.z); obj.rotation.y=p.yaw;
      }
      trolley.position.x=Math.hypot(v.hook.x-pick.x,v.hook.z-pick.z);
      for(const rope of ropes) rope.scale.y=4.07-v.hook.y-.13;
      load.userData.owner=v.owner;
    }
    updates.push(update); update(0);
    return {load,hook,trolley};
  }
  function crane(root) {
    for (const z of [-.62,.62]) {
      for (const side of [-1,1]) {
        beam(root,3*side,0,2.5*side,4.4,z,.19,steel);
        beam(root,2.81*side,1.65,1.45*side,4.4,z,.095,ochre);
        add(root,fold(rect(.58,.36),.28,timber),3*side,0,z);
      }
      beam(root,-3.55,4.4,3.55,4.4,z,.27,steel);
      beam(root,-3.56,4.97,3.56,4.97,z,.095,ochre);
      for (let j=0;j<14;j++) beam(root,j/2-3.5,4.45+.5*(j%2),j/2-3,4.95-.5*(j%2),z,.066,ochre);
    }
    const trolley = add(root,new THREE.Group(),0,4.05);
    add(trolley,fold(rect(1,1.46),.35,ochre,'glass'));
    const load = cargo(root,0,0,0,'#a85036');
    const ropes = [-.45,.45].map(x=>beam(trolley,x,0,x,-1,0,.035,timber));
    return (t,u) => {
      const {x,y} = liftAt(u);
      trolley.position.x = load.position.x = x;
      load.position.y = y;
      for (const rope of ropes) rope.scale.y = trolley.position.y-y-.68;
    };
  }
  function turbine(root,opts) {
    const rpm = opts.rpm ?? 10;
    if (!Number.isFinite(rpm)) throw Error('Invalid turbine rpm');
    add(root,fold(ring(.16,6),5,cream));
    const rotor = add(root,new THREE.Group(),0,5,.34);
    add(root,fold(rect(.48,.8),.39,steel),0,4.8);
    for (let i=0;i<3;i++) {
      const blade = add(rotor,card([[-.06,0],[.09,0],[.19,.63],[.04,2.38],[-.04,2.42],[-.14,.65]],cream));
      blade.rotation.z = i*Math.PI*2/3;
    }
    add(rotor,card(ring(.22,10),ochre,.12),0,0,.08);
    return t => { rotor.rotation.z = -t*rpm*Math.PI/30; };
  }
  function ship(root) {
    add(root,fold([[-3,.9],[2,.9],[2.85,.52],[3.3,0],[2.85,-.52],[2,-.9],[-3,-.9]],.76,steel,'hull','#ac9370'));
    add(root,fold(rect(.89,1.29),1.05,cream,'glass'),-2.12,.76);
    add(root,fold(rect(1.12,1.56),.42,cream,'glass'),-2.12,1.81);
    for (const x of [-.72,.9]) for (const z of [-.36,.36]) cargo(root,x,.76,z,x>0?timber:ochre);
    const foam = [-1,1].map(s => {
      const strip = add(root,card([[0,0],[.14,.03],[.064,2.8],[-.035,1.1]],'#b0d0c7',.012),-2.79,.028,s*.78);
      strip.rotation.order = 'YXZ';
      strip.rotation.x = -Math.PI/2;
      strip.rotation.y = Math.PI/2+s*.28;
      strip.castShadow = false;
      return strip;
    });
    return (t,u,speed) => {
      for (const strip of foam) {
        strip.visible = speed > .001;
        strip.scale.y = Math.min(1,speed*.63) * (.95+.05*Math.sin(4*t));
      }
    };
  }
  function truck(root,opts) {
    add(root,fold(rect(2.45,.76),.18,steel),0,.35);
    if (!opts.empty) cargo(root,-.36,.53,0,'#516e81');
    add(root,fold(rect(.66,.77),.81,cream,'glass'),.86,.53);
    const wheels = [];
    for (const x of [-.94,-.48,.83]) for (const z of [-.38,.38]) {
      const wheel = add(root,card(ring(.238,12),'#403834',.12),x,.24,z);
      add(wheel,card(ring(.11,8),ochre),0,0,Math.sign(z)*.09);
      wheels.push(wheel);
    }
    return (t,u,speed,distance) => {
      for (const wheel of wheels) wheel.rotation.z = -distance/.238;
    };
  }
  function ripples(root) {
    const strokes = Array.from({length:12},(_,i) => {
      const s = add(root,card([[-.58,0],[-.2,-.035],[.61,0],[.04,.045]],'#a2c3be',.009),
        (i*7%13)*.49-3,.025,i*.38-2);
      s.rotation.x = -Math.PI/2;
      s.castShadow = false;
      return s;
    });
    return t => strokes.forEach((s,i) => {
      s.position.z = i*.38-2+.12*Math.sin(t*1.45+i);
      s.scale.x = .58+.38*Math.cos(t*1.45+i);
    });
  }
  function platform(root) {
    add(root,fold(rect(2.1,1.2),.22,steel,'rib'));
    return ()=>{};
  }
  const builders = {crane,turbine,ship,truck,ripples,platform};
  function place(kind,opts={}) {
    const {parent=H.scene,x=0,y=0,z=0,yaw=0,scale=1,t0=0,t1=6,path} = opts;
    if (!Object.hasOwn(builders,kind) || ![x,y,z,yaw,scale,t0,t1].every(Number.isFinite) ||
        scale<=0 || t0<0 || t1<=t0) throw Error('Invalid moving piece '+kind);
    const follow = path ? movement(path) : null;
    const root = new THREE.Group();
    root.name = kind;
    root.scale.setScalar(scale);
    root.rotation.y = yaw;
    const animate = builders[kind](root,opts);
    if (opts.contact !== false) {
      if (kind==='truck') contact(root,3.6,1.32);
      if (kind==='ship') contact(root,8.6,2.96);
      if (kind==='platform') contact(root,3,1.8);
    }
    add(parent,root,x,y,z);
    const update = t => {
      const sec = Math.max(0,Math.min(t1,t)-t0);
      const pose = follow?.(sec);
      if (pose) {
        root.position.set(x+pose.x,y,z+pose.z);
        root.rotation.y = yaw+pose.yaw;
      }
      animate(sec,sec/(t1-t0), t>=t0 && t<t1 ? (pose?.speed || 0)/scale : 0,(pose?.distance || 0)/scale);
    };
    updates.push(update);
    update(0);
    return root;
  }
  const seek = t => updates.forEach(fn=>fn(t));
  H.onStep(seek);
  H.onRestart(()=>seek(0));
  return {place,seek,transfer};
}
