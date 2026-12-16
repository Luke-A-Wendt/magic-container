export async function validateLimitsGPU(Engine,DEFAULTS,CPUPool,plateInside,TYPE,shape){
 let checks=0,cases=[];const ok=(x,m)=>{if(!x)throw Error(m);checks++;};
 const canvas=document.createElement('canvas');canvas.width=480;canvas.height=270;document.body.append(canvas);const e=new Engine(canvas,m=>{throw Error(m)});
 const base={...DEFAULTS,demo:1,fill:0,grainJitter:0,vibration:0,flow:0,topUp:false,spawnCount:0,turnover:0,edgeFall:true,liveLimit:1e9,paint:{enabled:false},eraser:{enabled:false},mouse:{...DEFAULTS.mouse}};
 const step=async(s,shapes=[])=>await e.step(s,shapes,{sample:true,render:true});
 try{
  for(const capacity of [1,5,257,1025,4097,16385]){
   await e.initialize(capacity,base,[]);let expected=0;
   for(let f=0;f<9;f++){
    const request=Math.min(capacity,1+f*317),s={...base,spawnCount:request,paint:{x:800,y:240,r:27,enabled:true}};
    const result=await step(s);const born=Math.min(request,capacity-expected);expected+=born;
    ok(result.active===expected,'Exact births at capacity '+capacity+' request '+request);ok(result.born===born,'Exact born counter');
   }
   // Create scattered holes, then allocate into those holes exactly.
   let result=await step({...base,turnover:27});expected=result.active;ok(result.dead===capacity-expected||capacity>expected,'Turnover creates holes');
   const before=expected,request=113;result=await step({...base,spawnCount:request});expected+=Math.min(request,capacity-expected);ok(result.active===expected&&result.born===expected-before,'Exact free-rank reuse after scattered deletions');
   const raw=await e.snapshot(),floats=new Float32Array(raw),flags=new Uint32Array(raw);let counted=0;
   for(let id=0;id<capacity;id++)if(flags[6*id+5]&1){counted++;for(let k=0;k<4;k++)ok(Number.isFinite(floats[6*id+k]),'Finite live state');}
   ok(counted===expected,'GPU reduction equals full snapshot count');
   result=await step({...base,populationTarget:0});ok(result.active===0,'Empty working population');
   result=await step({...base,spawnCount:17});ok(result.active===Math.min(17,capacity),'Grow after empty exactly');
   cases.push({capacity,exactBirths:true,recycledHoles:true,snapshotVerified:true});
  }
  for(const kind of [0,1,4]){
   const s={...base,fill:1,plateShape:kind};await e.initialize(1025,s,[]);const raw=await e.snapshot(),f=new Float32Array(raw);
   for(let id=0;id<1025;id++)ok(plateInside(f[6*id],f[6*id+1],kind),'GPU seed lies on plate '+kind);
  }
  await e.initialize(1025,base,[]);
  let result=await step({...base,plateShape:1,spawnCount:101,paint:{x:425,y:75,r:2,enabled:true}});ok(result.active===101,'Off-disk pour births');
  result=await step({...base,plateShape:1});ok(result.active===0&&result.dead===101,'Disk boundary deletes grains');
  result=await step({...base,spawnCount:79,paint:{x:100,y:200,r:2,enabled:true}});ok(result.active===79,'Offplate pour creation');
  result=await step(base);ok(result.active===0&&result.dead===79,'Offplate pour deletion');
  result=await step({...base,spawnCount:200,liveLimit:50});ok(result.active===50&&result.born===50,'Hard cap during manual pouring');
  result=await step({...base,eraser:{x:800,y:450,r:2000,enabled:true}});ok(result.active===0,'GPU erase brush');
  const g={...base,demo:2,galaxyWrap:false,cullRadius:6500};await e.initialize(1025,g,[]);
  result=await step({...g,spawnCount:137,paint:{x:800,y:450,r:2,enabled:true}});ok(result.active===137,'Galaxy exact blob');
  result=await step(g,[shape(TYPE.BLACKHOLE,800,450,0,0,20,.5)]);ok(result.active===0&&result.dead===137,'GPU horizon absorbs all center stars');
  result=await step({...g,spawnCount:71,paint:{x:12000,y:450,r:2,enabled:true}});ok(result.active===71,'Distant star creation');
  result=await step(g);ok(result.active===0&&result.dead===71,'GPU far-star culling');
  ok(e.gl.getError()===e.gl.NO_ERROR,'No OpenGL errors');
  return {ok:true,checks,cases,features:['exact GPU birth rank','arbitrary recycled holes','empty and regrow','three support geometries','disk boundary loss','offplate loss','erase brush','live limit','black-hole absorption','far-star culling'],note:'Executed WebGL2 shaders on a software adapter. No physical GPU speed claim; WGSL branch not included in this test.'};
 }finally{await e.destroy();}
}
