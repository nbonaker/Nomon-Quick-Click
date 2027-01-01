// The study inputs live outside Git. Planning and unit tests can run before setup.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {clickSampler} from './click-sampler.mjs';

export const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const read = file => JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
export const users=Object.freeze(read('./profiles.json'));
const {url,worker}=read('server.json');
export const server=url;
export const ref=[worker.server_version,worker.textslinger_version,worker.textslinger_code_sha256,
    worker.torch_version,worker.constructor,worker.word_config,worker.character_config];
export const recognitionMs=200;
export const prepSamples=16;

const inputFile=new URL('../test-results/layout-optimization/inputs.json',import.meta.url);
export const hasInputs=existsSync(inputFile);
const {dev,offsets,ranges,excluded,repeats}=hasInputs?read(inputFile):{};
export const timingHash=hasInputs?hash([offsets,ranges,excluded]):null;
export const repeatHash=repeats?hash(repeats):null;
if(repeatHash)assert.equal(repeatHash,'feb7a57d05af8fb9d088d7067d748d86043b2469c6cf219cbaddcaa1e004a9e6',
    'Unexpected follow-up timings. Check the OSF archive and run npm run sim:prepare.');

// Sample within a profile. Keep the observed offset paired with the interval
// during which the user became ready for this follow-up press.
export function repeatDraw(user,seed,word,attempt,role,press) {
    assert(repeatHash,'Missing follow-up timings. Run npm run sim:prepare.');
    const rows=repeats[user];
    const key=hash(['sureclick-repeat-v1',user,seed,word,attempt,role,press]);
    const i=Math.floor((parseInt(key.slice(0,8),16)+0.5)/4294967296*rows.length);
    const [offset,lo,hi]=rows[i];
    return {offset:offset/1000,lo:lo/1000,hi:hi/1000};
}
export const draws={};
if(hasInputs){
    assert.equal(hash(dev),'f2f0ac41263e593ecbbe0f3e411cc201b29cdd3a7ae4aac42021010bc04005cc',
        'Unexpected development split. Use the original recommended set in its published order.');
    assert.equal(timingHash,'1b0fe10212f778c2b61d8df84ce174c0d52b84b52b9e07cf76bec3570cf59592',
        'Timing data differ from the study. Check the OSF archive and run npm run sim:prepare.');
    for(const user of users)draws[user]=clickSampler(offsets[user],excluded[user]);
}

// Preserve the assignment, block order, phrase order and per-profile seeds
// from the original development schedule. Never use a held-out phrase.
function shuffle(items,key){
    return items.map(x=>[hash(['dev-layout-v1',key,x]),x])
        .sort(([a],[b])=>a.localeCompare(b)).map(([,item])=>item);
}
export function schedule(stage,phrases=dev){
    assert(phrases,'Missing study inputs. Run npm run sim:prepare first.');
    assert(['pilot','screen','confirm'].includes(stage));
    assert.equal(phrases.length,300);
    assert.equal(new Set(phrases.map(p=>p.phrase_id)).size,300);
    const levels=Array.from({length:10},(_,i)=>
        shuffle(phrases.filter(p=>p.difficulty===i+1),['level',i]));
    assert(levels.every(group=>group.length===30));
    const blocks=Array.from({length:30},(_,b)=>levels.map(group=>group[b]));
    const indices=blocks.map((_,i)=>i);
    const screen=new Set(shuffle(indices,['order',1]).slice(0,6));
    const jobs=[];
    for(let replicate=1;replicate<=10;replicate++){
        if(stage==='screen'&&replicate!==2&&replicate!==3)continue;
        if(stage==='pilot'&&replicate!==3)continue;
        for(const b of shuffle(indices,['order',replicate])){
            if(stage==='screen'&&!screen.has(b))continue;
            if(stage==='pilot'&&b!==2)continue;
            const seq=shuffle(blocks[b],['phrase',replicate,b]);
            for(const user of users){
                const paired=seq.map(p=>({...p,seed:hash(['dev-layout-v1',user,replicate,p.phrase_id]).slice(0,24)}));
                jobs.push({user,replicate,block:b+1,phrases:stage==='pilot'?paired.slice(0,2):paired});
            }
        }
    }
    const seeds=jobs.flatMap(j=>j.phrases.map(p=>p.seed));
    assert.equal(new Set(seeds).size,seeds.length);
    return jobs;
}

// Invert the same preparation CDF used by QuickClick. Use stratified quantiles
// for RCS because missing a scan window changes the following actions.
export function scanTiming(user, sample) {
    assert(sample>=0 && sample<prepSamples);
    return {delay:recognitionMs, jitter:draws[user], ready(seed,wi,attempt,intent,kind) {
        const h=createHash('sha256').update('rcs-prep-v1'+JSON.stringify([seed,wi,attempt,intent,kind])).digest();
        const q=((h[4]|1)*sample/prepSamples+(h.readUInt32LE(0)+.5)/4294967296)%1;
        const {time,cdf}=ranges[user][kind];
        let l=0,r=cdf.length-1;
        while(r-l>1){const m=(l+r)>>1;if(cdf[m]<q)l=m;else r=m;}
        return time[l]+(q-cdf[l])/(cdf[r]-cdf[l])*(time[r]-time[l]);
    }};
}
export function distance(a,b){
 const x=a.split(' '),y=b?b.split(' '):[];
 let d=Array.from({length:y.length+1},(_,i)=>i);
 for(const [i,w] of x.entries()){
    const z=[i+1];for(const [j,v] of y.entries())z.push(Math.min(d[j]+Number(v!==w),d[j+1]+1,z[j]+1));d=z;
 }
 return d.at(-1);
}
export function cost(u,letter,g,id,error,delay,immediate){
 // Sum the probabilities of having to skip each earlier turn because the user
 // or the prediction list is not yet ready. The previous key is at time zero.
 const r=ranges[u][letter?'letter':'prediction'],P=g.period;
 const delta=Number((P/2-g.phases[id]*.04+Math.min(0,error)).toFixed(9));
 const onset=immediate?0:delay,first=((delta%P)+P)%P+onset;
 let total=first+Math.max(0,error);
 for(let t=first;t*1000<r.time.at(-1);t+=P){
   if(t<delay-1e-9||t*1000<=r.time[0]){total+=P;continue}
   let i=0,j=r.time.length-1;
   while(j-i>1){const m=(i+j)>>1;if(r.time[m]<=t*1000)i=m;else j=m;}
   const fraction=(t*1000-r.time[i])/(r.time[j]-r.time[i]);
   total+=P*(1-r.cdf[i]-fraction*(r.cdf[j]-r.cdf[i]));
 }
 return total;
}
