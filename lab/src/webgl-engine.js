import {W,H,TYPE,sortedShapes,hasSource,ExperimentRuntime,experimentUniforms,populationPolicy} from './common.js';
import {getPlateModel} from './plate-modes.js';
import {GL_SIMULATION,GL_EMPTY_FRAGMENT,GL_RENDER_VERTEX,GL_RENDER_FRAGMENT,GL_REDUCE_FIRST,GL_REDUCE_NEXT,GL_FREE_FIRST} from './webgl-kernels.js';
export function bytesForWebGL(n){let p=Math.ceil(n/4)*4,bytes=p*48;do{p=Math.ceil(p/4);bytes+=Math.ceil(p/1024)*1024*32;}while(p>1);return bytes+24608;}
export class WebGL2Engine {
  static probe(){
    try{
      const c=document.createElement('canvas'),gl=c.getContext('webgl2',{alpha:false,antialias:false,depth:false});
      if(!gl)return {available:false,reason:'WebGL2 is not available in this browser.'};
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      const name=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
      return {available:true,name:name||'WebGL2 adapter',software:/swiftshader|llvmpipe|softpipe|software/i.test(name||'')};
    }catch(e){return {available:false,reason:String(e.message||e)};}
  }
  constructor(canvas,onError=()=>{}){
    this.canvas=canvas;this.onError=onError;this.destroyed=false;this.lost=false;this.capacity=0;this.resources=[];this.programs=[];this.queries=[];
    this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'high-performance'});
    if(!this.gl)throw Error('Unable to create a WebGL2 context.');
    this.lossHandler=e=>{e.preventDefault();this.lost=true;if(!this.destroyed)this.onError('WebGL2 context lost. The adaptive selector will try the CPU.');};
    canvas.addEventListener('webglcontextlost',this.lossHandler);
    const gl=this.gl;
    this.sim=this.program(GL_SIMULATION,GL_EMPTY_FRAGMENT,['nextParticle','nextLife']);
    this.renderProgram=this.program(GL_RENDER_VERTEX,GL_RENDER_FRAGMENT);
    this.freeFirst=this.program(GL_FREE_FIRST,GL_EMPTY_FRAGMENT,['sumOut']);
    this.reduceFirst=this.program(GL_REDUCE_FIRST,GL_EMPTY_FRAGMENT,['sumOut']);
    this.reduceNext=this.program(GL_REDUCE_NEXT,GL_EMPTY_FRAGMENT,['sumOut']);
    this.ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.tf=gl.createTransformFeedback();this.emptyVAO=gl.createVertexArray();
    // Disabled integer inputs still require an integer generic attribute value.
    gl.vertexAttribI4ui(1,1,0,0,0);
    this.simUniforms=this.uniforms(this.sim,['sim','material','mouseForce','emission','counts','objectA[0]','objectB[0]','previousCount','substeps','operation','topUp','experiment','grain','galaxy','coreA','coreB','expView','corePath[0]','surface','paint','eraser','plateMode','plateRadial','birthsRequested','rankTree','rankMeta[0]','rankLevels']);
    gl.clearColor(0,0,0,1);
    this.stats={active:0,free:0,born:0,dead:0,retired:0,drawn:0,computeMs:null,renderMs:null,time:0};
  }
  get maxCapacity(){return 20000000;} // App safety bound, not a VRAM measurement.
  uniforms(p,names){return Object.fromEntries(names.map(n=>[n,this.gl.getUniformLocation(p,n)]));}
  program(vs,fs,varyings=null){
    const gl=this.gl,shaders=[];let p=null;
    try{
      for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
        const sh=gl.createShader(type);shaders.push(sh);gl.shaderSource(sh,src);gl.compileShader(sh);
        if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error('WebGL shader: '+gl.getShaderInfoLog(sh));
      }
      p=gl.createProgram();for(const sh of shaders)gl.attachShader(p,sh);
      if(varyings)gl.transformFeedbackVaryings(p,varyings,gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('WebGL link: '+gl.getProgramInfoLog(p));
      this.programs.push(p);return p;
    }catch(e){if(p)gl.deleteProgram(p);throw e;}finally{for(const sh of shaders)gl.deleteShader(sh);}
  }
  buffer(bytes){
    const gl=this.gl,b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,bytes,gl.DYNAMIC_COPY);
    this.resources.push(['buffer',b]);return b;
  }
  vao(buffer,first=false,reduction=false){
    const gl=this.gl,v=gl.createVertexArray();gl.bindVertexArray(v);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    if(reduction){for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribIPointer(i,first?2:4,gl.UNSIGNED_INT,first?96:64,first?16+i*24:i*16);}}
    else {gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,4,gl.FLOAT,false,24,0);gl.enableVertexAttribArray(1);gl.vertexAttribIPointer(1,2,gl.UNSIGNED_INT,24,16);}
    gl.bindVertexArray(null);this.resources.push(['vao',v]);return v;
  }
  clearResources(){const gl=this.gl;gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindVertexArray(null);for(const [type,r]of this.resources){if(type==='buffer')gl.deleteBuffer(r);else if(type==='texture')gl.deleteTexture(r);else gl.deleteVertexArray(r);}this.resources=[];}
  upload(s,shapes,operation,initial){
    const gl=this.gl,u=this.simUniforms,list=sortedShapes(shapes),emitters=s.demo||s.paint?.enabled?1:list.filter(o=>o.type===TYPE.SOURCE).length;
    const a=new Float32Array(256),b=new Float32Array(256);
    list.forEach((o,i)=>{a.set([o.x1,o.y1,o.x2,o.y2],i*4);b.set([o.r,o.type,o.speed,o.phase],i*4);});
    const vacancies=Math.max(1,this.capacity-(this.stats.active||0));
    const probability=Math.min(1,(s.demo?0:s.flow)*this.capacity*s.dt/vacancies);
    gl.useProgram(this.sim);gl.uniform4f(u.sim,s.dt,this.time+s.dt,s.gravity,s.drag);
    gl.uniform4f(u.material,s.radius,s.bounce,s.wind,s.turnover);
    gl.uniform4f(u.mouseForce,s.mouse.x,s.mouse.y,s.mouse.force,s.mouse.range);
    gl.uniform4f(u.emission,s.speed,probability,initial,1);
    gl.uniform4ui(u.counts,list.length,emitters,this.stepIndex,s.seed);
    gl.uniform4fv(u['objectA[0]'],a);gl.uniform4fv(u['objectB[0]'],b);
    gl.uniform1ui(u.previousCount,this.simulatedCount);gl.uniform1i(u.substeps,Math.min(8,Math.max(1,s.substeps)));
    gl.uniform1i(u.operation,operation);gl.uniform1i(u.topUp,populationPolicy(s,this.capacity).topUp?1:0);
    const ex=experimentUniforms(s);
    for(const [k,j] of [['experiment',0],['grain',4],['galaxy',8],['coreA',12],['coreB',16],['expView',20],['surface',60],['paint',64],['eraser',68],['plateMode',72]])gl.uniform4fv(u[k],ex.subarray(j,j+4));
    gl.uniform4fv(u['corePath[0]'],ex.subarray(24,60));
    const pm=s._plate||getPlateModel(s);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.radialTexture);
    if(pm.radial&&this.radialKey!==pm.radial.key){gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1025,1,gl.RGBA,gl.FLOAT,pm.radial.data);this.radialKey=pm.radial.key;}
    gl.uniform1i(u.plateRadial,1);gl.activeTexture(gl.TEXTURE0);
    return emitters;
  }
  transform(program,vao,output,n){
    if(!n)return;
    const gl=this.gl;gl.useProgram(program);gl.bindVertexArray(vao);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.tf);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,output);
    gl.enable(gl.RASTERIZER_DISCARD);gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,n);gl.endTransformFeedback();gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindVertexArray(null);
  }
  async wait(){
    if(this.lost)throw Error('WebGL2 context lost.');
    const gl=this.gl,sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0),begin=performance.now();gl.flush();
    if(!sync)throw Error('Unable to create WebGL2 completion fence.');
    try{await new Promise((resolve,reject)=>{const poll=()=>{
      if(this.destroyed||this.lost){reject(Error('WebGL2 context unavailable.'));return;}
      const result=gl.clientWaitSync(sync,0,0);
      if(result===gl.WAIT_FAILED)reject(Error('WebGL2 completion fence failed.'));
      else if(result===gl.TIMEOUT_EXPIRED){if(performance.now()-begin>15000)reject(Error('WebGL2 workload timed out; lower particle capacity.'));else setTimeout(poll,0);}
      else resolve();};poll();});}finally{gl.deleteSync(sync);}
  }
  async initialize(capacity,s,shapes,budgetMiB=256){
    if(!Number.isInteger(capacity)||capacity<1||capacity>this.maxCapacity)throw Error('WebGL2 capacity must be between 1 and 20 million.');
    if(bytesForWebGL(capacity)>budgetMiB*1048576)throw Error('WebGL2 buffers exceed the selected allocation budget. Lower capacity or raise the budget deliberately.');
    this.experiment=new ExperimentRuntime(s);s=this.experiment.prepare(s);
    await this.wait();this.clearResources();const gl=this.gl;
    this.radialTexture=gl.createTexture();this.resources.push(['texture',this.radialTexture]);this.radialKey='';
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.radialTexture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,1025,1);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    this.capacity=capacity;this.padded=Math.ceil(capacity/4)*4;this.current=0;this.time=0;this.stepIndex=0;this.birthRemainder=0;this.simulatedCount=capacity;
    this.states=[this.buffer(this.padded*24),this.buffer(this.padded*24)];
    this.vaos=this.states.map(b=>this.vao(b));this.firstVAOs=this.states.map(b=>this.vao(b,true,true));
    this.reductions=[];let length=capacity,row=0;
    do {length=Math.ceil(length/4);const rows=Math.ceil(length/1024),buffer=this.buffer(rows*1024*16);this.reductions.push({buffer,vao:this.vao(buffer,false,true),row,rows});row+=rows;}while(length>1);
    if(row>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('Free-slot hierarchy exceeds the device texture limit.');
    this.rankTexture=gl.createTexture();this.resources.push(['texture',this.rankTexture]);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.rankTexture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,1024,row);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.useProgram(this.sim);gl.uniform1i(this.simUniforms.rankTree,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,null);
    const initial=hasSource(s,shapes)?Math.min(capacity,Math.floor(capacity*s.fill)):0;
    this.upload(s,shapes,0,initial);
    // Initialize on the GPU. Two disjoint buffers, never read/write the same VBO.
    this.transform(this.sim,this.emptyVAO,this.states[0],capacity);
    gl.bindBuffer(gl.COPY_READ_BUFFER,this.states[0]);gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.states[1]);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,this.padded*24);
    gl.bindBuffer(gl.COPY_READ_BUFFER,null);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);
    const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('WebGL2 allocation/initialization failed (GL '+error+').');
    await this.wait();this.stats={active:initial,free:capacity-initial,retired:0,born:0,dead:0,drawn:0,time:0,computeMs:null,renderMs:null,bytes:bytesForWebGL(capacity),simulated:capacity};
    return this.stats;
  }
  reduce(s,render){
    const gl=this.gl,stride=Math.max(1,Math.ceil(this.simulatedCount/s.drawLimit));let n=this.simulatedCount;
    this.finalReduction=null;
    if(!n)return;
    for(let stage=0;stage<this.reductions.length;stage++){
      const p=stage===0?this.reduceFirst:this.reduceNext,vao=stage===0?this.firstVAOs[this.current]:this.reductions[stage-1].vao;
      gl.useProgram(p);gl.uniform1ui(gl.getUniformLocation(p,'lengthIn'),n);
      if(stage===0){gl.uniform1ui(gl.getUniformLocation(p,'stride'),stride);gl.uniform1i(gl.getUniformLocation(p,'rendered'),render&&s.renderMode!=='off'?1:0);}
      n=Math.ceil(n/4);this.transform(p,vao,this.reductions[stage].buffer,n);
      if(n===1){this.finalReduction=this.reductions[stage].buffer;break;}
    }
  }
  allocateBirths(s,shapes,request){
    if(!this.simulatedCount||!hasSource(s,shapes))return;
    const gl=this.gl,meta=new Uint32Array(64);let n=this.simulatedCount,levels=0;
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.rankTexture);
    for(let stage=0;stage<this.reductions.length;stage++){
      const p=stage===0?this.freeFirst:this.reduceNext,vao=stage===0?this.firstVAOs[this.current]:this.reductions[stage-1].vao,level=this.reductions[stage];
      gl.useProgram(p);gl.uniform1ui(gl.getUniformLocation(p,'lengthIn'),n);n=Math.ceil(n/4);
      this.transform(p,vao,level.buffer,n);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,level.buffer);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,level.row,1024,Math.ceil(n/1024),gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);meta.set([level.row,n,0,0],stage*4);levels++;
      if(n===1)break;
    }
    const u=this.simUniforms;gl.useProgram(this.sim);gl.uniform4uiv(u['rankMeta[0]'],meta);gl.uniform1ui(u.rankLevels,levels);gl.uniform1ui(u.birthsRequested,request);gl.uniform1i(u.operation,2);
    this.transform(this.sim,this.vaos[this.current],this.states[1-this.current],this.simulatedCount);this.current=1-this.current;
  }
  draw(s){
    const gl=this.gl;gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);
    if(s.renderMode==='off'||!this.simulatedCount)return;
    const p=this.renderProgram;gl.useProgram(p);gl.bindVertexArray(this.vaos[this.current]);
    gl.uniform1f(gl.getUniformLocation(p,'pointSize'),s.renderMode==='points'?1:s.pointSize*2*this.canvas.width/W);
    gl.uniform2f(gl.getUniformLocation(p,'sceneView'),s.demo||0,s.galaxyZoom||1);gl.uniform1i(gl.getUniformLocation(p,'wrapView'),s.galaxyWrap?1:0);
    gl.uniform1f(gl.getUniformLocation(p,'opacity'),s.opacity);gl.uniform1ui(gl.getUniformLocation(p,'stride'),Math.max(1,Math.ceil(this.simulatedCount/s.drawLimit)));
    gl.uniform1i(gl.getUniformLocation(p,'soft'),s.renderMode==='splats'?1:0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);gl.drawArrays(gl.POINTS,0,this.simulatedCount);gl.disable(gl.BLEND);gl.bindVertexArray(null);
  }
  async step(s,shapes,{sample=false,render=true,births=null}={}){
    if(this.lost)throw Error('WebGL2 context lost.');if(this.stepIndex>=0xfffffffd)throw Error('WebGL2 birth epoch exhausted; refill the pool.');
    if(s.fluid&&!s.demo)throw Error('WebGL2 uses ballistic physics; cell-pressure is available on CPU and WebGPU.');
    const hostStart=performance.now();s=this.experiment.prepare(s,true);
    if(births!==null)s={...s,populationTarget:this.capacity,topUp:true};
    const begin=performance.now(),gl=this.gl;const {limit:target,topUp}=populationPolicy(s,this.capacity);
    this.upload(s,shapes,1,0);const removed=Math.max(0,this.simulatedCount-target);
    let query=null;if(sample&&this.ext&&this.queries.length<4){query=gl.createQuery();gl.beginQuery(this.ext.TIME_ELAPSED_EXT,query);}
    this.transform(this.sim,this.vaos[this.current],this.states[1-this.current],target);
    this.current=1-this.current;this.simulatedCount=target;
    const want=(s.spawnCount>0?s.spawnCount:s.demo?0:s.flow*this.capacity*s.dt)+this.birthRemainder;
    const request=Math.floor(want);this.birthRemainder=want-request;
    if(topUp||request>0)this.allocateBirths(s,shapes,request);
    if(query){gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.queries.push({query,field:'computeMs'});}
    if(sample)this.reduce(s,render);
    let renderQuery=null;if(sample&&render&&this.ext&&this.queries.length<6){renderQuery=gl.createQuery();gl.beginQuery(this.ext.TIME_ELAPSED_EXT,renderQuery);}
    if(render){this.draw(s);this.lastRenderSettings={...s};}
    if(renderQuery){gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.queries.push({query:renderQuery,field:'renderMs'});}
    const hostSubmitMs=performance.now()-hostStart;await this.wait();const hostReadStart=performance.now();
    if(sample){
      const out=new Uint32Array(4);
      if(this.finalReduction){gl.bindBuffer(gl.COPY_READ_BUFFER,this.finalReduction);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);gl.bindBuffer(gl.COPY_READ_BUFFER,null);}
      Object.assign(this.stats,{active:out[0],free:this.capacity-out[0],born:out[1],dead:out[2],deactivatedSlots:removed,drawn:out[3],stride:Math.max(1,Math.ceil(target/s.drawLimit))});
    }else if(topUp&&hasSource(s,shapes)){
      this.stats.active=target;this.stats.free=this.capacity-target;this.stats.drawn=render&&s.renderMode!=='off'?Math.ceil(target/Math.max(1,Math.ceil(target/s.drawLimit))):0;
    }
    if(this.ext){
      const disjoint=gl.getParameter(this.ext.GPU_DISJOINT_EXT);
      this.stats.gpuTimerDisjoint=!!disjoint;if(disjoint){this.stats.computeMs=null;this.stats.renderMs=null;this.stats.gpuTimingAt=null;}
      this.queries=this.queries.filter(({query:q,field})=>{if(disjoint||gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)){if(!disjoint){this.stats[field]=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;this.stats.gpuTimingAt=performance.now();}gl.deleteQuery(q);return false;}return true;});
    }
    this.time+=s.dt;this.stepIndex++;
    Object.assign(this.stats,{cpuTaskSumMs:0,workers:0,mainThreadMs:hostSubmitMs+performance.now()-hostReadStart,gpuComputeMs:this.stats.computeMs,gpuRenderMs:this.stats.renderMs,gpuTimingScope:'physics/lifecycle and particle rendering; reductions excluded',completionMs:performance.now()-begin,time:this.time,cores:s.demo===2?s.cores:null,epoch:this.stepIndex,simulated:target,bytes:bytesForWebGL(this.capacity)});
    return this.stats;
  }
  async redraw(settings=null){
    if(settings&&this.lastRenderSettings)this.lastRenderSettings={...this.lastRenderSettings,...settings};if(this.lastRenderSettings){this.draw(this.lastRenderSettings);await this.wait();}}
  async snapshot(){
    if(this.capacity>200000)throw Error('Debug snapshot limited to 200K slots.');
    await this.wait();const gl=this.gl,data=new ArrayBuffer(this.capacity*24);gl.bindBuffer(gl.COPY_READ_BUFFER,this.states[this.current]);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,new Uint8Array(data));gl.bindBuffer(gl.COPY_READ_BUFFER,null);return data;
  }
  async destroy(){
    if(this.destroyed)return;
    if(!this.lost)await this.wait().catch(()=>{});this.destroyed=true;const gl=this.gl;this.clearResources();
    for(const {query:q} of this.queries)gl.deleteQuery(q);for(const p of this.programs)gl.deleteProgram(p);
    gl.deleteTransformFeedback(this.tf);gl.deleteVertexArray(this.emptyVAO);this.canvas.removeEventListener('webglcontextlost',this.lossHandler);
    // Release driver context promptly when switching backends; do not rely on GC.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
