import assert from 'node:assert/strict';
import MS from './mapstage-story.js';
import Pack from './mapstage-pack.js';
import { directionIssues } from '../../runtime/lib/direction.mjs';
import { framingIssues } from '../../runtime/lib/framing.mjs';
import { shoreCoverage } from '../../site/assets/panorama-camera.mjs';
import { planTransport } from '../../runtime/plan-transport.mjs';
import { movement, liftAt, tourPose, shoreline } from '../../site/assets/watercolor-motion.mjs';

const window8 = {t0:0,t1:8};
const base = { story:{version:1,duration:8}, pack:{id:'demo',duration:8,layout:'split',version:1},
  journeys:[{id:'east',mode:'sea',coords:[[179,1],[-179,1]],...window8},
    {id:'west',mode:'sea',coords:[[-179,1.25],[179,1.25]],role:'reaction',...window8}],
  direction:[{actor:'east-load',partner:'west-load',...window8}] };
const {story,pack} = planTransport(base);
assert.equal(base.story.shots,undefined);
assert.equal(story.shots.length,3);
assert.equal(Pack.layoutAt(pack,4),'full');
assert.equal(Pack.presenterSpecAt(pack,4),null);
assert.ok(story.shots[1].zoom > story.shots[0].zoom+1);
assert.deepEqual(directionIssues(story,pack),[]);
const shots = MS.directedShots(story,{w:720,h:1280});
for (const t of [0,1,3.4,5,7.9]) {
  const cam = MS.cameraAt(shots,t,{duration:8});
  assert.ok(Math.abs(Math.abs(cam.center[0])-180)<.001);
  assert.ok(Math.abs(cam.center[1]-1.125)<.001);
}
assert.deepEqual(directionIssues(story,pack,1080,1920),[]);
assert.deepEqual(MS.projectNearest({getCenter:()=>({lng:-179}),project:x=>x},[180.5,0]),[-179.5,0]);
assert.deepEqual(MS.projectNearest({getCenter:()=>({lng:181}),project:x=>x},[-178,0]),[182,0]);
const collide = structuredClone(base);
collide.journeys[1].coords = [[-179,1],[179,1]];
assert.throws(()=>planTransport(collide),/交会主体/);
assert.throws(()=>planTransport({...base,direction:[...base.direction,...base.direction]}),/Overlapping/);
assert.throws(()=>planTransport({...base,direction:[{...window8,actor:'missing'}]}),/Invalid/);
assert.throws(()=>planTransport({...base,journeys:[{...base.journeys[0],size:30},base.journeys[1]]}),/主体过小/);
assert.match(directionIssues(story,{...pack,media:[{layout:'full',...window8}]}).join(),/全屏/);
assert.match(directionIssues({...story,shots:[story.shots[0]]},pack).join(),/景别单一/);
assert.match(directionIssues({...story,shots:[{t:0,zoom:3,center:[0,0]}]},pack).join(),/主体出框/);
const anchored = planTransport({story:{...base.story,sites:[{id:'place',name:'关口',lngLat:[44,3]}]},
  pack:{...base.pack,pip:{src:'host.mp4',enabled:true}},direction:[{site:'place',...window8}]});
assert.equal(anchored.pack.pip.shots[0].mode,'pip');
assert.equal(anchored.pack.pip.shots.length,1);
const angles = [1,3,1,3].map((zoom,i)=>({zoom,t:i*2,center:[44,3],move:1}));
assert.match(directionIssues({...anchored.story,shots:angles},anchored.pack).join(),/反复/);
const single = planTransport({...base,journeys:[{...base.journeys[0],mode:'air',coords:[[-110,30],[2,52]]}],
  direction:[{...window8,actor:'east-load'}]});
assert.ok(single.story.shots.every(s=>s.follow==='east-load'&&s.tracking===1&&s.lead>0));
assert.deepEqual(directionIssues(single.story,single.pack),[]);
assert.ok(single.story.shots.every(s=>s.zoom-.45>=3 && s.zoom-.45<=4.2));
assert.ok(single.story.actors[0].size>150);
// The engine checks the full geography. A short pair of unrelated routes may be continents apart.
const route=(id,a,b)=>({id,coords:[[a,0],[b,0]],curve:'none'});
const shot={t:0,corridors:['a','b']};
const region={duration:8,shots:[shot],routes:[route('a',179,180),route('b',-180,-179)]};
assert.deepEqual(MS.transportIssues(region),[]);
assert.ok(MS.directedShots(region,{w:720,h:1280})[0].zoom>4);
const threshold=3000/6371.0088*180/Math.PI;
const spread=x=>({...region,routes:[route('a',0,.5),route('b',x-.5,x)]});
assert.deepEqual(MS.transportIssues(spread(threshold)),[]);
assert.match(MS.transportIssues(spread(threshold+.01)).join(),/3000/);
assert.throws(()=>MS.directedShots(spread(50),{w:720,h:1280}),/3000/);
assert.match(MS.transportIssues({...region,sites:[{id:'away',lngLat:[0,0]}],
  shots:[{...shot,fit:['away']}]}).join(),/3000/);
assert.match(MS.transportIssues({...region,routes:[route('a',0,1),
  {id:'b',coords:[[1,0],[32,10],[0,1]]}]}).join(),/3000/);
const input={story:{...base.story,shots:[{t:0,corridors:['east','west']}]},pack:base.pack,
  journeys:[{...base.journeys[0],coords:[[-58,10],[0,20]],mode:'air'},
    {...base.journeys[1],coords:[[1,23],[0,20]],mode:'air'}]};
