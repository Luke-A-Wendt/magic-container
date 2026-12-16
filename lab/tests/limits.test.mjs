import assert from 'node:assert/strict';
import {DEFAULTS,TYPE,INVALID,shape,plateInside,experimentAlive,ExperimentRuntime,populationPolicy} from '../src/common.js';
import {CPUPool} from '../src/cpu-pool.js';
import {SlotPool} from '../src/slot-pool.js';
import {runStorageComparison,runSpatialComparison} from '../src/benchmarks.js';
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++;};
const base={...DEFAULTS,demo:1,fill:0,topUp:false,flow:0,spawnCount:0,turnover:0,grainJitter:0,vibration:0,mouse:{...DEFAULTS.mouse},paint:{enabled:false},eraser:{enabled:false},edgeFall:true};
for(const Pool of [CPUPool,SlotPool]){
 for(const plateShape of [0,1,4]){
  const s={...base,plateShape,fill:1},p=new Pool(1025,s,[]);
  for(let id=0;id<p.capacity;id++){const d=p.sparse[id];ok(plateInside(p.state[4*d],p.state[4*d+1],plateShape),'Initial seed on support '+plateShape);}
  p.check();
 }
 const p=new Pool(1025,base,[]),paint={x:800,y:240,r:32,enabled:true};
 let a=p.step({...base,paint,spawnCount:137},[]);ok(a.born===137&&p.n===137,'Exact blob allocation');
 for(let id=0;id<p.capacity;id++)if(p.sparse[id]!==INVALID){let d=p.sparse[id];ok(Math.hypot(p.state[4*d]-paint.x,p.state[4*d+1]-paint.y)<=32.001,'Uniform disk within radius');}
 let handle={id:0,generation:p.generation[0]};const outside=p.sparse[0];p.state[4*outside]=100;p.state[4*outside+1]=450;
 a=p.step(base,[]);ok(a.dead===1&&p.n===136,'Off-plate deletion');ok(!p.contains(handle),'Deletion invalidates handle');
 a=p.step({...base,paint,spawnCount:200,liveLimit:150},[]);ok(p.n===150&&a.born===14&&a.rejected===186,'Hard active cap');
 a=p.step({...base,eraser:{x:800,y:240,r:50,enabled:true}},[]);ok(p.n===0&&a.dead===150,'Erase brush removes all painted points');
 a=p.step({...base,paint:{x:425,y:75,r:1,enabled:true},plateShape:1,spawnCount:22},[]);ok(p.n===22,'Pour outside disk is a real birth');
 a=p.step({...base,plateShape:1},[]);ok(p.n===0&&a.dead===22,'Sand outside disk falls out next epoch');
 for(let k=0;k<120;k++){const limit=(k*91)%1026;a=p.step({...base,populationTarget:limit,topUp:true,turnover:.8},[]);ok(p.n===limit,'Top up exact limit through churn');ok(p.check(),'Invariant');}
 a=p.step({...base,liveLimit:0},[]);ok(p.n===0,'Zero limit empties');
 const g={...base,demo:2,galaxyWrap:false,galaxyGravity:0,cullRadius:10000,paint:{x:800,y:450,r:2,enabled:true},spawnCount:59};
 a=p.step(g,[]);ok(p.n===59,'Paint galaxy');
 const hole=shape(TYPE.BLACKHOLE,800,450,0,0,10,.5);
 a=p.step({...g,spawnCount:0},[hole]);ok(p.n===0&&a.dead===59,'Absorbing horizon deletes near stars');
 a=p.step({...g,paint:{x:2500,y:450,r:1,enabled:true}},[]);ok(p.n===59,'Paint beyond cull boundary');
 a=p.step({...g,spawnCount:0,cullRadius:900},[]);ok(p.n===0&&a.dead===59,'Distant stars culled');
 ok(p.check(),'Final invariant');
}
const prepared=new ExperimentRuntime(base).prepare({...base,demo:2,holes:[shape(TYPE.BLACKHOLE,800,450,0,0,10,1)],cullRadius:0});
ok(!experimentAlive(900,450,prepared,700,450),'Swept crossing absorbs even when endpoints outside');
ok(experimentAlive(900,480,prepared,700,480),'Near miss survives');
ok(!experimentAlive(NaN,0,prepared),'Nonfinite killed');
ok(populationPolicy({...base,liveLimit:0},100).limit===0,'Zero population allowed');
const storage=runStorageComparison({capacity:2000,fill:.2,churn:.8,settings:{...base,edgeFall:false},shapes:[]});
ok(storage.rows.every(r=>r.active===400),'Storage comparison matched live counts');
const spatial=runSpatialComparison({count:4000});ok(spatial.exactMatches,'Grid, tree, direct exact ID sets');
console.log(JSON.stringify({ok:true,checks,storage,spatial,note:'Executed Node CPU correctness and local benchmark. These timings are not GPU, C++, Firefox, or user-device speed claims.'},null,2));
