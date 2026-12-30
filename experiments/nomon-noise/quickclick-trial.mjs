// QuickClick driver for new profile studies. Frozen studies keep their original
// selection policies. Use a fresh engine per phrase, with block calibration as
// appropriate. The caller owns the prediction cache, timing samples and cost.
import assert from 'node:assert/strict';
import {CLOCK_IDS as I} from '../../js/oneclick/engine/index.mjs';
import {DEFAULT_RETRIES,RETRY_POLICY,WordPolicy} from '../../scripts/word-policy.mjs';
const calibration=({mu,sigma2,n_samples})=>({mu,sigma2,n_samples});

function aim(engine,s,group,id,offset){
 const g=s[group],step=g.period/g.num_divs_time;
 assert(g.clocks[id]?.active&&Math.abs(step-.04)<1e-9);
 let wait=g.period/2-g.phases[id]*step;
 while(wait<.9||wait+offset<.9)wait+=g.period;
 const elapsed=wait+offset,ticks=Math.floor(elapsed/step),time=g.latest_time+step*ticks;
 // Add whole turns to replay the exact phase. The modeled time is computed separately.
 for(const group of ['letters','words'])engine.dispatch({type:'frame',group,time,ticks});
 return engine.dispatch({type:group==='letters'?'space':'enter',time:g.latest_time+elapsed});
}
export async function simulateQuickClickTrial({engine,phrase:p,user,predict,sample,cost,distance,
    maxRetries=DEFAULT_RETRIES,recognitionSeconds=.2,onAction}) {
 assert(Number.isSafeInteger(maxRetries)&&maxRetries>=0);
 const events=[],words=[],targets=p.reference.split(' '),setup=engine.dispatch({type:'initialize',time:0});
 let s,latest,wait=0,requests=0,seconds=0,letters=0,retries=0,spins=0,misses=0,dismiss=0;
 async function update(effects){
   assert(effects.length);latest=effects[0];requests+=effects.length;
   const replies=await Promise.all(effects.map(e=>predict(e)));
   for(const [i,e] of effects.entries())s=engine.dispatch({type:'prediction-response',wordRevision:e.wordRevision,eowRevision:e.eowRevision,spin:e.spin,time:0,data:replies[i].data}).snapshot;
   assert(s.ready&&s.word_response_complete);
   return replies.map(r=>r.key);
 }
 let keys=await update(setup.effects);
 const start=calibration(s.delay_model);
 const eow=!!s.eow, spin=!!s.spin;
 for(const [wi,target] of targets.entries()){
   const policy=new WordPolicy(target,maxRetries);
   let done=false;
   while(!done){
     const menu=s.eow?.view==='menu',n=s.observations.length;
     const action=policy.next(s);
     const {id,role,group,attempt,draw}=action;
     const g=s[group],letter=role==='letter';
     const err=sample(p.seed,wi,attempt,draw);
     const immediate=letter&&(spin?s.letter_phase==='shuffle':!eow||s.letter_model==='hybrid'||s.eow.repeat_length>0);
     const dt=cost(user,letter,g,id,err,wait,immediate);
     const a={wi,n,...action,err,dt,delay:wait,immediate,phase:g.phases[id],turn:g.num_divs_time,
        intended:g.clocks[id]?.label,options:s.valid_word_indices.map(i=>s.words.clocks[i].label),menu,requests:keys};
     assert(g.clocks[id]?.active,JSON.stringify({target,wi,n,id,role,opts:a.options}));
     seconds+=dt;wait=0;
     const before=s,press=aim(engine,s,group,id,err);s=press.snapshot;
     if(letter){
       letters++;a.phases=g.phases;a.evidence=s.observations.at(-1);
       assert(a.evidence.length===27&&a.evidence.every(Number.isFinite));
     }else{
       const {id:actual,command:cmd}=s.last_selection;
       a.selectedId=actual;a.selected=g.clocks[actual].label;a.cmd=cmd;
       if(actual!==id)misses++;
       if(cmd==='settings'){dismiss++;seconds+=.2}
       if(actual===I.command&&eow){
         if(s.eow.view==='waiting'){
           assert(n&&latest.distribs.length===(s.eow.search_length??n));
           const r=await predict(latest,true);requests++;a.completeKey=r.key;
           s=engine.dispatch({type:'eow-response',eowRevision:latest.eowRevision,time:0,data:r.data}).snapshot;
         }
         assert.equal(s.eow.view,'menu');
       }else if(group==='words'&&actual!==I.undo&&actual!==I.command){
         assert.equal(s.typed,before.typed+a.selected+' ');
       }
     }
     done=policy.accept(before,s,action);
     events.push(a);
     onAction?.(a,before,s);
     if(press.effects.length&&!(done&&wi===targets.length-1)){
       keys=await update(press.effects);wait=recognitionSeconds;
     }
   }
   retries+=policy.retries;spins+=policy.spins;
   words.push({target,spellingAttempts:policy.spellings,retries:policy.retries,undos:policy.undos,
     committed:policy.committed,...(policy.abandoned&&{abandoned:true})});
   assert(!s.observations.length&&(!eow||s.eow.view==='typing'));
 }
 const output=s.typed.trim();
 assert(retries<=targets.length*maxRetries&&seconds>0);
 return {output,errors:distance(p.reference,output),exact:Number(output===p.reference),seconds,chars:output.length,presses:events.length+dismiss,letters,retries,retryPolicy:RETRY_POLICY,maxRetries,requests,spins,misses,dismiss,start,end:calibration(s.delay_model),words,events};
}
