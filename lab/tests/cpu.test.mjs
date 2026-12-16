import assert from 'node:assert/strict';
import {CPUPool} from '../src/cpu-pool.js';
import {DEFAULTS,scenePreset,TYPE,shape,hash32,INVALID,bytesForGPU} from '../src/common.js';
const s={...DEFAULTS,mouse:{...DEFAULTS.mouse},fill:0,flow:0,turnover:0};
const sources=[shape(TYPE.SOURCE,600,50,900,50,8)];
let checks=0;
function check(p){assert.equal(p.check(),true);checks++;}
for(const capacity of [1,2,255,256,257,1024]){
 const p=new CPUPool(capacity,s,sources),handles=[];
 for(let i=0;i<capacity;i++){const h=p.insert(s,sources);assert.ok(p.contains(h));handles.push(h);}
 assert.equal(p.insert(s,sources),null);check(p);
 for(const h of handles){assert.equal(p.erase(h),true);assert.equal(p.contains(h),false);assert.equal(p.erase(h),false);check(p);}
 assert.equal(p.n,0);assert.equal(p.freeCount,capacity);
 const stale=handles[0],h=p.insert(s,sources);assert.ok(p.contains(h));assert.equal(p.contains(stale),false);check(p);
}
{
 const p=new CPUPool(512,s,sources),model=new Map();let r=1234;
 for(let i=0;i<30000;i++){
  r=hash32(r+1);
  if((r%3)!==0&&model.size<512){const h=p.insert(s,sources);model.set(h.id,h);}
  else if(model.size){const list=[...model.values()],h=list[r%list.length];assert.ok(p.erase(h));model.delete(h.id);assert.equal(p.contains(h),false);}
  assert.equal(p.n,model.size);if(i%31===0){check(p);for(const h of model.values())assert.ok(p.contains(h));}
 }
 check(p);
 assert.equal(p.contains({id:-1,generation:1}),false);assert.equal(p.contains({id:1.5,generation:1}),false);assert.equal(p.contains(null),false);
}
{
 const p=new CPUPool(1,s,sources),h=p.insert(s,sources);p.generation[h.id]=INVALID;
 assert.equal(p.erase({id:h.id,generation:INVALID}),true);assert.equal(p.retired,1);assert.equal(p.freeCount,0);assert.equal(p.insert(s,sources),null);check(p);
}
{
 const opts={...s,fill:1,turnover:60},p=new CPUPool(513,opts,sources);
 const h={id:p.ids[0],generation:1};
 for(let i=0;i<30;i++){const stats=p.step(opts,sources,513);assert.equal(stats.dead,513);assert.equal(stats.born,513);assert.equal(stats.active,513);check(p);}
 assert.equal(p.contains(h),false);
 for(let id=0;id<513;id++)assert.equal(p.generation[id],31);
}
{
 const opts={...s,fill:1,flow:0,gravity:0,drag:0},drain=shape(TYPE.DRAIN,0,450,1600,450,800),p=new CPUPool(1025,opts,sources);
 const stats=p.step(opts,[...sources,drain],0);assert.equal(stats.active,0);assert.equal(stats.dead,1025);check(p);
 p.step(opts,sources,1025);assert.equal(p.n,1025);check(p);
}
{
 const opts={...DEFAULTS,mouse:{x:800,y:450,force:-1000,range:200},fill:.8,fluid:true,turnover:.3},sh=scenePreset('cascade');
 const p=new CPUPool(3000,opts,sh);
 for(let i=0;i<100;i++){p.step(opts,sh);check(p);for(let j=0;j<p.n*4;j++)assert.ok(Number.isFinite(p.state[j]));}
 const data=p.renderData({...opts,drawLimit:100});assert.ok(data.count<=100);assert.equal(data.data.length,data.count*4);
 const disabled=p.renderData({...opts,renderMode:'off'});assert.equal(disabled.count,0);
}
assert.equal(bytesForGPU(1000000),52172064);
console.log(JSON.stringify({ok:true,checks,randomOperations:30000,pressureEpochs:100,fullReplacementEpochs:30},null,2));
