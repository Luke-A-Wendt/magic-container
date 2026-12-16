"""Execute actual two-million-particle classic epochs, without rendering.
This verifies populations and identity maps; it is not a 30/60 FPS claim.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,json
R=Path(__file__).resolve().parents[1]
text=(R/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="cpu";window.CASCADE_TEST_CAPACITY=1024;</script><script type="module">',1)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding'])
 page=b.new_page();page.set_content(text);page.wait_for_function('window.CASCADE_READY',timeout=60000);results=[]
 for demo in [3,4]:
  print('Testing 2M scene',demo,flush=True)
  r=page.evaluate('''async demo=>{
   cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;cascade.state.settings.cpuWorkers=1;cascade.state.configs.cpu.renderMode='off';
   await cascade.selectDemo(demo);await cascade.initialize('cpu',2000000,1);
   let stats={...cascade.state.engine.stats};const p=cascade.state.engine.pool,seen=new Uint8Array(p.capacity);let checked=0;
   for(let d=0;d<p.n;d++){const id=p.ids[d];if(id>=p.capacity||seen[id]||p.sparse[id]!==d)throw Error('Bad identity at '+d);seen[id]=1;for(let k=0;k<4;k++)if(!Number.isFinite(p.state[d*4+k]))throw Error('Bad payload at '+d);checked++;}
   if(p.n!==2000000||stats.active!==2000000)throw Error('Unexpected count '+p.n);
   const before=cascade.state.engine.time;await cascade.advance(true);stats={...cascade.state.engine.stats};
   return {demo,capacity:p.capacity,active:stats.active,drawn:stats.drawn,checkedLiveIDs:checked,epochs:2,workerCount:stats.workers,clipped:stats.clipped,completionMs:stats.completionMs,timeAdvanced:cascade.state.engine.time>before};
  }''',demo)
  assert r['active']==2000000 and r['timeAdvanced'] and r['drawn']==0
  results.append(r);print(json.dumps(r),flush=True)
 record={'ok':True,'cases':results,'execution':'One actual JavaScript CPU worker in Chromium, compute-only. Software graphics renderer unused for particles.','qualification':'Population correctness and complete inverse-map/finite-state audit; not interactive frame-rate or physical-GPU evidence.'}
 (R/'docs/v13-two-million-validation.json').write_text(json.dumps(record,indent=2));b.close()
