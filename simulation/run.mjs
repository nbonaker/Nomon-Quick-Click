// Run from the repository root. With no arguments, show the screen size only.
import {parseArgs} from 'node:util';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {DEFAULT_RETRIES,RETRY_POLICY} from '../scripts/word-policy.mjs';
import {schedule,users,timingHash,repeatHash,server,ref,hash,recognitionMs,prepSamples,hasInputs} from './input.mjs';
import {generate,pilotIds,families,spinXVariants,sureClickVariants,assignedArms} from './design.mjs';
import {connect} from './cache.mjs';
import {runBlock} from './trial.mjs';
import {report,write} from './report.mjs';
import {blockWorker} from './parallel.mjs';
import {MAX_SPIN_WORD_LENGTH} from '../js/oneclick/engine/spin.mjs';

const {values:opts,positionals}=parseArgs({allowPositionals:true,options:{
    stage:{type:'string'}, name:{type:'string'}, grid:{type:'string'}, from:{type:'string'},
    families:{type:'string'}, ids:{type:'string'}, limit:{type:'string'}, assignments:{type:'string'},
    offline:{type:'boolean'}, trace:{type:'boolean'},concurrency:{type:'string',default:'8'},
    queue:{type:'string'},parallel:{type:'boolean'},help:{type:'boolean',short:'h'}
}});
if(opts.help){
    console.log(`node simulation/run.mjs [plan|pilot|screen|confirm|report|verify]
  plan        Preview counts without sending predictions (default)
  pilot       Check the default families on two development phrases per profile
  screen      Compare settings on 60 phrases and two matched seeds
  confirm     Retest the screen frontiers or assigned settings on 300 phrases and ten seeds
  report      Rebuild CSVs from the saved blocks
  verify      Replay a completed study offline and compare every block

  --name NAME       Study directory under test-results/layout-optimization
  --stage STAGE     Plan a pilot, screen or confirmation
  --grid FILE       Override grid.json for a pilot or screen
  --families LIST   Comma-separated ${families.join(',')} (SpinX and SureClick are opt-in)
  --ids LIST        Comma-separated configuration IDs
  --from NAME       Source screen for confirmation (default screen)
  --assignments FILE  Confirm shared and per-profile choices from the current grid instead
  --limit N         Stop after N additional blocks. Repeat the command to resume.
  --concurrency N   Use 1–8 concurrent requests (default 8)
  --offline         Use only locally saved predictions
  --queue FILE      Process only these ordered [arm,user,replicate,block] keys
  --parallel        Run each concurrent block in a separate CPU thread
  --trace           Keep per-action traces (automatic in pilots)`);
    process.exit(0);
}
const [mode='plan']=positionals;
assert(positionals.length<=1 && ['plan','pilot','screen','confirm','report','verify'].includes(mode),
    'Use plan, pilot, screen, confirm, report or verify');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const base='test-results/layout-optimization';
function folder(name){
    assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name),'Invalid study name');
    return base+'/'+name;
}
const replay=mode==='verify'||mode==='report';
const stage=mode==='plan'||replay ? opts.stage??'screen' : mode;
assert(['pilot','screen','confirm'].includes(stage));
if(opts.stage)assert.equal(opts.stage,stage);
if(opts.assignments)assert(!replay && stage==='confirm' && !opts.from && !opts.families && !opts.ids && !opts.grid,
    'Use --assignments only for confirmation, without --from, --families, --ids or --grid');
const preview=mode==='plan' && !hasInputs && (stage!=='confirm'||opts.assignments);
if(!hasInputs&&!preview){
    console.error('Study inputs missing. Run npm run sim:prepare first. See simulation/README.md.');
    process.exit(1);
}
const dir=folder(opts.name??stage);
const manifest=dir+'/plan.json';
const sourceFiles=['scripts/word-policy.mjs','simulation/profiles.json','simulation/prepare.py',
    'js/oneclick/textslinger-transport.mjs','js/oneclick/vendor/textslinger/client.mjs'];
