import {DemoTelemetry} from './demo-telemetry.js';
import {computeCandidates,fastestMeasured,runGPUFirstTrials} from './compute-tuner.js';
import {ClassicEngine,bytesForClassic} from './classic-engine.js';
import {W,H,TYPE,MAX_SHAPES,DEFAULTS,scenePreset,shape,endpoints,pointSegment,clamp,shortNumber,bytesForGPU,bytesForCPU,PLATE,chladniField,hasSource,plateInside,wrapAxis,minimumImage} from './common.js';
import {plateField,getPlateModel,plateInfo,normalizePlateSettings} from './plate-modes.js';
import {GPUEngine} from './gpu-engine.js';
import {CPUEngine,CPUWorkerClient,resolveWorkers} from './cpu-engine.js';
import {HybridEngine} from './hybrid-engine.js';
import {WebGL2Engine,bytesForWebGL} from './webgl-engine.js';
import {AutoPopulation,FramePacer} from './auto-population.js';
import {warmPopulation,restartPopulation,recoverPopulation,fallbackProfiles} from './runtime-policy.js';
import {installPlayerAccessibility} from './player-accessibility.js';
import {normalizeWaterfallScene} from './waterfall-policy.js';
import {automaticBufferBudget,capacityWithinBudget,nextAutomaticCapacity} from './capacity-policy.js';

const $=id=>document.getElementById(id),copy=x=>JSON.parse(JSON.stringify(x));
// One applied reservation. Auto may grow it; Apply pins the user's chosen size.
// Device and explicit-buffer limits bound allocations, not a second live target.
const START_CEILING=matchMedia('(pointer: coarse)').matches?100_000:2_000_000;
const MAX_USER_CEILING=20_000_000;
const MIB=1048576;

