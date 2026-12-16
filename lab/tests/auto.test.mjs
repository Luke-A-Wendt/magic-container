import assert from 'node:assert/strict';
import {AutoPopulation,FramePacer} from '../src/auto-population.js';
import {CPUPool} from '../src/cpu-pool.js';
import {DEFAULTS,scenePreset,TYPE,shape} from '../src/common.js';
let checks=0;function check(condition,message){assert.ok(condition,message);checks++;}
function feed(c,interval,work,options={}){let last=null;for(let i=0;i<150;i++){const d=c.observe({intervalMs:interval,workMs:work,count:10000,min:1000,max:100000,target:60,...options});if(d)last=d;}return last;}
let c=new AutoPopulation();check(feed(c,1000/60,4).count>10000,'Headroom increases real population');
c.reset();check(feed(c,1000/20,40).count<10000,'Overload reduces population');
c.reset();check(feed(c,1000/60,15.8).count===10000,'Hysteresis holds near the frame budget');
c.reset();check(feed(c,1000/60,4,{max:10000}).count===10000,'Maximum respected');
c.reset();check(feed(c,1000/10,90,{count:1000}).count===1000,'Minimum respected');
c.reset();check(feed(c,1000/30,8,{target:30}).count>10000,'30 FPS can increase load');
c.reset();check(feed(c,1000/30,8,{target:60}).count<10000,'Impossible refresh does not falsely report 60 FPS');
c.reset();check(c.observe({intervalMs:0,workMs:0,count:100,min:1,max:100,target:60})===null,'Invalid input ignored');
feed(c,16.67,4);c.reset();check(c.samples.length===0&&c.elapsed===0,'Pause/resume clears stale measurements');
const objects=scenePreset(),s={...DEFAULTS,fill:1};const pool=new CPUPool(4096,s,objects);
let first={id:pool.ids[4000],generation:pool.generation[pool.ids[4000]]};
for(const n of [2048,1025,257,0,1,4096,500,4000,1,0,4096]){
 const r=pool.step({...s,populationTarget:n},objects);check(r.active===n,'CPU exact live target '+n);check(pool.check(),'CPU maps survive adjustment');
}
check(!pool.contains(first),'Shrinking invalidates removed CPU handles');
let r=pool.step({...s,populationTarget:8192},objects);check(r.active===4096,'Target clamped to capacity');
const empty=new CPUPool(256,{...s,fill:0},[]);r=empty.step({...s,populationTarget:128},[]);check(r.active===0,'No phantom births without source');
const overflow=new CPUPool(100,s,[shape(TYPE.SOURCE,10,10,100,10)]);
for(let i=0;i<20;i++){const r=overflow.step({...s,populationTarget:63,turnover:1,dt:1,gravity:0},objects);check(r.active===63,'Auto replaces deaths');check(overflow.check(),'Top-up inverse map');}
for(const refresh of [30,60,75,90,120,144,165])for(const target of [15,30,60]){
 const pacer=new FramePacer();let frames=0;
 for(let i=0;i<refresh*10;i++)if(pacer.ready(i*1000/refresh,target))frames++;
 check(Math.abs(frames/10-Math.min(refresh,target))<.3,`Pacing ${target} FPS on ${refresh} Hz: ${frames/10}`);
 pacer.reset();check(pacer.next===0,'Pacer resets after visibility change');
}
console.log(JSON.stringify({ok:true,checks,coverage:'Synthetic 15/30/60 FPS feedback, overload, headroom, bounds, reset; CPU adaptive targets, stale handles, no-source behavior, replacement'},null,2));
