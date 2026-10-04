// Browser-only transport. Response interpretation and placement belong to the engine.
import {makeCorsRequest, makeCorsPostRequest} from '../cors_request.js';
export function executePredictionEffects(effects, respond) {
    for (const effect of effects) {
        if (effect.type === 'predict-characters') {
            const url = 'https://nomontomcat.csail.mit.edu/LM/character/predict?' +
                new URLSearchParams({left: effect.left});
            makeCorsRequest(url, data => respond({type: 'character-response', index: effect.index, data}));
        } else if (effect.type === 'predict-words') {
            const {left, numBest, numPrefix, distribs, config} = effect;
            makeCorsPostRequest('https://api.imagineville.org/rec/distrib',
                {left, numBest, numPrefix, distribs, config},
                data => respond({type: 'prediction-response', data}));
        }
    }
}
