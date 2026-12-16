import {WGSL_EXPERIMENT_FUNCTIONS} from './experiment-shaders.js';
// GPU-native packed pool. Mutation is published at dispatch boundaries, never
// under a spinlock. Seven storage bindings at peak; 256-lane portable scans.
export const WGSL_HEADER = /* wgsl */`
struct Params {
  sim:vec4f,       // dt, time, gravity, drag
  fluid:vec4f,     // pressure, viscosity, radius, restitution
  mouse:vec4f,     // x, y, force, range
  world:vec4f,     // width, height, wind, turnover rate
  counts:vec4u,    // capacity, births requested, shape count, emitter count
  grid:vec4u,      // width, height, enabled, physics substeps
  draw:vec4f,      // splat size, opacity, mode (0/1/2), source speed
  misc:vec4u,      // epoch, seed, initial population, draw limit
  population:vec4u, // live target, enabled, reserved, reserved
  experiment:vec4f, grain:vec4f, galaxy:vec4f, coreA:vec4f, coreB:vec4f, view:vec4f,
  paths:array<vec4f,9>,
  surface:vec4f, paint:vec4f, eraser:vec4f, plateMode:vec4f,
}
struct Shape { a:vec4f, b:vec4f } // endpoints; radius, kind, angular speed, phase
struct Shapes { item:array<Shape,64> }
fn hash32(n:u32)->u32 {
  var x=n; x=(x^(x>>16u))*0x7feb352du;
  x=(x^(x>>15u))*0x846ca68bu; return x^(x>>16u);
}
fn random32(n:u32)->f32 { return f32(hash32(n))*(1.0/4294967296.0); }
`;
export const GPU_COMPUTE = WGSL_HEADER + /* wgsl */`
struct Slot { dense:u32, generation:u32, freeID:u32 }
@group(0) @binding(0) var<storage,read_write> inputState:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> outputState:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> inputIDs:array<u32>;
@group(0) @binding(3) var<storage,read_write> outputIDs:array<u32>;
@group(0) @binding(4) var<storage,read_write> slots:array<Slot>;
@group(0) @binding(5) var<storage,read_write> counters:array<atomic<u32>>;
@group(0) @binding(6) var<storage,read_write> field:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> args:array<u32>;
@group(0) @binding(8) var<uniform> u:Params;
@group(0) @binding(9) var<uniform> shapes:Shapes;
@group(0) @binding(10) var plateRadial:texture_2d<f32>;

${WGSL_EXPERIMENT_FUNCTIONS}
fn linear(wid:vec3u, nw:vec3u, lane:u32)->u32 { return (wid.y*nw.x+wid.x)*256u+lane; }
fn seed(id:u32,gen:u32,initial:bool)->vec4f {
  if(u.experiment.x>0.0||u.paint.w>0.0){return seedExperiment(id,gen);}
  let q=id+gen*977u+u.misc.y;
  let e=shapes.item[hash32(q)%max(1u,u.counts.w)];
  let t=random32(q+17u); let age=select(0.0,random32(q+37u)*0.93,initial);
  let pos=mix(e.a.xy,e.a.zw,t)+vec2f((random32(q+57u)-0.5)*select(3.0,130.0,initial),age*u.world.y*0.8);
  return vec4f(pos,(random32(q+79u)-0.5)*85.0,u.draw.w+sqrt(max(0.0,2.0*u.sim.z*age*u.world.y*0.8)));
}
@compute @workgroup_size(256)
fn initialize(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) lane:u32) {
  let i=linear(wid,nw,lane); if(i>=u.counts.x){return;}
  slots[i].generation=1u; slots[i].freeID=u.counts.x-1u-i;
  slots[i].dense=0xffffffffu;
  if(i<u.misc.z){ inputState[i]=seed(i,1u,true); inputIDs[i]=i;slots[i].dense=i; }
}
@compute @workgroup_size(1)
fn reset() {
  atomicStore(&counters[1],0u); atomicStore(&counters[3],0u); atomicStore(&counters[4],0u);
  atomicStore(&counters[10],0u); atomicStore(&counters[11],0u);
}
@compute @workgroup_size(256)
fn buildGrid(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) lane:u32) {
  let i=linear(wid,nw,lane);if(i>=atomicLoad(&counters[0])){return;}
  let xy=vec2u(clamp(floor(inputState[i].xy/u.world.xy*vec2f(u.grid.xy)),vec2f(0),vec2f(u.grid.xy)-1.0));
  atomicAdd(&field[xy.y*u.grid.x+xy.x],1u);
}
fn density(x:i32,y:i32)->f32 {
  let a=u32(clamp(x,0,i32(u.grid.x)-1)); let b=u32(clamp(y,0,i32(u.grid.y)-1));
  return f32(atomicLoad(&field[b*u.grid.x+a]))/max(1.0,f32(u.counts.x)/f32(u.grid.x*u.grid.y));
}
struct Evolved { p:vec4f, alive:bool }
fn evolve(particle:vec4f,id:u32,gen:u32)->Evolved {
  if(u.experiment.x>0.0){let e=evolveExperiment(particle,id);return Evolved(e.p,e.alive&&!(u.world.w>0.0&&random32(id+gen*977u+u.misc.x*1664525u)<min(1.0,u.world.w*u.sim.x)));}
  var p=particle.xy;var v=particle.zw;
  let dt=u.sim.x/f32(u.grid.w);
  for(var sub=0u;sub<u.grid.w;sub++) {
    var f=vec2f(u.world.z,u.sim.z);var extraDrag=0.0;
    if(u.grid.z!=0u){
      let c=vec2i(floor(p/u.world.xy*vec2f(u.grid.xy)));
      f-=clamp(vec2f(density(c.x+1,c.y)-density(c.x-1,c.y),density(c.x,c.y+1)-density(c.x,c.y-1)),vec2f(-20),vec2f(20))*u.fluid.x;
      extraDrag=min(8.0,density(c.x,c.y)*u.fluid.y);
    }
    let m=u.mouse.xy-p;let md=length(m);
    if(u.mouse.z!=0.0&&md<u.mouse.w&&md>0.01){f+=m/md*u.mouse.z*(1.0-md/u.mouse.w);}
    v=(v+f*dt)*exp(-(u.sim.w+extraDrag)*dt);
    let speed=length(v);if(speed>1400.0){v*=1400.0/speed;}
    let previous=p;p+=v*dt;
    if(u.eraser.w>0.0&&lineDistance(u.eraser.xy,previous,p)<u.eraser.z){return Evolved(vec4f(p,v),false);}
    for(var k=0u;k<u.counts.z;k++) {
      let o=shapes.item[k];let kind=u32(o.b.y);if(kind==1u){continue;}
      var a=o.a.xy;var b=o.a.zw;
      if(kind==4u){let angle=o.b.w+u.sim.y*o.b.z;let d=vec2f(cos(angle),sin(angle))*o.a.z;a=o.a.xy-d;b=o.a.xy+d;}
      let s=b-a;let sl=dot(s,s);let r=o.b.x+u.fluid.z;
      var q=a;
      if(kind!=3u){q=a+s*clamp(dot(p-a,s)/max(sl,0.00001),0.0,1.0);}
      var delta=p-q;var distance=length(delta);var hit=distance<r;
      if(!hit&&kind!=3u&&sl>1.0){
        let normal=vec2f(-s.y,s.x)/sqrt(sl);
        let d0=dot(previous-a,normal);let d1=dot(p-a,normal);let sign=select(-1.0,1.0,d0>=0.0);
        if(d0*sign>r&&d1*sign<=r){
          let t=(d0-sign*r)/(d0-d1);let hp=mix(previous,p,t);let along=dot(hp-a,s)/sl;
          if(along>=0.0&&along<=1.0){p=hp;delta=normal*sign;distance=1.0;q=a+along*s;hit=true;}
        }
      }
      if(!hit){continue;}
      if(kind==2u){return Evolved(vec4f(p,v),false);}
      if(distance<0.0001){delta=vec2f(0,-1);distance=1.0;}
      let normal=delta/distance;p=q+normal*(r+0.05);
      var wallVelocity=vec2f(0);
      if(kind==4u){let arm=q-o.a.xy;wallVelocity=vec2f(-arm.y,arm.x)*o.b.z;}
      var relative=v-wallVelocity;let vn=dot(relative,normal);
      if(vn<0.0){relative-=normal*vn*(1.0+u.fluid.w);}
      v=relative*0.99+wallVelocity;
    }
    if(p.x<u.fluid.z){p.x=u.fluid.z;v.x=abs(v.x)*u.fluid.w;}
    if(p.x>u.world.x-u.fluid.z){p.x=u.world.x-u.fluid.z;v.x=-abs(v.x)*u.fluid.w;}
    if(p.y>u.world.y+20.0||p.y< -100.0){return Evolved(vec4f(p,v),false);}
  }
  if(u.world.w>0.0&&random32(id+gen*977u+u.misc.x*1664525u)<min(1.0,u.world.w*u.sim.x)){
    return Evolved(vec4f(p,v),false);
  }
  return Evolved(vec4f(p,v),true);
}
var<workgroup> prefix:array<vec2u,256>;
var<workgroup> bases:vec2u;
@compute @workgroup_size(256)
fn compact(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) lane:u32) {
  let i=linear(wid,nw,lane);let n=atomicLoad(&counters[0]);let valid=i<n;
  var live=false;var recycle=false;var p=vec4f(0);var id=0u;
  if(valid){
    id=inputIDs[i];
    // Shrink the old dense suffix before compaction. No live ID is duplicated.
    if(u.population.y==0u||i<u.population.x){let e=evolve(inputState[i],id,slots[id].generation);p=e.p;live=e.alive;}
    recycle=!live&&slots[id].generation!=0xffffffffu;
  }
  prefix[lane]=vec2u(select(0u,1u,live),select(0u,1u,recycle));
  workgroupBarrier();
  for(var offset=1u;offset<256u;offset*=2u){
    var add=vec2u(0);if(lane>=offset){add=prefix[lane-offset];}
    workgroupBarrier();prefix[lane]+=add;workgroupBarrier();
  }
  if(lane==0u){
    let totals=prefix[255];
    bases.x=atomicAdd(&counters[1],totals.x);bases.y=atomicAdd(&counters[3],totals.y);
    let validHere=min(256u,n-min(n,i));let deaths=validHere-totals.x;
    atomicAdd(&counters[11],deaths);atomicAdd(&counters[7],deaths-totals.y);
  }
  workgroupBarrier();
  if(live){
    let destination=bases.x+prefix[lane].x-1u;
    outputState[destination]=p;outputIDs[destination]=id;slots[id].dense=destination;
  }else if(valid){
    slots[id].dense=0xffffffffu;
    if(recycle){
      slots[id].generation+=1u;
      let freePosition=atomicLoad(&counters[2])+bases.y+prefix[lane].y-1u;
      slots[freePosition].freeID=id;
    }
  }
}
fn writeDispatch(offset:u32,n:u32) {
  let groups=max(1u,(n+255u)/256u);let x=min(groups,1024u);
  args[offset]=x;args[offset+1u]=(groups+x-1u)/x;args[offset+2u]=1u;args[offset+3u]=0u;
}
@compute @workgroup_size(1)
fn prepareSpawn(){
  let free=atomicLoad(&counters[2])+atomicLoad(&counters[3]);
  let targetRequest=u.population.x-min(u.population.x,atomicLoad(&counters[1]));
  let desired=select(u.counts.y,targetRequest,u.population.z!=0u);
  let request=select(0u,desired,u.counts.w>0u);let births=min(min(request,free),targetRequest);
  atomicStore(&counters[4],births);atomicStore(&counters[10],request-births);writeDispatch(4u,births);
}
@compute @workgroup_size(256)
fn spawn(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nw:vec3u,@builtin(local_invocation_index) lane:u32){
  let i=linear(wid,nw,lane);if(i>=atomicLoad(&counters[4])){return;}
  let freeTop=atomicLoad(&counters[2])+atomicLoad(&counters[3]);let id=slots[freeTop-1u-i].freeID;
  let d=atomicLoad(&counters[1])+i;outputState[d]=seed(id,slots[id].generation,false);
  outputIDs[d]=id;slots[id].dense=d;
}
@compute @workgroup_size(1)
fn publish(){
  let born=atomicLoad(&counters[4]);let n=atomicLoad(&counters[1])+born;
  atomicStore(&counters[0],n);atomicStore(&counters[2],atomicLoad(&counters[2])+atomicLoad(&counters[3])-born);
  atomicAdd(&counters[8],born);atomicAdd(&counters[9],atomicLoad(&counters[11]));
  let stride=max(1u,(n+u.misc.w-1u)/max(1u,u.misc.w));
  let count=select(0u,(n+stride-1u)/stride,u.draw.z>0.0);
  atomicStore(&counters[5],count);atomicStore(&counters[6],stride);writeDispatch(0u,n);
  if(u.draw.z==2.0){args[8]=6u;args[9]=count;}else{args[8]=count;args[9]=1u;}
  args[10]=0u;args[11]=0u;
}
`;
export const GPU_RENDER = WGSL_HEADER + /* wgsl */`
@group(0) @binding(0) var<storage,read> particles:array<vec4f>;
@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<uniform> u:Params;
@group(0) @binding(3) var<storage,read> liveIDs:array<u32>;
struct Vertex { @builtin(position) position:vec4f, @location(0) color:vec4f, @location(1) uv:vec2f }
fn vertex(index:u32,offset:vec2f)->Vertex {
  let p=particles[index*counters[6]];let speed=length(p.zw);
  var color=mix(vec3f(0.72),vec3f(1.0),clamp(speed/850.0,0.0,1.0));
  if(u.experiment.x==1.0){color=vec3f(1.0);}
  if(u.experiment.x==2.0){color=select(vec3f(1.0),vec3f(0.72),(hash32(liveIDs[index*counters[6]])&1u)!=0u);}
  var xy=p.xy;if(u.experiment.x==2.0){xy=(xy-vec2f(800,450))*u.view.x+vec2f(800,450);if(u.view.z>0.0){xy-=floor(xy/u.world.xy)*u.world.xy;}}
  let pos=(xy+offset*u.draw.x)/u.world.xy;
  var o:Vertex;o.position=vec4f(pos.x*2.0-1.0,1.0-pos.y*2.0,0,1);
  o.color=vec4f(color*u.draw.y,u.draw.y);o.uv=offset;return o;
}
@vertex fn pointVS(@builtin(vertex_index) i:u32)->Vertex{return vertex(i,vec2f(0));}
@vertex fn splatVS(@builtin(vertex_index) i:u32,@builtin(instance_index) instance:u32)->Vertex{
  let corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
  return vertex(instance,corners[i]);
}
@fragment fn fragment(v:Vertex)->@location(0) vec4f {
  let r=dot(v.uv,v.uv);if(r>1.0){discard;}
  return vec4f(v.color.rgb*(1.0-r*0.65),v.color.a);
}
`;
