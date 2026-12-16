"""Verify the complete offline website, not just the player. Software graphics only."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from bs4 import BeautifulSoup
import json, os
ROOT=Path(__file__).resolve().parents[1]
OFFLINE=Path(os.environ.get('MAGIC_OFFLINE',str(ROOT.parent/'magic-container-complete.html')))
soup=BeautifulSoup(OFFLINE.read_text(),'html.parser')
iframe=soup.select_one('iframe#lab-frame')
assert iframe and 'src' not in iframe.attrs
# Only reduce the population for testing; leave automatic compute selection ON.
iframe['srcdoc']=iframe['srcdoc'].replace('<script type="module">','<script>window.CASCADE_TEST_CAPACITY=2048;</script><script type="module">',1)
checks=[]
def check(ok,label):
 if not ok: raise AssertionError(label)
 checks.append(label);print(label,flush=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('MAGIC_CHROMIUM','/usr/bin/chromium'),headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'])
 page=browser.new_page(viewport={'width':1440,'height':1100},device_scale_factor=1)
 errors=[];requests=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
 page.evaluate("Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4,configurable:true})")
 page.set_content(str(soup),wait_until='load')
 page.wait_for_function('window.magicSite?.ready',timeout=90000)
 frame=page.frames[1]
 frame.wait_for_function('cascade.state.engine && !cascade.state.changing && !cascade.state.selecting',timeout=90000)
 frame.evaluate('async()=>{cascade.setPaused(true);if(cascade.state.promise)await cascade.state.promise;}')
 check(frame.evaluate('cascade.state.requestedMode==="auto"'),'First launch defaults to measured Auto compute')
 check(frame.evaluate('!!cascade.state.tune.record?.winner'),'First-launch matched trials choose an actual measured winner')
 check(frame.evaluate('cascade.state.auto.enabled && cascade.state.auto.target===30'),'First launch defaults to Auto population and 30 FPS')
 check(page.locator('[data-language]').count()==20,'All 20 language implementations retained offline')
 check(page.locator('#structure-select option').count()==12,'All 12 data-structure families retained offline')
 check(page.locator('.demo-tabs [data-demo]').count()==5,'Five demos remain selectable')
 check(page.locator('#analysis').count()==1 and page.locator('#core-algorithm').count()==1,'Complete introduction, field guide and abstract algorithms retained')
 page.locator('#anatomy-erase').click();check('E moved' in page.locator('#anatomy-log').inner_text(),'Offline interactive inverse mapping executes')
 page.locator('#anatomy-insert').click();check('free ID 1' in page.locator('#anatomy-log').inner_text(),'Offline ID recycling executes')
 for mode in ['multi','gpu','hybrid','single']:
  page.locator(f'[data-group=core] [data-exec={mode}]').click();check(len(page.locator('#core-code').inner_text())>120,'Offline abstract algorithm: '+mode)
 page.locator('[data-language="Python"]').click()
 check('class MagicContainer' in page.locator('#source-code').inner_text(),'Offline source browser shows complete serial Python')
 # Direct relative file links are embedded downloads, not broken file:// requests.
 with page.expect_download() as event:
  page.evaluate("document.querySelector('#source-links a').click()")
 download=event.value
 check(download.suggested_filename=='magic_container.c','Direct source link downloads the embedded C port')
 check(Path(download.path()).read_text()==(ROOT/'implementations/magic_container.c').read_text(),'Downloaded source is byte-equivalent to repository implementation')
 check(frame.locator('#population-readout #capacity').count()==1 and frame.locator('#capacity').count()==1,'One maximum control next to live population')
 check(frame.locator('#fps-readout #target-fps').count()==1,'FPS target beside actual FPS')
 # Preview showing the actual new top controls and Performance sidebar.
 page.locator('#playground').scroll_into_view_if_needed()
 frame.locator('[data-panel=performance]').click()
 frame.evaluate("document.getElementById('toast').hidden=true;document.getElementById('notice').hidden=true")
 page.screenshot(path=str(ROOT/'docs/complete-site-desktop.png'))
 page.set_viewport_size({'width':390,'height':1000})
 page.wait_for_timeout(500)
 check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'Complete site fits narrow mobile viewport')
 check(frame.evaluate("(()=>{const r=document.getElementById('stage').getBoundingClientRect();return r.height>150&&Math.abs(r.width/r.height-16/9)<.01})()"),'Embedded mobile canvas keeps its full aspect ratio and height')
 check(frame.evaluate("document.querySelector('.workspace').getBoundingClientRect().height<=innerHeight+2"),'Embedded player resizes instead of clipping canvas or controls')
 frame.evaluate("document.getElementById('toast').hidden=true")
 page.screenshot(path=str(ROOT/'docs/complete-site-mobile.png'))
 check(not requests,'No external runtime network requests')
 check(not errors,'No uncaught page or player errors')
 record={'ok':True,'checks':len(checks),'checks_detail':checks,'browser':browser.version,'webgpuExecuted':False,'environment':'Chromium / ANGLE SwiftShader; exact full standalone HTML and embedded srcdoc. One test override limits capacity to 2,048. Auto mode remains real; no forced backend. Not Firefox, a physical GPU, physical mobile, or direct file navigation.','errors':errors,'externalRuntimeRequests':requests}
 (ROOT/'docs/offline-browser-validation.json').write_text(json.dumps(record,indent=2)+'\n')
 browser.close()
 print(json.dumps({'ok':True,'checks':len(checks)}))