const telemetry=new DemoTelemetry();
const state={
  capacityGrowth:{enabled:true,pending:false,growing:false,blockedAt:0,reason:''},
  tune:{running:false,cancel:false,cache:new Map(),results:[],record:null,status:'Waiting for device probes',lastDraw:0},
  waterShapes:scenePreset(),galaxyShapes:[],commands:[],pourRemainder:0,clearNext:false,lastPour:{x:800,y:450},comparisons:[],tour:false,tourAt:0,coreTrails:[[],[]],coreLastTime:-1,
  mode:'cpu',requestedMode:'auto',glProbe:null,failed:new Set(),recovering:false,selecting:false,initializationError:null,engine:null,probe:null,paused:matchMedia('(prefers-reduced-motion: reduce)').matches,busy:false,changing:false,benchmarking:false,cancelBench:false,
  promise:null,tool:'attract',scene:'cascade',shapes:scenePreset(),history:[],selected:-1,hover:-1,drag:null,
  settings:{...copy(DEFAULTS),demo:0,hybridShare:.15},populationCeiling:START_CEILING,
  configs:{hybrid:{drawLimit:2147483647,renderMode:'points',substeps:2},webgl:{drawLimit:2147483647,renderMode:'points',substeps:2},cpu:{drawLimit:2147483647,renderMode:'points',substeps:2},gpu:{drawLimit:2147483647,renderMode:'points',substeps:2}},
  auto:{enabled:true,target:30,min:1000,count:50000,controller:new AutoPopulation()},pacer:new FramePacer(),frames:[],lastComplete:0,lastSample:0,epoch:0,results:[],best:null,brush:10,pointer:{x:0,y:0},toastTimer:null
};
const overlay=$('overlay'),ctx=overlay.getContext('2d');
let particleCanvas=$('particles');
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function notice(message,details=''){
  const text=String(message||'');
  // Keep compiler logs available without pushing the whole simulation offscreen.
  $('notice-message').textContent=text.length>220?text.slice(0,217)+'…':text;
  $('notice-log').textContent=details|| (text.length>220?text:'');
  $('notice-details').hidden=!$('notice-log').textContent;
  $('notice-details').open=false;
  $('notice').hidden=!text;
}
function engineError(message,source){
  if(!source||source!==state.engine||source.destroyed)return;
  if(state.changing||state.selecting){state.initializationError??=String(message);return;}
  void backendFailure(String(message),source);
}
function fatal(message){state.paused=true;window.CASCADE_READY=false;window.CASCADE_BOOT_ERROR=String(message);syncPause();notice('The simulation stopped. Try the CPU recovery button below.',String(message));$('loading').hidden=true;window.parent.postMessage({type:'magic-error',message:String(message)},'*');}
function currentSettings(){
  const cfg=state.configs[state.mode],capacity=state.engine?.capacity||state.populationCeiling;
  const liveLimit=capacity;
  const target=state.auto.enabled?Math.min(liveLimit,state.auto.count):null;
  return {...state.settings,...cfg,
    fluid:state.mode==='webgl'||state.mode==='hybrid'||state.settings.demo||(state.mode==='cpu'&&resolveWorkers(state.settings,capacity)>1)?false:state.settings.fluid,
    flow:state.settings.demo?0:state.settings.flow,liveLimit,populationTarget:target,
    topUp:state.settings.demo===1?false:state.settings.demo===2?(state.auto.enabled&&state.settings.autoReplenish):state.auto.enabled,
    spawnCount:0,paint:{...state.settings.paint,enabled:false,kick:0},eraser:{...state.settings.eraser},
    dt:state.auto.enabled?1/Math.max(30,state.auto.target):1/60,mouse:{...state.settings.mouse}};
}
function frameSettings(){
  const s=currentSettings();
  if(state.clearNext){state.clearNext=false;return {...s,liveLimit:0,populationTarget:0,topUp:false,spawnCount:0};}
  const field=state.drag?.field?{kind:state.tool,p:state.pointer}:state.fieldPulse;
  if(field){state.fieldPulse=null;applyFieldSettings(s,field.kind,field.p);return s;}
  const command=state.commands.shift();
  if(command){
    if(command.erase)s.eraser={x:command.x,y:command.y,r:command.r,enabled:true};
    else{s.paint={x:command.x,y:command.y,r:command.r,enabled:true};s.spawnCount=command.count;s.topUp=false;}
  }else if(s.demo&&(state.drag?.painting||(s.demo===1&&s.autoPour))){
    const where=state.drag?.painting?state.pointer:state.lastPour;
    const n=s.pourRate*s.dt*s.experimentRate+state.pourRemainder;s.spawnCount=Math.floor(n);state.pourRemainder=n-s.spawnCount;
    s.paint={...where,r:s.brushRadius,enabled:true};s.topUp=false;
  }
  return s;
}
function resetAuto(){state.auto.controller.reset();state.pacer.reset();}
function autoLimits(){
  const capacity=state.engine?.capacity||state.populationCeiling;
  const hi=Math.max(1,Math.min(capacity,state.populationCeiling));
  return {min:Math.min(hi,Math.max(1,Math.floor(state.auto.min))),max:hi};
}
function updateAutoUI(){
  const a=state.auto,limits=autoLimits();
  $('auto-population').classList.toggle('active',a.enabled);$('auto-population').setAttribute('aria-pressed',String(a.enabled));
  $('auto-population').textContent=a.enabled?'Auto ON':'Auto OFF';$('target-fps').value=a.target;
  if(document.activeElement!==$('auto-min'))$('auto-min').value=a.min;
  let status=a.enabled?`${shortNumber(a.count)} target · ${a.controller.status}`:(state.settings.demo===1?'Off · pour rate controls the population':state.settings.demo===2?'Off · paint stars or stamp a blob':'Off · emission controls the population');
  if(a.enabled&&a.count>=limits.max&&a.controller.status.startsWith('At maximum'))status=state.capacityGrowth.enabled?
    (state.capacityGrowth.reason||`At ${shortNumber(limits.max)} reserved slots · checking storage headroom`):`At your ${shortNumber(limits.max)} ceiling · enable automatic growth to explore further`;
  if(a.enabled&&state.settings.demo===1&&(state.engine?.stats.active||0)<a.count*.9)status=`Filling ${shortNumber(a.count)} target at the pour rate` ;
  if(a.enabled&&state.paused)status='Paused · tuning is suspended';
  else if(a.enabled&&document.hidden)status='Hidden tab · tuning is suspended';
  else if(a.enabled&&!hasSource(state.settings,state.shapes))status='Draw a source to reach the requested population';
  if(a.enabled&&a.controller.lastDecision&&!state.paused){const d=a.controller.lastDecision;status+=` · ${d.p90WorkMs.toFixed(1)} ms work / ${(1000/a.target).toFixed(1)} ms budget`;}
  if(a.enabled&&state.drag?.field&&state.tool==='vacuum')status='Vacuum active · replenishment temporarily paused';
  $('auto-status').textContent=status;
  const alive=state.engine?.stats?.active||0;
  $('population-progress').textContent=a.enabled?`${shortNumber(alive)} live → ${shortNumber(a.count)} adaptive target / ${shortNumber(limits.max)} maximum`:`Manual population · ${shortNumber(alive)} live / ${shortNumber(limits.max)} maximum`;
  $('auto-ceiling').textContent=state.capacityGrowth.enabled?`Auto tunes live particles and grows the ${shortNumber(limits.max)}-slot reservation when completed frames have headroom.`:`Auto searches ${shortNumber(limits.min)}–${shortNumber(limits.max)} live particles. Your applied maximum is fixed.`;
  updateCapacityGrowthUI();
  $('flow').disabled=a.enabled;$('flow-out').textContent=a.enabled?'AUTO TOP-UP':Math.round(state.settings.flow*100)+'%';
  $('fixed-dt').textContent=`1 / ${a.enabled?Math.max(30,a.target):60} s`;
}
function setAuto(enabled){
  if(state.benchmarking||state.changing)return;
  state.auto.enabled=enabled;resetAuto();state.lastComplete=0;state.frames=[];
  if(enabled){const l=autoLimits();state.auto.count=clamp(Math.floor(state.engine?.stats.active||50000),l.min,l.max);}
  updateAutoUI();
}
function changeAutoMinimum(){
  const min=Number($('auto-min').value);
  if(!Number.isInteger(min)||min<1||min>state.populationCeiling){notice('Auto minimum must be a positive integer no greater than the population ceiling.');$('auto-min').value=state.auto.min;return;}
  state.auto.min=min;const l=autoLimits();state.auto.count=clamp(state.auto.count,l.min,l.max);resetAuto();updateAutoUI();
}
// Conservative explicit buffer accounting; deliberately excludes browser/driver/VRAM overhead.
function estimatedBytes(mode,n,s=state.settings,cfg=state.configs[mode]||state.configs.cpu){
  if(s.demo>=3){const workers=mode==='cpu'||mode==='hybrid'?resolveWorkers(s,n):0,gpuKind=s.hybridGPU||(state.probe?.available&&!state.probe.fallback?'gpu':'webgl');return bytesForClassic(n,s.demo,mode,workers,gpuKind);}
  if(mode==='gpu')return bytesForGPU(n,s.gridW,s.gridH);
  if(mode==='webgl')return bytesForWebGL(n);
  if(mode==='hybrid'){
    const cpu=Math.max(1,Math.floor(n*(s.hybridShare||.15))),gpu=n-cpu;
    return bytesForCPU(cpu,Math.min(cpu,cfg.drawLimit),s.gridW,s.gridH)+4*s.gridW*s.gridH*32+
      ((s.hybridGPU==='gpu'||(!s.hybridGPU&&state.probe?.available&&!state.probe.fallback))?bytesForGPU(gpu,s.gridW,s.gridH):bytesForWebGL(gpu));
  }
  return bytesForCPU(n,Math.min(n,cfg.drawLimit),s.gridW,s.gridH)+4*s.gridW*s.gridH*(resolveWorkers(s,n)-1);
}
function backendMax(mode,s=state.settings){
  const wg=mode==='gpu'||(mode==='hybrid'&&(s.hybridGPU==='gpu'||(!s.hybridGPU&&state.probe?.available&&!state.probe.fallback)));
  if(s.demo>=3){
    if(wg&&state.probe?.available){const l=state.probe.adapter.limits;return Math.min(10_000_000,Math.floor(l.maxStorageBufferBindingSize/32),Math.floor(l.maxBufferSize/32),128*l.maxComputeWorkgroupsPerDimension);}
    return 10_000_000;
  }
  if(mode==='cpu')return 10_000_000;
  if(mode==='webgl')return 20_000_000;
  if(mode==='hybrid'){
    return Math.min(20_000_000,wg?Math.floor(state.probe.adapter.limits.maxStorageBufferBindingSize/16/(1-(s.hybridShare||.15))):20_000_000);
  }
  if(mode==='gpu'&&state.probe?.available){const l=state.probe.adapter.limits;return Math.min(Math.floor(l.maxStorageBufferBindingSize/16),Math.floor(l.maxBufferSize/16),1024*l.maxComputeWorkgroupsPerDimension*256);}
  return 10_000_000;
}
function budgetMiB(mode,n,s=state.settings,cfg=state.configs[mode]){return Math.ceil(estimatedBytes(mode,n,s,cfg)/MIB*1.2+24);}
function automaticCapacityBudget(){
  return Math.max(automaticBufferBudget({coarse:matchMedia('(pointer: coarse)').matches,deviceMemory:navigator.deviceMemory}),state.allocationConsentBytes||0);
}
function automaticCapacityLimit(){
  const maximum=Math.min(MAX_USER_CEILING,backendMax(state.mode));
  const limit=capacityWithinBudget({maximum,budgetBytes:automaticCapacityBudget(),bytesFor:n=>estimatedBytes(state.mode,n)});
  return state.capacityGrowth.blockedAt?Math.min(limit,state.capacityGrowth.blockedAt):limit;
}
function fitAutomaticReservation(profiles){
  if(!state.capacityGrowth.enabled)return;
  const fits=profiles.filter(p=>!p.software).map(profile=>{
    const s={...state.settings,cpuWorkers:Math.max(1,profile.workers||1)};
    return {mode:profile.mode,limit:capacityWithinBudget({maximum:Math.min(MAX_USER_CEILING,backendMax(profile.mode,s)),budgetBytes:automaticCapacityBudget(),bytesFor:n=>estimatedBytes(profile.mode,n,s)})};
  }).filter(p=>p.limit>=256);
  const graphics=fits.filter(p=>p.mode==='gpu'||p.mode==='webgl');
  const preferred=graphics.length?graphics:fits;
  if(!preferred.length)return;
  const next=Math.min(state.populationCeiling,Math.max(...preferred.map(p=>p.limit)));
  if(next<state.populationCeiling){
    state.populationCeiling=next;state.tune.cache.clear();
    state.capacityGrowth.reason=`Storage adjusted to ${shortNumber(next)} slots for the available compute and buffer budget.`;
  }
}
function updateCapacityGrowthUI(){
  const growth=state.capacityGrowth,control=$('auto-capacity');if(!control)return;
  control.checked=growth.enabled;control.disabled=state.changing||state.selecting||state.benchmarking||growth.growing;
  const limit=automaticCapacityLimit();
  $('capacity-auto-note').textContent=growth.enabled?(growth.reason||`Automatic storage · up to ${shortNumber(limit)} slots within device limits and a ${(automaticCapacityBudget()/MIB).toFixed(0)} MiB buffer budget.`):'Fixed maximum · Apply sets this ceiling. Enable automatic growth to explore further.';
}
function queueCapacityGrowth(decision,active){
  const growth=state.capacityGrowth;
  if(!growth.enabled||growth.pending||growth.growing||state.changing||state.selecting||state.benchmarking||state.recovering||!state.auto.enabled||state.paused||document.hidden||state.hostHidden||!hasSource(state.settings,state.shapes))return;
  const capacity=state.engine?.capacity||0,maximum=automaticCapacityLimit();
  if(maximum<=capacity){growth.reason=growth.blockedAt?'Storage growth stopped after an allocation failed. Current reservation retained.':`Auto storage bound reached · ${shortNumber(capacity)} slots. Apply a larger maximum to change the buffer allowance.`;return;}
  const next=nextAutomaticCapacity({capacity,active,count:state.auto.count,fps:decision.fps,workMs:decision.p90WorkMs,target:state.auto.target,maximum});
  if(!next)return;
  growth.pending=true;
  // Run after this epoch and its promise finish; initialize waits on that promise.
  setTimeout(()=>{void growAutomaticCapacity(next);},0);
}
async function growAutomaticCapacity(next){
  const growth=state.capacityGrowth;growth.pending=false;
  if(!growth.enabled||growth.growing||!state.auto.enabled||state.paused||document.hidden||state.hostHidden||state.busy||state.changing||state.selecting||state.recovering||state.benchmarking||next<=state.populationCeiling)return;
  const previous=state.populationCeiling,active=Math.min(previous,state.engine?.stats?.active||state.auto.count),mode=state.mode;
  if(next>automaticCapacityLimit())return;
  growth.growing=true;growth.reason=`Growing storage to ${shortNumber(next)} slots`;
  try{
    await initialize(mode,next,active/next);
    growth.reason='';
    state.tune.cache.clear();
    toast(`Storage grew to ${shortNumber(next)} slots. Population continues to adapt.`);
  }catch(error){
    growth.blockedAt=previous;growth.reason='Storage growth stopped after an allocation failed. Current reservation retained.';
    state.populationCeiling=previous;
    try{await initialize(mode,previous,active/previous);notice('Using the previous storage size after a larger allocation failed.',String(error.message||error));}
    catch(recovery){await backendFailure(`Storage recovery: ${recovery.message||recovery}`,state.engine);}
  }finally{growth.growing=false;updateCapacityGrowthUI();updateAutoUI();}
}
function capacityError(mode,n,s=state.settings){
  if(!Number.isSafeInteger(n)||n<256||n>MAX_USER_CEILING)return `Enter a whole number between 256 and ${MAX_USER_CEILING.toLocaleString()} particles.`;
  const max=backendMax(mode,s);
  if(n>max)return `${mode.toUpperCase()} ${state.settings.demo>=3?'global-neighborhood mode':'backend'} supports at most ${max.toLocaleString()} reserved slots in this build. Try a different backend, or a lower ceiling.`;
  const predicted=estimatedBytes(mode,n,s);
  if(!Number.isFinite(predicted)||predicted>8*1024*MIB)return 'This allocation exceeds the 8 GiB safety bound for this demo.';
  return null;
}
async function applyPopulationCeiling(){
  if(state.changing||state.benchmarking||state.selecting)return;
  const n=Number($('capacity').value),error=capacityError(state.mode,n);
  if(error){notice(error);updateEstimate();return;}
  if(n===state.populationCeiling&&state.engine?.capacity===n){state.capacityGrowth.enabled=false;updateAutoUI();toast('Maximum fixed at the applied size.');return;}
  const estimate=estimatedBytes(state.mode,n),soft=matchMedia('(pointer: coarse)').matches?64:256;
  if(estimate/MIB>soft){
    const ok=globalThis.confirm(`Reserve ${n.toLocaleString()} particle slots?\n\nEstimated explicit buffers: ${(estimate/MIB).toFixed(0)} MiB, plus browser/driver overhead. This can exhaust device memory. The simulation restarts; your drawn scene remains. Continue?`);
    if(!ok){$('capacity').value=state.populationCeiling;updateEstimate();return;}
  }
  state.allocationConsentBytes=Math.max(state.allocationConsentBytes||0,estimate*1.25);
  const previous=state.populationCeiling;
  const previousAutoGrowth=state.capacityGrowth.enabled;
  state.capacityGrowth.enabled=false;state.capacityGrowth.reason='';
  try{
    await initialize(state.mode,n);
    toast(`${shortNumber(n)} ceiling applied; Auto is free to ramp toward it.`);
  }catch(e){
    state.populationCeiling=previous;
    state.capacityGrowth.enabled=previousAutoGrowth;
    notice('Unable to allocate the requested ceiling. Try a smaller number or another backend.',String(e.message||e));
    $('capacity').value=previous;updateEstimate();
    try{await initialize(state.mode,previous);}catch(recover){fatal(`Recovery failed: ${recover.message||recover}`);}
  }
}
async function selectBackend(requested='auto',exclude=null,forceTune=false){
  if(state.changing||state.selecting)throw Error('A backend change is already in progress.');
  state.selecting=true;state.requestedMode=requested;
  let profiles=[{mode:requested,workers:state.settings.cpuWorkers,share:state.settings.hybridShare,gpuKind:state.settings.hybridGPU}];
  const reasons=[];let refitted=false;
  try{
    if(requested==='auto'){
      if(forceTune&&!exclude)state.failed.clear();
      const choice=await chooseCompute(exclude,forceTune);
      profiles=fallbackProfiles(state.tune.record,choice);
      if(!profiles.length)throw Error('No tested or untested compatible engine fits the current reservation. Reduce the maximum population, or use CPU recovery. Details are in Compute.');
    }else{state.tune.status='Manual selection · Auto is available in Compute';updateTunerUI();}
    for(let profileIndex=0;profileIndex<profiles.length;profileIndex++){
      const profile=profiles[profileIndex];
      const mode=profile.mode;
      if(mode===exclude||(requested==='auto'&&state.failed.has(mode)))continue;
      try{
        if(requested==='auto'){
          state.settings.cpuWorkers=Math.max(1,profile.workers||1);state.settings.hybridShare=profile.share||.15;state.settings.hybridGPU=profile.gpuKind||null;
        }
        await initialize(mode);
        if(state.initializationError)throw Error(state.initializationError);
        if(reasons.length)notice(`Now running ${mode==='webgl'?'WebGL2 GPU':mode==='gpu'?'WebGPU':'CPU'}. A different backend could not start.`,reasons.join('\n\n'));
        return mode;
      }catch(e){
        reasons.push(`${mode.toUpperCase()}: ${e.message}`);state.failed.add(mode);
        if(state.tune.record?.winner?.mode===mode){state.tune.cache.delete(state.tune.record.key);state.tune.record.winner=null;state.tune.status='Tested winner could not initialize at the full ceiling; using a compatible fallback.';}
        // Detach the failed engine before waiting for its cleanup. Delayed
        // errors from that engine must not stop or reinitialize its replacement.
        const failed=state.engine;state.engine=null;
        if(failed)await failed.destroy().catch(()=>{});
        if(requested==='auto'&&state.capacityGrowth.enabled&&!refitted&&profileIndex===profiles.length-1){
          refitted=true;
          const fallback=await chooseCompute(exclude,true);
          profiles.push(...fallbackProfiles(state.tune.record,fallback));
        }
      }
    }
    throw Error(reasons.join('\n\n')||'No working backend was found.');
  }finally{state.selecting=false;updateTunerUI();updateEstimate();syncPause();drainPendingDemo();}
}
async function backendFailure(message,source=state.engine){
  if(source!==state.engine||source?.destroyed||state.recovering)return;
  if(state.changing||state.selecting){state.initializationError??=message;return;}
  if(state.requestedMode!=='auto'){fatal(message);return;}
  state.recovering=true;state.failed.add(state.mode);const old=state.mode,paused=state.paused;setPaused(true);
  try{
    const selected=await selectBackend('auto',old,true);
    notice(`Fallback active: ${selected==='webgl'?'WebGL2 GPU':selected==='gpu'?'WebGPU':'CPU'} is running. Your scene is preserved; particles restarted.`,message);
    setPaused(paused);
  }catch(e){fatal(e.message);}finally{state.recovering=false;syncPause();drainPendingDemo();}
}
function replaceCanvas(){const next=document.createElement('canvas');next.id='particles';next.setAttribute('aria-label','Rendered particles');particleCanvas.replaceWith(next);particleCanvas=next;resize();}
function resize(){
  const r=$('stage').getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
  const fitW=Math.min(r.width,r.height*W/H),fitH=fitW*H/W;
  for(const c of [particleCanvas,overlay,...document.querySelectorAll('.hybrid-particles')]){c.style.width=fitW+'px';c.style.height=fitH+'px';c.style.left=(r.width-fitW)/2+'px';c.style.top=(r.height-fitH)/2+'px';}
  const w=Math.max(2,Math.round(fitW*dpr)),h=Math.max(2,Math.round(fitH*dpr));
  let resized=false;
  for(const c of [particleCanvas,overlay,...document.querySelectorAll('.hybrid-particles')])if(c.width!==w||c.height!==h){c.width=w;c.height=h;resized=true;}
  drawOverlay();
  // Resizing clears canvas contents. Repaint a paused state without advancing physics.
  if(resized&&state.paused&&!state.busy&&!state.changing&&!state.selecting&&!state.benchmarking&&state.engine){
    state.busy=true;state.promise=state.engine.redraw().catch(e=>fatal(e.message)).finally(()=>{state.busy=false;});
  }
}
new ResizeObserver(resize).observe($('stage'));
function updateControls(){
  const cfg=state.configs[state.mode];
  for(const b of document.querySelectorAll('[data-mode]'))b.classList.toggle('active',b.dataset.mode===state.requestedMode);
  $('mode-gpu').disabled=!state.probe?.available;$('mode-gpu').title=state.probe?.reason||'WebGPU compute';$('mode-webgl').disabled=!state.glProbe?.available;
  if(document.activeElement!==$('capacity'))$('capacity').value=state.populationCeiling; $('draw-limit').value=cfg.drawLimit;
  $('render-mode').value=cfg.renderMode;$('substeps').value=cfg.substeps;
  $('gpu-options').hidden=false;$('cpu-options').hidden=state.mode!=='cpu'&&state.mode!=='hybrid';
  $('hybrid-share-row').hidden=state.mode!=='hybrid';$('worker-panel').hidden=state.mode!=='cpu'&&state.mode!=='hybrid';
  $('cpu-workers').value=state.settings.cpuWorkers;$('storage-policy').value=state.settings.storagePolicy;$('hybrid-share').value=state.settings.hybridShare;
  $('backend-badge').textContent=state.mode==='hybrid'?'CPU + GPU HYBRID':state.mode==='gpu'?'WEBGPU COMPUTE':state.mode==='webgl'?'WEBGL2 GPU':'CPU WORKER';
  $('stage-engine').textContent=state.mode==='hybrid'?`PARALLEL SHARDS / ${state.engine?.gpuKind?.toUpperCase()} + CPU`:state.mode==='gpu'?'COMPUTE + RENDER / WEBGPU':state.mode==='webgl'?'PHYSICS + RENDER / WEBGL2':`PHYSICS / CPU · RENDER / ${state.engine?.gl?'WEBGL2':'CANVAS2D'}`;
  $('engine-state').textContent=state.mode==='hybrid'?'PARALLEL SHARDS':state.mode==='cpu'?`${state.engine?.workerCount||1} WORKERS`:'GPU RESIDENT';
  $('compute-label').textContent=state.mode==='hybrid'?'SLOWER SIMULATION BRANCH':state.mode==='cpu'?'SLOWEST CPU WORKER':'GPU SIMULATION TIME';
  $('adapter-name').textContent=state.mode==='hybrid'?'Experimental CPU + GPU shards. Both must finish before publication. Memory bandwidth and rendering are shared; this can be slower than GPU alone.':state.mode==='webgl'?'GPU physics via WebGL2 transform feedback. '+(state.glProbe?.name||'')+(state.glProbe?.software?' · SOFTWARE RENDERER':''):state.mode==='gpu'?state.probe.name+(state.probe.fallback?' · SOFTWARE ADAPTER':''):'Worker-owned typed-array pools. '+(state.probe?.available?'WebGPU is also available.':state.probe?.reason||'');
  for(const [id,key,scale] of [['gravity','gravity',1],['flow','flow',100],['bounce','bounce',1],['pressure','pressure',1],['turnover','turnover',100],['wind','wind',1]]){
    $(id).value=state.settings[key]*scale;updateOutput(id);
  }
  $('physics-mode').value=currentSettings().fluid?'pressure':'ballistic';$('physics-mode').disabled=state.mode==='webgl'||state.mode==='hybrid'||(state.mode==='cpu'&&resolveWorkers(state.settings,state.engine?.capacity||state.populationCeiling)>1);$('pressure-controls').hidden=!currentSettings().fluid;$('webgl-physics-note').hidden=!$('physics-mode').disabled;
  $('pool-explanation').textContent=state.mode==='hybrid'?'Each CPU shard owns a pool; the GPU owns another population. Compound handles need a shard ID. No cross-shard particle forces are modeled.':state.mode==='cpu'&&state.settings.storagePolicy==='slots'?'Baseline: reusable holes with generations. Deletion does not move another particle, but updates scan reserved slots. Compare against the Magic Container on the same CPU.':state.mode==='webgl'?'WebGL2 compatibility path: fixed recyclable slots, GPU transform-feedback physics, and GPU lifecycle counts. Not sparse-set compaction; no external stable handles. Auto trims the working prefix, genuinely reducing simulation work.':state.mode==='gpu'?'Real GPU lifecycle: local prefix scans compact survivors, dead IDs return to a free stack, and births refill the dense suffix. No particle-state readback.':'Real CPU lifecycle: swap-remove a dead particle, repair the inverse map, advance its generation, and reuse the ID. Order is intentionally unstable.';
  updateExperimentUI();updateEstimate();syncPause();updateAutoUI();updateTunerUI();$('stage').classList.toggle('compute-only',cfg.renderMode==='off');
}
function updateEstimate(){
  const n=Number($('capacity').value),mode=state.mode;
  for(const b of document.querySelectorAll('[data-cap]'))b.classList.toggle('active',Number(b.dataset.cap)===n);
  const error=capacityError(mode,n);
  const applied=state.engine?.capacity===state.populationCeiling;
  const format=x=>Number(x).toLocaleString();
  $('capacity-ceiling').textContent=error||`${(estimatedBytes(mode,n)/MIB).toFixed(1)} MiB estimated explicit buffers (+ browser/driver overhead); backend supports up to ${format(backendMax(mode))} slots. Large allocations ask permission. No extra count sliders.`;
  $('population-limit-status').textContent=error?`Not applied · see Population for the resource limit.`:
    n===state.populationCeiling?`${format(state.populationCeiling)} maximum ${applied?'applied':'selected'}`:
    `Pending ${format(n)} · Set limit to apply`;
  $('population-limit-status').title=error||'Changing the maximum reserves buffers and restarts particles; the scene is kept.';
  $('apply-capacity').disabled=!!error||state.changing||state.selecting||state.benchmarking;
}

