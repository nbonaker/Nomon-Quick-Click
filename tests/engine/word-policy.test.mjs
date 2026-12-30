import assert from 'node:assert/strict';
import test from 'node:test';
import {createOneClickEngine, CLOCK_IDS as I} from '../../js/oneclick/engine/index.mjs';
import {WordPolicy} from '../../scripts/word-policy.mjs';

// Aim the real engine at a specified wrong clock to make rare error chains
// reproducible without depending on a particular timing distribution.
function trial(target, options, retries) {
    const engine = createOneClickEngine({...options, useClickOffset: false});
    const policy = new WordPolicy(target, retries);
    const send = event => engine.dispatch({time: 0, ...event});
    const choices = (...words) => words.map((text, rank) => ({text, logprob: -rank}));
    function reply(effects, words) {
        for (const {spin, wordRevision, eowRevision} of effects) {
            const data = {prefix: choices(...words), best: []};
            send({type:'prediction-response', wordRevision, spin, eowRevision, data});
            if (eowRevision) send({type:'eow-response', eowRevision, data});
        }
    }
    function aim(name, id) {
        const group = engine.getSnapshot()[name];
        assert.ok(group.clocks[id]?.active);
        const time = group.latest_time + group.period * (0.5 - group.phases[id] / group.num_divs_time);
        return send({type:name === 'words' ? 'enter' : 'space', time});
    }
    function press(role, selected, words = []) {
        const before = engine.getSnapshot();
        const action = policy.next(before);
        assert.equal(action.role, role);
        const {snapshot, effects} = aim(action.group, selected ?? action.id);
        const done = policy.accept(before, snapshot, action);
        reply(effects, words);
        return {...action, done, text: snapshot.typed};
    }
    const start = (...words) => reply(send({type:'initialize'}).effects, words);
    const commit = (id, ...words) => reply(aim('words', id).effects, words);
    return {policy, press, start, commit};
}

test('a missed corrective Undo adds a word to remove, even when it equals the target', () => {
    const {policy, press, start} = trial('boxes', {likelyCount:5});
    start();
    press('letter', undefined, ['boxes','pore']);
    assert.equal(press('choose', 1, ['cream']).text, 'pore ');
    const miss = press('undo-commit', 0, ['boxes']);
    assert.equal(miss.text, 'pore cream ');
    assert.equal(press('undo-commit', 0).done, false);
    const undos = [press('undo-commit'), press('undo-commit'), press('undo-commit')];
    assert.deepEqual(undos.map(a => a.text), ['pore cream ', 'pore ', '']);
    assert.equal(new Set([miss.draw, ...undos.map(a => a.draw)]).size, 4);
    assert.equal(policy.undos, 3);
    assert.equal(policy.retries, 0);
    assert.equal(press('letter', undefined, ['boxes']).attempt, 1);
    assert.equal(press('choose').done, true);
    assert.equal(policy.spellings, 2);
});

test('word-start errors use fresh draws and no spelling attempts, even with zero retries', () => {
    const {policy, press, start} = trial('yes', {likelyCount:3}, 0);
    start('yes','no');
    const draws = new Set();
    for (let i = 0; i < 4; i++) {
        const miss = press('choose', 1);
        assert.equal(miss.done, false);
        draws.add(miss.draw);
        draws.add(press('undo-commit', I.undo, ['yes','no']).draw);
    }
    assert.equal(draws.size, 8);
    assert.equal(press('choose').done, true);
    assert.equal(policy.spellings, 0);
    assert.equal(policy.retries, 0);
});

test('three consecutive Undo misses keep inserted words and end this target only', () => {
    const {policy, press, start} = trial('yes', {likelyCount:3});
    start('yes','no');
    press('choose', 1, ['and']);
    assert.equal(press('undo-commit', 0, ['the']).done, false);
    assert.equal(press('undo-commit', 0, ['a']).done, false);
    const end = press('undo-commit', 0);
    assert.equal(end.done, true);
    assert.equal(end.text, 'no and the a ');
    assert.equal(policy.committed, 'no and the a');
    assert.equal(policy.spellings, 0);
    assert.equal(policy.abandoned, true);
    assert.equal(policy.presses, 4);
});

test('a successful Undo breaks the streak even during a long repair', () => {
    const {policy, press, start} = trial('me', {spin:true});
    start('me','you');
    press('choose', 1, ['and']);
    for (let i=0;i<2;i++) {
        assert.equal(press('undo-commit', 0, ['then']).done, false);
        assert.equal(press('undo-commit', 0).done, false);
        assert.equal(press('undo-commit', undefined, ['and']).done, false);
        assert.equal(policy.undoMisses, 0);
    }
    assert.equal(policy.abandoned, false);
});

