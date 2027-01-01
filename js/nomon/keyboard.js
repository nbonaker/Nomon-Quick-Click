import * as widgets from './widgets.js';
import {setFont} from './widgets.js';
import * as infoscreen from './info_screens.js';
import * as kconfig from './kconfig.js';
import * as config from './config.js';
import * as bc from './broderclocks.js';
import {LanguageModel, splitContext} from './lm.js';

/**
 * The main class that orchestrates the interactive aspects of the keyboard.
 * @param {number} user_id - The id of the current user. If no backend, then null.
 * @param {boolean} first_load - Whether it is the users first time. If no backend, then null.
 * @param {boolean} emoji - Whether to initialize the emoji version of the keyboard
 * @param {Array|null} prev_data - Prior calibration and preferences data for the user. If no backend, then null.
 */
class Keyboard{
    constructor(user_id, first_load, emoji, prev_data){
        console.log(prev_data);
        this.user_id = user_id;
        this.prev_data = prev_data;
        this.emoji_keyboard = emoji;
        this.uniformWeight = config.parseUniformWeight(params.get('uniformWeight'));
        document.getElementById('prediction-metrics').hidden = emoji;

        if (this.emoji_keyboard){
            this.n_pred = 0;
        } else {
            this.n_pred = kconfig.n_pred;
        }


        this.keygrid_canvas = new widgets.KeyboardCanvas("key_grid", 1);
        this.clockface_canvas = new widgets.KeyboardCanvas("clock_face", 2);
        this.clockhand_canvas = new widgets.KeyboardCanvas("clock_hand", 3);
        this.output_canvas = new widgets.OutputCanvas("output", this.keygrid_canvas.screen_height / 2 + this.keygrid_canvas.topbar_height);

        this.run_on_focus = false;

        window.addEventListener('keydown', function (e) {
            e.preventDefault();
            if (e.keyCode === 32 && !e.repeat) {
                this.on_press();
            }
        }.bind(this), false);
        // document.onkeypress = function() {this.on_press();}.bind(this);
        document.onmousedown = function() {
            this.increment_info_screen();}.bind(this);
        window.addEventListener("resize", this.displayWindowSize.bind(this));

        this.left_context = "";
        this.lm_prefix = "";

        this.init_locs();
        if (this.prev_data && this.prev_data.rotate_index !== null) {
            this.rotate_index = this.prev_data.rotate_index;
        }else{
            this.rotate_index = config.default_rotate_ind;
        }
        this.time_rotate = config.period_li[this.rotate_index];
        this.pre_phrase_rotate_index = this.rotate_index;
        this.allow_slider_input = true;

        this.typed = "";
        this.typed_versions = [];
        this.full_init = false;
        this.fetched_words = false;
        this.prediction_status = '';
        if (!emoji) {
            this.model = params.get('model') || 'subword';
            this.lm = new LanguageModel(this.model, message => {
                this.prediction_status = message;
                this.show_status();
            }, (model, mean, maximum) => {
                document.getElementById('prediction-model').textContent = model;
                document.getElementById('latency-mean').textContent = mean === null ? '—' : Math.round(mean);
                document.getElementById('latency-max').textContent = maximum === null ? '—' : Math.round(maximum);
            });
        }

        this.start_tutorial = first_load;
        this.in_info_screen = first_load;

        this.in_tutorial = false;
        this.in_finished_screen = false;
        this.init_ui();
        if (!emoji) this.request_predictions();
    }

    /**
     * Continues the construction process after the Promises from the language model have completed.
     */
    continue_init(){
        this.bc_init = false;
        this.previous_undo_text = '';
        this.previous_winner = 0;

        this.bc = new bc.BroderClocks(this);
        this.full_init=true;
        this.bc.init_follow_up(this.word_score_prior);

        this.histogram.update(this.bc.clock_inf.kde.dens_li);

    }

