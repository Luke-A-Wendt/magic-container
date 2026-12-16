import assert from 'node:assert/strict';
import {DISK_CATALOG} from '../src/plate-catalog.js';
import {getPlateModel,getDiskRadial,plateField,samplePlateRadial,chebyshevRadial,normalizePlateSettings} from '../src/plate-modes.js';
import {DEFAULTS,ExperimentRuntime,plateInside} from '../src/common.js';
import {CPUPool} from '../src/cpu-pool.js';
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};let maxLookupValueError=0,maxLookupDerivativeError=0,maxGradientError=0;
ok(Object.keys(DISK_CATALOG).length===162,'162 disk eigenmodes');
for(const [key,item] of Object.entries(DISK_CATALOG)){
 const [bc,ns,ms]=key.split('/'),n=Number(ns),m=Number(ms),tab=getDiskRadial(bc,n,m).data;
 const a=[0,0],b=[0,0];
 for(let j=0;j<1501;j++){
  const rr=(j+.371)/1502;samplePlateRadial(tab,rr,a);chebyshevRadial(item.c,rr,b);
  maxLookupValueError=Math.max(maxLookupValueError,Math.abs(a[0]-b[0]));maxLookupDerivativeError=Math.max(maxLookupDerivativeError,Math.abs(a[1]-b[1]));
  ok(Number.isFinite(a[0])&&Number.isFinite(a[1]),'Finite interpolated disk mode');
 }
 if(bc!=='free')ok(tab[4096]===0,'Supported disk displacement zero at rim');
 if(bc==='clamped')ok(tab[4097]===0,'Clamped disk slope zero at rim');
 if(n>0)ok(tab[0]===0,'Regular value at center');
 if(n!==1)ok(tab[1]===0,'Regular gradient at center');
 const s={plateShape:1,plateBoundary:bc,modeN:n,modeM:m,plateRotation:19};
 const c=plateField(.5,.5,s);ok(c.every(Number.isFinite),'No polar singularity at center');
 for(let j=1;j<12;j++){
  const theta=j*.435,r=.03+j*.07,x=.5+.5*r*Math.cos(theta),y=.5+.5*r*Math.sin(theta),h=1e-6;
  const f=plateField(x,y,s),gx=(plateField(x+h,y,s)[0]-plateField(x-h,y,s)[0])/(2*h),gy=(plateField(x,y+h,s)[0]-plateField(x,y-h,s)[0])/(2*h);
  maxGradientError=Math.max(maxGradientError,Math.abs(f[1]-gx),Math.abs(f[2]-gy));
 }
 if(n>0)for(let j=0;j<n;j++){
  const angle=19*Math.PI/180+(j+.5)*Math.PI/n;
  ok(Math.abs(plateField(.5+.31*Math.cos(angle),.5+.31*Math.sin(angle),s)[0])<1e-12,'Exact nodal diameter');
 }
}
ok(maxLookupValueError<1e-7,'Float32 radial table value tolerance 1e-7');
ok(maxLookupDerivativeError<2e-4,'Float32 radial table derivative tolerance 2e-4');
ok(maxGradientError<1e-4,'Analytic field gradient matches numerical derivative');
for(const plateShape of [0,4])for(let n=1;n<=12;n++)for(let m=1;m<=12;m++){
 const s={...DEFAULTS,plateShape,modeN:n,modeM:m,plateMix:-45},p=getPlateModel(s),lo=(1-p.aspect)/2,hi=1-lo;
 for(let j=0;j<=8;j++)for(const [x,y]of[[0,lo+p.aspect*j/8],[1,lo+p.aspect*j/8],[j/8,lo],[j/8,hi]])ok(Math.abs(plateField(x,y,p)[0])<2e-14,'Simply supported rectangle displacement at every edge');
 ok(Math.abs(p.omega-Math.PI**2*(n*n+(m/p.aspect)**2))<1e-10,'Actual aspect-ratio eigenfrequency');
 if(plateShape===4)ok(p.mixA===1&&p.mixB===0,'No nondegenerate rectangular mixing');
 if(n===m)ok(p.mixA===1&&p.mixB===0,'Equal modes do not cancel');
 const qx=.271,qy=.452,a=n*Math.PI,b=m*Math.PI,yy=(qy-.5)/p.aspect+.5;
 const ref=p.mixA*Math.sin(a*qx)*Math.sin(b*yy)+p.mixB*Math.sin(b*qx)*Math.sin(a*yy);
 ok(Math.abs(plateField(qx,qy,p)[0]-ref)<1e-13,'Exact rectangle sine solution');
}
const settings={...DEFAULTS,demo:1,fill:1,edgeFall:false,vibration:0,grainJitter:0,autoPour:false,paint:{enabled:false},eraser:{enabled:false}};
for(const plateShape of [0,1,4]){
 const p=new CPUPool(257,{...settings,plateShape},[]);p.state[0]=1200;p.state[1]=900;
 p.step({...settings,plateShape},[]);ok(p.n===257,'Retaining particles keeps population');
 for(let i=0;i<p.n;i++)ok(plateInside(p.state[4*i],p.state[4*i+1],plateShape),'Reflection uses actual shape');
 p.state[0]=1200;p.state[1]=900;p.step({...settings,plateShape,edgeFall:true},[]);ok(p.n===256,'Same shape with grain loss deletes outside particle');
}
for(const shape of [2,3])ok(normalizePlateSettings({...settings,plateShape:shape}).plateShape===0,'Unsupported old shapes migrate');
ok(getPlateModel({...settings,edgeFall:true}).key===getPlateModel({...settings,edgeFall:false}).key,'Grain retention does not change elastic boundary');
console.log(JSON.stringify({ok:true,checks,catalogModes:162,maxLookupValueError,maxLookupDerivativeError,maxGradientError,note:'Physical eigenmode residuals/published-root comparisons are independently checked by tools/generate_plate_modes.py.'},null,2));
