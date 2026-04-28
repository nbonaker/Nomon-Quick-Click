import * as kconfig from './kconfig.js';

// Global variable to track font setting
var current_font = 'regular';

/**
 * Get the appropriate font family based on font setting.
 * @returns {string} Font family string
 */
function getFontFamily() {
    return current_font === 'dyslexic' ? "'OpenDyslexic'" : "Helvetica, sans-serif";
}

/**
 * Set font setting.
 * @param {string} font - Font type ('regular' or 'dyslexic')
 */
export function setFont(font) {
    if (current_font !== font) {
        current_font = font;
        // Trigger font change across the application
        if (window.ClockGrid && window.ClockGrid.update_word_clocks) {
            window.ClockGrid.update_word_clocks();
        }
    }
}

/**
 * @param {string} canvas_id The id for the canvas element defined in the main HTML page.
 * @param {number} layer_index The zIndex order for display of the canvas element. Higher-valued canvases are displayed on top of lower-valued ones.
 */
export class KeyboardCanvas{
    constructor(canvas_id, layer_index, word) {
        this.canvas = document.getElementById(canvas_id);
        this.canvas.style.zIndex = layer_index;

        this.calculate_size();
    }

    /**
     * Calculates the size of the keyboard based on the available screen space. Styles the canvas position and resolution. Needs to be recalled for each canvas upon any window resizing events.
     * @param {number} bottom_height_factor - The proportion of screen space to allocate for the output canvas on the bottom (the textbox and histogram).
     */
    calculate_size(bottom_height_factor=0.4){
        this.window_width = window.innerWidth;
        this.window_height = window.innerHeight;

        this.topbar_height = document.getElementById('top_bar_top').getBoundingClientRect().height +
            document.getElementById('top_bar_bottom').getBoundingClientRect().height + 10;

        this.canvas.style.position = "absolute";
        this.canvas.style.top = this.topbar_height.toString().concat("px");
        this.canvas.style.left = "0px";
        this.ctx = this.canvas.getContext("2d");

        this.resolution_factor = 2;
        this.screen_fill_factor = 0.989;
        this.bottom_height_factor = bottom_height_factor;

        this.canvas.width = this.window_width * this.resolution_factor;
        this.canvas.height = (this.window_height - this.topbar_height) * (1 - this.bottom_height_factor) * this.resolution_factor;
        this.canvas.style.width = (this.window_width * this.screen_fill_factor).toString().concat("px");
        this.canvas.style.height = ((this.window_height - this.topbar_height) * (1 - this.bottom_height_factor) * this.screen_fill_factor).toString().concat("px");

        this.screen_width = this.window_width * this.resolution_factor;
        this.screen_height = (this.window_height - this.topbar_height) * (1 - this.bottom_height_factor) * this.resolution_factor;
    }

    /**
     * Clears the content of the canvas, leaving it transparent.
     */
    clear(){
        this.ctx.clearRect(0, 0, this.screen_width, this.screen_height);
    }
}
/**
 * Wrapper class for the canvas elements that display the output elements (textbox and histogram).
 * @param {string} canvas_id - The id for the canvas element defined in the main HTML page.
 * @param {number} y_offset - The number of pixels to shift the canvas down from the top of the window. Equal to the location of the bottom of the bounding-box for the keyboard canvases.
 */
export class OutputCanvas{
    constructor(canvas_id, y_offset, layer_index=1) {
        this.canvas = document.getElementById(canvas_id);
        this.canvas.style.zIndex = layer_index;
        this.canvas.style.position = "absolute";
        this.canvas.style.left = "0px";
        this.ctx = this.canvas.getContext("2d");
        this.calculate_size(y_offset);
    }

    /**
     * Calculates the size of the output box based on the available screen space. Styles the canvas position and resolution. Needs to be recalled for each canvas upon any window resizing events.
     * @param {number} y_offset - The number of pixels to shift the canvas down from the top of the window. Equal to the location of the bottom of the bounding-box for the keyboard canvases.
     */
    calculate_size(y_offset){
        this.canvas.style.top = y_offset.toString().concat("px");
        this.window_width = window.innerWidth;
        this.window_height = window.innerHeight;

        this.topbar_height = document.getElementById('top_bar_top').getBoundingClientRect().height +
            document.getElementById('top_bar_bottom').getBoundingClientRect().height;

        this.resolution_factor = 2;
        this.screen_fill_factor = 0.98;
        this.bottom_height_factor = 0.38;

        this.canvas.width = this.window_width * this.resolution_factor;
        this.canvas.height = (this.window_height - this.topbar_height) * (this.bottom_height_factor) * this.resolution_factor;
        this.canvas.style.width = (this.window_width * this.screen_fill_factor).toString().concat("px");
        this.canvas.style.height = ((this.window_height - this.topbar_height) * (this.bottom_height_factor) * this.screen_fill_factor).toString().concat("px");

        this.screen_width = this.window_width * this.resolution_factor;
        this.screen_height = (this.window_height - this.topbar_height) * (this.bottom_height_factor) * this.resolution_factor;
    }
}
/**
 * Specifies the locations of the bounding rectangles of the grid containing the keyboard options. Draws the bounding rectangles on the keygrid_canvas.
 * @param {KeyboardCanvas} keygrid_canvas - The KeyboardCanvas instance used to draw the keygrid
 * @param {Array<Array<String>>} target_layout - A 2D array specifying the relative locations of the keyboard keys.
 */
