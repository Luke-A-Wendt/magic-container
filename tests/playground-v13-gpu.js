// Actual WebGL2 transform-feedback tests. CPU is a separate reference.
export async function validatePlaygroundGPU(WebGL2Engine,CPUPool,DEFAULTS){
 let checks=0;const cases=[];const ok=(x,m)=>{if(!x)throw Error(m);checks++;};
 const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const e=new WebGL2Engine(canvas);
 try{
  for(const zoom of [.05,.65,1,3,20]){
   const s={...DEFAULTS,demo:2,fill:1,galaxyZoom:zoom,galaxyWrap:true,galaxyGravity:0,cullRadius:1,dt:1/30,substeps:2,renderMode:'points',drawLimit:100,turnover:0,topUp:false,spawnCount:0,mouse:{x:0,y:0,force:0,range:1},paint:{enabled:false},eraser:{enabled:false}};
   const n=8,p=new CPUPool(n,s,[]);await e.initialize(n,s,[],64);const raw=await e.snapshot(),f=new Float32Array(raw),wx=1600/zoom,wy=900/zoom;
   const states=[[800+wx/2-1,450,900,0],[800-wx/2+1,450,-900,0],[800,450+wy/2-1,0,900],[800,450-wy/2+1,0,-900],[1e5,-1e5,300,-700],[800,450,0,0],[900,500,30,-20],[1000,600,-100,100]];
   states.forEach((v,i)=>{p.state.set(v,i*4);f.set(v,i*6);});
   const gl=e.gl;for(const b of e.states){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferSubData(gl.ARRAY_BUFFER,0,new Uint8Array(raw));}
   gl.bindBuffer(gl.ARRAY_BUFFER,null);const cpu=p.step(s,[]),gpu=await e.step(s,[],{sample:true});const got=new Float32Array(await e.snapshot());let error=0;
   ok(cpu.active===n&&gpu.active===n,'No boundary or distance-culling losses');ok(gpu.drawn===n,'All live stars submitted');
   for(let i=0;i<n;i++){
    const x=got[i*6],y=got[i*6+1];ok(x>=800-wx/2-.01&&x<=800+wx/2+.01&&y>=450-wy/2-.01&&y<=450+wy/2+.01,'Wrapped state inside current viewing domain '+JSON.stringify({zoom,i,x,y,wx,wy,ref:Array.from(p.state.slice(i*4,i*4+4)),got:Array.from(got.slice(i*6,i*6+6))}));
    for(let k=0;k<4;k++){error=Math.max(error,Math.abs(got[i*6+k]-p.state[i*4+k]));ok(Number.isFinite(got[i*6+k]),'Finite wrapped state');}
   }
   ok(error<.02,'CPU / GLSL periodic agreement: '+error);ok(gl.getError()===gl.NO_ERROR,'No GL errors');cases.push({zoom,maxAbsError:error,count:n});
  }
  // Cursor force must affect galaxies (the previous galaxy branch ignored it).
  for(const sign of [-1,1]){
   const s={...DEFAULTS,demo:2,fill:1,galaxyZoom:1,galaxyGravity:0,substeps:2,dt:1/30,cullRadius:0,topUp:false,mouse:{x:850,y:450,range:200,force:sign*12000},renderMode:'points'};
   await e.initialize(1,s,[],64);const raw=await e.snapshot(),f=new Float32Array(raw);f.set([800,450,0,0]);
   for(const b of e.states){e.gl.bindBuffer(e.gl.ARRAY_BUFFER,b);e.gl.bufferSubData(e.gl.ARRAY_BUFFER,0,new Uint8Array(raw));}
   e.gl.bindBuffer(e.gl.ARRAY_BUFFER,null);await e.step(s,[],{sample:true});const out=new Float32Array(await e.snapshot());ok(out[2]*sign>0,'GPU galaxy pointer force sign '+sign);
  }
  return {ok:true,checks,cases,scope:'Actual WebGL2 simulation/readback: periodic overshoot, zoom, no distance culling, all live draw count, attractor/repulsor forces. Software graphics; no throughput claim.'};
 }finally{await e.destroy();}
}
