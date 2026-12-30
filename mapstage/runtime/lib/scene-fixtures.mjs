// Browser-only synthetic fixtures. Geographic anchors here are layout probes,
// not evidence of a shipment. Both revisions get the same text and camera.
export async function sampleAtlas(probe) {
  // Deliberately schematic islands, not country outlines. A soft shore and
  // several feeder channels make note placement failures obvious.
  const islands=[
    [[-125,75],[-90,72],[-79,65],[-81,59],[-73,55],[-73,49],[-84,44],[-79,36],
      [-82,32],[-90,30],[-85,27],[-92,17],[-101,16],[-115,22],[-132,30]],
    [[-17,62],[16,72],[24,66],[12,50],[9,37],[-6,29],[-15,36],[-9,41],[-11,45],
      [-3,48],[-7,53],[-19,54]],
    [[-76,5],[-57,15],[-48,14],[-41,8],[-38,-4],[-46,-6],[-50,-10],[-54,-20],[-81,-14]],
    [[-65,67],[-58,71],[-54,69],[-55,63],[-60,60],[-62,62]]
  ];
  // Keep the synthetic atlas regional in both revisions.
  const local=([x,y])=>[(x+50)/7,32+(y-36)/6];
  const data={type:'FeatureCollection',features:islands.map(ring=>({type:'Feature',properties:{},
    geometry:{type:'Polygon',coordinates:[[...ring,ring[0]].map(local)]}}))};
  const Base=maplibregl.Map;
  maplibregl.Map=class extends Base {
    constructor(opts) {
      super({...opts,style:{version:8,sources:{land:{type:'geojson',data}},layers:[
        {id:'water',type:'background',paint:{'background-color':'#456672'}},
        {id:'shelf',type:'line',source:'land',paint:{'line-color':'#78a3a4','line-width':17,'line-blur':10}},
        {id:'land',type:'fill',source:'land',paint:{'fill-color':'#ebd9b0'}},
        {id:'coast',type:'line',source:'land',paint:{'line-color':'#efe1ba','line-width':1.4}}
      ]}});
    }
  };
  const el=document.body.appendChild(document.createElement('div'));
  el.style.cssText='position:relative;width:100vw;height:100vh;overflow:hidden';
  if(probe) {
    const stage=await MapStage.mount(el,{story:probe,verifyCompliance:false,expose:false,attribution:false});
    window.sampleFlight=async t=>{
      await stage.seek(t);
      const box=el.querySelector('.ms-actor').getBoundingClientRect();
      return {zoom:stage.map.getZoom(),lng:stage.map.getCenter().lng,
        visible:box.width>0&&box.left>=0&&box.top>=0&&box.right<=innerWidth&&box.bottom<=innerHeight};
    };
    return;
  }
  const story={version:1,duration:6,shots:[{t:0,center:local([-50,36]),pitch:10,zoom:4.33}],
    cameraDrift:false,sites:[{id:'a',name:'北部海峡',lngLat:local([-54,44]),tier:'medium'}],
    geoNotes:[{type:'stat',anchor:local([-79,35]),t0:0,t1:6,id:'note',near:true,
      value:'2,800',unit:'吨 / 日',sub:'发运能力 · 示例数据',offset:[195,308]}],
    routes:[{id:'test',coords:[[-79,35],[-61,42],[-38,46],[-12,46]].map(local),draw:[0,2],hold:6,role:'primary'}]};
  const stage=await MapStage.mount(el,{story,verifyCompliance:false,expose:false,attribution:false});
  const pack={version:1,id:'atlas',duration:6,layout:'full',pip:{enabled:false},
    captions:[{t0:0,t1:6,text:'这批货物将从港口出发，穿过北部海峡前往下一座转运中心。'}]};
  if (MapStagePack.captionGroups)pack.terms=['穿过北部海峡'];
  const player=MapStagePack.mount(el,{pack,story});
  await stage.seek(3);
  await player.seek(3);
  const rect=document.querySelector('.ms-gn-box').getBoundingClientRect();
  if(!rect.width)throw Error('Missing note');
  return {x:rect.x,y:rect.y};
}

