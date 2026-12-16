"""Smoke test ordinary desktop startup without a test-capacity override."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,json
root=Path(__file__).resolve().parents[1]
html=(root/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="webgl";</script><script type="module">',1)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']);page=b.new_page(viewport={'width':1280,'height':840});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html,wait_until='load');page.wait_for_function('window.CASCADE_READY',timeout=120000);page.evaluate('cascade.setPaused(true)')
 out=page.evaluate('''()=>({ceiling:cascade.state.populationCeiling,reserved:cascade.state.engine.capacity,mode:cascade.state.mode,frameTarget:cascade.state.auto.target,auto:cascade.state.auto.enabled,error:window.CASCADE_BOOT_ERROR||null,drawLimit:cascade.state.configs.webgl.drawLimit})''')
 assert out['ceiling']==2_000_000 and out['reserved']==2_000_000 and out['frameTarget']==30 and out['auto'] and out['error'] is None and out['drawLimit']==2147483647 and not errors, (out,errors)
 record={'ok':True,'result':out,'errors':errors,'environment':'Chromium SwiftShader WebGL2 software graphics, desktop emulation; not physical GPU performance.'}
 (root/'docs/default-ceiling-browser-validation.json').write_text(json.dumps(record,indent=2)+'\n');print(json.dumps(record,indent=2));b.close()
