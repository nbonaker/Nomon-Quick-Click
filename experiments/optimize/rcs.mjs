// Use the live scan order, prefix edits, Undo history and timer in a headless keyboard.
import assert from 'node:assert/strict';
import * as config from '../../js/rowcol/config.js';
import {textLayout} from '../../js/rowcol/kconfig.js';
import {Keyboard} from '../../js/rowcol/rowcol.js';
import {DEFAULT_RETRIES, MAX_UNDO_MISSES, RETRY_POLICY, UnresolvedWordError} from '../../scripts/word-policy.mjs';

const noop=()=>{},sink={push:noop};
const layouts=Array.from({length:8},(_,n)=>textLayout(n||1));
const keys=new Map(layouts[1].slice(1).flatMap((row,i)=>row.map((c,j)=>[c,[i+1,j]])));
const tick=config.ideal_wait_s*1000;
const deadline=ms=>Math.ceil(ms/tick-1e-9)*tick;

export const settings=Array.from({length:1400},(_,id)=>{
    const count=1+Math.floor(id/200),speed=1+Math.floor(id/10)%20,extra=(id%10)*200;
    return {id,count,speed,extra,interval:config.scan_delay_li[speed]*1000};
});
function distance(a,b){
    if(a===b)return 0;
    const v=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
        let d=v[0]; v[0]=i;
        for(let j=1;j<=b.length;j++){
            const old=v[j];
            v[j]=Math.min(v[j]+1,v[j-1]+1,d+(a[i-1]===b[j-1]?0:1));
            d=old;
        }
    }
    return v[b.length];
}

