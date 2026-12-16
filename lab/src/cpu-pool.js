import {W,H,INVALID,TYPE,hash32,random32,clamp,seedParticle,preparedShapes,hasSource,ExperimentRuntime,evolveExperiment,populationPolicy,pointSegment} from './common.js';

// CPU reference: immediate swap removal, dense payloads, reusable generational IDs.
// Each epoch builds the field before changing the particle population.
export class CPUPool {
  constructor(capacity,settings,shapes) {
    if(!Number.isInteger(capacity)||capacity<1||capacity>10000000)throw new RangeError('Invalid CPU capacity');
    this.experiment=new ExperimentRuntime(settings);settings=this.experiment.prepare(settings);
    this.capacity=capacity;
    this.state=new Float32Array(capacity*4);
    this.ids=new Uint32Array(capacity);
    this.sparse=new Uint32Array(capacity).fill(INVALID);
    this.generation=new Uint32Array(capacity).fill(1);
    this.free=new Uint32Array(capacity);
    this.grid=new Uint32Array(settings.gridW*settings.gridH);
    this.n=0;this.freeCount=capacity;this.retired=0;this.stepIndex=0;this.time=0;
    this.birthRemainder=0;this.totalBorn=0;this.totalDead=0;
    this.tmp=new Float64Array(4);this.fieldScratch=new Float64Array(3);this.accScratch=new Float64Array(2);
    for(let i=0;i<capacity;i++)this.free[i]=capacity-1-i;
    const emitters=shapes.filter(x=>x.type===TYPE.SOURCE);
    const initial=hasSource(settings,shapes)?Math.floor(capacity*settings.fill):0;
    for(let i=0;i<initial;i++)this.insert(settings,emitters,true);
  }
  insert(s,emitters,initial=false) {
    if(!this.freeCount||(!s.demo&&!emitters.length&&!s.paint?.enabled))return null;
    const id=this.free[--this.freeCount],d=this.n++;
    this.ids[d]=id;this.sparse[id]=d;
    seedParticle(id,this.generation[id],s,emitters,initial,this.tmp);
    this.state.set(this.tmp,d*4);
    return {id,generation:this.generation[id]};
  }
  contains(h) {return Number.isInteger(h?.id)&&h.id>=0&&h.id<this.capacity&&this.sparse[h.id]!==INVALID&&this.generation[h.id]===h.generation;}
  erase(h) {if(!this.contains(h))return false;this.eraseDense(this.sparse[h.id]);return true;}
  eraseDense(d) {
    const id=this.ids[d],last=--this.n;
    if(d!==last){this.state.copyWithin(d*4,last*4,last*4+4);const moved=this.ids[last];this.ids[d]=moved;this.sparse[moved]=d;}
    this.sparse[id]=INVALID;
    if(this.generation[id]===INVALID)this.retired++;
    else {this.generation[id]++;this.free[this.freeCount++]=id;}
    return id;
  }
  rebuildGrid(s) {
    if(this.grid.length!==s.gridW*s.gridH)this.grid=new Uint32Array(s.gridW*s.gridH);
    this.grid.fill(0);
    for(let i=0;i<this.n;i++) {
      const x=clamp(Math.floor(this.state[4*i]/W*s.gridW),0,s.gridW-1);
      const y=clamp(Math.floor(this.state[4*i+1]/H*s.gridH),0,s.gridH-1);
      this.grid[y*s.gridW+x]++;
    }
  }
  density(x,y,s) {
    x=clamp(x,0,s.gridW-1);y=clamp(y,0,s.gridH-1);
    return this.grid[y*s.gridW+x]/Math.max(1,this.capacity/(s.gridW*s.gridH));
  }
  evolve(d,s,objects) {
    const i=4*d,dt=s.dt/s.substeps;
    if(s.demo){
      // Reuse the numeric scratch without allocating a typed-array view for
      // every particle. This preserves the Float64 evolution / Float32 store.
      this.tmp[0]=this.state[i];this.tmp[1]=this.state[i+1];this.tmp[2]=this.state[i+2];this.tmp[3]=this.state[i+3];
      const alive=evolveExperiment(this.tmp,this.ids[d],s,this.stepIndex,this.fieldScratch,this.accScratch);
      this.state[i]=this.tmp[0];this.state[i+1]=this.tmp[1];this.state[i+2]=this.tmp[2];this.state[i+3]=this.tmp[3];
      return alive&&!(s.turnover>0&&random32((this.ids[d]+Math.imul(this.generation[this.ids[d]],977)+Math.imul(this.stepIndex,1664525))>>>0)<Math.min(1,s.turnover*s.dt));
    }
    let x=this.state[i],y=this.state[i+1],vx=this.state[i+2],vy=this.state[i+3];
    for(let k=0;k<s.substeps;k++) {
      let fx=s.wind,fy=s.gravity,extraDrag=0;
      if(s.fluid){
        const gx=Math.floor(x/W*s.gridW),gy=Math.floor(y/H*s.gridH);
        fx-=clamp(this.density(gx+1,gy,s)-this.density(gx-1,gy,s),-20,20)*s.pressure;
        fy-=clamp(this.density(gx,gy+1,s)-this.density(gx,gy-1,s),-20,20)*s.pressure;
        extraDrag=Math.min(8,this.density(gx,gy,s)*s.viscosity);
      }
      const mx=s.mouse.x-x,my=s.mouse.y-y,md=Math.hypot(mx,my);
      if(s.mouse.force&&md<s.mouse.range&&md>0.01){const f=s.mouse.force*(1-md/s.mouse.range)/md;fx+=mx*f;fy+=my*f;}
      const damp=Math.exp(-(s.drag+extraDrag)*dt);
      vx=(vx+fx*dt)*damp;vy=(vy+fy*dt)*damp;
      const speed=Math.hypot(vx,vy);if(speed>1400){vx*=1400/speed;vy*=1400/speed;}
      const ox=x,oy=y;x+=vx*dt;y+=vy*dt;
      if(s.eraser?.enabled&&pointSegment(s.eraser.x,s.eraser.y,ox,oy,x,y)<s.eraser.r)return false;
      for(const o of objects) {
        if(o.type===TYPE.SOURCE)continue;
        const [ax,ay,bx,by]=o.ends;
        const sx=bx-ax,sy=by-ay,sl=sx*sx+sy*sy,rad=o.r+s.radius;
        let qx,qy,t=0;
        if(o.type===TYPE.CIRCLE){qx=o.x1;qy=o.y1;}
        else {t=clamp(((x-ax)*sx+(y-ay)*sy)/(sl||1),0,1);qx=ax+t*sx;qy=ay+t*sy;}
        let dx=x-qx,dy=y-qy,dist=Math.hypot(dx,dy),hit=dist<rad;
        // Swept line crossing catches fast particles traversing a thin segment.
        if(!hit&&o.type!==TYPE.CIRCLE&&sl>1){
          const len=Math.sqrt(sl),nx=-sy/len,ny=sx/len;
          const a=(ox-ax)*nx+(oy-ay)*ny,b=(x-ax)*nx+(y-ay)*ny;
          const sign=a>=0?1:-1;
          if(a*sign>rad&&b*sign<=rad){
            const f=(a-sign*rad)/(a-b),hx=ox+(x-ox)*f,hy=oy+(y-oy)*f;
            const u=((hx-ax)*sx+(hy-ay)*sy)/sl;
            if(u>=0&&u<=1){x=hx;y=hy;dx=nx*sign;dy=ny*sign;dist=1;hit=true;qx=ax+u*sx;qy=ay+u*sy;}
          }
        }
        if(!hit)continue;
        if(o.type===TYPE.DRAIN)return false;
        if(dist<0.0001){dx=0;dy=-1;dist=1;}
        const nx=dx/dist,ny=dy/dist;
        x=qx+nx*(rad+0.05);y=qy+ny*(rad+0.05);
        let wx=0,wy=0;
        if(o.type===TYPE.ROTOR){wx=-(qy-o.y1)*o.speed;wy=(qx-o.x1)*o.speed;}
        let rx=vx-wx,ry=vy-wy,normal=rx*nx+ry*ny;
        if(normal<0){rx-=nx*normal*(1+s.bounce);ry-=ny*normal*(1+s.bounce);}
        vx=rx*0.99+wx;vy=ry*0.99+wy;
      }
      if(x<s.radius){x=s.radius;vx=Math.abs(vx)*s.bounce;}
      if(x>W-s.radius){x=W-s.radius;vx=-Math.abs(vx)*s.bounce;}
      if(y>H+20||y<-100)return false;
    }
    const id=this.ids[d];
    if(s.turnover>0 && random32((id+Math.imul(this.generation[id],977)+Math.imul(this.stepIndex,1664525))>>>0)<Math.min(1,s.turnover*s.dt))return false;
    this.state[i]=x;this.state[i+1]=y;this.state[i+2]=vx;this.state[i+3]=vy;
    return true;
  }
  step(s,shapes,overrideBirths=null) {
    const start=performance.now();s=this.experiment.prepare({...s,holes:shapes.filter(o=>o.type===TYPE.BLACKHOLE)},true);
    if(s.fluid&&!s.demo)this.rebuildGrid(s);
    const objects=preparedShapes(shapes,this.time+s.dt),emitters=objects.filter(o=>o.type===TYPE.SOURCE);
    let d=0,dead=0;
    const {limit:target,topUp}=populationPolicy(s,this.capacity);
    while(this.n>target){this.eraseDense(this.n-1);dead++;}
    while(d<this.n){if(this.evolve(d,s,objects))d++;else {this.eraseDense(d);dead++;}}
    const request=(s.demo?0:s.flow)*this.capacity*s.dt+this.birthRemainder;
    let desired=topUp?Math.max(0,target-this.n):(overrideBirths??(s.spawnCount>0?s.spawnCount:s.demo?0:Math.floor(request)));this.birthRemainder=request-Math.floor(request);
    if(!s.demo&&!emitters.length&&!s.paint?.enabled)desired=0;
    const births=Math.max(0,Math.min(this.freeCount,desired,target-this.n));
    for(let j=0;j<births;j++)this.insert(s,emitters,false);
    this.time+=s.dt;this.stepIndex++;this.totalBorn+=births;this.totalDead+=dead;
    return {active:this.n,free:this.freeCount,retired:this.retired,born:births,dead,rejected:desired-births,computeMs:performance.now()-start,time:this.time,visited:this.n+dead,cores:s.demo===2?s.cores:null};
  }
  renderData(s,reuse=null) {
    const stride=Math.max(1,Math.ceil(this.n/s.drawLimit));
    const count=s.renderMode==='off'?0:Math.ceil(this.n/stride);
    const data=reuse&&reuse.byteLength>=count*16?new Float32Array(reuse,0,count*4):new Float32Array(count*4);
    if(stride===1)data.set(this.state.subarray(0,count*4));
    else for(let j=0;j<count;j++){const i=j*stride*4;data[4*j]=this.state[i];data[4*j+1]=this.state[i+1];data[4*j+2]=this.state[i+2];data[4*j+3]=this.state[i+3];}
    let tags=null;
    if(s.demo===2){tags=new Float32Array(count);for(let j=0;j<count;j++)tags[j]=hash32(this.ids[j*stride])&1;}
    return {data,count,stride,tags};
  }
  check() {
    if(this.n+this.freeCount+this.retired!==this.capacity)throw Error('Count conservation failed');
    const seen=new Set();
    for(let i=0;i<this.n;i++){const id=this.ids[i];if(seen.has(id)||this.sparse[id]!==i)throw Error('Live inverse map failed');seen.add(id);}
    for(let i=0;i<this.freeCount;i++){const id=this.free[i];if(seen.has(id)||this.sparse[id]!==INVALID)throw Error('Free ID invariant failed');seen.add(id);}
    return true;
  }
}