    /**
     * Initializes the UI aspects (KeyGrid, ClockGrid, Clocks, Lables, Histogram, TextBox).
     */
    init_ui(){
        this.speed_slider = document.getElementById("speed_slider");
        this.speed_slider.disabled = !this.emoji_keyboard;
        this.speed_slider_output = document.getElementById("speed_slider_value");
        this.speed_slider_output.innerHTML = this.rotate_index;
        this.speed_slider.value = this.rotate_index;

        this.speed_slider.oninput = function() {
            this.speed_slider_output.innerHTML = this.speed_slider.value;
            this.change_speed(this.speed_slider.value);
        }.bind(this);

        // this.tutorial_button = document.getElementById("tutorial_button");
        // this.tutorial_button.onclick = function(){
        //     if (!this.in_session && !this.in_info_screen) {
        //         if (this.in_tutorial){
        //             this.end_tutorial();
        //             this.session_button.className = "btn clickable";
        //             this.change_user_button.className = "btn clickable";
        //             this.info_button.className = "btn clickable";
        //         } else {
        //             this.init_tutorial();
        //             this.session_button.className = "btn unclickable";
        //             this.change_user_button.className = "btn unclickable";
        //             this.info_button.className = "btn unclickable";
        //         }
        //
        //     }
        // }.bind(this);

        this.change_user_button = document.getElementById("send_button");
        if (this.user_id) {
            this.change_user_button.onclick = function () {
                if (!this.in_tutorial && !this.in_session && !this.in_info_screen) {
                    var login_url = "../index.php";
                    window.open(login_url, '_self');
                }
            }.bind(this);
        } else {
            this.change_user_button.value = "RCS Keyboard";
            this.change_user_button.onclick = function () {
                var keyboard_url = "./rowcol.html?emoji=".concat(this.emoji_keyboard.toString());
                window.open(keyboard_url, '_self');
            }.bind(this);
        }

        this.session_button = document.getElementById("session_button");
        if (this.user_id) {
            this.session_button.onclick = function () {
                if (!this.in_tutorial && !this.in_info_screen) {
                    this.study_manager.request_session_data();
                }
            }.bind(this);
            this.session_time_label = document.getElementById("session_timer");
        } else {
            if (this.emoji_keyboard) {
                this.session_button.value = "ABC";
            } else {
                this.session_button.value = `😃😮😒`;
            }

            this.session_button.onclick = function () {
                const url = new URL(window.location.href);
                url.searchParams.set('emoji', String(!this.emoji_keyboard));
                window.location.href = url.href;
            }.bind(this);
            document.getElementById("info_label").innerHTML =`<b>Welcome to the Nomon Keyboard! Press ? for help.</b>`;
        }

        // this.commboard_button = document.getElementById("commboard_button");
        // if (!this.user_id) {
        //     this.commboard_button.onclick = function () {
        //         var keyboard_url = "./login.html?";
        //         window.open(keyboard_url, '_self');
        //     }.bind(this);
        // }

        this.info_button = document.getElementById("help_button");
        this.info_button.onclick = function () {
            if (!this.in_tutorial) {
                if (this.in_info_screen) {
                    this.destroy_info_screen();
                } else {
                    this.in_info_screen = true;

                    this.init_info_screen();

                }
            }
        }.bind(this);

        this.learn_checkbox = document.getElementById("checkbox_learn");
        if (this.prev_data && this.prev_data.learn !== null){
            this.learn_checkbox.checked = this.prev_data.learn;
        }else {
            this.learn_checkbox.checked = true;
        }

        this.pause_checkbox = document.getElementById("checkbox_pause");
        if (this.prev_data && this.prev_data.pause !== null){
            this.pause_checkbox.checked = this.prev_data.pause;
        }else {
            this.pause_checkbox.checked = true;
        }

        this.audio = new Audio('../audio/bell.wav');
        this.audio_checkbox = document.getElementById("checkbox_sound");
        if (this.prev_data && this.prev_data.sound !== null){
            this.audio_checkbox.checked = this.prev_data.sound;
        }else {
            this.audio_checkbox.checked = true;
        }

        this.tts_checkbox = document.getElementById("checkbox_tts");
        if (this.prev_data && this.prev_data.tts !== null){
            this.tts_checkbox.checked = this.prev_data.tts;
        }else {
            this.tts_checkbox.checked = true;
        }

        this.font_dropdown = document.getElementById("font_dropdown");
        if (this.font_dropdown) {
            this.font_dropdown.onchange = function() {
                var current_url = new URL(window.location);
                current_url.searchParams.set('font', this.font_dropdown.value);
                window.location.href = current_url.toString();
            }.bind(this);
        }


        if (this.emoji_keyboard) {
            this.keygrid = new widgets.KeyGrid(this.keygrid_canvas, kconfig.emoji_target_layout);
            this.clockgrid = new widgets.ClockGrid(this, this.clockface_canvas, this.clockhand_canvas, this.keygrid,
                kconfig.emoji_target_layout, kconfig.emoji_key_chars, kconfig.emoji_main_chars, this.n_pred);
        } else {
            this.keygrid = new widgets.KeyGrid(this.keygrid_canvas, kconfig.alpha_target_layout);
            this.clockgrid = new widgets.ClockGrid(this, this.clockface_canvas, this.clockhand_canvas, this.keygrid,
                kconfig.alpha_target_layout, kconfig.key_chars, kconfig.main_chars, this.n_pred);
        }
        this.textbox = new widgets.Textbox(this.output_canvas);

        this.histogram = new widgets.Histogram(this.output_canvas);

        if (this.in_info_screen){
            this.init_info_screen();
        }
        if (this.emoji_keyboard){
            this.on_word_load();
        }
    }
    init_info_screen(){
        this.info_canvas = new widgets.KeyboardCanvas("info", 4);
        this.info_canvas.calculate_size(0);
        this.info_screen = new infoscreen.InfoScreen(this, this.info_canvas);

        this.session_button.className = "btn unclickable";
        this.change_user_button.className = "btn unclickable";
        // this.tutorial_button.className = "btn unclickable";
    }
    increment_info_screen(){
        if (this.in_info_screen){
            if (this.info_screen.screen_num <= this.info_screen.num_screens){
                this.info_screen.increment_screen();
            } else {
                this.destroy_info_screen();
            }
        }
    }
    destroy_info_screen(){
        if (this.in_info_screen) {
            this.info_canvas.ctx.clearRect(0, 0, this.info_canvas.screen_width, this.info_canvas.screen_height);

            this.in_info_screen = false;
        }
    }

