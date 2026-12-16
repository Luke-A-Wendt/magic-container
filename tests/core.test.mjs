import assert from 'node:assert/strict';
import {MagicContainer,smokeTest} from '../implementations/magic_container.js';
assert.equal(smokeTest(),true);
let seed=1234;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const pool=new MagicContainer(256),model=new Map();let checks=0;
for(let i=0;i<50000;i++){
 if((random()<.56&&pool.size<pool.capacity)||!pool.size){const id=pool.insert(i);model.set(id,i);}else{const id=[...model.keys()][Math.floor(random()*model.size)];assert.equal(pool.erase(id),true);model.delete(id);}
 assert.equal(pool.size,model.size);pool.assertInvariants();for(const [id,v]of model)assert.equal(pool.get(id),v);checks++;
}
console.log(JSON.stringify({ok:true,operations:checks,suite:'renamed JavaScript MagicContainer',cases:['insert','erase','identity','full inverse map','raw ID reuse']}));
