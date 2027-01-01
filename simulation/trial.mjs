import assert from 'node:assert/strict';
import {createOneClickEngine} from '../js/oneclick/engine/index.mjs';
import {simulateQuickClickTrial} from './quickclick.mjs';
import {DEFAULT_RETRIES, RETRY_POLICY, UnresolvedWordError} from '../scripts/word-policy.mjs';
import {draws, cost, distance, scanTiming, prepSamples, recognitionMs, hash} from './input.mjs';
import {simulateScan} from './rcs.mjs';
import {simulateSureClick} from './sureclick.mjs';

export const fields=['phrases','referenceWords','referenceChars','errors','chars','seconds','exact',
    'presses','retries','spellings','undos','misses','requests','abandoned'];
export const empty=()=>Object.fromEntries(fields.map(f=>[f,0]));
export function add(total,row,scale=1){
    for(const f of fields) total[f]+=row[f]*scale;
    return total;
}

function metrics(p,t){
    assert.equal(t.retryPolicy,RETRY_POLICY);
    assert.equal(t.maxRetries,DEFAULT_RETRIES);
    assert.equal(t.errors,distance(p.reference,t.output));
    assert.equal(t.exact,Number(t.output===p.reference));
    assert(t.seconds>0&&Number.isFinite(t.seconds));
    assert.equal(t.chars,t.output.length);
    assert.equal(t.retries,t.words.reduce((n,w)=>n+w.retries,0));
    assert(t.words.every(w=>w.spellingAttempts<=DEFAULT_RETRIES+1));
    return {phrases:1,referenceWords:p.reference.split(' ').length,referenceChars:p.reference.length,
        errors:t.errors,chars:t.chars,seconds:t.seconds,exact:t.exact,presses:t.presses,retries:t.retries,
        spellings:t.words.reduce((n,w)=>n+w.spellingAttempts,0),
        abandoned:t.words.filter(w=>w.abandoned).length,
        undos:t.undos??t.words.reduce((n,w)=>n+w.undos,0),
        misses:t.misses??t.item_misses+t.row_misses,requests:t.requests??t.items};
}

export async function runBlock(arm,job,cache,options) {
    const position={};
    try{
        return await simulateBlock(arm,job,cache,position,options);
    }catch(error){
        if(!(error instanceof UnresolvedWordError))throw error;
        // Later phrases rely on this phrase's final calibration. Mark this
        // block incomplete instead of dropping trials or inventing a reset.
        const failure={...position,reason:error.message};
        return {total:{failure},rows:[failure]};
    }
}

async function simulateBlock(arm,job,cache,position,{trace=false}={}) {
    const {user}=job;
    const rows=[],total=empty();
    let initialDelay,initialKde;
    for(const p of job.phrases){
        const row={phrase_id:p.phrase_id,seed:p.seed,difficulty:p.difficulty};
        Object.assign(position,row);
        if(arm.sureclick){
            const t=await simulateSureClick({phrase:p,user,settings:arm.sureclick,predict:cache.predict,initialKde});
            if(initialKde)assert.deepEqual(t.start,rows.at(-1).end);
            initialKde=t.kde;
            assert.equal(t.requests,t.events.filter(e=>e.winner!==null).length);
            assert.equal(t.presses,t.events.length);
            const m=metrics(p,t);
            add(total,m);
            rows.push({...row,...m,output:t.output,words:t.words,start:t.start,end:t.end,
                eventHash:hash(t.events),...(trace&&{events:t.events})});
        }else if(arm.scan){
            const samples=[];
            for(let i=0;i<prepSamples;i++){
                position.sample=i;
                const actions=trace?[]:null;
                const t=await simulateScan(p,arm.scan,cache.scan,{...scanTiming(user,i),trace:actions});
                const m=metrics(p,t);
                add(total,m,1/prepSamples);
                samples.push({...m,output:t.output,...(trace&&{actions,words:t.words})});
            }
            rows.push({...row,samples});
        }else{
            const engine=createOneClickEngine({...arm.options,phaseSeed:p.seed,initialDelay});
            const t=await simulateQuickClickTrial({engine,user,phrase:p,predict:cache.predict,
                sample:draws[user],cost,distance,recognitionSeconds:recognitionMs/1000});
            assert.deepEqual(t.start,initialDelay??{mu:.05,sigma2:.0144,n_samples:0});
            assert.equal(t.end.n_samples,t.start.n_samples+engine.getSnapshot().typed_versions.length);
            assert.equal(t.presses,t.events.length+t.dismiss);
            assert(t.events.every(e=>e.err===draws[user](p.seed,e.wi,e.attempt,e.draw)));
            assert(Math.abs(t.seconds-t.events.reduce((v,e)=>v+e.dt,0)-.2*t.dismiss)<1e-6);
            initialDelay=t.end;
            const m=metrics(p,t);
            add(total,m);
            rows.push({...row,...m,output:t.output,words:t.words,start:t.start,end:t.end,
                eventHash:hash(t.events),...(trace&&{events:t.events})});
        }
    }
    return {total,rows};
}