    /**
     * Changes the speed of clock rotation. Triggered by moving the speed slider.
     * @param {number} index - The index (1-20) of the clock period list for the speed change.
     */
    change_speed(index){
        var speed_index;
        if (this.in_session){
            if (this.allow_slider_input){
                var sign_change = Math.sign(Math.floor(index) - this.pre_phrase_rotate_index);
                speed_index = Math.min(Math.max(0, this.pre_phrase_rotate_index + sign_change), 20);
                this.rotate_index = speed_index;
                this.time_rotate = config.period_li[this.rotate_index];
                this.bc.time_rotate = this.time_rotate;
                this.bc.clock_inf.clock_util.change_period(this.time_rotate);

                // # update the histogram
                this.histogram.update(this.bc.clock_inf.kde.dens_li);
            } else {
                speed_index = this.pre_phrase_rotate_index;
            }
        } else {
            speed_index = Math.floor(index);

            this.rotate_index = speed_index;
            this.time_rotate = config.period_li[this.rotate_index];
            this.bc.time_rotate = this.time_rotate;
            this.bc.clock_inf.clock_util.change_period(this.time_rotate);

            // # update the histogram
            this.histogram.update(this.bc.clock_inf.kde.dens_li);
        }
        this.speed_slider_output.innerHTML = speed_index;
        this.speed_slider.value = speed_index;
    }

