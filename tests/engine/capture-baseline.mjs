import fs from 'node:fs';
import {createReference} from './reference-harness.mjs';
const chars=[...'abcdefghijklmnopqrstuvwxyz',"'"];
// Fixed synthetic service recordings, deliberately include missing characters and duplicates.
const responses=chars.map((_,index)=>({type:'character-response',index,time:1,
    data:{results:[...chars.filter((_,j)=>j!==26).map((token,j)=>({token,logProb:Math.log(j===(index+1)%27?0.7:0.01)})),{token:' ',logProb:-0.2}]}}));
const predictions=(prefix,best=[],time=1)=>({type:'prediction-response',time,data:{prefix,best}});
const options=words=>words.map((text,i)=>({text,logprob:-i-0.1}));
const initial=predictions(options(['cats','apple','dog','CATS','zebra']));
const traces=[];
function scenario(name,wordFirst,run){
 const engine=createReference(),steps=[];let now=1;
 function step(events,label='') {events=Array.isArray(events)?events:[events];let result;
  for(const event of events){now=event.time??now;result=engine.dispatch(event);}
  steps.push({label,events,...result});return result.snapshot;}
 function frames(n){return step(Array.from({length:n},(_,i)=>[
  {type:'frame',group:'letters',time:now+(i+1)*0.04},
  {type:'frame',group:'words',time:now+(i+1)*0.04+0.001}]).flat(),`${n} frames`);}
 function choose(id){let s=engine.getSnapshot();let ticks=(Math.floor(s.words.num_divs_time/2)-s.words.phases[id]+s.words.num_divs_time)%s.words.num_divs_time;
  if(ticks)frames(ticks);s=engine.getSnapshot();return step({type:'enter',time:s.words.latest_time+s.words.period/2-s.words.phases[id]*s.words.period/s.words.num_divs_time},`choose ${id}`);}
 step({type:'initialize',time:0});
 for(const event of (wordFirst?[initial,...responses]:[...responses.slice().reverse(),initial]))step(event,'initial response');
 run({step,frames,choose,get:engine.getSnapshot,predictions,options});traces.push({name,steps});
}
scenario('space-predictions-commits-undo',true,({step,frames,choose,get})=>{
 frames(100);step({type:'space',time:5.08});
 step(predictions(options(['cats','cat','car','CATS']),options(['a','i','A']),5.1));choose(81);
 step(predictions(options(['cats','dog']),[],8));choose(85);
 step(predictions(options(['cats','dog']),[],10));
 frames(5);step({type:'space',time:11});step({type:'space',time:11.1});
 step(predictions(options(['cats','car','cab']),options(['ca','hi']),11.2));choose(85);
 step(predictions([],[],15));
 step({type:'space',time:15.01});step(predictions([],[],15.02));choose(84);
 step(predictions(options(['hello','world']),[],18));choose(get().valid_word_indices[0]);
 step(predictions([],[],22));choose(85);step(predictions([],[],26));choose(85);
});
scenario('ordering-speed-resize-late-responses',false,({step,frames,choose,get})=>{
 step({type:'frame',group:'letters',time:50});step({type:'frame',group:'words',time:50.003});
 step({type:'space',time:50.015});step({type:'space',time:50.02});
 step(predictions(options(['cats','car','cab']),options(['ca','hi']),50.04));
 frames(2);step({type:'word-clock-reflow'});
 step(predictions(options(['zoo','tea','dog']),options(['hi']),50.2));
 step(predictions(options(['cats','car','cab']),options(['ca']),50.3));
 step({type:'speed-change',index:20});frames(30);step({type:'space',time:53});
 step(predictions(options(['cats','cars','cabs']),options(['cat','car','cab']),53.1));
 choose(82);step(predictions([],[],56));step({type:'speed-change',index:0});frames(151);
});
scenario('equal-phases-tie-empty-and-delay-learning',true,({step,frames,choose})=>{
 step(predictions([],[],2));choose(85);step(predictions([],[],3));
 for(let i=0;i<4;i++){
  step(predictions(options(['a','b','c']),[],10+i*10));choose(0);
 }
 step(predictions([],[],60));choose(85);step(predictions([],[],65));choose(85);
 // Four active slots at bins 0,22,45,68; exact halfway between first two.
 step(predictions(options(['a','b','c']),[],70));
 const s=step({type:'word-clock-reflow'});
 step({type:'enter',time:s.words.latest_time+s.words.period/2-11*s.words.period/s.words.num_divs_time},'near-tie selection');
});
// The legacy readiness gate also opens after two word responses, before characters arrive.
{
 const reference=createReference(),steps=[];
 const events=[{type:'initialize',time:0},
  predictions(options(['a','b','c']),[],0),predictions(options(['a','b','c']),[],0),
  {type:'frame',group:'words',time:0},{type:'frame',group:'words',time:0},{type:'enter',time:0.4}];
 for(const event of events)steps.push({label:'exact tie and legacy readiness gate',events:[event],...reference.dispatch(event)});
 if(steps.at(-1).snapshot.last_selection.id!==3)throw Error('Expected first tied clock');
 traces.push({name:'early-word-responses-and-exact-tie',steps});
}
fs.writeFileSync(new URL('./fixtures/baseline.json',import.meta.url),JSON.stringify(traces)+'\n');
console.log(`Captured ${traces.length} scenarios, ${traces.reduce((n,t)=>n+t.steps.length,0)} checkpoints from frozen originals.`);
