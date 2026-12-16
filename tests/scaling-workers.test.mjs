import assert from 'node:assert/strict';
import {Worker as NodeWorker} from 'node:worker_threads';
import {resolveObjectURL} from 'node:buffer';
import {ClassicEngine,bytesForClassic} from '../lab/src/classic-engine.js';
import {classicGrid,classicStep} from '../lab/src/classic-kernel.js';
import {CPUPool} from '../lab/src/cpu-pool.js';
import {DEFAULTS,ExperimentRuntime,evolveExperiment,scenePreset} from '../lab/src/common.js';

// Execute the exact inline worker program through real worker_threads. The
// adapter supplies only the browser message transport, not replacement physics.
const oldWorker=globalThis.Worker,navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
const sent=[];
class BrowserWorker {
 constructor(url){
  this.queue=[];this.closed=false;
  this.ready=resolveObjectURL(url).text().then(source=>{
   if(this.closed)return;
   this.thread=new NodeWorker(`const {parentPort}=require('node:worker_threads');globalThis.onmessage=null;globalThis.postMessage=(value,transfer)=>parentPort.postMessage(value,transfer);parentPort.on('message',data=>globalThis.onmessage({data}));\n${source}`,{eval:true});
   this.thread.on('message',data=>this.onmessage?.({data}));
   this.thread.on('error',error=>this.onerror?.({message:error.message}));
   for(const [value,transfer] of this.queue)this.thread.postMessage(value,transfer);
   this.queue=[];
  });
 }
 postMessage(value,transfer){
  const job=value.job;
  sent.push({mode:job.mode,local:!!job.localSwarm,start:job.start,end:job.end,
   payloadBytes:job.data.buffer.byteLength+job.ids.buffer.byteLength,
   rowBytes:job.data.byteLength+job.ids.byteLength,
   fullNeighbors:!!job.head&&!!job.next,
   transfers:transfer.length});
  if(this.thread)this.thread.postMessage(value,transfer);else this.queue.push([value,transfer]);
 }
 terminate(){this.closed=true;this.queue=[];return this.thread?.terminate();}
}
globalThis.Worker=BrowserWorker;
Object.defineProperty(globalThis,'navigator',{value:{hardwareConcurrency:4},configurable:true});
const canvas=()=>({dataset:{},getContext:type=>type==='2d'?{}:null});
let checks=0;const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
const settings=(demo,fill)=>({...DEFAULTS,demo,cpuWorkers:4,fill,drawLimit:2**31-1,renderMode:'off',
 flow:0,turnover:0,topUp:true,dt:1/30,neighborBudget:256,
 mouse:{x:800,y:450,range:100,force:0},paint:{enabled:false},eraser:{enabled:false}});
