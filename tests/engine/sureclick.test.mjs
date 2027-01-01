import test from 'node:test';
import assert from 'node:assert/strict';
import * as keys from '../../js/nomon/kconfig.js';
import {ClockInference} from '../../js/nomon/clock_inference_engine.js';
import {num_divs_click, parseUniformWeight, period_li} from '../../js/nomon/config.js';
import {splitContext, characterPriors, wordPriors} from '../../js/nomon/lm.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + ' versus ' + expected);
const probability = p => ({log_lower_bound: Math.log(p), log_retained_joint_mass: Math.log(p) - 10});
const candidate = (word, p) => ({word, probability: probability(p)});

function inference(uniformWeight, speed = 5, bandwidth = 'fixed') {
    return new ClockInference({
        uniformWeight, bandwidth, time_rotate: period_li[speed], clock_centers: [[0,0],[0,0]],
        words_on: [0,1], histogram: {update() {}},
    }, {rel_click_times: []});
}

test('SureClick accepts fractional outlier weights and defaults to learned timing alone', () => {
    for (const value of [null, undefined, '', ' ', '0', 'bad', '-0.1', '1', '1.01', 'Infinity']) {
        assert.equal(parseUniformWeight(value), 0);
    }
    for (const weight of [0.001, 0.01, 0.05, 0.10]) {
        assert.equal(parseUniformWeight(String(weight)), weight);
    }
    assert.equal(inference().uniformWeight, 0);
});

test('SureClick mixes normalized timing bins at every speed, preserving original scores at zero', () => {
    for (let speed = 1; speed <= 20; speed++) {
        for (const weight of [0, 0.001, 0.01, 0.05, 0.10]) {
            const engine = inference(weight, speed);
            const {dens_li, Z} = engine.kde;
            let total = 0;
            for (let i = 0; i < num_divs_click; i++) {
                const time = ((i + 0.5) / num_divs_click - 0.5) * engine.time_rotate;
                const log = engine.get_score_inc(time);
                const raw = dens_li[i] / Z;
                if (weight === 0) assert.equal(log, Math.log(raw));
                close(Math.exp(log), (1 - weight) * raw + weight / num_divs_click);
                total += Math.exp(log);
            }
            close(total, 1);
        }
    }
});

test('SureClick limits outlier evidence and learns the same offsets for matched winners', () => {
    const original = inference(0), mixed = inference(0.01);
    const odds = engine => Math.exp(engine.get_score_inc(0.05) - engine.get_score_inc(0.60));
    assert.ok(odds(original) > 26000 && odds(mixed) < 1200);
    for (const engine of [original, mixed]) {
        engine.clock_util.cur_hours = [0, Math.floor(engine.clock_util.num_divs_time / 2)];
        engine.win_history = [1];
        for (const delay of [0.05, 0.60]) {
            engine.update_scores(delay);
            engine.update_history(delay);
        }
        engine.learn_scores(false);
        assert.equal(engine.kde.y_li.length, 0);
        engine.learn_scores(false);
        assert.equal(engine.kde.y_li.length, 2);
    }
    assert.deepEqual(mixed.kde, original.kde);
    assert.notDeepEqual(mixed.cscores, original.cscores);
    assert.ok(odds(mixed) < odds(original));
});

test('SureClick preserves exact spaces, punctuation and contractions in the editor', () => {
    for (const [left, prefix] of [['', ''], ['a b ', 'c'], ['can. ', ''], ["we can't ", "don'"], ['', "i'm"], ['ok!', 'hi']]) {
        assert.deepEqual(splitContext(left + prefix), {left, prefix});
    }
});

test('SureClick assigns the reference weights in displayed key order', () => {
    assert.deepEqual(keys.key_chars, [..."abcdefghijklmnopqrstuvwxyz'.,!?#$@ "]);
    const probs = characterPriors([
        {character:"'", probability:probability(0.2)}, {character:' ', probability:probability(0.07)}
    ]).map(Math.exp);
    const get = key => probs[keys.key_chars.indexOf(key)];
    for (const key of ['#','$','@']) close(get(key), 1/40);
    for (const key of [',','!','?']) close(get(key), 1/35);
    close(get("'") / get('a'), 20);
    close(get('.') / get('a'), 100/35);
    close(get(' ') / get('a'), 7);
    close(get('a'), 0.01 * (0.925 - 4/35 - 1/40) / (0.2 + 0.07 + 26*0.01 + 1/35));
});

