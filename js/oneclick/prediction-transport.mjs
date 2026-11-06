// Browser-only transport. Response interpretation and placement belong to the engine.
import {makeCorsRequest, makeCorsPostRequest} from '../cors_request.js';
// Each word request supersedes the ones before it: a slow reply to an earlier press is
// dropped, so it can't replace the words for what has been typed since.
let latestWordRequest = 0;
export function executePredictionEffects(effects, respond) {
    for (const effect of effects) {
        if (effect.type === 'predict-characters') {
            const url = 'https://nomontomcat.csail.mit.edu/LM/character/predict?' +
                new URLSearchParams({left: effect.left});
            makeCorsRequest(url, data => respond({type: 'character-response', index: effect.index, data}));
        } else if (effect.type === 'predict-words') {
            const request = ++latestWordRequest;
            const {left, numBest, numPrefix, distribs, config} = effect;
            makeCorsPostRequest('https://api.imagineville.org/rec/distrib',
                {left, numBest, numPrefix, distribs, config},
                data => {
                    if (request === latestWordRequest) respond({type: 'prediction-response', data});
                });
        }
    }
}