for(const folder of ['js/oneclick/engine','js/rowcol','js/nomon','simulation']){
    for(const f of readdirSync(folder).sort())if(/\.m?js$/.test(f)&&!f.endsWith('.test.mjs'))sourceFiles.push(folder+'/'+f);
}
const source=hash(sourceFiles.map(path=>[path,hash(readFileSync(path,'utf8'))]));
function check(plan){
    const {version,...body}=plan;
    assert.equal(hash(body),version,'Damaged study plan');
    assert.equal(plan.source,source,'Runner or engine changed. Use a fresh study name.');
    assert.equal(plan.timingHash,timingHash,'Changed timing inputs');
    if(plan.arms.some(a=>a.sureclick))assert.equal(plan.repeatHash,repeatHash,'Changed follow-up timings');
    assert.deepEqual(plan.jobs,schedule(plan.stage));
    assert.deepEqual(plan.ref,ref);
    return plan;
}
function makePlan(){
    const jobs=preview?null:schedule(stage);
    const assignments=opts.assignments?read(opts.assignments):null;
    let arms;
    if(opts.assignments){
        arms=assignedArms(read('simulation/grid.json'),assignments,users);
    }else if(stage==='confirm'){
        assert(!opts.grid,'Confirm reuses the screened configurations');
        const previous=folder(opts.from??'screen');
        const screen=check(read(previous+'/plan.json'));
        assert.equal(screen.stage,'screen');
        const finalists=read(previous+'/finalists.json');
        assert.equal(screen.version,finalists.version);
        arms=screen.arms.filter(a=>opts.ids||finalists.ids.includes(a.id));
    }else{
        const grid=read(opts.grid??'simulation/grid.json');
        arms=generate(grid);
        if(stage==='pilot'&&!opts.ids&&!opts.grid)arms=arms.filter(a=>pilotIds.includes(a.id));
        if(opts.families||opts.ids)arms.push(...spinXVariants(arms));
        if(opts.families?.split(',').includes('sureclick')||opts.ids){
            const variants=sureClickVariants(grid);
            arms.push(...(stage==='pilot'&&!opts.ids&&!opts.grid
                ?variants.filter(a=>a.id==='sureclick-s5-u0-fixed'):variants));
        }
    }
    if(opts.families){
        const filter=opts.families.split(',');
        assert(!filter.includes('eow'),'EOW Prefix was retired. Use --families eowfull for full evidence and standard phases.');
        assert(!filter.some(f=>f==='top5'||f==='top6'),'Top5 and Top6 were retired. Use --families likely for fixed prediction counts.');
        assert(filter.every(f=>families.includes(f)),'Unknown layout family');
        arms=arms.filter(a=>filter.includes(a.family));
    }
    if(opts.ids){
        const ids=opts.ids.split(',');
        arms=arms.filter(a=>ids.includes(a.id));
        assert.equal(arms.length,ids.length,'Unknown or repeated configuration');
    }
    assert(arms.length,'Empty selection');
    const selection=assignments?{assignments}:{};
    if(preview)return {stage,arms,...selection};
    if(arms.some(a=>a.sureclick)){
        assert(repeatHash,'Missing SureClick follow-up timings. Run npm run sim:prepare.');
        selection.repeatHash=repeatHash;
    }
    const body={stage,arms,jobs,source,timingHash,server,ref,users,model:'subword',recognitionMs,
        ...selection,
        retries:DEFAULT_RETRIES,retryPolicy:RETRY_POLICY,maxSpinWordLength:MAX_SPIN_WORD_LENGTH,
        prepSamples,trace:!!opts.trace||stage==='pilot'};
    return {...body,version:hash(body)};
}
if(replay)assert(!opts.ids&&!opts.families&&!opts.grid&&!opts.from&&!opts.limit&&!opts.queue,'Replay uses the complete saved plan');
const plan=replay?check(read(manifest)):makePlan();
const blocksPerProfile=preview?{pilot:1,screen:12,confirm:300}[stage]:plan.jobs.length/users.length;
const pairs=plan.arms.reduce((n,a)=>n+(a.profiles??users).length,0);
const expected=pairs*blocksPerProfile;
const perProfile=blocksPerProfile*(plan.stage==='pilot'?2:10);
const counts=Object.fromEntries(families.map(f=>[f,plan.arms.filter(a=>a.family===f).length]));
if(preview)console.log('Counts only. Run npm run sim:prepare for a versioned study plan.');
console.log({stage:plan.stage,counts,settings:plan.arms.length,
    ...(plan.assignments?{pairs,perProfile}:{perArm:perProfile*users.length}),matchedTrials:perProfile*pairs,
    rcsPrepSamples:prepSamples,blocks:expected,...(!preview&&{version:plan.version})});
