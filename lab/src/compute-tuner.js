import {perfQuantile} from './demo-telemetry.js';
// Compare completed rendered work at increasing populations. Small trials alone
// can favor an engine whose fixed overhead is low but whose large-pool throughput
// is poor. Keep physics, drawing, target FPS, and reservation matched throughout.
export function computeCandidates({reported=2,webgpu=false,webgl=false,fluid=false,demo=0}={}){
  const max=Math.max(1,Math.min(32,Math.floor(reported)||1));
  const counts=[...new Set([1,Math.min(4,max),max])];
  const out=counts.filter(n=>!fluid||demo!==0||n===1).map(workers=>({id:'cpu-'+workers,mode:'cpu',workers,label:`CPU · ${workers} worker${workers===1?'':'s'}`}));
  if(webgpu)out.unshift({id:'gpu',mode:'gpu',workers:0,label:'WebGPU'});
  if(webgl&&(!fluid||demo!==0))out.splice(webgpu?1:0,0,{id:'webgl',mode:'webgl',workers:0,label:'WebGL2'});
  if(!fluid||demo!==0)for(const gpuKind of [webgpu?'gpu':null,webgl?'webgl':null].filter(Boolean)){
    const workers=Math.min(4,max);out.push({id:`hybrid-${gpuKind}`,mode:'hybrid',gpuKind,workers,share:.15,label:`Hybrid · ${gpuKind==='gpu'?'WebGPU':'WebGL2'} + ${workers} CPU`});
  }
  return out;
}
export function fastestMeasured(rows){
  // Prefer the largest population actually measured within the frame budget.
  // Legacy single-size trials still rank by latency. Estimates never beat a
  // completed measurement; failed or incomplete trials cannot win.
  return rows.filter(r=>r.ok&&Number.isFinite(r.p90)&&r.p90>=0)
    .sort((a,b)=>(b.confirmedCount||0)-(a.confirmedCount||0)||a.p90-b.p90||a.median-b.median)[0]||null;
}
// The showcase starts on a working hardware GPU. Compare GPU APIs against each
// other, then benchmark CPU workers only when no GPU completed successfully.
// Keep runComputeTrials general for explicit cross-backend measurements.
export async function runGPUFirstTrials(options){
  const candidates=options.candidates||[];
  const graphics=candidates.filter(p=>(p.mode==='gpu'||p.mode==='webgl')&&!p.software);
  const processors=candidates.filter(p=>p.mode==='cpu');
  const rows=graphics.length?await runComputeTrials({...options,candidates:graphics}):[];
  if(fastestMeasured(rows)||options.cancelled?.())return rows;
  if(processors.length)rows.push(...await runComputeTrials({...options,candidates:processors}));
  return rows;
}
export function nextCalibrationCount(current,p90,budgetMs,maximum){
  if(current>=maximum||p90>=budgetMs*.92)return null;
  const factor=Math.max(1.25,Math.min(4,budgetMs*.92/Math.max(.05,p90)));
  return Math.min(maximum,Math.max(current+256,Math.floor(current*factor)));
}
export async function runComputeTrials({candidates,createEngine,settings,shapes,count,maxCount=count,targetFPS=30,width,height,budget,onProgress=()=>{},onResult=()=>{},cancelled=()=>false,warmup=2,samples=6,now=()=>performance.now(),yieldTask=()=>new Promise(r=>setTimeout(r,0))}){
  const results=[];
  const ceiling=Math.max(count,Math.floor(maxCount)),budgetMs=1000/targetFPS;
  const cancellationMessage='Selection interrupted; no result recorded.';
  const checkCancelled=()=>{if(cancelled())throw Error(cancellationMessage);};
  const host=document.createElement('div');host.setAttribute('aria-hidden','true');
  Object.assign(host.style,{position:'fixed',left:'-20000px',top:'0',width:width+'px',height:height+'px',pointerEvents:'none',opacity:'0'});document.body.append(host);
  try{for(const profile of candidates){
    if(cancelled())break;
    let engine=null;
    const row={...profile,ok:false,population:count,samples:0,confirmedCount:0,trials:[]};
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;host.replaceChildren(canvas);
    const s={...settings,cpuWorkers:Math.max(1,profile.workers),hybridShare:profile.share||.15,hybridGPU:profile.gpuKind||null,
      fill:count/ceiling,populationTarget:count,liveLimit:count,topUp:true,autoPour:false,spawnCount:0,
      paint:{...settings.paint,enabled:false},eraser:{...settings.eraser,enabled:false},mouse:{...settings.mouse,force:0}};
    let callbackError=null;
    try{
      onProgress({...profile,population:count});
      engine=createEngine(profile,canvas,message=>{callbackError=String(message);},s);
      await engine.initialize(ceiling,s,shapes,budget(profile,ceiling,s));
      checkCancelled();
      if(callbackError)throw Error(callbackError);
      const actualWorkers=engine.workerCount??engine.cpu?.workerCount??0;
      row.workers=actualWorkers;
      if(profile.mode==='cpu')row.label=`CPU · ${actualWorkers} worker${actualWorkers===1?'':'s'}`;
      if(profile.mode==='hybrid')row.label=`Hybrid · ${profile.gpuKind==='gpu'?'WebGPU':'WebGL2'} + ${actualWorkers} CPU`;
      let current=count,refining=false,best=null,workSpent=0;
      for(let round=0;round<7;round++){
        onProgress({...profile,population:current});
        const times=[],trialSettings={...s,populationTarget:current,liveLimit:current};let live=0,drawn=0;
        const measured=ceiling===count?samples:4;
        for(let i=0;i<warmup+measured;i++){
          checkCancelled();
          const start=now();
          const stats=await engine.step(trialSettings,shapes,{sample:i===warmup+measured-1,render:true});
          checkCancelled();
          const ms=now()-start;workSpent+=ms;
          if(callbackError)throw Error(callbackError);
          if(stats.clipped>0)throw Error('Contact budget exhausted; incomplete physics is not ranked.');
          if(!Number.isFinite(ms)||ms<0)throw Error('Invalid timer sample.');
          if(ms>1200)throw Error('Very slow trial stopped for responsiveness.');
          if(i===warmup+measured-1){
            live=stats.active;drawn=stats.drawn;
            if(!Number.isFinite(live)||live<current*.98)throw Error('The scene did not reach the requested trial population.');
          }
          if(i>=warmup)times.push(ms);
          await yieldTask();
          checkCancelled();
        }
        const trial={population:current,live,drawn,samples:times.length,median:perfQuantile(times,.5),p90:perfQuantile(times,.9),durations:times};
        trial.withinBudget=trial.p90<=budgetMs*.94;row.trials.push(trial);
        if(trial.withinBudget&&(!best||current>best.population))best=trial;
        if(ceiling===count||refining||workSpent>2000||current===ceiling)break;
        if(!trial.withinBudget){
          // One measured refinement inside the bracket, never an extrapolated
          // score. If even the starter is slow, test a smaller real workload.
          const lower=best?.population||256,upper=current;
          const estimate=best?Math.floor(lower+(upper-lower)*(budgetMs*.92-best.p90)/Math.max(.01,trial.p90-best.p90)):Math.floor(current*budgetMs*.90/Math.max(.05,trial.p90));
          const next=Math.max(256,Math.min(upper-1,Math.max(lower,estimate)));
          if(next===current||next===best?.population)break;
          current=next;refining=true;continue;
        }
        const next=nextCalibrationCount(current,trial.p90,budgetMs,ceiling);
        if(next===null)break;
        current=next;
      }
      checkCancelled();
      const representative=best||row.trials.reduce((a,b)=>a.p90<b.p90?a:b);
      Object.assign(row,representative,{ok:true,confirmedCount:best?.population||0,scope:'Completed rendering at measured populations; allocation excluded.'});
    }catch(error){row.reason=String(error.message||error);}
    finally{if(engine)try{await engine.destroy();}catch{}host.replaceChildren();}
    if(cancelled())Object.assign(row,{ok:false,confirmedCount:0,reason:cancellationMessage});
    results.push(row);onResult(row);
  }}finally{host.remove();}
  return results;
}
