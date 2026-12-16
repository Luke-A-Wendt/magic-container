// Shared physical plate eigenfields. CPU reference: plate-modes.js.
// Disk radial profiles use cubic Hermite interpolation of an analytic Bessel mode.
export const GL_EXPERIMENT_UNIFORMS = `
uniform vec4 experiment,grain,galaxy,coreA,coreB,expView;
uniform vec4 corePath[9];
uniform vec4 surface; // support shape, open edge, culling distance, reserved
uniform highp sampler2D plateRadial;
uniform vec4 plateMode; // square mix weights, disk rotation, rectangle aspect ratio
uniform vec4 paint,eraser; // world x,y,radius,enabled
`;
export const GL_EXPERIMENT_FUNCTIONS = `
vec2 periodDelta(vec2 d){if(experiment.x==2.&&expView.z>0.){vec2 size=vec2(1600,900)/max(.005,expView.x);return d-floor(d/size+.5)*size;}return d;}
vec2 wrapGalaxyPoint(vec2 p){vec2 size=vec2(1600,900)/max(.005,expView.x);return p-floor((p-vec2(800,450))/size+.5)*size;}
vec2 cursorAcceleration(vec2 p){vec2 d=periodDelta(mouseForce.xy-p);float r=length(d);return mouseForce.z!=0.&&r<mouseForce.w&&r>.01?d/r*mouseForce.z*(1.-r/mouseForce.w):vec2(0);}
bool onPlate(vec2 p){
 vec2 a=abs((p-vec2(800,450))/380.);float r=dot(a,a);int kind=int(surface.x);
 if(kind==1)return r<=1.;
 if(kind==4)return a.x<=1.&&a.y<=.6;
 return a.x<=1.&&a.y<=1.;
}
float lineDistance(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),.000001),0.,1.));}
bool experimentAlive(vec2 p,vec2 old){
 if(any(isnan(p))||any(isinf(p)))return false;
 if(eraser.w>0.&&lineDistance(old+periodDelta(eraser.xy-old),old,p)<eraser.z)return false;
 if(experiment.x==1.)return surface.y==0.||onPlate(p);
 vec2 center=(coreA.xy*galaxy.x+coreB.xy*galaxy.y)/max(1.,galaxy.x+galaxy.y);
 if(expView.z==0.&&surface.z>0.&&length(p-center)>surface.z)return false;
 for(int k=0;k<64;k++){if(uint(k)>=counts.x)break;if(objectB[k].y==5.&&lineDistance(old+periodDelta(objectA[k].xy-old),old,p)<=objectB[k].x)return false;}
 return true;
}
vec2 plateRadialAt(float r){
 float z=clamp(r,0.,1.)*1024.;int i=min(1023,int(floor(z)));float t=z-float(i),t2=t*t,t3=t2*t;
 vec2 a=texelFetch(plateRadial,ivec2(i,0),0).xy,b=texelFetch(plateRadial,ivec2(i+1,0),0).xy;
 float f=(2.*t3-3.*t2+1.)*a.x+(t3-2.*t2+t)*a.y/1024.+(-2.*t3+3.*t2)*b.x+(t3-t2)*b.y/1024.;
 float d=6.*t*(t-1.)*(a.x-b.x)*1024.+(3.*t2-4.*t+1.)*a.y+(3.*t2-2.*t)*b.y;
 return vec2(f,d);
}
// Reduced-interval polynomials avoid implementation-dependent sin/cos errors.
// t is measured in half-turns; integer t gives EXACT zero displacement.
vec2 plateSinCosPi(float t){
 float k=floor(t+.5),z=(t-k)*3.141592653589793,z2=z*z;
 float sn=z*(1.+z2*(-1./6.+z2*(1./120.+z2*(-1./5040.+z2*(1./362880.+z2*(-1./39916800.+z2/6227020800.))))));
 float cs=1.+z2*(-1./2.+z2*(1./24.+z2*(-1./720.+z2*(1./40320.+z2*(-1./3628800.+z2/479001600.)))));
 return vec2(sn,cs)*(mod(k,2.)==0.?1.:-1.);
}
vec3 plateField(vec2 q){
 if(surface.x==1.){
   vec2 d=2.*q-1.;float r=length(d);if(r>1.)return vec3(0);
   vec2 f=plateRadialAt(r);float n=experiment.y;
   if(r<.0000001){if(n==0.)return vec3(f.x,0,0);if(n==1.)return vec3(0,2.*f.y*vec2(plateMode.x,plateMode.y));return vec3(0);}
   vec2 unit=vec2(d.x*plateMode.x+d.y*plateMode.y,d.y*plateMode.x-d.x*plateMode.y)/r;
   vec2 harmonic=vec2(1,0);for(int k=0;k<8;k++){if(float(k)>=n)break;harmonic=vec2(harmonic.x*unit.x-harmonic.y*unit.y,harmonic.x*unit.y+harmonic.y*unit.x);}
   float c=harmonic.x,t=-n*f.x*harmonic.y/r;
   return vec3(f.x*c,2.*(f.y*c*d+vec2(-d.y,d.x)*t)/r);
 }
 vec2 uv=vec2(q.x,(q.y-.5)/plateMode.w+.5);
 if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1))))return vec3(0);
 float a=experiment.y*3.141592653589793,b=experiment.z*3.141592653589793;
 vec2 ax=plateSinCosPi(experiment.y*uv.x),by=plateSinCosPi(experiment.z*uv.y),bx=plateSinCosPi(experiment.z*uv.x),ay=plateSinCosPi(experiment.y*uv.y);
 vec3 first=vec3(ax.x*by.x,a*ax.y*by.x,b*ax.x*by.y/plateMode.w);
 vec3 second=vec3(bx.x*ay.x,b*bx.y*ay.x,a*bx.x*ay.y/plateMode.w);
 return plateMode.x*first+plateMode.y*second;
}
vec2 galaxyAcceleration(vec2 p,vec4 centers){
 vec2 da=periodDelta(centers.xy-p),db=periodDelta(centers.zw-p);float eps2=galaxy.z*galaxy.z;
 float a=dot(da,da)+eps2,b=dot(db,db)+eps2;
 vec2 acc=da*(galaxy.x/(a*sqrt(a)))+db*(galaxy.y/(b*sqrt(b)));
 for(int k=0;k<64;k++){if(uint(k)>=counts.x)break;vec4 h=objectB[k];if(h.y!=5.)continue;vec2 d=periodDelta(objectA[k].xy-p);float e=max(8.,h.x*.5),r2=dot(d,d)+e*e;acc+=d*(9000000.*h.z/(r2*sqrt(r2)));}
 return acc+cursorAcceleration(p);
}
vec4 seedExperiment(uint id,uint gen){
 uint q=id+gen*977u+counts.w;
 if(paint.w>0.){
   float r=paint.z*sqrt(rnd(q+17u)),a=rnd(q+37u)*6.283185307179586;vec2 direction=vec2(cos(a),sin(a)),p=paint.xy+direction*r,v=direction*surface.w;
   if(experiment.x==2.&&surface.w==0.){vec2 da=periodDelta(p-coreA.xy),db=periodDelta(p-coreB.xy);bool second=dot(da,da)>=dot(db,db);vec4 c=second?coreB:coreA;vec2 d=second?db:da;float rr=dot(d,d)+galaxy.z*galaxy.z,omega=sqrt((second?galaxy.y:galaxy.x)/(rr*sqrt(rr)));v=c.zw+vec2(-d.y,d.x)*omega;}
   if(experiment.x==2.&&expView.z>0.)p=wrapGalaxyPoint(p);return vec4(p,v);
 }
 if(experiment.x==1.){vec2 p=vec2(800,450);for(uint trial=0u;trial<32u;trial++){p=vec2(421,71)+vec2(rnd(q+17u+trial*131u),rnd(q+37u+trial*131u))*758.;if(onPlate(p))break;}return vec4(p,0,0);}
 bool second=(hash32(id)&1u)!=0u;vec4 c=second?coreB:coreA;
 float r=galaxy.w*(.035+.965*pow(rnd(q+17u),.75));
 float a=rnd(q+57u)<.7?float(hash32(q+11u)&1u)*3.141592653589793+5.8*r/galaxy.w+(rnd(q+19u)-.5)*.65:rnd(q+37u)*6.283185307179586;
 vec2 d=vec2(cos(a),sin(a));float r2=r*r+galaxy.z*galaxy.z;
 float speed=sqrt((second?galaxy.y:galaxy.x)*r*r/(r2*sqrt(r2)))*(second?expView.y:1.);
 vec2 pos=c.xy+d*r;if(expView.z>0.)pos=wrapGalaxyPoint(pos);return vec4(pos,c.zw+vec2(-d.y,d.x)*speed);
}
bool evolveExperiment(inout vec4 p,uint id){
 float dt=sim.x/float(substeps);
 for(int sub=0;sub<8;sub++){
   if(sub>=substeps)break;if(experiment.x==2.&&expView.z>0.)p.xy=wrapGalaxyPoint(p.xy);vec2 old=p.xy;
   if(experiment.x==1.){
     if(surface.y>0.&&!onPlate(p.xy))return false;
     vec3 field=plateField((p.xy-vec2(420,70))/760.);
     float residual=sign(field.x)*max(0.,abs(field.x)-.0025*length(field.yz));
     vec2 desiredVelocity=-residual*field.yz/(dot(field.yz,field.yz)+.6)*760.*8.*experiment.w;
     float speed=length(desiredVelocity);if(speed>320.)desiredVelocity*=320./speed;
     float damp=exp(-10.*dt),noise=grain.x*experiment.w*(min(1.,abs(field.x))+.015)*sqrt(dt);
     uint q=id+counts.z*1664525u+uint(sub)*1013904223u;
     p.zw=p.zw*damp+desiredVelocity*(1.-damp)+(vec2(rnd(q+101u),rnd(q+103u))-.5)*noise;
     vec2 m=mouseForce.xy-p.xy;float md=length(m);
     if(mouseForce.z!=0.&&md<mouseForce.w&&md>.01)p.zw+=m/md*mouseForce.z*(1.-md/mouseForce.w)*dt;
     p.xy+=p.zw*dt;
     if(surface.y==0.){
       if(surface.x==1.){vec2 d=p.xy-vec2(800,450);float rr=length(d);if(rr>379.){vec2 nn=d/rr;p.xy=vec2(800,450)+379.*nn;p.zw-=1.3*max(0.,dot(p.zw,nn))*nn;}}
       else{float top=surface.x==4.?223.:71.,bot=surface.x==4.?677.:829.;
       if(p.x<421.){p.x=421.;p.z=abs(p.z)*.3;}if(p.x>1179.){p.x=1179.;p.z=-abs(p.z)*.3;}if(p.y<top){p.y=top;p.w=abs(p.w)*.3;}if(p.y>bot){p.y=bot;p.w=-abs(p.w)*.3;}}
     }
   }else{
     p.zw+=galaxyAcceleration(p.xy,corePath[sub])*dt*.5;p.xy+=p.zw*dt;
     p.zw+=galaxyAcceleration(p.xy,corePath[sub+1])*dt*.5;
   }
   if(!experimentAlive(p.xy,old))return false;
   if(experiment.x==2.&&expView.z>0.)p.xy=wrapGalaxyPoint(p.xy);
 }
 return true;
}
`;
export const WGSL_EXPERIMENT_FUNCTIONS = /* wgsl */`
fn periodDelta(d:vec2f)->vec2f{if(u.experiment.x==2.0&&u.view.z>0.0){let size=vec2f(1600,900)/max(0.005,u.view.x);return d-floor(d/size+0.5)*size;}return d;}
fn wrapGalaxyPoint(p:vec2f)->vec2f{let size=vec2f(1600,900)/max(0.005,u.view.x);return p-floor((p-vec2f(800,450))/size+0.5)*size;}
fn cursorAcceleration(p:vec2f)->vec2f{let d=periodDelta(u.mouse.xy-p);let r=length(d);if(u.mouse.z!=0.0&&r<u.mouse.w&&r>0.01){return d/r*u.mouse.z*(1.0-r/u.mouse.w);}return vec2f(0);}
fn onPlate(p:vec2f)->bool{
 let a=abs((p-vec2f(800,450))/380.0);let r=dot(a,a);let kind=u32(u.surface.x);
 if(kind==1u){return r<=1.0;}
 if(kind==4u){return a.x<=1.0&&a.y<=0.6;}
 return a.x<=1.0&&a.y<=1.0;
}
fn lineDistance(p:vec2f,a:vec2f,b:vec2f)->f32{let d=b-a;return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),0.000001),0.0,1.0));}
fn experimentAlive(p:vec2f,old:vec2f)->bool{
 if(any(abs(p)>vec2f(1e20))){return false;}
 if(u.eraser.w>0.0&&lineDistance(old+periodDelta(u.eraser.xy-old),old,p)<u.eraser.z){return false;}
 if(u.experiment.x==1.0){return u.surface.y==0.0||onPlate(p);}
 let center=(u.coreA.xy*u.galaxy.x+u.coreB.xy*u.galaxy.y)/max(1.0,u.galaxy.x+u.galaxy.y);
 if(u.view.z==0.0&&u.surface.z>0.0&&length(p-center)>u.surface.z){return false;}
 for(var k=0u;k<u.counts.z;k++){let h=shapes.item[k];if(h.b.y==5.0&&lineDistance(old+periodDelta(h.a.xy-old),old,p)<=h.b.x){return false;}}
 return true;
}
fn plateRadialAt(r:f32)->vec2f{
 let z=clamp(r,0.0,1.0)*1024.0;let i=min(1023,i32(floor(z)));let t=z-f32(i);let t2=t*t;let t3=t2*t;
 let a=textureLoad(plateRadial,vec2i(i,0),0).xy;let b=textureLoad(plateRadial,vec2i(i+1,0),0).xy;
 let f=(2.0*t3-3.0*t2+1.0)*a.x+(t3-2.0*t2+t)*a.y/1024.0+(-2.0*t3+3.0*t2)*b.x+(t3-t2)*b.y/1024.0;
 let d=6.0*t*(t-1.0)*(a.x-b.x)*1024.0+(3.0*t2-4.0*t+1.0)*a.y+(3.0*t2-2.0*t)*b.y;
 return vec2f(f,d);
}
fn plateSinCosPi(t:f32)->vec2f{
 let k=floor(t+0.5);let z=(t-k)*3.141592653589793;let z2=z*z;
 let sn=z*(1.0+z2*(-1.0/6.0+z2*(1.0/120.0+z2*(-1.0/5040.0+z2*(1.0/362880.0+z2*(-1.0/39916800.0+z2/6227020800.0))))));
 let cs=1.0+z2*(-1.0/2.0+z2*(1.0/24.0+z2*(-1.0/720.0+z2*(1.0/40320.0+z2*(-1.0/3628800.0+z2/479001600.0)))));
 return vec2f(sn,cs)*select(-1.0,1.0,u32(k)%2u==0u);
}
fn plateField(q:vec2f)->vec3f{
 if(u.surface.x==1.0){
   let d=2.0*q-1.0;let r=length(d);if(r>1.0){return vec3f(0);}
   let f=plateRadialAt(r);let n=u.experiment.y;
   if(r<0.0000001){if(n==0.0){return vec3f(f.x,0,0);}if(n==1.0){return vec3f(0,2.0*f.y*vec2f(u.plateMode.x,u.plateMode.y));}return vec3f(0);}
   let unit=vec2f(d.x*u.plateMode.x+d.y*u.plateMode.y,d.y*u.plateMode.x-d.x*u.plateMode.y)/r;
   var harmonic=vec2f(1,0);for(var k=0u;k<8u;k++){if(f32(k)>=n){break;}harmonic=vec2f(harmonic.x*unit.x-harmonic.y*unit.y,harmonic.x*unit.y+harmonic.y*unit.x);}
   let c=harmonic.x;let tangent=-n*f.x*harmonic.y/r;
   return vec3f(f.x*c,2.0*(f.y*c*d+vec2f(-d.y,d.x)*tangent)/r);
 }
 let uv=vec2f(q.x,(q.y-0.5)/u.plateMode.w+0.5);
 if(any(uv<vec2f(0))||any(uv>vec2f(1))){return vec3f(0);}
 let a=u.experiment.y*3.141592653589793;let b=u.experiment.z*3.141592653589793;
 let ax=plateSinCosPi(u.experiment.y*uv.x);let by=plateSinCosPi(u.experiment.z*uv.y);let bx=plateSinCosPi(u.experiment.z*uv.x);let ay=plateSinCosPi(u.experiment.y*uv.y);
 let first=vec3f(ax.x*by.x,a*ax.y*by.x,b*ax.x*by.y/u.plateMode.w);
 let second=vec3f(bx.x*ay.x,b*bx.y*ay.x,a*bx.x*ay.y/u.plateMode.w);
 return u.plateMode.x*first+u.plateMode.y*second;
}
fn galaxyAcceleration(p:vec2f,centers:vec4f)->vec2f{
 let da=periodDelta(centers.xy-p);let db=periodDelta(centers.zw-p);let eps2=u.galaxy.z*u.galaxy.z;
 let a=dot(da,da)+eps2;let b=dot(db,db)+eps2;
 var acc=da*(u.galaxy.x/(a*sqrt(a)))+db*(u.galaxy.y/(b*sqrt(b)));
 for(var k=0u;k<u.counts.z;k++){let h=shapes.item[k];if(h.b.y!=5.0){continue;}let d=periodDelta(h.a.xy-p);let e=max(8.0,h.b.x*0.5);let r2=dot(d,d)+e*e;acc+=d*(9000000.0*h.b.z/(r2*sqrt(r2)));}
 return acc+cursorAcceleration(p);
}
fn seedExperiment(id:u32,gen:u32)->vec4f{
 let q=id+gen*977u+u.misc.y;
 if(u.paint.w>0.0){
   let r=u.paint.z*sqrt(random32(q+17u));let a=random32(q+37u)*6.283185307179586;
   let direction=vec2f(cos(a),sin(a));var p=u.paint.xy+direction*r;var v=direction*u.surface.w;
   if(u.experiment.x==2.0&&u.surface.w==0.0){let da=periodDelta(p-u.coreA.xy);let db=periodDelta(p-u.coreB.xy);let second=dot(da,da)>=dot(db,db);let c=select(u.coreA,u.coreB,second);let d=select(da,db,second);let rr=dot(d,d)+u.galaxy.z*u.galaxy.z;let omega=sqrt(select(u.galaxy.x,u.galaxy.y,second)/(rr*sqrt(rr)));v=c.zw+vec2f(-d.y,d.x)*omega;}
   if(u.experiment.x==2.0&&u.view.z>0.0){p=wrapGalaxyPoint(p);}return vec4f(p,v);
 }
 if(u.experiment.x==1.0){var p=vec2f(800,450);for(var trial=0u;trial<32u;trial++){p=vec2f(421,71)+vec2f(random32(q+17u+trial*131u),random32(q+37u+trial*131u))*758.0;if(onPlate(p)){break;}}return vec4f(p,0,0);}
 let second=(hash32(id)&1u)!=0u;let c=select(u.coreA,u.coreB,second);
 let r=u.galaxy.w*(0.035+0.965*pow(random32(q+17u),0.75));
 var angle=random32(q+37u)*6.283185307179586;
 if(random32(q+57u)<0.7){angle=f32(hash32(q+11u)&1u)*3.141592653589793+5.8*r/u.galaxy.w+(random32(q+19u)-0.5)*0.65;}
 let direction=vec2f(cos(angle),sin(angle));let r2=r*r+u.galaxy.z*u.galaxy.z;
 let speed=sqrt(select(u.galaxy.x,u.galaxy.y,second)*r*r/(r2*sqrt(r2)))*select(1.0,u.view.y,second);
 var pos=c.xy+direction*r;if(u.view.z>0.0){pos=wrapGalaxyPoint(pos);}return vec4f(pos,c.zw+vec2f(-direction.y,direction.x)*speed);
}
struct ExperimentResult {p:vec4f, alive:bool}
fn evolveExperiment(particle:vec4f,id:u32)->ExperimentResult{
 var p=particle.xy;var v=particle.zw;let dt=u.sim.x/f32(u.grid.w);
 for(var sub=0u;sub<u.grid.w;sub++){
   if(u.experiment.x==2.0&&u.view.z>0.0){p=wrapGalaxyPoint(p);}let old=p;
   if(u.experiment.x==1.0){
     if(u.surface.y>0.0&&!onPlate(p)){return ExperimentResult(vec4f(p,v),false);}
     let field=plateField((p-vec2f(420,70))/760.0);
     let residual=sign(field.x)*max(0.0,abs(field.x)-0.0025*length(field.yz));
     var desiredVelocity=-residual*field.yz/(dot(field.yz,field.yz)+0.6)*760.0*8.0*u.experiment.w;
     let speed=length(desiredVelocity);if(speed>320.0){desiredVelocity*=320.0/speed;}
     let damp=exp(-10.0*dt);let noise=u.grain.x*u.experiment.w*(min(1.0,abs(field.x))+0.015)*sqrt(dt);
     let q=id+u.misc.x*1664525u+sub*1013904223u;
     v=v*damp+desiredVelocity*(1.0-damp)+(vec2f(random32(q+101u),random32(q+103u))-0.5)*noise;
     let m=u.mouse.xy-p;let md=length(m);
     if(u.mouse.z!=0.0&&md<u.mouse.w&&md>0.01){v+=m/md*u.mouse.z*(1.0-md/u.mouse.w)*dt;}
     p+=v*dt;
     if(u.surface.y==0.0){
       if(u.surface.x==1.0){let d=p-vec2f(800,450);let rr=length(d);if(rr>379.0){let nn=d/rr;p=vec2f(800,450)+379.0*nn;v-=1.3*max(0.0,dot(v,nn))*nn;}}
       else{let top=select(71.0,223.0,u.surface.x==4.0);let bot=select(829.0,677.0,u.surface.x==4.0);
       if(p.x<421.0){p.x=421.0;v.x=abs(v.x)*0.3;}if(p.x>1179.0){p.x=1179.0;v.x=-abs(v.x)*0.3;}if(p.y<top){p.y=top;v.y=abs(v.y)*0.3;}if(p.y>bot){p.y=bot;v.y=-abs(v.y)*0.3;}}
     }
   }else{
     v+=galaxyAcceleration(p,u.paths[sub])*dt*0.5;p+=v*dt;
     v+=galaxyAcceleration(p,u.paths[sub+1u])*dt*0.5;
   }
   if(!experimentAlive(p,old)){return ExperimentResult(vec4f(p,v),false);}
   if(u.experiment.x==2.0&&u.view.z>0.0){p=wrapGalaxyPoint(p);}
 }
 return ExperimentResult(vec4f(p,v),true);
}
`;
