import {W,H,bytesForCPU} from './common.js';
// Each worker owns a disjoint packed pool. Handles are (shard, id, generation).
// No SharedArrayBuffer, no shared-memory mutex, no isolation headers required.
export function resolveWorkers(s,capacity){
  const reported=Math.max(1,globalThis.navigator?.hardwareConcurrency||2);
  const desired=s.cpuWorkers===0?reported:Math.max(1,s.cpuWorkers||1);
  return Math.max(1,Math.min(32,reported,desired,Math.max(1,Math.floor(capacity/256))));
}
export class CPUWorkerClient {
  constructor(onError=()=>{}){
    this.pending=new Map();this.serial=0;this.reuse=null;
    this.worker=new Worker(new URL('./cpu-worker.js',import.meta.url),{type:'module'});
    this.worker.onmessage=({data:m})=>{const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);clearTimeout(p.timer);m.ok?p.resolve(m):p.reject(Error(m.error));};
    this.worker.onerror=e=>{const msg=e.message||'CPU worker failed.';this.rejectAll(msg);onError(msg);};
  }
  request(m,transfer=[]){return new Promise((resolve,reject)=>{const id=++this.serial,timer=setTimeout(()=>{this.pending.delete(id);reject(Error('CPU workload timed out. Reduce capacity or worker count.'));},30000);this.pending.set(id,{resolve,reject,timer});this.worker.postMessage({...m,id},transfer);});}
  rejectAll(message){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error(message));}this.pending.clear();}
  destroy(){this.worker.terminate();if(this.workerURL)URL.revokeObjectURL(this.workerURL);this.rejectAll('Worker terminated');}
}
export class CPUEngine {
  constructor(canvas,onError=()=>{}){this.canvas=canvas;this.onError=onError;this.clients=[];this.destroyed=false;this.setupRenderer();}
  get maxCapacity(){return 10000000;}
  setupRenderer(){
    this.gl=this.canvas.getContext('webgl2',{alpha:!!this.canvas.dataset.transparent,antialias:false,depth:false,powerPreference:'high-performance'});
    if(!this.gl){this.ctx=this.canvas.getContext('2d');if(!this.ctx)throw Error('No canvas renderer available');return;}
    const gl=this.gl;this.renderQueryExt=gl.getExtension('EXT_disjoint_timer_query_webgl2');this.renderQueries=[];this.lastGpuRenderMs=null;this.gpuTimingAt=null;
    const vertex=`#version 300 es
    precision highp float;in vec4 particle;in float origin;uniform vec2 sceneView;uniform int wrapView;uniform vec2 world;uniform float size;uniform float opacity;out vec4 color;
    void main(){vec2 xy=particle.xy;if(sceneView.x==2.){xy=(xy-vec2(800,450))*sceneView.y+vec2(800,450);if(wrapView!=0)xy=mod(mod(xy,vec2(1600,900))+vec2(1600,900),vec2(1600,900));}vec2 p=xy/world;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0,1);gl_PointSize=size;
    float t=clamp(length(particle.zw)/850.,0.,1.);vec3 rgb=mix(vec3(.72),vec3(1.),t);
    if(sceneView.x==1.)rgb=vec3(1.);if(sceneView.x==2.)rgb=origin<.5?vec3(1.):vec3(.72);if(sceneView.x>=3.)rgb=origin<.25?vec3(1.):origin<.75?vec3(.8):vec3(.6);
    color=vec4(rgb*opacity,opacity);}`;
    const fragment=`#version 300 es
    precision highp float;in vec4 color;out vec4 frag;void main(){vec2 uv=gl_PointCoord*2.-1.;float r=dot(uv,uv);if(r>1.)discard;frag=vec4(color.rgb*(1.-r*.65),color.a);}`;
    const make=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;};
    this.program=gl.createProgram();gl.attachShader(this.program,make(gl.VERTEX_SHADER,vertex));gl.attachShader(this.program,make(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(this.program);
    if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
    gl.useProgram(this.program);this.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    const loc=gl.getAttribLocation(this.program,'particle');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,16,0);
    this.tagBuffer=gl.createBuffer();this.tagLoc=gl.getAttribLocation(this.program,'origin');this.viewLoc=gl.getUniformLocation(this.program,'sceneView');
    this.sizeLoc=gl.getUniformLocation(this.program,'size');this.opacityLoc=gl.getUniformLocation(this.program,'opacity');
    gl.uniform2f(gl.getUniformLocation(this.program,'world'),W,H);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.clearColor(0,0,0,this.canvas.dataset.transparent?0:1);
  }
  request(m,transfer=[]){return this.clients[0].request(m,transfer);}
  partition(s,i){
    const end=this.offsets[i]+this.sizes[i],split=n=>Math.floor(n*end/this.capacity)-Math.floor(n*this.offsets[i]/this.capacity);
    return {...s,seed:(s.seed+Math.imul(i,104729))>>>0,
      spawnCount:split(s.spawnCount||0),drawLimit:Math.max(1,split(Math.min(s.drawLimit,this.capacity))),
      populationTarget:Number.isFinite(s.populationTarget)?split(s.populationTarget):null,
      liveLimit:split(Math.min(s.liveLimit??this.capacity,this.capacity))};
  }
  async initialize(capacity,s,shapes,budgetMiB=512){
    const count=resolveWorkers(s,capacity);
    if(capacity<1||capacity>this.maxCapacity)throw Error('CPU capacity must be between 1 and 10 million.');
    const bytes=bytesForCPU(capacity,s.drawLimit,s.gridW,s.gridH)+4*s.gridW*s.gridH*(count-1);
    if(bytes>budgetMiB*1048576)throw Error('CPU pool and staging buffers exceed the allocation budget.');
    if(s.fluid&&!s.demo&&count>1)throw Error('Cell-pressure needs a global field; use one CPU worker or WebGPU. Multiworker and hybrid currently use ballistic water.');
    for(const c of this.clients)c.destroy();this.clients=[];this.capacity=capacity;this.workerCount=count;this.sizes=[];this.offsets=[];let offset=0;
    for(let i=0;i<count;i++){const n=Math.floor(capacity/count)+(i<capacity%count?1:0);this.sizes.push(n);this.offsets.push(offset);offset+=n;this.clients.push(new CPUWorkerClient(this.onError));}
    const replies=await Promise.all(this.clients.map((c,i)=>c.request({type:'init',capacity:this.sizes[i],settings:this.partition(s,i),shapes})));
    this.stats={active:replies.reduce((a,r)=>a+r.stats.active,0),free:replies.reduce((a,r)=>a+r.stats.free,0),retired:0,drawn:0,born:0,dead:0,computeMs:0,time:0,bytes,workers:count};
    this.lastFrame=null;return this.stats;
  }
  draw(data,count,s,tags=null,measure=false){
    if(this.gl){
      const gl=this.gl;let timer=null;if(measure&&this.renderQueryExt&&this.renderQueries.length<4){timer=gl.createQuery();gl.beginQuery(this.renderQueryExt.TIME_ELAPSED_EXT,timer);}
      gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);
      if(count&&s.renderMode!=='off'){
        gl.useProgram(this.program);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
        gl.uniform2f(this.viewLoc,s.demo||0,s.galaxyZoom||1);gl.uniform1i(gl.getUniformLocation(this.program,'wrapView'),s.galaxyWrap?1:0);
        if(s.demo>=2&&tags){gl.bindBuffer(gl.ARRAY_BUFFER,this.tagBuffer);gl.bufferData(gl.ARRAY_BUFFER,tags,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(this.tagLoc);gl.vertexAttribPointer(this.tagLoc,1,gl.FLOAT,false,4,0);}else{gl.disableVertexAttribArray(this.tagLoc);gl.vertexAttrib1f(this.tagLoc,0);}
        gl.uniform1f(this.sizeLoc,s.renderMode==='points'?1:s.pointSize*2*this.canvas.width/W);gl.uniform1f(this.opacityLoc,s.opacity);
        gl.drawArrays(gl.POINTS,0,count);
      }
      if(timer){gl.endQuery(this.renderQueryExt.TIME_ELAPSED_EXT);this.renderQueries.push(timer);}
      gl.flush();
    }else{
      const c=this.ctx;if(this.canvas.dataset.transparent)c.clearRect(0,0,this.canvas.width,this.canvas.height);else{c.fillStyle='#000000';c.fillRect(0,0,this.canvas.width,this.canvas.height);}c.fillStyle='#ffffff';c.globalAlpha=s.opacity;
      // Canvas2D fallback never silently labels undrawn samples as rendered.
      for(let i=0;i<count;i++){
        let x=data[i*4],y=data[i*4+1];if(s.demo===2){x=(x-800)*s.galaxyZoom+800;y=(y-450)*s.galaxyZoom+450;if(s.galaxyWrap){x=((x%1600)+1600)%1600;y=((y%900)+900)%900;}c.fillStyle=tags?.[i]?'#b8b8b8':'#ffffff';}
        c.fillRect(x*this.canvas.width/W,y*this.canvas.height/H,1,1);
      }
      c.globalAlpha=1;
    }
  }
  async waitRender(){
    if(!this.gl)return;
    const gl=this.gl,sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0),begin=performance.now();gl.flush();
    if(!sync)throw Error('Cannot create a rendering completion fence.');
    try{await new Promise((resolve,reject)=>{const check=()=>{const s=gl.clientWaitSync(sync,0,0);if(this.destroyed||gl.isContextLost()||s===gl.WAIT_FAILED)reject(Error('WebGL fence failed or context lost'));else if(s===gl.TIMEOUT_EXPIRED){if(performance.now()-begin>15000)reject(Error('Rendering timed out; lower the draw limit.'));else setTimeout(check,0);}else resolve();};check();});}finally{gl.deleteSync(sync);}
  }
  pollRenderTimers(){
    if(!this.renderQueryExt)return;const gl=this.gl,disjoint=gl.getParameter(this.renderQueryExt.GPU_DISJOINT_EXT);this.gpuTimerDisjoint=!!disjoint;
    if(disjoint){this.lastGpuRenderMs=null;this.gpuTimingAt=null;}
    this.renderQueries=this.renderQueries.filter(q=>{if(disjoint||gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)){if(!disjoint){this.lastGpuRenderMs=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;this.gpuTimingAt=performance.now();}gl.deleteQuery(q);return false;}return true;});
  }
  async step(s,shapes,{sample=false,render=true,births=null}={}){
    const begin=performance.now();
    const tasks=this.clients.map((c,i)=>{
      const settings=this.partition(render?s:{...s,renderMode:'off'},i),reuse=c.reuse;c.reuse=null;
      return c.request({type:'step',settings,shapes,births:births===null?null:Math.floor(births*(this.offsets[i]+this.sizes[i])/this.capacity)-Math.floor(births*this.offsets[i]/this.capacity),reuse},reuse?[reuse]:[]);
    });
    const submitMs=performance.now()-begin;const replies=await Promise.all(tasks);const joinStart=performance.now();
    const count=replies.reduce((a,r)=>a+r.count,0);
    if(!this.combined||this.combined.length<count*4)this.combined=new Float32Array(count*4);
    if(s.demo===2&&(!this.tags||this.tags.length<count))this.tags=new Float32Array(count);
    let offset=0;
    replies.forEach((r,i)=>{if(render){this.combined.set(new Float32Array(r.buffer,0,r.count*4),offset*4);if(s.demo===2&&r.tags)this.tags.set(new Float32Array(r.tags),offset);}offset+=r.count;this.clients[i].reuse=r.buffer;});
    let mainThreadMs=0;
    if(render){this.lastFrame=this.combined.subarray(0,count*4);this.lastTags=s.demo===2?this.tags.subarray(0,count):null;this.lastRenderSettings={...s};this.draw(this.lastFrame,count,s,this.lastTags,sample);mainThreadMs=submitMs+performance.now()-joinStart;await this.waitRender();}
    else mainThreadMs=submitMs+performance.now()-joinStart;
    this.pollRenderTimers();
    const sum=key=>replies.reduce((a,r)=>a+(r.stats[key]||0),0);
    this.stats={...replies[0].stats,active:sum('active'),free:sum('free'),retired:sum('retired'),born:sum('born'),dead:sum('dead'),drawn:count,visited:sum('visited'),rejected:sum('rejected'),
      computeMs:Math.max(...replies.map(r=>r.stats.computeMs)),workerSumMs:sum('computeMs'),cpuTaskSumMs:sum('taskMs'),mainThreadMs,workerTimings:replies.map((r,i)=>({worker:i,taskMs:r.stats.taskMs,computeMs:r.stats.computeMs,active:r.stats.active})),gpuComputeMs:null,gpuRenderMs:this.lastGpuRenderMs,gpuTimingAt:this.gpuTimingAt,gpuTimerDisjoint:this.gpuTimerDisjoint,gpuTimingScope:'particle rendering only; physics is CPU',workers:this.workerCount,completionMs:performance.now()-begin,renderMs:null,
      stride:Math.max(1,Math.ceil(sum('active')/Math.max(1,count))),bytes:bytesForCPU(this.capacity,s.drawLimit,s.gridW,s.gridH)+4*s.gridW*s.gridH*(this.workerCount-1)};
    return this.stats;
  }
  async redraw(settings=null){if(settings&&this.lastRenderSettings)this.lastRenderSettings={...this.lastRenderSettings,...settings};if(this.lastFrame&&this.lastRenderSettings){this.draw(this.lastFrame,this.stats.drawn||0,this.lastRenderSettings,this.lastTags);await this.waitRender();}}
  async destroy(){this.destroyed=true;for(const c of this.clients)c.destroy();this.clients=[];if(this.gl){this.gl.deleteBuffer(this.buffer);this.gl.deleteBuffer(this.tagBuffer);this.gl.deleteProgram(this.program);for(const q of this.renderQueries||[])this.gl.deleteQuery(q);this.gl.getExtension('WEBGL_lose_context')?.loseContext();}}
}
