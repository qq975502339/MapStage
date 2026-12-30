import assert from 'node:assert/strict';
import MS from './mapstage-story.js';
import Pack from './mapstage-pack.js';
import {transferTrack,carrierSocket} from '../../site/assets/watercolor-motion.mjs';
import {processTrack} from '../../site/assets/process-track.mjs';
import {industryIssues,bufferedTargets} from '../../runtime/lib/industry-audit.mjs';
import {directionIssues} from '../../runtime/lib/direction.mjs';

const truck={id:'a',kind:'truck',x:.36,t1:10,path:[[0,-4,0],[2,0,0],[4,0,0],[6,6,0]]};
const ship={id:'b',kind:'ship',x:-.9,z:3,t1:10,path:[[0,0,0],[8,0,0],[10,4,0]]};
const window={from:'a',to:'b',t0:3,t1:7};
const track=transferTrack([truck,ship],window);
for(const t of [0,2,3,7,8,10]){
  const p=track.at(t);
  const deck=carrierSocket(t<=3?truck:ship)(t);
  for(const k of ['x','y','z'])assert.ok(Math.abs(p.cargo[k]-deck[k])<1e-10);
}
const pose=track.at(5);
assert.equal(pose.owner,'hoist');
assert.equal(pose.cargo.y,2.68);
assert.equal(pose.hook.y,pose.cargo.y+.68);
assert.equal(track.at(9).owner,'b');
assert.deepEqual(track.at(5),pose);
assert.throws(()=>transferTrack([truck,ship],{...window,t0:1}),/Moving/);
assert.throws(()=>transferTrack([truck,ship],{...window,to:'c'}));
assert.throws(()=>transferTrack([truck,ship],{...window,clearance:.4}));
const spec={mode:'sort',t0:0,t1:10,stops:[[2,4]],path:[[0,0,0],[1,0,0],[3,0,0]],reject:[1,2,0]};
for (const mode of ['beam','pipe','belt','sort','assemble','lift']) {
  const f=processTrack({...spec,mode});
  assert.equal(f.phase(4),f.phase(2));
  assert.equal(f.phase(8),6);
  assert.deepEqual(f.at(1),[3,0,0]);
  assert.deepEqual(f.at(1,true),spec.reject);
}
assert.throws(()=>processTrack({...spec,stops:[[4,5],[3,8]]}));
assert.throws(()=>processTrack({...spec,path:[[0,0,0],[0,0,0]]}));
const cap={text:'从**南部**转运站运出3.8万吨，送到ABC-12仓库'};
const groups=Pack.captionGroups(cap,['南部转运站']);
const words=groups.map(g=>g.map(s=>s.text).join(''));
for(const word of ['南部转运站','3.8万吨，','ABC-12'])assert.ok(words.includes(word),word);
assert.equal(groups[1][0].accent,'gold');
assert.equal(words.join(''),Pack.captionSegments(cap).map(s=>s.text).join(''));
const pack={version:1,id:'qa',layout:'split',duration:8,terms:['南部转运站'],pip:{pin:'tl',enabled:true},
  soundscape:[{kind:'surf',t0:0,t1:3,gain:.1,pan:[-1,1]}]};
assert.deepEqual(Pack.lintPack(pack),[]);
for(const cue of [{gain:.5},{t1:9},{kind:'wav'},{kind:'wav',src:'../f.wav',license:'ok'}])
  assert.ok(Pack.lintPack({...pack,soundscape:[{...pack.soundscape[0],...cue}]}).length);
const pip=Pack.presenterSpecAt(pack,3);
assert.equal(pip.pos,'tl');
assert.equal(Pack.layoutAt(pack,3),'full');
const media={layout:'dock',t0:0,t1:4};
const dock={...pack,media:[media]};
assert.equal(Pack.layoutAt(dock,3),'split');
const next=Pack.presenterSpecAt(dock,3);
for(const k of ['left','top','width','height'])assert.equal(pip[k],next[k]);
const one=MS.nearNote({x:400,y:400},720,800,1,160,85);
const two=MS.nearNote({x:400,y:400},720,800,1,160,85,[one]);
assert.notDeepEqual(one,two);
const fit=MS.directedShots({routes:[{id:'r',coords:[[179,10],[-179,11]]},{id:'q',coords:[[-179,11],[-175,14]]}],
  shots:[{t:0,corridors:['r','q'],pitch:20}]},{w:720,h:1000})[0];
assert.ok(fit.zoom>4 && Math.abs(fit.center[0])>170);
const zone={source:'fixture',bounds:[-2,-2,2,2],land:{type:'Polygon',coordinates:[[[-1,0],[1,0],[1,1],[-1,1],[-1,0]]]}};
const link={id:'source',kind:'link',source:'fixture',locator:'p1',date:'2025',scope:'sample',status:'observed',route:'r',relation:'equipment',mode:'sea',surface:'local'};
const story={routes:[{id:'r',transport:'sea',coords:[[-1.4,-1],[1.4,-1]]}],evidence:{surfaces:{local:zone},claims:[link]}};
assert.deepEqual(industryIssues(story,pack),[]);
for(const patch of [{relation:'service'},{mode:'road'},{source:''},{status:'scenario'},{surface:'missing'}])
  assert.ok(directionIssues({...story,evidence:{...story.evidence,claims:[{...link,...patch}]}},pack).length);
const bad=structuredClone(story);
bad.routes[0].coords=[[-1.4,.5],[1.4,.5]];
assert.match(industryIssues(bad,pack)[0],/水陆/);
assert.deepEqual(bufferedTargets({stages:[{route:'a',stock:8,demand:2},{route:'b',stock:1,demand:2,travel:1}]}),
  [{route:'a',delay:4},{route:'b',delay:5.5}]);
assert.throws(()=>bufferedTargets({stages:[{stock:4,demand:0}]}));
const captions=[{id:'warning',text:'供给中断推演'}];
const simulation={...link,status:'scenario',labelId:'warning'};
assert.deepEqual(industryIssues({...story,evidence:{...story.evidence,claims:[simulation]}},{captions}),[]);
const measure={...link,id:'tons',kind:'metric',value:'150',unit:'吨',period:'2025'};
const measured={...story,evidence:{...story.evidence,claims:[link,measure]},geoNotes:[
  {id:'capacity',type:'stat',claim:'tons',value:'150',unit:'吨'}]};
assert.deepEqual(industryIssues(measured,pack),[]);
measured.geoNotes[0].unit='美元';
assert.match(industryIssues(measured,pack)[0],/数据/);
console.log('industry modules ok');
