// Evaluate the ACTUAL shared shader field, not a reimplementation of its formula.
export async function validatePlateWebGL(){
 const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;document.body.append(canvas);
 const errors=[],engine=new WebGL2Engine(canvas,e=>errors.push(e));let checks=0,maxValueError=0,maxDerivativeError=0,cases=[];
 const ok=(v,m)=>{if(!v)throw Error(m);checks++;};
 const settings={...DEFAULTS,demo:1,fill:0,renderMode:'points',edgeFall:false,grainJitter:0,turnover:0,topUp:false,mouse:{...DEFAULTS.mouse}};
 await engine.initialize(257,settings,[]);
 const gl=engine.gl,vs=`#version 300 es\n${GL_SHARED}\nlayout(location=0) in vec2 query;out vec4 result;void main(){result=vec4(plateField(query),1.);gl_Position=vec4(0,0,0,1);gl_PointSize=1.;}`;
 const program=engine.program(vs,GL_EMPTY_FRAGMENT,['result']);
 const query=[];for(let j=0;j<=16;j++)for(let i=0;i<=16;i++)query.push(i/16,j/16);
 const data=new Float32Array(query),n=data.length/2,buf=engine.buffer(data.byteLength),out=engine.buffer(n*16);
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
 const vao=gl.createVertexArray();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,8,0);gl.bindVertexArray(null);
 const variants=[];for(const bc of ['supported','clamped','free'])for(let a=0;a<=8;a++)for(let b=1;b<=6;b++)variants.push({...settings,plateShape:1,plateBoundary:bc,modeN:a,modeM:b,plateRotation:23});
 for(const shape of [0,4])for(const [a,b]of[[1,1],[3,5],[7,11],[12,12]])variants.push({...settings,plateShape:shape,modeN:a,modeM:b});
 try{
  for(const s of variants){
   engine.upload(s,[],1,0);const ex=experimentUniforms(s);gl.useProgram(program);
   for(const [key,offset]of[['experiment',0],['surface',60],['plateMode',72]])gl.uniform4fv(gl.getUniformLocation(program,key),ex.subarray(offset,offset+4));
   gl.uniform1i(gl.getUniformLocation(program,'plateRadial'),1);
   engine.transform(program,vao,out,n);await engine.wait();const got=new Float32Array(n*4);
   gl.bindBuffer(gl.COPY_READ_BUFFER,out);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,got);gl.bindBuffer(gl.COPY_READ_BUFFER,null);
   const pm=getPlateModel(s);let ve=0,de=0;
   for(let i=0;i<n;i++){
    const ref=plateField(data[2*i],data[2*i+1],pm);
    for(let j=0;j<3;j++){ok(Number.isFinite(got[4*i+j]),'Finite field');const err=Math.abs(got[4*i+j]-ref[j]);if(j===0)ve=Math.max(ve,err);else de=Math.max(de,err);}
   }
   maxValueError=Math.max(maxValueError,ve);maxDerivativeError=Math.max(maxDerivativeError,de);
   ok(ve<1e-5&&de<.006,`Field parity ${pm.key}: value=${ve} derivative=${de}`);
   cases.push({shape:pm.shape,boundary:pm.boundary,n:pm.n,m:pm.m,maxValueError:ve,maxDerivativeError:de});
  }
  gl.deleteVertexArray(vao);
  // Physical evolution: same shader lookup, live support changes, render output.
  for(const bc of ['supported','clamped','free']){
   const s={...settings,fill:1,plateShape:1,plateBoundary:bc,modeN:3,modeM:2};
   const cpu=new CPUPool(257,s,[]);await engine.initialize(257,s,[]);let maxPositionError=0;
   for(let t=0;t<10;t++){
    cpu.step(s,[]);const stats=await engine.step(s,[],{sample:true,render:true});ok(stats.active===257,'Retained disk grains');
    const got=new Float32Array(await engine.snapshot());
    for(let i=0;i<257;i++)for(let k=0;k<2;k++)maxPositionError=Math.max(maxPositionError,Math.abs(got[6*i+k]-cpu.state[4*i+k]));
   }
   ok(maxPositionError<.1,'Disk position parity '+bc+' '+maxPositionError);
   const next={...s,plateBoundary:bc==='free'?'clamped':'free'};await engine.step(next,[],{sample:true,render:true});ok(engine.radialKey.startsWith(next.plateBoundary+'/'),'Live support changes replace radial mode');
   console.log(JSON.stringify({boundary:bc,maxPositionError}));
  }
  ok(gl.getError()===gl.NO_ERROR,'No WebGL validation errors');ok(errors.length===0,'No engine errors');
  return {ok:true,checks,fieldsTested:variants.length,queriesPerField:n,maxValueError,maxDerivativeError,cases,note:'Actual WebGL2 transform-feedback shader field queries and particle evolution on software Chromium. No hardware performance claim.'};
 }finally{await engine.destroy();}
}
