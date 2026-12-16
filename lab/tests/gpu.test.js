// Execute runGPUValidation() from tests/gpu-runner.html in a WebGPU browser.
// This exercises the real WGSL kernels, not an emulated JavaScript algorithm.
import {GPUEngine} from '../src/gpu-engine.js';
import {CPUPool} from '../src/cpu-pool.js';
import {DEFAULTS,TYPE,shape,scenePreset,INVALID} from '../src/common.js';
const assert=(v,msg)=>{if(!v)throw Error(msg);};
function audit(s,capacity){
 const n=s.meta[0],free=s.meta[2],retired=s.meta[7],seen=new Uint8Array(capacity);
 assert(n+free+retired===capacity,'count conservation');
 for(let i=0;i<n;i++){
  const id=s.ids[i];assert(id<capacity,'ID bound');assert(!seen[id],'duplicate live ID');seen[id]=1;
  assert(s.slots[id*3]===i,'inverse mapping');
  for(let k=0;k<4;k++)assert(Number.isFinite(s.state[i*4+k]),'non-finite payload');
 }
 for(let i=0;i<free;i++){
  const id=s.slots[i*3+2];assert(id<capacity,'free ID bound');assert(!seen[id],'duplicate free/live ID');seen[id]=1;
  assert(s.slots[id*3]===INVALID,'free ID marked live');
 }
 return {active:n,free,retired};
}
export async function runGPUValidation(){
 const probe=await GPUEngine.probe();if(!probe.available)throw Error(probe.reason);
 const errors=[],g=new GPUEngine(null,probe,e=>errors.push(e));
 const sources=[shape(TYPE.SOURCE,600,50,900,50,8)],records=[];
 const base={...DEFAULTS,mouse:{...DEFAULTS.mouse},fill:1,flow:0,turnover:0,gravity:200,renderMode:'off'};
 try{
  for(const n of [1,255,256,257,4095,4096,4097]){
   await g.initialize(n,base,sources);await g.step(base,sources,{sample:true,render:false});
   const counts=audit(await g.snapshot(),n);assert(counts.active===n,'partial workgroup population changed');records.push({test:'workgroup boundary',capacity:n,pass:true});
  }
  {
   const n=4097,s={...base,turnover:60};await g.initialize(n,s,sources);
   for(let i=0;i<16;i++){
    await g.step(s,sources,{sample:true,render:false,births:n});const snap=await g.snapshot();audit(snap,n);
    assert(snap.meta[0]===n&&snap.meta[4]===n&&snap.meta[11]===n,'full replacement count');
    for(let id=0;id<n;id++)assert(snap.slots[id*3+1]===i+2,'generation not advanced exactly once');
   }
   records.push({test:'full deletion + ID recycling',capacity:n,epochs:16,pass:true});
  }
  {
   const n=1025;await g.initialize(n,base,sources);
   const drain=shape(TYPE.DRAIN,0,450,1600,450,800);
   await g.step(base,[...sources,drain],{sample:true,render:false,births:0});let snap=await g.snapshot();audit(snap,n);assert(snap.meta[0]===0,'drain failed');
   await g.step(base,sources,{sample:true,render:false,births:0});snap=await g.snapshot();audit(snap,n);assert(snap.meta[0]===0,'empty epoch failed');
   await g.step(base,sources,{sample:true,render:false,births:n});snap=await g.snapshot();audit(snap,n);assert(snap.meta[0]===n,'spawn from empty failed');
   records.push({test:'drain, empty epoch, regrowth',capacity:n,pass:true});
  }
  {
   const n=257;await g.initialize(n,base,sources);
   g.device.queue.writeBuffer(g.slots,4,new Uint32Array([INVALID]));
   await g.step({...base,turnover:60},sources,{sample:true,render:false,births:n});
   const snap=await g.snapshot();audit(snap,n);assert(snap.meta[7]===1&&snap.meta[0]===n-1,'generation exhaustion failed');
   assert(snap.slots[0]===INVALID&&snap.slots[1]===INVALID,'retired slot revived');records.push({test:'generation exhaustion retires slot',pass:true});
  }
  {
   const n=2049,s={...base,fluid:true,turnover:.5,flow:.7},objects=scenePreset('cascade');
   await g.initialize(n,s,objects);for(let i=0;i<18;i++){await g.step(s,objects,{sample:true,render:false});audit(await g.snapshot(),n);}
   records.push({test:'pressure, colliders, lifecycle churn',capacity:n,epochs:18,pass:true});
  }
  {
   const n=1025,s={...base,fluid:false,gravity:100,drag:.1,substeps:2};
   const cpu=new CPUPool(n,s,sources);await g.initialize(n,s,sources);
   for(let i=0;i<8;i++){cpu.step(s,sources,0);await g.step(s,sources,{sample:true,render:false,births:0});}
   const snap=await g.snapshot();audit(snap,n);let maxError=0;
   for(let d=0;d<n;d++){const id=snap.ids[d],c=cpu.sparse[id];for(let j=0;j<4;j++)maxError=Math.max(maxError,Math.abs(snap.state[d*4+j]-cpu.state[c*4+j]));}
   assert(maxError<.02,'CPU/GPU numeric disagreement: '+maxError);records.push({test:'CPU / GPU by-ID physics agreement',capacity:n,epochs:8,maxAbsoluteError:maxError,tolerance:.02,pass:true});
  }
  {
   const capacity=4097;await g.initialize(capacity,base,sources);
   for(const target of [2048,1025,257,0,1,4097,64,4097]){
    await g.step({...base,populationTarget:target},sources,{sample:true,render:false});
    const snap=await g.snapshot(),counts=audit(snap,capacity);
    assert(counts.active===target,'Auto live target mismatch: '+target);
   }
   records.push({test:'adaptive live targets, shrink, empty, regrow, inverse maps',capacity,pass:true});
  }
  assert(!errors.length,'WebGPU validation errors: '+errors.join('; '));
  return {ok:true,adapter:probe.name,softwareAdapter:probe.fallback,timestampQueries:g.timestamps,records,errors};
 }finally{await g.destroy();}
}

