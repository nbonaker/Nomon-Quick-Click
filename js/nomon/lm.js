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
    // Admit globally by probability, preserving server order on ties. A full
    // next-letter group does not consume any more of the 17 shared slots.
    const ranked = predictions.map(item => ({word: item.word, weight: probabilityOf(item)}))
        .sort((a, b) => b.weight - a.weight);
    for (const {word, weight} of ranked) {
        if (admitted.length >= keys.num_words || weight <= keys.prob_thres) break;
        if (!word.startsWith(prefix) || seen.has(word)) continue;
        const key = keys.main_chars.indexOf(word.charAt(prefix.length));
        if (key < 0) continue;
        const slot = words[key].indexOf('');
        if (slot < 0) continue;
        words[key][slot] = word.length === 1 ? word + ' ' : word;
        admitted.push({key, slot, weight});
        seen.add(word);
    }
    const total = admitted.reduce((sum, item) => sum + item.weight, 0);
    for (const {key, slot, weight} of admitted) {
        priors[key][slot] = Math.log(keys.rem_prob * weight / total);
    }
    return {words, priors};
}

export const keyboardEffect = text => ({type: 'predict-keyboard', left: text, count: 25});

export function formatPredictions(data, prefix) {
    const {words, priors} = wordPriors(data?.words.predictions ?? [], prefix);
    return {word_predictions: words, word_prediction_probs: priors,
        key_probs: characterPriors(data?.characters.predictions ?? [])};
}

export class LanguageModel {
    constructor(model, onStatus, onMetrics) {
        this.request = createPredictionTransport(new URLSearchParams({model}), onStatus, onMetrics);
    }

    predict(text, prefix, ready) {
        this.request([keyboardEffect(text)], ({data}) => {
            // A rejected request leaves the editing and spelling clocks usable.
            // Never reuse a prediction list from an earlier spelling.
            this.spellingOnly = !data;
            Object.assign(this, formatPredictions(data, prefix));
            ready();
        });
    }
}
