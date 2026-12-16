// Real shader tests. Receives constructors so it runs both as an inline driver
// and as a module. Render passes are exercised, not just shader compilation.
export async function validateExperimentGPU(engine,kind,CPUPool,DEFAULTS){
  let checks=0;const cases=[];const ok=(v,m)=>{if(!v)throw Error(`${kind}: ${m}`);checks++;};
  const unpack=async()=>{
    const data=await engine.snapshot();
    if(kind==='webgpu')return {n:data.meta[0],state:data.state,ids:data.ids,components:4,raw:data};
    const f=new Float32Array(data),u=new Uint32Array(data);return {n:engine.stats.active,state:f,ids:null,components:6,flags:u};
  };
  try{
    for(const demo of [1,2]){
      const s={...DEFAULTS,demo,fill:1,flow:0,mouse:{...DEFAULTS.mouse},galaxyMassRatio:.8,modeN:3,modeM:5};
      const cpu=new CPUPool(1025,s,[]);await engine.initialize(1025,s,[]);
      let maxError=0,maxPositionError=0,maxVelocityError=0,maxDetail=null;
      for(let step=0;step<12;step++){
        cpu.step(s,[]);await engine.step(s,[],{sample:true,render:true});const d=await unpack();
        ok(d.n===1025,'All initial particles survive without emitters');
        for(let i=0;i<d.n;i++){
          const id=d.ids?d.ids[i]:i,ci=cpu.sparse[id];
          for(let k=0;k<4;k++){const value=d.state[i*d.components+k];ok(Number.isFinite(value),'Finite shader payload');const error=Math.abs(value-cpu.state[ci*4+k]);if(error>maxError){maxError=error;maxDetail={demo,step,id,k,value,cpu:cpu.state[ci*4+k]};}if(k<2)maxPositionError=Math.max(maxPositionError,error);else maxVelocityError=Math.max(maxVelocityError,error);}
        }
      }
      console.log(JSON.stringify({kind,demo,maxError,maxPositionError,maxVelocityError,maxDetail}));ok(maxPositionError<.1&&maxVelocityError<.75,'CPU/GPU agreement '+JSON.stringify({demo,maxPositionError,maxVelocityError,maxDetail}));
      const before=engine.time,buffers=engine.states.slice();
      for(const target of [257,0,513,1025]){
        const result=await engine.step({...s,populationTarget:target},[],{sample:true});
        ok(result.active===target,'Auto target '+target);ok(result.active+result.free+result.retired===1025,'Population conservation');
        ok(engine.states[0]===buffers[0]&&engine.states[1]===buffers[1],'Auto adjusts without reallocating buffers');
        const d=await unpack();const seen=new Set();
        for(let i=0;i<target;i++){
          const id=d.ids?d.ids[i]:i;ok(!seen.has(id),'Unique live IDs');seen.add(id);
          if(d.raw)ok(d.raw.slots[3*id]===i,'Live inverse map');else ok((d.flags[6*i+5]&1)===1,'Live fixed slot');
          for(let k=0;k<4;k++)ok(Number.isFinite(d.state[i*d.components+k]),'Finite repopulated state');
        }
      }
      ok(engine.time>before,'Auto does not restart model time');
      const r=await engine.step({...s,renderMode:'off'},[],{sample:true});ok(r.drawn===0&&r.active===1025,'Compute-only still evolves every particle');
      if(kind==='webgl')ok(engine.gl.getError()===engine.gl.NO_ERROR,'No WebGL validation errors');
      cases.push({demo:demo===1?'Chladni':'Galaxy encounter',capacity:1025,maxAbsDifferenceFromCPU:maxError,maxPositionError,maxVelocityError,stepsCompared:12,targets:[257,0,513,1025]});
    }
    return {ok:true,checks,backend:kind,cases,note:'Actual shader dispatches, readbacks, rendering and CPU comparisons. Software adapter timings are not hardware performance.'};
  }finally{await engine.destroy();}
}