export async function sampleProcess() {
  const W=await import('/assets/watercolor-3d.mjs');
  const H=W.createWatercolorHarness({roam:false,light:{mapSize:1024,shadowExtent:14}});
  const ground=H.printGround(({g,W,H,washes})=>{
    g.fillStyle='#e0cea2';g.fillRect(0,0,W,H);washes(['#bda771','#f1e4c5']);
  },{ppu:14});
  const processes=[
    {mode:'pipe',path:[[-6,1,-5],[-3,1,-5],[-2,2.4,-5],[2,2.4,-5],[3,1,-5],[6,1,-5]],radius:.28,t0:0,t1:6,rate:.32,color:'#1c7481'},
    {mode:'sort',path:[[-6,1,0],[0,1,0],[5,2.5,0]],reject:[5,.65,0],radius:.29,t0:0,t1:6,rate:.24,stops:[[2,3]]},
    {mode:'beam',path:[[-6,1,5],[-3,2.5,5],[1,1,5],[4,2.5,5],[6,1,5]],radius:.2,t0:0,t1:6,rate:.66},
  ];
  const key={target:[0,1,.65],pitch:44,yaw:-9,distance:24};
  W.startWatercolorPanorama(H,6,ground,W.projectRailway([0,0],120),
    {processes,tour:[{...key,t:0},{...key,t:6}]});
  window.inspectProcess=t=>{
    window.mapstagePanorama.seek(t);
    return H.scene.getObjectByName('process:sort').children.at(-1).position.toArray();
  };
}

export async function samplePort() {
  const W=await import('/assets/watercolor-3d.mjs');
  const H=W.createWatercolorHarness({roam:false,light:{mapSize:1024,shadowExtent:15}});
  const project=W.projectRailway([0,0],120);
  const points=ps=>ps.map(project.unproject);
  const land={type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[points([
    [-98,-106],[98,-106],[98,8],[13,8],[13,1.75],[-10,1.75],[-10,4],[-98,4],[-98,-106]
  ])]}}]};
  const roads=[{points:points([[-23,0],[14,0],[17,-4]]),width:1.3},{points:points([[6,-22],[6,-3],[9,0]]),width:1.1}];
  const ground=W.printShore ? W.printShore(H,{land,project,roads,ppu:18}) : H.printGround(({g,X,Z,line})=>{
    W.paintWaterWash(g);
    W.drawEditorialLandGeo(g,X,Z,land,project);
    g.fillStyle=W.EDITORIAL_3D.land;g.fill('evenodd');
    for(const r of roads)line(r.points.map(project),r.width,'#e9dbbf');
  },{ppu:18});
  const pieces=[
    {kind:'building',type:'logistics',x:-4,z:-5,bays:4},
    {kind:'building',type:'fab',x:2,z:-7,bays:5},
    {kind:'building',type:'energy',x:10,z:-4,bays:3},
    {kind:'turbine',x:-8,z:-6,rpm:7,t1:10},
    {kind:'ripples',x:-5,z:5,t1:10},{kind:'ripples',x:6,z:6,t1:10},
    {id:'truck',kind:'truck',x:.36,z:0,path:[[0,-8,0],[2.5,0,0],[4,0,0],[8,9,0]],t1:10},
    {id:'vessel',kind:'ship',x:-.9,z:3.3,path:[[0,0,0],[7.5,0,0],[10,7,0]],t1:10},
  ];
  const transfers=[{from:'truck',to:'vessel',t0:3,t1:7}];
  // Older releases need the independent crane at the midpoint of the same lift.
  if(!W.printShore)pieces.push({kind:'crane',x:0,z:1.70,yaw:-Math.PI/2,t0:3,t1:7});
  const tour=[{t:0,target:[0,1,1],pitch:38,yaw:20,distance:28},
    {t:3,target:[0,1.65,1.4],pitch:23,yaw:26,distance:19},
    {t:7,target:[0,1.65,1.4],pitch:23,yaw:-19,distance:19},
    {t:10,target:[3,1,1],pitch:39,yaw:-27,distance:29}];
  W.startWatercolorPanorama(H,10,ground,project,{land,pieces,transfers,sharedShore:true,tour});
  window.sample=t=>{
    const api=window.mapstagePanorama;
    api.seek(t,{center:[0,0],pitch:32,bearing:-15,duration:10,fade:.6,zoom:11,height:556,width:864,fov:36.87});
    const load=H.scene.getObjectByName('transfer:truck→vessel');
    return {owner:load?.userData.owner,xyz:load?.position.toArray(),camera:H.camera.position.toArray(),fov:H.camera.fov};
  };
  if(W.printShore && window.mapstagePanorama.groundPrint().coordinates.length!==4)throw Error('print');
}
