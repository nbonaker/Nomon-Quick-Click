// Browser-only transport. Response interpretation and placement belong to the engine.
import {makeCorsRequest, makeCorsPostRequest} from '../cors_request.js';
// Letters and words both come from Keith's server, as MIT's (nomontomcat) has been down since early November.
const LM_SERVER = 'https://api.imagineville.org';
// Each word request supersedes the ones before it: a slow reply to an earlier press is
// dropped, so it can't replace the words for what has been typed since.
let latestWordRequest = 0;

// Keith's server names each character "text" and the space "<sp>"; the engine reads "token" and " ", as
// MIT's server sent them. The scores pass through unchanged.
function asTokens(data) {
    const results = (data && data.results || []).map(item => ({
        token: item.token ?? (item.text === '<sp>' ? ' ' : item.text), logProb: item.logProb}));
    return {...data, results};
}

export function executePredictionEffects(effects, respond) {
    for (const effect of effects) {
        if (effect.type === 'predict-characters') {
            const url = LM_SERVER + '/character/predict?' + new URLSearchParams({left: effect.left});
            makeCorsRequest(url, data => respond({type: 'character-response', index: effect.index, data: asTokens(data)}));
        } else if (effect.type === 'predict-words') {
            const request = ++latestWordRequest;
            const {left, numBest, numPrefix, distribs, config} = effect;
            makeCorsPostRequest(LM_SERVER + '/rec/distrib',
                {left, numBest, numPrefix, distribs, config},
                data => {
                    if (request === latestWordRequest) respond({type: 'prediction-response', data});
                });
        }
    }
}
