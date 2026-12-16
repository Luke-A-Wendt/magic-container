import {CPUPool} from './cpu-pool.js';
import {INVALID,TYPE,hash32,seedParticle,preparedShapes,populationPolicy} from './common.js';
// A/B reference: stable reusable slots, same handle metadata and same physics.
// Never shifts payloads, but scans reserved slots. Not an optimized bitset arena.
export class SlotPool extends CPUPool {
  insert(s,emitters,initial=false){
    if(!this.freeCount||(!s.demo&&!emitters.length&&!s.paint?.enabled))return null;
    const id=this.free[--this.freeCount];this.n++;this.ids[id]=id;this.sparse[id]=id;
    seedParticle(id,this.generation[id],s,emitters,initial,this.tmp);this.state.set(this.tmp,id*4);
    return {id,generation:this.generation[id]};
  }
  eraseDense(id){
    if(this.sparse[id]===INVALID)return null;
    this.n--;this.sparse[id]=INVALID;
    if(this.generation[id]===INVALID)this.retired++;
    else{this.generation[id]++;this.free[this.freeCount++]=id;}
    return id;
  }
  rebuildGrid(s){
    if(this.grid.length!==s.gridW*s.gridH)this.grid=new Uint32Array(s.gridW*s.gridH);this.grid.fill(0);
    for(let id=0;id<this.capacity;id++)if(this.sparse[id]!==INVALID){
      const x=Math.min(s.gridW-1,Math.max(0,Math.floor(this.state[id*4]/1600*s.gridW))),y=Math.min(s.gridH-1,Math.max(0,Math.floor(this.state[id*4+1]/900*s.gridH)));this.grid[y*s.gridW+x]++;
    }
  }
  step(s,shapes,overrideBirths=null){
    const start=performance.now();s=this.experiment.prepare({...s,holes:shapes.filter(o=>o.type===TYPE.BLACKHOLE)},true);
    if(s.fluid&&!s.demo)this.rebuildGrid(s);
    const objects=preparedShapes(shapes,this.time+s.dt),emitters=objects.filter(o=>o.type===TYPE.SOURCE);
    const {limit,topUp}=populationPolicy(s,this.capacity);let dead=0;
    for(let id=this.capacity-1;id>=0&&this.n>limit;id--)if(this.sparse[id]!==INVALID){this.eraseDense(id);dead++;}
    for(let id=0;id<this.capacity;id++)if(this.sparse[id]!==INVALID&&!this.evolve(id,s,objects)){this.eraseDense(id);dead++;}
    const request=(s.demo?0:s.flow)*this.capacity*s.dt+this.birthRemainder;this.birthRemainder=request-Math.floor(request);
    let desired=topUp?Math.max(0,limit-this.n):(overrideBirths??(s.spawnCount>0?s.spawnCount:s.demo?0:Math.floor(request)));
    if(!s.demo&&!emitters.length&&!s.paint?.enabled)desired=0;
    const births=Math.max(0,Math.min(desired,this.freeCount,limit-this.n));
    for(let i=0;i<births;i++)this.insert(s,emitters,false);
    this.time+=s.dt;this.stepIndex++;this.totalBorn+=births;this.totalDead+=dead;
    return {active:this.n,free:this.freeCount,retired:this.retired,born:births,dead,rejected:desired-births,computeMs:performance.now()-start,time:this.time,visited:this.capacity,cores:s.demo===2?s.cores:null};
  }
  renderData(s,reuse=null){
    const stride=Math.max(1,Math.ceil(this.n/s.drawLimit)),count=s.renderMode==='off'?0:Math.ceil(this.n/stride);
    const data=reuse&&reuse.byteLength>=count*16?new Float32Array(reuse,0,count*4):new Float32Array(count*4),tags=s.demo===2?new Float32Array(count):null;
    let j=0,live=0;
    for(let id=0;id<this.capacity&&j<count;id++)if(this.sparse[id]!==INVALID){if(live++%stride===0){data.set(this.state.subarray(id*4,id*4+4),j*4);if(tags)tags[j]=hash32(id)&1;j++;}}
    return {data,count,stride,tags};
  }
  check(){
    if(this.n+this.freeCount+this.retired!==this.capacity)throw Error('Slot count conservation failed');
    let live=0;const seen=new Set();
    for(let id=0;id<this.capacity;id++)if(this.sparse[id]!==INVALID){if(this.sparse[id]!==id||this.ids[id]!==id)throw Error('Slot identity failed');seen.add(id);live++;}
    for(let i=0;i<this.freeCount;i++){const id=this.free[i];if(seen.has(id)||this.sparse[id]!==INVALID)throw Error('Slot free list failed');seen.add(id);}
    if(live!==this.n)throw Error('Slot live count failed');return true;
  }
}