test('SureClick conditions on the prefix and normalizes only admitted completions', () => {
    const {words, priors} = wordPriors([
        candidate('hell', 0.35), candidate('hello', 0.2), candidate('hells', 0.1),
        candidate('hellish', 0.003), candidate('other', 0.2), candidate('hello', 0.01),
    ], 'hell');
    assert.deepEqual(words.flat().filter(Boolean), ['hello','hells']);
    close(Math.exp(priors[keys.key_chars.indexOf('o')][0]), 0.925 * 2/3);
    close(Math.exp(priors[keys.key_chars.indexOf('s')][0]), 0.925 / 3);
    assert.ok(wordPriors([], '').priors.flat().every(v => v === -Infinity));
});

test('SureClick admits the highest probabilities across groups and the top three within each', () => {
    const candidates = [...'bcdefghijklmno', 'at', 'as', 'all', 'and', 'we'].map(word =>
        candidate(word, ({we:0.2, at:0.02, as:0.03, all:0.04, and:0.05})[word] ?? 0.01));
    const {words, priors} = wordPriors(candidates, '');
    assert.deepEqual(words[0], ['and','all','as']);
    assert.equal(words.flat().filter(Boolean).length, 17);
    assert.ok(words.flat().includes('we'));
    assert.ok(!words.flat().includes('o '));
    close(priors.flat().reduce((total, log) => total + Math.exp(log), 0), 0.925);
});

test('Undo cancels the pending winner without learning the preceding winner twice', () => {
    const engine = inference(0);
    engine.win_history = [-1];
    for (const delay of [0.01, 0.02, 'undo', 0.03, 0.04]) {
        engine.clock_history[0] = [[delay, 0]];
        engine.win_history[0] = 0;
        engine.learn_scores(delay === 'undo');
        assert.equal(engine.clock_history.length, engine.win_history.length);
        assert.ok(engine.clock_history.length <= 2);
    }
    assert.deepEqual(engine.kde.y_li, [0.03, 0.01]);
});

test('speed changes replay learned offsets once in chronological order', () => {
    for (const bandwidth of ['fixed','adaptive']) {
        const a = inference(0, 5, bandwidth), b = inference(0, 10, bandwidth);
        a.clock_util.change_period(period_li[10]);
        assert.deepEqual(a.kde.dens_li, b.kde.dens_li);
        a.clock_util.change_period(period_li[5]);
        for (const delay of [0.01, -0.03, 0.08, 0.2, 0.34]) {
            a.inc_score_inc(delay);
            b.inc_score_inc(delay);
        }
        for (const speed of [10, 9, 20, 10, 10]) a.clock_util.change_period(period_li[speed]);
        assert.deepEqual(a.kde, b.kde);
    }
});

test('adaptive bandwidth responds to recent variance, fixed stays at its initial width', () => {
    for (const bandwidth of ['fixed','adaptive']) {
        const engine = inference(0, 5, bandwidth);
        const {kde} = engine;
        for (let i=0; i<kde.n_ksigma; i++) engine.inc_score_inc(0.08);
        const narrow = kde.ksigma;
        for (let i=0; i<kde.n_ksigma; i++) engine.inc_score_inc(i%2 ? -0.1 : 0.3);
        const x = kde.y_li.slice(0,kde.n_ksigma);
        const mean = x.reduce((sum,v)=>sum+v,0)/x.length;
        const variance = x.reduce((sum,v)=>sum+(v-mean)**2,0)/x.length;
        close(kde.ave_sigma_sq(engine.n_hist, x.length), variance);
        if (bandwidth==='fixed') assert.equal(kde.ksigma,narrow);
        else {
            assert.ok(narrow < kde.ksigma0 && kde.ksigma > kde.ksigma0);
            close(kde.ksigma, kde.ns_factor * Math.sqrt(variance));
        }
    }
});
