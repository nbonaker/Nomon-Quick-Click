import test from 'node:test';
import assert from 'node:assert/strict';
import * as keys from '../../js/nomon/kconfig.js';
import {ClockInference} from '../../js/nomon/clock_inference_engine.js';
import {num_divs_click, parseUniformWeight, period_li} from '../../js/nomon/config.js';
import {splitContext, characterPriors, wordPriors} from '../../js/nomon/lm.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + ' versus ' + expected);
const probability = p => ({log_lower_bound: Math.log(p), log_retained_joint_mass: Math.log(p) - 10});
const candidate = (word, p) => ({word, probability: probability(p)});

function inference(uniformWeight, speed = 5) {
    return new ClockInference({
        uniformWeight, time_rotate: period_li[speed], clock_centers: [[0,0],[0,0]],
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

test('SureClick keeps the original three per next letter, 17 total and alphabetic admission', () => {
    const candidates = ['we','at','as','all','and', ...'bcdefghijklmno'].map(word => candidate(word, 0.02));
    const {words, priors} = wordPriors(candidates, '');
    assert.deepEqual(words[0], ['at','as','all']);
    assert.equal(words.flat().filter(Boolean).length, 17);
    assert.ok(!words.flat().includes('we'));
    close(priors.flat().reduce((total, log) => total + Math.exp(log), 0), 0.925);
});