    /**
     * Triggers the inference process after a switch press event.
     */
    on_press(){
        if (document.hasFocus()) {
            this.play_audio();
            if ((this.fetched_words || this.emoji_keyboard) && !this.in_info_screen && !this.in_finished_screen) {
                var time_in = Date.now() / 1000;

                if (this.in_tutorial) {
                    console.log("cur_hour", this.bc.clock_inf.clock_util.cur_hours[this.tutorial_manager.target_clock]);
                    this.tutorial_manager.on_press(time_in);

                }

                this.bc.select(time_in);
                if (this.in_session) {
                    this.allow_slider_input = false;
                    this.pre_phrase_rotate_index = this.rotate_index;
                }
            }
        }
    }

    /**
     * Highlights the KeyGrid following a selection.
     */
    start_pause(){
        this.keygrid.in_pause = true;
        this.keygrid.draw_layout();
        setTimeout(this.end_pause.bind(this), kconfig.pause_length);
        this.clockgrid.undo_label.draw_text();
    }

    /**
     * Ends the highlight of the KeyGrid following a selection after the timeout.
     */
    end_pause(){
        this.keygrid.in_pause = false;
        this.keygrid.draw_layout();
        this.clockgrid.undo_label.draw_text();
    }

    /**
     * Highlights the selected clock following a selection.
     * @param {number} clock_index - The index of the selected clock.
     */
    highlight_winner(clock_index){
        this.winner_clock = this.clockgrid.clocks[clock_index];
        this.winner_clock.winner = true;
        this.winner_clock.draw_face();
        setTimeout(this.unhighlight_winner.bind(this), kconfig.pause_length);
    }
    /**
     * Ends the highlight of the previously selected clock after the timeout.
     */
    unhighlight_winner(){
        this.winner_clock.winner = false;
        this.winner_clock.draw_face();
    }

    show_status(){
        const message = !this.fetched_words ? 'Loading predictions…' :
            this.lm.spellingOnly ? 'Spelling only until the next selection.' : 'Press ? for help.';
        document.getElementById('info_label').textContent =
            this.prediction_status || ('SureClick · ' + message);
    }

    request_predictions(){
        this.fetched_words = false;
        this.show_status();
        this.lm.predict(this.typed, this.lm_prefix, () => this.on_word_load());
    }

