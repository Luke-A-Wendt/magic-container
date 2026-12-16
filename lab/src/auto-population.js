// A deterministic, independently tested feedback controller. It changes population,
// never resolution, substeps, draw budgets, or the chosen physics behind your back.
export class AutoPopulation {
  constructor(){this.reset();}
  reset(){this.samples=[];this.elapsed=0;this.status='Warming up';this.lastDecision=null;}
  observe({intervalMs,workMs,count,min,max,target}){
    if(![intervalMs,workMs,count,min,max,target].every(Number.isFinite)||intervalMs<=0||workMs<0||target<=0)return null;
    const lo=Math.max(1,Math.floor(min)),hi=Math.max(lo,Math.floor(max));
    count=Math.min(hi,Math.max(lo,Math.floor(count)));
    this.samples.push({intervalMs,workMs});this.elapsed+=intervalMs;
    if(this.samples.length<4||this.elapsed<950)return null;
    const samples=this.samples;this.samples=[];this.elapsed=0;
    const fps=1000*samples.length/samples.reduce((a,b)=>a+b.intervalMs,0);
    const costs=samples.map(x=>x.workMs).sort((a,b)=>a-b);
    const work=costs[Math.floor((costs.length-1)*.90)],budget=1000/target;
    let next=count,status;
    if(fps<target*.93||work>budget){
      const factor=Math.max(.50,Math.min(.95,Math.min(fps/target,budget*.94/Math.max(.01,work))*.98));
      next=Math.max(lo,Math.floor(count*factor));
      status=next<count?'Reducing load':`At minimum · ${target} FPS not reached`;
    }else if(fps>=target*.96&&work<budget*.94){
      const growth=work<budget*.30?1.60:work<budget*.50?1.30:work<budget*.75?1.14:work<budget*.88?1.05:1.015;
      next=Math.min(hi,Math.max(count+128,Math.ceil(count*growth)));
      status=next>count?'Adding particles':'At maximum · target met';
    }else status=fps>=target*.93?'FPS budget reached · holding population':'Settling';
    this.status=status;
    return this.lastDecision={count:next,previous:count,fps,p90WorkMs:work,status,samples:samples.length};
  }
}

// Accumulate deadlines instead of rounding every frame up to the next refresh.
// For example, 60 FPS on a 144 Hz display alternates refresh intervals rather
// than accidentally being capped at 48 FPS. No catch-up storm after a long stall.
export class FramePacer {
  constructor(){this.reset();}
  reset(){this.next=0;}
  ready(now,fps){
    const period=1000/fps;
    if(now+0.5<this.next)return false;
    if(this.next===0)this.next=now;
    this.next+=period;
    if(this.next<now-period)this.next=now+period;
    return true;
  }
}
