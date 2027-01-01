import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {aim, simulateSureClick, repeatCost} from './sureclick.mjs';
import {sureClickVariants} from './design.mjs';
import {repeatDraw, repeatHash, users} from './input.mjs';
import {runBlock} from './trial.mjs';
import {formatPredictions, keyboardEffect} from '../js/nomon/lm.js';
import {SureClickSession} from '../js/nomon/session.js';
import {payload} from './cache.mjs';

const grid=JSON.parse(readFileSync(new URL('grid.json',import.meta.url)));
const settings={speed:5,uniformWeight:0,bandwidth:'fixed'};
const arm={sureclick:settings};
const predict=({left})=>({key:left,data:{left_context:left,words:{predictions:[]},characters:{predictions:[]}}});
const options={phrase:{reference:'a b',seed:'smoke'},user:'A',settings,predict,acquire:()=>1,
    sample:()=>0.05,repeat:()=>({offset:0.05,lo:0.2,hi:0.4})};

test('SureClick uses its own opt-in grid and a single combined prediction request',()=>{
    const arms=sureClickVariants(grid);
    assert.equal(arms.length,100);
    assert.deepEqual(arms.find(a=>a.id==='sureclick-s5-u0-fixed').sureclick,settings);
    assert.throws(()=>sureClickVariants({sureclick:{...grid.sureclick,uniformWeights:[1]}}));
    const req=payload(keyboardEffect("i don"));
    assert.equal(req.model,'subword');
    assert.equal(req.operation,'lookahead');
    assert.equal(req.future_operation,'both');
    assert.equal(req.nbest,25);
    assert.deepEqual(req.word_config,{beam_best:8,max_active_hypotheses:320});
    assert.deepEqual(req.future_contexts,[{tag:'current',left_context:'i don'}]);
});

test('follow-up timing integrates missed noon opportunities without a prediction delay',()=>{
    // Noon in 1 s, preparation ends between 0.5 s and 1.5 s.
    const interval={lo:0.5,hi:1.5};
    assert.equal(repeatCost({...interval,offset:0},2,0),2);
    assert.equal(repeatCost({...interval,offset:0.25},2,0),2.25);
    assert.equal(repeatCost({...interval,offset:-0.25},2,0),2.25);
    assert.equal(repeatCost({lo:3.5,hi:4,offset:0},2,0),5);
});

function sessionAtBoundary(speed) {
    const session=new SureClickSession({speed});
    session.lm=formatPredictions(null,'');
    session.startRound();
    const {clock_util:cu,clocks_on:[target,other]}=session.bc.clock_inf;
    // After 35 frames the competing hand wraps to frame zero.
    cu.cur_hours[target]=0;
    cu.cur_hours[other]=cu.num_divs_time-35;
    return {session,target,other};
}

for(const [speed,offset] of [[7,-0.1],[9,0.18]]){
    test('a press at 1.4 seconds keeps all scores finite at speed '+speed,()=>{
        const {session,target,other}=sessionAtBoundary(speed);
        const inf=session.bc.clock_inf;
        const prior=inf.cscores[other];
        aim(session,target,offset);
        assert.equal(inf.clock_locs.at(-1)[other],-inf.time_rotate/2);
        assert.equal(inf.cscores[other],prior+Math.log(inf.kde.dens_li[0]/inf.kde.Z));
        assert.ok(inf.clocks_on.every(i=>Number.isFinite(inf.cscores[i])));
    });
}

test('SureClick rejects invalid timing and scores on the offending press',()=>{
    const {session,target,other}=sessionAtBoundary(7);
    assert.throws(()=>aim(session,target,NaN), /offset/);
    session.bc.clock_inf.cscores[other]=NaN;
    assert.throws(()=>aim(session,target,0.05), /score/);
});

