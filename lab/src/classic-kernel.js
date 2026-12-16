// Immutable global-neighborhood step. Each invocation owns exactly one output.
// CPU workers, WebGL2 and WebGPU evaluate the same directed Jacobi rule.
export function classicStep(job) {
  const {data,head,next,aggregate,ids,start=0,end=data.length/4,cols,rows,cell,radius,mode,dt,time,mouse,budget=256}=job;
  const out=job.reuse&&job.reuse.byteLength>=(end-start)*24?new Float32Array(job.reuse,0,(end-start)*6):new Float32Array((end-start)*6);let checks=0,clipped=0;
  for(let i=start;i<end;i++){
    const a=4*i,x=data[a],y=data[a+1],vx=data[a+2],vy=data[a+3];
    let fx=0,fy=0,cx=0,cy=0,tested=0,cut=0;
    const gx=Math.max(0,Math.min(cols-1,Math.floor(x/cell))),gy=Math.max(0,Math.min(rows-1,Math.floor(y/cell)));
    if(mode===3){
      let count=0,sx=0,sy=0,svx=0,svy=0,rx=0,ry=0;
      for(let yy=Math.max(0,gy-1);yy<=Math.min(rows-1,gy+1);yy++)for(let xx=Math.max(0,gx-1);xx<=Math.min(cols-1,gx+1);xx++){
        tested++;const q=(yy*cols+xx)*8,n=aggregate[q+4];if(!n)continue;
        count+=n;sx+=aggregate[q];sy+=aggregate[q+1];svx+=aggregate[q+2];svy+=aggregate[q+3];
        const dx=x-aggregate[q]/n,dy=y-aggregate[q+1]/n,strength=Math.min(32,n)/(dx*dx+dy*dy+9);rx+=dx*strength;ry+=dy*strength;
      }
      const dx=x-800-Math.sin(time*.13)*90,dy=y-450-Math.cos(time*.11)*45,r=Math.hypot(dx,dy)+1;
      const group=ids[i]%3,dir=group===1?-1:1,speed=55+group*12;
      fx=(-dy/r*speed*dir+Math.sin(y*.022+time*.32)*12-vx)*.7;
      fy=(dx/r*speed*dir+Math.cos(x*.02-time*.29)*12-vy)*.7;
      if(count>1){fx+=(svx/count-vx)*.38+(sx/count-x)*.035+rx*1.7;fy+=(svy/count-vy)*.38+(sy/count-y)*.035+ry*1.7;}
      fx+=(x<120?120-x:x>1480?1480-x:0)*.4;fy+=(y<100?100-y:y>800?800-y:0)*.4;
    }else{
      outer:for(let yy=Math.max(0,gy-1);yy<=Math.min(rows-1,gy+1);yy++)for(let xx=Math.max(0,gx-1);xx<=Math.min(cols-1,gx+1);xx++){
        for(let j=head[yy*cols+xx];j>=0;j=next[j]){if(i===j)continue;if(tested>=budget){cut=1;break outer;}tested++;
          let dx=data[4*j]-x,dy=data[4*j+1]-y,dd=dx*dx+dy*dy;if(dd>=4*radius*radius)continue;
          const d=Math.sqrt(dd);if(d<1e-6){dx=ids[i]<ids[j]?1:-1;dy=0;}else{dx/=d;dy/=d;}
          const approach=(data[4*j+2]-vx)*dx+(data[4*j+3]-vy)*dy;
          if(approach<0){fx+=.98*approach*dx;fy+=.98*approach*dy;}
          const k=Math.max(0,2*radius-d-.005)*.36;cx-=dx*k;cy-=dy*k;
        }
      }
    }
    let ux=vx+fx*(mode===3?dt:1),uy=vy+fy*(mode===3?dt:1);
    const mx=mouse.x-x,my=mouse.y-y,md=Math.hypot(mx,my);
    if(mouse.force&&md<mouse.range&&md>.01){const f=mouse.force*(1-md/mouse.range)/md*dt;ux+=mx*f;uy+=my*f;}
    const speed=Math.hypot(ux,uy);const maxSpeed=mouse.force?900:220;if(speed>maxSpeed){ux*=maxSpeed/speed;uy*=maxSpeed/speed;}
    let px=x+ux*dt+Math.max(-radius,Math.min(radius,cx)),py=y+uy*dt+Math.max(-radius,Math.min(radius,cy));
    if(px<radius){px=radius;ux=Math.abs(ux);}if(px>1600-radius){px=1600-radius;ux=-Math.abs(ux);}
    if(py<radius){py=radius;uy=Math.abs(uy);}if(py>900-radius){py=900-radius;uy=-Math.abs(uy);}
    const o=(i-start)*6;out[o]=px;out[o+1]=py;out[o+2]=ux;out[o+3]=uy;out[o+4]=tested;out[o+5]=cut;checks+=tested;clipped+=cut;
  }
  return {out,checks,clipped};
}
export function classicGrid(data,n,mode,radius,reuse=null){
  const cell=mode===3?32:radius*2.05,cols=Math.ceil(1600/cell),rows=Math.ceil(900/cell);
  const cells=cols*rows,ag=mode===3?cells*8:8;
  const head=reuse?.head?.length===cells?reuse.head:new Int32Array(cells),next=reuse?.next?.length>=n?reuse.next.subarray(0,n):new Int32Array(n),aggregate=reuse?.aggregate?.length===ag?reuse.aggregate:new Float32Array(ag);
  head.fill(-1);aggregate.fill(0);
  for(let i=0;i<n;i++){
    const x=data[4*i],y=data[4*i+1],g=Math.max(0,Math.min(rows-1,Math.floor(y/cell)))*cols+Math.max(0,Math.min(cols-1,Math.floor(x/cell)));
    next[i]=head[g];head[g]=i;
    if(mode===3){const q=g*8;aggregate[q]+=x;aggregate[q+1]+=y;aggregate[q+2]+=data[4*i+2];aggregate[q+3]+=data[4*i+3];aggregate[q+4]++;}
  }
  return {head,next,aggregate,cols,rows,cell};
}
export const CLASSIC_GLSL=`#version 300 es
precision highp float;precision highp int;
uniform highp sampler2D particles,ag0,ag1;uniform highp isampler2D heads,links;uniform highp usampler2D identity;
uniform vec4 grid,sim,pointer;uniform int beginIndex,limitChecks;out vec4 updated;out vec2 work;
ivec2 coord(int i){return ivec2(i%2048,i/2048);}vec4 getp(int i){return texelFetch(particles,coord(i),0);}uint getid(int i){return texelFetch(identity,coord(i),0).r;}
void main(){
 int i=gl_VertexID+beginIndex,cols=int(grid.x),rows=int(grid.y);float cell=grid.z,radius=grid.w,dt=sim.y,time=sim.z;int mode=int(sim.x);
 vec4 p=getp(i);vec2 f=vec2(0),correction=vec2(0);int tests=0;bool cut=false;
 ivec2 g=clamp(ivec2(floor(p.xy/cell)),ivec2(0),ivec2(cols-1,rows-1));
 if(mode==3){
 vec4 sums=vec4(0);float count=0.;vec2 repel=vec2(0);
 for(int yy=-1;yy<=1;yy++)for(int xx=-1;xx<=1;xx++){ivec2 c=g+ivec2(xx,yy);if(any(lessThan(c,ivec2(0)))||c.x>=cols||c.y>=rows)continue;tests++;
 int q=c.y*cols+c.x;vec4 a=texelFetch(ag0,coord(q),0);float n=texelFetch(ag1,coord(q),0).x;if(n==0.)continue;sums+=a;count+=n;vec2 d=p.xy-a.xy/n;repel+=d*min(32.,n)/(dot(d,d)+9.);}
 vec2 d=p.xy-vec2(800.+sin(time*.13)*90.,450.+cos(time*.11)*45.);float r=length(d)+1.;uint group=getid(i)%3u;float direction=group==1u?-1.:1.,speed=55.+float(group)*12.;
 f=(vec2(-d.y,d.x)/r*speed*direction+vec2(sin(p.y*.022+time*.32),cos(p.x*.02-time*.29))*12.-p.zw)*.7;
 if(count>1.)f+=(sums.zw/count-p.zw)*.38+(sums.xy/count-p.xy)*.035+repel*1.7;
 f+=vec2(p.x<120.?120.-p.x:p.x>1480.?1480.-p.x:0.,p.y<100.?100.-p.y:p.y>800.?800.-p.y:0.)*.4;
 }else{
 for(int yy=-1;yy<=1;yy++){if(cut)break;for(int xx=-1;xx<=1;xx++){if(cut)break;ivec2 c=g+ivec2(xx,yy);if(any(lessThan(c,ivec2(0)))||c.x>=cols||c.y>=rows)continue;
 int j=texelFetch(heads,coord(c.y*cols+c.x),0).r;
 for(int k=0;k<4096;k++){if(j<0)break;int other=j;j=texelFetch(links,coord(j),0).r;if(other==i)continue;if(tests>=limitChecks){cut=true;break;}tests++;
 vec4 b=getp(other);vec2 delta=b.xy-p.xy;float dd=dot(delta,delta);if(dd>=4.*radius*radius)continue;float distance=length(delta);vec2 normal=distance<.000001?vec2(getid(i)<getid(other)?1.:-1.,0):delta/distance;
 float approach=dot(b.zw-p.zw,normal);if(approach<0.)f+=.98*approach*normal;correction-=normal*max(0.,2.*radius-distance-.005)*.36;
 }}}
 }
 vec2 v=p.zw+f*(mode==3?dt:1.);vec2 delta=pointer.xy-p.xy;float md=length(delta);if(pointer.z!=0.&&md<pointer.w&&md>.01)v+=delta*pointer.z*(1.-md/pointer.w)/md*dt;
 float speed=length(v),maxSpeed=pointer.z!=0.?900.:220.;if(speed>maxSpeed)v*=maxSpeed/speed;vec2 q=p.xy+v*dt+clamp(correction,vec2(-radius),vec2(radius));
 if(q.x<radius){q.x=radius;v.x=abs(v.x);}if(q.x>1600.-radius){q.x=1600.-radius;v.x=-abs(v.x);}if(q.y<radius){q.y=radius;v.y=abs(v.y);}if(q.y>900.-radius){q.y=900.-radius;v.y=-abs(v.y);}
 updated=vec4(q,v);work=vec2(float(tests),cut?1.:0.);gl_Position=vec4(0);}
`;
export const CLASSIC_WGSL=`
struct Params { grid:vec4f, sim:vec4f, mouse:vec4f, range:vec4u }
struct Row { value:vec4f, work:vec4f }
@group(0) @binding(0) var<storage,read> data:array<vec4f>;
@group(0) @binding(1) var<storage,read> heads:array<i32>;
@group(0) @binding(2) var<storage,read> links:array<i32>;
@group(0) @binding(3) var<storage,read> aggregates:array<vec4f>;
@group(0) @binding(4) var<storage,read> identity:array<u32>;
@group(0) @binding(5) var<storage,read_write> output:array<Row>;
@group(0) @binding(6) var<uniform> u:Params;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3u){
 let local=gid.x;if(local>=u.range.y){return;}let i=local+u.range.x;
 let cols=i32(u.grid.x);let rows=i32(u.grid.y);let radius=u.grid.w;let dt=u.sim.y;let time=u.sim.z;let mode=u.sim.x;
 let p=data[i];var f=vec2f(0);var correction=vec2f(0);var tests=0u;var cut=false;
 let g=clamp(vec2i(floor(p.xy/u.grid.z)),vec2i(0),vec2i(cols-1,rows-1));
 if(mode==3.0){
 var sums=vec4f(0);var count=0.0;var repel=vec2f(0);
 for(var yy=-1;yy<=1;yy++){for(var xx=-1;xx<=1;xx++){
 let c=g+vec2i(xx,yy);if(any(c<vec2i(0))||c.x>=cols||c.y>=rows){continue;}tests++;
 let q=u32(c.y*cols+c.x);let a=aggregates[q*2u];let n=aggregates[q*2u+1u].x;if(n==0.0){continue;}sums+=a;count+=n;let d=p.xy-a.xy/n;repel+=d*min(32.0,n)/(dot(d,d)+9.0);
 }}
 let d=p.xy-vec2f(800.0+sin(time*0.13)*90.0,450.0+cos(time*0.11)*45.0);let r=length(d)+1.0;let group=identity[i]%3u;let dir=select(1.0,-1.0,group==1u);let speed=55.0+f32(group)*12.0;
 f=(vec2f(-d.y,d.x)/r*speed*dir+vec2f(sin(p.y*0.022+time*0.32),cos(p.x*0.02-time*0.29))*12.0-p.zw)*0.7;
 if(count>1.0){f+=(sums.zw/count-p.zw)*0.38+(sums.xy/count-p.xy)*0.035+repel*1.7;}
 if(p.x<120.0){f.x+=(120.0-p.x)*0.4;}if(p.x>1480.0){f.x+=(1480.0-p.x)*0.4;}if(p.y<100.0){f.y+=(100.0-p.y)*0.4;}if(p.y>800.0){f.y+=(800.0-p.y)*0.4;}
 }else{
 for(var yy=-1;yy<=1;yy++){if(cut){break;}for(var xx=-1;xx<=1;xx++){if(cut){break;}
 let c=g+vec2i(xx,yy);if(any(c<vec2i(0))||c.x>=cols||c.y>=rows){continue;}
 var j=heads[u32(c.y*cols+c.x)];loop{
 if(j<0){break;}let other=u32(j);j=links[other];if(other==i){continue;}if(tests>=u.range.z){cut=true;break;}tests++;
 let b=data[other];let delta=b.xy-p.xy;let dd=dot(delta,delta);if(dd>=4.0*radius*radius){continue;}let distance=length(delta);var normal=vec2f(select(-1.0,1.0,identity[i]<identity[other]),0);
 if(distance>=0.000001){normal=delta/distance;}let approach=dot(b.zw-p.zw,normal);if(approach<0.0){f+=0.98*approach*normal;}correction-=normal*max(0.0,2.0*radius-distance-0.005)*0.36;
 }}}
 }
 var v=p.zw+f*select(1.0,dt,mode==3.0);let delta=u.mouse.xy-p.xy;let md=length(delta);if(u.mouse.z!=0.0&&md<u.mouse.w&&md>0.01){v+=delta*u.mouse.z*(1.0-md/u.mouse.w)/md*dt;}
 let speed=length(v);let maxSpeed=select(220.0,900.0,u.mouse.z!=0.0);if(speed>maxSpeed){v*=maxSpeed/speed;}var q=p.xy+v*dt+clamp(correction,vec2f(-radius),vec2f(radius));
 if(q.x<radius){q.x=radius;v.x=abs(v.x);}if(q.x>1600.0-radius){q.x=1600.0-radius;v.x=-abs(v.x);}if(q.y<radius){q.y=radius;v.y=abs(v.y);}if(q.y>900.0-radius){q.y=900.0-radius;v.y=-abs(v.y);}
 output[local].value=vec4f(q,v);output[local].work=vec4f(f32(tests),select(0.0,1.0,cut),0,0);
}
`;