// Opt-in larger dispatch test. Intentionally compute-only. A software-adapter
// result proves execution and invariants, NOT hardware throughput.
export async function runLargeGPUCheck(capacity=1000000,steps=3){
 if(!Number.isInteger(capacity)||capacity<1||capacity>10000000)throw Error('Large correctness test is limited to ten million slots.');
 const probe=await GPUEngine.probe();if(!probe.available)throw Error(probe.reason);
 const errors=[],g=new GPUEngine(null,probe,e=>errors.push(e));
 const s={...DEFAULTS,fill:1,renderMode:'off',mouse:{...DEFAULTS.mouse},turnover:.15},objects=scenePreset();
 try{
  await g.initialize(capacity,s,objects,512);const epochs=[];
  for(let i=0;i<steps;i++){await g.step(s,objects,{sample:true,render:false,births:capacity});epochs.push({active:g.stats.active,born:g.stats.born,dead:g.stats.dead});}
  const d=g.device,size=128+capacity*32,b=d.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const e=d.createCommandEncoder();e.copyBufferToBuffer(g.meta,0,b,0,128);e.copyBufferToBuffer(g.states[g.current],0,b,128,capacity*16);e.copyBufferToBuffer(g.ids[g.current],0,b,128+capacity*16,capacity*4);e.copyBufferToBuffer(g.slots,0,b,128+capacity*20,capacity*12);d.queue.submit([e.finish()]);
  await b.mapAsync(GPUMapMode.READ);const range=b.getMappedRange();
  const snapshot={meta:new Uint32Array(range,0,32),state:new Float32Array(range,128,capacity*4),ids:new Uint32Array(range,128+capacity*16,capacity),slots:new Uint32Array(range,128+capacity*20,capacity*3)};
  const counts=audit(snapshot,capacity);b.unmap();b.destroy();assert(!errors.length,errors.join('; '));
  return {ok:true,capacity,epochs,counts,adapter:probe.name,softwareAdapter:probe.fallback,rendered:false,interpretation:'Actual WGSL execution and complete map/payload audit. No hardware frame-rate or speedup claim.',errors};
 }finally{await g.destroy();}
}
