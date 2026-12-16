import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {warmPopulation,restartPopulation,recoverPopulation,fallbackProfiles} from '../lab/src/runtime-policy.js';

let checks=0;
const ok=(value,message)=>{assert.ok(value,message);checks++;};
const opts={capacity:2_000_000,mode:'cpu',demo:3,target:30,workers:4};
for(const target of [15,30,60]){
  const fast={scene:3,population:32000,winner:{mode:'cpu',workers:4,ok:true,p90:1}};
  const slow={scene:3,population:32000,winner:{mode:'cpu',workers:4,ok:true,p90:70}};
  ok(warmPopulation({...opts,target,measurement:fast})>50000,'Measured headroom starts above the previous fixed 50K');
  ok(warmPopulation({...opts,target,measurement:fast})<=250000,'Extrapolated start remains bounded');
  ok(warmPopulation({...opts,target,measurement:slow})<32000,'Slow hardware starts with less work');
  ok(warmPopulation({...opts,target,coarse:true,measurement:fast})<=32000,'Mobile warm start remains conservative');
  ok(warmPopulation({...opts,target,capacity:256,measurement:fast})===256,'The applied ceiling is never exceeded');
  ok(recoverPopulation({enabled:true,count:2e6,min:1000,max:2e6,target,workMs:6500})<50000,'One slow completed step triggers a useful recovery');
}
ok(warmPopulation({...opts,measurement:{scene:4,population:32000,winner:{mode:'cpu',ok:true,p90:1}}})===50000,'Do not extrapolate from another scene');
ok(warmPopulation({...opts,measurement:{scene:3,population:32000,winner:{mode:'webgl',ok:true,p90:1}}})===50000,'Do not extrapolate from another compute backend');
ok(warmPopulation({...opts,workers:1,measurement:{scene:3,population:32000,winner:{mode:'cpu',workers:4,ok:true,p90:1}}})===50000,'Do not extrapolate from a faster worker profile');
ok(warmPopulation({...opts,mode:'hybrid',gpuKind:'webgl',share:.15,measurement:{scene:3,population:32000,winner:{mode:'hybrid',workers:4,gpuKind:'gpu',share:.15,ok:true,p90:1}}})===50000,'Do not extrapolate from another hybrid device');
ok(restartPopulation({capacity:2e6,autoEnabled:true,autoTarget:74000,active:70000})===74000,'Restart keeps the current adaptive target instead of filling 2M');
ok(restartPopulation({capacity:2e6,autoEnabled:false,autoTarget:74000,active:123456})===123456,'Manual restart keeps the live population');
ok(recoverPopulation({enabled:false,count:2e6,min:1000,max:2e6,target:30,workMs:6500})===null,'Manual populations are never silently changed');
ok(recoverPopulation({enabled:true,count:1000,min:1000,max:2e6,target:30,workMs:6500})===null,'Minimum count respects the explicit bound');
ok(recoverPopulation({enabled:true,count:2e6,min:1000,max:2e6,target:30,workMs:20})===null,'Ordinary frames remain under the rolling controller');

const cpu={id:'cpu-4',mode:'cpu',workers:4,ok:true,p90:5},gl={id:'webgl',mode:'webgl',ok:true,p90:3},gpu={id:'gpu',mode:'gpu',ok:false,reason:'Memory allowance exceeded'};
const fallback=fallbackProfiles({eligibleProfiles:[cpu,gl],results:[gpu,cpu,gl]},gl);
ok(fallback.map(p=>p.mode).join(',')==='webgl,cpu','Fallback stays inside memory-approved candidates');
ok(fallback[1].workers===4,'Fallback restores its own tested worker count');
ok(fallbackProfiles({eligibleProfiles:[],results:[gpu]},gpu).length===0,'A rejected profile cannot enter through the winner argument');
ok(fallbackProfiles({eligibleProfiles:[gl],results:[{...gl,ok:false,reason:'Shader compile failed'}]}).length===0,'Failed trials are not silently retried');
ok(fallbackProfiles({eligibleProfiles:[gl],results:[{...gl,ok:false,reason:'Selection interrupted; no result recorded.'}]}).length===1,'Interrupted probes may use an eligible unranked fallback');
ok(fallbackProfiles({eligibleProfiles:[gl,{id:'cpu-1',mode:'cpu',workers:1}],results:[]})[0].mode==='webgl','Cancelled tuning still tries a compatible GPU before CPU');