export class KeyGrid {
    constructor(keygrid_canvas, target_layout) {
        this.keygrid_canvas = keygrid_canvas;
        this.target_layout = target_layout;

        this.in_pause = false;
        this.generate_layout();
        this.draw_layout();
    }

    /**
     * Calculates the pixel positions for the bounding rectangles in the keygrid. Needs to be recalled on any window resizing event.
     */
    generate_layout() {
        var y_height = this.keygrid_canvas.screen_height / this.target_layout.length * 0.95;
        var y_spacing = this.keygrid_canvas.screen_height / (this.target_layout.length + 1) * 0.05;
        var x_width;
        var x_spacing;

        this.x_positions = [];
        for (var row in this.target_layout) {
            var row_x_positions = [];

            var layout_row = this.target_layout[row];
            x_width = (this.keygrid_canvas.screen_width - y_spacing * (layout_row.length + 1)) / layout_row.length;

            for (var col in layout_row) {
                var x_start = col * y_spacing + col * x_width + y_spacing;
                var x_end = x_start + x_width;
                row_x_positions.push([x_start, x_end]);
            }
            this.x_positions.push(row_x_positions);
        }

        this.y_positions = [];
        for (var row in this.target_layout) {
            var y_start = row * y_spacing + row * y_height + y_spacing;
            var y_end = y_start + y_height;
            this.y_positions.push([y_start, y_end]);
        }
    }

    /**
     * Draws the bounding rectangles for the currently calculated keygrid layout.
     */
    draw_layout() {
        this.keygrid_canvas.ctx.beginPath();
        if (this.in_pause) {
            this.keygrid_canvas.ctx.fillStyle = "#bfeec2";
        }
        else{
            this.keygrid_canvas.ctx.fillStyle = "#eeeeee";
        }
        this.keygrid_canvas.ctx.rect(0, 0, this.keygrid_canvas.screen_width, this.keygrid_canvas.screen_height);
        this.keygrid_canvas.ctx.fill();

        for (var row in this.x_positions) {
            var y_start = this.y_positions[row][0];
            var y_end = this.y_positions[row][1];

            for (var col in this.x_positions[row]) {
                var x_start = this.x_positions[row][col][0];
                var x_end = this.x_positions[row][col][1];

                this.keygrid_canvas.ctx.beginPath();
                if (this.in_pause) {
                    this.keygrid_canvas.ctx.fillStyle = "#ecfff0";
                }
                else{
                    this.keygrid_canvas.ctx.fillStyle = "#ffffff";
                }
                this.keygrid_canvas.ctx.strokeStyle = "#000000";
                this.keygrid_canvas.ctx.rect(x_start, y_start, x_end - x_start, y_end - y_start);
                this.keygrid_canvas.ctx.fill();
                this.keygrid_canvas.ctx.stroke();
            }
        }

    }

    /**
     * Highlights the rectangle of the keygrid specified by the given row and column
     * @param {number} row - the row index in the keygrid of the rectangle to highlight
     * @param {number} col - the column index in the keygrid of the rectangle to highlight
     */
    highlight_square(row, col){
        var y_start = this.y_positions[row][0];
        var y_end = this.y_positions[row][1];

        var x_start = this.x_positions[row][col][0];
        var x_end = this.x_positions[row][col][1];

        this.keygrid_canvas.ctx.beginPath();
        this.keygrid_canvas.ctx.fillStyle = "#bfeec2";
        this.keygrid_canvas.ctx.strokeStyle = "#000000";
        this.keygrid_canvas.ctx.rect(x_start, y_start, x_end - x_start, y_end - y_start);
        this.keygrid_canvas.ctx.fill();
        this.keygrid_canvas.ctx.stroke();
    }
}

/**
 * Specifies the locations of the all clocks (both on and off). Draws the clock faces for all active clocks.
 * @param {Keyboard} parent - The main Keyboard instance.
 * @param {KeyboardCanvas} face_canvas - The KeyboardCanvas instance used to draw the clock faces.
 * @param {KeyboardCanvas} hand_canvas - The KeyboardCanvas instance used to draw the clock hands.
 * @param {KeyGrid} keygrid - The instance of the KeyGrid class.
 * @param {Array<Array<String>>} target_layout - A 2D array specifying the relative locations of the keyboard keys.
 * @param {Array<String>} key_chars - An array of all keys (including characters and corrective options).
 */
export class ClockGrid{
    constructor(parent, face_canvas, hand_canvas, keygrid, target_layout, key_chars){
        this.parent = parent;
        this.face_canvas = face_canvas;
        this.hand_canvas = hand_canvas;
        this.keygrid = keygrid;
        this.target_layout = target_layout;
        this.key_chars = key_chars;
        this.n_pred = kconfig.n_pred;

        this.clocks = [];
        this.generate_layout();
        this.draw_all_faces();
        console.log(this.clocks);
    }

