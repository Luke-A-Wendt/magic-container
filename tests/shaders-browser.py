"""Actual GLSL tests. Python Playwright + Chromium; no network or server required."""
from pathlib import Path
import re,json,os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
def read(name):
 t=(ROOT/'lab'/name).read_text()
 t=re.sub(r'^import[^\n]*;\s*\n','',t,flags=re.M)
 t=re.sub(r'^export \{[^\n]*\};?\s*$','',t,flags=re.M)
 return re.sub(r'^export\s+','',t,flags=re.M)
modules=['src/plate-catalog.js','src/plate-modes.js','src/common.js','src/cpu-engine.js','src/cpu-pool.js','src/experiment-shaders.js','src/webgl-kernels.js','src/webgl-engine.js','src/classic-kernel.js','src/classic-engine.js','tests/plate-webgl.test.js','tests/webgl.test.js','tests/experiment-gpu.test.js','tests/limits-gpu.test.js']
script='\n'.join(read(x) for x in modules)
script+='''
async function validateClassicGL(){
 let checks=0,cases=[];const ok=(x,m)=>{if(!x)throw Error(m);checks++;};
 const engine=new GLClassic();
 try{for(const mode of [3,4])for(const n of [2,257,1025]){
  const data=new Float32Array(n*4),ids=Uint32Array.from({length:n},(_,i)=>i);
  for(let i=0;i<n;i++)data.set([10+random32(i+17)*1580,10+random32(i+31)*880,random32(i+39)*60-30,random32(i+81)*60-30],i*4);
  const job={data,ids,...classicGrid(data,n,mode,3),radius:3,mode,dt:1/60,time:.4,mouse:{x:800,y:450,range:100,force:500},budget:256,start:0,end:n};
  for(const start of [0,Math.floor(n/3)]){
   const request={...job,start},ref=classicStep(request).out,got=(await engine.run(request)).out;let error=0;
   ok(got.length===ref.length,'Output length');
   for(let i=0;i<got.length;i++){ok(Number.isFinite(got[i]),'Finite GLSL result');const k=i%6;if(k<4)error=Math.max(error,Math.abs(got[i]-ref[i]));else ok(got[i]===ref[i],'Same directed work counters');}
   ok(error<.02,'CPU/GLSL error '+error);cases.push({mode,n,start,maxAbsoluteError:error});
  }
 }
 const data=new Float32Array(400*4);for(let i=0;i<400;i++)data.set([500,450,0,0],i*4);
 const job={data,ids:Uint32Array.from({length:400},(_,i)=>i),...classicGrid(data,400,4,3),radius:3,mode:4,dt:1/60,time:0,mouse:{force:0,x:0,y:0,range:1},budget:64,start:0,end:400};
 const got=(await engine.run(job)).out;for(let i=0;i<400;i++)ok(got[i*6+5]===1,'Crowded contact marked incomplete');
 return {ok:true,checks,cases,note:'Actual WebGL2 transform feedback and readback; shared snapshot values and work counters checked against CPU.'};
 }finally{engine.destroy();}
}
window.runSuite=async name=>{
 if(name==='plate')return await validatePlateWebGL();
 if(name==='webgl')return await runWebGLTests(WebGL2Engine,DEFAULTS,CPUPool,scenePreset);
 if(name==='experiments'){const c=document.createElement('canvas');c.width=640;c.height=360;return await validateExperimentGPU(new WebGL2Engine(c), 'webgl',CPUPool,DEFAULTS);}
 if(name==='editors')return await validateLimitsGPU(WebGL2Engine,DEFAULTS,CPUPool,plateInside,TYPE,shape);
 return await validateClassicGL();
};window.TEST_READY=true;
'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('MAGIC_CHROMIUM','/usr/bin/chromium'),headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'])
 records=[]
 for name in ['classic','plate','webgl','experiments','editors']:
  page=b.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content('<!doctype html><body><script type="module">'+script.replace('</script','<\\/script')+'</script>')
  page.wait_for_function('window.TEST_READY',timeout=60000)
  record=page.evaluate('(name)=>runSuite(name)',name)
  record.update(browser=b.version,renderer='ANGLE / SwiftShader software graphics',pageErrors=errors)
  if errors:raise AssertionError(errors)
  (ROOT/'docs'/f'{name}-shader-validation.json').write_text(json.dumps(record,indent=2))
  print(json.dumps({'suite':name,'ok':record['ok'],'checks':record['checks']}),flush=True)
  records.append({'suite':name,'checks':record['checks']});page.close()
 b.close()
 print(json.dumps(records),flush=True)
