import assert from 'node:assert/strict';
import {classicStep,classicGrid} from '../lab/src/classic-kernel.js';
import {random32} from '../lab/src/common.js';
const n=1025,data=new Float32Array(n*4),ids=Uint32Array.from({length:n},(_,i)=>i);let checks=0;
for(let i=0;i<n;i++)data.set([10+random32(i+17)*1580,10+random32(i+31)*880,random32(i+39)*60-30,random32(i+81)*60-30],i*4);
for(const mode of [3,4]){
 const job={data,ids,...classicGrid(data,n,mode,3),radius:3,mode,dt:1/60,time:.4,mouse:{x:800,y:450,range:100,force:0},budget:256,start:0,end:n};
 const reference=classicStep(job);for(let p=1;p<=7;p++){
 const joined=new Float32Array(n*6);for(let owner=0;owner<p;owner++){const start=Math.floor(n*owner/p),end=Math.floor(n*(owner+1)/p);joined.set(classicStep({...job,start,end}).out,start*6);}assert.deepEqual(joined,reference.out);checks++;
 }
 for(const x of reference.out){assert.ok(Number.isFinite(x));checks++;}
}
// Discrete symmetric pair: approaching particles reverse equal-mass velocities.
const pair=new Float32Array([500,450,10,0,505,450,-10,0]);const result=classicStep({data:pair,ids:new Uint32Array([0,1]),...classicGrid(pair,2,4,3),radius:3,mode:4,dt:1/60,time:0,mouse:{force:0,x:0,y:0,range:1},budget:256,start:0,end:2});assert.ok(result.out[2]<0&&result.out[8]>0);checks++;
// Crowded cap reported, never silently shown as exact.
const dense=new Float32Array(400*4);for(let i=0;i<400;i++)dense.set([500,450,0,0],i*4);const capped=classicStep({data:dense,ids:Uint32Array.from({length:400},(_,i)=>i),...classicGrid(dense,400,4,3),radius:3,mode:4,dt:1/60,time:0,mouse:{force:0,x:0,y:0,range:1},budget:64,start:0,end:400});assert.equal(capped.clipped,400);checks++;
console.log(JSON.stringify({ok:true,checks,suite:'global neighborhood CPU partition invariance'}));
