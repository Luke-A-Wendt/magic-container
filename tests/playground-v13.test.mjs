import assert from 'node:assert/strict';
import {DEFAULTS,W,H,scenePreset,TYPE,wrapAxis,minimumImage,ExperimentRuntime,evolveExperiment,seedBrush,experimentAlive} from '../lab/src/common.js';
import {CPUPool} from '../lab/src/cpu-pool.js';
import {SlotPool} from '../lab/src/slot-pool.js';
import {AutoPopulation,FramePacer} from '../lab/src/auto-population.js';
let checks=0;const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
for(const period of [45,900,1600,320000])for(const x of [-1e6,-period,-1,0,period-1,period,1e6]){
 const w=wrapAxis(x,period/2,period);ok(w>=0&&w<period,'Half-open wrapped coordinate');ok(Math.abs(minimumImage(x,period))<=period/2,'Nearest-image distance bounded');
}
ok(scenePreset().filter(x=>x.type===TYPE.SOURCE).length===4,'Four waterfall shower heads');
for(const Pool of [CPUPool,SlotPool])for(const demo of [0,1,2]){
 const s={...DEFAULTS,demo,fill:0,flow:0,gravity:0,galaxyGravity:0,edgeFall:false,topUp:false,liveLimit:128,
  paint:{x:800,y:450,r:12,kick:500,enabled:true},spawnCount:67};
 const pool=new Pool(128,s,[]);
 let r=pool.step(s,[]);ok(r.active===67&&r.born===67,'Fountain creates real particles without scene emitters');
 ok(pool.check(),'Birth inverse/slot invariant');
 r=pool.step({...s,spawnCount:0,paint:{enabled:false},eraser:{x:800,y:450,r:300,enabled:true},mouse:{x:800,y:450,range:500,force:12000}},[]);
 ok(r.active===0&&r.dead===67,'Vacuum absorbs and does not refill');ok(pool.check(),'Vacuum map invariant');
 r=pool.step({...s,spawnCount:37},[]);ok(r.active===37&&r.born===37,'Fountain reuses deleted slots');
}
for(const zoom of [.05,.65,1,3,20]){
 const s={...DEFAULTS,demo:2,galaxyZoom:zoom,galaxyGravity:0,dt:1/30,substeps:2,holes:[],cullRadius:1,
  mouse:{x:0,y:0,force:0,range:1},eraser:{enabled:false}};
 const prepared=new ExperimentRuntime(s).prepare(s,true),wx=W/zoom,wy=H/zoom;
 for(const [x,y,vx,vy] of [[800+wx/2-1,450,900,0],[800-wx/2+1,450,-900,0],[800,450+wy/2-1,0,900],[800,450-wy/2+1,0,-900],[1e6,-1e6,300,-700]]){
  const p=new Float64Array([x,y,vx,vy]);ok(evolveExperiment(p,0,prepared,0),'Periodic star survives crossing/culling');
  const expectedX=wrapAxis(x+vx*s.dt,800,wx),expectedY=wrapAxis(y+vy*s.dt,450,wy);
  ok(Math.abs(p[0]-expectedX)<1e-7&&Math.abs(p[1]-expectedY)<1e-7,'Exact overshoot preserved through wrap');
  ok(p[0]>=800-wx/2&&p[0]<800+wx/2&&p[1]>=450-wy/2&&p[1]<450+wy/2,'All live star centers in viewport domain');
 }
}
for(const sign of [-1,1]){
 const s={...DEFAULTS,demo:2,galaxyGravity:0,galaxyZoom:1,dt:1/30,substeps:2,holes:[],mouse:{x:850,y:450,force:sign*12000,range:200}};
 const p=new Float64Array([800,450,0,0]);evolveExperiment(p,1,new ExperimentRuntime(s).prepare(s,true),0);
 ok(p[2]*sign>0,'Galaxy cursor force is active and sign-correct');
}
for(const galaxyWrap of [false,true]){
 const s={...DEFAULTS,demo:2,galaxyWrap,galaxyZoom:1,galaxyMassRatio:2,
  cores:[0,450,10,20,1800,450,30,40],paint:{x:150,y:450,r:0,kick:0,enabled:true}};
 const p=new Float64Array(4);seedBrush(1,1,s,p);
 const dx=galaxyWrap?-50:150,gm=9000000*s.galaxyGravity*(galaxyWrap?2:1),rr=dx*dx+s.galaxySoftening**2;
 const expectedVY=(galaxyWrap?40:20)+dx*Math.sqrt(gm/(rr*Math.sqrt(rr)));
 ok(p[2]===(galaxyWrap?30:10)&&Math.abs(p[3]-expectedVY)<1e-12,'Orbiting paint uses the nearest core in the active boundary model');
 if(galaxyWrap){const shifted={...s,cores:[3200,2250,10,20,5000,-1350,30,40]},q=new Float64Array(4);seedBrush(1,1,shifted,q);ok(q.every((x,i)=>x===p[i]),'Whole-period core translations do not change painted orbits');}
}
for(const target of [15,30,60]){
 const controller=new AutoPopulation();let count=50000;const decisions=[];
 for(let epoch=0;epoch<1500;epoch++){const d=controller.observe({intervalMs:1000/target,workMs:2,count,min:1000,max:2000000,target});if(d){count=d.count;decisions.push(count);}}
 ok(count===2000000,'Auto reaches 2M from 50K under synthetic sustained headroom');
 ok(decisions.some(x=>x>50000),'No 50K algorithm ceiling');
 const pacer=new FramePacer();let n=0;for(let i=0;i<600;i++)if(pacer.ready(i*1000/60,target))n++;
 ok(Math.abs(n-target*10)<=1,'15/30/60 FPS scheduling');
}
console.log(JSON.stringify({ok:true,checks,scope:'Periodic boundaries, fountain/vacuum lifecycles, galaxy field forces, four emitters, synthetic Auto headroom beyond 50K, 15 FPS pacing. Not a device-speed measurement.'},null,2));
