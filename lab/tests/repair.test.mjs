// Focused startup regression tests. This is not a WGSL compiler.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GPUEngine} from '../src/gpu-engine.js';
import {GPU_COMPUTE,GPU_RENDER} from '../src/gpu-kernels.js';
import {DEFAULTS,experimentUniforms} from '../src/common.js';
let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++;};
const equal=(a,b,m)=>{assert.equal(a,b,m);checks++;};
for(const [name,code] of [['compute',GPU_COMPUTE],['render',GPU_RENDER]]){
  ok(!/\btarget\b/.test(code.replace(/\/\/[^\n]*/g,'')),name+' contains no reserved target token');
  ok(code.includes('struct Params'),name+' has the uniform interface');
}
ok(GPU_COMPUTE.includes('desiredVelocity'),'The sand shader uses a legal descriptive identifier');
// Compilation errors must be awaited and captured under a validation scope.
for(const kind of ['clean','parse-error','scope-error','thrown']){
  const calls=[];
  const module={getCompilationInfo:async()=>{
    calls.push('compilation');
    if(kind==='thrown')throw Error('compiler unavailable');
    return {messages:kind==='parse-error'?[{type:'error',lineNum:63,linePos:11,message:'bad shader'}]:[]};
  }};
  const engine=new GPUEngine(null,{},()=>{throw Error('must not use a runtime callback');});
  engine.device={
    pushErrorScope:filter=>calls.push('push:'+filter),
    createShaderModule:()=>{calls.push('module');return module;},
    popErrorScope:async()=>{calls.push('pop');return kind==='scope-error'?{message:'invalid shader'}:null;},
  };
  if(kind==='clean')equal(await engine.checkedShader('test','shader'),module,'Valid module returned');
  else {await assert.rejects(engine.checkedShader('test','shader'));checks++;}
  equal(calls[0],'push:validation','Validation scope opens before module creation');
  equal(calls.at(-1),'pop','Validation scope closes, including exceptions');
}
for(const kind of ['clean','failure','callback']){
  const engine=new GPUEngine(null,{},()=>{});
  engine.initializeBuffers=async()=>{
    ok(engine.initializing,'Initialization owns errors while asynchronous setup is running');
    if(kind==='failure')throw Error('shader failed');
    if(kind==='callback')engine.startupError='device lost during startup';
    return {active:100};
  };
  if(kind==='clean')equal((await engine.initialize(100,{},[])).active,100,'Successful initialization returns stats');
  else{await assert.rejects(engine.initialize(100,{},[]));checks++;}
  equal(engine.initializing,false,'Initialization phase ends even after errors');
}
// A paused zoom redraw must preserve periodic rendering. The byte-buffer mock
// checks the actual host upload, not a reimplementation of the shader.
for(const galaxyWrap of [false,true])for(const galaxyZoom of [.05,.65,1,20]){
  const engine=new GPUEngine(null,{},()=>{}),buffer=new ArrayBuffer(448);
  const floats=new Float32Array(buffer);floats.fill(1234);
  engine.params=buffer;
  engine.device={queue:{writeBuffer:(destination,offset,data)=>{
    new Uint8Array(destination,offset,data.byteLength).set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
  }}};
  const settings={...DEFAULTS,demo:2,galaxyWrap,galaxyZoom};
  await engine.redraw(settings);
  assert.deepEqual(floats.slice(56,60),experimentUniforms(settings).slice(20,24),'Redraw and simulation use the same camera/wrap uniform');checks++;
  ok(floats.slice(0,56).every(x=>x===1234)&&floats.slice(60).every(x=>x===1234),'Paused camera update leaves physics uniforms unchanged');
}
// Fault injection tests the real host lifecycle with very short deadlines.
// These checks do not pretend to compile or execute WebGPU shaders.
{
  const unavailable=await GPUEngine.probe({requestAdapter:()=>new Promise(()=>{})},5);
  ok(!unavailable.available&&unavailable.reason.includes('timed out'),'A stalled adapter probe returns a fallback reason');
}
for(const cancel of [false,true]){
  let resolveDevice,disposed=0;
  const adapter={features:new Set(),limits:{maxStorageBufferBindingSize:128*1048576,maxBufferSize:256*1048576},
    requestDevice:()=>new Promise(resolve=>{resolveDevice=resolve;})};
  const engine=new GPUEngine(null,{gpu:{requestAdapter:async()=>adapter}},()=>{});
  engine.operationTimeoutMs=cancel?100:5;
  const pending=engine.setup();
  if(cancel){
    await new Promise(resolve=>setTimeout(resolve,0));await engine.destroy();
    const rejected=assert.rejects(pending,/closed/);
    resolveDevice({destroy:()=>{disposed++;}});await rejected;checks++;
  }else{
    await assert.rejects(pending,/device request timed out/);checks++;await engine.destroy();
    resolveDevice({destroy:()=>{disposed++;}});
  }
  await new Promise(resolve=>setTimeout(resolve,0));
  equal(disposed,1,'A device returned after cancellation or timeout is destroyed exactly once');
  equal(engine.device,null,'A late device never becomes the active engine');
}
const previousMapMode=globalThis.GPUMapMode;globalThis.GPUMapMode={READ:1};
try{
  for(const stage of ['simulation completion','statistics readback']){
    let disposed=0,queueWaits=0;
    const engine=new GPUEngine(null,{},()=>{});engine.operationTimeoutMs=5;engine.capacity=16;
    engine.experiment={prepare:settings=>settings};engine.upload=()=>{};engine.pass=()=>{};
    engine.readback={mapAsync:()=>new Promise(()=>{}),destroy:()=>{}};
    engine.device={
      createCommandEncoder:()=>({finish:()=>({}),copyBufferToBuffer:()=>{}}),
      queue:{submit:()=>{},onSubmittedWorkDone:()=>{queueWaits++;return stage==='simulation completion'?new Promise(()=>{}):Promise.resolve();}},
      destroy:()=>{disposed++;},
    };
    await assert.rejects(engine.step({...DEFAULTS,demo:2},[],{sample:stage==='statistics readback',render:false}),new RegExp(stage+' timed out'));checks++;
    await engine.destroy();await engine.destroy();
    equal(queueWaits,1,'Recovery does not wait again on a possibly stalled queue');
    equal(disposed,1,'Device cleanup is idempotent after an interrupted epoch');
  }
}finally{if(previousMapMode===undefined)delete globalThis.GPUMapMode;else globalThis.GPUMapMode=previousMapMode;}
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
ok(app.includes('source!==state.engine'),'Runtime errors are tied to their originating engine');
ok(app.includes('const failed=state.engine;state.engine=null;'),'Failed engines are detached before asynchronous teardown');
console.log(JSON.stringify({ok:true,checks,note:'Host-side startup contracts and reserved-token regression; not a shader compiler test.'},null,2));
