import test from 'node:test';
import assert from 'node:assert/strict';
import * as keys from '../../js/nomon/kconfig.js';
import {splitContext, characterPriors, wordPriors} from '../../js/nomon/lm.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + ' versus ' + expected);
const probability = p => ({log_lower_bound: Math.log(p), log_retained_joint_mass: Math.log(p) - 10});
const candidate = (word, p) => ({word, probability: probability(p)});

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
