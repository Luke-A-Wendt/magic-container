import {GL_EXPERIMENT_UNIFORMS,GL_EXPERIMENT_FUNCTIONS} from './experiment-shaders.js';
// WebGL2 transform feedback: actual GPU simulation, without WebGPU, float render
// targets, atomics, or a CPU particle-state round trip. Fixed recyclable slots are
// explicitly NOT the packed/generational sparse set of the CPU/WebGPU backends.
export const GL_SHARED = `
precision highp float;
precision highp int;
${GL_EXPERIMENT_UNIFORMS}
uniform vec4 sim; // dt, time, gravity, drag
uniform vec4 material; // radius, bounce, wind, turnover
uniform vec4 mouseForce;
uniform vec4 emission; // speed, spawn probability, initial fill count, initial flag
uniform uvec4 counts; // object count, emitter count, epoch, seed
uniform vec4 objectA[64];
uniform vec4 objectB[64]; // radius, type, angular speed, phase
uniform uint previousCount;
uniform int substeps;
uniform int operation; // 0 initialize, 1 evolve
uniform int topUp;
uniform uint birthsRequested;
uniform highp usampler2D rankTree;
uniform uvec4 rankMeta[16]; // texture row offset, length
uniform uint rankLevels;
uvec4 rankRead(uint level,uint index){return texelFetch(rankTree,ivec2(int(index%1024u),int(rankMeta[level].x+index/1024u)),0);}
uint freeRank(uint id){
 uint group=id/4u,within=id%4u,mask=rankRead(0u,group).y,aliveBefore=0u;
 for(uint j=0u;j<4u;j++){if(j<within)aliveBefore+=(mask>>j)&1u;}
 uint index=group;
 for(uint level=0u;level<16u;level++){
  if(level>=rankLevels)break;uint first=(index/4u)*4u;
  for(uint j=0u;j<4u;j++){if(first+j<index&&first+j<rankMeta[level].y)aliveBefore+=rankRead(level,first+j).x;}
  index/=4u;
 }
 return id-aliveBefore;
}
uint hash32(uint x){x=(x^(x>>16u))*0x7feb352du;x=(x^(x>>15u))*0x846ca68bu;return x^(x>>16u);}
float rnd(uint x){return float(hash32(x))*(1.0/4294967296.0);}
${GL_EXPERIMENT_FUNCTIONS}
vec4 seedParticle(uint id,uint gen,bool initial){
  if(experiment.x>0.||paint.w>0.)return seedExperiment(id,gen);
  uint q=id+gen*977u+counts.w;
  uint k=hash32(q)%max(1u,counts.y);vec4 a=objectA[k];
  float age=initial?rnd(q+37u)*.93:0.;
  vec2 p=mix(a.xy,a.zw,rnd(q+17u))+vec2((rnd(q+57u)-.5)*(initial?130.:3.),age*900.*.8);
  return vec4(p,(rnd(q+79u)-.5)*85.,emission.x+sqrt(max(0.,2.*sim.z*age*900.*.8)));
}
`;
export const GL_SIMULATION = `#version 300 es
${GL_SHARED}
layout(location=0) in vec4 particle;
layout(location=1) in uvec2 life;
out vec4 nextParticle;
flat out uvec2 nextLife; // birth epoch, flags (live=1, born=2, died=4)
bool evolve(inout vec4 p,uint id,uint generation){
  if(experiment.x>0.){bool alive=evolveExperiment(p,id);return alive&&!(material.w>0.&&rnd(id+generation*977u+counts.z*1664525u)<min(1.,material.w*sim.x));}
  float dt=sim.x/float(substeps);
  for(int sub=0;sub<8;sub++){
    if(sub>=substeps)break;
    vec2 force=vec2(material.z,sim.z),m=mouseForce.xy-p.xy;float md=length(m);
    if(mouseForce.z!=0.&&md<mouseForce.w&&md>.01)force+=m/md*mouseForce.z*(1.-md/mouseForce.w);
    p.zw=(p.zw+force*dt)*exp(-sim.w*dt);
    float speed=length(p.zw);if(speed>1400.)p.zw*=1400./speed;
    vec2 old=p.xy;p.xy+=p.zw*dt;
    if(eraser.w>0.&&lineDistance(eraser.xy,old,p.xy)<eraser.z)return false;
    for(int k=0;k<64;k++){
      if(uint(k)>=counts.x)break;
      vec4 a0=objectA[k],b0=objectB[k];int kind=int(b0.y);if(kind==1)continue;
      vec2 a=a0.xy,b=a0.zw;
      if(kind==4){float angle=b0.w+sim.y*b0.z;vec2 d=vec2(cos(angle),sin(angle))*a0.z;a=a0.xy-d;b=a0.xy+d;}
      vec2 segment=b-a;float sl=dot(segment,segment),r=b0.x+material.x;
      vec2 q=a;if(kind!=3)q=a+segment*clamp(dot(p.xy-a,segment)/max(sl,.00001),0.,1.);
      vec2 delta=p.xy-q;float distance=length(delta);bool hit=distance<r;
      if(!hit&&kind!=3&&sl>1.){
        vec2 normal=vec2(-segment.y,segment.x)/sqrt(sl);
        float d0=dot(old-a,normal),d1=dot(p.xy-a,normal),side=d0>=0.?1.:-1.;
        if(d0*side>r&&d1*side<=r){
          float t=(d0-side*r)/(d0-d1);vec2 hp=mix(old,p.xy,t);float along=dot(hp-a,segment)/sl;
          if(along>=0.&&along<=1.){p.xy=hp;delta=normal*side;distance=1.;q=a+along*segment;hit=true;}
        }
      }
      if(!hit)continue;if(kind==2)return false;
      if(distance<.0001){delta=vec2(0,-1);distance=1.;}
      vec2 normal=delta/distance;p.xy=q+normal*(r+.05);vec2 wallVelocity=vec2(0);
      if(kind==4){vec2 arm=q-a0.xy;wallVelocity=vec2(-arm.y,arm.x)*b0.z;}
      vec2 relative=p.zw-wallVelocity;float vn=dot(relative,normal);
      if(vn<0.)relative-=normal*vn*(1.+material.y);
      p.zw=relative*.99+wallVelocity;
    }
    if(p.x<material.x){p.x=material.x;p.z=abs(p.z)*material.y;}
    if(p.x>1600.-material.x){p.x=1600.-material.x;p.z=-abs(p.z)*material.y;}
    if(p.y>920.||p.y< -100.)return false;
  }
  if(material.w>0.&&rnd(id+generation*977u+counts.z*1664525u)<min(1.,material.w*sim.x))return false;
  return true;
}
void main(){
  uint id=uint(gl_VertexID),generation=life.x,flags=0u;vec4 p=particle;
  if(operation==0){
    bool alive=counts.y>0u&&float(id)<emission.z;
    nextParticle=alive?seedParticle(id,1u,true):vec4(0);nextLife=uvec2(1u,alive?1u:0u);
  }else if(operation==1){
    bool alive=id<previousCount&&(life.y&1u)!=0u;
    if(alive&&!evolve(p,id,generation)){alive=false;flags|=4u;}
    nextParticle=p;nextLife=uvec2(generation,flags|(alive?1u:0u));
  }else{
    bool alive=(life.y&1u)!=0u;flags=life.y&6u;
    uint total=rankRead(rankLevels-1u,0u).x;
    uint quota=topUp!=0?0xffffffffu:birthsRequested;
    if(!alive&&counts.y>0u&&freeRank(id)<quota){generation=counts.z+2u;p=seedParticle(id,generation,false);alive=true;flags|=2u;}
    nextParticle=p;nextLife=uvec2(generation,flags|(alive?1u:0u));
  }
  gl_Position=vec4(0,0,0,1);gl_PointSize=1.;
}`;
export const GL_EMPTY_FRAGMENT = `#version 300 es
precision highp float;out vec4 color;void main(){color=vec4(0);}`;
export const GL_RENDER_VERTEX = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in vec4 particle;layout(location=1) in uvec2 life;
uniform float pointSize;uniform float opacity;uniform uint stride;uniform vec2 sceneView;uniform int wrapView;
out vec4 color;
uint originHash(uint x){x=(x^(x>>16u))*0x7feb352du;x=(x^(x>>15u))*0x846ca68bu;return x^(x>>16u);}
void main(){
  bool visible=(life.y&1u)!=0u&&uint(gl_VertexID)%stride==0u;
  vec2 pos=particle.xy;if(sceneView.x==2.){pos=(pos-vec2(800,450))*sceneView.y+vec2(800,450);if(wrapView!=0)pos=mod(mod(pos,vec2(1600,900))+vec2(1600,900),vec2(1600,900));}
  gl_Position=visible?vec4(pos.x/800.-1.,1.-pos.y/450.,0,1):vec4(2,2,0,1);
  gl_PointSize=pointSize;
  float t=clamp(length(particle.zw)/850.,0.,1.);
  vec3 rgb=mix(vec3(.72),vec3(1.),t);
  if(sceneView.x==1.)rgb=vec3(1.);
  if(sceneView.x==2.)rgb=(originHash(uint(gl_VertexID))&1u)==0u?vec3(1.):vec3(.72);
  color=vec4(rgb*opacity,opacity);
}`;
export const GL_RENDER_FRAGMENT = `#version 300 es
precision highp float;in vec4 color;out vec4 frag;uniform int soft;
void main(){float r=dot(gl_PointCoord*2.-1.,gl_PointCoord*2.-1.);if(soft!=0&&r>1.)discard;frag=vec4(color.rgb*(soft!=0?1.-r*.65:1.),color.a);}`;
export const GL_REDUCE_FIRST = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in uvec2 a;layout(location=1) in uvec2 b;layout(location=2) in uvec2 c;layout(location=3) in uvec2 d;
uniform uint lengthIn;uniform uint stride;uniform int rendered;flat out uvec4 sumOut;
uvec4 countSlot(uvec2 x,uint i){if(i>=lengthIn)return uvec4(0);uint live=x.y&1u;return uvec4(live,(x.y>>1u)&1u,(x.y>>2u)&1u,rendered!=0&&i%stride==0u?live:0u);}
void main(){uint i=uint(gl_VertexID)*4u;sumOut=countSlot(a,i)+countSlot(b,i+1u)+countSlot(c,i+2u)+countSlot(d,i+3u);gl_Position=vec4(0,0,0,1);}`;
export const GL_REDUCE_NEXT = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in uvec4 a;layout(location=1) in uvec4 b;layout(location=2) in uvec4 c;layout(location=3) in uvec4 d;
uniform uint lengthIn;flat out uvec4 sumOut;
void main(){uint i=uint(gl_VertexID)*4u;sumOut=(i<lengthIn?a:uvec4(0))+(i+1u<lengthIn?b:uvec4(0))+(i+2u<lengthIn?c:uvec4(0))+(i+3u<lengthIn?d:uvec4(0));gl_Position=vec4(0,0,0,1);}`;

// Prefix hierarchy for exact free-slot allocation. No particle-state CPU readback.
export const GL_FREE_FIRST = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in uvec2 a;layout(location=1) in uvec2 b;layout(location=2) in uvec2 c;layout(location=3) in uvec2 d;
uniform uint lengthIn;flat out uvec4 sumOut;
void main(){uint i=uint(gl_VertexID)*4u;uint aa=i<lengthIn?(a.y&1u):0u,bb=i+1u<lengthIn?(b.y&1u):0u,cc=i+2u<lengthIn?(c.y&1u):0u,dd=i+3u<lengthIn?(d.y&1u):0u;sumOut=uvec4(aa+bb+cc+dd,aa|(bb<<1u)|(cc<<2u)|(dd<<3u),0,0);gl_Position=vec4(0,0,0,1);}`;