function syncPause(){$('pause').textContent=state.paused?'Run':'Pause';$('step').disabled=!state.paused||!state.engine||state.benchmarking||state.changing||state.selecting||state.recovering;}
async function initialize(mode=state.mode,capacity=null,fill=null){
  if(state.changing)throw Error('An engine change is already in progress.');
  const cfg=state.configs[mode],n=capacity??state.populationCeiling;
  const preflight=capacityError(mode,n);if(preflight)throw Error(preflight);
  if(mode==='webgl'&&!state.glProbe?.available)throw Error('WebGL2 is not available.');
  if(mode==='gpu'&&!state.probe?.available)throw Error(state.probe?.reason||'WebGPU unavailable.');
  const oldPaused=state.paused;state.changing=true;state.initializationError=null;
  $('loading-text').textContent=`Preparing ${shortNumber(n)} ${mode.toUpperCase()} slots`;$('loading').hidden=false;
  try{
    if(state.promise)await state.promise.catch(()=>{});
    const modeChanged=mode!==state.mode||!!state.engine?.classic!==(state.settings.demo>=3)||state.engine?.capacity!==n;state.mode=mode;
    if(modeChanged||!state.engine){
      if(state.engine)await state.engine.destroy();replaceCanvas();
      let engine;
      const report=message=>{setTimeout(()=>engineError(message,engine),0);};
      engine=createComputeEngine({mode,gpuKind:state.settings.hybridGPU},particleCanvas,report);
      state.engine=engine;
    }
    const measured=state.requestedMode==='auto'&&state.tune.record?.key===computeSignature()?state.tune.record:null;
    const warm=warmPopulation({capacity:n,coarse:matchMedia('(pointer: coarse)').matches,target:state.auto.target,mode,demo:state.settings.demo,workers:resolveWorkers(state.settings,n),gpuKind:state.settings.hybridGPU,share:state.settings.hybridShare,measurement:measured});
    const s={...currentSettings(),fill:(fill??warm/n)};
    s.liveLimit=n;
    s.populationTarget=null;s.paint.enabled=state.settings.demo===1&&fill===null;s.paint.x=800;s.paint.y=450;s.paint.r=36;s.paint.kick=0;s.eraser.enabled=false;s.spawnCount=0;
    const stats=await state.engine.initialize(n,s,state.shapes,budgetMiB(mode,n));if(state.initializationError)throw Error(state.initializationError);
    state.populationCeiling=n;const limits=autoLimits();state.auto.count=clamp(Math.floor(stats.active||50000),limits.min,limits.max);resetAuto();
    state.coreTrails=[[],[]];state.coreLastTime=-1;state.tourAt=8;
    telemetry.reset();state.frames=[];state.lastComplete=0;state.epoch=0;state.lastSample=0;
    updateControls();renderStats(stats);notice(mode==='gpu'&&state.probe.fallback?'Software WebGPU adapter: compute and rendering execute, but these timings are not physical-GPU performance.':'');
    const initial=await state.engine.step(currentSettings(),state.shapes,{sample:true});state.epoch++;
    if(state.initializationError)throw Error(state.initializationError);renderStats(initial);drawOverlay();
    window.CASCADE_READY=true;delete window.CASCADE_BOOT_ERROR;window.parent.postMessage({type:'magic-ready',demo:state.settings.demo},'*');
  }finally{state.changing=false;state.paused=oldPaused;$('loading').hidden=true;syncPause();updateEstimate();drainPendingDemo();}

}
function setPaused(value){state.paused=value;state.lastComplete=0;state.frames=[];resetAuto();syncPause();updateAutoUI();if(state.engine?.stats)renderStats(state.engine.stats);}
async function advance(sample=false){
  if(!state.engine||state.busy||state.changing||state.selecting||state.recovering)return;
  state.busy=true;
  try{
    const settings=frameSettings();const edited=settings.spawnCount>0||settings.eraser.enabled;
    const result=await state.engine.step(settings,state.shapes,{sample:sample||edited});state.epoch++;
    const now=performance.now();telemetry.record(result,state.lastComplete?now-state.lastComplete:null,now);if(state.lastComplete){
      const intervalMs=now-state.lastComplete;
      if(state.auto.enabled&&!state.paused&&!document.hidden&&!state.benchmarking&&!(state.drag?.field&&state.tool==='vacuum')){
        const limits=autoLimits(),decision=state.auto.controller.observe({intervalMs,workMs:result.completionMs||0,count:state.auto.count,...limits,target:state.auto.target});
        if(decision&&(decision.count<state.auto.count||result.active>=state.auto.count*.90)){
          state.auto.count=decision.count;queueCapacityGrowth(decision,result.active);
        }
      }
      state.frames.push(intervalMs);if(state.frames.length>45)state.frames.shift();}state.lastComplete=now;
    const recovery=recoverPopulation({enabled:state.auto.enabled,count:state.auto.count,...autoLimits(),target:state.auto.target,workMs:result.completionMs});
    if(recovery!==null){
      state.auto.count=recovery;resetAuto();state.auto.controller.status='Recovering from a slow step';
      toast(`Reducing to ${shortNumber(recovery)} particles to recover the frame budget.`);
    }else if(result.completionMs>3000){setPaused(true);notice('Paused after a very slow completed step. Turn Auto on to reduce live population, choose another compute mode, or lower the draw budget.');}
    if(edited)$('paint-status').textContent=`Requested ${shortNumber(settings.spawnCount||0)} new points · ${shortNumber(result.born||0)} born · ${shortNumber(result.dead||0)} deleted this epoch. Capped by the active limit.`;
    renderStats(result);updateAutoUI();return result;
  }finally{state.busy=false;}
}
function renderStats(s){
  if(!s)return;
  recordSceneStats(s);
  $('stat-live').textContent=shortNumber(s.active||0);$('stat-live').title=(s.active||0).toLocaleString();
  $('stat-capacity').textContent=`${shortNumber(state.engine.capacity)} limit · ${((s.active||0)/state.engine.capacity*100).toFixed(1)}% live`;
  $('stat-drawn').textContent=shortNumber(s.drawn||0);
  $('stat-sampling').textContent=s.drawn===0?'Rendering disabled':s.drawn<s.active?`Every ${s.stride||Math.ceil(s.active/s.drawn)}th dense particle`:(state.settings.demo===2?'All live stars · wraparound view':'All live particles submitted');
  const fps=state.frames.length?1000*state.frames.length/state.frames.reduce((a,b)=>a+b,0):null;
  $('stat-fps').textContent=fps?fps.toFixed(1):'—';
  $('stat-speed').textContent=state.paused?'Paused at an epoch boundary':fps?`${(fps*currentSettings().dt*(state.settings.demo?state.settings.experimentRate:1)).toFixed(2)}× real-time · ${state.auto.enabled?state.auto.target:60} Hz steps`:'Waiting for completed frames';
  $('stat-compute').textContent=Number.isFinite(s.completionMs)?s.completionMs.toFixed(1)+' ms':'—';
  $('compute-label').textContent='COMPLETE STEP';
  $('stat-render').textContent=state.mode==='hybrid'?`CPU ${s.cpuMs?.toFixed(1)||'—'} ms · GPU ${s.gpuMs?.toFixed(1)||'—'} ms; overlap, not a sum`:state.mode==='webgl'?(state.engine.ext?'Optional GPU timer · completed FPS includes rendering':'GPU timer unavailable · FPS uses completed work'):state.mode==='gpu'?(state.engine.timestamps?`GPU render ${s.renderMs?.toFixed(2)??'—'} ms · sampled timestamps`:'Timestamp queries unavailable; see completed-step tests'):`Slowest of ${s.workers||1} workers; transfer/render excluded`;
  $('compute-split').textContent=state.mode==='hybrid'?`${shortNumber(s.cpuActive||0)} CPU + ${shortNumber(s.gpuActive||0)} GPU · ${s.workers||1} CPU workers`:state.mode==='cpu'?`${s.workers||1} workers · ${state.settings.storagePolicy==='slots'?'hole baseline':'Magic Containers'} · ${shortNumber(s.visited||0)} storage slots visited`:'';
  $('stat-memory').textContent=((s.bytes||0)/1048576).toFixed(1)+' MiB';
  $('stat-memory-note').textContent=state.mode==='webgl'?'48 B / slot + GPU free-rank tree; renderer is extra':state.mode==='gpu'?'52 B / slot + grid and fixed buffers':'Pools + render staging estimate; renderer overhead is extra';
  $('pool-live').textContent=shortNumber(s.active||0);$('pool-free').textContent=shortNumber(s.free||0);
  $('pool-born').textContent=shortNumber(s.born||0);$('pool-dead').textContent=shortNumber(s.dead||0);$('pool-layout-label').textContent=state.mode==='webgl'||(state.mode==='cpu'&&state.settings.storagePolicy==='slots')?'live slots (not packed)':state.mode==='hybrid'?'live across shards':'packed live slots';$('pool-free-label').textContent=state.mode==='webgl'?'inactive / recyclable slots':'reusable IDs';
  $('bar-live').style.width=(s.active/state.engine.capacity*100)+'%';$('bar-retired').style.width=((s.retired||0)/state.engine.capacity*100)+'%';
  if(state.settings.demo>=3)renderClassicStats(s);
  renderPerformance();
  $('epoch-label').textContent=`EPOCH ${state.epoch.toLocaleString()}`;$('stage-clock').textContent=`t = ${(s.time||0).toFixed(2)} ${state.settings.demo?'model units':'s'}`;
}
function frame(now){
  requestAnimationFrame(frame);if(!state.hostHidden){drawOverlay();if(document.querySelector('[data-page=performance]:not([hidden])'))renderPerformance();}
  if(!state.engine||state.paused||state.busy||state.changing||state.selecting||state.recovering||state.benchmarking||document.hidden||state.hostHidden)return;
  if(state.auto.enabled&&!state.pacer.ready(now,state.auto.target))return;
  if(state.settings.demo===1&&state.tour&&(state.engine.stats.time||0)>=state.tourAt){const pairs=platePresetPairs(),i=pairs.findIndex(p=>p[0]===state.settings.modeN&&p[1]===state.settings.modeM);setPlateMode(...pairs[(i+1)%pairs.length]);state.tourAt=(state.engine.stats.time||0)+8;}
  const sample=now-state.lastSample>300;if(sample)state.lastSample=now;
  const source=state.engine;state.promise=advance(sample).catch(e=>{setTimeout(()=>engineError(String(e.message||e),source),0);});
}
function pushHistory(){state.history.push(copy(state.shapes));if(state.history.length>40)state.history.shift();}
function undo(){if(state.history.length){state.shapes=state.history.pop();state.selected=-1;toast('Scene edit undone');}}
const toolHints={move:'Drag an object to move it. Delete removes the selected object.',wall:'Drag to draw a collision surface. Particles slide, bounce, and flow over it.',source:'Drag to draw a source. New particles are born along this surface.',drain:'Drag to draw a drain. Contact deletes particles and recycles their IDs.',circle:'Drag from the center to set a boulder’s radius.',rotor:'Drag from the pivot to a paddle tip. The paddle rotates continuously.',force:'Hold to pull particles toward the pointer. Hold Shift to push them away.',erase:'Click a source, drain, or obstacle to remove it.'};
function setTool(tool){if(isFieldTool(tool)){setFieldTool(tool);return;}clearFieldButtons();if(state.settings.demo){setEditorTool(tool);return;}state.tool=tool;for(const b of document.querySelectorAll('[data-tool]'))b.classList.toggle('active',b.dataset.tool===tool);$('tool-hint').textContent=state.settings.demo===1?'Drag to scatter the grains. Hold Shift to attract. Change the mode to reshape the pattern.':state.settings.demo===2?'Gold and blue track star origins. Use zoom to follow escaping tails; restart to replay.':toolHints[tool];overlay.style.cursor=tool==='move'?'grab':tool==='erase'?'not-allowed':'crosshair';}
function point(event){const r=overlay.getBoundingClientRect();let x=clamp((event.clientX-r.left)/r.width*W,0,W),y=clamp((event.clientY-r.top)/r.height*H,0,H);if(state.settings.demo===2){x=(x-800)/state.settings.galaxyZoom+800;y=(y-450)/state.settings.galaxyZoom+450;}return{x,y};}
function pick(p){
  const t=state.engine?.stats?.time||0;let best=-1,distance=28;
  state.shapes.forEach((o,i)=>{let d;if(o.type===TYPE.CIRCLE||o.type===TYPE.BLACKHOLE){let dx=p.x-o.x1,dy=p.y-o.y1;if(state.settings.demo===2){dx=minimumImage(dx,W/state.settings.galaxyZoom);dy=minimumImage(dy,H/state.settings.galaxyZoom);}d=Math.max(0,Math.hypot(dx,dy)-o.r);}else{const e=endpoints(o,t);d=Math.max(0,pointSegment(p.x,p.y,...e)-o.r);}if(d<distance){distance=d;best=i;}});return best;
}
function draft(a,b,tool){
  if(tool==='circle')return shape(TYPE.CIRCLE,a.x,a.y,0,0,Math.max(8,Math.hypot(b.x-a.x,b.y-a.y)));
  if(tool==='rotor')return shape(TYPE.ROTOR,a.x,a.y,Math.max(20,Math.hypot(b.x-a.x,b.y-a.y)),0,state.brush,0.85,Math.atan2(b.y-a.y,b.x-a.x));
  return shape({wall:TYPE.WALL,source:TYPE.SOURCE,drain:TYPE.DRAIN}[tool],a.x,a.y,b.x,b.y,tool==='drain'?state.brush*1.6:state.brush);
}
overlay.addEventListener('pointerdown',e=>{
  if(state.changing||state.selecting||state.benchmarking)return;if(isFieldTool(state.tool)){fieldDown(e);return;}if(state.settings.demo){editorDown(e);return;}const p=point(e);state.pointer=p;overlay.setPointerCapture(e.pointerId);
  if(state.tool==='force'){state.settings.mouse={...p,force:(e.shiftKey?-2400:2400)*(state.settings.demo===1?-1:1),range:170};state.drag={force:true};return;}
  const id=pick(p);
  if(state.tool==='erase'){if(id>=0){pushHistory();state.shapes.splice(id,1);state.selected=-1;}return;}
  if(state.tool==='move'){state.selected=id;if(id>=0){pushHistory();state.drag={move:true,start:p,id,original:copy(state.shapes[id])};}return;}
  if(state.shapes.length>=MAX_SHAPES){toast('64 objects is the current scene limit. Erase an object first.');return;}
  state.drag={start:p,end:p,tool:state.tool};
});
overlay.addEventListener('pointermove',e=>{
  if(isFieldTool(state.tool)){fieldMove(e);return;}if(state.settings.demo){editorMove(e);return;}const p=point(e);state.pointer=p;state.hover=pick(p);const d=state.drag;if(!d)return;
  if(d.force){state.settings.mouse={...p,force:(e.shiftKey?-2400:2400)*(state.settings.demo===1?-1:1),range:170};return;}
  if(d.move){const dx=p.x-d.start.x,dy=p.y-d.start.y,o=d.original,n={...o,x1:o.x1+dx,y1:o.y1+dy};if(o.type!==TYPE.CIRCLE&&o.type!==TYPE.ROTOR){n.x2+=dx;n.y2+=dy;}state.shapes[d.id]=n;return;}
  d.end=p;
});
function endPointer(){
  if(state.drag?.field){state.drag=null;state.settings.mouse.force=0;state.settings.eraser.enabled=false;return;}
  if(state.settings.demo){state.drag=null;state.settings.mouse.force=0;state.settings.eraser.enabled=false;return;}
  const d=state.drag;if(!d)return;
  if(!d.move&&!d.force&&Math.hypot(d.end.x-d.start.x,d.end.y-d.start.y)>5){pushHistory();state.shapes.push(draft(d.start,d.end,d.tool));state.selected=state.shapes.length-1;}
  state.drag=null;state.settings.mouse.force=0;
}
overlay.addEventListener('pointerup',endPointer);overlay.addEventListener('lostpointercapture',endPointer);overlay.addEventListener('pointercancel',()=>{state.drag=null;state.settings.mouse.force=0;state.settings.eraser.enabled=false;});
function drawObject(o,index,preview=false){
  const time=state.engine?.stats?.time||0;
  const color=o.type===TYPE.SOURCE?'#ffffff':o.type===TYPE.DRAIN?'#b8b8b8':o.type===TYPE.ROTOR?'#d0d0d0':'#909090';
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.globalAlpha=preview?.65:1;
  const selected=index===state.selected||index===state.hover;
  if(o.type===TYPE.CIRCLE){
    ctx.beginPath();ctx.arc(o.x1,o.y1,o.r,0,Math.PI*2);ctx.fillStyle='#0c0c0c';ctx.fill();ctx.lineWidth=selected?3:2;ctx.strokeStyle=selected?'#ffffff':color;ctx.stroke();
    ctx.beginPath();ctx.arc(o.x1,o.y1,Math.max(2,o.r-8),0,Math.PI*2);ctx.strokeStyle='#303030';ctx.lineWidth=1;ctx.stroke();
    ctx.beginPath();ctx.moveTo(o.x1-6,o.y1);ctx.lineTo(o.x1+6,o.y1);ctx.moveTo(o.x1,o.y1-6);ctx.lineTo(o.x1,o.y1+6);ctx.strokeStyle='#666666';ctx.stroke();
  }else{
    const [ax,ay,bx,by]=endpoints(o,time);
    ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineWidth=o.r*2;ctx.strokeStyle=o.type===TYPE.SOURCE?'#303030':o.type===TYPE.DRAIN?'#1e1e1e':'#262626';ctx.stroke();
    ctx.lineWidth=selected?3:2;ctx.strokeStyle=selected?'#ffffff':color;
    if(o.type===TYPE.DRAIN)ctx.setLineDash([9,8]);ctx.stroke();ctx.setLineDash([]);
    if(o.type===TYPE.ROTOR){ctx.beginPath();ctx.arc(o.x1,o.y1,12,0,Math.PI*2);ctx.fillStyle='#222222';ctx.fill();ctx.strokeStyle='#e8e8e8';ctx.lineWidth=2;ctx.stroke();ctx.beginPath();ctx.arc(o.x1,o.y1,3,0,Math.PI*2);ctx.fillStyle='#ffffff';ctx.fill();}
    else for(const [x,y] of [[ax,ay],[bx,by]]){ctx.beginPath();ctx.arc(x,y,selected?5:3,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();}
    if(o.type===TYPE.SOURCE||o.type===TYPE.DRAIN){
      ctx.font='11px ui-monospace, monospace';ctx.fillStyle=color;ctx.textAlign='center';
      ctx.fillText(o.type===TYPE.SOURCE?'SOURCE / +':'DRAIN / −',(ax+bx)/2,o.type===TYPE.SOURCE?(ay+by)/2-21:(ay+by)/2-22);
    }
  }
  ctx.restore();
}
function drawOverlay(){
  $('shape-count').classList.toggle('incomplete',state.settings.demo===4&&(state.engine?.stats?.clipped||0)>0);
  if(!ctx)return;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,overlay.width,overlay.height);ctx.scale(overlay.width/W,overlay.height/H);
  if(state.settings.demo){drawExperimentOverlay();drawFieldCursor();return;}
  ctx.strokeStyle='#ffffff0a';ctx.lineWidth=1;ctx.beginPath();for(let x=80;x<W;x+=80){ctx.moveTo(x,0);ctx.lineTo(x,H);}for(let y=80;y<H;y+=80){ctx.moveTo(0,y);ctx.lineTo(W,y);}ctx.stroke();
  state.shapes.forEach((o,i)=>drawObject(o,i));
  if(state.drag?.start&&state.drag?.end&&!state.drag.move&&!state.drag.force&&!state.drag.field)drawObject(draft(state.drag.start,state.drag.end,state.drag.tool),-1,true);
  if(state.tool==='force'){
    ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,170,0,Math.PI*2);ctx.strokeStyle=state.settings.mouse.force<0?'#ffffff80':'#ffffff50';ctx.setLineDash([6,10]);ctx.lineWidth=1.5;ctx.stroke();ctx.setLineDash([]);
    ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,5,0,Math.PI*2);ctx.fillStyle='#ffffff';ctx.fill();
  }
  drawFieldCursor();$('shape-count').textContent=`${state.shapes.length} objects / ${MAX_SHAPES}`;
}
function updateOutput(id){const x=Number($(id).value);$(id+'-out').textContent=id==='flow'||id==='turnover'?x+'%':id==='bounce'?x.toFixed(2):String(x);}
for(const [id,key,scale]of [['gravity','gravity',1],['flow','flow',.01],['bounce','bounce',1],['pressure','pressure',1],['turnover','turnover',.01],['wind','wind',1]])$(id).addEventListener('input',()=>{state.settings[key]=Number($(id).value)*scale;updateOutput(id);resetAuto();});
$('brush').addEventListener('input',()=>{state.brush=Number($('brush').value);updateOutput('brush');});
$('physics-mode').addEventListener('change',()=>{state.settings.fluid=$('physics-mode').value==='pressure';$('pressure-controls').hidden=!state.settings.fluid;resetAuto();});
for(const [id,key]of [['draw-limit','drawLimit'],['render-mode','renderMode'],['substeps','substeps']])$(id).addEventListener('change',()=>{state.configs[state.mode][key]=key==='renderMode'?$(id).value:Number($(id).value);updateEstimate();resetAuto();if(id==='render-mode')$('stage').classList.toggle('compute-only',$(id).value==='off');updateTunerUI();});
$('auto-population').onclick=()=>setAuto(!state.auto.enabled);
$('target-fps').onchange=()=>{state.auto.target=Number($('target-fps').value);resetAuto();state.frames=[];state.lastComplete=0;updateAutoUI();};
$('auto-min').onchange=changeAutoMinimum;
$('capacity').addEventListener('input',updateEstimate);
$('auto-capacity').onchange=()=>{
  if(state.changing||state.selecting||state.benchmarking||state.capacityGrowth.growing){updateCapacityGrowthUI();return;}
  Object.assign(state.capacityGrowth,{enabled:$('auto-capacity').checked,blockedAt:0,reason:''});
  resetAuto();updateAutoUI();
};
$('capacity').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void applyPopulationCeiling();}});
$('jump-population').onclick=()=>document.querySelector('[data-panel=population]').click();
$('show-performance').onclick=()=>document.querySelector('[data-panel=performance]').click();
$('dismiss-notice').onclick=()=>notice('');
$('reset-performance').onclick=()=>{telemetry.reset();renderPerformance(true);};
$('export-performance').onclick=()=>download('magic-container-performance.json',JSON.stringify({...telemetry.export(state.auto.target),scene:state.settings.demo,backend:state.mode,selection:state.tune.record,renderer:state.probe?.name||state.glProbe?.name||null,softwareGraphics:state.mode==='webgl'?!!state.glProbe?.software:state.mode==='gpu'?!!state.probe?.fallback:null},null,2));
$('retest-compute').onclick=()=>{if(state.benchmarking||state.selecting||state.changing){toast('A test or backend change is already running.');return;}void selectBackend('auto',null,true).catch(e=>fatal(e.message));};
$('cancel-tuning').onclick=()=>{state.tune.cancel=true;state.tune.status='Finishing the submitted test; remaining tests will be skipped.';updateTunerUI();};
for(const b of document.querySelectorAll('[data-cap]'))b.onclick=()=>{$('capacity').value=b.dataset.cap;updateEstimate();};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{if(state.benchmarking){toast('Stop the stress test before switching engines.');return;}if(state.changing||state.selecting){toast('Compute selection is in progress. Cancel testing to finish sooner.');return;}selectBackend(b.dataset.mode).catch(e=>fatal(e.message));};
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>setTool(b.dataset.tool);
$('apply-capacity').onclick=()=>{void applyPopulationCeiling();};
$('pause').onclick=()=>setPaused(!state.paused);
$('step').onclick=()=>{if(state.engine&&state.paused&&!state.busy&&!state.changing&&!state.selecting&&!state.recovering&&!state.benchmarking){state.promise=advance(true).catch(e=>fatal(e.message));}};
function restartScene(reseed=false){
  if(state.benchmarking||state.changing||state.selecting||state.recovering)return;
  if(reseed)state.settings.seed=(state.settings.seed+137)>>>0;
  const count=restartPopulation({capacity:state.populationCeiling,autoEnabled:state.auto.enabled,autoTarget:state.auto.count,active:state.engine?.stats?.active||0,coarse:matchMedia('(pointer: coarse)').matches});
  return initialize(state.mode,null,count/state.populationCeiling).catch(e=>fatal(e.message));
}
$('refill').onclick=()=>restartScene();$('undo').onclick=undo;
for(const b of document.querySelectorAll('[data-scene]'))b.onclick=()=>{
  if(state.benchmarking||state.changing||state.selecting||state.recovering)return;
  pushHistory();state.scene=b.dataset.scene;state.shapes=scenePreset(state.scene);state.selected=-1;
  for(const a of document.querySelectorAll('[data-scene]'))a.classList.toggle('active',a===b);
  $('stage-name').textContent={cascade:'THE WATERFALL',rain:'RAIN GARDEN',pinball:'PINBALL',blank:'YOUR CANVAS'}[state.scene];
  initialize().catch(e=>fatal(e.message));
};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){state.drag=null;state.fieldPulse=null;state.settings.mouse.force=0;state.settings.eraser.enabled=false;return;}
  if(e.target?.closest?.('button,a[href],summary,input,select,textarea,[contenteditable="true"]'))return;
  if(['1','2','3','4'].includes(e.key)&&!e.ctrlKey&&!e.metaKey&&!e.altKey){setFieldTool(['attract','repel','vacuum','fountain'][Number(e.key)-1]);return;}
  if(e.code==='Space'){e.preventDefault();setPaused(!state.paused);return;}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo();return;}
  if(state.benchmarking)return;
  if((e.key==='Delete'||e.key==='Backspace')&&state.selected>=0){e.preventDefault();pushHistory();state.shapes.splice(state.selected,1);state.selected=-1;}
  const tool={v:'move',w:'wall',s:'source',d:'drain',c:'circle',r:'rotor',f:'force',e:'erase'}[e.key.toLowerCase()];if(tool)setTool(tool);
});
document.addEventListener('visibilitychange',()=>{resetAuto();updateAutoUI();state.lastComplete=0;state.frames=[];state.settings.mouse.force=0;if(document.hidden){state.drag=null;state.fieldPulse=null;state.settings.eraser.enabled=false;if(state.benchmarking)state.cancelBench=true;}});
function download(name,text,type='application/json'){
  const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function sceneData(){const s=copy(state.settings);s.demo=0;s.mouse.force=0;return {format:'cascade-scene',version:3,shapes:state.shapes,settings:s,waterShapes:state.shapes};}
$('save-scene').onclick=()=>{try{localStorage.setItem('cascade-scene-v2',JSON.stringify(sceneData()));toast('Saved locally. This scene will load on your next visit.');}catch{toast('Browser storage is unavailable. Export the scene as JSON instead.');}};
$('export-scene').onclick=()=>download('cascade-scene.json',JSON.stringify(sceneData(),null,2));
$('import-scene').onclick=()=>$('import-file').click();
function validateScene(data){
  if(data?.format!=='cascade-scene'||![1,2,3].includes(data.version)||!Array.isArray(data.shapes)||data.shapes.length>MAX_SHAPES)throw Error('Not a valid Magic Container scene (maximum 64 objects).');
  const out=data.shapes.map(o=>{
    const keys=['type','x1','y1','x2','y2','r','speed','phase'];for(const k of keys)if(!Number.isFinite(o[k]))throw Error('Every shape field must be a finite number.');
    if(!Number.isInteger(o.type)||o.type<0||o.type>5||o.r<1||o.r>1000||Math.abs(o.speed)>10||['x1','y1','x2','y2'].some(k=>Math.abs(o[k])>1000000))throw Error('Shape dimensions are out of bounds.');
    return Object.fromEntries(keys.map(k=>[k,o[k]]));
  });
  return out;
}
async function importData(data){
  if(state.changing||state.selecting||state.recovering||state.benchmarking)throw Error('Wait for compute selection or the current test to finish before importing a scene.');
  data=normalizeWaterfallScene(data,scenePreset());
  const objects=validateScene(data);
  // Validation above is transactional: rejected files cannot alter the live scene.
  pushHistory();state.shapes=objects;state.waterShapes=copy(objects);state.selected=-1;
  const limits={gravity:[0,1600],drag:[0,10],bounce:[0,.95],radius:[.2,10],pressure:[0,1800],viscosity:[0,5],wind:[-500,500],turnover:[0,1],flow:[0,2],speed:[0,500]};
  for(const [k,[a,b]]of Object.entries(limits))if(Number.isFinite(data.settings?.[k]))state.settings[k]=clamp(data.settings[k],a,b);
  if(typeof data.settings?.fluid==='boolean')state.settings.fluid=data.settings.fluid;
  state.settings.demo=0;state.settings.opacity=.56;
  state.settings.paint.enabled=false;state.settings.eraser.enabled=false;state.settings.mouse.force=0;
  state.commands=[];state.drag=null;state.fieldPulse=null;
  updateControls();if(state.engine)await initialize();
}
$('import-file').onchange=async()=>{try{const f=$('import-file').files[0];if(!f)return;if(f.size>100000)throw Error('Scene file exceeds 100 KB.');await importData(JSON.parse(await f.text()));toast('Scene imported locally.');}catch(e){notice(e.message);}finally{$('import-file').value='';}};
function percentile(a,p){const b=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!b.length)return null;const index=(b.length-1)*p,lo=Math.floor(index),hi=Math.ceil(index);return b[lo]+(b[hi]-b[lo])*(index-lo);}
function addResult(r){
  if($('bench-results').querySelector('.empty-row'))$('bench-results').textContent='';
  const tr=document.createElement('tr');
  const cells=[`${r.engine.toUpperCase()} / ${r.physics}`,shortNumber(r.live),shortNumber(r.drawn),r.multiplier.toFixed(1)+'×',r.computeMedian===null?'n/a':r.computeMedian.toFixed(2)+' ms',r.median.toFixed(2)+' ms',r.p95.toFixed(2)+' ms',(r.bytes/1048576).toFixed(1)+' MiB',r.pass?'Within target':'Over target'];
  cells.forEach((text,i)=>{const td=document.createElement('td');td.textContent=text;if(i===8)td.className=r.pass?'pass':'fail';tr.append(td);});$('bench-results').append(tr);
}
async function runBenchmark(){
  if(state.benchmarking||state.changing||state.selecting||state.recovering||!state.engine){$('bench-status').textContent='Wait for compute selection or recovery to finish before starting a stress test.';return;}
  const start=Number($('bench-start').value),target=Number($('bench-target').value),computeOnly=$('bench-compute').checked;
  if(!Number.isInteger(start)||start<1000){notice('Choose a starting population of at least 1,000.');return;}
  if(!hasSource(state.settings,state.shapes)){notice('The full-population test requires at least one source.');return;}
  const oldAuto=state.auto.enabled;state.auto.enabled=false;updateAutoUI();
  state.benchmarking=true;state.cancelBench=false;const oldPaused=state.paused;setPaused(true);
  if(state.promise)await state.promise.catch(()=>{});
  const originalCapacity=state.populationCeiling,mode=state.mode,s={...currentSettings(),fill:1,topUp:true,liveLimit:1e9,populationTarget:null,spawnCount:0,paint:{enabled:false},eraser:{enabled:false},mouse:{...state.settings.mouse,force:0}};
  if(computeOnly)s.renderMode='off';
  $('stage').classList.toggle('compute-only',s.renderMode==='off');
  const objects=copy(state.shapes),cfg=state.configs[mode];
  const hardware=Math.min(state.engine.maxCapacity||10000000,MAX_USER_CEILING);
  const benchmarkBudget=Math.max(budgetMiB(mode,Math.max(originalCapacity,start)),budgetMiB(mode,Math.min(hardware,10_000_000)));
  const memory=mode==='gpu'?Math.floor((benchmarkBudget*MIB-4*s.gridW*s.gridH-8192)/52):mode==='webgl'?Math.floor((benchmarkBudget*MIB-600000)/60):Math.floor(benchmarkBudget*MIB/(mode==='hybrid'?100:92));
  const ceiling=Math.min(hardware,memory);
  $('bench-run').disabled=true;$('bench-stop').hidden=false;$('bench-best').hidden=true;state.best=null;
  let reason='Configured ceiling reached.';
  try{
    if(start>ceiling)throw Error('Starting population exceeds the configured ceiling.');
    const candidates=[1,2,5,10,20,50,100,200,500,1000].map(x=>x*start).filter(x=>x<=ceiling);
    if(candidates.length&&candidates.at(-1)<ceiling&&ceiling<=start*1000)candidates.push(ceiling);
    for(const capacity of candidates){
      if(state.cancelBench){reason='Stopped by you or because the tab became hidden.';break;}
      $('bench-status').textContent=`Testing ${shortNumber(capacity)} ${mode.toUpperCase()} particles. The active test keeps every available slot alive.`;
      await state.engine.initialize(capacity,s,objects,budgetMiB(mode,capacity));
      const wall=[],compute=[],live=[],draw=[];
      for(let frame=0;frame<40;frame++){
        if(state.cancelBench)break;
        const t=performance.now();
        const stats=await state.engine.step(s,objects,{sample:true,render:!computeOnly,births:capacity});
        const elapsed=performance.now()-t;state.epoch++;renderStats(stats);drawOverlay();
        if(frame>=8){wall.push(elapsed);compute.push(stats.computeMs);live.push(stats.active);draw.push(stats.drawn);}
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
      if(state.cancelBench){reason='Stopped; the incomplete trial was not recorded.';break;}
      const r={engine:mode,physics:s.demo>=3?(s.demo===3?'cell-summary swarm':'Jacobi disk contacts'):s.demo===1?'Chladni':s.demo===2?'two-core gravity':s.fluid?'cell pressure':'ballistic',capacity,live:percentile(live,.5),drawn:percentile(draw,.5),multiplier:capacity/start,computeMedian:percentile(compute,.5),median:percentile(wall,.5),p95:percentile(wall,.95),bytes:state.engine.stats.bytes,target,computeOnly,samples:32,warmup:8,settings:copy(s),scene:copy(objects),populationPolicy:'top up all free slots each step',adapter:mode==='webgl'?state.glProbe.name:mode==='gpu'?state.probe.name:mode==='hybrid'?'CPU/GPU shards':`${state.engine.workerCount} JavaScript workers`,softwareAdapter:mode==='webgl'?state.glProbe.software:mode==='gpu'&&state.probe.fallback,date:new Date().toISOString()};
      r.pass=r.p95<=target;state.results.push(r);addResult(r);$('export-bench').disabled=false;
      if(r.pass){state.best=r;}else{reason=`${shortNumber(capacity)} exceeded the ${target.toFixed(1)} ms p95 target. Higher counts were not tested.`;break;}
      if(capacity===start*1000&&capacity<ceiling)reason='1,000× the selected starting population tested; the hardware limit is not established.';
    }
  }catch(e){reason='Stopped: '+e.message;}
  finally{
    $('bench-status').textContent=(state.best?`Best tested within target: ${shortNumber(state.best.live)} live particles. `:'No tested population met the target. ')+reason;
    if(state.best)$('bench-best').hidden=false;
    try{await initialize(mode,originalCapacity);}catch(e){fatal(e.message);}
    state.benchmarking=false;state.cancelBench=false;state.auto.enabled=oldAuto;resetAuto();updateAutoUI();$('stage').classList.toggle('compute-only',currentSettings().renderMode==='off');$('bench-run').disabled=false;$('bench-stop').hidden=true;setPaused(oldPaused);state.lastComplete=0;
  }
}
$('bench-run').onclick=()=>runBenchmark().catch(e=>fatal(e.message));$('bench-stop').onclick=()=>{state.cancelBench=true;$('bench-status').textContent='Stopping after the submitted work completes…';};
$('bench-best').onclick=()=>{if(state.best&&!state.changing&&!state.selecting&&!state.benchmarking&&!state.recovering)initialize(state.best.engine,state.best.capacity,1).catch(e=>fatal(e.message));};
$('export-bench').onclick=()=>download('cascade-measurements.json',JSON.stringify({format:'cascade-benchmark',version:1,notes:'Browser measurements, not C++ performance. CPU math and GPU timestamp timing have different scopes; completed-step latency includes synchronization and (unless compute-only) rendering. No long-run thermal characterization.',results:state.results},null,2));
// Bundled HTML replaces source links with embedded-file downloads. Modular dev
// mode retains ordinary relative links, so future GitHub Pages needs no rewrites.
for(const a of document.querySelectorAll('[data-source]'))a.addEventListener('click',e=>{
  const text=globalThis.CASCADE_SOURCES?.[a.dataset.source];if(text!==undefined){e.preventDefault();download(a.dataset.source.split('/').at(-1),text,'text/plain');}
});

// Scene-specific interface. The three backends all consume the same settings.
const experimentNames=['WATERFALL','CHLADNI / STILLNESS IN SAND','GALAXIES / A TIDAL ENCOUNTER','SWARM / GLOBAL CELL SUMMARIES','COLLISIONS / GLOBAL NEIGHBORS'];
function drainPendingDemo(){
  if(state.changing||state.selecting||state.recovering||state.benchmarking||state.pendingDemo==null)return;
  const next=state.pendingDemo;state.pendingDemo=null;
  setTimeout(()=>selectDemo(next).catch(e=>fatal(e.message)),0);
}
async function selectDemo(demo){
  // Retain the embedding API for old hosts, but it cannot launch other demos.
  window.parent.postMessage({type:'magic-scene',demo:0},'*');
  return demo===0;
}
function updateExperimentUI(){
  if(state.settings.plateShape===4)state.settings.plateShape=0;normalizePlateSettings(state.settings);
  const demo=state.settings.demo||0;document.body.dataset.experiment=demo;
  for(const b of document.querySelectorAll('[data-demo]')){b.classList.toggle('active',Number(b.dataset.demo)===demo);b.setAttribute('aria-pressed',String(Number(b.dataset.demo)===demo));}
  $('water-controls').hidden=demo!==0;$('water-presets').hidden=demo!==0;
  $('chladni-controls').hidden=demo!==1;$('galaxy-controls').hidden=demo!==2;
  $('experiment-time').hidden=demo===0;$('experiment-note').hidden=demo===0;
  document.querySelector('.tools').hidden=demo!==0;$('undo').hidden=demo===1;
  $('experiment-tools').hidden=demo===0;$('paint-settings').hidden=demo===0||demo>=3;$('classic-controls').hidden=demo<3;
  for(const b of document.querySelectorAll('[data-for]'))b.hidden=Number(b.dataset.for)!==demo;
  syncEditorUI();
  $('stage-name').textContent='MAGIC CONTAINER DEMO';
  $('refill').textContent=demo===1?'↻ Scatter':demo===2?'↻ Restart':'↻ Refill';
  $('mode-n').value=state.settings.modeN;$('mode-m').value=state.settings.modeM;
  const disk=state.settings.plateShape===1,modeInfo=plateInfo(state.settings);
  $('mode-n').min=disk?0:1;$('mode-n').max=disk?8:12;$('mode-m').max=disk?6:12;
  $('mode-n-label').textContent=disk?'Diameters n':'x-order n';$('mode-m-label').textContent=disk?'Radial index m':'y-order m';
  $('plate-boundary').value=state.settings.plateBoundary;
  for(const o of $('plate-boundary').options)o.disabled=!disk&&o.value!=='supported';
  $('plate-boundary').disabled=!disk;
  $('plate-mix-row').hidden=state.settings.plateShape!==0;
  $('plate-mix').disabled=state.settings.modeN===state.settings.modeM;
  $('plate-mix').value=state.settings.plateMix;$('plate-mix-out').textContent=state.settings.modeN===state.settings.modeM?'Single mode':state.settings.plateMix+'°';
  $('plate-rotation-row').hidden=!disk;$('plate-rotation').disabled=state.settings.modeN===0;
  $('plate-rotation').value=state.settings.plateRotation;$('plate-rotation-out').textContent=state.settings.plateRotation+'°';
  $('plate-boundary-readout').textContent=modeInfo.summary;
  $('plate-frequency').textContent=modeInfo.frequency;
  $('plate-length-note').textContent=disk?'Ω = ωR²√(ρh/D). Radius R; Poisson ratio ν = 0.30. No central clamp.':'Ω = ωa²√(ρh/D). Width a; all edges simply supported. No central clamp.';
  const presets=platePresetPairs();
  document.querySelectorAll('[data-plate]').forEach((b,i)=>{b.dataset.plate=presets[i].join(',');b.textContent=presets[i].join(' · ');b.classList.toggle('active',presets[i][0]===state.settings.modeN&&presets[i][1]===state.settings.modeM);});
  for(const [id,key] of [['vibration','vibration'],['grain-jitter','grainJitter'],['mass-ratio','galaxyMassRatio'],['encounter-speed','encounterSpeed'],['encounter-impact','encounterImpact'],['galaxy-zoom','galaxyZoom'],['experiment-rate','experimentRate']]){
    if(document.activeElement!==$(id))$(id).value=key==='galaxyZoom'?Math.log10(state.settings[key]):state.settings[key];
    $(id+'-out').textContent=(key==='galaxyZoom'?state.settings[key]:Number($(id).value)).toFixed(id==='grain-jitter'?0:2)+(id==='galaxy-zoom'||id==='experiment-rate'?'×':'');
  }
  const encounters={prograde:[.9,.38,1],flyby:[1.35,.52,1],headon:[.85,0,1],retrograde:[.9,.38,-1]};
  for(const b of document.querySelectorAll('[data-encounter]')){const v=encounters[b.dataset.encounter];b.classList.toggle('active',Math.abs(state.settings.encounterSpeed-v[0])<.001&&Math.abs(state.settings.encounterImpact-v[1])<.001&&state.settings.galaxySpin===v[2]);}
  $('tour-modes').classList.toggle('active',state.tour);$('tour-modes').setAttribute('aria-pressed',String(state.tour));$('tour-modes').textContent=state.tour?'Tour ON':'Tour modes';
  if(demo===1){
    $('experiment-kicker').textContent='THE GEOMETRY OF SOUND';$('experiment-title').textContent='Stillness has a shape.';
    $('experiment-description').textContent='The geometry and mechanical edge support select a thin-plate eigenmode. Pour, erase, or stir grains to trace its nodes. Grain loss is independent of how the plate is supported.';
    $('experiment-equation').textContent=modeInfo.equation;
    $('experiment-caveat').textContent=modeInfo.detail;
  }else if(demo===2){
    $('experiment-kicker').textContent='THE SHAPE OF GRAVITY';$('experiment-title').textContent='A close pass changes everything.';
    $('experiment-description').textContent='Two moving cores sculpt tidal arms. Stars crossing any edge return on the opposite side, preserving their identity. Zoom changes the wrapping domain; attract, repel, absorb or emit with the shared tools. Stars do not attract one another.';
    $('experiment-equation').textContent='a(r) = Σᵢ GMᵢ (rᵢ − r) / (|rᵢ − r|² + ε²)³ᐟ²';
    $('experiment-caveat').textContent='Periodic screen-sized domain: stars wrap instead of leaving. Core/black-hole forces use the nearest image, not a full periodic gravitational lattice. This is an interactive toy model, not an isolated merger. All particles are submitted unless you choose render sampling.';
  }
  setTool(state.tool);updateClassicUI();
}
function platePresetPairs(){return state.settings.plateShape===1?[[0,1],[0,2],[1,1],[2,1],[3,2]]:[[1,1],[2,3],[3,5],[5,8],[7,11]];}
function setPlateMode(n,m){
  state.settings.modeN=Number(n);state.settings.modeM=Number(m);normalizePlateSettings(state.settings);
  resetAuto();updateExperimentUI();drawOverlay();
}
let contourKey='',contourPath=null;
function plateContour(){
  const s=state.settings,model=getPlateModel(s),key=model.key;if(contourKey===key&&contourPath)return contourPath;
  contourKey=key;const path=new Path2D(),res=240,values=new Float64Array((res+1)*(res+1)),f=new Float64Array(3);
  for(let j=0;j<=res;j++)for(let i=0;i<=res;i++)values[j*(res+1)+i]=plateField(i/res,j/res,model,f)[0];
  for(let j=0;j<res;j++)for(let i=0;i<res;i++){
    const v=[values[j*(res+1)+i],values[j*(res+1)+i+1],values[(j+1)*(res+1)+i+1],values[(j+1)*(res+1)+i]];
    const xy=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]],hits=[];
    for(let k=0;k<4;k++){const l=(k+1)%4;if((v[k]<0)!==(v[l]<0)){const t=v[k]/(v[k]-v[l]);hits.push([PLATE.x+(xy[k][0]+(xy[l][0]-xy[k][0])*t)/res*PLATE.size,PLATE.y+(xy[k][1]+(xy[l][1]-xy[k][1])*t)/res*PLATE.size]);}}
    for(let k=0;k+1<hits.length;k+=2){path.moveTo(...hits[k]);path.lineTo(...hits[k+1]);}
  }
  return contourPath=path;
}
function recordSceneStats(s){
  if(state.settings.demo!==2||!s.cores||state.coreLastTime===s.time)return;
  if(s.time<state.coreLastTime)state.coreTrails=[[],[]];state.coreLastTime=s.time;
  for(let k=0;k<2;k++){state.coreTrails[k].push([s.cores[k*4],s.cores[k*4+1]]);if(state.coreTrails[k].length>1000)state.coreTrails[k].shift();}
}
function drawExperimentOverlay(){
  const s=state.settings;
  if(s.demo>=3){drawClassicOverlay();return;}
  if(s.demo===1){
    ctx.strokeStyle='#c8c8c875';ctx.lineWidth=1.5;const support=platePath(s.plateShape);ctx.stroke(support);
    if($('nodal-guide').checked){ctx.save();ctx.clip(support,'evenodd');ctx.strokeStyle='#ffffff80';ctx.lineWidth=1.3;ctx.setLineDash([4,5]);ctx.stroke(plateContour());ctx.setLineDash([]);ctx.restore();}
    ctx.fillStyle='#d0d0d0';ctx.font='14px ui-monospace,monospace';ctx.textAlign='center';ctx.fillText(`${plateInfo(s).support} · (n, m) = (${s.modeN}, ${s.modeM}) · ${plateInfo(s).frequency}`,800,867);
    if(state.drag?.force){ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,90,0,Math.PI*2);ctx.strokeStyle='#cccccc5a';ctx.lineWidth=2;ctx.stroke();}
    drawBrushCursor();$('shape-count').textContent=`${['SQUARE','DISK','','','RECTANGLE'][s.plateShape]} · ${s.modeN} / ${s.modeM}`;
  }else{
    const c=state.engine?.stats?.cores;if(!c)return;
    ctx.save();ctx.translate(800,450);ctx.scale(s.galaxyZoom,s.galaxyZoom);ctx.translate(-800,-450);
    for(let k=0;k<2;k++){
      const color=k?'#b8b8b8':'#ffffff';
      if($('core-trails').checked&&state.coreTrails[k].length>1){ctx.beginPath();let prev=null;state.coreTrails[k].forEach(([rawX,rawY])=>{const x=wrapAxis(rawX,800,W/s.galaxyZoom),y=wrapAxis(rawY,450,H/s.galaxyZoom);if(!prev||Math.abs(x-prev[0])>W/s.galaxyZoom/2||Math.abs(y-prev[1])>H/s.galaxyZoom/2)ctx.moveTo(x,y);else ctx.lineTo(x,y);prev=[x,y];});ctx.strokeStyle=k?'#b8b8b838':'#ffffff38';ctx.lineWidth=1.5/s.galaxyZoom;ctx.stroke();}
      const x=wrapAxis(c[k*4],800,W/s.galaxyZoom),y=wrapAxis(c[k*4+1],450,H/s.galaxyZoom),rad=26/s.galaxyZoom;
      const halo=ctx.createRadialGradient(x,y,0,x,y,rad);halo.addColorStop(0,k?'#b8b8b890':'#ffffff90');halo.addColorStop(1,'#00000000');ctx.fillStyle=halo;ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(x,y,3.3/s.galaxyZoom,0,Math.PI*2);ctx.fill();
      ctx.font=`${12/s.galaxyZoom}px ui-monospace,monospace`;ctx.fillStyle=color;ctx.textAlign='left';ctx.fillText(k?'B':'A',x+11/s.galaxyZoom,y-8/s.galaxyZoom);
    }
    drawBlackHoles();drawBrushCursor();ctx.restore();$('shape-count').textContent=`2 CORES · ${state.shapes.length} BLACK HOLES`;
  }
}
async function repaintScene(){
  if(!state.paused||state.busy||state.changing||!state.engine)return;
  state.busy=true;try{await state.engine.redraw(currentSettings());drawOverlay();}finally{state.busy=false;}
}
for(const b of document.querySelectorAll('[data-demo]'))b.onclick=()=>selectDemo(Number(b.dataset.demo)).catch(e=>fatal(e.message));
for(const b of document.querySelectorAll('[data-plate]'))b.onclick=()=>setPlateMode(...b.dataset.plate.split(',').map(Number));
$('mode-n').onchange=$('mode-m').onchange=()=>setPlateMode($('mode-n').value,$('mode-m').value);
for(const [id,key] of [['vibration','vibration'],['grain-jitter','grainJitter'],['galaxy-zoom','galaxyZoom'],['experiment-rate','experimentRate']])$(id).oninput=()=>{state.settings[key]=key==='galaxyZoom'?10**Number($(id).value):Number($(id).value);updateExperimentUI();resetAuto();if(key==='galaxyZoom')repaintScene().catch(e=>notice(e.message));};
for(const [id,key] of [['mass-ratio','galaxyMassRatio'],['encounter-speed','encounterSpeed'],['encounter-impact','encounterImpact']]){
  $(id).oninput=()=>{$(id+'-out').textContent=Number($(id).value).toFixed(2);};
  $(id).onchange=()=>{if(state.changing||state.selecting||state.recovering||state.benchmarking)return;state.settings[key]=Number($(id).value);initialize().catch(e=>fatal(e.message));};
}
for(const b of document.querySelectorAll('[data-encounter]'))b.onclick=()=>{
  if(state.changing||state.selecting||state.recovering||state.benchmarking)return;
  const presets={prograde:{encounterSpeed:.9,encounterImpact:.38,galaxySpin:1},flyby:{encounterSpeed:1.35,encounterImpact:.52,galaxySpin:1},headon:{encounterSpeed:.85,encounterImpact:0,galaxySpin:1},retrograde:{encounterSpeed:.9,encounterImpact:.38,galaxySpin:-1}};
  Object.assign(state.settings,presets[b.dataset.encounter]);for(const a of document.querySelectorAll('[data-encounter]'))a.classList.toggle('active',a===b);initialize().catch(e=>fatal(e.message));
};
$('scatter-sand').onclick=()=>restartScene(true);
$('restart-galaxies').onclick=()=>restartScene();
$('tour-modes').onclick=()=>{state.tour=!state.tour;state.tourAt=(state.engine?.stats?.time||0)+8;updateExperimentUI();};

