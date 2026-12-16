import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {automaticBufferBudget,capacityWithinBudget,nextAutomaticCapacity} from '../lab/src/capacity-policy.js';
import {AutoPopulation} from '../lab/src/auto-population.js';
import {bytesForGPU,bytesForCPU,DEFAULTS} from '../lab/src/common.js';
import {bytesForWebGL} from '../lab/src/webgl-engine.js';
import {computeCandidates,fastestMeasured} from '../lab/src/compute-tuner.js';
import {fallbackProfiles} from '../lab/src/runtime-policy.js';

let checks=0;
const ok=(value,message)=>{assert.ok(value,message);checks++;};
const same=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const MIB=1048576;
const app=readFileSync(new URL('../lab/src/app.js',import.meta.url),'utf8');
function between(start,end){
  const first=app.indexOf(start),last=app.indexOf(end,first+start.length);
  assert.ok(first>=0&&last>first,`Application boundaries found: ${start}`);
  return app.slice(first,last);
}
const capacitySource=between('function automaticCapacityBudget(){','function capacityError(');
const applySource=between('async function applyPopulationCeiling(){','async function selectBackend(');
const advanceSource=between('async function advance(sample=false){','function renderStats(');
const toggleSource=between("$('auto-capacity').onchange=()=>{","$('capacity').addEventListener('keydown'");
const resourceSource=between('function estimatedBytes(','async function applyPopulationCeiling(');
const selectionSource=between('async function chooseCompute(','function updateTunerUI(');
const backendSource=between("async function selectBackend(requested='auto'",'async function backendFailure(');

// Actual byte estimators are monotone with allocation granularity. Verify the
// last fitting capacity, including the stepped WebGL free-rank buffers.
for(const bytesFor of [n=>bytesForGPU(n,256,144),bytesForWebGL]){
  for(const budgetBytes of [64,128,512,1024].map(n=>n*MIB)){
    const capacity=capacityWithinBudget({maximum:20_000_000,budgetBytes,bytesFor});
    ok(bytesFor(capacity)<=budgetBytes,'Selected reservation fits explicit buffers');
    ok(capacity===20_000_000||bytesFor(capacity+1)>budgetBytes,'Reservation search stops at the actual byte or build bound');
  }
}
same(capacityWithinBudget({maximum:12345,budgetBytes:100*MIB,bytesFor:n=>n*52}),12345,'A lower device limit remains authoritative');
same(capacityWithinBudget({maximum:10000,budgetBytes:100,bytesFor:n=>200+n*52}),0,'No slot fits when fixed overhead exceeds the allowance');
same(capacityWithinBudget({maximum:Infinity,budgetBytes:MIB,bytesFor:n=>n}),0,'Invalid bounds cannot request an unbounded allocation');
ok(automaticBufferBudget({deviceMemory:8})>automaticBufferBudget({deviceMemory:1}),'Reported memory changes the explicit allowance');
ok(automaticBufferBudget({coarse:true,deviceMemory:8})<=256*MIB,'Coarse-pointer devices retain a bounded explicit allowance');
same(automaticBufferBudget({deviceMemory:NaN}),automaticBufferBudget(),'Missing or invalid memory hints use the documented fallback');

const headroom={capacity:2_000_000,active:2_000_000,count:2_000_000,fps:30,workMs:10,target:30,maximum:10_000_000};
const next=nextAutomaticCapacity(headroom);
ok(next>2_000_000&&next<=10_000_000,'Real headroom can grow past the old 2M ceiling');
for(const change of [{active:500000},{count:1500000},{fps:25},{workMs:32},{workMs:NaN},{target:0},{maximum:2000000}]){
  same(nextAutomaticCapacity({...headroom,...change}),null,'Unfilled storage, overload, invalid timing or an exhausted bound cannot grow');
}
same(nextAutomaticCapacity({...headroom,maximum:2_100_123}),2_100_123,'A small final allocation lands exactly on its resource limit');
for(const target of [15,30,60]){
  ok(nextAutomaticCapacity({...headroom,target,fps:target,workMs:(1000/target)*.5})>2_000_000,`${target} FPS uses its own frame budget`);
}

