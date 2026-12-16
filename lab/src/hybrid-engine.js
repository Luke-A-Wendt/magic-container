import {CPUEngine} from './cpu-engine.js';
import {WebGL2Engine,bytesForWebGL} from './webgl-engine.js';
import {GPUEngine} from './gpu-engine.js';
import {bytesForCPU,bytesForGPU} from './common.js';
// Independent shards share the same analytic fields, not particle-to-particle forces.
// CPU and GPU run concurrently, then the epoch is published after BOTH finish.
export class HybridEngine {
  constructor(canvas,probe,glProbe,onError=()=>{},preferredGPU=null){
    this.canvas=canvas;this.probe=probe;this.onError=onError;this.destroyed=false;
    this.gpuKind=preferredGPU||(probe?.available&&!probe.fallback?'gpu':'webgl');
    if(this.gpuKind==='webgl'&&!glProbe?.available)throw Error('Hybrid needs a working WebGPU or WebGL2 backend.');
    this.gpu=this.gpuKind==='gpu'?new GPUEngine(canvas,probe,onError):new WebGL2Engine(canvas,onError);
    this.cpuCanvas=document.createElement('canvas');this.cpuCanvas.className='hybrid-particles';this.cpuCanvas.dataset.transparent='true';
    Object.assign(this.cpuCanvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'1'});
    canvas.parentNode.insertBefore(this.cpuCanvas,canvas.nextSibling);this.cpu=new CPUEngine(this.cpuCanvas,onError);this.stats={};
  }
  get maxCapacity(){return Math.min(20000000,this.gpu.maxCapacity||20000000);}
  split(s,isCPU){
    const cap=isCPU?this.cpuCapacity:this.gpuCapacity,split=n=>isCPU?Math.floor(n*this.cpuCapacity/this.capacity):n-Math.floor(n*this.cpuCapacity/this.capacity);
    return {...s,seed:(s.seed+(isCPU?7919:0))>>>0,storagePolicy:isCPU?s.storagePolicy:'packed',fluid:false,
      spawnCount:split(s.spawnCount||0),drawLimit:Math.max(1,split(Math.min(s.drawLimit,this.capacity))),
      populationTarget:Number.isFinite(s.populationTarget)?split(s.populationTarget):null,
      liveLimit:Math.min(cap,split(Math.min(s.liveLimit??this.capacity,this.capacity)))};
  }
  async initialize(capacity,s,shapes,budget=512){
    this.capacity=capacity;this.cpuCapacity=Math.max(1,Math.floor(capacity*(s.hybridShare??.15)));this.gpuCapacity=capacity-this.cpuCapacity;
    const cpuBytes=bytesForCPU(this.cpuCapacity,s.drawLimit,s.gridW,s.gridH)+4*s.gridW*s.gridH*32;
    const gpuBytes=this.gpuKind==='gpu'?bytesForGPU(this.gpuCapacity):bytesForWebGL(this.gpuCapacity);
    if(cpuBytes+gpuBytes>budget*1048576)throw Error('Combined hybrid buffers exceed the allocation budget.');
    this.syncSize();
    await this.gpu.initialize(this.gpuCapacity,this.split(s,false),shapes,budget);
    await this.cpu.initialize(this.cpuCapacity,this.split(s,true),shapes,budget);
    return this.combine(this.gpu.stats,this.cpu.stats,0);
  }
  syncSize(){this.cpuCanvas.width=this.canvas.width;this.cpuCanvas.height=this.canvas.height;}
  combine(g,c,completionMs){
    const sum=k=>(g[k]||0)+(c[k]||0);
    this.stats={...g,active:sum('active'),free:sum('free'),born:sum('born'),dead:sum('dead'),retired:sum('retired'),drawn:sum('drawn'),bytes:sum('bytes'),
      cpuTaskSumMs:c.cpuTaskSumMs,workerTimings:c.workerTimings,mainThreadMs:(c.mainThreadMs||0)+(g.mainThreadMs||0),gpuComputeMs:g.gpuComputeMs,gpuRenderMs:g.gpuRenderMs,gpuTimingAt:g.gpuTimingAt,gpuTimerDisjoint:g.gpuTimerDisjoint,gpuTimingScope:'GPU-owned shard only; CPU-shard rendering not included',completionMs,computeMs:Math.max(g.computeMs||0,c.computeMs||0),gpuMs:g.completionMs,cpuMs:c.completionMs,workers:c.workers,hybrid:true,cpuActive:c.active,gpuActive:g.active,stride:Math.ceil(sum('active')/Math.max(1,sum('drawn')))};
    return this.stats;
  }
  async step(s,shapes,opts={}){
    if(this.cpuCanvas.width!==this.canvas.width||this.cpuCanvas.height!==this.canvas.height)this.syncSize();
    const start=performance.now(),gopts={...opts},copts={...opts};
    if(opts.births!=null){copts.births=Math.floor(opts.births*this.cpuCapacity/this.capacity);gopts.births=opts.births-copts.births;}
    const [g,c]=await Promise.all([this.gpu.step(this.split(s,false),shapes,gopts),this.cpu.step(this.split(s,true),shapes,copts)]);
    return this.combine(g,c,performance.now()-start);
  }
  async redraw(s=null){this.syncSize();await Promise.all([this.gpu.redraw(s),this.cpu.redraw(s)]);}
  async destroy(){this.destroyed=true;await Promise.allSettled([this.gpu.destroy(),this.cpu.destroy()]);this.cpuCanvas.remove();}
}
