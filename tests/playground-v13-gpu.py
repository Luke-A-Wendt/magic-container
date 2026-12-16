from pathlib import Path
import re,os,json
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
def code(name):
 t=(R/name).read_text();t=re.sub(r'^import[^\n]*;\s*\n','',t,flags=re.M);t=re.sub(r'^export \{[^\n]*\};?\s*$','',t,flags=re.M);return re.sub(r'^export\s+','',t,flags=re.M)
mods=['lab/src/plate-catalog.js','lab/src/plate-modes.js','lab/src/common.js','lab/src/cpu-pool.js','lab/src/experiment-shaders.js','lab/src/webgl-kernels.js','lab/src/webgl-engine.js','tests/playground-v13-gpu.js']
script='\n'.join(code(x) for x in mods)+'\nwindow.runTest=()=>validatePlaygroundGPU(WebGL2Engine,CPUPool,DEFAULTS);window.TEST_READY=true;'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,env={**os.environ,'DISPLAY':''},args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=b.new_page();page.on('console',lambda m:print(m.text,flush=True));page.set_content('<script type="module">'+script.replace('</script','<\\/script')+'</script>');page.wait_for_function('window.TEST_READY');r=page.evaluate('runTest()');r['browser']=b.version
 (R/'docs/v13-wrap-shader-validation.json').write_text(json.dumps(r,indent=2));print(json.dumps(r,indent=2));b.close()
