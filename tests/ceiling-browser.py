"""Regression for the single user-visible population ceiling, using real WebGL2 shaders.
SwiftShader/Chromium verifies functionality, not hardware FPS or Firefox support.
"""
import os,json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
html=(root/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="webgl";window.CASCADE_TEST_CAPACITY=2000;</script><script type="module">',1)
results=[]
def check(ok,msg):
    if not ok:raise AssertionError(msg)
    results.append(msg)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding'])
    page=b.new_page(viewport={'width':1440,'height':900});errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.on('dialog',lambda dialog:dialog.accept())
    page.set_content(html,wait_until='load');page.wait_for_function('window.CASCADE_READY && cascade.state.engine && !cascade.state.changing',timeout=90000)
    check(page.evaluate('''() => document.querySelector('#auto-max')===null && document.querySelector('#live-limit')===null && document.querySelector('#memory-budget')===null'''),'Only one user-visible ceiling, no conflicting maximums')
    check(page.evaluate('''() => cascade.state.populationCeiling === 2000 && cascade.state.engine.capacity===2000'''),'Canonical ceiling matches actual reserved capacity')
    page.evaluate('cascade.setPaused(true)')
    page.locator('[data-panel=population]').click()
    # The exact 600,123 slot capacity was previously blocked by a hidden 500K Auto maximum.
    page.locator('#capacity').fill('600123')
    check('600,123' in page.locator('#population-limit-status').inner_text(),'Pending change is visible and requires Apply')
    page.locator('#apply-capacity').click()
    page.wait_for_function('!cascade.state.changing && cascade.state.engine && cascade.state.engine.capacity === 600123',timeout=120000)
    check(page.evaluate('''() => cascade.state.populationCeiling===600123 && cascade.autoLimits===undefined && cascade.state.engine.capacity===600123'''),'Actual GPU storage grows beyond the old 500K ceiling')
    check(page.evaluate('''() => cascade.state.auto.enabled && cascade.state.auto.count<=600123'''),'Auto uses the applied ceiling')
    # Drive the real particle physics above 500K, not just an allocated buffer.
    live=page.evaluate('''async () => { cascade.state.auto.count=550123; const r=await cascade.advance(true); return r.active; }''')
    check(live>500000,f'Real simulated population exceeds 500K ({live})')
    page.evaluate('cascade.setPaused(true)')
    page.evaluate('cascade.selectDemo(1)')
    page.wait_for_function('!cascade.state.changing && cascade.state.settings.demo===1',timeout=120000)
    check(page.evaluate('''() => cascade.state.engine.capacity===600123 && cascade.state.populationCeiling===600123'''),'Scene switching preserves the ceiling')
    # Invalid requests cannot silently mutate current capacity.
    page.locator('[data-panel=population]').click()
    page.locator('#capacity').fill('25000000')
    check(page.locator('#apply-capacity').is_disabled(),'Over-maximum request rejected before allocating')
    check(page.evaluate('cascade.state.populationCeiling===600123'),'Invalid input leaves applied ceiling unchanged')
    check(not errs,'No uncaught page errors')
    report={'ok':True,'checks':len(results),'checks_detail':results,'browser':b.version,'adapter':'software WebGL2 / SwiftShader','notes':'Applied 600,123 slots, simulated 550,123 live particles, and switched scenes; not a device-speed test, Firefox test, or a proof of 20M support.','page_errors':errs}
    (root/'docs/ceiling-browser-validation.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k!='checks_detail'},indent=2));b.close()
