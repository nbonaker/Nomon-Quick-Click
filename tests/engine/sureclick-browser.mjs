import assert from 'node:assert/strict';

import {simulateSureClick} from '../../simulation/sureclick.mjs';
import {keyboardRequest} from '../../js/oneclick/textslinger-transport.mjs';

function mockReply(context, alphabet) {
    const prefix = context.left_context.match(/[a-z']+$/)?.[0] ?? '';
    const candidates = ['can','cat','could','be','dog','even','for','good','he','i','just',
        'know','like','my','no','of','put','the','we'];
    const words = candidates.filter(w => w.startsWith(prefix)).map(word =>
        ({word, probability: {log_lower_bound: Math.log(0.03)}}));
    const characters = alphabet.map(character => ({
        character, probability: {log_lower_bound: Math.log(character === "'" ? 0.1 : 0.03)}
    }));
    return {...context, words:{predictions:words}, characters:{predictions:characters}};
}

export async function checkSureClick(browser, origin) {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    page.setDefaultTimeout(6000);
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {value: undefined});
        window.elapsed = 0;
        performance.now = () => window.elapsed;
        window.spoken = [];
        speechSynthesis.speak = utterance => spoken.push(utterance.text);
    });
    let failNext = false, latency = 120;
    const metrics = () => page.locator('#prediction-metrics strong, #prediction-metrics span').allTextContents();
    await page.routeWebSocket('wss://textslinger.imagineville.org:8443/api/v1/ws', socket => {
        socket.send(JSON.stringify({version: 1, type: 'ready'}));
        socket.onMessage(async raw => {
            const req = JSON.parse(raw);
            requests.push(req);
            const context = req.future_contexts[0];
            const result = mockReply(context, req.output_characters);
            // Start from frame zero even when Chrome loads audio slowly.
            // open() stops the interval before releasing the first reply.
            if (req.revision === 1) await page.waitForFunction(() => !!window.kb);
            await page.evaluate(ms => { window.elapsed += ms; }, latency);
            socket.send(JSON.stringify({request_id:req.request_id, revision:req.revision,
                status:failNext ? 'invalid' : 'ok', data:{futures:[result]}}));
            failNext = false;
        });
    });
    const ready = () => page.waitForFunction(() => kb.fetched_words);
    async function open(query = '') {
        await page.goto(origin + '/html/keyboard.html' + query);
        await page.evaluate(async () => {
            const {keyboard, animationTimer} = await import(document.querySelector('script[type=module]').src);
            clearInterval(animationTimer);
            window.kb = keyboard;
            kb.audio_checkbox.checked = false;
        });
        await ready();
    }
    await open();
    assert.equal(await page.evaluate(() => kb.bc.clock_inf.uniformWeight), 0);
    assert.ok(await page.locator('#prediction-metrics').isVisible());
    assert.deepEqual(await metrics(), ['subword','120','120']);
    const snapshot = await page.evaluate(() => kb.words_on.map((i,n) => ({
        label: kb.clockgrid.clocks[i].text, prior: Math.exp(kb.word_score_prior[n]),
        score: kb.bc.clock_inf.cscores[i], key: i % (kb.n_pred + 1) === kb.n_pred
    })));
    assert.equal(snapshot.length, 52);
    const keys = snapshot.filter(x => x.key);
    assert.deepEqual(keys.map(x => x.label), [..."abcdefghijklmnopqrstuvwxyz'.,!?", 'Backspace','Clear','Undo',' ']);
    assert.ok(keys.find(x => x.label === "'").prior > keys.find(x => x.label === '.').prior);
    for (const item of keys) assert.ok(Math.abs(Math.log(item.prior) - item.score) < 1e-10);
    const req = requests[0];
    assert.equal(req.operation, 'lookahead');
    assert.equal(req.future_operation, 'both');
    assert.equal(req.model, 'subword');
    assert.deepEqual(req.future_contexts, [{tag:'current', left_context:''}]);
    assert.deepEqual(req.output_characters, [..."abcdefghijklmnopqrstuvwxyz' "]);
    assert.deepEqual(req.word_config, {beam_best:8, max_active_hypotheses:320});
    assert.equal(req.nbest, 25);
    assert.equal(req.input_channel.complete_prior, 0);
    // Advance the actual hands to noon and press the real switch until a winner.
    async function select(label, text) {
        const before = requests.length;
        const result = await page.evaluate(target => {
            const id = kb.words_on.find(i => kb.clockgrid.clocks[i].text === target);
            if (id === undefined) throw Error('Missing clock ' + target);
            const cu = kb.bc.clock_inf.clock_util;
            let presses = 0;
            while (kb.fetched_words && presses < 12) {
                const steps = (Math.floor(cu.num_divs_time / 2) + 1 - cu.cur_hours[id] + cu.num_divs_time) % cu.num_divs_time;
                for (let s = 0; s < steps; s++) kb.animate();
                kb.bc.latest_time = Date.now()/1000 - 0.03;
                window.dispatchEvent(new KeyboardEvent('keydown',{keyCode:32, key:' ', code:'Space'}));
                presses++;
            }
            return [kb.previous_winner === id, kb.typed, kb.textbox.text, kb.fetched_words];
        }, label);
        assert.deepEqual(result, [true,text,text,false], label);
        await ready();
        assert.equal(requests.length, before + 1);
        assert.equal(requests.at(-1).future_contexts[0].left_context, text);
    }
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown',{keyCode:32, repeat:true})));
    assert.equal(await page.evaluate(() => kb.bc.abs_click_times.length), 0);
    latency = 60;
    await select('a','a');
    assert.deepEqual(await metrics(), ['subword','90','120']);
    for (const [label, text] of [[' ','a '],['b','a b'],[' ','a b '],['c','a b c'],
        ['can','a b can '],['.','a b can. '],['Undo','a b can '],['Undo','a b c']]) {
        await select(label, text);
    }
    assert.deepEqual(await page.evaluate(() => spoken), ['a b can']);
    assert.deepEqual(await page.evaluate(() => kb.words_li.flat().filter(Boolean)), ['can','cat','could']);
    await select('Backspace','a b ');
    await select('Undo','a b c');
    await select('Clear','');
    const beforeFailure = await metrics();
    latency = 900;
    failNext = true;
    await select('Undo','a b c');
    assert.deepEqual(await metrics(), beforeFailure);
    assert.equal(await page.evaluate(() => kb.words_on.length), 35);
    latency = 210;
    await select('a','a b ca');
    assert.deepEqual(await metrics(), ['subword','75','210']);
    assert.deepEqual(await page.evaluate(() => kb.words_li.flat().filter(Boolean)), ['can','cat']);
    await open('?model=ngram&uniformWeight=0.01');
    assert.deepEqual(await metrics(), ['ngram','210','210']);
    assert.equal(await page.evaluate(() => kb.bc.clock_inf.uniformWeight), 0.01);
    await select('can', 'can ');
    await select('Undo', '');
    for (const width of [1440, 1024, 768]) {
        await page.setViewportSize({width, height: 900});
        await page.waitForFunction(() => kb.keygrid_canvas.window_width === innerWidth);
        assert.ok(await page.evaluate(() => {
            const box = id => document.getElementById(id).getBoundingClientRect();
            return box('prediction-metrics').bottom <= box('key_grid').top &&
                box('speed_slider').width > 60 && box('top_bar_top').width >= document.getElementById('top_bar_top').scrollWidth;
        }), 'SureClick toolbar fits ' + width);
    }
    await open('?bandwidth=adaptive');
    const learned = () => page.evaluate(() => kb.bc.clock_inf.kde.y_li.length);
    assert.equal(await page.evaluate(() => kb.bc.clock_inf.kde.bandwidth), 'adaptive');
    await select('c','c');
    await page.uncheck('#checkbox_learn');
    await select('a','ca');
    await select('n','can');
    assert.equal(await learned(), 0);
    await page.check('#checkbox_learn');
    await select(' ','can ');
    assert.equal(await learned(), 0);
    await select('c','can c');
    assert.ok(await learned() > 0);
    const calibration = () => page.evaluate(() => kb.bc.clock_inf.kde.dens_li);
    const original = await calibration();
    await page.evaluate(() => kb.change_speed(10));
    assert.notDeepEqual(await calibration(),original);
    await page.evaluate(() => kb.change_speed(5));
    assert.deepEqual(await calibration(),original);
    // Replay a complete, deterministic simulator trace against the actual
    // browser controls and frame loop. Check the target position and winner
    // after every press, including follow-up presses before a selection.
    await open('?uniformWeight=0.01&bandwidth=adaptive');
    const trial = await simulateSureClick({
        settings:{speed:5, uniformWeight:0.01, bandwidth:'adaptive'},
        phrase:{reference:'cab can',seed:'parity'}, user:'A',
        sample:()=>0.053, repeat:()=>({offset:0.031,lo:0.2,hi:0.6}), acquire:()=>1,
        predict:effect=>{
            const req=keyboardRequest(effect);
            return {key:effect.left,data:mockReply(req.future_contexts[0],req.output_characters)};
        }
    });
    assert.equal(trial.output,'cab can');
    assert.ok(trial.presses>trial.requests);
    for (const event of trial.events) {
        const observed = await page.evaluate(({id,offset}) => {
            const cu=kb.bc.clock_inf.clock_util;
            const phase=cu.cur_hours[id], label=kb.clockgrid.clocks[id].text;
            let elapsed=(cu.num_divs_time/2-phase)*0.04+offset;
            while (elapsed<0) elapsed+=cu.num_divs_time*0.04;
            const frames=Math.floor(elapsed/0.04);
            for(let i=0;i<frames;i++)kb.animate();
            const now=Date.now;
            Date.now=()=>100000;
            try {
                kb.bc.latest_time=100-(elapsed-frames*0.04);
                window.dispatchEvent(new KeyboardEvent('keydown',{keyCode:32,key:' ',code:'Space'}));
            } finally { Date.now=now; }
            return [phase,label,kb.fetched_words?null:kb.previous_winner];
        },event);
        assert.deepEqual(observed,[event.phase,event.intended===' ' ? ' ' : event.intended.trimEnd(),event.winner],
            JSON.stringify({event,observed}));
        if(event.winner!==null)await ready();
    }
    assert.equal(await page.evaluate(()=>kb.typed.trim()),trial.output);
    const count = requests.length;
    await open('?emoji=true&uniformWeight=0.05');
    assert.equal(await page.evaluate(() => kb.bc.clock_inf.uniformWeight), 0.05);
    assert.ok(await page.locator('#prediction-metrics').isHidden());
    assert.equal(requests.length, count);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('SureClick selection, weights, text, speech, Undo and prediction latency passed');
}
