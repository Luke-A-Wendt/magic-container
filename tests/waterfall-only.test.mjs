import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeWaterfallScene} from '../lab/src/waterfall-policy.js';
import {DEFAULTS,MAX_SHAPES,TYPE,clamp,scenePreset} from '../lab/src/common.js';
import {AutoPopulation,FramePacer} from '../lab/src/auto-population.js';
import {installPlayerAccessibility} from '../lab/src/player-accessibility.js';

// These are host-side integration regressions for the waterfall-only entrypoints.
// DOM doubles test startup wiring and node order; they do not claim browser,
// rendering, shader execution, or physical-GPU performance coverage.
let checks=0;
const ok=(value,message)=>{assert.ok(value,message);checks++;};
const same=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
const throws=(fn,message)=>{assert.throws(fn,undefined,message);checks++;};
const rejects=async(fn,message)=>{await assert.rejects(fn,undefined,message);checks++;};
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const copy=value=>structuredClone(value);
const app=read('lab/src/app.js');
function between(source,start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Expected production function boundaries exist: '+start);
  return source.slice(a,b);
}

// Evaluate the actual initial-state declaration. A fresh visit must have sources,
// not merely a waterfall label over the previous galaxy's empty obstacle list.
const initial=new Function('scenePreset','copy','DEFAULTS','matchMedia','START_CEILING','AutoPopulation','FramePacer',
  between(app,'const state={','\nconst overlay=')+';return state;')(
  scenePreset,copy,DEFAULTS,()=>({matches:false}),2_000_000,AutoPopulation,FramePacer);
ok(initial.settings.demo===0,'A fresh visit starts the waterfall');
ok(initial.shapes.filter(o=>o.type===TYPE.SOURCE).length===4,'Fresh waterfall has all four shower heads');
ok(initial.shapes.some(o=>o.type===TYPE.DRAIN),'Fresh waterfall has a working particle drain');
ok(initial.requestedMode==='auto'&&initial.auto.enabled&&initial.auto.target===30,'Adaptive compute and 30 FPS remain the defaults');

// Existing waterfall saves retain their supported geometry/settings. Other old
// experiments contribute only their saved waterfall layout, never their physics.
for(const version of [1,2,3]){
  const original={format:'cascade-scene',version,shapes:scenePreset('rain'),settings:{demo:0,gravity:654}};
  ok(normalizeWaterfallScene(original,scenePreset())===original,'Version '+version+' waterfall is preserved');
}
const noDemo={format:'cascade-scene',version:2,shapes:[],settings:{gravity:654}};
ok(normalizeWaterfallScene(noDemo,scenePreset())===noDemo,'Missing legacy demo means waterfall');
const legacy={format:'cascade-scene',version:1,shapes:scenePreset('blank'),settings:{demo:2}};
ok(normalizeWaterfallScene(legacy,scenePreset())===legacy,'Version 1 follows its original waterfall-only format');
for(const demo of [1,2,3,4])for(const version of [2,3]){
  const fallback=scenePreset(),saved=scenePreset('pinball');
  const original={format:'cascade-scene',version,shapes:[],waterShapes:saved,settings:{demo,gravity:1,galaxyZoom:99,modeN:12}};
  const before=copy(original),converted=normalizeWaterfallScene(original,fallback);
  same(converted.settings,{demo:0},'Migration discards non-waterfall physics for demo '+demo);
  ok(converted.shapes===(version===3?saved:fallback),'Migration chooses stored water geometry only when its format supports it');
  same(original,before,'Migration does not mutate the saved file');
}
const withoutWater={format:'cascade-scene',version:3,shapes:[],settings:{demo:2}};
const fallback=scenePreset();
ok(normalizeWaterfallScene(withoutWater,fallback).shapes===fallback,'Old scene with no water layout receives the default cascade');
const emptyWater={...withoutWater,waterShapes:[]};
ok(normalizeWaterfallScene(emptyWater,fallback).shapes===emptyWater.waterShapes,'An intentionally empty saved water layout remains empty');
for(const data of [null,{},[],{format:'wrong',version:3,shapes:[]},{format:'cascade-scene',version:4,shapes:[]},{format:'cascade-scene',version:3,shapes:{}},
  ...[-1,5,1.5,'2',false].map(demo=>({format:'cascade-scene',version:3,shapes:[],settings:{demo}})),
  {...withoutWater,waterShapes:null},{...withoutWater,waterShapes:{}}]){
  throws(()=>normalizeWaterfallScene(data,fallback),'Malformed scene input is rejected');
}

