import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {AutoPopulation} from '../lab/src/auto-population.js';
import {fastestMeasured,nextCalibrationCount,runComputeTrials,runGPUFirstTrials} from '../lab/src/compute-tuner.js';
import {warmPopulation,fallbackProfiles} from '../lab/src/runtime-policy.js';

let checks=0;
const ok=(value,message)=>{assert.ok(value,message);checks++;};
function decision(intervalMs,workMs,count=770500,target=30){
  const auto=new AutoPopulation();let d=null;
  for(let i=0;i<Math.ceil(1100/intervalMs);i++)d=auto.observe({intervalMs,workMs,count,min:1000,max:2e6,target})||d;
  return d;
}
ok(decision(1000/30.2,29).count>770500,'The reported 29 ms / 30 FPS case explores remaining headroom');
ok(decision(1000/30,32.2).count===770500,'Near-budget work retains a margin instead of chasing every last slot');
ok(decision(1000/23,40).count<770500,'A missed FPS target still reduces the workload');
ok(decision(1000/30,5,2e6).count===2e6,'The single selected ceiling remains authoritative');
for(const target of [15,30,60]){
  const auto=new AutoPopulation();let count=50000;
  for(let i=0;i<target*30;i++){
    const d=auto.observe({intervalMs:1000/target,workMs:2+count/300000,count,min:1000,max:2e6,target});
    if(d)count=d.count;
    assert.ok(count<=2e6&&count>=1000);
  }
  ok(count===2e6,'With synthetic headroom, '+target+' FPS reaches the actual 2M ceiling');
}
ok(nextCalibrationCount(2e6,2,1000/30,2e6)===null,'Calibration stops at the applied ceiling');
ok(nextCalibrationCount(32000,100,1000/30,2e6)===null,'An overloaded trial does not trigger a bigger probe');
ok(nextCalibrationCount(32000,1,1000/30,2e6)<=128000,'Probe growth is bounded even for tiny timings');

