import assert from 'node:assert/strict';
import {writeFileSync,renameSync} from 'node:fs';
import {users} from './input.mjs';
import {empty,add} from './trial.mjs';

export function write(path,data){
    writeFileSync(path+'.tmp',typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
    renameSync(path+'.tmp',path);
}
function csv(path,rows){
    if(!rows.length){write(path,'');return;}
    const headers=Object.keys(rows[0]);
    const values=rows.map(row=>headers.map(k=>row[k]).join(','));
    write(path,[headers.join(','),...values].join('\n')+'\n');
}
function metrics(arm,user,t){
    return {family:arm.family,id:arm.id,layouts:arm.layouts.join('|'),user,phrases:t.phrases,
        wpm:t.chars*12/t.seconds,wer_pct:100*t.errors/t.referenceWords,
        exact_pct:100*t.exact/t.phrases,reference_wpm:t.referenceChars*12/t.seconds,
        errors:t.errors,words:t.referenceWords,seconds:t.seconds,
        presses_per_phrase:t.presses/t.phrases,retries_per_phrase:t.retries/t.phrases,
        undos_per_phrase:t.undos/t.phrases,misses_per_phrase:t.misses/t.phrases,
        abandoned_per_phrase:t.abandoned/t.phrases};
}

// Preserve ties. A point is dominated if another is at least as good on
// both measures and strictly better on at least one, within the same family.
export function frontier(rows){
    return rows.filter(x=>!rows.some(y=>x.family===y.family && x.user===y.user &&
        y.wpm>=x.wpm && y.wer_pct<=x.wer_pct && (y.wpm>x.wpm || y.wer_pct<x.wer_pct)));
}

export function report(plan,db,dir){
    const perUser=[],shared=[],unresolved=[];
    const select=db.prepare('SELECT user,rep,block,totals FROM blocks WHERE arm=? ORDER BY user,rep,block');
    const expected=plan.jobs.reduce((n,j)=>n+j.phrases.length,0)/users.length;
    let processed=0;
    for(const arm of plan.arms){
        const sums=new Map(users.map(u=>[u,empty()]));
        let blocks=0;
        for(const {user,rep,block,totals} of select.iterate(arm.id)){
            blocks++;
            const result=JSON.parse(totals);
            if(result.failure)unresolved.push({id:arm.id,user,rep,block,...result.failure});
            else add(sums.get(user),result);
        }
        if(blocks!==plan.jobs.length)continue;
        processed++;
        const all=empty();
        const individual=users.filter(u=>sums.get(u).phrases===expected).map(u=>{
            const totals=sums.get(u);
            add(all,totals);
            return metrics(arm,u,totals);
        });
        perUser.push(...individual);
        if(individual.length!==users.length)continue;
        assert(individual.every(r=>r.words===individual[0].words));
        const aggregate=metrics(arm,'shared',all);
        for(const field of ['wpm','reference_wpm']){
            aggregate[field]=individual.reduce((n,row)=>n+row[field],0)/users.length;
        }
        shared.push(aggregate);
    }
    write(dir+'/unresolved.json',unresolved);
    if(!processed){console.log('No fully processed configurations yet.');return;}
    const best=frontier([...shared,...perUser]);
    csv(dir+'/shared.csv',shared);
    csv(dir+'/profiles.csv',perUser);
    csv(dir+'/frontiers.csv',best);
    const complete=processed===plan.arms.length;
    if(complete && plan.stage==='screen'){
        write(dir+'/finalists.json',{version:plan.version,ids:[...new Set(best.map(r=>r.id))]});
    }
    console.log('Reported',shared.length,'shared configurations,',unresolved.length,'unresolved blocks in',dir);
}