// Direct particle editors. Commands are consumed once, only at an epoch boundary.
function setEditorTool(tool){
  if(isFieldTool(tool)){setFieldTool(tool);return;}clearFieldButtons();
  const allowed=state.settings.demo>=3?['force','particle-erase','inspect']:state.settings.demo===1?['pour','force','particle-erase']:['paint','blob','hole','move','remove-hole','particle-erase'];
  state.tool=allowed.includes(tool)?tool:allowed[0];
  for(const b of document.querySelectorAll('[data-edit]'))b.classList.toggle('active',b.dataset.edit===state.tool);
  const hints={pour:'Hold anywhere to pour sand. Off-plate grains fall away. Auto pour uses your last pour location.',force:'Drag to scatter grains; hold Shift to attract.',paint:'Hold to paint orbiting stars. Rate and radius are in the drawing panel.',blob:'Click once to stamp the requested number of stars, up to the live limit.',hole:'Click to add a fixed attractor. Its event horizon absorbs crossing stars.',move:'Drag a black hole to move it.', 'remove-hole':'Click a black hole to remove the attractor.', 'particle-erase':'Drag to delete particles inside the brush. Auto top-up may replace them elsewhere.'};
  $('tool-hint').textContent=state.settings.demo>=3?(state.tool==='inspect'?'Click a particle to follow its ID through swap-removal.':state.tool==='particle-erase'?'Drag to delete particles. Auto may replace them.':'Hold to attract; Shift to repel. All shards share one global neighborhood.') : hints[state.tool];overlay.style.cursor=state.tool==='move'?'grab':'crosshair';
}
function queuePaint(p,count,r=state.settings.brushRadius,erase=false){
  if(state.commands.length>=32){toast('Brush queue full; let the next epoch finish.');return;}
  state.commands.push({x:p.x,y:p.y,r,count:Math.max(0,Math.min(5000000,Math.floor(count))),erase});
  if(state.paused)$('paint-status').textContent='Edit queued. Press Step or Run to apply it.';
}
function editorDown(e){
  const p=point(e);state.pointer=p;state.pointerSeen=true;overlay.setPointerCapture(e.pointerId);
  const s=state.settings,tool=state.tool;
  if(tool==='inspect'){state.engine.followAt?.(p.x,p.y);return;}
  if(tool==='force'){state.drag={force:true};s.mouse={...p,force:(e.shiftKey?2400:-2400)*(s.demo>=3?-1:1),range:170};return;}
  if(tool==='pour'||tool==='paint'){state.drag={painting:true};state.lastPour={...p};queuePaint(p,Math.max(1,Math.round(s.pourRate/60)));return;}
  if(tool==='blob'){queuePaint(p,s.blobCount);return;}
  if(tool==='particle-erase'){state.drag={erasing:true};s.eraser={...p,r:s.brushRadius,enabled:true};queuePaint(p,0,s.brushRadius,true);return;}
  if(tool==='hole'){
    if(state.shapes.length>=MAX_SHAPES){toast('The current limit is 64 black holes.');return;}
    pushHistory();state.shapes.push(shape(TYPE.BLACKHOLE,p.x,p.y,0,0,s.blackHoleRadius,s.blackHoleMass,0));return;
  }
  const id=pick(p);state.selected=id;
  if(tool==='remove-hole'&&id>=0){pushHistory();state.shapes.splice(id,1);state.selected=-1;return;}
  if(tool==='move'&&id>=0){pushHistory();state.drag={move:true,start:p,id,original:copy(state.shapes[id])};}
}
function editorMove(e){
  const p=point(e);state.pointer=p;state.pointerSeen=true;state.hover=pick(p);const d=state.drag;if(!d)return;
  if(d.force){state.settings.mouse={...p,force:(e.shiftKey?2400:-2400)*(state.settings.demo>=3?-1:1),range:170};return;}
  if(d.painting)state.lastPour={...p};
  if(d.erasing)state.settings.eraser={...p,r:state.settings.brushRadius,enabled:true};
  if(d.move){const o=d.original;state.shapes[d.id]={...o,x1:o.x1+p.x-d.start.x,y1:o.y1+p.y-d.start.y};}
}
function platePath(kind){
  const p=new Path2D();if(kind===1)p.arc(800,450,380,0,Math.PI*2);
  else if(kind===4)p.rect(420,222,760,456);else p.rect(420,70,760,760);return p;
}
function drawBrushCursor(){
  if(!state.pointerSeen||isFieldTool(state.tool)||['move','remove-hole'].includes(state.tool))return;
  const s=state.settings,r=state.tool==='hole'?s.blackHoleRadius:state.tool==='force'?170:s.brushRadius;
  ctx.save();ctx.beginPath();ctx.arc(state.pointer.x,state.pointer.y,r,0,2*Math.PI);ctx.lineWidth=(s.demo===2?1/s.galaxyZoom:1)*1.4;
  ctx.strokeStyle=state.tool==='particle-erase'?'#ffffffb0':'#cccccc80';ctx.setLineDash([5*(s.demo===2?1/s.galaxyZoom:1),5*(s.demo===2?1/s.galaxyZoom:1)]);ctx.stroke();ctx.restore();
}
function drawBlackHoles(){
  const zoom=state.settings.galaxyZoom;
  for(let i=0;i<state.shapes.length;i++){const raw=state.shapes[i];if(raw.type!==TYPE.BLACKHOLE)continue;const o={...raw,x1:wrapAxis(raw.x1,800,W/zoom),y1:wrapAxis(raw.y1,450,H/zoom)};
    ctx.fillStyle='#000000';ctx.strokeStyle=i===state.selected?'#ffffff':'#b8b8b8';ctx.lineWidth=1.7/zoom;ctx.beginPath();ctx.arc(o.x1,o.y1,o.r,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.arc(o.x1,o.y1,o.r*1.25,0,Math.PI*2);ctx.strokeStyle='#b8b8b838';ctx.stroke();
    ctx.fillStyle='#d0d0d0';ctx.font=`${10/zoom}px ui-monospace,monospace`;ctx.textAlign='center';ctx.fillText(`BH · ${o.speed.toFixed(2)}`,o.x1,o.y1-o.r-8/zoom);
  }
}
function syncEditorUI(){
  const s=state.settings;
  for(const [id,key]of [['plate-shape','plateShape'],['pour-rate','pourRate'],['paint-radius','brushRadius'],['blob-count','blobCount'],['hole-radius','blackHoleRadius'],['hole-mass','blackHoleMass'],['cull-radius','cullRadius']])if(document.activeElement!==$(id))$(id).value=s[key];
  $('edge-fall').checked=s.edgeFall;$('auto-pour').checked=s.autoPour;$('galaxy-topup').checked=s.autoReplenish;
}
for(const b of document.querySelectorAll('[data-edit]'))b.onclick=()=>setEditorTool(b.dataset.edit);
for(const [id,key,lo,hi]of [['plate-shape','plateShape',0,4],['pour-rate','pourRate',1,5000000],['paint-radius','brushRadius',1,100000],['blob-count','blobCount',1,5000000],['hole-radius','blackHoleRadius',2,1000],['hole-mass','blackHoleMass',.05,10],['cull-radius','cullRadius',0,1000000]])$(id).onchange=()=>{
  const n=Number($(id).value);if(!Number.isFinite(n))return;state.settings[key]=['plateShape','blobCount'].includes(key)?Math.floor(clamp(n,lo,hi)):clamp(n,lo,hi);resetAuto();syncEditorUI();drawOverlay();
};
$('plate-shape').onchange=()=>{
  state.settings.plateShape=Number($('plate-shape').value);
  state.settings.plateBoundary=state.settings.plateShape===1?'clamped':'supported';
  if(state.settings.plateShape===1){state.settings.modeN=2;state.settings.modeM=2;}
  normalizePlateSettings(state.settings);
  if(!plateInside(state.lastPour.x,state.lastPour.y,state.settings.plateShape))state.lastPour={x:800,y:450};
  resetAuto();updateExperimentUI();drawOverlay();
};
$('plate-boundary').onchange=()=>{state.settings.plateBoundary=$('plate-boundary').value;normalizePlateSettings(state.settings);resetAuto();updateExperimentUI();drawOverlay();};
for(const [id,key] of [['plate-mix','plateMix'],['plate-rotation','plateRotation']])$(id).oninput=()=>{state.settings[key]=Number($(id).value);resetAuto();updateExperimentUI();drawOverlay();};
for(const [id,key]of [['edge-fall','edgeFall'],['auto-pour','autoPour'],['galaxy-topup','autoReplenish']])$(id).onchange=()=>{state.settings[key]=$(id).checked;resetAuto();};
$('empty-scene').onclick=()=>{state.commands=[];state.clearNext=true;state.settings.autoPour=false;state.settings.autoReplenish=false;setAuto(false);syncEditorUI();if(state.paused&&!state.busy){state.promise=advance(true).catch(e=>fatal(e.message));}};
$('apply-compute').onclick=()=>{
  if(state.changing||state.selecting||state.benchmarking)return;
  state.settings.cpuWorkers=Number($('cpu-workers').value);state.settings.storagePolicy=$('storage-policy').value;state.settings.hybridShare=Number($('hybrid-share').value);state.requestedMode=state.mode;
  initialize().catch(e=>fatal(e.message));
};

async function runComparison(kind){
  if(state.benchmarking||state.changing||state.selecting||state.recovering||!state.engine){$('compare-status').textContent='Wait for compute selection or recovery to finish before starting a comparison.';return;}
  const paused=state.paused;setPaused(true);state.benchmarking=true;let worker;
  $('ab-run').disabled=true;$('spatial-run').disabled=true;$('compare-status').textContent='Measuring in a dedicated worker. The simulation is paused; no results are pre-filled.';
  try{
    if(state.promise)await state.promise.catch(()=>{});
    worker=new CPUWorkerClient();const result=await worker.request({type:'compare',kind,options:{capacity:Number($('ab-capacity').value),fill:Number($('ab-fill').value),churn:Number($('ab-churn').value),settings:currentSettings(),shapes:copy(state.shapes),count:Math.min(50000,Number($('ab-capacity').value))}});
    const r=result.result;state.comparisons.push(r);const tbody=$('comparison-results');tbody.querySelector('.empty-row')?.remove();
    const names={packed:'Magic / packed + generations',slots:'Baseline / reusable holes',direct:'Baseline / direct radius scan',grid:'Packed pool + uniform grid',tree:'Packed pool + quadtree'};
    for(const row of r.rows){const tr=document.createElement('tr');for(const text of [kind==='storage'?`Storage · ${shortNumber(r.live)} / ${shortNumber(r.capacity)}`:`Spatial · ${shortNumber(r.count)} × ${r.queries} queries`,names[row.name],row.median.toFixed(3)+' ms',row.p95.toFixed(3)+' ms',shortNumber(row.work)+(kind==='storage'?' slots':' candidates'),row.speedup.toFixed(2)+'×']){const td=document.createElement('td');td.textContent=text;tr.append(td);}tbody.append(tr);}
    $('compare-status').textContent=r.methodology+' A ratio below 1 means slower than the baseline. Results apply only to this test.';$('compare-export').disabled=false;
  }catch(e){$('compare-status').textContent='Comparison stopped: '+e.message;}
  finally{worker?.destroy();state.benchmarking=false;setPaused(paused);$('ab-run').disabled=false;$('spatial-run').disabled=false;}
}
$('ab-run').onclick=()=>runComparison('storage');$('spatial-run').onclick=()=>runComparison('spatial');
$('compare-export').onclick=()=>download('cascade-comparisons.json',JSON.stringify({format:'cascade-isolated-comparisons',version:1,results:state.comparisons},null,2));
$('recover-cpu').onclick=async()=>{
  if(state.changing||state.selecting||state.recovering)return;
  try{
    state.settings.cpuWorkers=1;state.settings.storagePolicy='packed';state.populationCeiling=Math.min(30000,state.populationCeiling);
    state.configs.cpu.renderMode='splats';state.failed.delete('cpu');
    await selectBackend('cpu');setPaused(false);window.CASCADE_READY=true;
    notice('The demo is running in CPU mode.');
    $('stage').scrollIntoView({block:'center',behavior:'smooth'});
  }catch(e){fatal(e.message);}
};
$('recover-auto').onclick=async()=>{
  if(state.changing||state.selecting||state.recovering)return;
  try{state.failed.clear();await selectBackend('auto');setPaused(false);window.CASCADE_READY=true;}
  catch(e){fatal(e.message);}
};

// Shared field brush. No main-thread mutations of a running worker/GPU pool.
function isFieldTool(tool){return ['attract','repel','vacuum','fountain'].includes(tool);}
function clearFieldButtons(){for(const b of document.querySelectorAll('[data-field]')){b.classList.remove('active');b.setAttribute('aria-pressed','false');}}
function setFieldTool(tool){
  if(!isFieldTool(tool))return;state.tool=tool;state.drag=null;state.fieldPulse=null;state.settings.mouse.force=0;state.settings.eraser.enabled=false;
  for(const b of document.querySelectorAll('[data-field]')){const yes=b.dataset.field===tool;b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes));}
  for(const b of document.querySelectorAll('[data-edit],[data-tool]'))b.classList.remove('active');
  const hints={attract:'Hold to pull particles inward. Adjust sets strength and reach.',repel:'Hold to blast particles outward. Strong forces, same physics on every backend.',vacuum:'Hold to pull particles into the absorbing center. Auto replenishment pauses while held.',fountain:'Hold to create and repel particles. At the FPS/count target, old particles are recycled to keep the fountain flowing.'};
  $('tool-hint').textContent=hints[tool];$('field-status').textContent=hints[tool];overlay.style.cursor='crosshair';
}
function fieldDown(e){
  if(e.button!==undefined&&e.button!==0)return;e.preventDefault();const p=point(e);state.pointer=p;state.pointerSeen=true;
  state.drag={field:true};state.fieldPulse={kind:state.tool,p:{...p}};overlay.setPointerCapture(e.pointerId);
  if(state.paused)$('field-status').textContent='Tool queued · Step once or Run to apply it.';
}
function fieldMove(e){state.pointer=point(e);state.pointerSeen=true;}
function applyFieldSettings(s,kind,p){
  const z=s.demo===2?Math.max(.005,s.galaxyZoom):1,range=s.fieldRadius/z;
  // Reach is displayed in canvas units, so camera zoom does not shrink the tool.
  s.mouse={x:p.x,y:p.y,range,force:s.fieldStrength*(kind==='repel'||kind==='fountain'?-1:1)/z};
  if(kind==='vacuum'){
    s.eraser={x:p.x,y:p.y,r:range*.18,enabled:true};s.topUp=false;s.flow=0;s.spawnCount=0;
  }else if(kind==='fountain'){
    s.topUp=false;s.flow=0;s.paint={x:p.x,y:p.y,r:range*.12,enabled:true,kick:s.fieldKick/z};
    const amount=s.fieldRate*s.dt*(s.demo?s.experimentRate:1)+(state.fieldRemainder||0);
    s.spawnCount=Math.floor(amount);state.fieldRemainder=amount-s.spawnCount;
    const active=state.engine?.stats?.active||0,target=s.populationTarget??s.liveLimit;
    // When full, recycle statistically at the requested rate rather than silently
    // ignoring a source or exceeding the FPS controller's chosen population.
    if(active+s.spawnCount>=target)s.turnover=Math.max(s.turnover||0,s.fieldRate/Math.max(1,active));
  }
}
function drawFieldCursor(){
  if(!state.pointerSeen||!isFieldTool(state.tool))return;
  const s=state.settings,z=s.demo===2?s.galaxyZoom:1,p=state.pointer,r=s.fieldRadius/z;
  ctx.save();if(s.demo===2){ctx.translate(800,450);ctx.scale(z,z);ctx.translate(-800,-450);}
  const color='#ffffff';
  ctx.lineWidth=1.5/z;ctx.strokeStyle=color;ctx.globalAlpha=state.drag?.field?.valueOf()? .9:.55;
  ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.setLineDash([5/z,7/z]);ctx.stroke();ctx.setLineDash([]);
  const inward=state.tool==='attract'||state.tool==='vacuum';
  for(let i=0;i<8;i++){const a=i*Math.PI/4,c=Math.cos(a),d=Math.sin(a),a0=inward?.78:.35,a1=inward?.35:.78;
    const x=p.x+c*r*a1,y=p.y+d*r*a1;ctx.beginPath();ctx.moveTo(p.x+c*r*a0,p.y+d*r*a0);ctx.lineTo(x,y);const sign=inward?1:-1;
    ctx.moveTo(x+c*sign*7/z-d*4/z,y+d*sign*7/z+c*4/z);ctx.lineTo(x,y);ctx.lineTo(x+c*sign*7/z+d*4/z,y+d*sign*7/z-c*4/z);ctx.stroke();}
  if(state.tool==='vacuum'){ctx.beginPath();ctx.arc(p.x,p.y,r*.18,0,Math.PI*2);ctx.fillStyle='#000000';ctx.fill();ctx.stroke();}
  else{ctx.beginPath();ctx.arc(p.x,p.y,state.tool==='fountain'?r*.12:5/z,0,Math.PI*2);ctx.fillStyle=color;ctx.globalAlpha=.5;ctx.fill();}
  ctx.restore();
}
async function fillMaximum(){
  if(state.changing||state.selecting||state.benchmarking)return;
  if(state.populationCeiling>200000&&!confirm('Fill all '+state.populationCeiling.toLocaleString()+' slots now? Auto will turn off. This can be slow; re-enable Auto or pause to reduce load.'))return;
  const paused=state.paused;setPaused(true);if(state.promise)await state.promise.catch(()=>{});setAuto(false);await initialize(state.mode,null,1);setPaused(paused);toast('Filled the applied maximum. Auto is OFF; turn it on to tune back to the FPS target.');
}
for(const b of document.querySelectorAll('[data-field]'))b.onclick=()=>setFieldTool(b.dataset.field);
$('field-options').onclick=()=>{const open=$('field-controls').hidden;$('field-controls').hidden=!open;$('field-options').setAttribute('aria-expanded',String(open));$('field-options').textContent=open?'Adjust ▴':'Adjust ▾';};
$('field-strength').oninput=()=>{state.settings.fieldStrength=12000*Number($('field-strength').value);$('field-strength-out').textContent=$('field-strength').value+'×';};
$('field-radius').oninput=()=>{state.settings.fieldRadius=Number($('field-radius').value);$('field-radius-out').textContent=$('field-radius').value;};
$('field-rate').onchange=()=>{state.settings.fieldRate=clamp(Math.floor(Number($('field-rate').value)||1),1,5000000);$('field-rate').value=state.settings.fieldRate;};
$('center-pour').onclick=()=>{state.lastPour={x:800,y:450};state.settings.autoPour=true;$('auto-pour').checked=true;setTool('pour');toast('Automatic sand pouring is centered. Click elsewhere to move it.');};
$('fill-maximum').onclick=()=>fillMaximum().catch(e=>notice('Fill could not complete.',String(e.message)));

