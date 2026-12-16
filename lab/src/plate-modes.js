import {DISK_CATALOG} from './plate-catalog.js';
// Kirchhoff–Love modes, NOT the membrane wave equation. Geometry/support are
// explicit. See docs/PLATE_MODES.md for assumptions, derivation and error bounds.
export const RADIAL_INTERVALS=1024;
export const PLATE_SUPPORTS=['supported','clamped','free'];
const radialCache=new Map(),modelCache=new Map();
function finitePlateNumber(x,fallback){return Number.isFinite(Number(x))?Number(x):fallback;}
export function normalizePlateSettings(s){
  s.plateShape=[0,1,4].includes(Number(s.plateShape))?Number(s.plateShape):0;
  s.plateBoundary=s.plateShape===1&&PLATE_SUPPORTS.includes(s.plateBoundary)?s.plateBoundary:'supported';
  s.modeN=Math.max(s.plateShape===1?0:1,Math.min(s.plateShape===1?8:12,Math.round(finitePlateNumber(s.modeN,3))));
  s.modeM=Math.max(1,Math.min(s.plateShape===1?6:12,Math.round(finitePlateNumber(s.modeM,5))));
  s.plateMix=Math.max(-90,Math.min(90,finitePlateNumber(s.plateMix,-45)));
  s.plateRotation=Math.max(0,Math.min(360,finitePlateNumber(s.plateRotation,0)));
  return s;
}
export function chebyshevRadial(c,r,out=[0,0]){
  const z=2*r-1;let b1=0,b2=0,d1=0,d2=0;
  for(let j=c.length-1;j>=1;j--){const b=2*z*b1-b2+c[j],d=2*b1+2*z*d1-d2;b2=b1;b1=b;d2=d1;d1=d;}
  out[0]=z*b1-b2+c[0];out[1]=2*(b1+z*d1-d2);return out;
}
export function getDiskRadial(boundary,n,m){
  const key=`${boundary}/${n}/${m}`;if(radialCache.has(key))return radialCache.get(key);
  const catalog=DISK_CATALOG[key];if(!catalog)throw new RangeError('Unsupported plate mode: '+key);
  const data=new Float32Array((RADIAL_INTERVALS+1)*4),scratch=[0,0];
  for(let i=0;i<=RADIAL_INTERVALS;i++){
    chebyshevRadial(catalog.c,i/RADIAL_INTERVALS,scratch);
    data[4*i]=scratch[0];data[4*i+1]=scratch[1];
  }
  // Enforce known regularity/essential boundaries exactly in the lookup table.
  if(n>0)data[0]=0;if(n!==1)data[1]=0;
  if(boundary!=='free')data[RADIAL_INTERVALS*4]=0;
  if(boundary==='clamped')data[RADIAL_INTERVALS*4+1]=0;
  const result={key,data,catalog};radialCache.set(key,result);
  if(radialCache.size>12)radialCache.delete(radialCache.keys().next().value);
  return result;
}
export function getPlateModel(settings){
  const s=normalizePlateSettings({...settings}),key=[s.plateShape,s.plateBoundary,s.modeN,s.modeM,s.plateMix,s.plateRotation].join('/');
  if(modelCache.has(key))return modelCache.get(key);
  const mixed=s.plateShape===0&&s.modeN!==s.modeM,angle=s.plateMix*Math.PI/180;
  const p={key,shape:s.plateShape,boundary:s.plateBoundary,n:s.modeN,m:s.modeM,aspect:s.plateShape===4?.6:1,
    mixA:mixed?Math.cos(angle):1,mixB:mixed?Math.sin(angle):0,rotation:s.plateRotation*Math.PI/180,
    radial:s.plateShape===1?getDiskRadial(s.plateBoundary,s.modeN,s.modeM):null};
  p.uniform=new Float32Array([p.shape===1?Math.cos(p.rotation):p.mixA,p.shape===1?Math.sin(p.rotation):p.mixB,p.rotation,p.aspect]);
  p.omega=p.radial?p.radial.catalog.lambda**2:Math.PI**2*(p.n**2+(p.m/p.aspect)**2);
  modelCache.set(key,p);if(modelCache.size>24)modelCache.delete(modelCache.keys().next().value);return p;
}
export function samplePlateRadial(data,r,out=[0,0]){
  const z=Math.max(0,Math.min(1,r))*RADIAL_INTERVALS,i=Math.min(RADIAL_INTERVALS-1,Math.floor(z)),t=z-i,t2=t*t,t3=t2*t;
  const a=data[4*i],ad=data[4*i+1],b=data[4*i+4],bd=data[4*i+5],h=1/RADIAL_INTERVALS;
  out[0]=(2*t3-3*t2+1)*a+(t3-2*t2+t)*h*ad+(-2*t3+3*t2)*b+(t3-t2)*h*bd;
  out[1]=6*t*(t-1)*(a-b)/h+(3*t2-4*t+1)*ad+(3*t2-2*t)*bd;return out;
}
export function plateField(x,y,settings,out=new Float64Array(3)){
  const p=settings._plate|| (settings.uniform?settings:getPlateModel(settings));
  if(p.shape===1){
    const dx=2*x-1,dy=2*y-1,r=Math.hypot(dx,dy);
    // The field has no physical definition beyond the support. Loss/retention
    // is handled separately; avoid extrapolating a plate mode through space.
    if(r>1){out.fill(0);return out;}
    samplePlateRadial(p.radial.data,r,out);const f=out[0],fr=out[1];
    if(r<1e-7){out[0]=p.n===0?f:0;out[1]=p.n===1?2*fr*Math.cos(p.rotation):0;out[2]=p.n===1?2*fr*Math.sin(p.rotation):0;return out;}
    const a=p.n*(Math.atan2(dy,dx)-p.rotation),c=Math.cos(a),ss=Math.sin(a),t=-p.n*f*ss/r;
    out[0]=f*c;out[1]=2*(fr*c*dx-t*dy)/r;out[2]=2*(fr*c*dy+t*dx)/r;return out;
  }
  const yy=(y-.5)/p.aspect+.5;
  if(x<0||x>1||yy<0||yy>1){out.fill(0);return out;}
  const a=p.n*Math.PI,b=p.m*Math.PI,sa=Math.sin(a*x),sb=Math.sin(b*yy),ca=Math.cos(a*x),cb=Math.cos(b*yy);
  out[0]=p.mixA*sa*sb;out[1]=p.mixA*a*ca*sb;out[2]=p.mixA*b*sa*cb/p.aspect;
  if(p.mixB!==0){out[0]+=p.mixB*Math.sin(b*x)*Math.sin(a*yy);out[1]+=p.mixB*b*Math.cos(b*x)*Math.sin(a*yy);out[2]+=p.mixB*a*Math.sin(b*x)*Math.cos(a*yy)/p.aspect;}
  return out;
}
export function plateInfo(s){
  const p=getPlateModel(s),label=p.shape===1?'Circular disk':p.shape===4?'Rectangle · 5:3':'Square';
  const support={supported:'Simply supported',clamped:'Clamped rim',free:'Free rim'}[p.boundary];
  const bc=p.boundary==='clamped'?'w = 0, ∂w/∂n = 0':p.boundary==='free'?'Mᵣ = 0, Vᵣ = 0':'w = 0, Mₙ = 0';
  const eq=p.shape===1?'w(r,θ) = [A Jₙ(λr/R) + B Iₙ(λr/R)] cos[n(θ − α)]':p.shape===4?'w(x,y) = sin(nπx/a) sin(mπy/b), b/a = 0.6':'w(x,y) = cos(β) sin(nπx/a) sin(mπy/a) + sin(β) sin(mπx/a) sin(nπy/a)';
  return {label,support,bc,equation:p.shape===0&&p.n===p.m?'w(x,y) = sin(nπx/a) sin(nπy/a) · single mode (n = m)':eq,
    summary:`${label} · ${support} · ${bc}`,frequency:`Ω = ${p.omega.toFixed(5)}${p.radial?' · λ = '+p.radial.catalog.lambda.toFixed(6):''}`,
    detail:'Uniform isotropic thin plate; Kirchhoff–Love eigenmodes. '+(p.shape===1?'ν = 0.30; n = nodal diameters, m = positive radial eigenvalue index. Zero-frequency rigid modes are omitted.':'All edges simply supported. '+(p.shape===0?'Mixing only combines the equal-frequency (n,m)/(m,n) pair.':'Different aspect ratios change both the mode and frequency; unequal-frequency modes are not mixed.'))+' Grain motion is still a nodal-seeking approximation, not a contact solver.'};
}
