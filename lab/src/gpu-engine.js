import {W,H,TYPE,sortedShapes,bytesForGPU,hasSource,ExperimentRuntime,experimentUniforms,populationPolicy} from './common.js';
import {getPlateModel} from './plate-modes.js';
import {GPU_COMPUTE,GPU_RENDER} from './gpu-kernels.js';

const ENTRY_BINDINGS={initialize:[0,2,4,8,9],reset:[5],buildGrid:[0,5,6,8],compact:[0,1,2,3,4,5,6,8,9,10],prepareSpawn:[5,7,8],spawn:[1,3,4,5,8,9],publish:[5,7,8]};
export function boundedGPU(pending,phase,timeoutMs,onLate=null){
  return new Promise((resolve,reject)=>{
    let expired=false;
    const timer=setTimeout(()=>{expired=true;reject(new Error(`WebGPU ${phase} timed out after ${timeoutMs/1000} seconds. Try another compute backend.`));},timeoutMs);
    Promise.resolve(pending).then(value=>{
      if(expired){try{onLate?.(value);}catch{}return;}
      clearTimeout(timer);resolve(value);
    },error=>{clearTimeout(timer);if(!expired)reject(error);});
  });
}
export class GPUEngine {
  static async probe(gpu=globalThis.navigator?.gpu,timeoutMs=6000) {
    if(!gpu)return {available:false,reason:'This browser is not exposing WebGPU. WebGL2 can still provide GPU simulation; localhost alone does not enable WebGPU.'};
    try {
      const adapter=await boundedGPU(gpu.requestAdapter({powerPreference:'high-performance'}),'adapter discovery',timeoutMs);
      if(!adapter)return {available:false,reason:'No WebGPU adapter was provided by this browser.'};
      const info=adapter.info||{};
      return {available:true,adapter,gpu,name:[info.vendor,info.architecture,info.description].filter(Boolean).join(' / ')||'WebGPU adapter',fallback:!!info.isFallbackAdapter};
    }catch(e){return {available:false,reason:String(e.message||e)};}
  }
  constructor(canvas,probe,onError=()=>{}) {
    this.canvas=canvas;this.probe=probe;this.onError=onError;this.device=null;
    this.capacity=0;this.current=0;this.time=0;this.stepIndex=0;this.birthRemainder=0;
    this.stats={active:0,free:0,drawn:0,computeMs:null,renderMs:null,born:0,dead:0,retired:0};
    this.buffers=[];this.destroyed=false;this.initializing=false;this.startupError=null;
    this.operationTimeoutMs=15000;
  }
  async waitFor(pending,phase,onLate=null){
    const value=await boundedGPU(pending,phase,this.operationTimeoutMs,onLate);
    if(this.destroyed){try{onLate?.(value);}catch{}throw Error('WebGPU engine was closed.');}
    return value;
  }
  get maxCapacity(){
    const l=this.device?.limits||this.probe.adapter.limits;
    return Math.min(Math.floor(l.maxStorageBufferBindingSize/16),Math.floor(l.maxBufferSize/16),1024*l.maxComputeWorkgroupsPerDimension*256,0xffffff00);
  }
  async setup(){
    if(this.device)return;
    if(this.destroyed)throw Error('WebGPU engine was closed.');
    this.phase='request adapter';
    const a=await this.waitFor(this.probe.gpu.requestAdapter({powerPreference:'high-performance'}),'adapter request');
    if(!a)throw Error('The WebGPU adapter is no longer available.');
    this.probe.adapter=a;
    this.timestamps=a.features.has('timestamp-query');
    this.phase='request device';
    this.device=await this.waitFor(a.requestDevice({requiredFeatures:this.timestamps?['timestamp-query']:[],requiredLimits:{maxStorageBufferBindingSize:a.limits.maxStorageBufferBindingSize,maxBufferSize:a.limits.maxBufferSize}}),'device request',device=>device.destroy());
    const d=this.device;
    d.addEventListener('uncapturederror',e=>{
      e.preventDefault?.();
      if(this.destroyed)return;
      const message=e.error?.message||'WebGPU validation failed.';
      if(this.initializing)this.startupError??=message;
      else this.onError(message);
    });
    d.lost.then(info=>{
      if(this.destroyed)return;
      const message='GPU device lost: '+info.message;
      if(this.initializing)this.startupError??=message;
      else this.onError(message);
    });
    this.phase='compute shaders';
    const module=await this.checkedShader('packed-pool-compute',GPU_COMPUTE);
    this.pipelines={};
    await this.waitFor(Promise.all(Object.keys(ENTRY_BINDINGS).map(async name=>{
      this.pipelines[name]=await d.createComputePipelineAsync({label:name,layout:'auto',compute:{module,entryPoint:name}});
    })),'compute pipeline creation');
    if(this.canvas){
      this.phase='canvas configuration';
      this.context=this.canvas.getContext('webgpu');
      if(!this.context)throw Error('Unable to create WebGPU canvas');
      this.format=this.probe.gpu.getPreferredCanvasFormat();
      this.context.configure({device:d,format:this.format,alphaMode:'opaque'});
      this.phase='render shaders';
      const renderModule=await this.checkedShader('particle-render',GPU_RENDER);
      this.renderPipelines={};
      for(const [name,entryPoint,topology] of [['points','pointVS','point-list'],['splats','splatVS','triangle-list']]) {
        this.phase='render pipeline '+name;
        this.renderPipelines[name]=await this.waitFor(d.createRenderPipelineAsync({label:name,layout:'auto',vertex:{module:renderModule,entryPoint},fragment:{module:renderModule,entryPoint:'fragment',targets:[{format:this.format,blend:{color:{srcFactor:'one',dstFactor:'one',operation:'add'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}}}]},primitive:{topology}}),'render pipeline creation');
      }
    }
    this.phase='query buffers';
    if(this.timestamps){
      this.query=d.createQuerySet({type:'timestamp',count:4});
      this.queryResolve=d.createBuffer({size:32,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    }
    this.readback=d.createBuffer({label:'tiny-statistics-readback',size:160,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  }
  async checkedShader(label,code){
    // A shader parse error belongs to this initialization attempt, not to a
    // second asynchronous fallback attempt from an uncapturederror callback.
    const d=this.device;d.pushErrorScope('validation');
    let module,info,validation;
    try{module=d.createShaderModule({label,code});info=await this.waitFor(module.getCompilationInfo(),'shader compilation');}
    finally{validation=await this.waitFor(d.popErrorScope(),'shader validation');}
    const errors=info.messages.filter(m=>m.type==='error');
    if(errors.length)throw Error(`${label}: `+errors.map(m=>`WGSL ${m.lineNum}:${m.linePos}: ${m.message}`).join('\n'));
    if(validation)throw Error(`${label}: ${validation.message}`);
    return module;
  }
  async initialize(capacity,s,shapes,budgetMiB=512){
    this.initializing=true;this.startupError=null;
    try{
      const result=await this.initializeBuffers(capacity,s,shapes,budgetMiB);
      if(this.startupError)throw Error(this.startupError);
      return result;
    }finally{this.initializing=false;}
  }
  async initializeBuffers(capacity,s,shapes,budgetMiB=512){
    await this.setup();this.experiment=new ExperimentRuntime(s);s=this.experiment.prepare(s);
    this.phase='allocation';
    if(!Number.isInteger(capacity)||capacity<1||capacity>this.maxCapacity)throw new RangeError(`Capacity exceeds this adapter's single-binding ceiling (${this.maxCapacity.toLocaleString()}).`);
    const bytes=bytesForGPU(capacity,s.gridW,s.gridH);
    if(bytes>budgetMiB*1048576)throw new RangeError(`This capacity needs ${(bytes/1048576).toFixed(1)} MiB of explicit GPU buffers. Increase the memory budget deliberately, or lower capacity.`);
    const d=this.device;await this.waitFor(d.queue.onSubmittedWorkDone(),'previous workload completion');
    for(const b of this.buffers)b.destroy();this.buffers=[];
    this.capacity=capacity;this.current=0;this.time=0;this.stepIndex=0;this.birthRemainder=0;
    d.pushErrorScope('out-of-memory');d.pushErrorScope('validation');
    const make=(label,size,usage)=>{const b=d.createBuffer({label,size:Math.max(4,size),usage});this.buffers.push(b);return b;};
    const S=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST;
    this.states=[make('payload-A',16*capacity,S),make('payload-B',16*capacity,S)];
    this.ids=[make('dense-IDs-A',4*capacity,S),make('dense-IDs-B',4*capacity,S)];
    this.slots=make('sparse-generations-freeIDs',12*capacity,S);
    this.meta=make('epoch-counts',128,S);this.field=make('occupancy-grid',4*s.gridW*s.gridH,S);
    this.args=make('GPU-indirect-arguments',48,S|GPUBufferUsage.INDIRECT);
    this.params=make('parameters',448,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
    this.shapesBuffer=make('scene-objects',2048,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
    this.radialTexture?.destroy();
    this.radialTexture=d.createTexture({label:'circular-plate-radial-mode',size:[1025,1],format:'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});this.radialKey='';
    const initial=hasSource(s,shapes)?Math.floor(capacity*s.fill):0;
    d.queue.writeBuffer(this.meta,0,new Uint32Array([initial,initial,capacity-initial,0,0,0,1,0,0,0,0,0]));
    this.upload(s,shapes,0,initial);
    this.bindings=[{},{}];
    for(let side=0;side<2;side++){
      const resources=[this.states[side],this.states[1-side],this.ids[side],this.ids[1-side],this.slots,this.meta,this.field,this.args,this.params,this.shapesBuffer];
      for(const [name,indices]of Object.entries(ENTRY_BINDINGS))this.bindings[side][name]=d.createBindGroup({layout:this.pipelines[name].getBindGroupLayout(0),entries:indices.map(binding=>({binding,resource:binding===10?this.radialTexture.createView():{buffer:resources[binding]}}))});
    }
    if(this.context){
      this.renderGroups=[{},{}];
      for(let side=0;side<2;side++)for(const name of ['points','splats'])this.renderGroups[side][name]=d.createBindGroup({layout:this.renderPipelines[name].getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:this.states[side]}},{binding:1,resource:{buffer:this.meta}},{binding:2,resource:{buffer:this.params}},{binding:3,resource:{buffer:this.ids[side]}}]});
    }
    this.phase='initial dispatch';
    const encoder=d.createCommandEncoder();
    const groups=Math.ceil(capacity/256),x=Math.min(1024,groups),y=Math.ceil(groups/x);
    this.pass(encoder,'initialize',{direct:[x,y,1]});this.pass(encoder,'publish');
    this.phase='submit initial dispatch';d.queue.submit([encoder.finish()]);
    this.phase='wait initial dispatch';await this.waitFor(d.queue.onSubmittedWorkDone(),'initial dispatch');
    this.phase='pop validation scope';const validation=await this.waitFor(d.popErrorScope(),'initial validation');
    this.phase='pop allocation scope';const memory=await this.waitFor(d.popErrorScope(),'allocation validation');
    if(validation||memory)throw Error((validation||memory).message);
    this.stats={active:initial,free:capacity-initial,retired:0,born:0,dead:0,drawn:initial,computeMs:null,renderMs:null,time:0,bytes};
    return this.stats;
  }
  upload(s,shapes,births,initial=0){
    const list=sortedShapes(shapes),emitters=s.demo||s.paint?.enabled?1:list.filter(o=>o.type===TYPE.SOURCE).length;
    const a=new ArrayBuffer(448),f=new Float32Array(a),u=new Uint32Array(a);
    f.set([s.dt,this.time+s.dt,s.gravity,s.drag],0);
    f.set([s.pressure,s.viscosity,s.radius,s.bounce],4);
    f.set([s.mouse.x,s.mouse.y,s.mouse.force,s.mouse.range],8);
    f.set([W,H,s.wind,s.turnover],12);
    u.set([this.capacity,births,list.length,emitters],16);
    u.set([s.gridW,s.gridH,s.fluid?1:0,s.substeps],20);
    f.set([s.pointSize,s.opacity,s.renderMode==='off'?0:s.renderMode==='points'?1:2,s.speed],24);
    u.set([this.stepIndex,s.seed,initial,s.drawLimit],28);
    const policy=populationPolicy(s,this.capacity);u.set([policy.limit,1,policy.topUp?1:0,0],32);
    f.set(experimentUniforms(s),36);
    const pm=s._plate||getPlateModel(s);
    if(pm.radial&&this.radialKey!==pm.radial.key){this.device.queue.writeTexture({texture:this.radialTexture},pm.radial.data,{bytesPerRow:1025*16},[1025,1]);this.radialKey=pm.radial.key;}
    const o=new Float32Array(512);
    list.forEach((v,i)=>o.set([v.x1,v.y1,v.x2,v.y2,v.r,v.type,v.speed,v.phase],i*8));
    this.device.queue.writeBuffer(this.params,0,a);this.device.queue.writeBuffer(this.shapesBuffer,0,o);
  }
  pass(encoder,name,{direct=null,indirect=null,timestampWrites=null}={}){
    const p=encoder.beginComputePass({label:name,...(timestampWrites?{timestampWrites}:{})});
    p.setPipeline(this.pipelines[name]);p.setBindGroup(0,this.bindings[this.current][name]);
    if(indirect!==null)p.dispatchWorkgroupsIndirect(this.args,indirect);
    else p.dispatchWorkgroups(...(direct||[1,1,1]));
    p.end();
  }
  async step(s,shapes,{sample=false,render=true,births=null}={}){
    const begin=performance.now(),d=this.device;s=this.experiment.prepare(s,true);
    const want=(s.demo?0:s.flow)*this.capacity*s.dt+this.birthRemainder;
    this.birthRemainder=want-Math.floor(want);this.upload(s,shapes,births??(s.spawnCount>0?s.spawnCount:s.demo?0:Math.floor(want)));
    const encoder=d.createCommandEncoder({label:'one-complete-epoch'});
    const timed=sample&&this.timestamps;
    this.pass(encoder,'reset',{timestampWrites:timed?{querySet:this.query,beginningOfPassWriteIndex:0}:null});
    if(s.fluid&&!s.demo){encoder.clearBuffer(this.field);this.pass(encoder,'buildGrid',{indirect:0});}
    this.pass(encoder,'compact',{indirect:0});
    this.pass(encoder,'prepareSpawn');this.pass(encoder,'spawn',{indirect:16});
    this.pass(encoder,'publish',{timestampWrites:timed?{querySet:this.query,endOfPassWriteIndex:1}:null});
    this.current=1-this.current;
    const doRender=render&&!!this.context;
    if(doRender){
      this.lastRenderMode=s.renderMode;
      const p=encoder.beginRenderPass({label:'particle-render',colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:0,g:0,b:0,a:1},loadOp:'clear',storeOp:'store'}],...(timed?{timestampWrites:{querySet:this.query,beginningOfPassWriteIndex:2,endOfPassWriteIndex:3}}:{})});
      if(s.renderMode!=='off'){
        p.setPipeline(this.renderPipelines[s.renderMode]);p.setBindGroup(0,this.renderGroups[this.current][s.renderMode]);p.drawIndirect(this.args,32);
      }
      p.end();
    }
    if(sample){
      encoder.copyBufferToBuffer(this.meta,0,this.readback,0,128);
      if(timed){const bytes=doRender?32:16;encoder.resolveQuerySet(this.query,0,bytes/8,this.queryResolve,0);encoder.copyBufferToBuffer(this.queryResolve,0,this.readback,128,bytes);}
    }
    d.queue.submit([encoder.finish()]);const hostSubmitMs=performance.now()-begin;
    // One epoch in flight: submitted frames are NOT confused with completed work.
    await this.waitFor(d.queue.onSubmittedWorkDone(),'simulation completion');
    const completionMs=performance.now()-begin;
    this.time+=s.dt;this.stepIndex++;
    if(sample){
      await this.waitFor(this.readback.mapAsync(GPUMapMode.READ),'statistics readback');
      const range=this.readback.getMappedRange();
      const m=new Uint32Array(range,0,32);
      Object.assign(this.stats,{active:m[0],free:m[2],born:m[4],drawn:m[5],stride:m[6],retired:m[7],totalBorn:m[8],totalDead:m[9],rejected:m[10],dead:m[11]});
      if(timed){
        const q=new BigUint64Array(range,128,4);
        this.stats.computeMs=q[1]>=q[0]?Number(q[1]-q[0])/1e6:null;
        this.stats.renderMs=doRender&&q[3]>=q[2]?Number(q[3]-q[2])/1e6:null;
      }
      this.readback.unmap();if(timed)this.stats.gpuTimingAt=performance.now();
    }
    Object.assign(this.stats,{cpuTaskSumMs:0,workers:0,mainThreadMs:hostSubmitMs,gpuComputeMs:this.stats.computeMs,gpuRenderMs:this.stats.renderMs,gpuTimingScope:'GPU simulation passes and particle rendering',completionMs:performance.now()-begin,time:this.time,cores:s.demo===2?s.cores:null,epoch:this.stepIndex,bytes:bytesForGPU(this.capacity,s.gridW,s.gridH)});
    return this.stats;
  }
  async redraw(settings=null){
    if(settings&&this.device)this.device.queue.writeBuffer(this.params,224,new Float32Array([settings.galaxyZoom,settings.galaxySpin,settings.galaxyWrap?1:0,0]));
    if(!this.context||!this.device||!this.lastRenderMode)return;
    const d=this.device,e=d.createCommandEncoder({label:'redraw-after-resize'});
    const p=e.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:0,g:0,b:0,a:1},loadOp:'clear',storeOp:'store'}]});
    if(this.lastRenderMode!=='off'){
      p.setPipeline(this.renderPipelines[this.lastRenderMode]);p.setBindGroup(0,this.renderGroups[this.current][this.lastRenderMode]);p.drawIndirect(this.args,32);
    }
    p.end();d.queue.submit([e.finish()]);await this.waitFor(d.queue.onSubmittedWorkDone(),'redraw completion');
  }
  async snapshot(){
    if(this.capacity>200000)throw Error('Debug snapshot capped at 200,000 slots to avoid a large CPU readback.');
    const d=this.device,n=this.capacity;
    const b=d.createBuffer({size:128+n*32,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const e=d.createCommandEncoder();e.copyBufferToBuffer(this.meta,0,b,0,128);
    e.copyBufferToBuffer(this.states[this.current],0,b,128,16*n);
    e.copyBufferToBuffer(this.ids[this.current],0,b,128+16*n,4*n);
    e.copyBufferToBuffer(this.slots,0,b,128+20*n,12*n);
    d.queue.submit([e.finish()]);
    try{
      await this.waitFor(b.mapAsync(GPUMapMode.READ),'snapshot readback');
      const a=b.getMappedRange();return {meta:new Uint32Array(a.slice(0,128)),state:new Float32Array(a.slice(128,128+16*n)),ids:new Uint32Array(a.slice(128+16*n,128+20*n)),slots:new Uint32Array(a.slice(128+20*n))};
    }finally{try{b.unmap();}finally{b.destroy();}}
  }
  async destroy(){
    this.destroyed=true;
    if(this.device){
      // Destroying the device cancels its pending work. Waiting for the same
      // stalled queue here would prevent the owner from falling back to CPU.
      for(const b of this.buffers){try{b.destroy();}catch{}}
      try{this.readback?.destroy();this.query?.destroy();this.queryResolve?.destroy();}catch{}
      try{this.context?.unconfigure();}catch{}
      this.radialTexture?.destroy();this.device.destroy();this.device=null;
    }
  }
}
