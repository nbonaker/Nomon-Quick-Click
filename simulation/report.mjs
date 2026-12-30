import assert from 'node:assert/strict';
import {writeFileSync,renameSync} from 'node:fs';
import {users,schedule} from './input.mjs';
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

function aggregate(arm,individual,totals){
    const summary=metrics(arm,'shared',totals);
    for(const field of ['wpm','reference_wpm']){
        summary[field]=individual.reduce((n,row)=>n+row[field],0)/individual.length;
    }
    return summary;
}

// The screened choices are frozen. Pool each strategy across the same five
// profiles, without treating a personal setting as a new shared candidate.
export function reportAssignments(plan,db,dir,screenBlocks){
    const unresolved=[],profiles=[],comparison=[];
    const select=db.prepare('SELECT rep,block,totals FROM blocks WHERE arm=? AND user=? ORDER BY rep,block');
    const sums=new Map();
    for(const arm of plan.arms)for(const user of arm.profiles){
        const buckets={all:empty(),unscreened:empty()};
        for(const {rep,block,totals} of select.iterate(arm.id,user)){
            const row=JSON.parse(totals);
            if(row.failure){
                unresolved.push({id:arm.id,user,rep,block,...row.failure});
                continue;
            }
            add(buckets.all,row);
            if(!screenBlocks.has(block))add(buckets.unscreened,row);
        }
        sums.set(arm.id+'/'+user,buckets);
    }
    const effort=t=>100*t.presses/t.referenceChars;
    for(const subset of ['all','unscreened']){
        const expected=plan.jobs.filter(j=>j.user===users[0]&&(subset==='all'||!screenBlocks.has(j.block)))
            .reduce((n,j)=>n+j.phrases.length,0);
        if(!expected)continue;
        for(const [family,choices] of Object.entries(plan.assignments)){
            for(const strategy of ['shared','personalized']){
                const all=empty(),individual=[];
                for(const user of users){
                    const id=choices[strategy==='shared'?'shared':user];
                    const t=sums.get(id+'/'+user)[subset];
                    if(t.phrases!==expected)continue;
                    const row=metrics(plan.arms.find(a=>a.id===id),user,t);
                    profiles.push({subset,strategy,...row,presses_per_100_reference_characters:effort(t)});
                    individual.push(row);
                    add(all,t);
                }
                if(individual.length!==users.length)continue;
                assert(individual.every(r=>r.words===individual[0].words));
                const arm={family,id:strategy==='shared'?choices.shared:'per-profile',layouts:[]};
                const {layouts,user,...row}=aggregate(arm,individual,all);
                comparison.push({subset,strategy,...row,presses_per_100_reference_characters:effort(all)});
            }
        }
    }
    write(dir+'/unresolved.json',unresolved);
    csv(dir+'/profiles.csv',profiles);
    csv(dir+'/comparison.csv',comparison);
    console.log('Reported',comparison.length,'strategy results and',unresolved.length,'unresolved blocks in',dir);
}

export function report(plan,db,dir){
    if(plan.assignments)return reportAssignments(plan,db,dir,new Set(schedule('screen').map(j=>j.block)));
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
        shared.push(aggregate(arm,individual,all));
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
