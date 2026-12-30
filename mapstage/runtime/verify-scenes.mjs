// Reproducible browser stills only. Compare working tree against a named Git snapshot.
import { planTransport } from './plan-transport.mjs';
import { verifyShore } from './lib/shore-preview.mjs';
import { saveReview } from './lib/scene-review.mjs';
import { chromium } from './lib/pw.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {samplePort,sampleAtlas,sampleProcess} from './lib/scene-fixtures.mjs';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=root+'out/scene-review/';
mkdirSync(out,{recursive:true});
const base=process.argv[2] || 'http://127.0.0.1:8770';
const rev=execFileSync('git',['rev-parse','--verify','--end-of-options',(process.argv[3]||'HEAD')+'^{commit}'],{cwd:root,encoding:'utf8'}).trim();
const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const times=[0,1.5,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,8,9,10];
const errors=[];
try {
  for (const version of ['before','after']) {
    const page=await browser.newPage({viewport:{width:864,height:556}});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/sample.html',r=>r.fulfill({contentType:'text/html',body:`<!doctype html>
      <meta charset="utf-8"><style>body{margin:0}</style>
      <script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","papercraft/":"/papercraft/"}}</script>
      <script src="/studio/assets/mapstage-story.js"></script><script src="/studio/assets/mapstage-pack.js"></script>`}));
    if(version==='before') await page.route(/\/(assets|papercraft|examples)\/.*\.m?js$/,r=>{
      const path=new URL(r.request().url()).pathname;
      if(path.startsWith('/papercraft/')||path.startsWith('/studio/vendor/')) return r.continue();
      const file=path.startsWith('/studio/')?'mapstage/tuner'+path.slice(7):'mapstage/site'+path;
      const body=execFileSync('git',['show',rev+':'+file],{cwd:root,maxBuffer:8e6});
      return r.fulfill({contentType:'text/javascript',body});
    });
    await page.goto(base+'/sample.html');
    await page.evaluate(samplePort);
    const poses=[];
    for(const t of times) {
      const p=await page.evaluate(t=>sample(t),t);
      if(version==='after')assert.equal(p.owner,t<3?'truck':t>7?'vessel':'hoist');
      poses.push(p);
      await page.screenshot({path:out+version+'-'+t+'.jpg',quality:93});
    }
    const same=await page.evaluate(()=>sample(5));
    assert.deepEqual(same,poses[times.indexOf(5)]);
    if(version==='before')globalThis.baseline=poses;
    else poses.forEach((p,i)=>assert.deepEqual(p.camera,baseline[i].camera));
    console.log(version,poses[times.indexOf(5)]);
    if(version==='after'){
      await page.goto(base+'/sample.html');
      await page.evaluate(sampleProcess);
      const arr=[];
      for (const t of [1,2,2.75,4]) {
        arr.push(await page.evaluate(t=>inspectProcess(t),t));
        await page.screenshot({path:out+'process-'+t+'.jpg',quality:93});
      }
      assert.deepEqual(arr[1],arr[2]);assert.notDeepEqual(arr[1],arr[3]);
    }
    await page.setViewportSize({width:580,height:820});
    await page.goto(base+'/sample.html');
    for(const url of ['/studio/vendor/maplibre-gl.js','/studio/assets/vector-paint.js','/studio/assets/map-fx.js'])
      await page.addScriptTag({url});
    const note=await page.evaluate(sampleAtlas);
    console.log('note',note);
    if(version==='before')globalThis.noteBefore=note;
    else assert.ok(note.y<noteBefore.y-50);
    await page.screenshot({path:out+version+'-map.jpg',quality:94});
    if(version==='after'){
      const {story}=planTransport({
        story:{version:1,duration:8,shots:[{t:0,corridors:['main','relay']}]},
        pack:{version:1,id:'probe',duration:8,layout:'full',fullZoomDelta:0,splitZoomDelta:0},
        journeys:[{id:'main',mode:'air',coords:[[-19,30],[0,34],[19,32]],size:134,t0:0,t1:8},
          {id:'relay',role:'reaction',mode:'air',coords:[[16,17],[19,32]],t0:6,t1:8}]
      },{width:580,height:820});
      assert.equal(story.shots[0].follow,'main-load');
      await page.reload();
      for(const url of ['/studio/vendor/maplibre-gl.js','/studio/assets/vector-paint.js','/studio/assets/map-fx.js'])
        await page.addScriptTag({url});
      await page.evaluate(sampleAtlas,story);
      const centers=[];
      for(const t of [1,4,7]){
        const p=await page.evaluate(t=>sampleFlight(t),t);
        console.log('flight',t,p);
        assert.ok(p.zoom>=3&&p.zoom<=4.2&&p.visible);
        centers.push(p.lng);
        await page.screenshot({path:out+'flight-'+t+'.jpg',quality:94});
      }
      assert.ok(centers[0]<centers[1]&&centers[1]<centers[2]&&centers[2]-centers[0]>27);
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);
  await verifyShore(browser,base,out);
  saveReview(out,times,rev);
  const preview=await browser.newPage();
  await preview.goto(new URL('../../out/scene-review/index.html',import.meta.url).href);
  await preview.locator('input').press('ArrowRight');
  assert.match(await preview.locator('output').innerText(),/5.5 s/);
  await preview.locator('nav button').nth(1).click();
  await preview.evaluate(async()=>Promise.all([...document.images].map(im=>im.decode())));
  assert.equal(await preview.locator('.maps').isVisible(),true);
  for(const [hash,images] of [['shore',11],['flight',3]]) {
    await preview.evaluate(hash=>location.hash=hash,hash);
    await preview.waitForFunction(n=>document.querySelectorAll('main>div:not([hidden]) img').length===n,images);
  }
  await preview.close();
} finally {await browser.close();}
console.log('scene snapshots ok',rev);
