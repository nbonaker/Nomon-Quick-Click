import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createOneClickEngine} from '../../js/oneclick/engine/index.mjs';
const traces=JSON.parse(fs.readFileSync(new URL('./fixtures/baseline.json',import.meta.url)));
function equivalent(actual,expected,path='') {
    if(typeof expected==='number') {
        if (path.includes('.phases[') || path.includes('.valid_word_indices[') || path.endsWith('.id') || path.endsWith('_seq')) {
            assert.equal(actual, expected, path); return;
        }
        assert.ok(typeof actual==='number' && Math.abs(actual-expected)<=1e-10,`${path}: ${actual} != ${expected}`);
    } else if(Array.isArray(expected)) {
        assert.ok(Array.isArray(actual),path);assert.equal(actual.length,expected.length,`${path}.length`);
        expected.forEach((x,i)=>equivalent(actual[i],x,`${path}[${i}]`));
    } else if(expected && typeof expected==='object') {
        const additional = path.endsWith('.snapshot') ? ['rotate_index', 'layout_revision'] :
            (path.endsWith('.letters') || path.endsWith('.words')) ? ['clocks'] : [];
        assert.deepEqual(Object.keys(actual).filter(k=>!additional.includes(k)).sort(),Object.keys(expected).sort(),path);
        for(const key of Object.keys(expected))equivalent(actual?.[key],expected[key],`${path}.${key}`);
    } else assert.equal(actual,expected,path);
}
for(const trace of traces)test(`original parity: ${trace.name}`,()=>{
 const engine=createOneClickEngine();
 for(const [index,step] of trace.steps.entries()) {
  let result;for(const event of step.events)result=engine.dispatch(event);
  equivalent(result,{snapshot:step.snapshot,effects:step.effects},`${trace.name} checkpoint ${index} ${step.label}`);
 }
});

test('reference source hashes match the pre-extraction manifest',()=>{
 const manifest=JSON.parse(fs.readFileSync(new URL('./fixtures/source-manifest.json',import.meta.url)));
 for(const name of fs.readdirSync(new URL('./reference/',import.meta.url)).filter(x=>x.endsWith('.js'))) {
  const hash=crypto.createHash('sha256').update(fs.readFileSync(new URL(`./reference/${name}`,import.meta.url))).digest('hex');
  assert.equal(hash,manifest.sha256[`js/oneclick/${name}`],name);
 }
});
function readyEngine() {
 const engine=createOneClickEngine();
 for(const step of traces[0].steps.slice(0,29))for(const event of step.events)engine.dispatch(event);
 assert.ok(engine.getSnapshot().ready);return engine;
}
test('snapshots, response inputs and effects cannot mutate engine state',()=>{
 const engine=readyEngine();
 const data={prefix:[{text:'hello',logprob:-0.1}],best:[]};
 engine.dispatch({type:'prediction-response',time:2,data});data.prefix[0].text='external mutation';
 const saved=engine.getSnapshot();
 const result=engine.dispatch({type:'space',time:2.01});
 const after=engine.getSnapshot();
 result.snapshot.letters.phases.fill(-1);result.snapshot.typed_versions.push('external');
 result.snapshot.observations[0][0]=123;result.snapshot.words_by_letter.h[0].text='external';
 result.effects[0].distribs[0].distrib[0].logProb=123;
 assert.deepEqual(engine.getSnapshot(),after);
 assert.equal(saved.words_by_letter.h[0].text,'hello');
 assert.deepEqual(JSON.parse(JSON.stringify(after)),after);
});
test('sessions are independent and ticks advance exactly once, even after a stall',()=>{
 const a=readyEngine(),b=readyEngine(),before=b.getSnapshot();
 const result=a.dispatch({type:'frame',group:'letters',time:1000}).snapshot;
 assert.deepEqual(result.letters.phases,before.letters.phases.map(x=>(x+1)%before.letters.num_divs_time));
 assert.deepEqual(result.words,before.words);
 assert.deepEqual(b.getSnapshot(),before);
 a.dispatch({type:'speed-change',index:20});assert.equal(a.getSnapshot().words.period,before.words.period);
 assert.equal(a.getSnapshot().letters.period,0.84);
});
test('labels and rendered angles describe the selectable logical clocks',()=>{
 const s=readyEngine().getSnapshot();
 assert.deepEqual(s.words.clocks.filter(c=>c.active).map(c=>c.id),s.valid_word_indices);
 for(const group of [s.letters,s.words])for(const clock of group.clocks){
  assert.equal(clock.phase,group.phases[clock.id]);
  assert.equal(clock.angle,-Math.PI+(-Math.PI/2+2*Math.PI*clock.phase/group.num_divs_time));
 }
 assert.equal(s.words.clocks[85].label,'Undo');
});
test('import has no browser, timer, network or wall-clock dependency',()=>{
 const url=new URL('../../js/oneclick/engine/index.mjs',import.meta.url).href;
 const script=`const fail=()=>{throw Error('host dependency')};
 globalThis.setInterval=globalThis.setTimeout=globalThis.fetch=fail; Date.now=fail;
 const {createOneClickEngine}=await import(${JSON.stringify(url)});
 const e=createOneClickEngine();e.dispatch({type:'initialize',time:0});
 if(e.getSnapshot().ready)throw Error('Unexpected ready');`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:5000});
 assert.equal(result.status,0,result.stderr);
});
test('startup gating, early input, and invalid event contracts',()=>{
 const engine=createOneClickEngine();
 assert.throws(()=>engine.dispatch({type:'space',time:0}),/initialize/);
 assert.equal(engine.dispatch({type:'initialize',time:0}).effects.length,28);
 assert.throws(()=>engine.dispatch({type:'initialize',time:1}),/already/);
 assert.equal(engine.dispatch({type:'space',time:0}).effects.length,0);
 assert.throws(()=>engine.dispatch({type:'frame',group:'letters'}),/finite time/);
 assert.throws(()=>engine.dispatch({type:'frame',group:'wrong',time:1}),/group/);
 assert.throws(()=>engine.dispatch({type:'speed-change',index:99}),/speed/);
 assert.throws(()=>engine.dispatch({type:'unknown'}),/Unknown/);
});
