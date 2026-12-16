from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
html=(root/'lab/player.html').read_text().replace('<script type="module">','<script>window.CASCADE_TEST_MODE="webgl";window.CASCADE_TEST_CAPACITY=16000;</script><script type="module">',1)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page(viewport={'width':1170,'height':860},device_scale_factor=1);page.set_content(html,wait_until='load');page.wait_for_function('window.CASCADE_READY',timeout=60000)
 page.evaluate('cascade.setPaused(true)');page.locator('[data-panel=population]').click();page.locator('.control-panel').screenshot(path=str(root/'docs/population-controls-desktop.png'))
 page.set_viewport_size({'width':390,'height':844});page.locator('[data-panel=population]').click();page.locator('.control-panel').screenshot(path=str(root/'docs/population-controls-mobile.png'))
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'); b.close()
