// Run via the portable browser harness or import in a page with WebGL2 available.
export async function runWebGLTests(WebGL2Engine,DEFAULTS,CPUPool,scenePreset){
  let checks=0;const cases=[];const assert=(ok,msg)=>{if(!ok)throw Error(msg);checks++;};
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
  const engine=new WebGL2Engine(canvas,m=>{throw Error(m);});
  const objects=scenePreset();let s={...DEFAULTS,fluid:false,fill:1,populationTarget:null};
  try{
    for(const capacity of [1,3,4,5,255,256,257,1023,1025,4097]){
      await engine.initialize(capacity,s,objects);
      for(const n of [capacity,Math.floor(capacity/2),0,Math.max(1,capacity-1),capacity]){
        const r=await engine.step({...s,populationTarget:n},objects,{sample:true});
        assert(r.active===n,`Live ${capacity}/${n}: ${r.active}`);assert(r.active+r.free===capacity,'Count conservation');
        const data=await engine.snapshot(),f=new Float32Array(data),u=new Uint32Array(data);
        for(let i=0;i<n;i++){assert((u[i*6+5]&1)===1,'Every active prefix slot is alive');assert([f[i*6],f[i*6+1],f[i*6+2],f[i*6+3]].every(Number.isFinite),'Finite payload');}
        assert(engine.gl.getError()===engine.gl.NO_ERROR,'No GL errors');
      }
      cases.push({capacity,targets:'full / half / empty / regrow / full'});
    }
    await engine.initialize(1025,s,objects);const buffers=[...engine.states];
    let r=await engine.step({...s,populationTarget:257,drawLimit:10},objects,{sample:true});
    assert(r.drawn===10,'Draw budget count');assert(engine.states[0]===buffers[0]&&engine.states[1]===buffers[1],'Auto does not reallocate');
    for(let i=0;i<3;i++){
      r=await engine.step({...s,populationTarget:257,turnover:1,dt:1,gravity:0},objects,{sample:true});
      assert(r.active===257&&r.born===257&&r.dead===257,'Full death/rebirth counted on GPU');
    }
    r=await engine.step({...s,populationTarget:123,renderMode:'off'},objects,{sample:true});assert(r.active===123&&r.drawn===0,'Compute-only does not hide simulation');
    await engine.initialize(257,s,[]);r=await engine.step({...s,populationTarget:257},[],{sample:true});assert(r.active===0,'No false particles without emitter');
    // All-dead input, exact Auto refill, and unchanged reserved storage.
    r=await engine.step({...s,populationTarget:129},objects,{sample:true});assert(r.active===129&&r.born===129,'Emitter restoration replenishes prefix');
    let rejected=false;try{await engine.initialize(100000,s,objects,1);}catch{rejected=true;}assert(rejected,'Budget rejection');
    // One-step numeric comparison against CPU, no deletion/spawn differences.
    const source=[{type:1,x1:600,y1:10,x2:900,y2:10,r:5,speed:0,phase:0}];
    s={...s,flow:0,gravity:680,turnover:0,dt:1/60};const cpu=new CPUPool(257,s,source);await engine.initialize(257,s,source);
    let maxError=0;
    for(let step=0;step<4;step++){
      cpu.step(s,source);await engine.step(s,source,{sample:true,render:false});const f=new Float32Array(await engine.snapshot());
      assert(engine.stats.active===257,'Numerical test live count');
      for(let i=0;i<257;i++)for(let k=0;k<4;k++)maxError=Math.max(maxError,Math.abs(f[i*6+k]-cpu.state[i*4+k]));
    }
    assert(maxError<.06,'CPU/WebGL numeric agreement: '+maxError);
    return {ok:true,checks,cases,maxAbsoluteNumericError:maxError,renderer:WebGL2Engine.probe(),note:'Executed GLSL and GPU buffer readbacks. Software renderer performance is not hardware FPS.'};
  }finally{await engine.destroy();}
}
