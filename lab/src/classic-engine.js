import {CPUEngine,resolveWorkers} from './cpu-engine.js';
import {CPUPool} from './cpu-pool.js';
import {DEFAULTS,random32,pointSegment,seedBrush} from './common.js';
import {classicStep,classicGrid,CLASSIC_GLSL,CLASSIC_WGSL} from './classic-kernel.js';
import {boundedGPU} from './gpu-engine.js';

// Global snapshots preserve cross-worker / cross-device interactions. Lifecycle
// and grid build are CPU-owned; GPU arithmetic is accelerated, NOT GPU-resident.
// This deliberately differs from the resident waterfall/plate/galaxy engine.
export function bytesForClassic(capacity,demo,kind,workers=0,gpuKind='webgl'){
 // Swarm workers share cell summaries by value, while each particle row has
 // one transferred owner. This allowance covers tracked arrays/staging at a
 // full population; it is not browser, driver, or transient GC memory.
 const radius=Math.max(.6,Math.min(3,Math.sqrt(1440000/Math.max(1,capacity))*.23));
 const cell=demo===3?32:radius*2.05,cells=Math.ceil(1600/cell)*Math.ceil(900/cell);
 if(kind==='cpu')return demo===3?capacity*128+64*cells*(workers+1):
  capacity*(96+24*workers)+4*cells*(workers+2)+8192*(workers+1);
 // GPU assist keeps both output and CPU readback, unlike a resident engine.
 // WGSL output rows occupy 32 bytes; GLSL rows occupy 24. Collision owners
 // additionally clone the complete 24-byte particle/ID/link snapshot each.
 const webgpu=kind==='gpu'||kind==='hybrid'&&gpuKind==='gpu';
 return capacity*((webgpu?192:144)+(demo===4?24*workers:0))+
  (demo===3?cells*(128+64*workers):4*cells*(workers+3))+1048576;
}
class ClassicWorker {
 constructor(){this.serial=0;this.pending=new Map();this.closed=false;this.url=URL.createObjectURL(new Blob([`${classicStep.toString()};onmessage=e=>{const begin=performance.now();try{const job=e.data.job,r=classicStep(job),recycle=job.localSwarm?{data:job.data.buffer,ids:job.ids.buffer}:null;postMessage({id:e.data.id,...r,recycle,ms:performance.now()-begin},[r.out.buffer,...(recycle?[recycle.data,recycle.ids]:[])]);}catch(x){postMessage({id:e.data.id,error:String(x)});}};`],{type:'text/javascript'}));this.worker=new Worker(this.url);
 this.worker.onmessage=({data:r})=>{const p=this.pending.get(r.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(r.id);if(r.out)this.reuse=r.out.buffer;if(r.recycle)this.swarmReuse=r.recycle;r.error?p.reject(Error(r.error)):p.resolve(r);};
 this.worker.onerror=e=>this.close(e.message||'Neighborhood worker failed');}
 run(job){return new Promise((resolve,reject)=>{
  if(this.closed){reject(Error('Worker closed'));return;}
  const id=++this.serial,timer=setTimeout(()=>this.close('Neighborhood worker timeout'),20000);this.pending.set(id,{resolve,reject,timer});
  const reuse=this.reuse;this.reuse=null;const transfer=reuse?[reuse]:[];
  try{
   if(job.mode===3){
    // Swarm forces read global cell aggregates, but no other particle row.
    // Transfer only this owner's rows: cloning a subarray alone would still
    // clone the entire underlying capacity-sized ArrayBuffer per worker.
    const count=job.end-job.start,buffers=this.swarmReuse||{};this.swarmReuse=null;
    const data=buffers.data?.byteLength>=count*16?new Float32Array(buffers.data,0,count*4):new Float32Array(count*4);
    const ids=buffers.ids?.byteLength>=count*4?new Uint32Array(buffers.ids,0,count):new Uint32Array(count);
    data.set(job.data.subarray(job.start*4,job.end*4));ids.set(job.ids.subarray(job.start,job.end));
    job={...job,data,ids,head:null,next:null,start:0,end:count,localSwarm:true};transfer.push(data.buffer,ids.buffer);
   }
   this.worker.postMessage({id,job:{...job,reuse}},transfer);
  }catch(error){clearTimeout(timer);this.pending.delete(id);reject(error);}
 });}
 close(message){if(this.closed)return;this.closed=true;this.worker.terminate();URL.revokeObjectURL(this.url);for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error(message));}this.pending.clear();this.reuse=null;this.swarmReuse=null;}
 destroy(){this.close('Worker closed');}
}
class GLClassic {
 constructor(){this.canvas=document.createElement('canvas');const gl=this.gl=this.canvas.getContext('webgl2',{antialias:false});if(!gl)throw Error('WebGL2 is unavailable');
 const compile=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;};
 this.program=gl.createProgram();const vs=compile(gl.VERTEX_SHADER,CLASSIC_GLSL),fs=compile(gl.FRAGMENT_SHADER,'#version 300 es\nprecision highp float;out vec4 color;void main(){color=vec4(0); }');gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.transformFeedbackVaryings(this.program,['updated','work'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(this.program);gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
 this.buffer=gl.createBuffer();this.tf=gl.createTransformFeedback();this.vao=gl.createVertexArray();this.textures=[];this.textureCache=new Map();this.uniforms={};for(const k of ['particles','ag0','ag1','heads','links','identity','grid','sim','pointer','beginIndex','limitChecks'])this.uniforms[k]=gl.getUniformLocation(this.program,k);}
 texture(name,values,channels,int=false,unsigned=false){
 const gl=this.gl,width=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE)),length=values.length/channels,height=Math.max(1,Math.ceil(length/width));
 if(height>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('Neighborhood snapshot exceeds the GPU texture dimensions.');
 let item=this.textureCache.get(name);if(!item){item={texture:gl.createTexture(),unit:this.textures.length,height:0};this.textures.push(item.texture);this.textureCache.set(name,item);}
 gl.activeTexture(gl.TEXTURE0+item.unit);gl.bindTexture(gl.TEXTURE_2D,item.texture);
 const format=int?gl.RED_INTEGER:gl.RGBA,type=int?(unsigned?gl.UNSIGNED_INT:gl.INT):gl.FLOAT,internal=int?(unsigned?gl.R32UI:gl.R32I):gl.RGBA32F;
 if(item.height!==height){gl.texImage2D(gl.TEXTURE_2D,0,internal,width,height,0,format,type,null);item.height=height;gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);}
 const rows=Math.floor(length/width),tail=length%width;
 if(rows)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,rows,format,type,values.subarray(0,rows*width*channels));
 if(tail)gl.texSubImage2D(gl.TEXTURE_2D,0,0,rows,tail,1,format,type,values.subarray(rows*width*channels));
 gl.uniform1i(this.uniforms[name],item.unit);
 }
 async run(job){const gl=this.gl,begin=performance.now(),count=job.end-job.start;if(!count)return {out:new Float32Array(0),ms:0};gl.useProgram(this.program);

 this.texture('particles',job.data,4);this.texture('heads',job.head,1,true);this.texture('links',job.next,1,true);this.texture('identity',job.ids,1,true,true);
 const n=job.aggregate.length/8;if(!this.agA||this.agA.length!==n*4){this.agA=new Float32Array(n*4);this.agB=new Float32Array(n*4);}const a=this.agA,b=this.agB;
 for(let i=0;i<n;i++){const q=i*8,k=i*4;a[k]=job.aggregate[q];a[k+1]=job.aggregate[q+1];a[k+2]=job.aggregate[q+2];a[k+3]=job.aggregate[q+3];b[k]=job.aggregate[q+4];}
 this.texture('ag0',a,4);this.texture('ag1',b,4);
 gl.uniform4f(this.uniforms.grid,job.cols,job.rows,job.cell,job.radius);gl.uniform4f(this.uniforms.sim,job.mode,job.dt,job.time,0);gl.uniform4f(this.uniforms.pointer,job.mouse.x,job.mouse.y,job.mouse.force,job.mouse.range);gl.uniform1i(this.uniforms.beginIndex,job.start);gl.uniform1i(this.uniforms.limitChecks,job.budget);
 gl.bindVertexArray(this.vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.tf);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);if((this.outputBytes||0)<count*24){gl.bufferData(gl.ARRAY_BUFFER,count*24,gl.DYNAMIC_READ);this.outputBytes=count*24;}gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,this.buffer);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.enable(gl.RASTERIZER_DISCARD);gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,count);gl.endTransformFeedback();gl.disable(gl.RASTERIZER_DISCARD);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);
 const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();try{await new Promise((resolve,reject)=>{const check=()=>{const q=gl.clientWaitSync(fence,0,0);if(q===gl.WAIT_FAILED||gl.isContextLost())return reject(Error('Neighborhood GPU fence failed'));if(q!==gl.TIMEOUT_EXPIRED)return resolve();if(performance.now()-begin>15000)return reject(Error('Neighborhood GPU timeout'));setTimeout(check,0);};check();});}finally{gl.deleteSync(fence);}
 if(!this.output||this.output.length<count*6)this.output=new Float32Array(count*6);const out=this.output.subarray(0,count*6);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.getBufferSubData(gl.ARRAY_BUFFER,0,out);if(gl.getError()!==gl.NO_ERROR)throw Error('Neighborhood WebGL validation failed');return {out,ms:performance.now()-begin};}
 destroy(){const g=this.gl;for(const t of this.textures)g.deleteTexture(t);g.deleteBuffer(this.buffer);g.deleteProgram(this.program);g.deleteTransformFeedback(this.tf);g.deleteVertexArray(this.vao);g.getExtension('WEBGL_lose_context')?.loseContext();}
}
class WGClassic {
 constructor(){this.destroyed=false;this.operationTimeoutMs=15000;this.buffers=new Set();this.failure=null;}
 get maxCapacity(){const l=this.device?.limits||this.adapter?.limits;return l?Math.min(10000000,Math.floor(l.maxStorageBufferBindingSize/32),Math.floor(l.maxBufferSize/32),l.maxComputeWorkgroupsPerDimension*128):0;}
 async waitFor(pending,phase,onLate=null){
  const value=await boundedGPU(pending,'neighborhood '+phase,this.operationTimeoutMs,onLate);
  if(this.destroyed){try{onLate?.(value);}catch{}throw Error('Neighborhood GPU was closed.');}
  if(this.failure)throw Error(this.failure);return value;
 }
 async setup(){
  if(this.destroyed)throw Error('Neighborhood GPU was closed.');
  this.adapter=await this.waitFor(navigator.gpu.requestAdapter({powerPreference:'high-performance'}),'adapter discovery');
  if(!this.adapter)throw Error('No WebGPU adapter');const limits=this.adapter.limits;
  this.device=await this.waitFor(this.adapter.requestDevice({requiredLimits:{maxStorageBufferBindingSize:limits.maxStorageBufferBindingSize,
   maxBufferSize:limits.maxBufferSize,maxComputeWorkgroupsPerDimension:limits.maxComputeWorkgroupsPerDimension}}),'device request',device=>device.destroy());
  const d=this.device;
  d.addEventListener('uncapturederror',e=>{e.preventDefault?.();if(!this.destroyed)this.failure=e.error?.message||'Neighborhood GPU validation failed';});
  d.lost.then(info=>{if(!this.destroyed)this.failure='Neighborhood GPU device lost: '+info.message;});
  const module=d.createShaderModule({code:CLASSIC_WGSL}),info=await this.waitFor(module.getCompilationInfo(),'shader compilation');
  const errors=info.messages.filter(m=>m.type==='error');if(errors.length)throw Error(errors.map(m=>m.message).join('\n'));
  this.pipeline=await this.waitFor(d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}}),'pipeline creation');
 }
 async run(job){const start=performance.now();const d=this.device,n=job.end-job.start;
 if(this.destroyed||!d)throw Error('Neighborhood GPU is not available.');if(this.failure)throw Error(this.failure);
 if(n<0||!Number.isInteger(n))throw Error('Invalid neighborhood output range.');
 if(!n)return {out:new Float32Array(0),ms:0};const buffers=[];
 const inputsData=[job.data,job.head,job.next,job.aggregate,job.ids];
 const bindingLimit=Math.min(d.limits.maxStorageBufferBindingSize,d.limits.maxBufferSize);
 if(n>this.maxCapacity||inputsData.some(x=>Math.max(16,x.byteLength)>bindingLimit))throw Error('Neighborhood snapshot exceeds the WebGPU binding, buffer, or dispatch limit. Reduce the population ceiling.');
 const make=(size,usage,data)=>{const b=d.createBuffer({size:Math.max(16,Math.ceil(size/16)*16),usage});buffers.push(b);this.buffers.add(b);if(data)d.queue.writeBuffer(b,0,data);return b;};
 try{
 const S=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST;
 const inputs=inputsData.map(x=>make(x.byteLength,S,x));const output=make(n*32,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),read=make(n*32,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST);
 const bytes=new ArrayBuffer(64);new Float32Array(bytes).set([job.cols,job.rows,job.cell,job.radius,job.mode,job.dt,job.time,0,job.mouse.x,job.mouse.y,job.mouse.force,job.mouse.range]);new Uint32Array(bytes).set([job.start,n,job.budget,0],12);
 const uniform=make(64,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,bytes),all=[...inputs,output,uniform];const bind=d.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:all.map((buffer,binding)=>({binding,resource:{buffer}}))});const cmd=d.createCommandEncoder(),pass=cmd.beginComputePass();pass.setPipeline(this.pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(Math.ceil(n/128));pass.end();cmd.copyBufferToBuffer(output,0,read,0,n*32);d.queue.submit([cmd.finish()]);await this.waitFor(read.mapAsync(GPUMapMode.READ),'readback');
 const view=new Float32Array(read.getMappedRange()),out=new Float32Array(n*6);
 for(let i=0;i<n;i++){const a=i*8,o=i*6;out[o]=view[a];out[o+1]=view[a+1];out[o+2]=view[a+2];out[o+3]=view[a+3];out[o+4]=view[a+4];out[o+5]=view[a+5];}
 read.unmap();return {out,ms:performance.now()-start};
 }finally{for(const b of buffers){b.destroy();this.buffers.delete(b);}}}
 destroy(){if(this.destroyed)return;this.destroyed=true;for(const b of this.buffers)b.destroy();this.buffers.clear();this.device?.destroy();}
}
export class ClassicEngine extends CPUEngine {
 constructor(canvas,kind,probe,onError){super(canvas,onError);this.kind=kind;this.probe=probe;this.workers=[];this.classic=true;this.time=0;}
 get maxCapacity(){return Math.min(10000000,this.computeGPU?.maxCapacity||10000000);}
 async initialize(capacity,s,shapes,budget=256){
 if(!Number.isInteger(capacity)||capacity<1||capacity>10000000)throw Error('Global-neighborhood capacity must be between 1 and 10 million slots; the memory budget applies separately.');
 for(const w of this.workers)w.destroy();this.workers=[];this.computeGPU?.destroy();this.computeGPU=null;
 this.capacity=capacity;this.workerCount=this.kind==='cpu'||this.kind==='hybrid'?resolveWorkers(s,capacity):0;
 const gpuKind=this.kind==='gpu'||this.kind==='hybrid'&&(s.hybridGPU==='gpu'||(!s.hybridGPU&&this.probe?.available&&!this.probe.fallback))?'gpu':'webgl';
 const estimate=bytesForClassic(capacity,s.demo,this.kind,this.workerCount,gpuKind);
 if(estimate>budget*1048576)throw Error('Neighborhood snapshots exceed the buffer budget; reduce capacity / workers.');this.estimate=estimate;
 if(this.kind!=='cpu'){if(gpuKind==='gpu'){this.computeGPU=new WGClassic();await this.computeGPU.setup();this.gpuKind='gpu';}else{this.computeGPU=new GLClassic();this.gpuKind='webgl';}}
 if(capacity>this.maxCapacity)throw Error(`Neighborhood WebGPU supports at most ${this.maxCapacity.toLocaleString()} slots on this device (32-byte output rows and dispatch limits).`);
 this.pool=new CPUPool(capacity,{...DEFAULTS,fill:0,demo:1},[]);this.time=0;this.selected=null;this.churn=0;
 for(let i=0;i<this.workerCount;i++)this.workers.push(new ClassicWorker());
 const n=Math.floor(capacity*(s.fill??.72));for(let i=0;i<n;i++)this.spawn(s);this.stats={active:n,free:capacity-n,bytes:estimate,time:0};return this.stats;
 }
 spawn(s){
 const p=this.pool;if(!p.freeCount)return false;
 const id=p.free[--p.freeCount],d=p.n++,gen=p.generation[id],i=d*4;p.ids[d]=id;p.sparse[id]=d;
 if(s.paint?.enabled){seedBrush(id,gen,s,p.tmp);p.state.set(p.tmp,i);return true;}
 const r=random32(id+Math.imul(gen,977)),a=random32(id+919+gen)*Math.PI*2;
 if(s.demo===3){const rad=Math.sqrt(.06+.94*r),theta=id%3*Math.PI*2/3+rad*4.6+(random32(id+8)-.5)*.6;
   p.state[i]=800+Math.cos(theta)*rad*650;p.state[i+1]=450+Math.sin(theta)*rad*360;p.state[i+2]=-Math.sin(theta)*65;p.state[i+3]=Math.cos(theta)*65;
 }else{p.state[i]=5+random32(id+937+gen)*1590;p.state[i+1]=5+r*890;p.state[i+2]=Math.cos(a)*55;p.state[i+3]=Math.sin(a)*55;}
 return true;
 }
 async step(s,shapes,{render=true,sample=false}={}){
 const begin=performance.now(),p=this.pool;let dead=0,born=0;
 const requested=Math.max(0,Math.min(this.capacity,Math.floor(s.populationTarget??s.liveLimit??this.capacity)));
 while(p.n>requested){p.eraseDense(p.n-1);dead++;}
 if(s.eraser?.enabled)for(let d=0;d<p.n;){if(Math.hypot(p.state[d*4]-s.eraser.x,p.state[d*4+1]-s.eraser.y)<s.eraser.r){p.eraseDense(d);dead++;}else d++;}
 this.churn+=(s.turnover||0)*p.n*s.dt;const churn=Math.min(p.n,Math.floor(this.churn));this.churn-=churn;for(let i=0;i<churn;i++){p.eraseDense(Math.floor(random32(i+this.time*4096)*p.n));this.spawn(s);dead++;born++;}
 const refill=s.topUp===true||(s.topUp==null&&Number.isFinite(s.populationTarget));
 const wanted=refill?requested-p.n:Math.max(0,s.spawnCount||0),newCount=Math.max(0,Math.min(p.freeCount,requested-p.n,wanted));
 for(let j=0;j<newCount;j++){this.spawn(s);born++;}
 let n=p.n;const radius=Math.max(.6,Math.min(3,Math.sqrt(1440000/Math.max(n,1))*.23));
 const data=p.state.subarray(0,n*4),ids=p.ids.subarray(0,n),grid=classicGrid(data,n,s.demo,radius,this.grid);this.grid=grid;
 const base={data,ids,...grid,mode:s.demo,radius,dt:s.dt,time:this.time,mouse:s.mouse,budget:s.neighborBudget||256};
 const cpuEnd=this.kind==='cpu'?n:this.kind==='hybrid'?Math.floor(n*(s.hybridShare||.15)):0;
 const tasks=this.workers.map((w,i)=>{const start=Math.floor(cpuEnd*i/this.workerCount),end=Math.floor(cpuEnd*(i+1)/this.workerCount);return w.run({...base,start,end}).then(r=>({...r,start,cpu:true}));});
 if(this.computeGPU)tasks.push(this.computeGPU.run({...base,start:cpuEnd,end:n}).then(r=>({...r,start:cpuEnd,cpu:false})));
 const prepareMs=performance.now()-begin;const replies=await Promise.all(tasks);const joinStart=performance.now();let checks=0,clipped=0;
 if(s.eraser?.enabled&&(!this.killed||this.killed.length<n))this.killed=new Uint8Array(n);
 for(const reply of replies){const a=reply.out;for(let j=0,o=0;j<a.length/6;j++,o+=6){const d=reply.start+j,k=d*4;
  if(s.eraser?.enabled)this.killed[d]=pointSegment(s.eraser.x,s.eraser.y,p.state[k],p.state[k+1],a[o],a[o+1])<s.eraser.r?1:0;
  p.state[k]=a[o];p.state[k+1]=a[o+1];p.state[k+2]=a[o+2];p.state[k+3]=a[o+3];checks+=a[o+4];clipped+=a[o+5];}}
 if(s.eraser?.enabled)for(let d=n-1;d>=0;d--)if(this.killed[d]){p.eraseDense(d);dead++;}n=p.n;
 this.time+=s.dt;
 const stride=Math.max(1,Math.ceil(n/s.drawLimit)),drawn=render&&s.renderMode!=='off'?Math.ceil(n/stride):0;
 if(stride!==1&&(!this.drawScratch||this.drawScratch.length<drawn*4))this.drawScratch=new Float32Array(drawn*4);
 if(!this.tagScratch||this.tagScratch.length<drawn)this.tagScratch=new Float32Array(drawn);
 const out=stride===1?p.state.subarray(0,drawn*4):this.drawScratch.subarray(0,drawn*4),tags=this.tagScratch.subarray(0,drawn);
 for(let j=0;j<drawn;j++){const a=j*stride*4,o=j*4;if(stride!==1){out[o]=p.state[a];out[o+1]=p.state[a+1];out[o+2]=p.state[a+2];out[o+3]=p.state[a+3];}tags[j]=(p.ids[j*stride]%3)/2;}
 let mainThreadMs=0;
 if(render){this.lastFrame=out;this.lastTags=tags;this.lastRenderSettings=s;this.draw(out,drawn,s,tags,sample);mainThreadMs=prepareMs+performance.now()-joinStart;await this.waitRender();}
 else mainThreadMs=prepareMs+performance.now()-joinStart;this.pollRenderTimers();
 const cpuMs=Math.max(0,...replies.filter(r=>r.cpu).map(r=>r.ms)),gpuMs=replies.find(r=>!r.cpu)?.ms||0;
 this.stats={cpuTaskSumMs:replies.filter(r=>r.cpu).reduce((n,r)=>n+r.ms,0),mainThreadMs,workerTimings:replies.filter(r=>r.cpu).map((r,i)=>({worker:i,taskMs:r.ms,computeMs:r.ms})),gpuComputeMs:null,gpuRenderMs:this.lastGpuRenderMs,gpuTimingAt:this.gpuTimingAt,gpuTimerDisjoint:this.gpuTimerDisjoint,gpuTimingScope:'rendering only; GPU physics uses round-trip time below',gpuRoundTripMs:this.computeGPU?gpuMs:null,active:n,free:p.freeCount,retired:p.retired,born,dead,drawn,stride,time:this.time,bytes:this.estimate,computeMs:Math.max(cpuMs,gpuMs),cpuMs,gpuMs,workers:this.workerCount,cpuActive:cpuEnd,gpuActive:n-cpuEnd,checks,clipped,visited:n,completionMs:performance.now()-begin};return this.stats;
 }
 followAt(x,y){const p=this.pool;let d=-1,best=Infinity;for(let i=0;i<p.n;i++){const dist=(p.state[i*4]-x)**2+(p.state[i*4+1]-y)**2;if(dist<best){best=dist;d=i;}}return this.selected=d<0?null:{id:p.ids[d],generation:p.generation[p.ids[d]]};}
 follow(){const h=this.selected,p=this.pool;if(!h)return null;const live=p.contains(h),d=live?p.sparse[h.id]:-1;return {...h,live,d,x:live?p.state[d*4]:0,y:live?p.state[d*4+1]:0};}
 async destroy(){for(const w of this.workers)w.destroy();this.workers=[];this.computeGPU?.destroy();await super.destroy();}
}
export {GLClassic,WGClassic};