const reportedCores=Math.max(1,navigator.hardwareConcurrency||2),workerCeiling=Math.min(32,reportedCores);
for(let n=2;n<=workerCeiling;n++){const o=document.createElement('option');o.value=n;o.textContent=`${n} workers`;$('cpu-workers').append(o);}
$('core-info').textContent=`Browser reports ${reportedCores} logical CPUs. Auto uses ${workerCeiling} workers maximum. These are scheduling hints, not exclusive core ownership.`;
if(matchMedia('(pointer: coarse)').matches){for(const cfg of Object.values(state.configs)){cfg.drawLimit=2147483647;cfg.renderMode='points';}}
requestAnimationFrame(frame);

window.cascade={currentSettings,applyFieldSettings,setFieldTool,fillMaximum,telemetry,chooseCompute,renderPerformance,runComparison,frameSettings,setEditorTool,queuePaint,platePath,state,initialize,selectDemo,setPlateMode,sceneData,importData,selectBackend,setAuto,setPaused,advance,runBenchmark,validateScene,CPUEngine,GPUEngine,WebGL2Engine,HybridEngine,drawOverlay};
(async()=>{
  try{
    state.glProbe=WebGL2Engine.probe();
    state.probe=await GPUEngine.probe();
    const forced=globalThis.CASCADE_TEST_MODE;
    if(globalThis.CASCADE_TEST_CAPACITY)state.populationCeiling=globalThis.CASCADE_TEST_CAPACITY;
    try{const saved=localStorage.getItem('cascade-scene-v2')||localStorage.getItem('cascade-scene-v1');if(saved&&!forced)await importData(JSON.parse(saved));}catch{}
    await selectBackend(forced||'auto');
    if(forced)setPaused(true);
    
    if($('notice').hidden&&((state.mode==='webgl'&&state.glProbe.software)||(state.mode==='gpu'&&state.probe.fallback)))toast('Software graphics adapter: timings are not physical-GPU performance.');
    window.CASCADE_READY=true;window.parent.postMessage({type:'magic-ready',demo:state.settings.demo},'*');
  }catch(e){fatal(e.message);window.CASCADE_BOOT_ERROR=e.message;}
})();

