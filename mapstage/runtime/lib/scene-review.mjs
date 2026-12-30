import {readFileSync,writeFileSync,existsSync} from 'node:fs';

// Portable file:// review. Only assets sampled from the browser are embedded.
export function saveReview(dir,times,rev) {
  const sample=name=>'data:image/jpeg;base64,'+readFileSync(dir+name+'.jpg','base64');
  const frames=times.map(t=>[sample('before-'+t),sample('after-'+t)]);
  const audio=existsSync(dir+'dock.wav')?'data:audio/wav;base64,'+readFileSync(dir+'dock.wav','base64'):'';
  const source=`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MapStage · 工业场景对照</title>
<style>
*{box-sizing:border-box}body{background:#f3eddf;color:#233840;margin:0;font:16px/1.55 system-ui,'Microsoft YaHei',sans-serif}
main{width:min(94vw,1440px);margin:auto;padding:30px 0 70px}header,nav,.line{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
header{border-bottom:1px solid #887a60;padding-bottom:14px}strong,output{font:700 14px monospace;color:#8a4529;letter-spacing:.09em}
h1,h2{font-family:Georgia,'Songti SC',serif;margin:.28em 0}h1{font-size:clamp(26px,3vw,46px);letter-spacing:.03em}h2{font-size:24px}
p{margin:7px 0;color:#515e5c}nav{margin:16px 0;justify-content:flex-start}button{font:inherit;color:inherit;background:none;border:1px solid #b9b19c;padding:6px 18px;border-radius:24px;cursor:pointer}
button[aria-pressed=true],button:hover{background:#203f44;color:white}section{display:grid;grid-template-columns:1fr 1fr;gap:16px}
figure{margin:0}figcaption{font-weight:650;padding:4px 0 9px}img{display:block;width:100%;border-radius:5px}article{background:#e9e1cf;padding:14px 22px;margin:14px 0;border-radius:6px}
input{width:100%;accent-color:#934628;cursor:ew-resize}audio{max-width:100%;height:38px}.maps{max-width:960px;margin:auto}
[hidden]{display:none!important}small{color:#676354}footer{margin-top:20px;border-top:1px solid #cdc2ac;padding-top:14px}
@media(max-width:680px){section{grid-template-columns:1fr}main{padding-top:12px}button{padding:4px 10px}nav{gap:6px}h2{font-size:19px}}
</style><main><header><div><strong>MAPSTAGE　 /　 02 + 04</strong><h1>工业场景 · 引擎实测</h1></div>
<small>本地对照　 /　 Chromium 截图　 /　 无视频</small></header>
<nav><button aria-pressed="true">01　码头交接</button><button>02　地图与字幕</button><button>03　工业原理</button><button>04　进出港口</button><button>05　跨区跟拍</button></nav>
<div id="dock"><section><figure><figcaption>原版　·　独立吊机</figcaption><img id="old" alt="原版"></figure>
<figure><figcaption>新版　·　跟随同一个红色货柜</figcaption><img id="fresh" alt="新版"></figure></section>
<article><div class="line"><h2 id="phase"></h2><output></output></div>
<input aria-label="选择引擎采样时刻" type="range" min="0" max="${times.length-1}" value="${times.indexOf(5)}">
<div class="line"><small>拖动或按方向键切换 ${times.length} 个实测时刻，时间间隔不等</small><button id="play">逐张对照</button></div></article>
<div class="line"><div><b>本地合成的环境音</b><p>3 秒锁扣，7 秒落箱。可单独试听。</p></div>
${audio?'<audio controls src="'+audio+'"></audio>':''}</div>
<p>两侧使用同一相机、地形边界与车辆路径。原版使用独立吊机，新版使用联动吊机、共用岸线和道路印刷。第 0 和 10 秒显示三维场景的叠化端点，未叠加地图宿主。</p></div>
<div hidden class="maps"><section><figure><figcaption>原版　·　固定偏移</figcaption><img src="${sample('before-map')}"></figure>
<figure><figcaption>新版　·　就近排布</figcaption><img src="${sample('after-map')}"></figure></section>
<p>两个画面使用相同的示意海岸、锚点、数据和句子。检查数字与出发地之间的距离、术语换行。地理和数值均为排版测试数据。</p></div>
<div hidden><p>从远到近依次为管道截面、双路分选和折返光路。分选带在第 2 至 3 秒暂停。各组独立演示，不代表同一道工序。</p>
<section>${[1,2,2.75,4].map(t=>'<figure><figcaption>'+t+' 秒</figcaption><img src="'+sample('process-'+t)+'"></figure>').join('')}</section></div>
<div hidden><p>MapLibre 与三维现场共用实测场景底纸。对照路口和岸线的位置，负 1 秒和 11 秒是原地图。观察进出镜头的岸线位置和退出后的地图恢复。</p>
<section>${[-1,-.35,0,.3,.58,1.15,9.45,9.7,10,10.35,11].map(t=>'<figure><figcaption>'+t+' 秒</figcaption><img src="'+sample('shore-'+t)+'"></figure>').join('')}</section></div>
<div hidden><p>两条航线合并取景会超过 3000 公里。编排器选择主航线，镜头跟着货机移动。观察海岸如何从画面右侧移向左侧。岛屿与航线均为测试数据。</p>
<section style="grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))">${[1,4,7].map(t=>'<figure><figcaption>'+t+' 秒</figcaption><img src="'+sample('flight-'+t)+'"></figure>').join('')}</section></div>
<footer><small>原版 ${rev.slice(0,9)}　 /　 新版为工作区代码　 /　 全部画面来自 MapStage 引擎采样</small></footer></main>
<script>
const times=${JSON.stringify(times)},frames=${JSON.stringify(frames)},slider=document.querySelector('input'),play=document.querySelector('#play');
let timer;
function show(){
 const i=Number(slider.value),t=times[i];
 document.querySelector('#old').src=frames[i][0];document.querySelector('#fresh').src=frames[i][1];
 document.querySelector('output').textContent=t.toFixed(1)+' s / 10.0 s';
 document.querySelector('#phase').textContent=t<2.5?'货车驶入':t<=3?'停车接箱':t<4.2?'垂直起吊':t<5.9?'横移过岸':t<7?'落向甲板':t<7.5?'落箱解锁':'载货离港';
}
function stop(){clearInterval(timer);timer=null;play.textContent='逐张对照'}
slider.oninput=()=>{stop();show()};play.onclick=()=>{
 if(timer)return stop();if(+slider.value===times.length-1)slider.value=0;show();
 play.textContent='暂停';timer=setInterval(()=>{slider.value++;show();if(+slider.value===times.length-1)stop()},780);
};
document.querySelectorAll('nav button').forEach((button,i)=>button.onclick=()=>{
 stop();document.querySelectorAll('main>div').forEach((p,j)=>p.hidden=i!==j);
 document.querySelectorAll('nav button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
});show();
function openSection(){
 const i=['dock','map','process','shore','flight'].indexOf(location.hash.slice(1));
 if(i>=0)document.querySelectorAll('nav button')[i].click();
}
openSection();window.addEventListener('hashchange',openSection);
</script></html>`;
  writeFileSync(dir+'index.html',source,'utf8');
}