// The real application functions below run against deterministic engine/DOM
// doubles. They exercise transitions and failure recovery, not device speed.
function harness({ceiling=2_000_000,maximum=10_000_000,initializeHook=null}={}){
  const nodes=new Map(),scheduled=[],calls=[],messages=[],failures=[];
  const document={hidden:false};
  const $=id=>{if(!nodes.has(id))nodes.set(id,{value:id==='capacity'?String(ceiling):'',checked:true,textContent:'',disabled:false});return nodes.get(id);};
  const shapes=[{type:'source'}];
  const state={capacityGrowth:{enabled:true,pending:false,growing:false,blockedAt:0,reason:''},mode:'gpu',requestedMode:'auto',
    populationCeiling:ceiling,settings:{demo:0},shapes,auto:{enabled:true,count:ceiling,target:30,min:1000,controller:new AutoPopulation()},
    engine:{capacity:ceiling,stats:{active:ceiling}},tune:{cache:new Map([['old measurement',{}]])},
    busy:false,changing:false,selecting:false,benchmarking:false,recovering:false,paused:false,hostHidden:false,
    epoch:0,frames:[],lastComplete:100,promise:null};
  let clock=100,resetCount=0;
  state.engine.step=async()=>({active:state.auto.count,completionMs:10,born:0,dead:0});
  async function initialize(mode,capacity,fill){
    const call={mode,capacity,fill,busy:state.busy};calls.push(call);
    // The real initializer waits for the old epoch; a resize called from inside
    // that epoch would deadlock here. The queued path must run after it settles.
    if(state.promise)await state.promise;
    if(initializeHook)await initializeHook(call,state,calls.length);
    state.populationCeiling=capacity;state.engine.capacity=capacity;
    state.engine.stats.active=Math.floor(capacity*(fill??.25));state.auto.count=state.engine.stats.active;
  }
  const resetAuto=()=>{resetCount++;state.auto.controller.reset();};
  const bindings={state,$,document,MIB,MAX_USER_CEILING:20_000_000,automaticBufferBudget,capacityWithinBudget,nextAutomaticCapacity,
    navigator:{deviceMemory:8},matchMedia:()=>({matches:false}),backendMax:()=>maximum,estimatedBytes:(_,n)=>n*52,
    shortNumber:String,hasSource:()=>state.shapes.length>0,setTimeout:fn=>{scheduled.push(fn);return scheduled.length;},initialize,
    toast:text=>messages.push(text),notice:(...text)=>messages.push(text.join(' ')),backendFailure:async message=>failures.push(message),
    updateAutoUI:()=>{},updateEstimate:()=>{},capacityError:(_,n)=>Number.isSafeInteger(n)&&n>=256&&n<=maximum?null:'Invalid capacity',
    fatal:message=>failures.push(message),resetAuto,frameSettings:()=>({spawnCount:0,eraser:{enabled:false}}),
    telemetry:{record(){}},performance:{now:()=>clock+=1000/state.auto.target},
    autoLimits:()=>({min:1000,max:state.populationCeiling}),recoverPopulation:()=>null,renderStats:()=>{},setPaused:value=>state.paused=value};
  const fns=new Function(...Object.keys(bindings),capacitySource+applySource+advanceSource+toggleSource+
    '\nreturn {automaticCapacityBudget,automaticCapacityLimit,updateCapacityGrowthUI,queueCapacityGrowth,growAutomaticCapacity,applyPopulationCeiling,advance};')(...Object.values(bindings));
  async function drain(){
    while(scheduled.length)scheduled.shift()();
    for(let i=0;i<20&&state.capacityGrowth.growing;i++)await new Promise(resolve=>setImmediate(resolve));
    ok(!state.capacityGrowth.growing,'Queued growth settles without awaiting its own epoch');
  }
  return {state,document,$,nodes,scheduled,calls,messages,failures,resetCount:()=>resetCount,drain,...fns};
}

{
  const h=harness();
  // The application observes complete frames, then schedules capacity growth.
  for(let i=0;i<32;i++){h.state.promise=h.advance();await h.state.promise;}
  same(h.calls.length,0,'Completing the current epoch does not allocate recursively');
  same(h.scheduled.length,1,'Multiple headroom decisions coalesce into one queued resize');
  ok(h.state.capacityGrowth.pending&&!h.state.busy,'Growth is queued after the simulation releases its busy flag');
  await h.drain();
  same(h.calls.length,1,'One actual resize occurs after the epoch');
  ok(h.calls[0].capacity>2_000_000&&!h.calls[0].busy,'Playback can reserve above 2M outside an active epoch');
  same(h.state.engine.stats.active,2_000_000,'Growing the reservation retains the current live population instead of dropping to a tiny warm start');
  same(h.state.shapes.length,1,'Automatic reallocation retains the layout');
  same(h.state.tune.cache.size,0,'The old reservation calibration is invalidated after growth');
  same(h.state.capacityGrowth.pending,false,'Queued work is released');
}

