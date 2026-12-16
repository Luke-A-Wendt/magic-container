"""Exact-content browser harness; no external network required. Not Firefox/GPU hardware evidence."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from bs4 import BeautifulSoup
import json,os,html
ROOT=Path(__file__).resolve().parents[1]
def content():
 s=BeautifulSoup((ROOT/'index.html').read_text(),'html.parser')
 for link in s.select('link[rel=stylesheet]'):
  tag=s.new_tag('style');tag.string=(ROOT/link['href']).read_text();link.replace_with(tag)
 for script in s.select('script[src]'):
  script.string=(ROOT/script['src']).read_text().replace('</script','<\\/script');del script['src']
 frame=s.select_one('iframe');del frame['src'];frame['srcdoc']=(ROOT/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_CAPACITY=2000;window.CASCADE_TEST_MODE="webgl";</script><script type="module">')
 # BS4 preserves the player script tag as written by build.py.
 return str(s)
results=[]
def check(ok,label):
 if not ok:raise AssertionError(label)
 results.append(label)
 if os.environ.get("MAGIC_VERBOSE"):print(label,flush=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('MAGIC_CHROMIUM','/usr/bin/chromium'),headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'])
 page=browser.new_page(viewport={'width':1440,'height':1050},device_scale_factor=1);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(content(),wait_until='load')
 page.wait_for_function('window.magicSite && magicSite.ready',timeout=60000)
 frame=page.frames[1]
 check(frame.evaluate('cascade.state.auto.enabled && cascade.state.auto.target===30'),'Adaptive population defaults ON at 30 FPS')
 check(frame.evaluate('document.querySelectorAll("#auto-max, #live-limit, #memory-budget").length===0'),'No overlapping population maximum controls')
 check(frame.evaluate('cascade.state.populationCeiling===2000'),'Browser test override is one canonical ceiling')
 check(frame.evaluate('cascade.state.settings.demo===2'),'Galaxy first')
 check(page.locator('[data-language]').count()==20,'20 source languages')
 check(page.locator('#structure-select option').count()==12,'12 composition families')
 page.locator('#anatomy-erase').click();check('E moved' in page.locator('#anatomy-log').inner_text(),'Live value moves; identity stays')
 page.locator('#anatomy-insert').click();check('free ID 1' in page.locator('#anatomy-log').inner_text(),'ID reuse interactive')
 for mode in ['multi','gpu','hybrid','single']:
  page.locator(f'[data-group=core] [data-exec={mode}]').click();check(len(page.locator('#core-code').inner_text())>120,'Core algorithm '+mode)
 for name in ['vector','sequence','list','dict','set','heap','matrix','graph','grid','octree','bvh']:
  page.select_option('#structure-select',name)
  for mode in ['single','multi','gpu','hybrid']:
   page.locator(f'[data-group=structure] [data-exec={mode}]').click();check(len(page.locator('#structure-code').inner_text())>80,name+' / '+mode)
 for lang in ['C++','Python','Rust','Haskell','R','JavaScript']:
  page.locator(f'[data-language="{lang}"]').click()
  for mode in ['single','multi','gpu','hybrid']:
   page.locator(f'[data-source-mode={mode}]').click();check(len(page.locator('#source-code').inner_text())>100,lang+' source '+mode)
 page.locator('[data-language="C++"]').click();page.locator('[data-source-mode=single]').click()
 # Running the embedded player via public controls/engine. Reset safe test counts.
 awaitjs='''async ({demo,mode,workers})=>{
 cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;
 cascade.state.settings.cpuWorkers=workers;
 cascade.state.populationCeiling=1025;
 await cascade.selectBackend(mode);await cascade.selectDemo(demo);
 cascade.state.auto.count=800;const r=await cascade.advance(true);
 return {active:r.active,mode:cascade.state.mode,workers:r.workers,finite:Number.isFinite(r.completionMs),error:cascade.state.initializationError};}'''
 for demo in [0,1,2,3,4]:
  for mode,workers in [('cpu',1),('cpu',2),('webgl',1),('hybrid',2)]:
   r=frame.evaluate(awaitjs,{'demo':demo,'mode':mode,'workers':workers})
   check(r['finite'] and r['error'] is None and r['active']>=0,f'Scene {demo} / {mode} / {workers} workers: completes')
 # UI scene tabs via actual parent messaging
 page.locator('.demo-tabs [data-demo="1"]').click();frame.wait_for_function('cascade.state.settings.demo===1 && !cascade.state.changing')
 check(frame.evaluate('cascade.state.settings.demo===1'),'Parent scene selection')
 frame.select_option('#plate-shape','1');frame.select_option('#plate-boundary','free')
 check('Free' in frame.locator('#plate-boundary-readout').inner_text() or 'free' in frame.locator('#plate-boundary-readout').inner_text(),'Boundary-aware disk retained')
 frame.locator('[data-panel=population]').click();check(frame.locator('#auto-population').is_visible(),'Population controls adjacent')
 frame.select_option('#target-fps','60');check(frame.evaluate('cascade.state.auto.target===60'),'60 FPS target selection')
 # Storage and index bridge actual comparisons
 page.locator('#storage-benchmark').click();page.wait_for_function("!document.getElementById('storage-benchmark').disabled",timeout=120000)
 check(page.locator('#comparison-results table').count()==1,'Storage comparison result bridge')
 page.locator('#spatial-benchmark').click();page.wait_for_function("!document.getElementById('spatial-benchmark').disabled",timeout=120000)
 check('tree' in page.locator('#comparison-results').inner_text(),'Spatial query comparison')
 page.locator('#run-benchmark').click();page.wait_for_function("!document.getElementById('run-benchmark').disabled",timeout=120000)
 check('100,000' in page.locator('#benchmark-results').inner_text(),'Original microbenchmark')
 # Allow the explicit benchmark-resume message to reach the child before a new backend selection.
 page.wait_for_timeout(100)
 # Restore spectacular scene for screenshots.
 frame.evaluate('''async()=>{cascade.state.populationCeiling=16000;await cascade.selectBackend('webgl');await cascade.selectDemo(2);cascade.state.auto.target=30;cascade.state.auto.count=16000;await cascade.advance(true);cascade.setPaused(true);}''')
 page.locator('.demo-tabs [data-demo="2"]').click();frame.locator('[data-panel=scene]').click()
 page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(ROOT/'docs/desktop.png'),full_page=False)
 check(page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'Desktop has no horizontal overflow')
 page.set_viewport_size({'width':390,'height':844});page.evaluate('window.scrollTo(0,0)');page.wait_for_timeout(300)
 check(page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'Mobile has no horizontal overflow')
 page.screenshot(path=str(ROOT/'docs/mobile.png'),full_page=False)
 rect=frame.locator('#overlay').bounding_box();check(abs(rect['width']/rect['height']-16/9)<.015,'Player preserves physical aspect ratio on mobile')
 check(not errors,'No uncaught page script errors')
 record={'ok':True,'checks':len(results),'results':results,'browser':browser.version,'errors':errors,'method':'Exact HTML, inline local CSS/scripts; iframe srcdoc contains exact bundled player. Chromium SwiftShader software graphics. Neither physical GPU nor Firefox tested. Served/file navigation unavailable under managed browser policy.'}
 (ROOT/'docs/site-browser-validation.json').write_text(json.dumps(record,indent=2));print(json.dumps({k:v for k,v in record.items() if k!='results'},indent=2));browser.close()
