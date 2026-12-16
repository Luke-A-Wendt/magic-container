// Demo-local measurements. No OS utilization, thermal, free-VRAM or power claims.
// Wall-clock intervals can include preemption. All stored windows are bounded.
export function perfQuantile(values,q=.5){
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y);
  if(!a.length)return null;
  const p=(a.length-1)*q,i=Math.floor(p);return a[i]+(a[Math.ceil(p)]-a[i])*(p-i);
}
export class DemoTelemetry {
  constructor(maxSamples=180){this.maxSamples=maxSamples;this.reset();}
  reset(){this.samples=[];this.gpuSample=null;this.lastStats=null;this.updatedAt=0;}
  record(stats,intervalMs,now=performance.now()){
    const positive=x=>Number.isFinite(x)&&x>=0?x:null;
    const sample={completionMs:positive(stats.completionMs),intervalMs:intervalMs>0&&Number.isFinite(intervalMs)?intervalMs:null,
      cpuTaskSumMs:positive(stats.cpuTaskSumMs),workers:Math.max(0,stats.workers||0),mainThreadMs:positive(stats.mainThreadMs),
      gpuRoundTripMs:positive(stats.gpuRoundTripMs),active:Math.max(0,stats.active||0),drawn:Math.max(0,stats.drawn||0)};
    this.samples.push(sample);if(this.samples.length>this.maxSamples)this.samples.shift();
    this.lastStats={bytes:stats.bytes||0,workers:sample.workers,workerTimings:(stats.workerTimings||[]).slice(0,32),active:sample.active,drawn:sample.drawn};
    // Query timestamps may resolve on a later frame. Never re-date old GPU data.
    if(Number.isFinite(stats.gpuTimingAt)&&(!this.gpuSample||stats.gpuTimingAt>this.gpuSample.at)){
      this.gpuSample={at:stats.gpuTimingAt,computeMs:positive(stats.gpuComputeMs),renderMs:positive(stats.gpuRenderMs),scope:stats.gpuTimingScope||'this demo'};
    }
    if(stats.gpuTimerDisjoint)this.gpuSample=null;
    this.updatedAt=now;
  }
  summary(targetFPS=30,now=performance.now()){
    const samples=this.samples,last=this.lastStats,values=k=>samples.map(x=>x[k]);
    const mean=k=>{const a=values(k).filter(x=>x!==null&&Number.isFinite(x));return a.length?a.reduce((a,b)=>a+b,0)/a.length:null;};
    const elapsed=samples.reduce((n,s)=>n+(s.intervalMs||0),0),intervals=samples.filter(s=>s.intervalMs!==null);
    const workerElapsed=intervals.reduce((n,s)=>n+(s.cpuTaskSumMs||0),0);
    const workerCapacity=intervals.reduce((n,s)=>n+s.workers*s.intervalMs,0);
    const budget=1000/targetFPS,median=perfQuantile(values('completionMs'));
    const gpu=this.gpuSample&&now-this.gpuSample.at<2500?this.gpuSample:null;
    return {samples:samples.length,budgetMs:budget,medianMs:median,p95Ms:perfQuantile(values('completionMs'),.95),
      frameBudgetPercent:median===null?null:median/budget*100,fps:elapsed>0?1000*intervals.length/elapsed:null,
      cpuTaskMeanMs:mean('cpuTaskSumMs'),cpuDutyPercent:workerCapacity>0?workerElapsed/workerCapacity*100:null,
      mainThreadMeanMs:mean('mainThreadMs'),gpuRoundTripMs:mean('gpuRoundTripMs'),gpu,
      gpuBudgetPercent:gpu?((gpu.computeMs||0)+(gpu.renderMs||0))/budget*100:null,
      particlesPerSecond:elapsed>0?intervals.reduce((n,s)=>n+s.active,0)*1000/elapsed:null,
      updatedAt:this.updatedAt,...last};
  }
  export(targetFPS=30){return {format:'magic-container-demo-telemetry',version:1,capturedAt:new Date().toISOString(),targetFPS,
    scope:'Timed work and explicit buffer estimates for this demo, not OS CPU/GPU utilization or total RAM/VRAM. GPU timestamps are optional. CPU durations include elapsed scheduling/preemption; main-thread cost is separate.',
    summary:this.summary(targetFPS),frames:this.samples.map(s=>({...s}))};}
}