    /**
     * Returns physical index in this.clocks of the letter clock for letter_idx (0..n_letters-1).
     */
    get_letter_clock_index(letter_idx) {
        return letter_idx * (this.n_pred + 1) + this.n_pred;
    }

    /**
     * Returns physical index in this.clocks of the word slot (letter_idx, slot).
     */
    get_word_clock_index(letter_idx, slot) {
        return letter_idx * (this.n_pred + 1) + slot;
    }

    /**
     * Resolves a word_bc logical index to its Clock instance. Inline slots live in this.clocks;
     * the undo clock (logical index n_letters * n_pred) lives in wordgrid.clocks[0].
     */
    get_clock_for_word_logical_index(word_index, wordgrid) {
        var n_inline = this.key_chars.length * this.n_pred;
        if (word_index === n_inline) {
            return wordgrid && wordgrid.clocks ? wordgrid.clocks[0] : null;
        }
        var letter_idx = Math.floor(word_index / this.n_pred);
        var slot = word_index % this.n_pred;
        return this.clocks[this.get_word_clock_index(letter_idx, slot)];
    }

    /**
     * Draws faces for every non-filler clock in the grid. Used for initial paint and on resize.
     */
    draw_all_faces() {
        for (var i = 0; i < this.clocks.length; i++) {
            var clock = this.clocks[i];
            if (clock != null) {
                clock.draw_face();
            }
        }
    }

    /**
     * Updates the inline word slot clocks under each starting-letter cell.
     * @param {Object} words_by_letter - map from lowercase letter to array of LM options ({text, logprob, ...}).
     */
    update_word_clocks(words_by_letter) {
        for (var letter_idx = 0; letter_idx < this.key_chars.length; letter_idx++) {
            var letter = this.key_chars[letter_idx];
            var words = words_by_letter[letter] || [];
            for (var slot = 0; slot < this.n_pred; slot++) {
                var clock = this.clocks[this.get_word_clock_index(letter_idx, slot)];
                if (!clock) continue;
                var has_word = slot < words.length;
                if (has_word) {
                    // Tight clear of just this slot's text strip (right of the clock circle).
                    // Height under slot_spacing (2.25r) so we don't touch adjacent slots.
                    this.face_canvas.ctx.clearRect(
                        clock.x_pos + clock.radius * 1.0,
                        clock.y_pos - clock.radius * 0.75,
                        clock.radius * 5,
                        clock.radius * 1.5
                    );
                    clock.filler = false;
                    clock.text = words[slot].text;
                    clock.draw_face();
                } else if (!clock.filler) {
                    // Slot was populated last round but is empty now. Tight clear of clock + text.
                    this.face_canvas.ctx.clearRect(
                        clock.x_pos - clock.radius * 1.1,
                        clock.y_pos - clock.radius * 1.1,
                        clock.radius * 7,
                        clock.radius * 2.2
                    );
                    this.hand_canvas.ctx.clearRect(
                        clock.x_pos - clock.radius * 1.1,
                        clock.y_pos - clock.radius * 1.1,
                        clock.radius * 2.2,
                        clock.radius * 2.2
                    );
                    clock.filler = true;
                    clock.text = "";
                }
            }
        }
    }

    /**
     * calculates the position and size of all clocks. Needs to be recalled on any window resizing event.
     */
    generate_layout() {

        var x_start;
        var x_end;
        var y_start;
        var y_end;

        this.clock_radius = (this.keygrid.y_positions[0][1] - this.keygrid.y_positions[0][0]) / 8;

        for (var i in this.key_chars){
            var main_char = this.key_chars[i];
            var main_char_indices = indexOf_2d(this.target_layout, main_char);

            x_start = this.keygrid.x_positions[main_char_indices[0]][main_char_indices[1]][0];
            x_end = this.keygrid.x_positions[main_char_indices[0]][main_char_indices[1]][1];
            y_start = this.keygrid.y_positions[main_char_indices[0]][0];
            y_end = this.keygrid.y_positions[main_char_indices[0]][1];

            this.generate_word_clock_layout(x_start, y_start, x_end, y_end);
            this.generate_main_clock_layout(x_start, y_start, x_end, y_end, main_char);

        }
    }

