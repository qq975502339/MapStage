import MS from '../../tuner/assets/mapstage-story.js';
import { shoreline } from '../../site/assets/watercolor-motion.mjs';

const text=v=>typeof v==='string'&&!!v.trim();
const modes=['sea','air','road','haul','pipe','rail'];
const relations=['equipment','material','consumable','technology','capital','service'];
const wrap=x=>x-360*Math.floor((x+180)/360);

// Checks supplied evidence and surveyed bounds. It never infers a verified route
// from the presence of a URL or treats unsurveyed space as open water.
export function industryIssues(story,pack) {
  const audit=story.evidence;
  if (audit===undefined) return [];
  const errors=[];
  if(!audit||!Array.isArray(audit.claims)) return ['evidence.claims 需要核验清单'];
  const routes=new Map((story.routes||[]).map(r=>[r.id,r]));
  const sites=Object.fromEntries((story.sites||[]).map(s=>[s.id,s]));
  const seen=new Set(), reviewed=new Set();
  for(const c of audit.claims) {
    if(!c||!text(c.id)||seen.has(c.id)||!['link','metric','cause'].includes(c.kind)) {
      errors.push('证据条目缺失或重复');continue;
    }
    seen.add(c.id);
    const fail=m=>errors.push('evidence '+c.id+' '+m);
    if(!text(c.source)||!text(c.scope)||!text(c.date)||!text(c.locator))fail('缺来源、范围、日期或原文定位');
    if(!['observed','scenario','forecast'].includes(c.status)) fail('缺事实类型');
    else if(c.status!=='observed') {
      const label=c.status==='scenario'?'推演':'预测';
      if(![...(story.geoNotes||[]),...(pack.captions||[])].some(n=>
        n.id===c.labelId&&text(c.labelId)&&n.text?.includes(label))) fail('画面缺少对应的'+label+'标识');
    }
    if(c.kind==='metric'&&(!text(c.unit)||!text(c.period)||!text(c.value)))fail('缺统计期、数值或单位');
    if(c.kind==='cause'&&!text(c.basis))fail('缺因果依据');
    if(c.kind!=='link')continue;
    const route=routes.get(c.route);
    if(!route||reviewed.has(c.route)){fail('路线不存在或重复');continue;}
    reviewed.add(c.route);
    if(!relations.includes(c.relation))fail('缺供应关系');
    const actors=(story.actors||[]).filter(a=>a.route===c.route);
    if(['technology','capital','service'].includes(c.relation)) {
      if(route.transport||actors.length)fail('非实物依赖不能作为货运');
      continue;
    }
    if(!modes.includes(route.transport)||route.transport!==c.mode)fail('运输方式未经核对');
    if(!['sea','road','haul','rail'].includes(route.transport))continue;
    const zone=Object.hasOwn(audit.surfaces||{},c.surface)?audit.surfaces[c.surface]:null;
    const bounds=zone?.bounds;
    if(!zone?.land||!text(zone.source)||!Array.isArray(bounds)||bounds.length!==4||
        !bounds.every(Number.isFinite)||bounds[1]>=bounds[3]||bounds[0]===bounds[2]) {
      fail('缺水陆数据、覆盖范围或来源');continue;
    }
    const check=shoreline(zone.land), step=zone.step??.025;
    if(!Number.isFinite(step)||step<=0||step>.1){fail('无效水陆采样间隔');continue;}
    const expected=route.transport==='sea'?'water':'land';
    const paths=[MS.routeGeometry(route,sites),...actors.filter(a=>a.coords).map(a=>MS.routeGeometry({coords:a.coords,curve:'none'},sites))];
    for(const path of paths){
      if(!path||path.length<2){fail('缺路径');continue;}
      let remaining=100000;
      line: for(let i=1;i<path.length;i++){
        const [x,y]=path[i-1],dx=path[i][0]-x,dy=path[i][1]-y;
        const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/step));
        if(!Number.isFinite(n)||(remaining-=n)<0){fail('路径采样超限');break;}
        for(let k=0;k<=n;k++){
          const lon=wrap(x+dx*k/n),lat=y+dy*k/n;
          const inside=bounds[0]<bounds[2]?lon>=bounds[0]&&lon<=bounds[2]:lon>=bounds[0]||lon<=bounds[2];
          if(!inside||lat<bounds[1]||lat>bounds[3]){fail('路径超出已核对范围');break line;}
          if(check(lon,lat)!==expected){fail('水陆不符 '+[lon.toFixed(4),lat.toFixed(4)]);break line;}
        }
      }
    }
  }
  for(const id of routes.keys()) if(!reviewed.has(id))errors.push('缺路线证据 '+id);
  for(const n of story.geoNotes||[])if(n.type==='stat'&&!audit.claims.some(c=>
    c?.kind==='metric'&&c.id===n.claim&&c.value===String(n.value)&&c.unit===n.unit))errors.push('数据与证据不符 '+n.id);
  return errors;
}

// Inventory in units, constant consumption in units per story second.
// Only explicitly proposed delayed effects are compiled.
export function bufferedTargets(event) {
  if(!Array.isArray(event.stages)||!event.stages.length)throw Error('Missing supply stages');
  let delay=0;
  return event.stages.map(s=>{
    if(![s.stock,s.demand,s.travel??0].every(Number.isFinite)||s.stock<0||s.demand<=0||(s.travel??0)<0)
      throw Error('Invalid stock, demand or travel');
    delay+=s.stock/s.demand+(s.travel??0);
    return {route:s.route,delay};
  });
}
