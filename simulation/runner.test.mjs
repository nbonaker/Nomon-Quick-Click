import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createOneClickEngine} from '../js/oneclick/engine/index.mjs';
import {generate,pilotIds,families,spinXVariants,assignedArms} from './design.mjs';
import {schedule,users,hasInputs,hash,distance} from './input.mjs';
import {simulateQuickClickTrial} from './quickclick.mjs';
import {clickSampler} from './click-sampler.mjs';
import {settings,simulateScan} from './rcs.mjs';
import {payload} from './cache.mjs';
import {runBlock} from './trial.mjs';
import {frontier,report,reportAssignments} from './report.mjs';

const grid=JSON.parse(readFileSync(new URL('grid.json',import.meta.url)));
const arms=generate(grid);
const start={type:'initialize',time:0};

test('the validation grid schedules 30 shared and 27 additional profile choices once each',()=>{
    const choices=JSON.parse(readFileSync(new URL('validation.json',import.meta.url)));
    const selected=assignedArms(grid,choices,users);
    assert.equal(selected.length,31);
    const pairs=selected.flatMap(a=>a.profiles.map(user=>a.id+'/'+user));
    assert.equal(pairs.length,57);
    assert.deepEqual(new Set(pairs),new Set(Object.values(choices).flatMap(c=>
        users.flatMap(u=>[c.shared+'/'+u,c[u]+'/'+u]))));
    assert.equal(selected.filter(a=>a.profiles.length===users.length).length,6);
    assert.deepEqual(selected.find(a=>a.id===choices.spin.C).profiles,['C','F']);
    assert.throws(()=>assignedArms(grid,{spin:{...choices.spin,C:choices.rcs.C}},users),/Invalid setting/);
    assert.throws(()=>assignedArms(grid,{spin:{shared:choices.spin.shared}},users),/Incomplete/);
    assert.throws(()=>assignedArms(grid,{},users),/Empty/);
});

test('assignment reports pair the right settings and exclude all seeds of screened phrases',()=>{
    const dir=mkdtempSync(join(tmpdir(),'quickclick-assigned-'));
    const db=new DatabaseSync(':memory:');
    db.exec('CREATE TABLE blocks(arm,user,rep,block,totals)');
    const insert=db.prepare('INSERT INTO blocks VALUES (?, ?, ?, ?, ?)');
    const [one,two]=arms.filter(a=>a.family==='likely');
    const choices={shared:one.id,A:two.id,B:two.id,C:one.id,D:one.id,F:one.id};
    const assignments={likely:choices}, selected=assignedArms(grid,assignments,users);
    const jobs=users.flatMap(user=>[1,2].flatMap(block=>[1,2].map(replicate=>({user,block,replicate,phrases:[{}]}))));
    const plan={arms:selected,assignments,jobs};
    for(const a of selected)for(const {user,block,replicate} of jobs){
        if(!a.profiles.includes(user))continue;
        insert.run(a.id,user,replicate,block,JSON.stringify({phrases:1,referenceWords:1,referenceChars:10,
            errors:block===1?1:0,chars:10,seconds:a.id===one.id?12:6,presses:5,exact:1,undos:0,
            retries:0,misses:0,abandoned:0,spellings:1,requests:1}));
    }
    const compare=()=>{
        reportAssignments(plan,db,dir,new Set([1]));
        const [labels,...rows]=readFileSync(join(dir,'comparison.csv'),'utf8').trim().split('\n');
        return rows.map(row=>Object.fromEntries(labels.split(',').map((key,i)=>[key,row.split(',')[i]])));
    };
    assert.deepEqual(compare().map(r=>[r.subset,r.strategy,+r.phrases,+r.wpm,+r.wer_pct,+r.presses_per_100_reference_characters]),[
        ['all','shared',20,10,50,50],['all','personalized',20,14,50,50],
        ['unscreened','shared',10,10,0,50],['unscreened','personalized',10,14,0,50]]);
    db.prepare('DELETE FROM blocks WHERE arm=? AND user=? AND block=2').run(two.id,'A');
    assert.deepEqual(compare().map(r=>r.strategy),['shared','shared']);
    db.close();
});