    /**
     * helper function to calculate the relative position of a main character clock
     * @param {number} x_start - the starting x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_start - the starting y position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} x_end - the ending x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_end - the ending y position in pixels of the corresponding KeyGrid bounding box.
     * @param {string} text - the textual component of the clock, i.e. "a"
     */
    generate_main_clock_layout(x_start, y_start, x_end, y_end, text){
        // Letter clock is intentionally smaller than the cell-radius unit so the inline
        // word clocks can grow without colliding. Cell-relative anchor is unchanged.
        var letter_radius = this.clock_radius * 0.78;
        var main_clock_x = x_start + this.clock_radius * 1.5;
        var main_clock_y = (y_start + y_end) / 2;

        let cur_main_clock = new Clock(this.face_canvas, this.hand_canvas,
                                        main_clock_x, main_clock_y, letter_radius, text);
        this.clocks.push(cur_main_clock);
    }
    /**
     * helper function to calculate the relative positions of the word clocks for a main character. Genreates n_pred clock faces.
     * @param {number} x_start - the starting x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_start - the starting y position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} x_end - the ending x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_end - the ending y position in pixels of the corresponding KeyGrid bounding box.
     */
    generate_word_clock_layout(x_start, y_start, x_end, y_end){
        // Word clocks live to the right of the letter clock. Larger radius (0.65r) makes
        // them readable; spacing stays at 1.3r so the 5-stack still fits inside the cell.
        var word_clock_radius = this.clock_radius * 0.65;
        var word_clock_x = x_start + (x_end - x_start) * 0.65;
        var center_y = (y_start + y_end) / 2;
        var slot_spacing = this.clock_radius * 1.3;
        var slot_offset = (this.n_pred - 1) / 2;

        for (var slot = 0; slot < this.n_pred; slot++) {
            var word_clock_y = center_y + (slot - slot_offset) * slot_spacing;
            let cur_word_clock = new Clock(this.face_canvas, this.hand_canvas,
                                       word_clock_x, word_clock_y, word_clock_radius, "", true);
            cur_word_clock.filler = true;
            this.clocks.push(cur_word_clock);
        }
    }
}

/**
 * Class to display the textual component of an option next to its corresponding clock.
 * @param {KeyboardCanvas} face_canvas - The KeyboardCanvas instance used to draw the clock faces.
 * @param {number} x_pos - The starting x position in pixels of the label, calculated in the ClockGrid class.
 * @param {number} y_pos - The starting y position in pixels of the label, calculated in the ClockGrid class.
 * @param {number} height - The height in pixels of the label, calculated in the ClockGrid class.
 * @param {string} text - the textual component of the label, i.e. "a", "Undo"
 */
export class Label {

    constructor(face_canvas, x_pos, y_pos, height, text = "") {
        this.face_canvas = face_canvas;
        this.x_pos = x_pos;
        this.y_pos = y_pos;
        this.height = height;
        this.text = text;
    }

    /**
     * Re-draws the text for the label.
     */
    draw_text() {
        this.face_canvas.ctx.clearRect(this.x_pos, this.y_pos+this.height, this.height*10, -this.height*2);
        this.face_canvas.ctx.fillStyle = "#000000";
        var font_height = this.height;
        this.face_canvas.ctx.font = font_height.toString().concat("px " + getFontFamily());
        this.face_canvas.ctx.fillText(this.text, this.x_pos, this.y_pos + font_height / 3);
    }
}

/**
 * Class to manage the drawing and animation of a clock's face and hands.
 * @param {KeyboardCanvas} face_canvas - The KeyboardCanvas instance used to draw the clock faces.
 * @param {KeyboardCanvas} hand_canvas - The KeyboardCanvas instance used to draw the clock hands.
 * @param {number} x_pos - The starting x position in pixels of the clock, calculated in the ClockGrid class.
 * @param {number} y_pos - The starting x position in pixels of the clock, calculated in the ClockGrid class.
 * @param {number} radius - The radius of the clock in pixels, calculated in the ClockGrid class.
 * @param {string} text - The textual component of the clock's option.
 */
export class Clock{
    constructor(face_canvas, hand_canvas, x_pos, y_pos, radius, text="", is_word_clock=false) {
        this.face_canvas = face_canvas;
        this.hand_canvas = hand_canvas;
        this.x_pos = x_pos;
        this.y_pos = y_pos;
        this.radius = radius;
        this.angle = 0;
        this.text = text;
        this.filler = false;
        this.highlighted=true;
        this.winner = false;
        this.is_word_clock = is_word_clock;
    }

    /**
     * Draws the clock face on the face_canvas without updating the minute hand.
     */
    draw_face(){
        if (!this.filler) {
            this.face_canvas.ctx.beginPath();
            this.face_canvas.ctx.arc(this.x_pos, this.y_pos, this.radius, 0, 2 * Math.PI);
            this.face_canvas.ctx.fillStyle = "#ffffff";
            this.face_canvas.ctx.fill();
            if (this.winner){
                this.face_canvas.ctx.strokeStyle = "#00ff00";
            }
            else if (this.highlighted) {
                this.face_canvas.ctx.strokeStyle = "#0056ff";
            }else{
                this.face_canvas.ctx.strokeStyle = "#000000";
            }
            this.face_canvas.ctx.lineWidth = this.radius / 5;
            this.face_canvas.ctx.stroke();

            this.face_canvas.ctx.fillStyle = "#000000";
            var font_height = this.is_word_clock ? this.radius * 1.0 : this.radius * 2.0;
            this.face_canvas.ctx.font = font_height.toString().concat("px " + getFontFamily());
            this.face_canvas.ctx.fillText(this.text.replace(/ /g, "_"), this.x_pos + this.radius * 1.25, this.y_pos + font_height / 3);
        }
    }