    on_word_load(){
        this.fetched_words = true;
        this.speed_slider.disabled = false;
        if (!this.emoji_keyboard) this.show_status();
        this.words_li = this.lm?.word_predictions;
        this.clockgrid.update_word_clocks(this.words_li);
        this.draw_words();

        if (!this.full_init) {
            this.continue_init();
        } else {
            this.clockface_canvas.clear();
            this.clockgrid.undo_label.draw_text();
            this.bc.continue_select([this.words_on, this.words_off, this.word_score_prior,
                this.is_undo, false, false]);
            if (this.in_tutorial) this.tutorial_manager.update_target();
        }
        if (this.in_session && this.last_selection != null){
            this.study_manager.save_selection_data(this.last_selection);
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

    draw_typed(){
        var undo_text;
        if (this.typed_versions.length > 1) {
            const last_typed = this.typed_versions[this.typed_versions.length - 1];
            if (this.typed.length == 0) {
                undo_text = "Clear";
            }
            else if (last_typed.length > this.typed.length) {
                undo_text = "Delete";
            }
            else if ([". ", ", ", "! ", "? "].includes(this.typed.slice(this.typed.length - 2, this.typed.length))) {
                undo_text = this.typed.charAt(this.typed.length - 2);
            } else {
                undo_text = this.typed.slice(last_typed.length, this.typed.length);
            }
        } else {
            undo_text = this.typed;
        }

        this.textbox.draw_text(this.typed);

        this.previous_undo_text = undo_text;
        this.clockgrid.undo_label.text = undo_text;
        this.clockgrid.undo_label.draw_text();
    }
    speak_sentence(sentence){
        if (sentence.length > 0) {
            let speakText = sentence.trim();
            
            const speech = new SpeechSynthesisUtterance(speakText);
            speech.lang = 'en-US';
            window.speechSynthesis.speak(speech);
        }
    }
    update_text(new_text){
        this.typed_versions.push(this.typed);
        this.typed = new_text;
        console.log("Typed: ", this.typed);
        this.draw_typed();
    }
    make_choice(index){
        const label = this.clockgrid.clocks[index].text;
        const isWord = index % (this.n_pred + 1) !== this.n_pred;
        const key = this.keys_li[Math.floor(index / (this.n_pred + 1))];
        this.previous_winner = index;
        this.is_undo = !isWord && key === kconfig.mybad_char;

        if (isWord) {
            const word = label.trimEnd() + ' ';
            this.update_text(this.left_context + word);
            this.last_selection = word;
        } else {
            this.last_selection = key;
            if (this.is_undo) {
                if (this.typed_versions.length) {
                    this.typed = this.typed_versions.pop();
                    this.draw_typed();
                }
            } else if (key === kconfig.back_char) {
                if (this.typed) this.update_text(Array.from(this.typed).slice(0, -1).join(''));
            } else if (key === kconfig.clear_char) {
                this.update_text('');
            } else if (kconfig.break_chars.includes(key)) {
                if (this.tts_checkbox.checked && ['.', '?', '!'].includes(key)) {
                    this.speak_sentence(this.typed.split(/[.?!]/).pop().trim());
                }
                // Move the separator added by a completion after its punctuation.
                this.update_text(this.typed.endsWith(' ') ? this.typed.slice(0, -1) + key + ' ' : this.typed + key);
            } else {
                this.update_text(this.typed + key);
            }
        }

        // Clipboard access can be unavailable or denied independently of editing.
        navigator.clipboard?.writeText?.(this.typed.trim()).catch(() => {});
        const {left, prefix} = splitContext(this.typed);
        this.left_context = left;
        this.lm_prefix = prefix;
        if (this.pause_checkbox.checked) this.start_pause();
        this.highlight_winner(index);

        if (this.emoji_keyboard) this.on_word_load();
        else this.request_predictions();
    }

    /**
     * Repeatedly called on the interval defined in the config file. Triggers animation updates for the clock hands.
     */
    animate(){
        if (this.full_init) {
            var time_in = Date.now()/1000;
            this.bc.clock_inf.clock_util.increment(this.words_on);

        }
    }

    /**
     * Plays a bell sound when the user clicks their switch
     */
    play_audio(){
        if (this.audio_checkbox.checked){
            this.audio.play();
        }
    }

    /**
     * Triggered by a window resize event. Recalculates all the sizes of the widgets for the new screen size.
     */
    displayWindowSize(){

        this.keygrid_canvas.calculate_size();
        this.keygrid.generate_layout();
        this.keygrid.draw_layout();

        this.clockface_canvas.calculate_size();
        this.clockhand_canvas.calculate_size();
        this.clockgrid.clocks = [];
        this.clockgrid.generate_layout();
        if (this.full_init) this.clockgrid.update_word_clocks(this.words_li);
        for (var clock_ind in this.clockgrid.clocks){
            var clock = this.clockgrid.clocks[clock_ind];
            if (clock != null){
                clock.draw_face();
            }
        }

        this.clockgrid.undo_label.draw_text();

        this.output_canvas.calculate_size(this.keygrid_canvas.screen_height / 2 + this.keygrid_canvas.topbar_height);
        this.histogram.calculate_size();
        this.histogram.draw_box();
        this.histogram.draw_histogram();
        this.textbox.calculate_size();

        if (this.in_info_screen){
            this.info_canvas.calculate_size(0);
            var info_screen_num = this.info_screen.screen_num - 1;

            this.info_screen = new infoscreen.InfoScreen(this, this.info_canvas, info_screen_num);
        }
    }
}

const params = new URLSearchParams(document.location.search);
const emoji = params.get("emoji") === 'true';
const font = params.get("font") || 'regular';

setFont(font);

export const keyboard = new Keyboard(null, false, emoji, null);
export const animationTimer = setInterval(keyboard.animate.bind(keyboard), config.ideal_wait_s*1000);
