import {CPUPool} from './cpu-pool.js';
import {SlotPool} from './slot-pool.js';
import {runStorageComparison,runSpatialComparison} from './benchmarks.js';
let pool=null;
self.onmessage=({data:m})=>{
  try {
    if(m.type==='compare'){self.postMessage({id:m.id,ok:true,result:m.kind==='spatial'?runSpatialComparison(m.options):runStorageComparison(m.options)});
    }else if(m.type==='init') {
      pool=new (m.settings.storagePolicy==='slots'?SlotPool:CPUPool)(m.capacity,m.settings,m.shapes);
      self.postMessage({id:m.id,ok:true,stats:{active:pool.n,free:pool.freeCount,retired:0,time:0}});
    } else if(m.type==='step') {
      const taskStart=performance.now();
      const stats=pool.step(m.settings,m.shapes,m.births??null);
      const {data,count,stride,tags}=pool.renderData(m.settings,m.reuse);
      self.postMessage({id:m.id,ok:true,stats:{...stats,drawn:count,stride,taskMs:performance.now()-taskStart},buffer:data.buffer,count,tags:tags?.buffer||null},tags?[data.buffer,tags.buffer]:[data.buffer]);
    } else if(m.type==='check') self.postMessage({id:m.id,ok:true,check:pool.check()});
  }catch(e){self.postMessage({id:m.id,ok:false,error:String(e.stack||e)});}
};
