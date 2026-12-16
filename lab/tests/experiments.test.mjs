import assert from 'node:assert/strict';
import {DEFAULTS,PLATE,chladniField,ExperimentRuntime,makeGalaxyCores,hash32} from '../src/common.js';
import {CPUPool} from '../src/cpu-pool.js';
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};
const meanField=(pool,s)=>{let a=0;const tmp=new Float64Array(3);for(let i=0;i<pool.n;i++)a+=Math.abs(chladniField((pool.state[4*i]-PLATE.x)/PLATE.size,(pool.state[4*i+1]-PLATE.y)/PLATE.size,s.modeN,s.modeM,tmp)[0]);return a/pool.n;};
// Legacy closed-box fixture; open support is covered by limits.test.mjs.
const s={...DEFAULTS,demo:1,fill:1,flow:0,edgeFall:false,cullRadius:0,mouse:{...DEFAULTS.mouse}};
const sand=new CPUPool(2048,s,[]);const before=meanField(sand,s);
for(let frame=0;frame<240;frame++)sand.step(s,[]);
const after=meanField(sand,s);ok(sand.n===2048,'Sand survives without waterfall sources');ok(after<before*.15,'Sand moves toward nodal lines');
for(let i=0;i<sand.n;i++){ok(sand.state[i*4]>=421&&sand.state[i*4]<=1179,'Plate X boundary');ok(sand.state[i*4+1]>=71&&sand.state[i*4+1]<=829,'Plate Y boundary');}
let dead={id:sand.ids[sand.n-1],generation:1};sand.step({...s,populationTarget:513},[]);ok(sand.n===513,'Sand Auto shrink');ok(!sand.contains(dead),'Shrunk handle invalidated');sand.step({...s,populationTarget:2048},[]);ok(sand.n===2048,'Sand Auto grow without source');sand.check();
for(const [n,m]of [[2,3],[5,8],[7,11]]){const mode={...s,modeN:n,modeM:m},population=new CPUPool(2048,mode,[]);const start=meanField(population,mode);for(let f=0;f<240;f++)population.step(mode,[]);ok(meanField(population,mode)<start*.2,'Scattered grains find mode '+n+','+m);}
for(let j=0;j<11;j++){const x=j/10;ok(Math.abs(chladniField(x,x,3,5)[0])<1e-12,'Analytic diagonal is nodal');}
const g={...s,demo:2,galaxyMassRatio:.7},stars=new CPUPool(2048,g,[]),start=Array.from(stars.state);
let stats;for(let f=0;f<480;f++)stats=stars.step(g,[]);
ok(stars.n===2048,'Stars stay alive, including offscreen stars');ok(stars.check(),'Star mappings valid');
let dist=0;for(let i=0;i<stars.n;i++)for(let k=0;k<4;k++){ok(Number.isFinite(stars.state[4*i+k]),'Finite star state');dist+=Math.abs(stars.state[4*i+k]-start[4*i+k]);}
ok(dist>2048*20,'Stars evolve rather than remain a static drawing');
const c=stats.cores,m=g.galaxyMassRatio;ok(Math.abs((c[0]+m*c[4])/(1+m)-800)<1e-8,'Core center-of-mass x conserved');ok(Math.abs((c[1]+m*c[5])/(1+m)-450)<1e-8,'Core center-of-mass y conserved');
ok(Math.abs(c[2]+m*c[6])<1e-8&&Math.abs(c[3]+m*c[7])<1e-8,'Core momentum conserved');
const t=stars.time;stars.step({...g,populationTarget:127},[]);stars.step({...g,populationTarget:1800},[]);ok(stars.n===1800&&stars.time>t,'Galaxy population changes without resetting encounter');
const render=stars.renderData(g);ok(render.tags.length===render.count,'CPU renderer receives origin tags');for(let i=0;i<render.count;i++)ok(render.tags[i]===(hash32(stars.ids[i])&1),'Origin tag survives swap-removal');
for(const limit of [1024,512,256,128]){const tags=stars.renderData({...g,drawLimit:limit}).tags;const blue=tags.reduce((a,b)=>a+b,0);ok(blue>tags.length*.25&&blue<tags.length*.75,'Strided rendering retains both galaxy origins');}
const runtime=new ExperimentRuntime(g),initial=makeGalaxyCores(g);let maxRelativeEnergyDrift=0;
const energy=c=>.5*(c[2]**2+c[3]**2+m*(c[6]**2+c[7]**2))-9000000*m/Math.sqrt((c[4]-c[0])**2+(c[5]-c[1])**2+g.galaxySoftening**2);
const e0=energy(initial);for(let i=0;i<1200;i++){const e=energy(runtime.prepare(g,true).cores);maxRelativeEnergyDrift=Math.max(maxRelativeEnergyDrift,Math.abs((e-e0)/e0));}
ok(maxRelativeEnergyDrift<.002,'Core orbital energy has bounded integration error');
console.log(JSON.stringify({ok:true,checks,sandMeanAbsFieldBefore:before,sandMeanAbsFieldAfter:after,coreMaximumRelativeEnergyDrift:maxRelativeEnergyDrift,note:'Executed CPU tests; not hardware throughput measurements.'},null,2));