// Exercise the real progressive scheduler with deterministic clocks and engines.
// These are allocation/lifecycle/ranking tests, never device-speed benchmarks.
class Element {
  constructor(){this.style={};this.children=[];}
  setAttribute(){}
  append(node){node.parentNode=this;this.children.push(node);}
  replaceChildren(...nodes){this.children=nodes;for(const node of nodes)node.parentNode=this;}
  remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(n=>n!==this);}
}
const originalDocument=globalThis.document;
globalThis.document={body:new Element(),createElement:()=>new Element()};
const settings={paint:{enabled:false},eraser:{enabled:false},mouse:{force:0},renderMode:'points',drawLimit:2147483647};
try{
  let clock=0;const initializations=[],steps=[],destroyed=[];
  const rows=await runComputeTrials({
    candidates:[{id:'small',mode:'cpu',workers:1,label:'Small-workload winner'},{id:'large',mode:'gpu',workers:0,label:'Large-workload winner'}],
    settings,shapes:[{}],count:32000,maxCount:2e6,targetFPS:30,width:800,height:450,budget:()=>256,
    now:()=>clock,yieldTask:async()=>{},
    createEngine:profile=>({
      workerCount:profile.workers,
      async initialize(capacity,s){initializations.push({capacity,fill:s.fill});},
      async step(s,shapes,options){
        steps.push({id:profile.id,count:s.populationTarget,render:options.render});
        clock+=profile.id==='small'?1+s.populationTarget/40000:5+s.populationTarget/125000;
        return {active:s.populationTarget,drawn:s.populationTarget};
      },
      async destroy(){destroyed.push(profile.id);}
    })
  });
  const small=rows.find(r=>r.id==='small'),large=rows.find(r=>r.id==='large');
  ok(small.trials[0].p90<large.trials[0].p90,'The synthetic CPU wins the old 32K-only comparison');
  ok(fastestMeasured(rows).id==='large','The progressive selector chooses the measured large-population winner');
  ok(large.confirmedCount===2e6&&small.confirmedCount<2e6,'Scores come from real completed trial populations');
  ok(initializations.every(x=>x.capacity===2e6&&x.fill===32000/2e6),'All candidates use the same full reservation and initial live count');
  ok(steps.every(s=>s.count<=2e6&&s.render),'Every probe respects the maximum and includes rendering');
  ok(steps.some(s=>s.count>32000),'Calibration measures beyond the former fixed 32K sample');
  ok(destroyed.length===2&&globalThis.document.body.children.length===0,'Temporary engines and host nodes are released');
  const warm=warmPopulation({capacity:2e6,mode:'gpu',demo:0,target:30,measurement:{scene:0,population:large.population,winner:large}});
  ok(warm>250000&&warm<=large.confirmedCount,'A confirmed large measurement can start above the old extrapolation guard');
  ok(warmPopulation({capacity:100000,mode:'gpu',demo:0,target:30,measurement:{scene:0,population:large.population,winner:large}})<=100000,'A confirmed warm start never overrides a smaller ceiling');
  ok(warmPopulation({capacity:2e6,mode:'cpu',workers:4,demo:0,target:30,measurement:{scene:0,population:large.population,winner:large}})===50000,'A measurement from another profile is not reused');

  // Execute the actual application initializer: a second fill clamp used to
  // discard the valid warm start even though the policy returned the right count.
  const app=readFileSync(new URL('../lab/src/app.js',import.meta.url),'utf8');
  const initializer=app.slice(app.indexOf('async function initialize('),app.indexOf('\nfunction setPaused'));
  let started=0;
  const startState={mode:'gpu',requestedMode:'auto',configs:{gpu:{}},populationCeiling:2e6,paused:false,
    settings:{demo:0},auto:{target:30},probe:{available:true,fallback:false},shapes:[],
    tune:{record:{key:'same',scene:0,population:large.population,winner:large}},
    engine:{capacity:2e6,async initialize(n,s){started=Math.floor(n*s.fill);return {active:started};},async step(){return {active:started};}}};
  const noop=()=>{};
  const bindings={state:startState,$:()=>({}),capacityError:()=>null,shortNumber:String,
    computeSignature:()=>'same',warmPopulation,matchMedia:()=>({matches:false}),resolveWorkers:()=>0,
    currentSettings:()=>({paint:{},eraser:{}}),budgetMiB:()=>256,autoLimits:()=>({min:1000,max:2e6}),
    clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),resetAuto:noop,telemetry:{reset:noop},updateControls:noop,
    renderStats:noop,notice:noop,drawOverlay:noop,window:{parent:{postMessage:noop}},syncPause:noop,
    updateEstimate:noop,drainPendingDemo:noop};
  const initialize=new Function(...Object.keys(bindings),initializer+'; return initialize;')(...Object.values(bindings));
  await initialize('gpu',2e6);
  ok(started===1880000&&startState.auto.count===started,'The application uses the full confirmed warm start without the old 72% fill clamp');
  await initialize('gpu',2e6,.125);
  ok(started===250000,'An explicit refill still takes precedence over calibration');

  // Execute the actual two-stage selector. A synthetic fast CPU must not take
  // the default away from a functioning GPU, while real failures still recover.
  const profiles=[
    {id:'gpu',mode:'gpu',workers:0,label:'WebGPU'},
    {id:'webgl',mode:'webgl',workers:0,label:'WebGL2'},
    {id:'cpu-1',mode:'cpu',workers:1,label:'CPU one'},
    {id:'cpu-4',mode:'cpu',workers:4,label:'CPU four'},
    {id:'hybrid-gpu',mode:'hybrid',gpuKind:'gpu',workers:4,label:'Hybrid'}
  ];
  async function gpuFirstScenario({fail=[],software=false,cancel=false,candidates=profiles,maxCount=32000}={}){
    const opened=[],closed=[];let ticks=0,frames=0;
    const offered=candidates.map(p=>({...p,software:software&&(p.mode==='gpu'||p.mode==='webgl')}));
    const rows=await runGPUFirstTrials({
      candidates:offered,settings,shapes:[{}],count:32000,maxCount,targetFPS:30,width:800,height:450,budget:()=>256,
      now:()=>ticks,yieldTask:async()=>{},cancelled:()=>cancel&&frames>=2,
      createEngine:profile=>({
        workerCount:profile.workers,
        async initialize(){opened.push(profile.id);if(fail.includes(profile.id))throw Error('Synthetic device initialization failure');},
        async step(s){
          frames++;
          ticks+=profile.mode==='gpu'?5+s.populationTarget/100000:profile.mode==='webgl'?2+s.populationTarget/60000:profile.workers===4?.2:.4;
          return {active:s.populationTarget,drawn:s.populationTarget};
        },
        async destroy(){closed.push(profile.id);}
      })
    });
    return {rows,opened,closed,offered};
  }
  const bothGPU=await gpuFirstScenario({maxCount:2e6});
  ok(bothGPU.opened.join(',')==='gpu,webgl','A working GPU prevents automatic CPU or hybrid trials');
  ok(fastestMeasured(bothGPU.rows).id==='gpu'&&fastestMeasured(bothGPU.rows).confirmedCount===2e6,'Auto selects the GPU with the largest confirmed rendered population');
  ok(bothGPU.closed.length===bothGPU.opened.length,'Each GPU calibration engine is released');
  const glFallback=await gpuFirstScenario({fail:['gpu']});
  ok(glFallback.opened.join(',')==='gpu,webgl'&&fastestMeasured(glFallback.rows).mode==='webgl','WebGPU initialization failure falls back to WebGL2 before CPU');
  const cpuFallback=await gpuFirstScenario({fail:['gpu','webgl']});
  ok(cpuFallback.opened.join(',')==='gpu,webgl,cpu-1,cpu-4','CPU workers are measured only after both available GPU paths fail');
  ok(fastestMeasured(cpuFallback.rows).id==='cpu-4','CPU fallback still selects its measured worker configuration');
  ok(cpuFallback.closed.length===cpuFallback.opened.length,'Failed GPU trials and CPU fallback release every engine');
  const softwareOnly=await gpuFirstScenario({software:true});
  ok(softwareOnly.opened.join(',')==='cpu-1,cpu-4','Software graphics do not masquerade as a hardware GPU default');
  const processorOnly=await gpuFirstScenario({candidates:profiles.filter(p=>p.mode==='cpu')});
  ok(processorOnly.opened.join(',')==='cpu-1,cpu-4','A device without a GPU gets the complete CPU comparison');
  const interrupted=await gpuFirstScenario({cancel:true});
  ok(interrupted.opened.join(',')==='gpu'&&fastestMeasured(interrupted.rows)===null,'Cancelled GPU selection does not start CPU tests or claim a winner');
  const interruptedFallbacks=fallbackProfiles({eligibleProfiles:profiles.filter(p=>p.mode!=='hybrid'),results:interrupted.rows});
  ok(interruptedFallbacks.map(p=>p.mode).join(',')==='gpu,webgl,cpu','Interrupted GPU trials retain GPU-first fallback order');
  ok(globalThis.document.body.children.length===0,'Two-stage selection removes every temporary calibration host');

  for(const failure of ['empty','clipped','slow','cancelled']){
    let iterations=0,closed=0;
    const result=await runComputeTrials({
      candidates:[{id:failure,mode:'gpu',workers:0}],settings,shapes:[],count:32000,maxCount:2e6,targetFPS:30,width:1,height:1,budget:()=>256,
      now:()=>clock,yieldTask:async()=>{},cancelled:()=>failure==='cancelled'&&iterations>1,
      createEngine:()=>({
        async initialize(){},
        async step(s){iterations++;clock+=failure==='slow'?1500:5;return {active:failure==='empty'?0:s.populationTarget,drawn:s.populationTarget,clipped:failure==='clipped'?1:0};},
        async destroy(){closed++;}
      })
    });
    ok(result.length===1&&!result[0].ok&&fastestMeasured(result)===null,failure+' trial cannot win calibration');
    ok(closed===1&&globalThis.document.body.children.length===0,failure+' trial cleans up its resources');
  }
  for(const phase of ['final-step','final-yield','cleanup']){
    let iterations=0,closed=0,aborted=false;
    const result=await runComputeTrials({
      candidates:[{id:phase,mode:'gpu',workers:0}],settings,shapes:[{}],count:32000,maxCount:32000,targetFPS:30,width:1,height:1,budget:()=>256,
      now:()=>clock,cancelled:()=>aborted,
      yieldTask:async()=>{if(phase==='final-yield'&&iterations===8)aborted=true;},
      createEngine:()=>({
        async initialize(){},
        async step(s){iterations++;clock+=5;if(phase==='final-step'&&iterations===8)aborted=true;return {active:s.populationTarget,drawn:s.populationTarget};},
        async destroy(){closed++;if(phase==='cleanup')aborted=true;}
      })
    });
    ok(result.length===1&&!result[0].ok&&result[0].confirmedCount===0&&fastestMeasured(result)===null,phase+' cancellation cannot publish a successful terminal result');
    ok(closed===1&&globalThis.document.body.children.length===0,phase+' cancellation releases all temporary resources');
  }
}finally{if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;}

console.log(JSON.stringify({ok:true,checks,scope:'GPU-first selection, GPU/CPU failure fallbacks, interrupted selection, progressive rendered population calibration, cleanup, measured warm starts, and adaptive headroom. Deterministic host tests; not browser or physical-GPU performance.'},null,2));