for(const [name,alter] of [
  ['paused',h=>h.state.paused=true],['hidden',h=>h.document.hidden=true],['offscreen',h=>h.state.hostHidden=true],
  ['Auto off',h=>h.state.auto.enabled=false],['fixed maximum',h=>h.state.capacityGrowth.enabled=false],
  ['no emitter',h=>h.state.shapes=[]],['backend selection',h=>h.state.selecting=true],['benchmark',h=>h.state.benchmarking=true]
]){
  const h=harness();alter(h);h.queueCapacityGrowth({fps:30,p90WorkMs:10},2_000_000);
  same(h.scheduled.length,0,`${name} suppresses automatic allocation`);
}
{
  const h=harness();h.queueCapacityGrowth({fps:30,p90WorkMs:10},2_000_000);
  h.state.paused=true;await h.drain();
  same(h.calls.length,0,'Pausing after scheduling still cancels the pending allocation');
  same(h.state.capacityGrowth.pending,false,'A cancelled pending allocation can be scheduled later');
}
{
  const h=harness({maximum:2_000_000});h.queueCapacityGrowth({fps:30,p90WorkMs:10},2_000_000);
  same(h.scheduled.length,0,'A full device-limited reservation does not enter an allocation loop');
  ok(h.state.capacityGrowth.reason.includes('bound'),'The visible explanation distinguishes a storage bound from an FPS limit');
}

{
  const h=harness({initializeHook:({capacity})=>{if(capacity>2_000_000)throw Error('Test allocation failure');}});
  await h.growAutomaticCapacity(next);
  same(h.calls.map(c=>c.capacity),[next,2_000_000],'A failed larger allocation restores the previous reservation');
  same(h.state.engine.stats.active,2_000_000,'Recovery retains the previous live population');
  same(h.state.capacityGrowth.blockedAt,2_000_000,'The failed reservation establishes a recovery ceiling');
  h.queueCapacityGrowth({fps:30,p90WorkMs:10},2_000_000);
  same(h.scheduled.length,0,'The same failed growth is not retried every frame');
  same(h.failures.length,0,'Successful reservation recovery does not trigger backend failure');
  h.$('auto-capacity').checked=true;h.$('auto-capacity').onchange();
  same(h.state.capacityGrowth.blockedAt,0,'Explicitly enabling growth clears the allocation failure ceiling');
  same(h.state.capacityGrowth.reason,'','Retry removes stale growth status');
  ok(h.resetCount()>0,'Re-enabling growth clears old frame samples');
}
{
  const h=harness({initializeHook:()=>{throw Error('Test device lost');}});
  await h.growAutomaticCapacity(next);
  same(h.failures.length,1,'Failed restoration delegates once to backend recovery');
  ok(!h.state.capacityGrowth.growing&&!h.state.capacityGrowth.pending,'Device failure releases capacity transition flags');
}

{
  const h=harness();await h.applyPopulationCeiling();
  same(h.state.capacityGrowth.enabled,false,'Apply pins even an already applied maximum');
  same(h.calls.length,0,'Pinning the same reservation does not restart it');
  h.queueCapacityGrowth({fps:30,p90WorkMs:10},2_000_000);
  same(h.scheduled.length,0,'An explicitly pinned maximum is never expanded by the controller');
}
{
  const h=harness();h.$('capacity').value='2100123';await h.applyPopulationCeiling();
  same(h.state.populationCeiling,2_100_123,'Apply uses the exact requested count');
  same(h.state.capacityGrowth.enabled,false,'Applying a different maximum disables automatic storage growth');
  same(h.state.auto.enabled,true,'A fixed storage maximum still permits FPS-based live-population tuning');
  h.updateCapacityGrowthUI();
  ok(!h.$('auto-capacity').checked&&h.$('capacity-auto-note').textContent.includes('Fixed maximum'),'Controls show that the maximum is fixed');
}
{
  const h=harness({initializeHook:({capacity})=>{if(capacity!==2_000_000)throw Error('Test user allocation failure');}});
  h.$('capacity').value='2100123';await h.applyPopulationCeiling();
  same(h.state.populationCeiling,2_000_000,'A failed manual change restores the original ceiling');
  same(h.state.capacityGrowth.enabled,true,'A failed manual change restores the original automatic-growth preference');
}
{
  const h=harness();h.updateCapacityGrowthUI();
  const text=h.$('capacity-auto-note').textContent;
  ok(text.includes('device limits')&&text.includes('MiB buffer budget'),'The automatic bound is visible beside the population control');
  h.state.changing=true;h.updateCapacityGrowthUI();
  ok(h.$('auto-capacity').disabled,'The growth control is disabled during a storage change');
}

