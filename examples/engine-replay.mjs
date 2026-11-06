import {createOneClickEngine} from '../js/oneclick/engine/index.mjs';

const engine = createOneClickEngine();
const initial = engine.dispatch({type: 'initialize', time: 0});
// This example supplies fixed responses. Real hosts execute the effects through an LM.
for (const effect of initial.effects) {
    if (effect.type === 'predict-characters') {
        engine.dispatch({type: 'character-response', index: effect.index, time: 0,
            data: {results: [...'abcdefghijklmnopqrstuvwxyz', "'"].map(token => ({token, logProb: Math.log(1 / 27)}))}});
    } else {
        engine.dispatch({type: 'prediction-response', time: 0,
            data: {prefix: [{text: 'hello', logprob: -0.1}], best: []}});
    }
}
engine.dispatch({type: 'frame', group: 'letters', time: 0.04});
engine.dispatch({type: 'frame', group: 'words', time: 0.04});
const click = engine.dispatch({type: 'space', time: 0.055});
console.log('First click distribution:', click.snapshot.formatted_observations[0]);
console.log('Host should execute:', click.effects[0]);
const response = engine.dispatch({type: 'prediction-response', time: 0.08,
    data: {prefix: [{text: 'hello', logprob: -0.1}], best: [{text: 'h', logprob: -0.2}]}});
console.log('Available word clocks:', response.snapshot.words.clocks.filter(clock => clock.active));
