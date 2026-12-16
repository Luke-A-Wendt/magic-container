// Explicit buffer allowances, not estimates of free RAM or VRAM. Storage grows
// only after completed frames demonstrate headroom at the current reservation.
export function automaticBufferBudget({coarse=false,deviceMemory=0}={}) {
  const reported=Number(deviceMemory);
  const mib=Number.isFinite(reported)&&reported>0
    ? Math.max(coarse?64:128,Math.min(coarse?256:1024,reported*(coarse?32:128)))
    : coarse?128:512;
  return mib*1048576;
}

export function capacityWithinBudget({maximum,budgetBytes,bytesFor}) {
  if(!Number.isFinite(maximum)||!Number.isFinite(budgetBytes)||budgetBytes<=0)return 0;
  let low=0,high=Math.max(0,Math.floor(maximum));
  while(low<high){
    const mid=low+Math.ceil((high-low)/2),bytes=bytesFor(mid);
    if(Number.isFinite(bytes)&&bytes<=budgetBytes)low=mid;else high=mid-1;
  }
  return low;
}

export function nextAutomaticCapacity({capacity,active,count,fps,workMs,target,maximum}) {
  if(![capacity,active,count,fps,workMs,target,maximum].every(Number.isFinite)||capacity<1||target<=0)return null;
  if(count<capacity||active<capacity*.98||fps<target*.96||workMs<0||workMs>=1000/target*.94)return null;
  const next=Math.min(Math.floor(maximum),Math.ceil(capacity*1.6/1024)*1024);
  return next>capacity?next:null;
}