    /**
     * Draws the clock minute hand on the clock_hand canvas.
     * @param {boolean} clear - Whether to clear the canvas of the previously drawn minute hand.
     */
    draw_hand(clear=true) {
        if (!this.filler) {
            if (this.angle > Math.PI * 2) {
                this.angle = this.angle % Math.PI * 2;
            }
            if (clear) {
                this.hand_canvas.ctx.clearRect(this.x_pos - this.radius, this.y_pos - this.radius,
                    this.radius * 2, this.radius * 2);
            }
            this.hand_canvas.ctx.beginPath();
            this.hand_canvas.ctx.lineCap = "round";

            var angle_correction = 0;
            this.hand_canvas.ctx.moveTo(this.x_pos + Math.cos(this.angle - angle_correction) * this.radius * 0.7,
                this.y_pos + Math.sin(this.angle - angle_correction) * this.radius * 0.7);
            this.hand_canvas.ctx.lineTo(this.x_pos - Math.cos(this.angle - angle_correction) * this.radius * 0.1,
                this.y_pos - Math.sin(this.angle - angle_correction) * this.radius * 0.1);

            if (this.winner){
                this.hand_canvas.ctx.strokeStyle = "#00ff00";
            }
            else if (this.highlighted) {
                this.hand_canvas.ctx.strokeStyle = "#0056ff";
            }else{
                this.hand_canvas.ctx.strokeStyle = "#000000";
            }
            this.hand_canvas.ctx.lineWidth = this.radius / 5;
            this.hand_canvas.ctx.stroke();

            this.hand_canvas.ctx.beginPath();
            this.hand_canvas.ctx.moveTo(this.x_pos, this.y_pos);
            this.hand_canvas.ctx.lineTo(this.x_pos, this.y_pos - this.radius * 0.925);
            this.hand_canvas.ctx.strokeStyle = "#ff0000";
            this.hand_canvas.ctx.lineWidth = this.radius / 10;
            this.hand_canvas.ctx.stroke();
        }
    }
}

/**
 * Class to handle the display and update of the histogram of the user's current click-time-distribution estimate.
 * @param {OutputCanvas} output_canvas - The OutputCanvas instance used to draw the histogram and text box.
 */
export class Histogram{

    constructor(output_canvas) {
        this.output_canvas = output_canvas;
        this.text = "";
        this.calculate_size();
        this.num_bins = 80;

        this.generate_normal_values();
        this.update(this.dens_li);
    }

    /**
     * Calculates the size of the histogram from the available screen space. Needs to be recalled on any window resizing event.
     */
    calculate_size(){
        this.box_x_offset = this.output_canvas.screen_width * 3 / 5;
        this.box_width = this.output_canvas.screen_width * 2 / 5;
        this.box_height = this.output_canvas.screen_height;
    }

    /**
     * Redraws the histogram based on a new density list estimate from the KDE class.
     * @param {Array<number>} dens_li - An array of integers representing the relative height of each histogram bar.
     */
    update(dens_li){
        this.dens_li = [];
        for (var i in dens_li){
            this.dens_li.push(dens_li[i]);
        }
        this.renormalize();
        this.draw_box();
        this.draw_histogram();
    }

    /**
     * Draws the white box in the background of the histogram.
     */
    draw_box(){
        this.output_canvas.ctx.beginPath();
        this.output_canvas.ctx.fillStyle = "#eeeeee";
        this.output_canvas.ctx.rect(this.box_x_offset, 0, this.box_width, this.box_height);
        this.output_canvas.ctx.fill();

        this.output_canvas.ctx.beginPath();
        this.output_canvas.ctx.fillStyle = "#ffffff";
        this.output_canvas.ctx.strokeStyle = "#000000";
        this.output_canvas.ctx.rect(this.box_x_offset + this.box_height * 0.02, this.box_height * 0.025,
            this.box_width - this.box_height*0.05, this.box_height * 0.95);
        this.output_canvas.ctx.fill();
        this.output_canvas.ctx.stroke();
    }

    /**
     * Generates the initial normal distribution used for the KDE when the user has no prior click data.
     */
    generate_normal_values(){
        this.dens_li = [];
        for (var i = 0; i <= this.num_bins; i++) {
            this.dens_li.push(normal(i, 40, 20));
        }
    }

    /**
     * Normalizes the dens_li values prior to the drawing process.
     */
    renormalize() {
        var normalizer = Math.max.apply(Math, this.dens_li);
        for (var i in this.dens_li) {
            this.dens_li[i] = this.dens_li[i] / normalizer;
        }
    }

    /**
     * Draws the bars of the histogram from the dens_li attribute.
     */
    draw_histogram(){
        var bin_width = (this.box_width - this.box_height*0.05) / (this.num_bins + 1);
        for (var i = 0; i <= this.num_bins; i++){
            this.output_canvas.ctx.beginPath();
            this.output_canvas.ctx.fillStyle = "#0067ff";
            this.output_canvas.ctx.strokeStyle = "#000000";
            var bin_x_offset = this.box_x_offset + this.box_height * 0.02 + bin_width*i;
            this.output_canvas.ctx.rect(bin_x_offset, this.box_height*0.975,
                bin_width, -this.box_height*0.95*(this.dens_li[i]));
            this.output_canvas.ctx.fill();
            this.output_canvas.ctx.stroke();
        }
    }
}