// Exercise the real import transaction with a live-engine stand-in. A rejected
// import must not push undo history, touch state, refresh controls, or restart.
const importCode=between(app,'function validateScene(data){',"\n$('import-file').onchange=");
function importer(){
  const state={settings:copy(DEFAULTS),shapes:scenePreset('rain'),waterShapes:scenePreset('rain'),history:[],selected:2,
    commands:[{kind:'old'}],drag:{field:true},fieldPulse:{x:1},engine:{marker:'running'}};
  const calls={history:0,controls:0,initialize:0};
  const imported=new Function('state','normalizeWaterfallScene','scenePreset','MAX_SHAPES','copy','clamp','pushHistory','updateControls','initialize',
    importCode+';return importData;')(state,normalizeWaterfallScene,scenePreset,MAX_SHAPES,copy,clamp,
    ()=>{calls.history++;state.history.push(copy(state.shapes));},()=>calls.controls++,async()=>{calls.initialize++;});
  return {state,calls,imported};
}
const valid={format:'cascade-scene',version:3,shapes:scenePreset('blank'),settings:{demo:0,gravity:99999,fluid:true}};
const badShape={...valid.shapes[0],x1:NaN};
const badFiles=[
  {...valid,shapes:[badShape]},
  {...valid,shapes:Array.from({length:65},()=>valid.shapes[0])},
  {...valid,settings:{demo:8}},
  {...valid,version:9},
  {...valid,settings:{demo:2},waterShapes:[badShape]},
  {...valid,settings:{demo:4},waterShapes:{}},
  {...valid,shapes:[{...valid.shapes[0],type:99}]}
];
for(const invalid of badFiles){
  const test=importer(),before=copy(test.state);
  await rejects(()=>test.imported(invalid),'Invalid import rejects before the live transaction');
  same(test.state,before,'Rejected file leaves the complete live state unchanged');
  same(test.calls,{history:0,controls:0,initialize:0},'Rejected file causes no side effects');
}
for(const busy of ['changing','selecting','recovering','benchmarking']){
  const test=importer();test.state[busy]=true;const before=copy(test.state);
  await rejects(()=>test.imported(valid),'Import waits during '+busy);
  same(test.state,before,'Busy import does not disturb the current operation');
}
{
  const test=importer(),before=copy(valid);
  await test.imported(valid);
  same(test.state.shapes,valid.shapes,'Valid waterfall layout is restored');
  same(test.state.waterShapes,valid.shapes,'The stored waterfall layout follows the imported layout');
  ok(test.state.shapes!==valid.shapes&&test.state.waterShapes!==test.state.shapes,'Imported geometry has independent live and saved ownership');
  ok(test.state.settings.demo===0&&test.state.settings.gravity===1600&&test.state.settings.fluid,'Supported water settings are applied with bounds');
  same(test.calls,{history:1,controls:1,initialize:1},'A valid import commits and restarts exactly once');
  same(valid,before,'Import does not mutate the input file');
}
for(const demo of [1,2,3,4]){
  const test=importer(),gravity=test.state.settings.gravity;
  await test.imported({format:'cascade-scene',version:3,settings:{demo,gravity:1},shapes:[],waterShapes:scenePreset('pinball')});
  ok(test.state.settings.demo===0&&test.state.settings.gravity===gravity,'Old demo '+demo+' cannot restore its scene or overwrite waterfall physics');
  same(test.state.shapes,scenePreset('pinball'),'Old demo migration recovers its saved water layout');
}

// The retained compatibility API must be harmless even during backend changes.
const messages=[];
const selectDemo=new Function('window','state',between(app,'async function selectDemo(demo){','\nfunction updateExperimentUI(){')+';return selectDemo;')(
  {parent:{postMessage:m=>messages.push(m)}},initial);
