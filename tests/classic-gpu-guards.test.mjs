import assert from 'node:assert/strict';
import {WGClassic,bytesForClassic} from '../lab/src/classic-engine.js';

// Fault-injected host API tests. They do not compile or execute WGSL and are
// deliberately separate from the project's actual shader execution records.
let checks=0;const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
const never=()=>new Promise(()=>{}),tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
const oldUsage=globalThis.GPUBufferUsage,oldMode=globalThis.GPUMapMode;
globalThis.GPUBufferUsage={STORAGE:1,COPY_DST:2,COPY_SRC:4,MAP_READ:8,UNIFORM:16};
globalThis.GPUMapMode={READ:1};
function fixture({phase=null}={}){
 const limits={maxStorageBufferBindingSize:1024,maxBufferSize:2048,maxComputeWorkgroupsPerDimension:16};
 const state={requested:null,buffers:[],deviceDestroyed:0,callbacks:{}};
 const device={limits,lost:never(),addEventListener(name,callback){state.callbacks[name]=callback;},destroy(){state.deviceDestroyed++;},
  createShaderModule(){return {getCompilationInfo:()=>phase==='shader'?never():Promise.resolve({messages:[]})};},
  createComputePipelineAsync:()=>phase==='pipeline'?never():Promise.resolve({getBindGroupLayout:()=>({})}),
  createBuffer({size}){const b={bytes:new ArrayBuffer(size),destroyed:0,destroy(){this.destroyed++;},
   mapAsync:()=>phase==='readback'?never():Promise.resolve(),getMappedRange(){return this.bytes;},unmap(){}};state.buffers.push(b);return b;},
  createBindGroup:()=>({}),
  createCommandEncoder(){return {beginComputePass:()=>({setPipeline(){},setBindGroup(){},dispatchWorkgroups(n){state.groups=n;},end(){}}),
   copyBufferToBuffer(source,sourceOffset,target,targetOffset,size){
    const view=new Float32Array(target.bytes);for(let row=0;row<size/32;row++)for(let k=0;k<8;k++)view[row*8+k]=row*100+k;
   },finish:()=>({})};},
  queue:{writeBuffer(){},submit(){}}
 };
 const adapter={limits,requestDevice(options){state.requested=options;return phase==='device'?never():Promise.resolve(device);}};
 const gpu={requestAdapter:()=>phase==='adapter'?never():Promise.resolve(adapter)};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{gpu}});
 return {state,device,adapter,gpu,limits};
}
const job=n=>({data:new Float32Array(n*4),ids:new Uint32Array(n),head:new Int32Array(1),next:new Int32Array(n),
 aggregate:new Float32Array(8),start:0,end:n,cols:1,rows:1,cell:32,radius:1,mode:3,dt:1/30,time:0,
 mouse:{x:0,y:0,range:10,force:0},budget:256});
const engines=[];
try{
 let f=fixture(),gpu=new WGClassic();engines.push(gpu);await gpu.setup();
 assert.deepEqual(f.state.requested.requiredLimits,f.limits);checks++;
 ok(gpu.maxCapacity===32,'32-byte WGSL output rows determine the binding ceiling');
 await assert.rejects(gpu.run(job(33)),/binding, buffer, or dispatch limit/);checks++;
 ok(f.state.buffers.length===0,'Oversized output is rejected before allocating buffers');
 const result=await gpu.run(job(3));
 assert.deepEqual([...result.out],[0,1,2,3,4,5,100,101,102,103,104,105,200,201,202,203,204,205]);checks++;
 ok(f.state.groups===1&&gpu.buffers.size===0,'Dispatch count is bounded and temporary buffers are released');
 ok(f.state.buffers.every(b=>b.destroyed===1),'Successful readback frees every buffer');
 f.state.callbacks.uncapturederror({error:{message:'Injected validation failure'},preventDefault(){}});
 await assert.rejects(gpu.run(job(3)),/Injected validation failure/);checks++;

 for(const phase of ['adapter','device','shader','pipeline']){
  f=fixture({phase});gpu=new WGClassic();engines.push(gpu);gpu.operationTimeoutMs=8;
  await assert.rejects(gpu.setup(),/timed out/);checks++;
  gpu.destroy();
  ok(!gpu.device||f.state.deviceDestroyed===1,'Cleanup does not wait for a stalled '+phase+' operation');
 }
 f=fixture({phase:'readback'});gpu=new WGClassic();engines.push(gpu);gpu.operationTimeoutMs=8;await gpu.setup();
 await assert.rejects(gpu.run(job(3)),/readback timed out/);checks++;
 ok(gpu.buffers.size===0&&f.state.buffers.every(b=>b.destroyed===1),'Timed-out readback frees all staging and device buffers');

 f=fixture();let deliver;f.adapter.requestDevice=()=>new Promise(resolve=>{deliver=resolve;});
 gpu=new WGClassic();engines.push(gpu);gpu.operationTimeoutMs=8;
 const expired=gpu.setup();await assert.rejects(expired,/device request timed out/);checks++;
 deliver(f.device);await tick();ok(f.state.deviceDestroyed===1&&!gpu.device,'A device arriving after timeout is destroyed');

 f=fixture();f.adapter.requestDevice=()=>new Promise(resolve=>{deliver=resolve;});
 gpu=new WGClassic();engines.push(gpu);const stopped=gpu.setup();await tick();gpu.destroy();deliver(f.device);
 await assert.rejects(stopped,/was closed/);checks++;
 ok(f.state.deviceDestroyed===1&&!gpu.device,'A closed engine cannot adopt a late device');

 ok(bytesForClassic(2000000,3,'cpu',32)<256*1048576,'Transfer-owned CPU swarm fits the explicit-buffer Auto allowance');
 ok(bytesForClassic(2000000,4,'cpu',1)<256*1048576,'Single-owner collisions fit the explicit-buffer Auto allowance');
 ok(bytesForClassic(2000000,3,'webgl')>256*1048576,'GPU assist exposes its full render/readback allowance');
 ok(bytesForClassic(2000000,3,'gpu')>bytesForClassic(2000000,3,'webgl'),'32-byte GPU outputs are accounted separately');
 ok(bytesForClassic(2000000,4,'hybrid',4,'gpu')>bytesForClassic(2000000,4,'hybrid',4,'webgl'),'Hybrid estimates include their actual GPU API and global collision snapshots');
 console.log(JSON.stringify({ok:true,checks,scope:'Fault-injected WebGPU host lifecycle, binding/dispatch limits, readback packing, explicit-buffer estimates. No WGSL compiler or GPU execution.'},null,2));
}finally{
 for(const engine of engines)engine.destroy();
 if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;
 globalThis.GPUBufferUsage=oldUsage;globalThis.GPUMapMode=oldMode;
}