test('QuickClick commits a matching literal and then a word-start prediction offline',async()=>{
    const phrase={reference:'a dog',seed:'demo'};
    const engine=createOneClickEngine({likelyCount:3,letterModel:'hybrid',phaseSeed:phrase.seed});
    const predict=({left})=>({key:'test',data:{
        prefix:left==='a '?[{text:'dog',logprob:0}]:[],best:[]
    }});
    const result=await simulateQuickClickTrial({engine,phrase,user:'demo',predict,
        sample:()=>0,cost:()=>1,distance});
    assert.equal(result.output,phrase.reference);
    assert.deepEqual(result.events.map(e=>e.role),['letter','literal','choose']);
    assert.deepEqual(result.events.map(e=>e.delay),[0,.2,.2]);
    assert.equal(result.end.n_samples,2);
    assert.equal(result.retries,0);
});

test('the pilot and screen keep Likely 5 and retire the Top5 and Top6 names',()=>{
    assert.equal(arms.length,764);
    assert(!families.includes('top5') && !families.includes('top6'));
    assert(!arms.some(a=>a.layouts.some(name=>['top5','top6'].includes(name))));
    const five=arms.filter(a=>a.options?.likelyCount===5);
    assert.equal(five.length,grid.speedPairs.length*grid.uniformWeights.length);
    assert(five.every(a=>a.family==='likely' && a.id.startsWith('likely5-') && a.layouts.join('|')==='likely5'));
    assert.equal(pilotIds.length,8);
    assert.deepEqual(arms.filter(a=>pilotIds.includes(a.id)).map(a=>a.id).sort(),[...pilotIds].sort());
});

test('the pilot and screen use only EOW Full with standard phases',()=>{
    assert(!families.includes('eow'));
    assert.throws(()=>generate({...grid,eowPhases:['default','letter','word','both']}),/phase sweep was retired/);
    const eow=arms.filter(a=>a.options?.eow);
    assert.equal(eow.length,24);
    assert.deepEqual(eow.filter(a=>pilotIds.includes(a.id)).map(a=>a.id),['eowfull-default-l2-w5-u0']);
    assert.deepEqual(eow.map(a=>a.id),grid.speedPairs.flatMap(([l,w])=>
        grid.uniformWeights.map(u=>'eowfull-default-l'+l+'-w'+w+'-u'+u)));
    for(const a of eow){
        assert.equal(a.family,'eowfull');
        assert.deepEqual(a.layouts,['eowfull']);
        assert.equal(a.options.letterPhase,undefined);
        assert.equal(a.options.wordPhase,undefined);
        const first=createOneClickEngine(a.options).dispatch(start);
        assert.equal(first.snapshot.eow.repeat,'full');
    }
});

test('the optional SpinX screen matches every Spin setting at each weight',()=>{
    const variants=spinXVariants(arms);
    assert.equal(variants.length,384);
    assert.equal(new Set([...arms,...variants].map(a=>a.id)).size,1148);
    const all=new Map(arms.map(a=>[a.id,a]));
    for(const weight of [0.01,0,0.1]){
        const subset=variants.filter(a=>a.options.uniformWeight===weight);
        assert.equal(subset.filter(a=>a.family==='spinx').length,128);
    }
    for(const variant of variants){
        const original=all.get(variant.id.replace(/^spinx/,'spin'));
        const {spinx,...options}=variant.options;
        const engine=createOneClickEngine(variant.options);
        const first=engine.dispatch(start);
        assert.equal(first.snapshot.spin.search,'explicit');
        assert.deepEqual({...options,spin:true,spinSearch:'top2-half'},original.options);
        assert.deepEqual(payload(first.effects[0]),payload(createOneClickEngine(original.options).dispatch(start).effects[0]));
    }
});

test('screen is nested in confirmation with the same dev phrases, blocks and draws',()=>{
    const phrases=Array.from({length:300},(_,i)=>({phrase_id:'p'+i,reference:'a e',difficulty:i%10+1}));
    const confirm=schedule('confirm',phrases),screen=schedule('screen',phrases);
    assert.equal(confirm.length,1500);
    assert.equal(screen.length,60);
    assert.equal(schedule('pilot',phrases).length,5);
    assert.equal(new Set(screen.flatMap(j=>j.phrases.map(p=>p.phrase_id))).size,60);
    assert.deepEqual(new Set(screen.map(j=>j.replicate)),new Set([2,3]));
    assert(screen.every(j=>new Set(j.phrases.map(p=>p.difficulty)).size===10));
    for(const j of screen)assert.deepEqual(j,confirm.find(x=>x.user===j.user&&x.replicate===j.replicate&&x.block===j.block));
});

