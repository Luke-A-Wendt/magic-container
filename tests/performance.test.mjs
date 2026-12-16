import assert from 'node:assert/strict';
import {DemoTelemetry,perfQuantile} from '../lab/src/demo-telemetry.js';
import {computeCandidates,fastestMeasured} from '../lab/src/compute-tuner.js';
let checks=0;function ok(x,label){assert.ok(x,label);checks++;}
const s=new DemoTelemetry(4);
ok(perfQuantile([null,undefined,NaN])===null,'Unavailable is not zero');
ok(perfQuantile([1,3,2],.5)===2,'Median');
for(let i=0;i<6;i++)s.record({active:600000,drawn:1000,bytes:64000000,completionMs:8,cpuTaskSumMs:12,workers:2,mainThreadMs:1,gpuComputeMs:4,gpuRenderMs:2,gpuTimingAt:50+i},1000/30,50+i);
let m=s.summary(30,100);
ok(m.samples===4,'Bounded window');ok(Math.abs(m.cpuDutyPercent-18)<1e-8,'Worker-duty denominator counts workers and elapsed intervals');
ok(Math.abs(m.frameBudgetPercent-24)<1e-8,'Latency / target budget, not hardware utilization');
ok(m.gpu.computeMs===4&&m.gpu.renderMs===2,'Separate GPU compute / render times');
ok(Math.abs(m.particlesPerSecond-18000000)<1e-5,'Throughput is particle-steps, not rendered count');
ok(m.bytes===64000000,'Accounted explicit buffers');
ok(s.summary(30,3000).gpu===null,'Stale timers are unavailable');
s.record({completionMs:8,workers:2,cpuTaskSumMs:12,active:1,gpuTimerDisjoint:true},33,110);
ok(s.summary(30,111).gpu===null,'Disjoint timers invalidated');
s.reset();ok(s.summary(60,100).medianMs===null,'No invented initial performance');
s.record({completionMs:4,workers:0,cpuTaskSumMs:0},16.6,10);
ok(s.summary(60,12).cpuDutyPercent===null,'No CPU workers is not hardware 0%');
for(const demo of [0,1,2,3,4]){
 const profiles=computeCandidates({reported:8,webgl:true,webgpu:true,demo});
 ok(profiles.some(p=>p.mode==='cpu'&&p.workers===1),'Scene '+demo+' single CPU candidate');
 ok(profiles.some(p=>p.mode==='cpu'&&p.workers===8),'Scene '+demo+' available multicore candidate');
 ok(profiles.some(p=>p.mode==='gpu')&&profiles.some(p=>p.mode==='webgl'),'Scene '+demo+' both GPU APIs');
 ok(profiles.filter(p=>p.mode==='hybrid').length===2,'Scene '+demo+' two hybrid GPU choices');
}
const pressure=computeCandidates({reported:8,webgl:true,webgpu:true,demo:0,fluid:true});
ok(pressure.every(p=>p.mode==='gpu'||p.mode==='cpu'&&p.workers===1),'Do not compare cheaper ballistic math against pressure');
const profiles=computeCandidates({reported:1,webgpu:false,webgl:false});
ok(profiles.length===1&&profiles[0].workers===1,'CPU-only device');
ok(computeCandidates({reported:256}).every(p=>p.workers<=32),'Worker safeguard');
let winner=fastestMeasured([{ok:false,p90:0},{ok:true,id:'a',median:4,p90:5},{ok:true,id:'b',median:1,p90:7}]);
ok(winner.id==='a','Lowest p90 wins, failed candidates excluded');
ok(fastestMeasured([{ok:false,p90:1}])===null,'No successful test is not a proven winner');
console.log(JSON.stringify({ok:true,checks,scope:'Deterministic telemetry math, missing/stale timers, candidate coverage, physics consistency, ranking'},null,2));