export async function simulateScan(p,s,get,{ready,columnMs=0,retries=DEFAULT_RETRIES,delay=200,trace=null,jitter}={}){
    assert(Number.isSafeInteger(retries) && retries >= 0);
    const outcomes=[];
    const {count,speed,extra}=s,words=p.reference.split(' ');
    const k=Object.assign(Object.create(Keyboard.prototype),{
        typed:'',btyped:'',ctyped:[],context:'',old_context_li:[''],last_add_li:[0],left_context:'',lm_prefix:'',
        word_count:count,row_scan:-1,col_scan:-1,emoji_keyboard:false,in_session:false,
        keygrid:{target_layout:layouts[count],draw_layout:noop},lm:{predict:noop,word_predictions:[]},
        textbox:{draw_text:noop},show_status:noop,draw_scan:noop,abs_click_times:sink,rel_click_times:sink,
        click_scan_positions:sink,scan_delay:config.scan_delay_li[speed],extra_delay:config.extra_delay_li[10-extra/200]
    });
    const m={presses:0,items:0,row_misses:0,item_misses:0,wrong_letters:0,wrong_predictions:0,
        corrections:0,undos:0,recovery_misses:0,recovery_failures:0,expired:0,early:0,
        predictions:0,letters:0,spaces:0,timeout_ms:0,correction_ms:0,
        targets:0,ready_ms:0,missed_windows:0,skipped_rows:0,skipped_columns:0,late_row_targets:0,late_word_targets:0,
        word_targets:0,missed_word_rows:0,initial_skips:0,delay_ms:0};
    let t=0,wi=0,pos=0;
    function event(what,detail){
        if(trace)trace.push({what,t,r:k.row_scan,c:k.col_scan,typed:k.typed,next:k.next_scan_time*1000,detail});
    }
    function step(){
        t=deadline(k.next_scan_time*1000);
        k.update_scan_time(false,t/1000);
        if(trace)event('tick');
    }
    function press(time,goal){
        assert(time>=t);
        t=time; k.update_scan_time(true,t/1000);m.presses++;
        if(trace)event('press',goal);
    }
    function timeout(){
        const begin=t;
        while(k.col_scan!==-1)step();
        m.timeout_ms+=t-begin;
    }
    // Project future highlights with the same 40 ms timer as Keyboard.animate.
    // Do not advance the actual keyboard until the noisy press time is known.
    function aim(index,column,offset,earliest){
        let start=t,end=deadline(k.next_scan_time*1000);
        let i=column?k.col_scan:k.row_scan,pass=k.col_scan_count;
        const len=column?k.scan_items().length:k.keygrid.target_layout.length;
        const first=column||k.lm.word_predictions.length?0:1;
        for(let n=0;n<128;n++){
            const mid=(start+end)/2;
            if(i===index){
                const click=Math.round(mid+offset);
                if(mid>=earliest && click>=earliest && click>t){
                    if(trace)event('aim',{column,index,mid,offset,click,earliest});
                    return click;
                }
                m.missed_windows++;
                if(column)m.skipped_columns++;
                else {m.skipped_rows++;if(!index)m.missed_word_rows++;}
            }
            if(++i===len){
                i=first;
                if(column && ++pass===config.scan_abort_count)return null;
            }
            start=end; end=deadline(start+s.interval+(i===0?extra:0));
        }
        throw Error('Unreachable highlight');
    }
    function scan(row,col,attempt,intent){
        // One target decision, made while row scanning proceeds. If the user
        // misses the row, the intended item is already known on the next pass.
        const needed=ready(p.seed,wi,attempt,intent,row===0?'prediction':'letter');
        const earliest=t+Math.max(0,needed-(m.items?delay:0));
        if(trace)event('target',{row,col,needed,earliest,wi,attempt,intent});
        m.targets++;m.ready_ms+=needed;
        if(!row)m.word_targets++;
        for(let cycle=0;cycle<100;cycle++){
            const noiseAt=role=>{
                // Share each first item press with the corresponding QuickClick action.
                // Row presses and extra passes have independent keys.
                const key=cycle===0&&role===1?intent:['scan',intent,cycle,role];
                return 1000*jitter(p.seed,wi,attempt,key);
            };
            const skipped=m.skipped_rows;
            const tr=aim(row,false,noiseAt(0),Math.max(t,earliest));
            assert(tr>t);
            if(!cycle && m.skipped_rows>skipped){
                m.late_row_targets++;if(!row)m.late_word_targets++;
                m.initial_skips+=m.skipped_rows-skipped;
            }
            while(deadline(k.next_scan_time*1000)<=tr)step();
            press(tr,[row,-1]);
            if(k.row_scan!==row){m.row_misses++;timeout();continue;}
            const tc=aim(col,true,noiseAt(1),t+columnMs);
            if(tc===null){m.expired++;timeout();continue;}
            while(deadline(k.next_scan_time*1000)<=tc)step();
            if(k.col_scan===-1){
                m.expired++;press(tc,[row,col]);timeout();continue;
            }
            const actual=k.scan_items()[k.col_scan],ok=k.col_scan===col;
            press(tc,[row,col]);m.items++;
            if(!ok)m.item_misses++;
            if(actual==='@')m.undos++;
            return {ok,actual};
        }
        throw new UnresolvedWordError('100 scan timeouts attempting '+words[wi]);
    }
    async function load(){
        if(k.fetched_words)return;
        const request=get(count,k.typed,k.lm_prefix);
        k.lm.word_predictions=Array.isArray(request)?request:await request;
        if(m.items){t+=delay;m.delay_ms+=delay;}
        k.on_word_load(t/1000);
        if(trace)event('ready',k.lm.word_predictions);
    }
    for(const word of words){
        let spellings=0, starting=true, done=false, actions=0, abandoned=false;
        const seen=new Map();
        const atStart=k.typed;
        pos=0;
        function select(goal,key){
            if(++actions>150+(retries+1)*(word.length+2)){
                throw new UnresolvedWordError('RCS stuck on '+word+' after '+(actions-1)+' item selections');
            }
            const attempt=Math.max(0,spellings-1);
            const name=attempt+'/'+key,occurrence=seen.get(name)??0;
            seen.set(name,occurrence+1);
            return scan(...goal,attempt,occurrence ? key+'-'+occurrence : key);
        }

        // Return to the text immediately preceding the failed selection.
        // A missed Undo can add another edit. An accidental Undo can also
        // delete an earlier word, which must be re-entered before continuing.
        async function restore(before,depth){
            let undoMisses=0;
            while(k.typed!==before){
                await load();
                let goal=keys.get('@');
                // Backspace adds history even as it removes text. Keep a
                // correctly retyped prefix and restore the remaining suffix.
                const restoredPrefix=k.last_add_li.at(-1)>0 && before.startsWith(k.typed);
                if(k.last_add_li.length<=depth || restoredPrefix){
                    if(before.startsWith(k.typed)){
                        const missing=before.slice(k.typed.length);
                        const wordEnd=missing.indexOf(' ');
                        const rank=wordEnd<0 ? -1 : k.lm.word_predictions.indexOf(k.lm_prefix+missing.slice(0,wordEnd));
                        goal=rank<0 ? keys.get(missing[0]) : [0,rank];
                    }else if(k.typed.startsWith(before)){
                        // Undo of a Backspace puts the erased letter back.
                        goal=keys.get('#');
                    }
                }
                const {ok}=select(goal,'corrective-undo');
                if(!ok)m.recovery_misses++;
                // A row timeout makes no edit. Only actual attempts to select
                // Undo count, not Backspace or re-entry of a deleted word.
                undoMisses=goal===keys.get('@')&&!ok ? undoMisses+1 : 0;
                if(undoMisses===MAX_UNDO_MISSES)return false;
            }
            return true;
        }

        while(!done){
            await load();
            const rank=k.lm.word_predictions.indexOf(word);
            const target=rank>=0?word:word[pos]??' ';
            const letter=rank<0&&target!==' ';
            const goal=rank>=0?[0,rank]:keys.get(target);
            if(letter && starting){spellings++;starting=false;}
            const before=k.typed,depth=k.last_add_li.length,start=t;
            const result=select(goal,letter?pos:'enter');
            if(!result.ok){
                if(rank>=0)m.wrong_predictions++;else m.wrong_letters++;
                if(spellings<=retries){
                    m.corrections++;
                    const restored=await restore(before,depth);
                    m.correction_ms+=t-start+(restored||wi+1<words.length?delay:0);
                    if(!restored){
                        m.recovery_failures++;
                        abandoned=true;
                        break;
                    }
                    starting=true;
                    continue;
                }
                // A final spelling can still need more characters and a space.
                // Leave the mistaken item in place and finish that pass.
            }
            if(rank>=0){m.predictions++;done=true;}
            else if(!letter||result.actual===' '){m.spaces++;done=true;}
            else{m.letters++;pos++;}
        }
        outcomes.push({target:word,spellingAttempts:spellings,retries:Math.max(0,spellings-1),
            committed:k.typed.slice(atStart.length).trim(),...(abandoned&&{abandoned:true})});
        wi++;
    }
    const output=k.typed.replace(/ $/,'');
    const errors=distance(words,output?output.split(' '):[]);
    assert.equal(m.predictions+m.spaces+m.recovery_failures,words.length);
    assert.equal(m.targets,m.items);
    assert.equal(m.delay_ms,delay*(m.items-1));
    assert(outcomes.every(w=>w.spellingAttempts<=retries+1)&&t>0&&Number.isFinite(t));
    return {phrase_id:p.phrase_id,output,words:outcomes,errors,exact:Number(output===p.reference),
        chars:output.length,seconds:t/1000,retryPolicy:RETRY_POLICY,maxRetries:retries,
        retries:outcomes.reduce((n,w)=>n+w.retries,0),...m};
}