/**
 * Plots the running Gaussian click-delay model used by OneClick (UserDelayModel in
 * clock_inference_engine.js). Sits in the lower-right of the output canvas, directly
 * below the UNDO WordGrid. update(mu, sigma2, n_samples) is called from keyboard.on_enter
 * so the user can watch the model adapt to their click delays.
 */
export class GaussianPlot{

    constructor(output_canvas) {
        this.output_canvas = output_canvas;
        this.mu = 0.05;
        this.sigma2 = 0.0144;
        this.n_samples = 0;
        // Fixed plot x-range in seconds; centered on zero so drift in mu is visible.
        this.x_min = -0.5;
        this.x_max = 0.5;
        this.calculate_size();
        this.draw();
    }

    calculate_size(){
        this.box_width = this.output_canvas.screen_width * 0.18;
        var top_margin = this.output_canvas.screen_height * 0.42;
        var bottom_margin = this.output_canvas.screen_height * 0.02;
        this.box_height = this.output_canvas.screen_height - top_margin - bottom_margin;
        this.box_x_offset = this.output_canvas.screen_width * 0.78;
        this.box_y_offset = top_margin;
    }

    update(mu, sigma2, n_samples){
        this.mu = mu;
        this.sigma2 = sigma2;
        this.n_samples = n_samples;
        this.draw();
    }

