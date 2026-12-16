import {CPUPool} from './cpu-pool.js';
import {SlotPool} from './slot-pool.js';
import {DEFAULTS,random32,INVALID,scenePreset} from './common.js';
const quantile=(a,p)=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor((b.length-1)*p)];};
export function runStorageComparison({capacity=50000,fill=.5,churn=.6,settings=DEFAULTS,shapes=scenePreset()}={}){
  capacity=Math.max(1000,Math.min(500000,Math.floor(capacity)));fill=Math.max(.01,Math.min(.99,fill));
  const count=Math.floor(capacity*fill),s={...DEFAULTS,...settings,fill,flow:0,fluid:false,dt:1/60,
    populationTarget:count,liveLimit:count,topUp:true,paint:{enabled:false},eraser:{enabled:false},spawnCount:0,
    mouse:{x:0,y:0,force:0,range:100},renderMode:'off',turnover:Math.max(0,Math.min(2,churn)),seed:12345};
  const timings={packed:[],slots:[]},counters={};
  for(let trial=0;trial<3;trial++)for(const name of trial%2?['slots','packed']:['packed','slots']){
    const Pool=name==='packed'?CPUPool:SlotPool,pool=new Pool(capacity,s,shapes);let dead=0,born=0;
    for(let epoch=0;epoch<32;epoch++){
      const start=performance.now();const stats=pool.step(s,shapes);const elapsed=performance.now()-start;
      if(stats.active!==count)throw Error('A/B population mismatch; the scene needs a source.');
      if(epoch>=8){timings[name].push(elapsed);dead+=stats.dead;born+=stats.born;}
    }
    pool.check();counters[name]={born,dead,active:pool.n};
  }
  const baseline=quantile(timings.slots,.5);
  return {kind:'storage',date:new Date().toISOString(),capacity,live:count,fill,churn,samples:72,warmupPerTrial:8,trials:3,settings:s,
    methodology:'One worker, no rendering. Three paired trials, alternating which implementation runs first. Same Float32 payloads, generations and physics. Hole baseline scans capacity; packed scans live entries. Not an optimal bitset arena; not a C++ or GPU speedup.',
    rows:['packed','slots'].map(name=>({name,median:quantile(timings[name],.5),p95:quantile(timings[name],.95),work:name==='packed'?count:capacity,speedup:baseline/Math.max(.000001,quantile(timings[name],.5)),...counters[name]}))};
}
// Index entries hold stable IDs, resolved through the pool's inverse map.
export class UniformIndex {
  constructor(pool,cell=40){this.pool=pool;this.cell=cell;this.w=Math.ceil(1600/cell);this.h=Math.ceil(900/cell);this.head=new Int32Array(this.w*this.h).fill(-1);this.next=new Int32Array(pool.capacity).fill(-1);
    for(let d=0;d<pool.n;d++){const id=pool.ids[d],x=pool.state[d*4],y=pool.state[d*4+1],gx=Math.min(this.w-1,Math.max(0,Math.floor(x/cell))),gy=Math.min(this.h-1,Math.max(0,Math.floor(y/cell))),k=gy*this.w+gx;this.next[id]=this.head[k];this.head[k]=id;}}
  query(x,y,r,out=[]){let visited=0;const p=this.pool,c=this.cell;
    const x0=Math.max(0,Math.floor((x-r)/c)),x1=Math.min(this.w-1,Math.floor((x+r)/c)),y0=Math.max(0,Math.floor((y-r)/c)),y1=Math.min(this.h-1,Math.floor((y+r)/c));
    for(let gy=y0;gy<=y1;gy++)for(let gx=x0;gx<=x1;gx++)for(let id=this.head[gy*this.w+gx];id!==-1;id=this.next[id]){visited++;const d=p.sparse[id],dx=p.state[d*4]-x,dy=p.state[d*4+1]-y;if(dx*dx+dy*dy<=r*r)out.push(id);}
    return {out,visited};
  }
}
export class QuadIndex {
  constructor(pool){this.pool=pool;this.root=this.build(Array.from(pool.ids.subarray(0,pool.n)),0,0,1600,900,0);}
  build(ids,x0,y0,x1,y1,depth){const node={x0,y0,x1,y1,ids:null,children:null};if(ids.length<=16||depth>=18){node.ids=ids;return node;}const mx=(x0+x1)/2,my=(y0+y1)/2,buckets=[[],[],[],[]],p=this.pool;
    for(const id of ids){const d=p.sparse[id];buckets[(p.state[d*4]>=mx?1:0)+(p.state[d*4+1]>=my?2:0)].push(id);}
    node.children=buckets.map((a,i)=>a.length?this.build(a,i&1?mx:x0,i&2?my:y0,i&1?x1:mx,i&2?y1:my,depth+1):null);return node;
  }
  query(x,y,r,out=[]){let visited=0;const stack=[this.root],p=this.pool,r2=r*r;
    while(stack.length){const n=stack.pop();if(!n)continue;const dx=Math.max(n.x0-x,0,x-n.x1),dy=Math.max(n.y0-y,0,y-n.y1);if(dx*dx+dy*dy>r2)continue;
      if(n.children)stack.push(...n.children);else for(const id of n.ids){visited++;const d=p.sparse[id],a=p.state[d*4]-x,b=p.state[d*4+1]-y;if(a*a+b*b<=r2)out.push(id);}}
    return {out,visited};
  }
}
export function directQuery(pool,x,y,r,out=[]){for(let d=0;d<pool.n;d++){const dx=pool.state[d*4]-x,dy=pool.state[d*4+1]-y;if(dx*dx+dy*dy<=r*r)out.push(pool.ids[d]);}return {out,visited:pool.n};}
export function runSpatialComparison({count=20000,clustered=true}={}){
  count=Math.max(1000,Math.min(50000,Math.floor(count)));
  const pool=new CPUPool(count,{...DEFAULTS,demo:1,fill:1},[]);
  for(let d=0;d<count;d++){let x=random32(d*17+9)*1600,y=random32(d*19+123)*900;if(clustered&&d%3){x=300+(d%3)*400+(x-800)*.22;y=450+(y-450)*.3;}pool.state[d*4]=x;pool.state[d*4+1]=y;}
  const queries=Array.from({length:128},(_,i)=>[random32(i+444)*1600,random32(i+888)*900,45]),times={direct:[],grid:[],tree:[]},visits={},buildTimes={direct:[],grid:[],tree:[]};let expected;
  for(let trial=0;trial<6;trial++)for(const name of trial%2?['tree','grid','direct']:['direct','grid','tree']){
    const begin=performance.now(),index=name==='grid'?new UniformIndex(pool):name==='tree'?new QuadIndex(pool):null,build=performance.now()-begin;
    let visited=0;const outputs=[];
    for(const q of queries){const result=index?index.query(...q):directQuery(pool,...q);visited+=result.visited;outputs.push(result.out);}
    const elapsed=performance.now()-begin;
    // Validation sorting is outside the timed section; compare exact ID sets.
    const key=outputs.map(a=>a.sort((a,b)=>a-b).join(',')).join(';');if(expected===undefined)expected=key;else if(key!==expected)throw Error('Spatial index returned different IDs from direct search.');
    if(trial){times[name].push(elapsed);buildTimes[name].push(build);}visits[name]=visited/queries.length;
  }
  const baseline=quantile(times.direct,.5);
  return {kind:'spatial',date:new Date().toISOString(),count,queries:128,radius:45,clustered,exactMatches:true,
    methodology:'Stable IDs over the SAME packed pool. Index rebuild + 128 exact-radius queries, five measured trials after one warm-up. Sorting for verification excluded. Synthetic positions; not galaxy self-gravity.',
    rows:['direct','grid','tree'].map(name=>({name,median:quantile(times[name],.5),p95:quantile(times[name],.95),buildMedian:quantile(buildTimes[name],.5),work:visits[name],speedup:baseline/Math.max(.000001,quantile(times[name],.5))}))};
}
