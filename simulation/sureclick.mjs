// The controller chooses an intended target. The browser's own inference,
// rephasing, selection, editing and delayed learning decide what actually wins.
import assert from 'node:assert/strict';
import {SureClickSession} from '../js/nomon/session.js';
import {formatPredictions, keyboardEffect} from '../js/nomon/lm.js';
import {ideal_wait_s as tick} from '../js/nomon/config.js';
import {DEFAULT_RETRIES, MAX_UNDO_MISSES, RETRY_POLICY, UnresolvedWordError} from '../scripts/word-policy.mjs';
import {draws, cost, distance, recognitionMs, repeatDraw, hash} from './input.mjs';

// Integrate the possible missed rotations over the observed readiness interval.
// Both noon and the press must be late enough. No predictions are pending here.
export function repeatCost({offset,lo,hi},period,phase) {
    assert(hi > lo && lo >= 0 && period > 0);
    const delta=period/2-phase*tick+Math.min(0,offset);
    const first=((delta%period)+period)%period;
    let seconds=first+Math.max(0,offset);
    for(let t=first;t<hi;t+=period)seconds+=period*Math.min(1,(hi-t)/(hi-lo));
    return seconds;
}

// The hands move on the 40 ms browser timer. Waiting an extra whole turn
// changes the cost but not the clock phases or the offset used for scoring.
export function aim(session,id,offset) {
    const bc=session.bc, inf=bc.clock_inf, cu=inf.clock_util;
    const turn=cu.num_divs_time, period=turn*tick;
    assert(Number.isFinite(offset),'Invalid SureClick press offset');
    let elapsed=period/2-cu.cur_hours[id]*tick+offset;
    while(elapsed<0)elapsed+=period;
    const ticks=Math.floor(elapsed/tick);
    // At a frame boundary, e.g. 1.4 - 35 * 0.04, rounding can put the
    // press just before the frame we already advanced to. A clock on
    // frame zero would then read histogram bin -1. Keep early presses
    // intact and clamp only the roundoff in the within-frame time.
    const remainder=elapsed-ticks*tick;
    assert(remainder>=-Number.EPSILON*Math.max(1,elapsed),'Invalid SureClick frame remainder');
    for(const i of inf.clocks_on)cu.cur_hours[i]=(cu.cur_hours[i]+ticks)%turn;
    bc.latest_time=0;
    session.previous_winner=null;
    bc.select(Math.max(0,remainder));
    for(const i of inf.clocks_on){
        if(!Number.isFinite(inf.cscores[i]))throw Error('Nonfinite SureClick score for clock '+i);
    }
    return session.previous_winner;
}

function calibration(kde) {
    return {width:kde.ksigma,retained:kde.y_li.length,digest:hash([kde.dens_li,kde.Z,kde.y_li,kde.y_ksigma])};
}