// Run the application's real preflight and chooseCompute recursion. Trial
// results are controlled; resource fitting and fallback decisions are not.
function selectionHarness({ceiling=2_000_000,deviceMemory=8,gpu=false,webgl=false,failGPU=false,failCPU=false,pinned=false}={}){
  const nodes=new Map(),trials=[],disposed=[];
  const $=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
  const configs=Object.fromEntries(['gpu','webgl','cpu','hybrid'].map(mode=>[mode,{drawLimit:2147483647,renderMode:'points',substeps:2}]));
  const state={mode:gpu?'gpu':webgl?'webgl':'cpu',requestedMode:'auto',populationCeiling:ceiling,configs,
    settings:structuredClone(DEFAULTS),auto:{target:30},capacityGrowth:{enabled:!pinned,pending:false,growing:false,blockedAt:0,reason:''},
    tune:{cache:new Map(),record:null,results:[],status:'',running:false,cancel:false},failed:new Set(),shapes:[{}],
    probe:{available:gpu,fallback:false,adapter:{limits:{maxStorageBufferBindingSize:1024*MIB,maxBufferSize:1024*MIB,maxComputeWorkgroupsPerDimension:65535}}},
    glProbe:{available:webgl,software:false},engine:{stats:{active:ceiling},async destroy(){disposed.push('old engine');}}};
  const bindings={state,$,MIB,MAX_USER_CEILING:20_000_000,automaticBufferBudget,capacityWithinBudget,nextAutomaticCapacity,
    bytesForGPU,bytesForCPU,bytesForWebGL,bytesForClassic:()=>{throw Error('Unexpected classic scene');},
    resolveWorkers:(s,n)=>Math.max(1,Math.min(8,s.cpuWorkers||8,Math.floor(n/256))),
    navigator:{deviceMemory,hardwareConcurrency:8},matchMedia:()=>({matches:false}),shortNumber:String,
    computeCandidates,fastestMeasured,document:{hidden:false},particleCanvas:{width:800,height:450},resize:()=>{},
    computeSignature:()=>JSON.stringify({ceiling:state.populationCeiling,mode:state.mode}),
    currentSettings:()=>({...state.settings,...state.configs[state.mode]}),copy:structuredClone,
    hasSource:()=>true,createComputeEngine:()=>{throw Error('The controlled trial runner must supply outcomes');},
    updateTunerUI:()=>{},telemetry:{reset(){}},
    runGPUFirstTrials:async options=>{
      trials.push({ceiling:options.maxCount,candidates:options.candidates.map(p=>({...p})),budget:options.budget});
      const graphics=options.candidates.filter(p=>p.mode==='gpu'||p.mode==='webgl');
      const selected=graphics.length?graphics:options.candidates.filter(p=>p.mode==='cpu');
      return selected.map(profile=>(profile.mode==='cpu'?failCPU:failGPU)?{...profile,ok:false,reason:'Test initialization failure'}:
        {...profile,ok:true,p90:10,median:9,population:options.maxCount,confirmedCount:options.maxCount});
    }};
  const functions=new Function(...Object.keys(bindings),resourceSource+selectionSource+
    '\nreturn {chooseCompute,fitAutomaticReservation,automaticCapacityBudget,estimatedBytes};')(...Object.values(bindings));
  return {state,trials,disposed,...functions};
}
{
  const h=selectionHarness({deviceMemory:1});
  const winner=await h.chooseCompute();
  ok(winner?.mode==='cpu','CPU-only low-memory startup still finds a compatible engine');
  ok(h.state.populationCeiling<2_000_000&&h.state.populationCeiling>=256,'Automatic startup reduces the visible reservation to fit the CPU allowance');
  ok(h.trials[0].candidates.every(p=>h.estimatedBytes(p.mode,h.state.populationCeiling,{...h.state.settings,cpuWorkers:p.workers})<=h.automaticCapacityBudget()),'Every offered CPU profile fits the same explicit allowance used by growth');
  same(h.trials[0].ceiling,h.state.populationCeiling,'The reservation shown by the application is the reservation actually tested');
}
{
  const h=selectionHarness({ceiling:20_000_000,gpu:true,webgl:true,failGPU:true});
  const winner=await h.chooseCompute();
  same(h.trials.length,2,'Failed GPUs receive one smaller-reservation CPU fallback pass');
  ok(h.trials[0].candidates.every(p=>p.mode==='gpu'||p.mode==='webgl'),'Oversized CPU profiles are excluded from the first full GPU reservation');
  ok(h.trials[1].candidates.every(p=>p.mode==='cpu'),'Fallback reruns only the CPU profiles');
  ok(h.trials[1].ceiling<h.trials[0].ceiling&&h.trials[1].ceiling===h.state.populationCeiling,'CPU fallback applies its smaller visible reservation');
  ok(winner?.mode==='cpu'&&h.state.tune.record.winner.mode==='cpu','The recursive CPU fallback becomes the selected record');
  same(h.disposed.length,1,'The previous large engine is released once across the retry');
}
{
  const h=selectionHarness({ceiling:20_000_000,gpu:true,webgl:true,failGPU:true,failCPU:true});
  same(await h.chooseCompute(),null,'An unsuccessful CPU recovery does not manufacture a winner');
  same(h.trials.length,2,'Failed CPU recovery does not recurse or retry indefinitely');
  same(h.state.tune.running,false,'Both failure stages release the selection-running flag');
}
{
  const h=selectionHarness({ceiling:20_000_000,gpu:true,webgl:true,failGPU:true,pinned:true});
  same(await h.chooseCompute(),null,'A pinned oversized reservation requires an explicit user change when no backend succeeds');
  same(h.state.populationCeiling,20_000_000,'Automatic failure recovery does not silently change a user-pinned maximum');
  same(h.trials.length,1,'A manual ceiling does not enter smaller-capacity retries');
}