    draw(){
        var ctx = this.output_canvas.ctx;
        ctx.clearRect(this.box_x_offset, this.box_y_offset, this.box_width, this.box_height);

        ctx.beginPath();
        ctx.fillStyle = "#eeeeee";
        ctx.rect(this.box_x_offset, this.box_y_offset, this.box_width, this.box_height);
        ctx.fill();

        var pad = this.box_height * 0.025;
        var inner_x = this.box_x_offset + pad;
        var inner_y = this.box_y_offset + pad;
        var inner_w = this.box_width - 2 * pad;
        var inner_h = this.box_height - 2 * pad;

        ctx.beginPath();
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#000000";
        ctx.rect(inner_x, inner_y, inner_w, inner_h);
        ctx.fill();
        ctx.stroke();

        // Vertical layout: small top pad, plot, bottom tick band. The header label band
        // is gone (user found it more confusing than helpful), but we keep its space so
        // the bell curve doesn't crowd the top edge.
        var label_h = inner_h * 0.16;
        var tick_h = inner_h * 0.10;
        var plot_x = inner_x + inner_w * 0.06;
        var plot_y = inner_y + label_h;
        var plot_w = inner_w * 0.92;
        var plot_h = inner_h - label_h - tick_h;
        var baseline_y = plot_y + plot_h;

        var faded = this.n_samples < 3;

        // Baseline + zero gridline.
        ctx.beginPath();
        ctx.strokeStyle = "#cccccc";
        ctx.lineWidth = 1;
        ctx.moveTo(plot_x, baseline_y);
        ctx.lineTo(plot_x + plot_w, baseline_y);
        ctx.stroke();

        var zero_t = (0 - this.x_min) / (this.x_max - this.x_min);
        if (zero_t >= 0 && zero_t <= 1) {
            var zero_x = plot_x + zero_t * plot_w;
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = "#cccccc";
            ctx.moveTo(zero_x, plot_y);
            ctx.lineTo(zero_x, baseline_y);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // Bell curve (sample x across plot range; normalize y by peak density).
        var sigma = Math.sqrt(this.sigma2);
        var peak = 1 / (Math.sqrt(2 * Math.PI) * sigma);
        var y_scale = (plot_h * 0.85) / peak;
        var n_pts = 80;

        ctx.beginPath();
        ctx.strokeStyle = faded ? "#9bb5e0" : "#0067ff";
        ctx.lineWidth = 2;
        for (var i = 0; i <= n_pts; i++) {
            var t = i / n_pts;
            var x_val = this.x_min + t * (this.x_max - this.x_min);
            var diff = x_val - this.mu;
            var dens = Math.exp(-0.5 * diff * diff / this.sigma2) / (Math.sqrt(2 * Math.PI) * sigma);
            var px = plot_x + t * plot_w;
            var py = baseline_y - dens * y_scale;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // Mu marker.
        var mu_t = (this.mu - this.x_min) / (this.x_max - this.x_min);
        if (mu_t >= 0 && mu_t <= 1) {
            var mu_x = plot_x + mu_t * plot_w;
            ctx.beginPath();
            ctx.strokeStyle = faded ? "#cc8888" : "#cc0000";
            ctx.lineWidth = 1.5;
            ctx.moveTo(mu_x, plot_y + plot_h * 0.10);
            ctx.lineTo(mu_x, baseline_y);
            ctx.stroke();
        }

        // X-axis tick labels.
        ctx.fillStyle = "#666666";
        var tick_font = tick_h * 0.55;
        ctx.font = tick_font.toString() + "px " + getFontFamily();
        var left_label = this.x_min.toFixed(1) + "s";
        var right_label = "+" + this.x_max.toFixed(1) + "s";
        ctx.fillText(left_label, plot_x, baseline_y + tick_font * 1.1);
        var rw = ctx.measureText(right_label).width;
        ctx.fillText(right_label, plot_x + plot_w - rw, baseline_y + tick_font * 1.1);
    }
}

/**
 * Class to handle the display of word selection options with clocks to the left of each option.
 * @param {KeyboardCanvas} face_canvas - The KeyboardCanvas instance used to draw the clock faces.
 * @param {KeyboardCanvas} hand_canvas - The KeyboardCanvas instance used to draw the clock hands.
 * @param {OutputCanvas} output_canvas - The OutputCanvas instance used to draw the word grid.
 */
export class WordGrid{

    constructor(face_canvas, hand_canvas, output_canvas, n_words) {
        this.face_canvas = face_canvas;
        this.hand_canvas = hand_canvas;
        this.output_canvas = output_canvas;
        this.word_options = [];
        this.clocks = [];
        this.n_words = n_words;
        this.calculate_size();
        this.draw_box();
    }

    /**
     * Calculates the size of the word grid from the available screen space. Needs to be recalled on any window resizing event.
     */
    calculate_size(){
        if (this.n_words === 1) {
            // Upper-right box for the single undo clock; GaussianPlot sits below it.
            // Pulled in from the right edge so the right column appears more centered
            // relative to the textbox on the left.
            this.box_width = this.output_canvas.screen_width * 0.18;
            this.box_height = this.output_canvas.screen_height * 0.32;
            this.box_x_offset = this.output_canvas.screen_width * 0.78;
            this.box_y_offset = this.output_canvas.screen_height * 0.04;
            this.clock_radius = Math.min(this.box_height * 0.30, this.box_width * 0.18);
        } else {
            this.box_x_offset = this.output_canvas.screen_width * 3 / 5;
            this.box_width = this.output_canvas.screen_width * 2 / 5;
            this.box_height = this.output_canvas.screen_height;
            this.box_y_offset = 0;
            this.clock_radius = Math.min(this.box_height * 0.06, this.box_width * 0.08);
        }
    }

    /**
     * Updates the word options and redraws the grid with clocks.
     * @param {Array} word_options - Array of word option objects with text, type, and display properties.
     * @param {number} selected_index - The currently selected option index.
     */
    update(word_options){
        // Wipe stale clock drawings (e.g., from a prior layout pass at a different position).
        this.face_canvas.ctx.clearRect(0, 0, this.face_canvas.canvas.width, this.face_canvas.canvas.height);
        this.hand_canvas.ctx.clearRect(0, 0, this.hand_canvas.canvas.width, this.hand_canvas.canvas.height);
        this.word_options = word_options.map(x => x.text) || [];
        this.generate_clocks();
        this.draw_box();
        this.draw_clocks_and_options();
    }

    /**
     * Generates clock instances for each word option.
     */
    generate_clocks(){
        this.clocks = [];

        const option_height = (this.box_height * 0.95) / this.n_words;

        for (let i = 0; i < this.n_words; i++) {
            const y_start = (this.box_y_offset || 0) + this.box_height * 0.025 + i * option_height;
            const y_center = y_start + option_height / 2;

            // Anchor the clock near the left wall of the box so the "UNDO" text to its
            // right has more room before the right edge.
            const clock_x = this.box_x_offset + this.clock_radius * 1.15;
            const clock_y = y_center;

            let clock = new Clock(this.face_canvas, this.hand_canvas,
                                clock_x, clock_y, this.clock_radius, "");

            clock.highlighted = false;
            clock.winner = false;
            clock.angle = 0;

            this.clocks.push(clock);
        }
    }

    /**
     * Draws the white box in the background of the word grid.
     */
    draw_box(){
        var oy = this.box_y_offset || 0;
        // Wipe the box region on the output canvas to prevent ghost text from a prior layout.
        this.output_canvas.ctx.clearRect(0, oy, this.output_canvas.canvas.width, this.box_height);

        this.output_canvas.ctx.beginPath();
        this.output_canvas.ctx.fillStyle = "#eeeeee";
        this.output_canvas.ctx.rect(this.box_x_offset, oy, this.box_width, this.box_height);
        this.output_canvas.ctx.fill();

        this.output_canvas.ctx.beginPath();
        this.output_canvas.ctx.fillStyle = "#ffffff";
        this.output_canvas.ctx.strokeStyle = "#000000";
        this.output_canvas.ctx.rect(this.box_x_offset + this.box_height * 0.02, oy + this.box_height * 0.025,
            this.box_width - this.box_height*0.05, this.box_height * 0.95);
        this.output_canvas.ctx.fill();
        this.output_canvas.ctx.stroke();
    }

    /**
     * Draws the clocks and word options in the grid.
     */
    draw_clocks_and_options(){
        if (this.word_options.length < this.n_words - 1) {
            return;
        }

        const ctx = this.output_canvas.ctx;
        const option_height = (this.box_height * 0.95) / this.n_words;
        // For the single-clock UNDO layout, cap the font by box width too —
        // option_height alone would overflow the narrow corner box.
        const font_size = this.n_words === 1
            ? Math.min(option_height * 0.40, this.box_width * 0.30)
            : option_height * 0.6;

        ctx.font = font_size.toString() + "px " + getFontFamily();
        
        // Clear the clock areas first
        for (let clock of this.clocks) {
            this.face_canvas.ctx.clearRect(clock.x_pos - clock.radius * 1.5, 
                                         clock.y_pos - clock.radius * 1.5,
                                         clock.radius * 3, clock.radius * 3);
            this.hand_canvas.ctx.clearRect(clock.x_pos - clock.radius * 1.5, 
                                         clock.y_pos - clock.radius * 1.5,
                                         clock.radius * 3, clock.radius * 3);
        }
        
        const words = this.word_options.slice(0, this.n_words-1).concat("UNDO");
        const oy = this.box_y_offset || 0;
        for (let i = 0; i < this.n_words; i++) {
            const option = words[i];
            const y_start = oy + this.box_height * 0.025 + i * option_height;
            const y_center = y_start + option_height / 2;
            const clock = this.clocks[i];
            
            // Draw clock face and hand
            clock.draw_face();
            clock.draw_hand();
            
            // Draw option text to the right of the clock
            const text_x = clock.x_pos + this.clock_radius * 2;
            
            ctx.fillStyle = "#000000";
            
            ctx.fillText(option, text_x, y_center + font_size / 3);
        }
    }

    /**
     * Updates the angle of a specific clock by index.
     * @param {number} index - The index of the clock to update.
     * @param {number} angle - The new angle for the clock hand.
     */
    update_clock_angle(index, angle){
        if (index >= 0 && index < this.clocks.length) {
            this.clocks[index].angle = angle;
            this.clocks[index].draw_hand();
        }
    }

    /**
     * Clears the word grid display.
     */
    clear(){
        this.word_options = [];
        this.clocks = [];
        
        // Clear clock canvases in the word grid area
        this.face_canvas.ctx.clearRect(this.box_x_offset, 0, this.box_width, this.box_height);
        this.hand_canvas.ctx.clearRect(this.box_x_offset, 0, this.box_width, this.box_height);
        
        this.draw_box();
    }
}

/**
 * Class to handle the display of the output text box that shows what the user has typed.
 * @param {OutputCanvas} output_canvas - The OutputCanvas instance used to draw the histogram and text box.
 */
export class Textbox{

    constructor(output_canvas) {
        this.output_canvas = output_canvas;
        this.text = "";
        this.grey_text = "";
        this.num_selected = 0;
        this.cursor_on = false;
        setInterval(this.toggle_cursor.bind(this), 530);

        this.box = document.getElementById("output_textbox");
        this.box.style.position = 'absolute';  // position it
        this.box.style.left = '5px';

        this.calculate_size();
        this.draw_text("");
    }

    /**
     * Animates the flashing cursor in the text box.
     */
    toggle_cursor(){
        this.cursor_on = this.cursor_on == false;
        this.box.innerHTML = this.format_text();
    }

    /**
     * calculates the size of the text box from the available canvas space.
     */
    calculate_size(){
        this.box.style['top'] = this.output_canvas.canvas.style.top;
        this.box.style['width'] = ((this.output_canvas.screen_width/2)*3/5-20).toString().concat("px");
        this.box.style['height'] = ((this.output_canvas.screen_height/2)*0.9).toString().concat("px");

    }

    /**
     * Draws the text that the user has written in the textbox.
     * @param {string} text - The text that the user has currently written.
     */
    draw_text(text, grey_text = "", num_selected = 0) {
        this.text = text;
        this.grey_text = grey_text;
        this.num_selected = num_selected;
        this.box.innerHTML = this.format_text();
    }

    format_text(isCursor) {
        const cursor = this.cursor_on ? "|" : " ";
        if (this.num_selected == 0) {
            return this.text.trim() + cursor + '<span style="color: grey;">' + this.grey_text + '</span>';
        } else {
            return this.text + '<span style="color: grey; text-decoration: underline;">' + this.grey_text.slice(0, this.num_selected) + '</span>' + cursor +
                '<span style="color: grey;">' + this.grey_text.slice(this.num_selected) + '</span>';
        }
    }
}

/**
 * Helper function that finds the row and column index position of an object in a nested 2D array.
 * @private
 * @param {Array<Array>} array - The 2D array in which to search.
 * @param item - The item to find in the array.
 * @returns {(number)[]|boolean} - Returns the row and column index of the item if it exists in the array, otherwise returns False.
 */
export function indexOf_2d(array, item){
    for (var row_index in array){
        var row = array[row_index]
        if (row.includes(item)){
            var col_index = array[row_index].indexOf(item);
            return [parseInt(row_index), col_index];
        }
    }
    return false;
}

/**
 * Helper function to generate the probability of a normal function with specified mean and variance at a given input value.
 * @private
 * @param {number} x - The point at which to calculate the probability.
 * @param {number} mu - The mean of the distribution
 * @param {number} sigma_sq - The variance of the distribution
 * @returns {number} - Returns the value of the normal distribution at point x.
 */
export function normal(x, mu, sigma_sq){
    return 1 / Math.sqrt(2 * Math.PI * sigma_sq) * Math.E ** ( (-1 / 2)* ((x - mu)) ** 2 / sigma_sq);
}