const unchanged=copy(initial);
for(const demo of [0,1,2,3,4,-1,NaN,'2',undefined]){
  await selectDemo(demo);
  same(messages.at(-1),{type:'magic-scene',demo:0},'Legacy scene request acknowledges only waterfall');
  same(copy(initial),unchanged,'Legacy scene request cannot reinitialize or change the live state');
}

// Minimal node behavior shared by the host-side DOM integration tests.
class NodeDouble{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.parentElement=null;this.dataset={};this.style={};this.attributes={};this.textContent='';this.listeners={};this.isConnected=true;const classes=new Set();this.classList={contains:c=>classes.has(c),toggle:(c,on)=>{if(on===undefined)on=!classes.has(c);if(on)classes.add(c);else classes.delete(c);return on;},add:c=>classes.add(c),remove:c=>classes.delete(c)};}
  append(...nodes){for(let node of nodes){if(typeof node==='string'){const text=new NodeDouble('#text');text.textContent=node;node=text;}if(node.parentElement?.children)node.parentElement.children=node.parentElement.children.filter(n=>n!==node);node.parentElement=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...nodes);}
  insertBefore(node,before){if(node.parentElement?.children)node.parentElement.children=node.parentElement.children.filter(n=>n!==node);const index=before?this.children.indexOf(before):this.children.length;assert.ok(index>=0,'DOM insertion reference exists');node.parentElement=this;this.children.splice(index,0,node);}
  get firstChild(){return this.children[0]||null;}
  get lastChild(){return this.children.at(-1)||null;}
  get nextSibling(){const nodes=this.parentElement?.children||[];return nodes[nodes.indexOf(this)+1]||null;}
  set innerHTML(value){this.html=value;this.replaceChildren();for(const tag of value.matchAll(/<(span|small)\b[^>]*>/g))this.append(new NodeDouble(tag[1]));}
  get innerHTML(){return this.html||'';}
  setAttribute(name,value){this.attributes[name]=String(value);}
  getAttribute(name){return this.attributes[name]??null;}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  querySelectorAll(selector){return selector==='tbody tr'?this.children.filter(node=>node.tagName==='TBODY').flatMap(body=>body.children):[];}
  getBoundingClientRect(){return {left:0,right:100};}
}
class ObserverDouble{observe(){}disconnect(){}}

// Real responsive accessibility installer, with the removed scene nav absent.
{
  const column=new NodeDouble(),metrics=new NodeDouble(),instruments=new NodeDouble(),viewport=new NodeDouble(),presets=new NodeDouble();
  column.append(metrics,instruments,viewport,presets);
  const media={matches:true,addEventListener(type,fn){this.change=fn;}};
  const view={matchMedia:()=>media,MutationObserver:ObserverDouble};view.parent=view;
  const doc={defaultView:view,body:new NodeDouble('body'),activeElement:null,addEventListener(){},querySelector:selector=>({'.main-column':column,'.live-metrics-v3':metrics,'.instrument-strip':instruments,'.viewport-card':viewport}[selector]||null),querySelectorAll:()=>[]};
  doc.activeElement=doc.body;
  installPlayerAccessibility(doc);
  same(column.children,[viewport,metrics,instruments,presets],'Mobile canvas/readout order works without a demo selector');
  media.matches=false;media.change();
  same(column.children,[metrics,viewport,instruments,presets],'Desktop keeps the canvas directly beneath the readouts without losing other controls');
  media.matches=true;media.change();
  same(column.children,[viewport,metrics,instruments,presets],'Repeated resizing keeps the same nodes and order');
}