test('rejection sampling replaces excluded offsets and leaves valid draws unchanged',()=>{
    const values=[-100,0,110,240];
    const clean=clickSampler(values,[1]),raw=clickSampler(values,[]);
    const offsets=new Set();
    for(let i=0;i<100;i++){
        const args=['seed',1,0,i],offset=clean(...args);
        if(raw(...args)!==0)assert.equal(offset,raw(...args));
        assert.equal(offset,clean(...args));
        offsets.add(offset);
    }
    assert.deepEqual(offsets,new Set([-.1,.11,.24]));
});

if(hasInputs)test('study phrase order and seeds match the audited runs',()=>{
    assert.equal(hash(schedule('pilot')),'372f70dc1da200adef1fb5188cc2b3e15c5ab6ec9f8aaa5223cc07d3dbd6318d');
    assert.equal(hash(schedule('screen')),'9f7f53f7f52464aa0bf7547c52a5143365c3cc32d7d6fd9369c883505bdd7dcc');
    assert.equal(hash(schedule('confirm')),'c087c329e86137ca2576fc8179437aadeeb02491421ae44248a53605dc0ceda3');
});

test('every setting has a valid production request including each RCS display count',()=>{
    for(const a of arms){
        const effect=a.scan ? {type:'complete-words',left:'hello w',count:a.scan.count} :
            createOneClickEngine(a.options).dispatch(start).effects[0];
        const p=payload(effect);
        assert.equal(p.model,'subword');
        assert.deepEqual(p.word_config,{beam_best:8,max_active_hypotheses:320});
        assert.equal(p.nbest,a.scan?.count??200);
        if(a.scan)assert.equal(p.input_channel.complete_prior,0);
    }
    const effect={left:'',distribs:[{distrib:[]}]};
    assert.equal(payload(effect,true).nbest,7);
    assert.equal(payload({...effect,spin:{length:1}}).nbest,7);
});

test('RCS stops after three missed corrective Undos and preserves every physical edit',async()=>{
    const trace=[];
    const timing={retries:0,ready:()=>0,trace,jitter:(_s,_wi,_attempt,key)=>
        typeof key==='string' && /^(enter|corrective-undo(-[1-5])?)$/.test(key)?.65:0};
    const r=await simulateScan({reference:'cats'},settings[1330],()=>['cats','dogs'],timing);
    assert.equal(r.output,'dogs eee');
    assert.equal(r.undos,0);
    assert.equal(r.recovery_misses,3);
    assert.equal(r.presses,8);
    assert.equal(r.recovery_failures,1);
    assert.equal(r.errors,2);
    assert.ok(r.words[0].abandoned);
    assert.equal(r.words[0].spellingAttempts,0);
    assert.equal(r.delay_ms,3*200);
    const draws=trace.filter(x=>x.what==='target').map(x=>x.detail.intent);
    assert.equal(new Set(draws).size,draws.length);
});

test('RCS resumes after a missed-Undo limit and still repairs two misses',async()=>{
    for (const misses of [2,3]){
        const jitter=(_s,wi,_a,key)=>wi===0&&typeof key==='string'&&
            (key==='enter'||(key.startsWith('corrective-undo')&&Number(key.split('-')[2]||0)<misses))?.65:0;
        const r=await simulateScan({reference:'cats i'},settings[1330],
            (n,t,prefix)=>prefix?[]:['cats','dogs'],{ready:()=>0,jitter});
        assert.equal(r.output,misses===3?'dogs eeei':'cats i');
        assert.equal(r.recovery_failures,misses===3?1:0);
        assert.equal(r.words[1].spellingAttempts,1);
        assert.equal(r.words[1].retries,0);
    }
});