if(mode==='plan')process.exit(0);
const concurrency=Number(opts.concurrency), limit=Number(opts.limit??expected);
assert(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=8,'Concurrency must be 1 to 8');
assert(Number.isSafeInteger(limit)&&limit>0,'Limit must be a positive block count');
if(!replay){
    if(existsSync(manifest))assert.equal(check(read(manifest)).version,plan.version,'Study name already used for a different plan');
    else {mkdirSync(dir,{recursive:true});write(manifest,plan);}
}
const db=new DatabaseSync(dir+'/trials.sqlite',{readOnly:replay});
if(!replay)db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS blocks(arm TEXT, user TEXT, rep INTEGER, block INTEGER,
    version TEXT, totals TEXT, digest TEXT, trials BLOB, PRIMARY KEY(arm,user,rep,block)) WITHOUT ROWID`);
const count=()=>db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE version=?').get(plan.version).n;
assert.equal(count(),db.prepare('SELECT COUNT(*) AS n FROM blocks').get().n);
if(mode==='report'){report(plan,db,dir);db.close();process.exit(0);}
const lookup=db.prepare('SELECT 1 FROM blocks WHERE arm=? AND user=? AND rep=? AND block=?');
const insert=replay?null:db.prepare('INSERT INTO blocks VALUES (?,?,?,?,?,?,?,?)');
const prior=db.prepare('SELECT totals,digest,trials FROM blocks WHERE arm=? AND user=? AND rep=? AND block=?');
const resumed=replay?0:count();
if(replay)assert.equal(count(),expected,'Cannot verify an incomplete study');
const cachePath=base+'/predictions.sqlite';
const queue=opts.queue?read(opts.queue):null;
const allTasks=new Map();
for(const arm of plan.arms)for(const job of plan.jobs){
    if(arm.profiles&&!arm.profiles.includes(job.user))continue;
    const key=[arm.id,job.user,job.replicate,job.block];
    allTasks.set(JSON.stringify(key),{key,arm,job});
}
assert.equal(allTasks.size,expected);
const order=queue?queue.map(key=>JSON.stringify(key)):[...allTasks.keys()];
assert(order.length&&new Set(order).size===order.length&&order.every(id=>allTasks.has(id)),'Invalid block queue');
const cache=resumed===expected?null:await connect(cachePath,{offline:replay||opts.offline,concurrency});
const start=Date.now();
let completed=0, scheduled=0, failed=false;
function progress(state){
    const row={state,version:plan.version,expected,resumed,completed,remaining:expected-resumed-completed,
        seconds:(Date.now()-start)/1000,stats:cache?.stats,time:new Date()};
    write(dir+(replay?'/verify.json':'/progress.json'),row);
    console.log(JSON.stringify(row));
}
// A checkpoint contains a whole calibration block. Tasks never share engines.
function* tasks(){
    for(const id of order){
        const {key,arm,job}=allTasks.get(id);
        if(!replay&&lookup.get(...key))continue;
        if(scheduled>=limit)return;
        scheduled++;
        yield {key,arm,job};
    }
}
const work=tasks();
async function worker(thread){
    while(!failed){
        const {value,done}=work.next();
        if(done)return;
        const {key,arm,job}=value;
        try {
            const {total,rows}=thread?await thread.run(arm,job,plan.trace):await runBlock(arm,job,cache,{trace:plan.trace});
            const data=JSON.stringify(rows),digest=hash(rows),metrics=JSON.stringify(total);
            if(replay){
                const saved=prior.get(...key);
                assert.equal(saved.digest,digest);
                assert.equal(saved.totals,metrics);
                assert.equal(gunzipSync(saved.trials).toString(),data);
            }else insert.run(...key,plan.version,metrics,digest,gzipSync(data,{level:1}));
            completed++;
            if(completed%10===0)progress('running');
        } catch(error){failed=true;throw new Error('Block '+key.join('/')+' failed',{cause:error});}
    }
}
const threads=Array.from({length:concurrency},()=>opts.parallel&&cache?blockWorker(cachePath,cache):null);
try{
    progress('running');
    const workers=await Promise.allSettled(threads.map(worker));
    const error=workers.find(w=>w.status==='rejected');
    if(error)throw error.reason;
    assert.equal(count(),resumed+completed);
    if(!replay)report(plan,db,dir);
    progress(count()===expected?'complete':'paused');
}catch(error){progress('failed');throw error;}
finally{await Promise.all(threads.map(thread=>thread?.close()));await cache?.close();db.close();}
