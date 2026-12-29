// Synthetic stills only. No video, paid services, map tiles or episode data.
import { chromium } from './lib/pw.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
const dir = fileURLToPath(new URL('../../out/watercolor-check/',import.meta.url));
mkdirSync(dir,{recursive:true});
const browser = await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try {
  const page = await browser.newPage({ viewport:{width:820,height:660} });
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('requestfailed',r=>console.warn(r.url(),r.failure()?.errorText));
  page.on('console',msg=>{ if (msg.type()==='error') errors.push(msg.text()); });
  await page.route('**/fixture.html', r=>r.fulfill({ contentType:'text/html',body:`<!doctype html>
    <meta charset="utf-8"><style>body{margin:0}</style>
    <script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","papercraft/":"/papercraft/"}}</script>
    <script src="/studio/assets/mapstage-story.js"></script>` }));
  await page.goto((process.argv[2] || 'http://127.0.0.1:8770')+'/fixture.html');
  await page.evaluate(async()=>{
    const W = await import('/assets/watercolor-3d.mjs');
    const H = W.createWatercolorHarness({roam:false,light:{mapSize:1024,shadowExtent:20}});
    const ground = H.printGround(({g,Z,W:width})=>{
      W.paintWaterWash(g);
      g.fillStyle = W.EDITORIAL_3D.land;
      g.fillRect(0,0,width,Z(2));
    },{ppu:12});
    const project = W.projectRailway([0,0],120);
    const land = {type:'Polygon',coordinates:[[[-1,1],[1,1],[1,-2/120],[-1,-2/120],[-1,1]]]};
    const pieces = [
      {kind:'building',type:'logistics',x:-3,z:-4,bays:4},
      {kind:'crane',x:-2,z:1},
      {kind:'turbine',x:4,z:-4,rpm:8},
      {kind:'ripples',x:-3,z:6},
      {kind:'ship',z:4,path:[[0,-4,0],[6,4,0]]},
      {kind:'truck',z:-1,path:[[0,1,0],[3,4,0],[6,4,0]]},
    ];
    let rejected = false;
    try { W.composeWatercolor(H,{land,project,pieces:[{kind:'truck',path:[[0,0,0],[4,0,3]]}]}); }
    catch (e) { rejected = /crosses shoreline/.test(e.message); }
    if (!rejected) throw Error('Truck entered water');
    const tour = [{t:0,target:[0,1,0],pitch:36,yaw:-14,distance:31},
      {t:6,target:[0,1,0],pitch:24,yaw:23,distance:24}];
    W.startWatercolorPanorama(H,6,ground,project,{tour,land,pieces});
    window.pose = t => {
      window.mapstagePanorama.seek(t,{center:[0,0],pitch:30,bearing:18,duration:6,
        fade:.55,zoom:11,height:660,width:820,fov:36.87});
      const values = [];
      H.scene.traverse(o=>{ if (o.name || o.userData.card) values.push(...o.position.toArray(),...o.quaternion.toArray(),...o.scale.toArray()); });
      return [...values,...H.camera.position.toArray(),H.camera.fov];
    };
  });
  const poses = [];
  for (const t of [.25,3,5,3]) {
    const p = await page.evaluate(t=>window.pose(t),t);
    assert.ok(p.length > 500 && p.every(Number.isFinite));
    poses.push(p);
    await page.screenshot({path:dir+'pose-'+t+'.png'});
  }
  assert.equal(poses[0].at(-1),36.87);
  assert.notDeepEqual(poses[1],poses[2]);
  assert.equal(poses[1].length,poses[3].length);
  assert.ok(poses[1].every((v,i)=>Math.abs(v-poses[3][i])<1e-9),'seek drift');
  await assert.rejects(page.evaluate(()=>window.mapstagePanorama.seek(.25,{
    center:[0,0],pitch:30,bearing:0,duration:6,fade:.55,zoom:3,height:660,width:820,fov:36.87
  })),/outside printed page/);
  await page.goto((process.argv[2] || 'http://127.0.0.1:8770')+'/fixture.html');
  for (const url of ['/studio/vendor/maplibre-gl.js',
    '/studio/assets/vector-paint.js','/studio/assets/map-fx.js']) await page.addScriptTag({url});
  const footprints = await page.evaluate(async()=>{
    // Use the real WebGL projection on an empty map. Never request remote tiles.
    const Base = maplibregl.Map;
    maplibregl.Map = class extends Base {
      constructor(opts) { super({...opts,style:{version:8,sources:{},layers:[
        {id:'paper',type:'background',paint:{'background-color':'#ebd9b0'}}]}}); }
    };
    const el = document.body.appendChild(document.createElement('div'));
    el.style.cssText = 'width:820px;height:660px';
    const story = {version:1,duration:8,icons:{building:'/studio/assets/sprites-25d/chip_fab.png'},
      shots:[{t:0,center:[0,0],zoom:8,pitch:44},{t:4,center:[0,0],zoom:8,pitch:44,bearing:180}],
      biomes:[{id:'town',t0:0,t1:7,upright:true,bounds:[-1,-1,1,1],
        items:[-.48,.48].map(lat=>({kind:'sprite',sprite:'building',r:.12,lngLat:[0,lat]}))}]};
    const stage = await MapStage.mount(el,{story,verifyCompliance:false,expose:false});
    const canvas = el.querySelector('.ms-upright'), g = canvas.getContext('2d');
    const pixels = t => {
      stage.render(t);
      const {data} = g.getImageData(0,0,canvas.width,canvas.height);
      const counts = [0,0];
      for (let i=3;i<data.length;i+=4) if (data[i]>90) counts[Number(i>=data.length/2)]++;
      return counts;
    };
    const a = pixels(0), b = pixels(4), off = pixels(7.5), again = pixels(0);
    stage.destroy();
    return {a,b,off,again};
  });
  assert.deepEqual(footprints.off,[0,0]);
  assert.deepEqual(footprints.a,footprints.again);
  assert.ok(footprints.a[0]>0 && footprints.a[1]>footprints.a[0]);
  assert.deepEqual(footprints.a,footprints.b);
  assert.deepEqual(errors,[]);
  console.log('watercolor stills ok');
} finally { await browser.close(); }
