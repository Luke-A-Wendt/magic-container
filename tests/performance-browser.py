"""Real workers + GLSL tests for v1.2 controls, Auto ranking and telemetry.
Chromium software graphics is correctness evidence, not physical GPU speed.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os
R=Path(__file__).resolve().parents[1]
html=(R/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="webgl";window.CASCADE_TEST_CAPACITY=2048;</script><script type="module">',1)
SECTION=os.environ.get('MAGIC_PERF_SECTION','all')
checks=[];scores=[]
def ck(x,label):
 if not x:raise AssertionError(label)
 checks.append(label);print(label,flush=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('MAGIC_CHROMIUM','/usr/bin/chromium'),headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding'])
 pg=b.new_page(viewport={'width':1280,'height':820},device_scale_factor=1);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept())
 pg.set_content(html,wait_until='load');pg.wait_for_function('window.CASCADE_READY',timeout=90000)
 pg.evaluate('cascade.setPaused(true)')
 if SECTION in ['all','controls']:
  ck(pg.locator('#population-readout #capacity').count()==1,'One maximum input inside the live population card')
  ck(pg.locator('#fps-readout #target-fps').count()==1,'Target FPS inside the completed FPS card')
  ck(pg.locator('#fps-readout #auto-population').count()==1,'Auto beside FPS, not duplicated in sidebar')
  ck(pg.locator('#capacity').is_visible() and pg.locator('#target-fps').is_visible(),'Both controls visible in Scene tab')
  ck(pg.locator('#auto-max,#live-limit,#memory-budget').count()==0,'No old overlapping count maxima')
  pg.select_option('#target-fps','60');ck(pg.evaluate('cascade.state.auto.target===60'),'Live target setting reaches controller')
  pg.select_option('#target-fps','30')
  pg.locator('#capacity').fill('600123');pg.locator('#apply-capacity').click();pg.wait_for_function('!cascade.state.changing && cascade.state.engine.capacity===600123',timeout=120000)
  ck(pg.evaluate('cascade.state.populationCeiling===600123'),'Inline maximum allocates actual storage beyond 500K')
  n=pg.evaluate('''async()=>{cascade.state.configs.webgl.renderMode='off';cascade.state.auto.count=550123;return (await cascade.advance(true)).active;}''')
  ck(n==550123,'550,123 particles actually simulated (compute-only)');pg.evaluate("cascade.state.configs.webgl.renderMode='points'")
  # Keep the rest of the tests small, then exercise all scene/backend combinations.
  pg.locator('#capacity').fill('2048');pg.locator('#capacity').press('Enter');pg.wait_for_function('!cascade.state.changing && cascade.state.engine.capacity===2048',timeout=90000)
  ck(pg.evaluate('cascade.state.populationCeiling===2048'),'Enter applies the canonical maximum')
 for demo in ([0,1,2,3,4] if SECTION in ['all','matrix'] else []):
  for mode in ['cpu','webgl','hybrid']:
   out=pg.evaluate('''async ({demo,mode})=>{cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;cascade.state.settings.cpuWorkers=2;await cascade.selectBackend(mode);await cascade.selectDemo(demo);cascade.state.auto.count=1536;
   for(let i=0;i<2;i++)await cascade.advance(true);cascade.renderPerformance(true);
   return {stats:cascade.state.engine.stats,perf:cascade.telemetry.summary(30),cap:cascade.state.populationCeiling};}''',{'demo':demo,'mode':mode})
   ck(out['cap']==2048 and out['stats']['active']<=2048,f'Scene {demo} / {mode}: same canonical ceiling')
   ck(out['perf']['samples']==2 and out['perf']['medianMs']>=0,f'Scene {demo} / {mode}: real latency samples')
   ck(out['perf']['bytes']>0,f'Scene {demo} / {mode}: buffer accounting')
   if mode in ['cpu','hybrid']:
    ck(out['perf']['cpuTaskMeanMs'] is not None and out['perf']['cpuTaskMeanMs']>=0,f'Scene {demo} / {mode}: worker instrumentation')
   if mode=='webgl' and demo<3:
    ck(out['perf']['workers']==0,f'Scene {demo}: GPU physics does not invent CPU workers')
 # Each scene gets its own measured choice, including global-neighborhood paths.
 for demo in ([0,1,2,3,4] if SECTION in ['all','selection'] else []):
  pg.evaluate('''async demo=>{await cascade.selectBackend('webgl');await cascade.selectDemo(demo);await cascade.selectBackend('auto',null,true);cascade.setPaused(true);}''',demo)
  record=pg.evaluate('cascade.state.tune.record');scores.append(record)
  successful=[r for r in record['results'] if r['ok']]
  ck(record['scene']==demo and successful,f'Scene {demo}: completed matched Auto trials')
  ck(record['winner']['p90']==min(r['p90'] for r in successful),f'Scene {demo}: lowest measured p90 chosen')
  ck(len(record['results'])==len({r['id'] for r in record['results']}),f'Scene {demo}: no duplicate trial records')
  ck(pg.evaluate('cascade.state.populationCeiling===2048 && cascade.state.engine.capacity===2048'),f'Scene {demo}: trial count does not replace user ceiling')
 if SECTION in ['all','controls']:
  # Explicit manual controls are still available after measured Auto.
  pg.evaluate("cascade.selectBackend('cpu')")
  ck(pg.evaluate("cascade.state.requestedMode==='cpu'"),'Manual CPU override remains available')
  pg.locator('#show-performance').click()
  for name in ['scene','population','engine','view','performance']:
   pg.locator('[data-panel='+name+']').click()
   data=pg.evaluate("({active:[...document.querySelectorAll('[data-panel].active')].map(x=>x.dataset.panel),shown:[...document.querySelectorAll('.settings-page')].filter(x=>!x.hidden).map(x=>x.dataset.page)})")
   print('panel state',name,data,flush=True)
   ck(data['active']==[name] and data['shown']==[name],'Tab selection consistent: '+name)
  pg.evaluate('''async()=>{await cascade.selectBackend('cpu');await cascade.selectDemo(2);cascade.state.auto.count=2048;for(let i=0;i<2;i++)await cascade.advance(true);cascade.renderPerformance(true);}''')
  ck('CPU%' in pg.locator('#perf-cpu-note').inner_text(),'Worker duty explicitly distinguishes OS CPU utilization')
  with pg.expect_download() as dl:pg.locator('#export-performance').click()
  file=Path(dl.value.path());report=json.loads(file.read_text());ck(report['format']=='magic-container-demo-telemetry' and report['frames'],'Download contains real bounded sample data')
  pg.screenshot(path=str(R/'docs/performance-player-desktop.png'))
  for width in [390,360]:
   pg.set_viewport_size({'width':width,'height':900});pg.wait_for_timeout(250)
   ck(pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),'No horizontal player overflow '+str(width))
   ck(pg.locator('#capacity').is_visible() and pg.locator('#target-fps').is_visible(),'Live controls still visible '+str(width))
   rect=pg.locator('#overlay').bounding_box();ck(abs(rect['width']/rect['height']-16/9)<.02,'Plate aspect ratio preserved '+str(width))
  pg.screenshot(path=str(R/'docs/performance-player-mobile.png'))
 ck(not errors,'No uncaught browser errors')
 result={'ok':True,'checks':len(checks),'checks_detail':checks,'browser':b.version,'adapter':'SwiftShader / software WebGL2','errors':errors,'auto_trials':scores,'scope':'Real CPU workers, WebGL2 compute/render/timers, WebGL2+CPU hybrids, all five scenes, inline ceiling >500K, telemetry export, per-scene measured Auto and mobile layout. Not Firefox or physical GPU/WebGPU execution.'}
 (R/('docs/performance-'+SECTION+'-browser-validation.json')).write_text(json.dumps(result,indent=2)+'\n');print('PASS',len(checks),flush=True);b.close()
