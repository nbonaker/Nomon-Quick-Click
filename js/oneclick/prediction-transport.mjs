// Browser-only transport. Response interpretation and placement belong to the engine.
import {createTextSlingerTransport} from './textslinger-transport.mjs';
import {makeCorsRequest, makeCorsPostRequest} from '../cors_request.js';
// Legacy HTTP API used by ?api=legacy.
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

function executeLegacyEffects(effects, respond, recordLatency) {
    for (const effect of effects) {
        if (effect.type === 'predict-characters') {
            const url = LM_SERVER + '/character/predict?' + new URLSearchParams({left: effect.left});
            makeCorsRequest(url, data => respond({type: 'character-response', index: effect.index, data: asTokens(data)}));
        } else if (effect.type === 'predict-words') {
            const request = ++latestWordRequest;
            const {left, numBest, numPrefix, distribs, config} = effect;
            const label = `[QuickClick legacy #${request}]`;
            console.log(label, 'left context', JSON.stringify(left));
            const started = performance.now();
            makeCorsPostRequest(LM_SERVER + '/rec/distrib',
                {left, numBest, numPrefix, distribs, config},
                data => {
                    if (request !== latestWordRequest) return;
                    if (Array.isArray(data?.prefix) || Array.isArray(data?.best)) {
                        recordLatency(performance.now() - started);
                        console.log(label, 'top word predictions', {
                            completions: (data.prefix ?? []).slice(0, 5).map(item => item.text),
                            wholeWords: (data.best ?? []).slice(0, 5).map(item => item.text),
                        });
                    }
                    respond({type: 'prediction-response', data});
                });
        }
    }
}

export function createPredictionTransport(params, onStatus, onMetrics = () => {}) {
    const legacy = params.get('api') === 'legacy';
    const model = legacy ? 'legacy' : (params.get('model') || 'subword');
    let count = 0, total = 0, maximum = 0;
    onMetrics(model, null, null);

    function recordLatency(ms) {
        count++;
        total += ms;
        maximum = Math.max(maximum, ms);
        onMetrics(model, total / count, maximum);
    }

    if (legacy) return (effects, respond) => executeLegacyEffects(effects, respond, recordLatency);
    return createTextSlingerTransport({model, onStatus, recordLatency});
}