function reference(engine,s){
 const p=engine.pool,n=p.n,radius=Math.max(.6,Math.min(3,Math.sqrt(1440000/Math.max(n,1))*.23));
 const data=p.state.subarray(0,n*4),ids=p.ids.subarray(0,n);
 const result=classicStep({data,ids,...classicGrid(data,n,s.demo,radius),mode:s.demo,radius,
  dt:s.dt,time:engine.time,mouse:s.mouse,budget:s.neighborBudget,start:0,end:n});
 const packed=new Float32Array(n*4);
 for(let i=0;i<n;i++){const o=i*4,q=i*6;packed[o]=result.out[q];packed[o+1]=result.out[q+1];packed[o+2]=result.out[q+2];packed[o+3]=result.out[q+3];}
 return {...result,packed};
}
function sameValues(actual,expected,label){
 assert.equal(actual.length,expected.length,label+' length');
 assert.equal(Buffer.compare(Buffer.from(actual.buffer,actual.byteOffset,actual.byteLength),Buffer.from(expected.buffer,expected.byteOffset,expected.byteLength)),0,label);
 checks++;
}
const engines=[];
const measurements={};
try{
 const capacity=131072,count=65003,s={...settings(3,count/capacity),populationTarget:count};
 const engine=new ClassicEngine(canvas(),'cpu',null,()=>{});engines.push(engine);
 await engine.initialize(capacity,s,[],256);
 ok(engine.pool.n===count&&engine.workerCount===4,'Four real workers, uneven population partitions');
 let expected=reference(engine,s),begin=performance.now();
 let stats=await engine.step(s,[],{render:false});
 measurements.firstCompletedWorkerEpochMs=performance.now()-begin;
 sameValues(engine.pool.state.subarray(0,count*4),expected.packed,'First swarm epoch');
 ok(stats.checks===expected.checks&&stats.clipped===0,'Global aggregates preserve exact swarm work and results');
 ok(engine.pool.check(),'Inverse mappings remain valid');
 const messages=sent.splice(0);
 ok(messages.length===4&&messages.every(x=>x.local&&!x.fullNeighbors&&x.start===0),'Swarm jobs carry only owned rows and global cell summaries');
 ok(messages.reduce((n,x)=>n+x.rowBytes,0)===count*20,'Exactly one particle/ID snapshot across all owners');
 ok(messages.every(x=>x.payloadBytes===x.rowBytes&&x.transfers===2),'Initial inputs have no capacity-sized hidden backing buffer');
 measurements.oldParticleAndIDCloneBytes=4*capacity*20;
 measurements.newParticleAndIDTransferBytes=count*20;
 measurements.cloneScope='Particle rows and IDs only; excludes small copied cell summaries, outputs and rendering.';
 const priorInputs=engine.workers.map(w=>w.swarmReuse.data);
 expected=reference(engine,s);await engine.step(s,[],{render:false});
 sameValues(engine.pool.state.subarray(0,count*4),expected.packed,'Reused swarm epoch');
 ok(priorInputs.every(buffer=>buffer.byteLength===0),'Inputs are transferred back to workers on reuse, not cloned');
 ok(sent.splice(0).every(x=>x.transfers===3),'Reuses both input arrays and output array on later epochs');
 ok(!engine.drawScratch,'Drawing all particles needs no duplicate scratch payload');
 ok(bytesForClassic(2000000,3,'cpu',32)<256*1048576,'Revised explicit swarm buffers fit the Auto allowance with 32 owners');

 // Collisions still require the complete global snapshot, including particles
 // on opposite sides of an ownership partition. The optimization must not turn
 // independent workers into disconnected collision islands.
 const c={...settings(4,1025/2048),populationTarget:1025},collisions=new ClassicEngine(canvas(),'cpu',null,()=>{});engines.push(collisions);
 await collisions.initialize(2048,c,[],256);
 collisions.pool.state.set([500,450,10,0],255*4);collisions.pool.state.set([500.5,450,-10,0],256*4);
 expected=reference(collisions,c);stats=await collisions.step(c,[],{render:false});
 sameValues(collisions.pool.state.subarray(0,1025*4),expected.packed,'Cross-owner collision epoch');
 ok(stats.checks===expected.checks&&stats.clipped===expected.clipped,'Collision work agrees with the monolithic reference');
 ok(sent.splice(0).every(x=>!x.local&&x.fullNeighbors&&x.payloadBytes===2048*20),'Collision workers retain global neighbor snapshots');
 ok(collisions.pool.check(),'Collision lifecycle mappings remain valid');

 // A failed submission clears its timer/map entry. Closing a busy owner rejects
 // its promise immediately; it cannot leave a stale request waiting 20 seconds.
 const worker=engine.workers[0],p=engine.pool,n=p.n,job={data:p.state.subarray(0,n*4),ids:p.ids.subarray(0,n),
  ...classicGrid(p.state,n,3,1),mode:3,radius:1,dt:s.dt,time:0,mouse:s.mouse,budget:256,start:0,end:100};
 await assert.rejects(worker.run({...job,cannotClone:()=>0}));checks++;
 ok(worker.pending.size===0,'Synchronous message failure releases the pending request');
 const pending=worker.run(job);worker.destroy();await assert.rejects(pending,/Worker closed/);checks++;
 ok(worker.pending.size===0&&worker.closed,'Closing an active worker cancels and clears all pending work');
 await assert.rejects(worker.run(job),/Worker closed/);checks++;

 // Direct scalar copies retain exactly the old Float64-scratch / Float32-store
 // numerical behavior for plate and galaxy evolution, including deletion.
 for(const demo of [1,2]){
  const base={...DEFAULTS,demo,fill:1,turnover:0,dt:1/30,galaxyWrap:true,galaxyGravity:6000,
   topUp:false,paint:{enabled:false},eraser:{enabled:false},mouse:{x:700,y:400,range:300,force:10000}};
  const pool=new CPUPool(1025,base,scenePreset()),prepared=new ExperimentRuntime(base).prepare(base,true);
  for(let i=0;i<pool.n;i++){
   const numeric=new Float64Array(pool.state.subarray(i*4,i*4+4));
   const alive=evolveExperiment(numeric,pool.ids[i],prepared,0,new Float64Array(3),new Float64Array(2));
   assert.equal(pool.evolve(i,prepared,[]),alive);
   assert.deepEqual(pool.state.subarray(i*4,i*4+4),new Float32Array(numeric));
  }
  checks+=pool.n*2;
 }
 console.log(JSON.stringify({ok:true,checks,measurements,scope:'Real Node worker transport plus exact numerical comparisons. No browser, GPU, or target-FPS claim.'},null,2));
}finally{
 for(const engine of engines)await engine.destroy();
 globalThis.Worker=oldWorker;
 if(navigatorDescriptor)Object.defineProperty(globalThis,'navigator',navigatorDescriptor);else delete globalThis.navigator;
}