function updateClassicUI(){
 const classic=state.settings.demo>=3;
 $('storage-policy').disabled=classic;
 $('storage-policy').title=classic?'Global-neighborhood scenes use a CPU-owned Magic Container; use the isolated storage A/B below to compare holes.':'';
 if(classic)$('storage-policy').value='packed';
 for(const b of document.querySelectorAll('[data-classic]'))b.hidden=!classic;
 if(classic){
 $('experiment-kicker').textContent=state.settings.demo===3?'THE ORIGINAL SWARM / PARALLEL':'THE ORIGINAL COLLISION LAB / PARALLEL';
 $('experiment-title').textContent=state.settings.demo===3?'One field. Every particle.':'Nearby pairs. Independent outputs.';
 $('experiment-description').textContent=state.settings.demo===3?'Global cell averages drive approximate flocking. Every worker and GPU partition reads the same snapshot; interactions do not stop at shard boundaries.':'A uniform grid finds nearby disks. A Jacobi gather computes each particle’s contact response from the old state. Directed pair tests are counted; an exhausted per-particle budget is reported as incomplete.';
 $('experiment-equation').textContent='snapshot → global grid → parallel update → join → publish';
 $('experiment-caveat').textContent='CPU-owned Magic Container; shared snapshots and grid build are serial. GPU physics has state upload/readback costs. This is not the fully resident engine used by the other scenes. See the preserved serial reference for the original sequential impulse rule.';
 $('pool-explanation').textContent='The CPU owns the Magic Container, generations and swap-removal. CPU workers and/or GPU kernels update disjoint output ranges against the SAME global input. All results join before publication. Live global contacts are never replaced by isolated shards.';
 $('engine-state').textContent='GLOBAL NEIGHBORS';$('backend-badge').textContent=state.mode==='cpu'?'CPU NEIGHBOR WORKERS':state.mode==='hybrid'?'HYBRID / GLOBAL SNAPSHOT':state.mode==='gpu'?'WEBGPU ASSISTED':'WEBGL2 ASSISTED';
 $('classic-budget-row').hidden=state.settings.demo!==4;
 }
}
function renderClassicStats(s){
 $('stat-memory-note').textContent='Magic Container + global snapshots / staging estimate';
 $('stat-render').textContent=`${shortNumber(s.checks||0)} ${state.settings.demo===3?'cell visits':'directed tests'} / step`;
 $('pool-layout-label').textContent='Magic Container live slots';
 $('classic-work').textContent=s.clipped?`${shortNumber(s.clipped)} particles hit the neighbor budget — INCOMPLETE contact pass.`:'Neighborhood pass complete. Lifecycle + grid + transfers are included in FPS.';
 const h=state.engine.follow?.();$('follow-info').textContent=h?`ID ${h.id} · generation ${h.generation} · ${h.live?'dense position '+h.d:'deleted; stale handle rejected'}`:'Choose Follow ID, then click a particle.';
}
function drawClassicOverlay(){
 if($('classic-grid').checked){const cell=state.settings.demo===3?32:Math.max(10,Math.sqrt(1440000/Math.max(1,state.engine?.stats?.active||1))*.46);ctx.strokeStyle='#ffffff1c';ctx.lineWidth=1;ctx.beginPath();for(let x=0;x<1600;x+=cell){ctx.moveTo(x,0);ctx.lineTo(x,900);}for(let y=0;y<900;y+=cell){ctx.moveTo(0,y);ctx.lineTo(1600,y);}ctx.stroke();}
 const h=state.engine?.follow?.();if(h?.live){ctx.beginPath();ctx.arc(h.x,h.y,9,0,Math.PI*2);ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();}
 drawBrushCursor();const clipped=state.settings.demo===4?state.engine?.stats?.clipped||0:0;$('shape-count').textContent=clipped?`INCOMPLETE CONTACTS · ${shortNumber(clipped)} capped`:'GLOBAL NEIGHBORHOODS';
}
$('classic-turnover').oninput=()=>{state.settings.turnover=Number($('classic-turnover').value)/100;$('classic-turnover-out').textContent=$('classic-turnover').value+'% / s';};
$('classic-budget').onchange=()=>{state.settings.neighborBudget=Number($('classic-budget').value);resetAuto();};
window.addEventListener('message',async e=>{
 if(e.source!==parent||!e.data?.type?.startsWith('magic-'))return;
 try{
  if(e.data.type==='magic-handshake'){
    if(window.CASCADE_READY)parent.postMessage({type:'magic-ready',demo:state.settings.demo},'*');
    else if(window.CASCADE_BOOT_ERROR)parent.postMessage({type:'magic-error',message:window.CASCADE_BOOT_ERROR},'*');
  }
  if(e.data.type==='magic-demo')await selectDemo(Number(e.data.demo));
  if(e.data.type==='magic-visible'&&state.hostHidden!==!e.data.visible){state.hostHidden=!e.data.visible;state.lastComplete=0;state.frames=[];resetAuto();}
  if(e.data.type==='magic-pause')setPaused(!!e.data.paused);
  if(e.data.type==='magic-panel'){document.querySelector('[data-panel="'+e.data.panel+'"]')?.click();}
 }catch(err){if(e.data.type==='magic-demo')fatal(err.message);else notice('Could not change scene.',err.message);}
});
for(const b of document.querySelectorAll('[data-panel]'))b.onclick=()=>{
 for(const a of document.querySelectorAll('[data-panel]')){a.classList.toggle('active',a===b);a.setAttribute('aria-selected',String(a===b));}
 for(const p of document.querySelectorAll('.settings-page'))p.hidden=p.dataset.page!==b.dataset.panel;
};
installPlayerAccessibility();
$('player-fullscreen').onclick=async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen();}catch(e){toast('Fullscreen is unavailable in this browser context.');}};

