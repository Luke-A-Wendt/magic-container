import {getPlateModel,plateField,normalizePlateSettings} from './plate-modes.js';
// CASCADE — shared scene and reference math. No third-party runtime dependencies.
export const W = 1600, H = 900, INVALID = 0xffffffff, MAX_SHAPES = 64;
export const TYPE = {WALL:0, SOURCE:1, DRAIN:2, CIRCLE:3, ROTOR:4, BLACKHOLE:5};
export const DEFAULTS = {
  plateShape:0, plateBoundary:"supported", plateMix:-45, plateRotation:0, edgeFall:true, autoPour:true, pourRate:30000, brushRadius:36, blobCount:10000,
  galaxyWrap:true, fieldStrength:12000, fieldRadius:180, fieldRate:60000, fieldKick:500, cullRadius:0, blackHoleRadius:24, blackHoleMass:1, autoReplenish:true,
  paint:{x:800,y:450,r:36,enabled:false,kick:0}, eraser:{x:800,y:450,r:36,enabled:false},
  spawnCount:0, cpuWorkers:1, storagePolicy:"packed", topUp:null,
  demo:0, modeN:3, modeM:5, vibration:1, grainJitter:16, experimentRate:1,
  galaxyMassRatio:1, galaxyGravity:1, galaxySoftening:42, galaxyRadius:190,
  encounterSpeed:0.9, encounterImpact:0.38, galaxySpin:1, galaxyZoom:0.65,
  gravity:680, drag:0.18, bounce:0.24, radius:1.25, pressure:450,
  viscosity:0.6, wind:0, turnover:0, flow:0.65, substeps:2,
  fluid:false, gridW:256, gridH:144, seed:12345, speed:85,
  drawLimit:500000, pointSize:1.4, opacity:0.56, renderMode:'splats',
  dt:1/60, fill:0.72, mouse:{x:800,y:450,force:0,range:150}
};
export function hash32(x) {
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
export function random32(x) { return hash32(x >>> 0) / 4294967296; }
export function clamp(x,a,b) { return Math.min(b,Math.max(a,x)); }
export function shape(type,x1,y1,x2,y2,r=8,speed=0,phase=0) {
  return {type,x1,y1,x2,y2,r,speed,phase};
}
export function scenePreset(name='cascade') {
  const T=TYPE;
  if(name==='rain') return [
    shape(T.SOURCE,140,35,1460,35,7),
    shape(T.CIRCLE,460,420,0,0,105),shape(T.CIRCLE,1120,520,0,0,145),
    shape(T.ROTOR,800,265,150,0,10,1.2),
    shape(T.DRAIN,40,858,1560,858,15)
  ];
  if(name==='pinball') return [
    shape(T.SOURCE,600,35,1000,35,7),
    ...[0,1,2].flatMap(row=>[0,1,2,3,4].map(col=>shape(T.CIRCLE,310+col*235+(row%2)*60,250+row*210,0,0,38))),
    shape(T.DRAIN,20,865,1580,865,14)
  ];
  if(name==='blank') return [shape(T.SOURCE,680,55,920,55,8),shape(T.DRAIN,20,865,1580,865,14)];
  return [
    shape(T.SOURCE,190,65,430,45,8),
    shape(T.SOURCE,545,38,900,38,8),
    shape(T.SOURCE,1000,45,1390,105,8),
    shape(T.SOURCE,860,145,1110,215,8),
    shape(T.WALL,345,245,780,333,10),
    shape(T.WALL,1045,390,800,447,10),
    shape(T.CIRCLE,1170,626,0,0,87),
    shape(T.ROTOR,650,550,125,0,11,0.65),
    shape(T.WALL,260,686,670,768,10),
    shape(T.WALL,1420,760,1120,798,10),
    shape(T.DRAIN,60,870,1540,870,14)
  ];
}
export function sortedShapes(shapes) {
  return shapes.filter(s=>s.type===TYPE.SOURCE).concat(shapes.filter(s=>s.type!==TYPE.SOURCE)).slice(0,MAX_SHAPES);
}
export function endpoints(o,time) {
  if(o.type!==TYPE.ROTOR) return [o.x1,o.y1,o.x2,o.y2];
  const a=o.phase+time*o.speed, dx=Math.cos(a)*o.x2,dy=Math.sin(a)*o.x2;
  return [o.x1-dx,o.y1-dy,o.x1+dx,o.y1+dy];
}
export function preparedShapes(shapes,time) {
  return sortedShapes(shapes).map(o=>({...o, ends:endpoints(o,time)}));
}
export function seedParticle(id,gen,settings,emitters,initial,out) {
  if(settings.paint?.enabled){seedBrush(id,gen,settings,out);return;}
  if(settings.demo){seedExperiment(id,gen,settings,out);return;}
  const q = (id + Math.imul(gen,977) + settings.seed) >>> 0;
  const e=emitters[hash32(q)%emitters.length];
  const t=random32(q+17), age=initial ? random32(q+37)*0.93 : 0;
  out[0]=e.x1+(e.x2-e.x1)*t+(random32(q+57)-0.5)*(initial?130:3);
  out[1]=e.y1+(e.y2-e.y1)*t+age*H*0.8;
  out[2]=(random32(q+79)-0.5)*85;
  out[3]=settings.speed+Math.sqrt(Math.max(0,2*settings.gravity*age*H*0.8));
}
export function pointSegment(x,y,ax,ay,bx,by) {
  const dx=bx-ax,dy=by-ay, t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
  return Math.hypot(x-ax-dx*t,y-ay-dy*t);
}
export function bytesForGPU(n,gw=256,gh=144) { return 52*n+4*gw*gh+24608; }
export function bytesForCPU(n,drawLimit=n,gw=256,gh=144) {return 32*n+60*Math.min(n,drawLimit)+4*gw*gh+8192;}
export function shortNumber(n) {
  if(n>=1e9)return (n/1e9).toFixed(2)+'B';
  if(n>=1e6)return (n/1e6).toFixed(n%1e6?2:0)+'M';
  if(n>=1e3)return (n/1e3).toFixed(n%1000?1:0)+'K';
  return Math.round(n).toLocaleString();
}

// Plate eigenmodes are geometry/support-specific; grains remain a nodal-seeking
// visualization. Galaxies are restricted gravity. See docs/PLATE_MODES.md.
export const PLATE = {x:420,y:70,size:760};
export function plateInside(x,y,kind=0){
  const a=Math.abs((x-800)/380),b=Math.abs((y-450)/380),r2=a*a+b*b;
  if(kind===1)return r2<=1;
  if(kind===4)return a<=1&&b<=.6;
  return a<=1&&b<=1;
}
// The galaxy playground is a camera-sized torus, not an isolated galaxy model.
// Values use a half-open domain so crossing either edge re-enters the other.
export function wrapAxis(value,center,period){return value-Math.floor((value-center+period*.5)/period)*period;}
export function minimumImage(delta,period){return delta-Math.floor(delta/period+.5)*period;}
export function wrapGalaxy(x,y,s,out=new Float64Array(2)){
  const z=Math.max(.005,s.galaxyZoom||1);out[0]=wrapAxis(x,800,W/z);out[1]=wrapAxis(y,450,H/z);return out;
}
export function pointerAcceleration(x,y,s,out){
  let dx=s.mouse.x-x,dy=s.mouse.y-y;
  if(s.demo===2&&s.galaxyWrap){const z=Math.max(.005,s.galaxyZoom||1);dx=minimumImage(dx,W/z);dy=minimumImage(dy,H/z);}
  const r=Math.hypot(dx,dy),range=s.mouse.range;
  if(s.mouse.force&&r<range&&r>.01){const k=s.mouse.force*(1-r/range)/r;out[0]+=dx*k;out[1]+=dy*k;}return out;
}
export function seedBrush(id,gen,s,out){
  const q=(id+Math.imul(gen,977)+s.seed)>>>0,r=s.paint.r*Math.sqrt(random32(q+17)),a=random32(q+37)*Math.PI*2;
  const ca=Math.cos(a),sa=Math.sin(a),kick=s.paint.kick||0;
  out[0]=s.paint.x+r*ca;out[1]=s.paint.y+r*sa;out[2]=kick*ca;out[3]=kick*sa;
  if(s.demo===2&&!kick){
    const c=s.cores||makeGalaxyCores(s);
    let ax=out[0]-c[0],ay=out[1]-c[1],bx=out[0]-c[4],by=out[1]-c[5];
    if(s.galaxyWrap){const z=Math.max(.005,s.galaxyZoom||1);ax=minimumImage(ax,W/z);ay=minimumImage(ay,H/z);bx=minimumImage(bx,W/z);by=minimumImage(by,H/z);}
    const near=ax*ax+ay*ay<bx*bx+by*by?0:4,dx=near?bx:ax,dy=near?by:ay;
    const rr=dx*dx+dy*dy+s.galaxySoftening**2,omega=Math.sqrt(9000000*s.galaxyGravity*(near?s.galaxyMassRatio:1)/(rr*Math.sqrt(rr)));
    out[2]=c[near+2]-dy*omega;out[3]=c[near+3]+dx*omega;
  }
  if(s.demo===2&&s.galaxyWrap){const z=Math.max(.005,s.galaxyZoom||1);out[0]=wrapAxis(out[0],800,W/z);out[1]=wrapAxis(out[1],450,H/z);}
}
export function populationPolicy(s,capacity){
  const limit=Math.max(0,Math.min(capacity,Math.floor(s.populationTarget??s.liveLimit??capacity)));
  return {limit,topUp:s.topUp==null?Number.isFinite(s.populationTarget):!!s.topUp};
}
function periodicSegmentDistance(px,py,oldX,oldY,x,y,periodic,wx,wy){
  if(periodic){px=oldX+minimumImage(px-oldX,wx);py=oldY+minimumImage(py-oldY,wy);}return pointSegment(px,py,oldX,oldY,x,y);
}
export function experimentAlive(x,y,s,oldX=x,oldY=y){
  if(!Number.isFinite(x)||!Number.isFinite(y))return false;
  const periodic=s.demo===2&&s.galaxyWrap,z=Math.max(.005,s.galaxyZoom||1),wx=W/z,wy=H/z;
  if(s.eraser?.enabled&&periodicSegmentDistance(s.eraser.x,s.eraser.y,oldX,oldY,x,y,periodic,wx,wy)<s.eraser.r)return false;
  if(s.demo===1)return !s.edgeFall||plateInside(x,y,s.plateShape);
  if(s.demo===2){
    const c=s.cores,ratio=s.galaxyMassRatio||1;
    const cx=c?(c[0]+ratio*c[4])/(1+ratio):800,cy=c?(c[1]+ratio*c[5])/(1+ratio):450;
    if(!periodic&&s.cullRadius>0&&Math.hypot(x-cx,y-cy)>s.cullRadius)return false;
    for(const o of s.holes||[])if(periodicSegmentDistance(o.x1,o.y1,oldX,oldY,x,y,periodic,wx,wy)<=o.r)return false;
  }return true;
}
export function blackHoleAcceleration(x,y,s,out){
  for(const o of s.holes||[]){let dx=o.x1-x,dy=o.y1-y;if(s.galaxyWrap){const z=Math.max(.005,s.galaxyZoom||1);dx=minimumImage(dx,W/z);dy=minimumImage(dy,H/z);}
    const r2=dx*dx+dy*dy+Math.max(8,o.r*.5)**2,k=9000000*o.speed/(r2*Math.sqrt(r2));out[0]+=dx*k;out[1]+=dy*k;}
  return out;
}
export function hasSource(s,shapes){return !!s.paint?.enabled||!!s.demo||shapes.some(o=>o.type===TYPE.SOURCE);}
// Backward-compatible helper: simply supported square, antisymmetric degenerate pair.
export function chladniField(x,y,n,m,out=new Float64Array(3)){
  return plateField(x,y,{plateShape:0,plateBoundary:'supported',modeN:n,modeM:m,plateMix:-45},out);
}
export function makeGalaxyCores(s){
  const mass=s.galaxyMassRatio,ratio=mass/(1+mass),dx=620,dy=55;
  const distance=Math.hypot(dx,dy),nx=dx/distance,ny=dy/distance;
  const speed=Math.sqrt(2*9000000*s.galaxyGravity*(1+mass)/distance)*s.encounterSpeed;
  const impact=s.encounterImpact,radial=Math.sqrt(Math.max(0,1-impact*impact));
  const vx=(-nx*radial-ny*impact)*speed,vy=(-ny*radial+nx*impact)*speed;
  return new Float64Array([800-dx*ratio,450-dy*ratio,-vx*ratio,-vy*ratio,
    800+dx*(1-ratio),450+dy*(1-ratio),vx*(1-ratio),vy*(1-ratio)]);
}
export function coreAcceleration(x,y,ax,ay,bx,by,gm1,gm2,epsilon,out=new Float64Array(2),periodX=0,periodY=0){
  let dx=ax-x,dy=ay-y;if(periodX){dx=minimumImage(dx,periodX);dy=minimumImage(dy,periodY);}let r2=dx*dx+dy*dy+epsilon*epsilon,k=gm1/(r2*Math.sqrt(r2));
  out[0]=dx*k;out[1]=dy*k;
  dx=bx-x;dy=by-y;if(periodX){dx=minimumImage(dx,periodX);dy=minimumImage(dy,periodY);}r2=dx*dx+dy*dy+epsilon*epsilon;k=gm2/(r2*Math.sqrt(r2));
  out[0]+=dx*k;out[1]+=dy*k;return out;
}
export class ExperimentRuntime {
  constructor(s){this.cores=makeGalaxyCores(s);this.time=0;}
  prepare(settings,advance=false){
    if(!settings.demo)return settings;
    const s={...settings,dt:settings.dt*settings.experimentRate};
    if(s.demo===1){normalizePlateSettings(s);s._plate=getPlateModel(s);}
    const path=new Float32Array(36),c=this.cores;
    const save=i=>path.set([c[0],c[1],c[4],c[5]],i*4);save(0);
    if(advance&&s.demo===2){
      const dt=s.dt/s.substeps/4,gm1=9000000*s.galaxyGravity,gm2=gm1*s.galaxyMassRatio,eps2=s.galaxySoftening**2;
      for(let i=0;i<s.substeps;i++){
        for(let micro=0;micro<4;micro++){
        let dx=c[4]-c[0],dy=c[5]-c[1],r2=dx*dx+dy*dy+eps2,k=0.5*dt/(r2*Math.sqrt(r2));
        c[2]+=dx*gm2*k;c[3]+=dy*gm2*k;c[6]-=dx*gm1*k;c[7]-=dy*gm1*k;
        c[0]+=c[2]*dt;c[1]+=c[3]*dt;c[4]+=c[6]*dt;c[5]+=c[7]*dt;
        dx=c[4]-c[0];dy=c[5]-c[1];r2=dx*dx+dy*dy+eps2;k=0.5*dt/(r2*Math.sqrt(r2));
        c[2]+=dx*gm2*k;c[3]+=dy*gm2*k;c[6]-=dx*gm1*k;c[7]-=dy*gm1*k;
        }
        save(i+1);
      }
    }else for(let i=1;i<=s.substeps;i++)save(i);
    if(advance)this.time+=s.dt;
    s.cores=Array.from(c);s.corePath=path;return s;
  }
}
export function experimentUniforms(s){
  const f=new Float32Array(76),cores=s.cores||makeGalaxyCores(s);
  f.set([s.demo||0,s.modeN,s.modeM,s.vibration],0);
  f.set([s.grainJitter,10,PLATE.size,s.experimentRate],4);
  f.set([9000000*s.galaxyGravity,9000000*s.galaxyGravity*s.galaxyMassRatio,s.galaxySoftening,s.galaxyRadius],8);
  f.set(cores.slice(0,4),12);f.set(cores.slice(4,8),16);
  f.set([s.galaxyZoom,s.galaxySpin,s.galaxyWrap?1:0,0],20);
  if(s.corePath)f.set(s.corePath,24);else for(let i=0;i<9;i++)f.set([cores[0],cores[1],cores[4],cores[5]],24+4*i);
  f.set([s.plateShape||0,s.edgeFall?1:0,s.cullRadius||0,s.paint?.kick||0],60);
  const paint=s.paint||{},erase=s.eraser||{};
  f.set([paint.x||0,paint.y||0,paint.r||0,paint.enabled?1:0],64);
  f.set([erase.x||0,erase.y||0,erase.r||0,erase.enabled?1:0],68);
  const pm=s._plate||getPlateModel(s);f.set(pm.uniform,72);
  if(s.demo===1){f[1]=pm.n;f[2]=pm.m;f[60]=pm.shape;}
  return f;
}
export function seedExperiment(id,gen,s,out){
  const q=(id+Math.imul(gen,977)+s.seed)>>>0;
  if(s.paint?.enabled){seedBrush(id,gen,s,out);return;}
  if(s.demo===1){
    for(let trial=0;trial<32;trial++){out[0]=PLATE.x+1+random32(q+17+trial*131)*(PLATE.size-2);out[1]=PLATE.y+1+random32(q+37+trial*131)*(PLATE.size-2);if(plateInside(out[0],out[1],s.plateShape))break;}
    out[2]=0;out[3]=0;return;
  }
  const group=hash32(id)&1,c=s.cores||makeGalaxyCores(s),i=group*4;
  const r=s.galaxyRadius*(.035+.965*Math.pow(random32(q+17),.75));
  const a=random32(q+57)<.7?((hash32(q+11)&1)*Math.PI+5.8*r/s.galaxyRadius+(random32(q+19)-.5)*.65):random32(q+37)*Math.PI*2;
  const ca=Math.cos(a),sa=Math.sin(a),r2=r*r+s.galaxySoftening*s.galaxySoftening;
  const gm=9000000*s.galaxyGravity*(group?s.galaxyMassRatio:1),speed=Math.sqrt(gm*r*r/(r2*Math.sqrt(r2)))*(group?s.galaxySpin:1);
  out[0]=c[i]+ca*r;out[1]=c[i+1]+sa*r;out[2]=c[i+2]-sa*speed;out[3]=c[i+3]+ca*speed;
  if(s.galaxyWrap){const z=Math.max(.005,s.galaxyZoom||1);out[0]=wrapAxis(out[0],800,W/z);out[1]=wrapAxis(out[1],450,H/z);}
}
export function evolveExperiment(p,id,s,epoch,fieldScratch=new Float64Array(3),accScratch=new Float64Array(2)){
  let x=p[0],y=p[1],vx=p[2],vy=p[3];const dt=s.dt/s.substeps;
  for(let sub=0;sub<s.substeps;sub++){
    const z=Math.max(.005,s.galaxyZoom||1),wx=s.demo===2&&s.galaxyWrap?W/z:0,wy=H/z;
    if(wx){x=wrapAxis(x,800,wx);y=wrapAxis(y,450,wy);}
    const oldX=x,oldY=y;
    if(s.demo===1){
      if(s.edgeFall&&!plateInside(x,y,s.plateShape))return false;
      plateField((x-PLATE.x)/PLATE.size,(y-PLATE.y)/PLATE.size,s,fieldScratch);
      const [u,gx,gy]=fieldScratch,residual=Math.sign(u)*Math.max(0,Math.abs(u)-.0025*Math.hypot(gx,gy)),k=-residual/(gx*gx+gy*gy+.6)*PLATE.size*8*s.vibration;
      let tx=gx*k,ty=gy*k;const speed=Math.hypot(tx,ty);if(speed>320){tx*=320/speed;ty*=320/speed;}
      const damp=Math.exp(-10*dt),noise=s.grainJitter*s.vibration*(Math.min(1,Math.abs(u))+.015)*Math.sqrt(dt);
      const q=(id+Math.imul(epoch,1664525)+Math.imul(sub,1013904223))>>>0;
      vx=vx*damp+tx*(1-damp)+(random32(q+101)-.5)*noise;
      vy=vy*damp+ty*(1-damp)+(random32(q+103)-.5)*noise;
      const mx=s.mouse.x-x,my=s.mouse.y-y,md=Math.hypot(mx,my);
      if(s.mouse.force&&md<s.mouse.range&&md>.01){const f=s.mouse.force*(1-md/s.mouse.range)/md*dt;vx+=mx*f;vy+=my*f;}
      x+=vx*dt;y+=vy*dt;
      if(!s.edgeFall){
        if(s.plateShape===1){const dx=x-800,dy=y-450,rr=Math.hypot(dx,dy);if(rr>379){const nx=dx/rr,ny=dy/rr; x=800+379*nx;y=450+379*ny;const vout=Math.max(0,vx*nx+vy*ny);vx-=1.3*vout*nx;vy-=1.3*vout*ny;}}
        else{const top=s.plateShape===4?223:71,bot=s.plateShape===4?677:829;
          if(x<421){x=421;vx=Math.abs(vx)*.3;}if(x>1179){x=1179;vx=-Math.abs(vx)*.3;}
          if(y<top){y=top;vy=Math.abs(vy)*.3;}if(y>bot){y=bot;vy=-Math.abs(vy)*.3;}}
      }
    }else{
      const path=s.corePath,k=sub*4,gm1=9000000*s.galaxyGravity,gm2=gm1*s.galaxyMassRatio;
      // Direct reads avoid two temporary typed-array views and iterators for
      // every star on every substep; the force evaluation is unchanged.
      coreAcceleration(x,y,path[k],path[k+1],path[k+2],path[k+3],gm1,gm2,s.galaxySoftening,accScratch,wx,wy);
      blackHoleAcceleration(x,y,s,accScratch);pointerAcceleration(x,y,s,accScratch);vx+=accScratch[0]*dt*.5;vy+=accScratch[1]*dt*.5;x+=vx*dt;y+=vy*dt;
      coreAcceleration(x,y,path[k+4],path[k+5],path[k+6],path[k+7],gm1,gm2,s.galaxySoftening,accScratch,wx,wy);
      blackHoleAcceleration(x,y,s,accScratch);pointerAcceleration(x,y,s,accScratch);vx+=accScratch[0]*dt*.5;vy+=accScratch[1]*dt*.5;
    }
    if(!experimentAlive(x,y,s,oldX,oldY))return false;
    if(wx){x=wrapAxis(x,800,wx);y=wrapAxis(y,450,wy);}
  }
  p[0]=x;p[1]=y;p[2]=vx;p[3]=vy;return true;
}
