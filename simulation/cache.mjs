// Only prediction replies can cross studies. Never reuse an old trial result.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {deflateRawSync, inflateRawSync} from 'node:zlib';
import {setTimeout as sleep} from 'node:timers/promises';
import {PredictionClient} from '../js/oneclick/vendor/textslinger/client.mjs';
import {wordRequest, completionRequest, wordResponse, keyboardRequest, keyboardResponse} from '../js/oneclick/textslinger-transport.mjs';
import {server,ref,hash} from './input.mjs';

export function payload(effect, complete=false) {
    if(effect.type==='predict-keyboard')return {...keyboardRequest(effect),model:'subword'};
    const p=effect.type==='complete-words' ? completionRequest(effect.left,effect.count) : wordRequest(effect,complete);
    assert.deepEqual(p.word_config,{beam_best:8,max_active_hypotheses:320});
    assert.equal(p.nbest,effect.type==='complete-words'?effect.count:complete||effect.spin?.length>0?7:200);
    // Match the precision of the verified QuickClick caches on the wire.
    for(const row of p.input_events??[]) for(const a of row.alternatives) {
        if(a.log_likelihood!=='-inf') a.log_likelihood=Math.round(a.log_likelihood*1e7)/1e7;
    }
    // Preserve the property order used by the earlier request fingerprints.
    const {word_config,...body}=p;
    return {...body,word_config,model:'subword'};
}

export async function connect(path,{offline=false,concurrency=8,onMiss}={}) {
    const stats={hits:0, imported:0, network:0, retries:0};
    if(offline&&!existsSync(path))throw new Error('Offline replay requires the prediction cache at '+path);
    if(!offline){
        const health=await (await fetch(server+'/health',{signal:AbortSignal.timeout(20000)})).json();
        const workers=health.workers.filter(w=>w.model==='subword');
        assert.equal(health.status,'ready');
        assert(workers.length>0);
        for(const w of workers) assert.deepEqual([health.server_version,w.textslinger_version,
            w.textslinger_code_sha256,w.torch_version,w.constructor,w.word_config,w.character_config],ref);
    }
    const db=new DatabaseSync(path,{readOnly:offline,timeout:15000});
    if(!offline) db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, blob BLOB) WITHOUT ROWID');
    const store=offline?null:db.prepare('INSERT OR IGNORE INTO requests VALUES(?,?)');
    const prior=offline?[]:['spin-all-search','search-parameters','eow-local-hybrid']
        .map(n=>'test-results/'+n+'-r1/layout-cache.sqlite').filter(existsSync)
        .map(f=>new DatabaseSync(f,{readOnly:true}));
    const indexes=[db,...prior].map(d=>d.prepare('SELECT blob FROM requests WHERE id=?'));
    const clients=Array.from({length:concurrency},()=>({session_id:randomUUID().replaceAll('-',''),revision:0}));
    const idle=clients.slice(), queue=[], pending=new Map(), menus=new Map();

    async function fetchReply(p,key){
        const slot=idle.pop()??await new Promise(resolve=>queue.push(resolve));
        try {
            for(let attempt=0;;attempt++){
                try{
                    if(!slot.conn){slot.conn=new PredictionClient(server,'websocket');await slot.conn.open();}
                    const revision=++slot.revision;
                    const {response:r}=await slot.conn.predict({...p,session_id:slot.session_id,revision,
                        request_id:String(revision),deadline_ms:30000});
                    if(r.status!=='ok')throw Error(r.status+' '+JSON.stringify(r.error));
                    const keyboard=p.lane==='sureclick';
                    const cfg=(keyboard?r.search.futures[0]:r.search).words.config;
                    assert.equal(cfg.beam_best,8);
                    assert.equal(cfg.max_active_hypotheses,320);
                    // The SureClick adapter needs conditional probability bounds
                    // and character predictions as well as completion scores.
                    const n=p.input_events?.length??0;
                    const data=keyboard ? keyboardResponse(r.data,p.future_contexts[0].left_context)
                        : wordResponse(r.data,n,p.lane==='spin-0'&&n>0)[0].data;
                    assert((keyboard?data:r.data).words.predictions.length<=p.nbest);
                    if(n){
                        const scale=p.input_events.reduce((s,row)=>s+Math.max(0,...row.alternatives.map(
                            a=>a.log_likelihood==='-inf'?-Infinity:a.log_likelihood)),0);
                        assert(Math.abs(scale-data.removedEventLogScale)<1e-6);
                    }
                    const reply={key,data};
                    store.run(key,deflateRawSync(JSON.stringify(reply),{level:1}));
                    stats.network++;
                    return reply;
                }catch(error){
                    slot.conn?.close();slot.conn=null;
                    if(error.code==='ERR_ASSERTION'||attempt>=4)throw error;
                    stats.retries++;await sleep(500*2**attempt);
                }
            }
        }finally{
            if(queue.length)queue.shift()(slot);
            else idle.push(slot);
        }
    }
    function predict(effect,complete=false) {
        const p=payload(effect,complete);
        // Keep the original cache prefix so archived predictions remain usable.
        const key=hash(['bonaker-night',ref[2],p]);
        if(pending.has(key)){stats.hits++;return pending.get(key);}
        for(const [i,index] of indexes.entries()){
            const hit=index.get(key);
            if(!hit)continue;
            const {key:id,data}=JSON.parse(inflateRawSync(hit.blob));
            assert.equal(id,key);
            if(p.lane==='sureclick'){
                assert.equal(data.left_context,p.future_contexts[0].left_context);
                assert(data.words.predictions.length<=p.nbest&&data.characters.predictions.length);
            }else assert(data.prefix.length+data.best.length<=p.nbest);
            if(i){stats.imported++;store.run(key,hit.blob);}
            else stats.hits++;
            return {key,data};
        }
        if(offline&&onMiss)return onMiss(effect,complete);
        assert(!offline,'Missing cached prediction '+key);
        const task=fetchReply(p,key).finally(()=>pending.delete(key));
        pending.set(key,task);
        return task;
    }
    // RCS menus exactly match the browser's selected count, even for a
    // prefix that has previously been requested with a different count.
    async function scan(count,typed,prefix){
        assert(typed.endsWith(prefix));
        const key=count+'/'+typed;
        if(menus.has(key)){stats.hits++;return menus.get(key);}
        const {data}=await predict({type:'complete-words',left:typed,count});
        const words=[...new Set(data.prefix.map(w=>w.text).filter(w=>w.startsWith(prefix)))].slice(0,count);
        if(menus.size>=50000)menus.delete(menus.keys().next().value);
        menus.set(key,words);
        return words;
    }
    async function close(){
        await Promise.allSettled([...pending.values()]);
        for(const c of clients)c.conn?.close();
        for(const d of [...prior,db])d.close();
    }
    return {predict,scan,stats,close};
}