function postTrialHarness({pinned=false,failCPU=false}={}){
  const gpu={id:'gpu',mode:'gpu',workers:0,ok:true,p90:5,confirmedCount:1_000_000};
  const cpu={id:'cpu-1',mode:'cpu',workers:1,ok:true,p90:8,confirmedCount:500_000};
  const state={settings:{},capacityGrowth:{enabled:!pinned},tune:{cache:new Map(),record:null},failed:new Set(),populationCeiling:20_000_000,
    changing:false,selecting:false,engine:null};
  const attempts=[],cleaned=[];let selections=0;
  const bindings={state,fallbackProfiles,
    chooseCompute:async()=>{
      const profile=selections++===0?gpu:cpu;
      if(profile===cpu)state.populationCeiling=10_000_000;
      state.tune.record={key:String(selections),winner:profile,eligibleProfiles:[profile],results:[profile]};
      return profile;
    },
    initialize:async mode=>{
      attempts.push(mode);state.engine={async destroy(){cleaned.push(mode);}};
      if(mode==='gpu'||failCPU)throw Error(mode+' failed after trial');
    },notice:()=>{},updateTunerUI:()=>{},updateEstimate:()=>{},syncPause:()=>{},drainPendingDemo:()=>{}};
  const selectBackend=new Function(...Object.keys(bindings),backendSource+'\nreturn selectBackend;')(...Object.values(bindings));
  return {state,attempts,cleaned,selections:()=>selections,selectBackend};
}
{
  const h=postTrialHarness();
  same(await h.selectBackend('auto'),'cpu','A post-trial GPU initialization failure can use the refitted CPU fallback');
  same(h.attempts,['gpu','cpu'],'The retry initializes each selected engine once');
  same(h.selections(),2,'A post-trial failure makes exactly one fresh selection pass');
  same(h.cleaned,['gpu'],'The failed GPU is released before its replacement starts');
  same(h.state.selecting,false,'Successful post-trial recovery releases selection state');
}
{
  const h=postTrialHarness({failCPU:true});
  await assert.rejects(h.selectBackend('auto'),/cpu failed after trial/);checks++;
  same(h.selections(),2,'Failed fallback initialization does not start a third selection pass');
  same(h.state.selecting,false,'Failed bounded recovery still releases selection state');
}
{
  const h=postTrialHarness({pinned:true});
  await assert.rejects(h.selectBackend('auto'),/gpu failed after trial/);checks++;
  same(h.selections(),1,'A pinned reservation does not trigger a refitted post-trial retry');
  same(h.state.populationCeiling,20_000_000,'Post-trial failure keeps the pinned maximum exact');
}

console.log(JSON.stringify({ok:true,checks,scope:'Deterministic automatic-capacity policy and actual application transition checks: beyond 2M, completed-frame headroom, byte/device bounds, asynchronous growth, manual ceilings and allocation recovery. No browser, GPU allocation or physical-device speed claim.'},null,2));
