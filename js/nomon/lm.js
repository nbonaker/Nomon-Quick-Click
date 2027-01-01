import * as keys from './kconfig.js';
import {createPredictionTransport} from '../oneclick/prediction-transport.mjs';

// A completed word replaces only the unfinished suffix. Spaces and punctuation
// stay in the editor exactly as they were committed, including trailing spaces.
export function splitContext(text) {
    const prefix = text.match(/[a-z']+$/)?.[0] ?? '';
    return {left: text.slice(0, text.length - prefix.length), prefix};
}

function probabilityOf(item) {
    // A fixed prefix can have very small joint mass. Threshold the probability
    // conditioned on that prefix, before normalizing over the displayed words.
    const log = item.probability?.log_lower_bound;
    return Number.isFinite(log) ? Math.exp(log) : 0;
}

export function characterPriors(predictions) {
    const weights = new Map(predictions.map(item => [item.character, probabilityOf(item)]));
    const punctuation = 1 / keys.key_chars.length;
    // SureClick floors letters and space at 1% and includes period in their
    // normalization. The other punctuation clocks have fixed starting weights.
    weights.set('.', punctuation);
    let total = punctuation;
    for (const char of [...keys.main_chars, keys.space_char]) {
        const weight = Math.max(0.01, weights.get(char) ?? 0);
        weights.set(char, weight);
        total += weight;
    }
    const scale = (keys.rem_prob - keys.break_chars.length * punctuation - keys.back_prob) / total;
    return keys.key_chars.map(char => {
        if (char === keys.mybad_char) return Math.log(keys.undo_prob);
        if (char === keys.back_char || char === keys.clear_char) return Math.log(keys.back_prob);
        if (char !== '.' && keys.break_chars.includes(char)) return Math.log(punctuation);
        return Math.log(weights.get(char) * scale);
    });
}

export function wordPriors(predictions, prefix) {
    const words = keys.key_chars.map(() => Array(keys.n_pred).fill(''));
    const priors = keys.key_chars.map(() => Array(keys.n_pred).fill(-Infinity));
    const admitted = [];
    const seen = new Set();
    // Preserve SureClick's alphabetic admission order and the server's rank
    // within each next-letter group.
    for (const [key, char] of keys.main_chars.entries()) {
        let slot = 0;
        for (const item of predictions) {
            if (slot >= keys.n_pred || admitted.length >= keys.num_words) break;
            const word = item.word;
            if (!word.startsWith(prefix + char) || seen.has(word)) continue;
            const weight = probabilityOf(item);
            if (weight <= keys.prob_thres) continue;
            words[key][slot] = word.length === 1 ? word + ' ' : word;
            admitted.push({key, slot, weight});
            seen.add(word);
            slot++;
        }
    }
    const total = admitted.reduce((sum, item) => sum + item.weight, 0);
    for (const {key, slot, weight} of admitted) {
        priors[key][slot] = Math.log(keys.rem_prob * weight / total);
    }
    return {words, priors};
}

export class LanguageModel {
    constructor(model, onStatus, onMetrics) {
        this.request = createPredictionTransport(new URLSearchParams({model}), onStatus, onMetrics);
    }

    predict(text, prefix, ready) {
        this.request([{type: 'predict-keyboard', left: text, count: 25}], ({data}) => {
            // A rejected request leaves the editing and spelling clocks usable.
            // Never reuse a prediction list from an earlier spelling.
            this.spellingOnly = !data;
            const {words, priors} = wordPriors(data?.words.predictions ?? [], prefix);
            this.word_predictions = words;
            this.word_prediction_probs = priors;
            this.key_probs = characterPriors(data?.characters.predictions ?? []);
            ready();
        });
    }
}
