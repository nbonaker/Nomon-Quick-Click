import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Rejection sampling preserves every valid original draw, independent of policy.
export function cleanTiming(profile,excluded) {
 return clickSampler(profile.sessions.flatMap(s=>s.selected_offset_ms),excluded);
}
export function clickSampler(values,excluded) {
 const reject=new Set(excluded);
 assert(reject.size===excluded.length && excluded.every(i=>Number.isInteger(i)&&i>=0&&i<values.length));
 assert(reject.size<values.length);
 return (seed,word,attempt,role)=>{
   const label=['nomon-first-v1',String(seed),word,attempt,role];
   for(let k=0;k<100;k++){
     const key=k?[...label,'replacement',k]:label;
     const u=(createHash('sha256').update(JSON.stringify(key)).digest().readUInt32BE(0)+.5)/4294967296;
     const index=Math.floor(values.length*u);
     if(!reject.has(index))return values[index]/1000;
   }
   throw Error('No eligible draw');
 };
}