const fallback=planTransport(input);
assert.equal(fallback.story.shots[0].follow,'east-load');
assert.equal(fallback.story.shots[0].corridors,undefined);
assert.equal(fallback.story.shots[0].tracking,1);
assert.ok(fallback.story.shots[0].lead>0);
assert.deepEqual(framingIssues(fallback.story,fallback.pack,720,1280),[]);
assert.throws(()=>planTransport({...input,journeys:input.journeys.map(j=>({...j,role:'primary'}))}),/接力/);
const regional=planTransport({...input,journeys:base.journeys});
assert.deepEqual(regional.story.shots[0].corridors,['east','west']);

// No caption midpoint here. The 8ms wide cut must still fail at 24 fps.
const cam=(t,zoom)=>({t,zoom,center:[17,2],cut:true,drift:false});
const flash={duration:3,shots:[cam(0,4),{...cam(1.011,2.8),allowGlobal:true},cam(1.019,4)]};
const scan=(story,pk={})=>framingIssues(story,{...pack,...pk,duration:3},720,1280,24);
assert.equal(scan(flash)[0].effZ,2.35);
assert.equal(scan({duration:3,shots:[cam(0,2.95)]}).length,0);
assert.equal(scan({duration:3,shots:[{...cam(0,3),push:-1}]}).length,1);
assert.deepEqual(scan(flash,{media:[{layout:'full',t0:1,t1:1.1}]}),[]);
// The renderer bridges a gap of up to 150 ms between consecutive full clips.
assert.deepEqual(scan(flash,{media:[{layout:'full',t0:0,t1:1},{layout:'full',t0:1.1,t1:2}]}),[]);
assert.equal(scan(flash,{media:[{layout:'full',t0:0,t1:1},{layout:'full',t0:1.2,t1:2}]}).length,1);
assert.equal(scan({...flash,panoramas:[{t0:1,t1:2,fade:.3}]}).length,1);
assert.equal(scan({...flash,panoramas:[{t0:0,t1:1.011,fade:0}]}).length,1);
assert.deepEqual(scan({...flash,panoramas:[{t0:.5,t1:2,fade:.3}]}),[]);
assert.equal(scan({duration:3,shots:[cam(0,3)]},{fullZoomDelta:0,splitZoomDelta:-.7,
  media:[{layout:'dock',t0:1,t1:1.2}]}).length,1);
const sheet={x0:-10,x1:10,z0:-10,z1:10};
const corners=[[-6,-6],[6,-6],[6,6],[-6,6]];
assert.equal(shoreCoverage(sheet,corners),1);
assert.equal(shoreCoverage(sheet,[[9,0],...corners.slice(1)]),0);
assert.equal(shoreCoverage(sheet,[[0,NaN],...corners.slice(1)]),0);
assert.ok(Math.abs(shoreCoverage(sheet,[[7.4,0],...corners.slice(1)])-.5)<1e-8);
const bm = { upright:true, bounds:[-1,-1,1,1],minZoom:5,maxZoom:10 };
const it = {kind:'sprite',r:.1,aspect:2};
const box = (y,zoom=8,pitch=40)=>MS.uprightBox(bm,it,{x:360,y},{zoom,pitch},720,1280);
assert.ok(box(950).w>box(250).w);
assert.equal(box(250,8,0).w,box(950,8,0).w);
assert.equal(box(400,10),null);
assert.equal(box(400).w,2*box(400).h);
assert.ok(MS.transportIssues({biomes:[{...bm,items:[it]}]}).length);
assert.ok(MS.transportIssues({shots:[{partner:'a'}]}).length);
const land = {type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'MultiPolygon',
  coordinates:[[[[0,0],[2,0],[2,2],[0,2],[0,0]],[[.5,.5],[1,.5],[1,1],[.5,1],[.5,.5]]]]}}]};
const coast = shoreline(land);
assert.equal(coast(.75,.75),'water');
assert.equal(coast(.35,.75),'land');
assert.equal(coast(-.35,.75),'water');
assert.throws(()=>shoreline({type:'Polygon',coordinates:[]}));
const atWater = { ...bm,land,items:[{...it,surface:'land',lngLat:[.75,.75]}] };
assert.match(directionIssues({biomes:[atWater]},pack).join(),/水陆/);
assert.deepEqual(directionIssues({biomes:[{...atWater,items:[{...it,surface:'water',lngLat:[.75,.75]}]}]},pack),[]);

const ride = movement([[0,0,0],[2,3,4],[4,3,4],[6,3,0]]);
assert.equal(ride(3).speed,0);
assert.equal(ride(3).yaw,ride(1).yaw);
assert.equal(ride(6).distance,9);
assert.equal(ride(5).yaw,Math.PI/2);
assert.equal(ride(6).speed,0);
assert.throws(()=>movement([[1,0,0],[1,1,0]]));
assert.deepEqual(liftAt(0),{x:-2,y:0});
assert.deepEqual(liftAt(1),{x:2,y:0});
assert.ok(Math.abs(liftAt(.5).x)<1e-9 && liftAt(.5).y>2);
const key = {pitch:32,distance:15,target:[0,0,0]};
const pose = tourPose([{...key,t:0,yaw:175},{...key,t:5,yaw:-175}]);
assert.ok(pose(2.5).position[2]<0);
assert.deepEqual(pose(8),pose(5));
assert.throws(()=>tourPose([{...key,t:0,yaw:0},{...key,t:0,yaw:1}]));
console.log('direction and watercolor motion ok');
