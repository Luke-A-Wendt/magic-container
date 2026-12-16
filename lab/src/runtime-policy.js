// These are conservative starting / recovery decisions, not hardware limits.
// The sole population ceiling remains the one selected in the player.
export function warmPopulation({capacity,coarse=false,target=30,mode,demo,workers=0,gpuKind=null,share=.15,measurement=null}){
  const low=Math.min(capacity,1000),high=Math.min(capacity,coarse?32000:250000);
  let count=Math.min(capacity,coarse?12000:50000);
  const winner=measurement?.winner;
  const sameWorkers=!['cpu','hybrid'].includes(mode)||winner?.workers===workers;
  const sameGPU=mode!=='hybrid'||(winner?.gpuKind===gpuKind&&Math.abs((winner?.share??.15)-share)<1e-9);
  if(measurement?.scene===demo&&winner?.mode===mode&&sameWorkers&&sameGPU&&winner.ok&&Number.isFinite(winner.p90)&&winner.p90>0&&measurement.population>0){
    // A progressive calibration has already rendered this population within
    // budget. Start near that actual measurement instead of the old 250K
    // extrapolation guard; it is still bounded by the one applied ceiling.
    if(winner.confirmedCount>0&&winner.p90<=(1000/target)*.94){
      return Math.max(low,Math.min(capacity,Math.floor(winner.confirmedCount*.94)));
    }
    // Extrapolation only provides a head start. Completed-frame feedback then
    // searches upward or downward; no assumption of linear scaling is retained.
    count=Math.floor(measurement.population*(1000/target)*.45/winner.p90);
  }
  return Math.max(low,Math.min(high,count));
}

export function restartPopulation({capacity,autoEnabled,autoTarget,active,coarse=false}){
  const requested=autoEnabled?autoTarget:active;
  return Math.max(1,Math.min(capacity,Math.floor(requested>0?requested:coarse?12000:50000)));
}

export function recoverPopulation({enabled,count,min,max,target,workMs}){
  if(!enabled||!Number.isFinite(workMs)||workMs<Math.max(250,4000/target)||count<=min)return null;
  const fit=Math.floor(count*(1000/target)*.65/Math.max(1,workMs));
  return Math.max(min,Math.min(max,Math.floor(count*.5),fit));
}

export function fallbackProfiles(record,choice=null){
  const rows=record?.results||[],eligible=record?.eligibleProfiles||rows.filter(r=>r.ok);
  const permitted=new Set(eligible.map(p=>p.id)),used=new Set();
  const measured=rows.filter(r=>r.ok&&permitted.has(r.id)).sort((a,b)=>(b.confirmedCount||0)-(a.confirmedCount||0)||a.p90-b.p90);
  const untested=eligible.filter(p=>!rows.some(r=>r.id===p.id&&!r.reason?.includes('interrupted')));
  // An interrupted probe still tries compatible GPU paths before CPU. Within
  // untested CPU profiles, prefer one owner for a prompt, predictable fallback.
  // Failed or memory-ineligible candidates must never re-enter this list.
  untested.sort((a,b)=>(a.mode==='cpu'&&a.workers===1?-1:0)-(b.mode==='cpu'&&b.workers===1?-1:0));
  const priority=p=>p&&(p.mode==='gpu'||p.mode==='webgl')?0:p?.mode==='cpu'?1:2;
  return [choice,...measured,...untested].sort((a,b)=>priority(a)-priority(b)).filter(p=>{
    if(!p||p.software||!permitted.has(p.id)||used.has(p.mode))return false;
    used.add(p.mode);return true;
  });
}