// Parent-site benchmark controls. Same-window message ownership is checked.
let hostBenchmarkPause=false;
window.addEventListener('message', async e=>{
 if(e.source!==parent)return;const m=e.data||{};
 if(m.type==='magic-benchmark-pause'){hostBenchmarkPause=state.paused;setPaused(true);}
 if(m.type==='magic-benchmark-resume')setPaused(hostBenchmarkPause);
 if(m.type==='magic-compare'){
  try{
   $('ab-fill').value=m.fill;const before=state.comparisons.length;
   // A/B uses a retained supported scene when the selected classic adapter
   // has different globally-coupled equations. State that scope explicitly.
   if(state.settings.demo>=3){const saved=state.settings.demo;state.settings.demo=1;try{await runComparison(m.kind);if(m.kind==='storage'&&state.comparisons.length>before)state.comparisons.at(-1).methodology='Scope: Chladni reference equations, NOT the selected global-neighborhood scene. '+state.comparisons.at(-1).methodology;}finally{state.settings.demo=saved;}}
   else await runComparison(m.kind);
   const result=state.comparisons.at(-1);
   if(state.comparisons.length===before)throw Error($('compare-status').textContent);
   parent.postMessage({type:'magic-comparison',result},'*');
  }catch(e){parent.postMessage({type:'magic-comparison',error:String(e.message)},'*');}
 }
 if(m.type==='magic-stress-run'){
  const startIndex=state.results.length;
  $('bench-start').value=m.start;$('bench-target').value=m.target;$('bench-compute').checked=!!m.compute;
  const timer=setInterval(()=>parent.postMessage({type:'magic-stress',status:$('bench-status').textContent,results:state.results.slice(startIndex)},'*'),1200);
  try{await runBenchmark();}catch(e){$('bench-status').textContent=String(e.message);}
  finally{clearInterval(timer);parent.postMessage({type:'magic-stress',finished:true,status:$('bench-status').textContent,results:state.results.slice(startIndex)},'*');}
 }
 if(m.type==='magic-stress-stop')state.cancelBench=true;
});