test('each selection waits once, rephases after presses, and can commit a completion',async()=>{
    const calls=[],repeats=[];
    const t=await simulateSureClick({...options,phrase:{reference:'can do',seed:'example'},
        predict:effect=>{
            calls.push(effect.left);
            const reply=predict(effect);
            if(effect.left==='c')reply.data.words.predictions=[{word:'can',probability:{log_lower_bound:-1}}];
            return reply;
        },repeat:(...args)=>{repeats.push(args);return options.repeat();}});
    assert.equal(t.output,'can do');
    assert.deepEqual(calls,['','c','can ','can d','can do']);
    assert.equal(t.requests,calls.length);
    assert.equal(t.presses,calls.length+repeats.length);
    assert(repeats.length>0);
    assert.equal(t.events.filter(e=>e.delay===0.2).length,calls.length-1);
    assert(t.events.every(e=>!e.press || !e.delay));
    assert(t.events.some((e,i)=>e.press&&e.phase!==t.events[i-1].phase));
    assert.equal(t.end.retained,t.presses);
});

test('wrong letters trigger Undo, with two retries before keeping the error',async()=>{
    for(const failures of [1,3]){
        const offset=(seed,wi,attempt,role)=>wi===0&&attempt<failures&&role===0?0.6:0.05;
        const t=await simulateSureClick({...options,sample:offset,
            repeat:(user,...args)=>({...options.repeat(),offset:offset(...args)})});
        assert.equal(t.retries,Math.min(failures,2));
        assert.equal(t.undos,t.retries);
        assert.equal(t.words[1].spellingAttempts,1);
        assert.ok(t.output.endsWith(' b'));
        assert.equal(t.errors,failures===1?0:1);
        if(failures===1)assert.equal(t.end.retained,t.events.filter(e=>e.attempt>0||e.wi>0).length);
    }
});

test('an accidental Undo at the next word restores the deleted separator',async()=>{
    // These offsets put the first two presses for b on the Undo clock.
    const wrong=(wi,attempt,role)=>wi===1&&attempt===0&&role===0;
    const t=await simulateSureClick({...options,
        sample:(_,wi,a,r)=>wrong(wi,a,r)?1.57:0.05,
        repeat:(u,seed,wi,a,r)=>({...options.repeat(),offset:wrong(wi,a,r)?-0.47:0.05})});
    assert.deepEqual(t.events.filter(e=>e.winner!==null).map(e=>e.actual),['a',' ','@',' ','b',' ']);
    assert.equal(t.output,'a b');
    assert.equal(t.retries,1);
    assert.equal(t.undos,1);
});

test('three missed Undo selections abandon only the current word',async()=>{
    const sample=(_,wi,a,r)=>wi===0&&(r===0||String(r).startsWith('corrective-undo'))?0.6:0.05;
    const t=await simulateSureClick({...options,sample,
        repeat:(u,...args)=>({...options.repeat(),offset:sample(...args)})});
    assert.equal(t.events.filter(e=>e.intended==='@'&&e.winner!==null).length,3);
    assert.equal(t.words[0].abandoned,true);
    assert.equal(t.words[0].retries,0);
    assert.equal(t.words[1].committed,'b');
    assert(t.errors>0);
});

if(repeatHash)test('all five profiles have deterministic follow-ups and calibration resets per block',async()=>{
    for(const user of users){
        const draws=Array.from({length:10},(_,i)=>repeatDraw(user,'s',0,0,0,i+1));
        assert(draws.every(r=>Number.isFinite(r.offset)&&r.lo>=0&&r.hi>r.lo));
        assert(new Set(draws.map(x=>x.offset)).size>1);
        const job={user,phrases:['a','b'].map((seed,i)=>({phrase_id:seed,seed,reference:'can i',difficulty:i+1}))};
        const result=await runBlock(arm,job,{predict},{trace:true});
        assert.equal(result.total.phrases,2);
        assert.equal(result.rows[0].start.retained,0);
        assert.ok(result.rows[0].end.retained>0);
        assert.deepEqual(result.rows[1].start,result.rows[0].end);
        assert.deepEqual(await runBlock(arm,job,{predict},{trace:true}),result);
    }
});
