// Executes frozen, unmodified production methods. Only browser/network hosts are stubbed.
import fs from 'node:fs';
import vm from 'node:vm';
import * as config from './reference/config.js';
import * as kconfig from './reference/kconfig.js';
import * as bc from './reference/broderclocks.js';
import * as bc_word from './reference/broderclocks_word.js';
const read = name => fs.readFileSync(new URL(`./reference/${name}.js`, import.meta.url), 'utf8');
export function createReference() {
    let now = 0, effects = [], lastSelection = null;
    const context = {config, kconfig, bc, bc_word, document:{hasFocus:()=>true},
        Date:{now:()=>now*1000}, console:{log(){},error(...args){throw Error(args.join(' '));}}};
    vm.createContext(context);
    vm.runInContext(read('keyboard').split('\nconst params =')[0].replace(/^import[^\n]*\n/gm,'')+'\nthis.Keyboard = Keyboard;',context);
    vm.runInContext(read('lm').replace(/^import[^\n]*\n/gm,'').replace('export class','class')+'\nthis.LanguageModel = LanguageModel;',context);
    const k = Object.create(context.Keyboard.prototype);
    const clock = {draw_face(){},draw_hand(){}};
    Object.assign(k,{full_init:false,typed:'',typed_versions:[],time_rotate:config.period_li[5],rotate_index:5,
        clock_centers:Array.from({length:27},()=>[0,0]),prev_data:null,
        play_audio(){},refresh_gaussian_plot(){},textbox:{draw_text(){}},
        clockgrid:{clocks:Array.from({length:27},()=>({...clock})),get_letter_clock_index:i=>i,
            get_clock_for_word_logical_index:()=>({...clock}),update_word_clocks(){}},
        eowgrid:{update(){}},wordgrid:{update(words,hint){k.undo_hint=hint;}},
        speed_slider:{},speed_slider_output:{}});
    const lm = Object.create(context.LanguageModel.prototype);
    Object.assign(lm,{parent:k,full_init:false,transition_matrix:[],full_word_update_complete:false,
        update_words(left,distribs){this.full_word_update_complete=false;
            effects.push({type:'predict-words',left,distribs,numBest:10,numPrefix:25,config:'nomon'});}});
    k.lm=lm;
    function snapshot() {
        const ci=k.bc?.clock_inf, wi=k.word_bc?.clock_inf;
        const group = b => b ? {period:b.clock_inf.time_rotate,num_divs_time:b.clock_inf.clock_util.num_divs_time,
            phases:b.clock_inf.clock_util.cur_hours,latest_time:b.latest_time} : null;
        return JSON.parse(JSON.stringify({ready:k.full_init,typed:k.typed,typed_versions:k.typed_versions,
            observations:ci?.observations??[],formatted_observations:ci?.format_observations()??[],
            words_by_letter:k.words_by_letter??{},best_words:k.best_words??[],literal_word:k.argmax_actual_typed_word??null,
            top_word:k.top_word??'',valid_word_indices:k.valid_word_indices??[],undo_hint:k.undo_hint??null,
            letters:group(k.bc),words:group(k.word_bc),delay_model:ci?.delay_model??null,
            cscores:ci?.cscores??[],press_seq:k.bc?.press_seq??0,phased_seq:k.bc?.phased_seq??-1,
            transition_matrix:lm.transition_matrix,word_response_complete:lm.full_word_update_complete,
            last_selection:lastSelection}));
    }
    return {getSnapshot:snapshot,dispatch(event){
        effects=[];now=event.time??now;
        const realNow=Date.now, realLog=console.log;
        Date.now=()=>now*1000;console.log=()=>{};
        try {
            switch(event.type){
                case 'initialize':
                    effects=kconfig.key_chars.map((left,index)=>({type:'predict-characters',index,left}));lm.update_words('',[]);break;
                case 'character-response':lm.recieve_transition_matrix(event.data,event.index);break;
                case 'prediction-response':lm.recieve_word_update(event.data);break;
                case 'frame':if(k.full_init)(event.group==='letters'?k.bc:k.word_bc).clock_inf.clock_util.increment();break;
                case 'space':if(k.full_init)k.on_press();break;
                case 'enter':
                    if(k.full_init && k.valid_word_indices.length){
                        const select=k.word_bc.select;
                        k.word_bc.select=function(...args){const id=select.apply(this,args);lastSelection={id,location:this.clock_inf.last_selected_loc};return id;};
                        k.on_enter();k.word_bc.select=select;
                    }break;
                case 'speed-change':k.change_speed(event.index);break;
                case 'word-clock-reflow':if(k.full_init)k.update_inline_word_clocks();break;
                default:throw Error(event.type);
            }
            return {snapshot:snapshot(),effects:JSON.parse(JSON.stringify(effects))};
        } finally {Date.now=realNow;console.log=realLog;}
    }};
}
