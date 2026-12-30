import {writeFileSync} from 'node:fs';
import {samplePort} from './scene-fixtures.mjs';

// Use the real host scheduler, camera and panorama iframe. Replace the network
// basemap with an offline style. Shared terrain comes from the scene's groundPrint.
export async function verifyShore(browser,base,out) {
  writeFileSync(out+'pier.html',`<!doctype html><meta charset="utf-8">
    <style>body{margin:0}</style>
    <script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","papercraft/":"/papercraft/"}}</script>
    <script type="module">await (${samplePort.toString()})();</script>`);
  writeFileSync(out+'live.html',`<!doctype html><meta charset="utf-8"><title>MapStage · 实时港区</title>
    <style>body{margin:0;background:#192b32;color:#faf0de;font:16px system-ui;display:grid;place-content:center;min-height:100vh}
    #site{width:min(96vw,135vh,1160px);aspect-ratio:864/556}
    label{display:flex;align-items:center;gap:16px;padding:14px 4px}input{flex:1;accent-color:#ebae56}</style>
    <script src="/studio/vendor/maplibre-gl.js"></script><script src="/studio/assets/mapstage-story.js"></script>
    <script src="/studio/assets/vector-paint.js"></script><script src="/studio/assets/map-fx.js"></script>
    <div id="site"></div><label>地图与三维现场<input aria-label="时间" type="range" min="-1" max="11" step=".01" value="5"><output>载入中</output></label>
    <script type="module">
    const site=document.getElementById('site'),slider=document.querySelector('input'),readout=document.querySelector('output');
    const coast=[[-98,-106],[98,-106],[98,8],[13,8],[13,1.75],[-10,1.75],[-10,4],[-98,4],[-98,-106]];
    const data={type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[coast.map(([x,z])=>[x/120,-z/120])]}};
    const Base=maplibregl.Map;
    maplibregl.Map=class extends Base {
      constructor(opts){super({...opts,style:{version:8,sources:{bank:{type:'geojson',data}},layers:[
        {id:'base',type:'background',paint:{'background-color':'#326d92'}},
        {id:'bank',type:'fill',source:'bank',paint:{'fill-color':'#ebd9b0'}}]}});}
    };
    const story={version:1,duration:14,mode:'2d-3d',cameraDrift:false,
      shots:[{t:0,center:[0,0],pitch:32,bearing:-15,zoom:11+Math.log2(site.clientHeight/556)}],
      panoramas:[{id:'quay',t0:2,t1:12,fade:.6,src:'/out/scene-review/pier.html'}]};
    try{
      const stage=await MapStage.mount(site,{story,verifyCompliance:false,expose:false,attribution:false});
      window.stage=stage;
      window.pose=async t=>{
        await stage.seek(2+t);
        readout.value=t.toFixed(2)+' 秒';
        slider.value=t;
      };
      let scheduled=false;
      slider.oninput=()=>{
        if(scheduled)return;
        scheduled=true;
        requestAnimationFrame(async()=>{
          const t=+slider.value;
          await stage.seek(2+t);readout.value=t.toFixed(2)+' 秒';scheduled=false;
          if(+slider.value!==t)slider.oninput();
        });
      };
      await pose(+slider.value);
      window.loaded=true;
    }catch(e){readout.value=e.message;throw e;}
    </script>`);
  const page=await browser.newPage({viewport:{width:900,height:680}});
  page.on('pageerror',e=>console.warn('shore',e.message));
  await page.goto(base+'/out/scene-review/live.html');
  await page.waitForFunction(()=>window.loaded,null,{timeout:18000});
  const el=page.locator('#site');
  for (const t of [-1,-.35,0,.3,.58,1.15,9.45,9.7,10,10.35,11]) {
    const op=await page.evaluate(async t=>{
      await pose(t);
      return stage.map.getPaintProperty('ms-paper-print-0','raster-opacity');
    },t);
    if((t===-1||t===11)&&op!==0)throw Error('Shared print leaked outside transition');
    if(t>=0&&t<=10&&op!==1)throw Error('Missing print at '+t);
    if((t===-.35||t===10.35)&&!(op>0&&op<1))throw Error('Missing feather');
    await el.screenshot({path:out+'shore-'+t+'.jpg',quality:93});
  }
  // Compare fixed, unobstructed patches on both sides of the same shoreline.
  const delta=await page.evaluate(async()=>{
    const edges=await document.querySelector('iframe').contentWindow.mapstagePanorama.groundPrint();
    const image=new Image();image.src=edges.url;await image.decode();
    const surface=document.createElement('canvas');surface.width=image.width;surface.height=image.height;
    const ctx=surface.getContext('2d');ctx.drawImage(image,0,0);
    const alpha=ctx.getImageData(0,0,image.width,image.height).data;
    // Test the actual encoded print, not just the configured fade radius.
    const at=(x,y)=>alpha[4*(Math.round(y*(image.height-1))*image.width+Math.round(x*(image.width-1)))+3];
    for(let i=0;i<=100;i++){
      const u=i/100;
      if(Math.max(at(0,u),at(1,u),at(u,0),at(u,1))>8)throw Error('Opaque rectangular edge');
      if(u>.15&&u<.85&&Math.min(at(.14,u),at(.86,u),at(u,.14),at(u,.86))<248)
        throw Error('Unexpected gap in the printed interior');
    }
    async function patch(t) {
      const im=new Image();im.src='shore-'+t+'.jpg';await im.decode();
      const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      const g=c.getContext('2d');g.drawImage(im,0,0);
      return [[64,62],[97,440]].flatMap(([x,y])=>{
        const d=g.getImageData(x,y,36,36).data,avg=[0,0,0];
        for(let i=0;i<d.length;i+=4)for(let ch=0;ch<3;ch++)avg[ch]+=d[i+ch]/1296;
        return avg;
      });
    }
    const start=await patch(-1), end=await patch(11);
    if(start.some((v,i)=>Math.abs(v-end[i])>1))throw Error('Map did not recover after exit');
    const frames=await Promise.all([-1,-.35,0,.3,.58,9.45,9.7,10,10.35,11].map(patch));
    return Math.max(...frames.flatMap(a=>a.map((v,j)=>Math.abs(v-frames[0][j]))));
  });
  console.log('shore max mean RGB change',delta.toFixed(1));
  if(!(delta<28))throw Error('Visible shore colour shift');
  for(const badView of [{zoom:8.95},{center:[.65,0]}]){
    const test=await page.evaluate(async badView=>{
      const shot=stage.shots[0],original={zoom:shot.zoom,center:shot.center};
      try {
        Object.assign(shot,badView);
        await pose(-.35);
        if(stage.map.getPaintProperty('ms-paper-print-0','raster-opacity')!==0)return 'leak';
        await pose(.2);
        return 'not rejected';
      } catch(e) {return e.message;}
      finally {Object.assign(shot,original);}
    },badView);
    if(!test.includes('共享岸线叠化'))throw Error(test);
    await page.evaluate(()=>pose(.2));
  }
  await page.close();
}