// Execute the actual overlay function against a minimal drawing context. This
// reproduces the universal-field drag that used to dereference missing endpoints.
const app=readFileSync(new URL('../lab/src/app.js',import.meta.url),'utf8');
const overlaySource=app.slice(app.indexOf('function drawOverlay(){'),app.indexOf('\nfunction updateOutput'));
const ctx=new Proxy({},{get:()=>()=>{},set:()=>true});
let drafts=0,fields=0;
const state={settings:{demo:0},shapes:[],tool:'attract',drag:null};
const draw=new Function('ctx','overlay','state','W','H','MAX_SHAPES','drawExperimentOverlay','drawFieldCursor','drawObject','draft','$',overlaySource+'; return drawOverlay;')(
  ctx,{width:1600,height:900},state,1600,900,64,()=>{},()=>fields++,()=>{},(a,b)=>{assert.ok(a&&b);drafts++;return{};},()=>({textContent:'',classList:{toggle(){}}}));
for(const tool of ['attract','repel','vacuum','fountain']){
  state.tool=tool;state.drag={field:true};draw();ok(drafts===0,tool+' does not create an invalid object draft');
}
ok(fields===4,'All four field cursors are drawn');
state.tool='wall';state.drag={start:{x:1,y:1},end:{x:20,y:20},tool:'wall'};draw();ok(drafts===1,'Real object drafts still render');

// Exercise the real shortcut handler without replacing native button behavior.
const keyStart=app.indexOf("document.addEventListener('keydown',e=>{");
const keyEnd=app.indexOf("\ndocument.addEventListener('visibilitychange'",keyStart);
let keyHandler,pauses=0,selectedTool=null;
new Function('document','state','setFieldTool','setPaused','undo','pushHistory','setTool',app.slice(keyStart,keyEnd))(
  {addEventListener:(_,fn)=>keyHandler=fn},state,t=>selectedTool=t,()=>pauses++,()=>{},()=>{},()=>{});
state.settings.mouse={force:0};state.settings.eraser={enabled:false};
let prevented=0;
keyHandler({key:' ',code:'Space',target:{closest:()=>({tagName:'BUTTON'})},preventDefault:()=>prevented++});
ok(pauses===0&&prevented===0,'Space on a focused button retains native activation');
keyHandler({key:' ',code:'Space',target:{closest:()=>null},preventDefault:()=>prevented++});
ok(pauses===1&&prevented===1,'Space on the canvas still pauses');
keyHandler({key:'4',target:{closest:()=>null}});ok(selectedTool==='fountain','Canvas tool shortcuts remain active');
state.drag={field:true};keyHandler({key:'Escape',target:{closest:()=>({})}});ok(state.drag===null,'Escape always releases a gesture');

// Retuning temporarily releases the main engine. These user actions must not
// enter benchmark mode or dereference that absent engine during the transition.
for(const name of ['runBenchmark','runComparison']){
  const start=app.indexOf('async function '+name+'('),end=app.indexOf('\n}',start)+2;
  const busy={selecting:true,engine:null,benchmarking:false};let message='';
  const fn=new Function('state','$',app.slice(start,end)+'; return '+name+';')(busy,()=>({set textContent(value){message=value;}}));
  await fn();ok(!busy.benchmarking&&message.includes('Wait for compute selection'),name+' safely defers while retuning');
}
const drainStart=app.indexOf('function drainPendingDemo(){'),drainEnd=app.indexOf('\nasync function selectDemo',drainStart);
const queued={changing:true,selecting:false,pendingDemo:4};const events=[];
const drain=new Function('state','setTimeout','selectDemo','fatal',app.slice(drainStart,drainEnd)+'; return drainPendingDemo;')(
  queued,fn=>events.push(fn),async demo=>events.push(demo),message=>{throw Error(message);});
drain();ok(events.length===0&&queued.pendingDemo===4,'Scene remains queued during direct reinitialization');
queued.changing=false;drain();ok(events.length===1&&queued.pendingDemo===null,'Direct initialize releases one pending scene');
events[0]();await Promise.resolve();ok(events[1]===4,'Queued scene is actually selected after release');

console.log(JSON.stringify({ok:true,checks,scope:'Measured warm starts, population-preserving restart, prompt overload recovery, real waterfall overlay and shortcut regressions. Host-side tests; no browser or physical-GPU performance claim.'},null,2));
