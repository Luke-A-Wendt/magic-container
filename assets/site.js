'use strict';
(() => {
  const byId=id=>document.getElementById(id), all=selector=>[...document.querySelectorAll(selector)];
  const algorithms=window.MAGIC_ALGORITHMS, ports=window.MAGIC_SOURCES, recipes=window.MAGIC_RECIPES;
  let coreMode='single',structureMode='single',structureId='vector',sourceMode='single',language='C++',currentCode='',ready=false,pendingDemo=null;
  const frame=byId('lab-frame');let toastTimer;const measurements=[];
  const toast=text=>{byId('toast').textContent=text;byId('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>byId('toast').hidden=true,3200);};
  const send=(type,data={})=>frame.contentWindow?.postMessage({type,...data},'*');
  const textDownload=(name,text,type='text/plain')=>{const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);};
  async function copy(text){try{await navigator.clipboard.writeText(text);toast('Copied.');}catch{const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy');}catch{}ta.remove();toast(ok?'Copied.':'Clipboard unavailable. Use Download or select the code.');}}
  function table(target,headers,rows){const t=typeof target==='string'?byId(target):target;t.replaceChildren();const h=document.createElement('thead'),r=document.createElement('tr');for(const title of headers){const c=document.createElement('th');c.scope='col';c.textContent=title;r.append(c);}h.append(r);t.append(h);const body=document.createElement('tbody');for(const row of rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}body.append(tr);}t.append(body);}
  const execTitles={single:'1 CORE CPU / IMMEDIATE OWNER MUTATION',multi:'MULTI-CORE CPU / OWNER SHARDS',gpu:'GPU / BATCH COMPACTION',hybrid:'HYBRID / CPU + GPU OWNERS'};
  const coreDescriptions={single:'values[d] stores the object. ids[d] gives its logical ID. sparse[id] finds its current dense position. The free IDs are already waiting in the suffix.',multi:'Confine mutations to owners. Independent shards can update and commit concurrently. If you keep one shared dense pool, parallelize the math but serialize structural edits at a boundary.',gpu:'Preserve dense live storage and stable live identity, but change how edits happen: classify, scan, scatter, recycle, publish. The GPU variant uses an explicit free stack and INVALID inactive slots.',hybrid:'Give the CPU and GPU distinct ownership. Compute concurrently against consistent inputs, then publish after both finish. A handle must identify its device and shard as well as its slot/generation.'};
  const coreGains={single:'Lookup and reserved insertion/deletion have constant bookkeeping. Iteration visits n live values. Growth, payload moves and destruction add their own costs.',multi:'Large independent updates can share the work across p owners. Ideal balanced compute takes W/p; routing, synchronization and memory bandwidth limit the gain.',gpu:'Resident numeric data supports wide parallel updates. Compaction performs O(n+b) batch work; an individual deletion is no longer a constant-work operation.',hybrid:'CPU and GPU owners can compute concurrently. T ≈ max(Tcpu,Tgpu) + transfer + join. The slower branch and shared bandwidth determine whether overlap pays off.'};
  function renderCore(){const invariant=document.querySelector('.algorithm-explanation .invariant');invariant.innerHTML=coreMode==='single'?'<span>FOR EVERY INITIALIZED d</span><code>sparse[ids[d]] = d</code><small>Live prefix [0,n). Free ID suffix [n,U).</small>':coreMode==='multi'?'<span>WITHIN EACH OWNER SHARD</span><code>resolve(handle) → live value</code><small>Handle = shard + slot + generation. Publish after join.</small>':'<span>FOR EVERY LIVE d AFTER PUBLICATION</span><code>sparse[ids[d]] = d</code><small>Free stack + generations. Inactive slots use INVALID.</small>'; byId('core-tag').textContent=execTitles[coreMode];byId('core-head').textContent={single:'Identity is not an array index.',multi:'One writer per owner.',gpu:'Think in complete epochs.',hybrid:'Two devices. One published state.'}[coreMode];byId('core-description').textContent=coreDescriptions[coreMode];byId('core-gain').textContent=coreGains[coreMode];byId('core-code').textContent=algorithms[0].code[coreMode];byId('core-cost').textContent=execTitles[coreMode];all('[data-group=core] button').forEach(b=>{b.classList.toggle('active',b.dataset.exec===coreMode);b.setAttribute('aria-selected',String(b.dataset.exec===coreMode));});}
  table('core-table',['Method','Reference alternative','Magic Container','Conditions'],algorithms[0].rows);renderCore();
  // C++ contracts are kept with their primary-source references in cpp-guide.js.
  const cppGuide=window.MAGIC_CPP_GUIDE;
  function renderCppGuide(){
    if(!cppGuide||!byId('cpp-table'))return;
    const rows=cppGuide.rows||[];
    table('cpp-table',['Container','Access / find','Insert','Erase','Full traversal'],[
      ['Magic Container','O(1) by ID; O(n) value search','O(1) reserved; amortized O(1) with growth','O(1) bookkeeping by ID','O(n), dense live values'],
      ...rows.map(row=>[row.container,row.lookup,row.insert,row.erase,row.scan])
    ]);
    const selector=byId('cpp-select');selector.replaceChildren();
    for(const row of rows){const option=document.createElement('option');option.value=row.container;option.textContent=row.container;selector.append(option);}
    const show=()=>{
      const row=rows.find(item=>item.container===selector.value)||rows[0];if(!row)return;
      byId('cpp-selected-name').textContent=row.container;
      byId('cpp-contract-text').textContent=row.contract;
      byId('cpp-magic-use').textContent=row.magicUse;
      [...byId('cpp-table').querySelectorAll('tbody tr')].forEach((tr,i)=>tr.classList.toggle('selected-container',i>0&&rows[i-1]?.container===row.container));
    };
    selector.onchange=show;show();
    if(cppGuide.replacement){byId('cpp-replacement-title').textContent=cppGuide.replacement.title;byId('cpp-replacement-text').textContent=cppGuide.replacement.text;}
    if(cppGuide.notation)byId('cpp-notation').textContent=[Array.isArray(cppGuide.notation)?cppGuide.notation.join(' '):cppGuide.notation,cppGuide.qualification].filter(Boolean).join(' ');
    const list=(id,items)=>{const parent=byId(id);parent.replaceChildren();for(const item of items||[]){const entry=document.createElement('div'),term=document.createElement('dt'),description=document.createElement('dd');term.textContent=item.title;description.textContent=item.text;entry.append(term,description);parent.append(entry);}};
    list('cpp-strengths',cppGuide.strengths);list('cpp-weaknesses',cppGuide.weaknesses);list('cpp-use-cases',cppGuide.useCases);
    const compositions=byId('cpp-compositions');compositions.replaceChildren();
    for(const item of cppGuide.compositions||[]){
      const article=document.createElement('article'),heading=document.createElement('h4'),design=document.createElement('p'),costs=document.createElement('p');
      heading.textContent=item.name;design.textContent=item.design;
      costs.className='composition-cost';costs.textContent=[item.costs,item.benefit,item.cost].filter(Boolean).join(' ');
      article.append(heading,design,costs);compositions.append(article);
    }
    const references=byId('cpp-references');references.replaceChildren(document.createTextNode('Primary sources: '));
    (cppGuide.references||[]).forEach((source,i)=>{const link=document.createElement('a');link.href=source.url;link.textContent=source.label;link.target='_blank';link.rel='noopener';if(i)references.append(document.createTextNode(' · '));references.append(link);});
  }
  renderCppGuide();
  const refs={
    sparse:['Sparse-set mechanism','https://research.swtch.com/sparse'],slotmap:['Dense slot-map tradeoffs','https://docs.rs/slotmap/latest/slotmap/'],vector:['C++ vector requirements','https://eel.is/c++draft/vector.modifiers'],list:['C++ list requirements','https://eel.is/c++draft/list.modifiers'],unordered:['C++ unordered-container requirements','https://eel.is/c++draft/unord.req.general'],python:['Python mapping/sequence semantics','https://docs.python.org/3/library/stdtypes.html'],eigen:['Sparse numerical storage','https://libeigen.gitlab.io/eigen/docs-master/group__TutorialSparse.html'],scan:['Parallel scan','https://developer.nvidia.com/gpugems/gpugems3/part-vi-gpu-computing/chapter-39-parallel-prefix-sum-scan-cuda'],wgsl:['WGSL memory/synchronization','https://www.w3.org/TR/WGSL/'],collision:['Spatial subdivision','https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-32-broad-phase-collision-detection-cuda'],barnes:['N-body hierarchy design','https://patterns.eecs.berkeley.edu/?page_id=193']};
  for(const item of algorithms){const o=document.createElement('option');o.value=item.id;o.textContent=item.name;byId('structure-select').append(o);}byId('structure-select').value=structureId;
  function renderStructure(){const s=algorithms.find(x=>x.id===structureId);byId('structure-tag').textContent=s.tag;byId('structure-name').textContent=s.name;byId('structure-summary').textContent=s.summary;byId('structure-benefit').textContent=s.benefit;byId('structure-caution').textContent=s.caution;byId('structure-mode-label').textContent=execTitles[structureMode];byId('structure-code').textContent=s.code[structureMode];table('structure-table',['Method',s.baseline,'Magic-backed design','Contract / assumptions'],s.rows);byId('structure-download').href='docs/algorithm-'+s.id+'.md';const references=byId('structure-refs');references.replaceChildren(document.createTextNode('Basis: '));s.refs.forEach((key,i)=>{const a=document.createElement('a');a.href=refs[key][1];a.textContent=refs[key][0];a.target='_blank';a.rel='noopener';references.append(a,document.createTextNode(i<s.refs.length-1?' · ':''));});all('[data-group=structure] button').forEach(b=>{b.classList.toggle('active',b.dataset.exec===structureMode);b.setAttribute('aria-selected',String(b.dataset.exec===structureMode));});}
  byId('structure-select').onchange=()=>{structureId=byId('structure-select').value;structureMode='single';renderStructure();};renderStructure();
  all('.mode-tabs button').forEach(b=>b.onclick=()=>{if(b.parentElement.dataset.group==='core'){coreMode=b.dataset.exec;renderCore();}else{structureMode=b.dataset.exec;renderStructure();}});
  all('[data-copy]').forEach(b=>b.onclick=()=>copy(byId(b.dataset.copy).textContent));
  const order=['C++','Python','JavaScript','TypeScript','C','Rust','Go','Java','C#','Kotlin','Swift','Nim','Haskell','Ruby','PHP','Lua','Julia','R','Dart','OCaml'];
  for(const lang of order){const b=document.createElement('button');b.dataset.language=lang;b.innerHTML='<span></span><small></small>';b.firstChild.textContent=lang;b.lastChild.textContent=ports.find(s=>s.language===lang).verified?'✓':'ref';b.onclick=()=>{language=lang;renderSource();};byId('language-list').append(b);}
  let sourceURL;
  function renderSource(){const s=ports.find(p=>p.language===language),recipe=sourceMode==='single'?null:recipes[language][sourceMode];
    all('[data-language]').forEach(b=>{b.classList.toggle('active',b.dataset.language===language);b.setAttribute('aria-pressed',String(b.dataset.language===language));});
    all('[data-source-mode]').forEach(b=>{b.classList.toggle('active',b.dataset.sourceMode===sourceMode);b.setAttribute('aria-pressed',String(b.dataset.sourceMode===sourceMode));});
    byId('source-language').textContent=language+' / '+{single:'1 core',multi:'multi-core',gpu:'GPU',hybrid:'hybrid'}[sourceMode];byId('source-file').textContent=(recipe?.implementationFile||recipe?.file||s.file).split('/').at(-1);
    byId('source-validation').textContent=recipe?(recipe.executionStatus||'Integration recipe'):s.verified?'Execution recorded':'Reference source · execution not recorded';byId('source-validation').classList.toggle('unverified',recipe?!recipe.executed:!s.verified);
    byId('source-notes').textContent=recipe?recipe.layout+' '+recipe.detail:s.notes;byId('run-label').textContent=recipe&&!recipe.implementationFile?'PROTOCOL':'RUN';byId('source-command').textContent=recipe?(recipe.run||'Owner boundaries → explicit synchronization → publish. See the executable references below.'):s.run;
    currentCode=recipe?(recipe.implementationCode||recipe.code):s.code;byId('source-code').textContent=currentCode;byId('source-code').parentElement.scrollTop=0;
    if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(new Blob([currentCode],{type:'text/plain'}));byId('download-source').href=sourceURL;byId('download-source').download=(recipe?.implementationFile||recipe?.file||s.file).split('/').at(-1);
    const extra=byId('source-extra');extra.replaceChildren();
    const links=sourceMode==='multi'?(language==='C++'?[['Run C++20 owner-sharded source','implementations/parallel/cpp_shards.cpp']]:language==='Python'?[['Run Python process-owned source','implementations/parallel/python_processes.py']]:[['Actual browser worker scheduler','lab/src/cpu-engine.js']]):sourceMode==='gpu'?[['Actual WGSL lifecycle kernel','lab/src/gpu-kernels.js'],['WebGPU host implementation','lab/src/gpu-engine.js']]:sourceMode==='hybrid'?[['Actual hybrid owner scheduler','lab/src/hybrid-engine.js'],['Global-neighborhood adapter','lab/src/classic-engine.js']]:[];
    for(const [label,path]of links){const a=document.createElement('a');a.href=path;a.textContent=label;a.target='_blank';a.rel='noopener';extra.append(a);}
  }
  all('[data-source-mode]').forEach(b=>b.onclick=()=>{sourceMode=b.dataset.sourceMode;renderSource();});byId('copy-source').onclick=()=>copy(currentCode);renderSource();
  const body=byId('api-table-body');for(const row of window.MAGIC_API){const tr=document.createElement('tr');for(const k of ['language','insert','get','erase','iteration']){const td=document.createElement('td');td.textContent=row[k];tr.append(td);}body.append(tr);}
  for(const s of ports){const a=document.createElement('a');a.href=s.file;a.textContent=s.language;a.download=s.file.split('/').at(-1);byId('source-links').append(a);}
  function revealTab(button,list){const r=button.getBoundingClientRect(),p=list.getBoundingClientRect();if(r.left<p.left)list.scrollLeft-=p.left-r.left+6;else if(r.right>p.right)list.scrollLeft+=r.right-p.right+6;}
  function playerStatus(text,error=false){const node=byId('player-host-status');node.textContent=text;node.hidden=!text;node.classList.toggle('error',error);}
  // Keep the embedded-player API compatible while exposing only the waterfall.
  function selectDemo(d){if(d!==0)return false;playerStatus('Preparing the demo and checking available compute…');if(ready)send('magic-demo',{demo:0});else pendingDemo=0;return true;}
  let visible=true;
  if('IntersectionObserver'in window)new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;send('magic-visible',{visible:visible&&!document.hidden});},{rootMargin:'100px'}).observe(frame);
  document.addEventListener('visibilitychange',()=>send('magic-visible',{visible:visible&&!document.hidden}));
  window.addEventListener('message',e=>{if(e.source!==frame.contentWindow)return;const m=e.data;if(m?.type==='magic-player-height'&&Number.isFinite(m.height)){frame.style.height=Math.max(400,Math.min(2400,Math.ceil(m.height)))+'px';}if(m?.type==='magic-ready'){ready=true;send('magic-visible',{visible:visible&&!document.hidden});if(pendingDemo!==null||Number(m.demo)!==0){pendingDemo=null;selectDemo(0);}else playerStatus('');}
    if(m?.type==='magic-scene'){if(Number(m.demo)===0)playerStatus('');else selectDemo(0);}
    if(m?.type==='magic-error'){ready=false;playerStatus(m.message||m.error||'The demo could not start. Use its recovery controls or open it in a new tab.',true);}
    if(m?.type==='magic-comparison'){
      byId('storage-benchmark').disabled=false;byId('spatial-benchmark').disabled=false;
      if(m.error){byId('benchmark-status').textContent=m.error;return;}
      const r=m.result;measurements.push(r);byId('export-measurements').disabled=false;
      const t=document.createElement('table');table(t,['Representation','Median','p95','Ratio'],r.rows.map(row=>[row.name,row.median.toFixed(3)+' ms',row.p95.toFixed(3)+' ms',row.speedup.toFixed(2)+'×']));byId('comparison-results').replaceChildren(t);byId('benchmark-status').textContent=r.methodology;
    }
    if(m?.type==='magic-stress'){
      byId('stress-status').textContent=m.status;
      if(m.results){measurements.push({kind:'stress',results:m.results});byId('export-measurements').disabled=false;table('stress-results',['Backend / physics','Live','Drawn','Median','p95','Result'],m.results.map(r=>[r.engine+' / '+r.physics,r.live,r.drawn,r.median.toFixed(2)+' ms',r.p95.toFixed(2)+' ms',r.pass?'Within target':'Over target']));}
      if(m.finished)byId('stress-run').disabled=false;
    }
  });
  let benchmarkWorker=null;
  byId('run-benchmark').onclick=()=>{
    if(benchmarkWorker)return;byId('run-benchmark').disabled=true;send('magic-benchmark-pause');byId('benchmark-results').textContent='Warming up both strategies…';
    const url=URL.createObjectURL(new Blob([`(${benchmarkWorkerProgram.toString()})();`],{type:'text/javascript'}));
    const end=()=>{benchmarkWorker?.terminate();benchmarkWorker=null;URL.revokeObjectURL(url);byId('run-benchmark').disabled=false;send('magic-benchmark-resume');};
    try{benchmarkWorker=new Worker(url);benchmarkWorker.onmessage=({data:m})=>{
      if(m.type==='progress'||m.type==='done'){const t=document.createElement('table');table(t,['Population','Magic / unordered','Ordered'],m.results.map(r=>[r.n.toLocaleString(),r.packedMs.toFixed(3)+' ms',r.orderedMs.toFixed(3)+' ms']));const p=document.createElement('p');p.className='benchmark-caption';p.textContent='Median for 1,000 erase/reinsert pairs. Ordered array preserves an extra guarantee. Five samples, one warm-up; allocations and final invariant checks excluded.';byId('benchmark-results').replaceChildren(t,p);}
      if(m.type==='done'){measurements.push({kind:'ordered-comparison',...m});byId('export-measurements').disabled=false;end();}
      if(m.type==='error'){byId('benchmark-results').textContent=m.error;end();}
    };benchmarkWorker.onerror=e=>{byId('benchmark-results').textContent='Worker unavailable: '+e.message;end();};benchmarkWorker.postMessage({run:true});}catch(e){byId('benchmark-results').textContent=e.message;end();}
  };
  function compare(kind){if(!ready){toast('The laboratory is still starting.');return;}byId('storage-benchmark').disabled=true;byId('spatial-benchmark').disabled=true;byId('benchmark-status').textContent='Measuring in a worker; the simulation is paused.';send('magic-compare',{kind,fill:Number(byId('ab-fill').value)});}
  byId('storage-benchmark').onclick=()=>compare('storage');byId('spatial-benchmark').onclick=()=>compare('spatial');
  byId('export-measurements').onclick=()=>textDownload('magic-container-measurements.json',JSON.stringify({format:'magic-container-measurements',date:new Date().toISOString(),results:measurements},null,2),'application/json');
  byId('stress-run').onclick=()=>{if(!ready)return toast('The laboratory is still starting.');byId('stress-run').disabled=true;send('magic-stress-run',{start:Number(byId('stress-start').value),target:Number(byId('stress-target').value),compute:byId('stress-compute').checked});byId('stress-status').textContent='Starting measured ladder. Keep this tab visible.';};
  byId('stress-stop').onclick=()=>send('magic-stress-stop');
  // Expand linked field-guide chapters before scrolling to their anchors.
  all('a[href^="#"]').forEach(a=>a.addEventListener('click',()=>{const node=document.getElementById(a.getAttribute('href').slice(1));if(node?.matches('details'))node.open=true;}));
  if(location.hash){const node=document.getElementById(location.hash.slice(1));if(node?.matches('details'))node.open=true;}
  // Manual-activation tabs keep algorithm selection intentional. Arrow keys
  // move focus; Enter / Space activates. Selection also names the shared panel.
  for(const list of all('[role="tablist"]')){
    const tabs=[...list.querySelectorAll('[role="tab"]')];
    const sync=()=>{const selected=tabs.find(b=>b.getAttribute('aria-selected')==='true')||tabs[0];for(const b of tabs)b.tabIndex=b===selected?0:-1;const panel=byId(selected?.getAttribute('aria-controls'));if(panel&&selected?.id)panel.setAttribute('aria-labelledby',selected.id);};
    sync();const observer=new MutationObserver(sync);for(const tab of tabs)observer.observe(tab,{attributes:true,attributeFilter:['aria-selected']});
    list.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const i=tabs.indexOf(e.target);if(i<0)return;let next;if(e.key==='ArrowRight')next=tabs[(i+1)%tabs.length];else if(e.key==='ArrowLeft')next=tabs[(i-1+tabs.length)%tabs.length];else if(e.key==='Home')next=tabs[0];else if(e.key==='End')next=tabs.at(-1);if(!next)return;e.preventDefault();for(const tab of tabs)tab.tabIndex=tab===next?0:-1;next.focus({preventScroll:true});revealTab(next,list);});
  }
  // The iframe may finish before this script (for example, from browser cache).
  // Ask for the current state rather than relying on a one-shot ready message.
  frame.addEventListener('load',()=>send('magic-handshake'));
  frame.addEventListener('error',()=>playerStatus('The demo could not be loaded. Open it in a new tab or reload this page.',true));
  send('magic-handshake');
  window.magicSite={selectDemo,renderCore,renderStructure,renderSource,renderCppGuide,measurements,get ready(){return ready;}};
})();
