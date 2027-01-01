// Selection and editing are identical for the browser and the simulator.
import * as config from './config.js';
import * as kconfig from './kconfig.js';
import {BroderClocks} from './broderclocks.js';
import {splitContext} from './lm.js';

export class SureClickSession {
    constructor({emoji = false, speed = config.default_rotate_ind, uniformWeight = 0, bandwidth = 'fixed'} = {}) {
        this.emoji_keyboard = emoji;
        this.n_pred = emoji ? 0 : kconfig.n_pred;
        this.uniformWeight = config.parseUniformWeight(uniformWeight);
        this.bandwidth = bandwidth === 'adaptive' ? 'adaptive' : 'fixed';
        this.rotate_index = speed;
        this.time_rotate = config.period_li[speed];
        this.typed = '';
        this.typed_versions = [];
        this.left_context = '';
        this.lm_prefix = '';
        this.init_locs();
    }

    startRound() {
        this.words_li = this.lm?.word_predictions;
        this.draw_words();
        if (!this.bc) {
            this.bc = new BroderClocks(this);
            this.bc.init_follow_up(this.word_score_prior);
        } else {
            this.bc.continue_select([this.words_on, this.words_off, this.word_score_prior,
                this.is_undo, false, false]);
        }
    }

    init_locs(){
        // Each key has n_pred reserved word slots followed by the key itself.
        // Keep the same indices even for empty or ineligible word slots.
        this.keys_li = this.emoji_keyboard ? kconfig.emoji_key_chars : kconfig.key_chars;
        this.win_diffs = [];
        for (const key of this.keys_li) {
            for (let i = 0; i < this.n_pred; i++) this.win_diffs.push(config.win_diff_base);
            const high = key === kconfig.mybad_char || key === kconfig.back_char;
            this.win_diffs.push(high ? config.win_diff_high : config.win_diff_base);
        }
        this.clock_centers = this.win_diffs.map(() => [0, 0]);
    }

    draw_words(){
        this.words_on = [];
        this.words_off = [];
        this.word_score_prior = [];
        for (const key of this.keys_li.keys()) {
            const start = key * (this.n_pred + 1);
            for (let i = 0; i < this.n_pred; i++) {
                if (this.words_li[key][i]) {
                    this.words_on.push(start + i);
                    this.word_score_prior.push(this.lm.word_prediction_probs[key][i]);
                } else {
                    this.words_off.push(start + i);
                }
            }
            this.words_on.push(start + this.n_pred);
            this.word_score_prior.push(this.emoji_keyboard ? 0 : this.lm.key_probs[key]);
        }
    }

    update_text(new_text) {
        this.typed_versions.push(this.typed);
        this.typed = new_text;
    }

    option(index) {
        const key = Math.floor(index / (this.n_pred + 1));
        const slot = index % (this.n_pred + 1);
        return slot === this.n_pred ? this.keys_li[key] : this.words_li[key][slot].trimEnd() + ' ';
    }

    make_choice(index) {
        const value = this.option(index);
        this.previous_winner = index;
        this.last_selection = value;
        this.is_undo = value === kconfig.mybad_char;
        if (this.is_undo) {
            if (this.typed_versions.length) this.typed = this.typed_versions.pop();
        } else if (value === kconfig.back_char) {
            if (this.typed) this.update_text(Array.from(this.typed).slice(0, -1).join(''));
        } else if (value === kconfig.clear_char) {
            this.update_text('');
        } else if (kconfig.break_chars.includes(value) && this.typed.endsWith(' ')) {
            this.update_text(this.typed.slice(0, -1) + value + ' ');
        } else if (index % (this.n_pred + 1) !== this.n_pred) {
            this.update_text(this.left_context + value);
        } else {
            this.update_text(this.typed + value);
        }
        const {left, prefix} = splitContext(this.typed);
        this.left_context = left;
        this.lm_prefix = prefix;
    }
}
