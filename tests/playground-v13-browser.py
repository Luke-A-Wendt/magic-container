"""v1.3: real workers and WebGL2, plus new controls. No physical GPU claims."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os,time
R=Path(__file__).resolve().parents[1]
html=(R/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="webgl";window.CASCADE_TEST_CAPACITY=1024;</script><script type="module">',1)
checks=[];runs=[]
def ck(x,msg):
 if not x:raise AssertionError(msg)
 checks.append(msg);print(msg,flush=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('MAGIC_CHROMIUM','/usr/bin/chromium'),headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding'])
 pg=b.new_page(viewport={'width':1380,'height':1100});errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('dialog',lambda d:d.accept())
 pg.set_content(html,wait_until='load');pg.wait_for_function('window.CASCADE_READY',timeout=90000)
 pg.evaluate('async()=>{cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;await cascade.state.engine.redraw();}')
 ck(pg.locator('[data-field]').count()==4,'Four shared tools visible')
 ck(pg.locator('#target-fps option').evaluate_all('(a)=>a.map(x=>x.value)')==['15','30','60'],'15 / 30 / 60 FPS choices')
 pg.select_option('#target-fps','15');ck(pg.evaluate('cascade.state.auto.target===15 && cascade.currentSettings().dt===1/30'),'15 FPS controller target with stable capped physics timestep')
 pg.select_option('#target-fps','30')
 ck(pg.locator('#plate-shape option').evaluate_all('(a)=>a.map(x=>x.value)')==['0','1'],'Square and disk are the only selectable plates')
 for demo in [0,1,2,3,4]:
  for mode in ['cpu','webgl','hybrid']:
   result=pg.evaluate('''async ({demo,mode})=>{
    cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;
    cascade.state.settings.cpuWorkers=2;await cascade.selectBackend(mode);await cascade.selectDemo(demo);
    const e=cascade.state.engine,scene=cascade.state.shapes;
    let s={...cascade.currentSettings(),fill:0,populationTarget:null,topUp:false,flow:0,gravity:0,edgeFall:false,renderMode:'off',turnover:0};
    await e.initialize(1024,s,scene,512);
    let bornSettings={...s};cascade.applyFieldSettings(bornSettings,'fountain',{x:800,y:450});bornSettings.spawnCount=67;bornSettings.turnover=0;
    const born={...await e.step(bornSettings,scene,{sample:true,render:false})};
    let vacuum={...s,fieldRadius:2000};cascade.applyFieldSettings(vacuum,'vacuum',{x:800,y:450});vacuum.mouse.force=12000;
    const removed={...await e.step(vacuum,scene,{sample:true,render:false})};
    const regrown=await e.step({...bornSettings,spawnCount:37},scene,{sample:true,render:false});
    return {demo,mode,born:born.active,deleted:removed.dead,remaining:removed.active,regrown:regrown.active,cap:e.capacity,bytes:regrown.bytes};
   }''',{'demo':demo,'mode':mode})
   runs.append(result)
   ck(result['born']==67,f'Scene {demo} / {mode}: 67 actual fountain births')
   ck(result['remaining']==0 and result['deleted']==67,f'Scene {demo} / {mode}: vacuum absorbs all 67')
   ck(result['regrown']==37 and result['cap']==1024,f'Scene {demo} / {mode}: deleted slots recycled, limit preserved')
 # Actual pointer events and quick taps; not only calling compute functions.
 pg.evaluate('''async()=>{await cascade.selectBackend('webgl');await cascade.selectDemo(2);cascade.setAuto(false);cascade.state.clearNext=true;await cascade.advance(true);}''')
 pg.locator('[data-field=fountain]').click();rect=pg.locator('#overlay').bounding_box();pg.mouse.click(rect['x']+rect['width']*.5,rect['y']+rect['height']*.5)
 ck(pg.evaluate('!!cascade.state.fieldPulse'),'Quick fountain tap queues an epoch command')
 pg.evaluate('cascade.advance(true)');ck(pg.evaluate('cascade.state.engine.stats.active>0'),'Queued fountain tap creates particles')
 pg.locator('[data-field=vacuum]').click();pg.evaluate('cascade.state.settings.fieldRadius=2000')
 pg.mouse.click(rect['x']+rect['width']*.5,rect['y']+rect['height']*.5);pg.evaluate('cascade.advance(true)')
 ck(pg.evaluate('cascade.state.engine.stats.active===0'),'Quick vacuum tap removes particles')
 # Restore sensible field parameters, switch plate, and relocate pouring.
 pg.evaluate('''async()=>{cascade.state.settings.fieldRadius=180;await cascade.selectDemo(1);}''')
 ck(pg.evaluate('cascade.state.lastPour.x===800&&cascade.state.lastPour.y===450'),'Plate entry starts pouring at the center')
 pg.locator('#center-pour').click();ck(pg.evaluate('cascade.state.settings.autoPour && cascade.state.tool==="pour"'),'Center button re-enables pouring and selects its tool')
 # Visibility duplicates no longer reset accumulated Auto evidence.
 count=pg.evaluate('''()=>{cascade.state.hostHidden=false;cascade.state.auto.controller.samples=[{intervalMs:33,workMs:1}];window.dispatchEvent(new MessageEvent('message',{source:parent,data:{type:'magic-visible',visible:true}}));return cascade.state.auto.controller.samples.length;}''')
 ck(count==1,'Repeated visible messages preserve FPS samples')
 # No hardcoded 50K clamp: same player/engine API reaches exact higher populations.
 for demo in [3,4]:
  r=pg.evaluate('''async demo=>{
   await cascade.selectBackend('cpu');cascade.state.settings.cpuWorkers=1;await cascade.selectDemo(demo);await cascade.initialize('cpu',70013,0);
   cascade.setAuto(true);cascade.state.auto.count=50000;cascade.state.configs.cpu.renderMode='off';
   let decision;for(let i=0;i<32;i++){const d=cascade.state.auto.controller.observe({intervalMs:1000/30,workMs:2,count:50000,min:1000,max:cascade.state.populationCeiling,target:30});if(d)decision=d;}
   cascade.state.auto.count=decision.count;let stats=await cascade.advance(true);
   const grown=stats.active;cascade.state.auto.count=70013;stats=await cascade.advance(true);
   return {grown,full:stats.active,capacity:cascade.state.engine.capacity,invariant:cascade.state.engine.pool.check()};
  }''',demo)
  ck(r['grown']>50000 and r['full']==70013 and r['capacity']==70013 and r['invariant'],f'Scene {demo}: synthetic headroom drives actual population past 50K to 70,013')
 # Rebuild a photogenic waterfall for layout inspection; software rendering only.
 pg.evaluate('''async()=>{await cascade.selectBackend('webgl');await cascade.selectDemo(0);await cascade.initialize('webgl',16000,1);cascade.setAuto(false);for(let i=0;i<4;i++)await cascade.advance(true);await cascade.state.engine.redraw();}''')
 ck(pg.evaluate('cascade.state.shapes.filter(x=>x.type===1).length===4'),'Four waterfall shower heads in the actual scene')
 pg.screenshot(path=str(R/'docs/v13-waterfall-desktop.png'))
 for width in [390,360]:
  pg.set_viewport_size({'width':width,'height':1000});pg.wait_for_timeout(300)
  ck(pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),f'No horizontal overflow at {width}px')
  ck(pg.locator('#capacity').is_visible() and pg.locator('#target-fps').is_visible(),f'Inline limit/FPS controls visible at {width}px')
  ck(all(pg.locator('[data-field='+x+']').is_visible() for x in ['attract','repel','vacuum','fountain']),f'All four tools visible at {width}px')
  pg.screenshot(path=str(R/f'docs/v13-player-{width}.png'))
 ck(not errors,'No uncaught browser script errors')
 record={'ok':True,'checks':len(checks),'cases':checks,'engineMatrix':runs,'browser':b.version,'renderer':'ANGLE SwiftShader software graphics','notTested':['Firefox','physical GPU speed','WebGPU compilation/execution','direct file navigation'],'notes':'The growth controller input is deliberately synthetic; real compute populations are checked. No synthetic timing is reported as a benchmark.'}
 (R/'docs/v13-browser-validation.json').write_text(json.dumps(record,indent=2));print(json.dumps({'ok':True,'checks':len(checks)}));b.close()