test('EOW opening the menu between Undo misses neither resets nor counts as a miss', () => {
    const {policy, press, start} = trial('yes', {eow:true});
    start('yes','no');
    press('choose', 1);
    for (let i=1;i<=3;i++) {
        press('open-undo');
        assert.equal(press('undo-commit', 1).done, i===3);
    }
    assert.equal(policy.committed, 'no');
    assert.equal(policy.abandoned, true);
});

test('a mistimed selection on the third letter-bearing pass stays in the text', () => {
    const {policy, press, start} = trial('boxes', {likelyCount:6});
    start();
    for (let i = 0; i < 3; i++) {
        assert.equal(press('letter', undefined, ['boxes','pore']).attempt, i);
        const result = press('choose', 1);
        assert.equal(result.done, i === 2);
        assert.equal(result.text, 'pore ');
        if (!result.done) press('undo-commit');
    }
    assert.equal(policy.retries, 2);
    assert.equal(policy.undos, 2);
    assert.equal(policy.committed, 'pore');
});

test('a missed Restore is corrected before the interrupted word resumes', () => {
    const {policy, press, start, commit} = trial('dogs', {likelyCount:5});
    start('cats');
    commit(0, 'dogs');
    assert.equal(press('choose', I.undo, ['fish']).text, '');
    assert.equal(press('restore', 0).text, 'fish ');
    assert.equal(press('undo-commit').text, '');
    // Restore now offers the rejected fish. Spell the deleted word instead.
    assert.equal(press('letter', undefined, ['cats']).restoring, 'cats');
    assert.equal(press('choose', undefined, ['dogs']).done, false);
    assert.equal(press('choose').text, 'cats dogs ');
    assert.equal(policy.spellings, 0);
    assert.equal(policy.committed, 'dogs');
    assert.equal(policy.undos, 2);
});

test('clearing a last spelling by mistake records an omission without an extra pass', () => {
    const {policy, press, start} = trial('boxes', {likelyCount:5}, 0);
    start();
    press('letter', undefined, ['boxes']);
    assert.equal(press('choose', I.undo).done, true);
    assert.equal(policy.committed, '');
    assert.equal(policy.spellings, 1);
});

test('SpinX charges only repeated letters and a mistimed final Respell grants no fourth pass', () => {
    const {policy, press, start} = trial('an', {spinx:true});
    start();
    for (let attempt = 0; attempt < 3; attempt++) {
        assert.equal(press('letter').attempt, attempt);
        assert.equal(press('letter', undefined, ['and']).attempt, attempt);
        if (attempt < 2) {
            assert.equal(press('respell').done, false);
            assert.equal(policy.spellings, attempt + 1);
        }
    }
    assert.equal(press('fallback', I.command).done, false);
    assert.equal(press('fallback').done, true);
    assert.equal(policy.committed, 'and');
    assert.equal(policy.spellings, 3);
    assert.equal(policy.spins, 2);
});

test('SpinX recovers from selecting a prediction instead of Respell', () => {
    const {policy, press, start} = trial('a', {spinx:true});
    start();
    press('letter', undefined, ['and']);
    assert.equal(press('respell', 0).text, 'and ');
    assert.equal(press('undo-commit').text, '');
    assert.equal(press('letter').attempt, 1);
    assert.equal(policy.spins, 0);
});

test('EOW persists through missed menu actions and charges Spell again on its first letter', () => {
    const {policy, press, start} = trial('z', {eow:true});
    start('z','a');
    press('choose', 1);
    for (const miss of [1, 2]) {
        press('open-undo');
        assert.equal(press('undo-commit', miss).done, false);
    }
    press('open-undo');
    assert.equal(press('undo-commit').text, '');
    assert.equal(policy.spellings, 0);
    press('letter', 0);
    press('open-complete');
    assert.equal(press('spell-again').done, false);
    assert.equal(policy.spellings, 1);
    assert.equal(press('letter').attempt, 1);
});

test('Spin counts wraps only on the first letter of the next pass', () => {
    const {policy, press, start} = trial('az', {spin:true});
    start();
    for (const attempt of [0,0,1,1,2,2]) {
        assert.equal(press('letter', undefined, ['anotherword']).attempt, attempt);
    }
    assert.equal(press('fallback').done, true);
    assert.equal(policy.spins, 2);
    assert.equal(policy.undos, 0);
    assert.equal(policy.retries, 2);
});