// Measured per-scene selection. Temporary engines own their resources and are
// destroyed after each trial; the configured population ceiling never changes.
function createComputeEngine(profile,canvas,report){
  const mode=profile.mode;
  return state.settings.demo>=3?new ClassicEngine(canvas,mode,state.probe,report):
    mode==='hybrid'?new HybridEngine(canvas,state.probe,state.glProbe,report,profile.gpuKind||null):
    mode==='gpu'?new GPUEngine(canvas,state.probe,report):mode==='webgl'?new WebGL2Engine(canvas,report):new CPUEngine(canvas,report);
}
function computeSignature(){
  const s=state.settings,c=state.configs[state.mode];
  return JSON.stringify({demo:s.demo,ceiling:state.populationCeiling,width:particleCanvas.width,height:particleCanvas.height,
    modeN:s.modeN,modeM:s.modeM,shape:s.plateShape,boundary:s.plateBoundary,fluid:s.fluid,neighborBudget:s.neighborBudget,
    substeps:c.substeps,drawLimit:c.drawLimit,renderMode:c.renderMode,storage:s.storagePolicy,target:state.auto.target,
    turnover:s.turnover,objects:state.shapes,gravity:s.gravity,vibration:s.vibration});
}
async function chooseCompute(exclude=null,force=false,cpuOnly=false){
  if(state.promise)await state.promise.catch(()=>{});
  const all=computeCandidates({reported:navigator.hardwareConcurrency||2,webgpu:!!state.probe?.available,
    webgl:!!state.glProbe?.available,fluid:state.settings.demo===0&&state.settings.fluid,demo:state.settings.demo})
    .filter(p=>p.mode!=='hybrid'&&(!cpuOnly||p.mode==='cpu'))
    .map(p=>({...p,software:p.mode==='gpu'?!!state.probe?.fallback:p.mode==='webgl'?!!state.glProbe?.software:false}));
  fitAutomaticReservation(all.filter(p=>p.mode!==exclude&&!state.failed.has(p.mode)));
  resize();const key=computeSignature(),cached=state.tune.cache.get(key);
  if(!force&&cached&&cached.winner.mode!==exclude&&!state.failed.has(cached.winner.mode)){
    state.tune.record=cached;state.tune.results=cached.results;state.tune.status='Using this scene’s GPU-first selection';
    updateTunerUI();return cached.winner;
  }
  const coarse=matchMedia('(pointer: coarse)').matches;
  const reference={...currentSettings(),fluid:state.settings.demo===0&&state.settings.fluid,
    dt:1/Math.max(30,state.auto.target),mouse:{...state.settings.mouse,force:0}};
  const count=Math.max(256,Math.min(state.populationCeiling,force?
    Math.min(coarse?32000:100000,Math.max(coarse?8000:32000,state.engine?.stats?.active||0)):(coarse?8000:32000)));
  const allowed=[],skipped=[];
  // Use the same explicit-buffer allowance as automatic storage growth. This
  // remains a safety budget, not a measurement of free RAM or VRAM.
  const allocationPermission=automaticCapacityBudget();
  for(const profile of all){
    const s={...reference,cpuWorkers:Math.max(1,profile.workers),hybridGPU:profile.gpuKind||null,hybridShare:profile.share||.15};
    let reason=null;
    if(profile.software)reason='Software graphics adapter; Auto uses CPU physics when no hardware GPU is available.';
    else if(profile.mode===exclude||state.failed.has(profile.mode))reason='Excluded after an engine failure.';
    else if(capacityError(profile.mode,state.populationCeiling,s))reason=capacityError(profile.mode,state.populationCeiling,s);
    else if(estimatedBytes(profile.mode,state.populationCeiling,s,reference)>allocationPermission)
      reason='Full reservation exceeds the Auto memory allowance. Reduce the maximum, or choose this engine manually to use a larger allocation.';
    if(reason)skipped.push({...profile,ok:false,reason});else allowed.push(profile);
  }
  const old=state.engine;state.engine=null;if(old)await old.destroy().catch(()=>{});
  if(!hasSource(reference,state.shapes)){
    state.tune.record={date:new Date().toISOString(),scene:0,population:0,ceiling:state.populationCeiling,results:skipped,eligibleProfiles:allowed,winner:null,key};
    state.tune.results=skipped;state.tune.status='Add an emitter to compare particle throughput.';
    return null;
  }
  state.tune.running=true;state.tune.cancel=false;state.tune.results=[...skipped];state.tune.status='Selecting GPU compute first';
  $('loading').hidden=false;
  let rows=[];
  try{
    rows=await runGPUFirstTrials({candidates:allowed,createEngine:createComputeEngine,settings:reference,shapes:copy(state.shapes),count,maxCount:state.populationCeiling,targetFPS:state.auto.target,samples:4,
      width:particleCanvas.width,height:particleCanvas.height,budget:(p,n,s)=>budgetMiB(p.mode,n,s,reference),
      cancelled:()=>state.tune.cancel||document.hidden,
      onProgress:profile=>{state.tune.status=`Testing ${profile.label} · ${shortNumber(profile.population||count)} particles`;$('loading-text').textContent=state.tune.status;updateTunerUI();},
      onResult:row=>{state.tune.results.push(row);updateTunerUI();}});
    const winner=fastestMeasured(rows);
    // A failed large GPU allocation must not strand the CPU fallback. Automatic
    // capacity may shrink to fit it; a user-pinned ceiling remains exact.
    if(!winner&&!cpuOnly&&state.capacityGrowth.enabled&&!state.tune.cancel&&!document.hidden&&
       skipped.some(p=>p.mode==='cpu'&&!state.failed.has('cpu')&&exclude!=='cpu')){
      return await chooseCompute(exclude,true,true);
    }
    const record={date:new Date().toISOString(),scene:state.settings.demo,population:winner?.population||count,initialPopulation:count,ceiling:state.populationCeiling,
      width:particleCanvas.width,height:particleCanvas.height,renderMode:reference.renderMode,substeps:reference.substeps,
      warmup:2,measured:4,method:'Hardware GPUs first: choose the largest tested live population within 94% of the frame budget. CPU workers are compared only if no GPU succeeds. Completed rendering included; matched physics and reservation; allocation excluded.',
      results:[...skipped,...rows],eligibleProfiles:allowed,winner,key};
    state.tune.record=record;
    if(winner){
      state.tune.cache.set(key,record);state.tune.status=winner.mode==='cpu'?'CPU fallback selected; no compatible hardware GPU succeeded':'GPU selected at its largest measured population';
      // Compare identical rendering and substeps, and keep those exact settings.
      Object.assign(state.configs[winner.mode],{renderMode:reference.renderMode,substeps:reference.substeps,drawLimit:reference.drawLimit});
    }else state.tune.status='No completed comparison · checking compatible fallbacks';
    return winner;
  }finally{state.tune.running=false;$('loading').hidden=true;telemetry.reset();updateTunerUI();}
}
function updateTunerUI(){
  if(!$('tuner-status'))return;
  const tune=state.tune,record=tune.record,selected=record?.winner;
  let text=tune.status;
  if(!tune.running&&state.requestedMode==='auto'&&selected){
    const stale=record.key!==computeSignature();
    text=`${selected.label} · ${shortNumber(selected.confirmedCount||selected.population||record.population)} tested particles (${selected.p90.toFixed(1)} ms p90). `+
      (stale?'Settings changed; retest to compare.':'Population continues to adapt during play.');
  }
  $('tuner-status').textContent=text;
  $('cancel-tuning').hidden=!tune.running;
  $('retest-compute').disabled=tune.running||state.changing||state.selecting||state.benchmarking;
  const tbody=$('tuning-results');tbody.replaceChildren();
  for(const r of tune.results){const tr=document.createElement('tr');if(selected?.id===r.id&&r.ok)tr.className='winner';
    for(const text of [r.label,r.ok?(r.confirmedCount>0?shortNumber(r.confirmedCount)+' live':'No count within target'):'Not ranked',r.ok?r.p90.toFixed(2)+' ms':'—']){const td=document.createElement('td');td.textContent=text;tr.append(td);}
    if(r.reason){tr.title=r.reason;const td=tr.firstElementChild;const note=document.createElement('small');note.textContent=' · '+r.reason;note.style.display='block';td.append(note);}tbody.append(tr);}
}
function renderPerformance(force=false){
  const now=performance.now();if(!force&&now-state.tune.lastDraw<250)return;state.tune.lastDraw=now;
  const m=telemetry.summary(state.auto.target,now),ms=x=>x===null||x===undefined?'—':x.toFixed(2)+' ms';
  const paused=state.paused||document.hidden||state.hostHidden;
  $('perf-state').textContent=state.tune.running?'CALIBRATING':paused?'LAST SAMPLE · PAUSED':m.samples?'LIVE':'WAITING';
  $('perf-frame').textContent=ms(m.medianMs)+' / '+m.budgetMs.toFixed(1)+' ms';
  $('perf-frame-bar').value=Math.min(100,m.frameBudgetPercent||0);
  $('perf-frame-note').textContent=m.samples?`${m.frameBudgetPercent?.toFixed(0)||0}% of target frame budget · median completed step. Not CPU utilization.`:'Waiting for completed simulation steps.';
  $('perf-p95').textContent=`p95 ${ms(m.p95Ms)} · ${m.samples} rolling samples`;
  const workers=m.workers||0;
  $('perf-cpu').textContent=workers?ms(m.cpuTaskMeanMs)+' Σ / step':'No CPU physics workers';
  $('perf-cpu-bar').value=Math.min(100,m.cpuDutyPercent||0);
  $('perf-cpu-note').textContent=workers?(m.cpuDutyPercent===null?'Measuring worker intervals…':`${m.cpuDutyPercent.toFixed(1)}% worker-duty estimate across ${workers} worker${workers===1?'':'s'}. Elapsed intervals, not OS CPU%.`):'Physics is submitted to the GPU. Main-thread scheduling and drawing still use the CPU.';
  $('perf-workers').textContent=`${workers} active worker${workers===1?'':'s'} · browser reports ${navigator.hardwareConcurrency||'?'} logical CPUs\nMain-thread instrumented work: ${ms(m.mainThreadMeanMs)} / step`;
  const gpu=m.gpu;
  $('perf-gpu').textContent=gpu?`${ms(gpu.computeMs)} compute`:'Timer unavailable';
  if(gpu&&gpu.computeMs===null&&gpu.renderMs!==null)$('perf-gpu').textContent=ms(gpu.renderMs)+' render';
  $('perf-gpu-bar').value=Math.min(100,m.gpuBudgetPercent||0);
  $('perf-gpu-note').textContent=gpu?`${ms(gpu.renderMs)} render · ${(m.gpuBudgetPercent||0).toFixed(1)}% of target budget in measured GPU intervals. ${gpu.scope}. Not total GPU utilization.`:'Optional GPU timing is unavailable or not yet fresh. Completed-step latency is still measured; no utilization value is invented.';
  $('perf-transfer').textContent=m.gpuRoundTripMs===null?'GPU query results may arrive after their frame.':`GPU branch round-trip: ${ms(m.gpuRoundTripMs)} · includes transfers / readback, not GPU-only execution.`;
  $('perf-memory').textContent=((m.bytes||state.engine?.stats?.bytes||0)/MIB).toFixed(1)+' MiB';
  $('perf-memory-note').textContent='Explicit simulation buffers and staging estimate. Does not include total JS heap, canvas, browser or driver allocations; not a free-memory reading.';
  $('perf-rate').textContent=m.particlesPerSecond===null?'Waiting for a complete interval.':`${shortNumber(m.particlesPerSecond)} particle-steps / s · ${shortNumber(m.active||0)} live · ${shortNumber(m.drawn||0)} drawn.`;
}

// Fit the complete embedded player instead of clipping the canvas when its
// controls wrap on narrow screens. Ignore viewport height to avoid feedback.
let playerHeightFrame=0;
function publishPlayerHeight(){
  if(parent===window)return;
  cancelAnimationFrame(playerHeightFrame);playerHeightFrame=requestAnimationFrame(()=>{
    const height=Math.ceil(document.querySelector('.workspace').getBoundingClientRect().height);
    if(Number.isFinite(height)&&height>0)parent.postMessage({type:'magic-player-height',height},'*');
  });
}
new ResizeObserver(publishPlayerHeight).observe(document.querySelector('.workspace'));
window.addEventListener('resize',publishPlayerHeight);publishPlayerHeight();