test('RCS keeps a retyped prefix when a missed space restoration selects Backspace',async()=>{
    for(const count of [1,2])for(const extra of [200,400,800]){
        const scan=settings.find(s=>s.speed===20 && s.count===count && s.extra===extra);
        // The first "e" selects Undo, deleting the space. The attempted
        // replacement space selects Backspace, deleting "a". All later hits are exact.
        const r=await simulateScan({reference:'a e'},scan,()=>[],{
            ready:()=>0,
            jitter(_seed,word,attempt,key){
                if(word!==1 || attempt!==0)return 0;
                if(key===0)return -.3859;
                if(key==='corrective-undo')return .4586;
                return 0;
            }
        });
        assert.equal(r.output,'a e');
        assert.equal(r.item_misses,2);
        assert.equal(r.undos,1);
        assert.equal(r.retries,1);
        assert.equal(r.items,8);
    }
});

test('RCS keeps a failed third spelling, advances, and resets the retry budget',async()=>{
    const run=failures=>simulateScan({reference:'e cats'},settings[1330],(count,text,prefix)=>prefix?[]:['cats'],
        {ready:()=>0,jitter:(_s,_wi,attempt,key)=>key===0&&attempt<failures?.65:0});
    const r=await run(3);
    assert.equal(r.output,'a cats');
    assert.deepEqual(r.words.map(w=>w.spellingAttempts),[3,0]);
    assert.equal(r.errors,1);
    assert.equal(r.retries,2);
    assert.equal((await run(2)).output,'e cats');
});

test('RCS preserves a correct prefix on recovery, including a missed word selection',async()=>{
    const r=await simulateScan({reference:'cats'},settings[1330],(n,t)=>t==='c'?['cats','car']:[],
        {ready:()=>0,jitter:(_s,_wi,_attempt,key)=>key==='enter'?.65:0});
    assert.equal(r.output,'cats');
    assert.equal(r.undos,1);
    assert.equal(r.words[0].spellingAttempts,1);
    assert.equal(r.retries,0);
});

if(hasInputs)test('a previously stalled RCS block finishes, while a service failure is thrown',async()=>{
    const job=schedule('screen').find(j=>j.user==='C'&&j.phrases[0].phrase_id==='reddit000716'&&j.replicate===2);
    const scan=settings[190];
    const get=(n,t,prefix)=>['the','i','a','they','go','away'].filter(w=>w.startsWith(prefix)).slice(0,n);
    const result=await runBlock({scan},job,{scan:get});
    assert.equal(result.total.phrases,10);
    assert.ok(result.total.abandoned>0);
    await assert.rejects(runBlock({scan},job,{scan(){throw Error('offline miss')}}),/offline miss/);
});

test('all five profiles are required for shared rates and incomplete profiles cannot win',()=>{
    const dir=mkdtempSync(join(tmpdir(),'quickclick-report-'));
    const db=new DatabaseSync(':memory:');
    db.exec('CREATE TABLE blocks(arm,user,rep,block,totals)');
    const insert=db.prepare('INSERT INTO blocks VALUES (?, ?, 1, 1, ?)');
    const arms=['good','partial'].map(id=>({id,family:'rcs',layouts:['rcs']}));
    for(const {id} of arms)for(const user of users)insert.run(id,user,JSON.stringify(
        id==='partial'&&user==='C'?{failure:{reason:'stalled'}}:
        {phrases:1,errors:0,referenceWords:1,referenceChars:1,chars:1,exact:1,seconds:10,undos:0,misses:0,retries:0,presses:1}));
    report({arms,stage:'screen',jobs:users.map(user=>({user,phrases:[{}]}))},db,dir);
    const rows=f=>readFileSync(join(dir,f+'.csv'),'utf8').trim().split('\n').slice(1);
    assert.equal(rows('shared').length,1);
    assert.equal(rows('profiles').length,9);
    assert.equal(JSON.parse(readFileSync(join(dir,'unresolved.json')))[0].user,'C');
    db.close();
});

test('frontiers retain ties and the WPM–WER tradeoff without imposing an error ceiling',()=>{
    const rows=[[3,2],[2,0],[3,2],[2,1],[5,5]].map(([wpm,wer_pct])=>({family:'spin',user:'A',wpm,wer_pct}));
    assert.deepEqual(frontier(rows),[rows[0],rows[1],rows[2],rows[4]]);
});