// Execute the real parent scripts. IDs come from the actual HTML, so a missing
// comparison/toy node, dangling shuffle binding or removed API fails startup.
{
  const html=read('index.html'),nodes=new Map();
  for(const [,id]of html.matchAll(/\bid="([^"]+)"/g)){const node=new NodeDouble();node.id=id;node.parentElement=new NodeDouble();nodes.set(id,node);}
  const sent=[],handlers={};
  const frame=nodes.get('lab-frame');assert.ok(frame,'Main page has its player');frame.contentWindow={postMessage:message=>sent.push(message)};
  const doc={hidden:false,body:new NodeDouble('body'),getElementById:id=>nodes.get(id)||null,createElement:tag=>new NodeDouble(tag),createTextNode:text=>Object.assign(new NodeDouble('#text'),{textContent:text}),querySelector:selector=>selector==='.algorithm-explanation .invariant'?new NodeDouble():null,querySelectorAll:()=>[],addEventListener(){}};
  const win={addEventListener:(type,fn)=>(handlers[type]??=[]).push(fn)};
  const sandbox={window:win,document:doc,location:{hash:''},navigator:{},Blob,URL:{createObjectURL:()=> 'blob:test-source',revokeObjectURL(){}},MutationObserver:ObserverDouble,setTimeout:()=>1,clearTimeout(){}};
  vm.createContext(sandbox);
  const cppScript=html.indexOf('assets/cpp-guide.js'),siteScript=html.indexOf('assets/site.js');
  ok(cppScript>=0&&siteScript>cppScript,'The actual page loads the C++ guide before the parent renderer');
  for(const file of ['assets/algorithms.js','assets/sources.js','assets/magic-container.js','assets/anatomy.js','assets/cpp-guide.js','assets/site.js'])vm.runInContext(read(file),sandbox,{filename:file,timeout:5000});
  ok(typeof win.magicSite?.selectDemo==='function','Parent startup reaches its final compatible API export');
  ok(nodes.get('language-list').children.length===20,'The complete 20-language Rosetta Stone initializes');
  ok(nodes.get('core-code').textContent.length>20&&nodes.get('source-code').textContent.includes('MagicContainer'),'Core algorithms and C++ source still render');
  ok(sent.some(m=>m.type==='magic-handshake'),'The parent requests current player readiness');
  for(const handler of handlers.message||[])handler({source:frame.contentWindow,data:{type:'magic-ready',demo:0}});
  ok(win.magicSite.ready,'Waterfall ready handshake reaches the parent');
  for(const demo of [1,2,3,4])win.magicSite.selectDemo(demo);
  ok(sent.every(m=>m.type!=='magic-demo'||m.demo===0),'Parent compatibility API never requests another demo');
  ok(!nodes.has('shuffle-demo'),'The obsolete shuffle control is absent');

  // Exercise the rendered comparison, not only the source data. A missing row,
  // stale selector detail or partial list must fail even if startup succeeds.
  const guide=win.MAGIC_CPP_GUIDE,selector=nodes.get('cpp-select');
  const standards=['std::vector','std::deque','std::list','std::forward_list','std::map','std::set','std::unordered_map','std::unordered_set','std::flat_map','std::hive'];
  same(selector.children.map(option=>option.value),standards,'All ten standard C++ contracts are selectable');
  const comparisonRows=()=>nodes.get('cpp-table').querySelectorAll('tbody tr');
  same(comparisonRows().map(row=>row.children[0].textContent),['Magic Container',...standards],'The comparison contains Magic Container plus all ten standard rows');
  for(const [index,row]of Array.from(guide.rows).entries()){
    selector.value=row.container;selector.onchange();
    same(nodes.get('cpp-selected-name').textContent,row.container,'Selecting '+row.container+' updates its heading');
    same(nodes.get('cpp-contract-text').textContent,row.contract,'Selecting '+row.container+' shows its actual standard contract');
    same(nodes.get('cpp-magic-use').textContent,row.magicUse,'Selecting '+row.container+' shows its specific Magic Container tradeoff');
    same(comparisonRows().map(tr=>tr.classList.contains('selected-container')),comparisonRows().map((_,i)=>i===index+1),'Only the selected standard row is highlighted');
  }
  const lists=[['cpp-strengths','strengths',4],['cpp-weaknesses','weaknesses',5],['cpp-use-cases','useCases',4]];
  for(const [id,field,count]of lists){
    const entries=nodes.get(id).children;
    same(entries.length,count,'The full '+field+' list renders');
    same(entries.map(entry=>entry.children.map(child=>child.textContent)),Array.from(guide[field],item=>[item.title,item.text]),'Every '+field+' heading and explanation is present');
  }
  const compositions=nodes.get('cpp-compositions').children;
  same(compositions.length,7,'All seven structures built on Magic Container render');
  same(compositions.map(article=>article.children.map(child=>child.textContent)),Array.from(guide.compositions,item=>[item.name,item.design,[item.costs,item.benefit,item.cost].filter(Boolean).join(' ')]),'Every composition includes its design, costs, benefit and limitation');
  same(nodes.get('cpp-replacement-title').textContent,guide.replacement.title,'The replacement-contract heading renders');
  same(nodes.get('cpp-replacement-text').textContent,guide.replacement.text,'The replacement-contract explanation renders');
  ok(nodes.get('cpp-notation').textContent.includes(guide.qualification),'The table explains that compact-ID access and arbitrary-key lookup are different operations');
  same(nodes.get('cpp-references').children.filter(node=>node.tagName==='A').map(link=>[link.textContent,link.href]),Array.from(guide.references,source=>[source.label,source.url]),'All primary C++ source links render with their labels');
  win.magicSite.renderCppGuide();
  same(selector.children.length,10,'Rerendering does not duplicate standard selector options');
  same(comparisonRows().length,11,'Rerendering does not duplicate comparison rows');

  // The toy loads the real MagicContainer port. Follow the same ID as its value
  // moves, then follow the erased ID through its free state and subsequent reuse.
  const click=id=>{for(const handler of nodes.get(id).listeners.click||[])handler();};
  const follow=id=>{const handle=nodes.get('anatomy-handle');handle.value=String(id);for(const handler of handle.listeners.change||[])handler();};
  const resolution=()=>nodes.get('anatomy-resolution').textContent;
  const tracedPositions=()=>nodes.get('array-visualization').children.map(row=>row.children[1].children.filter(cell=>(cell.className||'').split(/\s+/).includes('traced')).map(cell=>Number(cell.children[0].textContent)));
  same(resolution(),'ID 4 → position 4 → E','The toy initially follows E through ID 4');
  same(tracedPositions(),[[4],[4],[4]],'The selected ID is highlighted in both maps and the payload row');
  click('anatomy-erase');
  same(resolution(),'ID 4 → position 1 → E','Erasing B relocates E while retaining its selected identity');
  same(tracedPositions(),[[4],[1],[1]],'The ID highlight follows E to its repaired dense position');
  same(nodes.get('anatomy-count').textContent,'4 LIVE / 8 SLOTS','Erase reduces the live prefix');
  follow(1);
  same(resolution(),'ID 1 is free. It has no live value.','The erased integer ID resolves as free');
  ok(nodes.get('anatomy-resolution').classList.contains('free'),'The free-ID state is visibly distinguished');
  click('anatomy-insert');
  same(resolution(),'ID 1 → position 4 → F','Insertion reuses the erased ID for the new value');
  ok(!nodes.get('anatomy-resolution').classList.contains('free'),'Reused IDs return to the live state');
  ok(nodes.get('anatomy-log').textContent.includes('old integer reference'),'The toy explains the stale-integer-ID aliasing on reuse');
  same(nodes.get('invariant-status').textContent,'✓ sparse[ids[d]] = d for all 8 positions','The actual port verifies its inverse permutation after mutation');
  click('anatomy-reset');
  same(resolution(),'ID 4 → position 4 → E','Reset restores the initial value and selected identity');
  same(nodes.get('anatomy-handle').value,'4','Reset also restores the ID selector');
  same(nodes.get('anatomy-count').textContent,'5 LIVE / 8 SLOTS','Reset restores the five-value pool');
  same(tracedPositions(),[[4],[4],[4]],'Reset restores the identity highlights');
}

for(const path of ['index.html','lab/index.html']){
  const html=read(path).split('<script')[0];
  ok(!/data-demo="[1-9]/.test(html),'No alternate scene selection in '+path);
}
const legacyHTML=read('serial-reference.html');
ok(/http-equiv=["']refresh["']/i.test(legacyHTML)&&/index\.html#playground/.test(legacyHTML),'Legacy player URL forwards to the waterfall');
ok(!/<canvas\b/i.test(legacyHTML),'Legacy URL no longer contains its independent swarm/collision player');

console.log(JSON.stringify({ok:true,checks,scope:'Waterfall-only default, scene migration, transactional imports, compatibility APIs, responsive DOM order, complete parent-script initialization, C++ contracts and compositions, interactive identity relocation/reuse/reset, and legacy-route redirect. Host-side integration tests; no browser rendering or GPU performance claim.'},null,2));