export async function simulateSureClick({phrase:p, user, settings, predict, initialKde,
    sample=draws[user], repeat=repeatDraw, acquire=cost, delay=recognitionMs/1000}) {
    const k=new SureClickSession(settings);
    const events=[],words=[],targets=p.reference.split(' ');
    let seconds=0,requests=0,misses=0,undos=0,retries=0,loaded=false,key;
    async function load(){
        if(loaded)return;
        const reply=await predict(keyboardEffect(k.typed));
        key=reply.key;
        assert.equal(reply.data.left_context,k.typed);
        k.lm=formatPredictions(reply.data,k.lm_prefix);
        k.startRound();
        loaded=true;
        requests++;
    }
    await load();
    const inf=k.bc.clock_inf,cu=inf.clock_util;
    if(initialKde){
        assert.equal(initialKde.time_rotate,k.time_rotate);
        assert.equal(initialKde.bandwidth,k.bandwidth);
        inf.kde=initialKde;
    }
    const start=calibration(inf.kde);
    const group={period:cu.num_divs_time*tick, phases:cu.cur_hours};
    const find=label=>k.words_on.find(i=>k.option(i)===label);

    for(const [wi,target] of targets.entries()){
        const atStart=k.typed, seen=new Map();
        let pos=0,spellings=0,starting=true,actions=0,abandoned=false;
        function select(id,role){
            assert(loaded && k.words_on.includes(id),'Inactive SureClick target');
            if(++actions>150+(DEFAULT_RETRIES+1)*(target.length+2)){
                throw new UnresolvedWordError('SureClick stuck on '+target);
            }
            const attempt=Math.max(0,spellings-1);
            const label=attempt+'/'+role,index=seen.get(label)??0;
            seen.set(label,index+1);
            const draw=index ? role+'-'+index : role;
            const intended=k.option(id),isKey=id%(k.n_pred+1)===k.n_pred;
            for(let press=0;press<100;press++){
                const phase=cu.cur_hours[id];
                const follow=press ? repeat(user,p.seed,wi,attempt,draw,press) : null;
                const offset=follow ? follow.offset : sample(p.seed,wi,attempt,draw);
                const wait=!press&&events.length ? delay : 0;
                const dt=follow ? repeatCost(follow,group.period,phase)
                    : acquire(user,isKey,group,id,offset,wait,false);
                assert(Number.isFinite(dt)&&dt>0);
                const winner=aim(k,id,offset);
                seconds+=dt;
                events.push({wi,attempt,draw,press,id,intended,phase,offset,dt,delay:wait,
                    ...(follow&&{lo:follow.lo,hi:follow.hi}),winner,actual:winner===null?null:k.last_selection,
                    ...(press===0&&{request:key})});
                if(winner===null)continue;
                loaded=false;
                if(winner!==id)misses++;
                if(k.is_undo)undos++;
                return winner===id;
            }
            throw new UnresolvedWordError('SureClick failed to select after 100 presses on '+target);
        }

        // Follow the RCS item policy. An accidental Undo has no Undo entry
        // of its own, so a deleted suffix may need to be typed back in.
        async function restore(before,depth){
            let undoMisses=0;
            while(k.typed!==before){
                await load();
                let goal='@';
                if(k.typed_versions.length<=depth || (before.startsWith(k.typed) &&
                    k.typed.length>(k.typed_versions.at(-1)?.length??0))){
                    if(before.startsWith(k.typed)){
                        const missing=before.slice(k.typed.length);
                        const end=missing.indexOf(' ');
                        const completion=end<0 ? null : k.lm_prefix+missing.slice(0,end+1);
                        goal=completion && find(completion)!==undefined ? completion : missing[0];
                    }else if(k.typed.startsWith(before))goal='#';
                }
                const ok=select(find(goal),'corrective-undo');
                undoMisses=goal==='@'&&!ok ? undoMisses+1 : 0;
                if(undoMisses===MAX_UNDO_MISSES)return false;
            }
            return true;
        }

        while(true){
            await load();
            const prediction=find(target+' ');
            const letter=prediction===undefined && pos<target.length;
            const id=prediction??find(target[pos]??' ');
            if(letter && starting){spellings++;starting=false;}
            const before=k.typed,depth=k.typed_versions.length;
            if(!select(id,letter?pos:'enter') && spellings<=DEFAULT_RETRIES){
                if(!await restore(before,depth)){abandoned=true;break;}
                starting=true;
                continue;
            }
            if(!letter || k.last_selection.endsWith(' '))break;
            pos++;
        }
        const used=Math.max(0,spellings-1);
        retries+=used;
        words.push({target,spellingAttempts:spellings,retries:used,committed:k.typed.slice(atStart.length).trim(),
            ...(abandoned&&{abandoned:true})});
    }
    // The last selection has no subsequent prediction wait. Freeze the text
    // at the phrase boundary and release its delayed timing samples once.
    inf.learn_scores(k.is_undo);
    inf.learn_scores(false);
    // Match the RCS scorer. Exclude the last separator only, preserving
    // any extra spaces produced by incorrect selections.
    const output=k.typed.replace(/ $/,'');
    return {output,seconds,chars:output.length,errors:distance(p.reference,output),exact:Number(output===p.reference),
        presses:events.length,misses,undos,retries,requests,events,words,retryPolicy:RETRY_POLICY,
        maxRetries:DEFAULT_RETRIES,kde:inf.kde,start,end:calibration(inf.kde)};
}
