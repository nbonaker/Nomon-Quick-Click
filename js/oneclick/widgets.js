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
        this.n_best = kconfig.n_best;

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
     * Returns physical index in this.clocks of the word slot (cell_idx, slot). cell_idx
     * is 0..key_chars.length-1; only letter cells host clocks. The EOW cell holds the
     * GaussianPlot instead, so it contributes nothing to this.clocks.
     */
    get_word_clock_index(cell_idx, slot) {
        return cell_idx * (this.n_pred + 1) + slot;
    }

    /**
     * Resolves a word_bc logical index to its Clock instance.
     *   - letter prefix slots live in this.clocks
     *   - BEST decodings and the argmax-actual-typed word live in the End of Word box
     *   - undo lives in the right-column wordgrid.clocks[0]
     */
    get_clock_for_word_logical_index(word_index, wordgrid) {
        var n_letter_inline = this.key_chars.length * this.n_pred;
        var argmax_index = n_letter_inline + this.n_best;
        var eowgrid = this.parent ? this.parent.eowgrid : null;
        if (word_index === argmax_index) {
            // argmax-actual-typed clock: last slot of the End of Word box.
            return eowgrid && eowgrid.clocks ? eowgrid.clocks[this.n_best] : null;
        }
        if (word_index === argmax_index + 1) {
            // UNDO clock: the right-column WordGrid's only slot.
            return wordgrid && wordgrid.clocks ? wordgrid.clocks[0] : null;
        }
        if (word_index >= n_letter_inline) {
            // BEST slot, in the End of Word box above UNDO.
            return eowgrid && eowgrid.clocks ? eowgrid.clocks[word_index - n_letter_inline] : null;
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
     * Radius of a word slot clock. Capped just under the main letter clock's radius so a
     * cell's word clocks read as subordinate to it, and floored so they stay visible.
     * @param {number} segment_height - vertical space allotted to one slot.
     */
    get_word_clock_radius(segment_height) {
        var R = this.clock_radius;
        return Math.max(R * 0.25,
            Math.min(R * 0.8, (segment_height - R * 0.15) / 2));
    }

    /**
     * Lays out one letter cell's word slot clocks. Clears the cell's word region once so
     * no stale outlines remain, then fills fixed slots: the segment height comes from
     * n_slots, never from how many words happen to be populated, so a clock's position and
     * radius are the same every round. n_slots word clocks fit below the main letter clock
     * and are drawn slightly smaller than it.
     *
     * @param {number} cell_idx - grid cell index, 0..key_chars.length-1. The EOW cell
     *   hosts no clocks — it holds the GaussianPlot.
     * @param {Array} words - LM options ({text, logprob, ...}) to place in this cell.
     * @param {number} n_slots - number of physical word slots this cell has.
     */
    layout_cell_word_clocks(cell_idx, words, n_slots) {
        var R = this.clock_radius;
        var letter_radius = R * 0.9;
        var N = Math.min(words.length, n_slots);
        var cell = this.cell_bounds[cell_idx];
        if (!cell) return;

        // Word region is everything below the cell's main clock (with small gaps).
        var word_area_top = cell.y_start + 2 * letter_radius + R * 0.2;
        var word_area_bottom = cell.y_end - R * 0.1;
        var word_area_height = word_area_bottom - word_area_top;

        // Per-cell clear of the word region on both face and hand canvases.
        this.face_canvas.ctx.clearRect(
            cell.x_start, word_area_top,
            cell.x_end - cell.x_start, word_area_height
        );
        this.hand_canvas.ctx.clearRect(
            cell.x_start, word_area_top,
            cell.x_end - cell.x_start, word_area_height
        );

        var segment_height = word_area_height / n_slots;
        var word_radius = this.get_word_clock_radius(segment_height);

        for (var slot = 0; slot < n_slots; slot++) {
            var clock = this.clocks[this.get_word_clock_index(cell_idx, slot)];
            if (!clock) continue;
            if (slot < N) {
                var slot_y = word_area_top + (slot + 0.5) * segment_height;
                var slot_x = cell.x_start + R * 1.4; // left-aligned with the main clock
                clock.set_position(slot_x, slot_y, word_radius);
                // Cap the rendered text width so long words shrink to fit the cell.
                clock.text_max_width = cell.x_end - (slot_x + word_radius * 1.25) - R * 0.15;
                clock.filler = false;
                clock.text = words[slot].text;
                clock.draw_face();
            } else {
                clock.filler = true;
                clock.text = "";
            }
        }
    }

    /**
     * Updates every cell's word slot clocks after a Language Model update.
     *
     * @param {Object} words_by_letter - map from lowercase letter to array of prefix LM
     *   options; placed in the letter cells. The BEST decodings and the argmax-actual-typed
     *   word are not laid out here — they live in the End of Word box (see EowGrid).
     */
    update_word_clocks(words_by_letter) {
        words_by_letter = words_by_letter || {};
        for (var letter_idx = 0; letter_idx < this.key_chars.length; letter_idx++) {
            var letter = this.key_chars[letter_idx];
            this.layout_cell_word_clocks(letter_idx, words_by_letter[letter] || [], this.n_pred);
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

        // Sized from the row height, but capped by the column width so that in narrow
        // (portrait) windows a letter clock and its letter stay inside their own cell.
        var cell_height = this.keygrid.y_positions[0][1] - this.keygrid.y_positions[0][0];
        var cell_width = this.keygrid.x_positions[0][0][1] - this.keygrid.x_positions[0][0][0];
        this.clock_radius = Math.min(cell_height / 8, cell_width / 4.5);
        this.cell_bounds = [];
        // 28 grid cells: the 27 letters followed by the EOW cell. Letter cells host
        // n_pred prefix word clocks; the EOW cell hosts no clocks at all — its bounds are
        // recorded here only so the GaussianPlot can size itself to that cell.
        this.cells = this.key_chars.concat([kconfig.eow_cell]);

        for (var i = 0; i < this.cells.length; i++){
            var main_char = this.cells[i];
            var main_char_indices = indexOf_2d(this.target_layout, main_char);

            x_start = this.keygrid.x_positions[main_char_indices[0]][main_char_indices[1]][0];
            x_end = this.keygrid.x_positions[main_char_indices[0]][main_char_indices[1]][1];
            y_start = this.keygrid.y_positions[main_char_indices[0]][0];
            y_end = this.keygrid.y_positions[main_char_indices[0]][1];

            this.cell_bounds[i] = {x_start: x_start, y_start: y_start, x_end: x_end, y_end: y_end};

            if (main_char === kconfig.eow_cell){
                // EOW cell: no clocks. The GaussianPlot draws itself into these bounds.
                continue;
            }
            this.generate_word_clock_layout(x_start, y_start, x_end, y_end, this.n_pred);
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
        // Letter clock anchored at the TOP of the cell, with its word-clock stack laid
        // out adaptively below. Slight margins keep the circle from touching cell edges.
        var letter_radius = this.clock_radius * 0.9;
        var main_clock_x = x_start + this.clock_radius * 1.4;
        var main_clock_y = y_start + letter_radius + this.clock_radius * 0.1;

        let cur_main_clock = new Clock(this.face_canvas, this.hand_canvas,
                                        main_clock_x, main_clock_y, letter_radius, text);
        this.clocks.push(cur_main_clock);
    }
    /**
     * helper function to calculate the relative positions of a cell's word clocks. Generates `count` clock faces.
     * @param {number} x_start - the starting x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_start - the starting y position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} x_end - the ending x position in pixels of the corresponding KeyGrid bounding box.
     * @param {number} y_end - the ending y position in pixels of the corresponding KeyGrid bounding box.
     */
    generate_word_clock_layout(x_start, y_start, x_end, y_end, count){
        // Create `count` placeholder slot clocks for this cell. Real positions and radii
        // are assigned in ClockGrid.update_word_clocks each round so they adapt to how
        // many words actually populate the cell.
        var placeholder_radius = this.clock_radius * 0.5;
        for (var slot = 0; slot < count; slot++) {
            let cur_word_clock = new Clock(this.face_canvas, this.hand_canvas,
                                       x_start, y_start, placeholder_radius, "", true);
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
        // Per-clock cap on rendered text width in pixels (set by ClockGrid for word
        // slots so the text doesn't overflow the cell). null = no cap.
        this.text_max_width = null;
    }

    /**
     * Moves and/or resizes the clock. Used by ClockGrid.update_word_clocks to lay out
     * word slots adaptively based on how many words populate each letter cell.
     */
    set_position(x_pos, y_pos, radius){
        this.x_pos = x_pos;
        this.y_pos = y_pos;
        this.radius = radius;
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
                this.face_canvas.ctx.strokeStyle = this.is_word_clock ? "#00aa44" : "#0056ff";
            }else{
                this.face_canvas.ctx.strokeStyle = "#000000";
            }
            this.face_canvas.ctx.lineWidth = this.radius / 5;
            this.face_canvas.ctx.stroke();

            this.face_canvas.ctx.fillStyle = "#000000";
            // Word-clock font is 1.4 * radius (was 1.0) for readability; letter-clock font
            // stays at 2.0 * radius.
            var font_height = this.is_word_clock ? this.radius * 1.4 : this.radius * 2.0;
            this.face_canvas.ctx.font = font_height.toString().concat("px " + getFontFamily());

            var rendered_text = this.text.replace(/ /g, "_");
            // If a word-clock text would overflow its cell, shrink the font to fit
            // (with a 0.5x floor so it stays readable for very long words).
            if (this.is_word_clock && rendered_text && this.text_max_width) {
                var text_width = this.face_canvas.ctx.measureText(rendered_text).width;
                if (text_width > this.text_max_width) {
                    font_height *= Math.max(0.5, this.text_max_width / text_width);
                    this.face_canvas.ctx.font = font_height.toString().concat("px " + getFontFamily());
                }
            }
            this.face_canvas.ctx.fillText(rendered_text, this.x_pos + this.radius * 1.25, this.y_pos + font_height / 3);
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
                this.hand_canvas.ctx.strokeStyle = this.is_word_clock ? "#00aa44" : "#0056ff";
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
 * clock_inference_engine.js). Occupies the EOW grid cell (row 4, col 7 of the keyboard
 * grid) and draws onto the clock face canvas, so the keygrid's own cell rectangle shows
 * through as the plot's background — including the green pause highlight.
 * update(mu, sigma2, n_samples) is called from keyboard.on_enter so the user can watch
 * the model adapt to their click delays.
 */
export class GaussianPlot{

    /**
     * @param {KeyboardCanvas} face_canvas - the clock face canvas; the plot draws here so
     *   it layers above the keygrid cell rectangle.
     * @param {ClockGrid} clockgrid - source of the EOW cell's bounds.
     */
    constructor(face_canvas, clockgrid) {
        this.face_canvas = face_canvas;
        this.clockgrid = clockgrid;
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
        // The EOW cell is the grid cell right after the 27 letters. It holds no clocks;
        // this plot is its entire content.
        var cell = this.clockgrid.cell_bounds[this.clockgrid.key_chars.length];
        if (!cell) return;
        this.box_x_offset = cell.x_start;
        this.box_y_offset = cell.y_start;
        this.box_width = cell.x_end - cell.x_start;
        this.box_height = cell.y_end - cell.y_start;
    }

    update(mu, sigma2, n_samples){
        this.mu = mu;
        this.sigma2 = sigma2;
        this.n_samples = n_samples;
        this.draw();
    }

    draw(){
        if (!this.box_width) return;
        var ctx = this.face_canvas.ctx;
        // Transparent clear only: the keygrid canvas underneath supplies the white (or
        // pause-green) cell fill and its border.
        ctx.clearRect(this.box_x_offset, this.box_y_offset, this.box_width, this.box_height);

        var pad_x = this.box_width * 0.08;
        var pad_y = this.box_height * 0.10;
        var inner_x = this.box_x_offset + pad_x;
        var inner_y = this.box_y_offset + pad_y;
        var inner_w = this.box_width - 2 * pad_x;
        var inner_h = this.box_height - 2 * pad_y;

        // Vertical layout: plot above, tick band below. No header label band — the user
        // found it more confusing than helpful.
        var tick_h = inner_h * 0.14;
        var plot_x = inner_x;
        var plot_y = inner_y;
        var plot_w = inner_w;
        var plot_h = inner_h - tick_h;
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
 * The "End of Word" box: the whole-word candidates an Enter can commit. Sits in the
 * lower-right of the output canvas, below the UNDO WordGrid, in the slot the
 * GaussianPlot used to hold (the plot now lives in the EOW keyboard grid cell).
 *
 * Slots are fixed and ordered to match the word_bc logical indices that
 * ClockGrid.get_clock_for_word_logical_index resolves here: BEST[0..n_best-1] first,
 * then the argmax-actual-typed decode pinned to the last slot. A slot keeps its
 * position and radius however many candidates are populated.
 *
 * @param {OutputCanvas} face_canvas - canvas for the clock faces (clock_face_word).
 * @param {OutputCanvas} hand_canvas - canvas for the clock hands (clock_hand_word).
 * @param {OutputCanvas} output_canvas - canvas for the box and title.
 * @param {number} n_slots - number of candidate slots (kconfig.n_best + 1).
 */
export class EowGrid{

    constructor(face_canvas, hand_canvas, output_canvas, n_slots) {
        this.face_canvas = face_canvas;
        this.hand_canvas = hand_canvas;
        this.output_canvas = output_canvas;
        this.n_slots = n_slots;
        this.words = [];
        this.clocks = [];
        this.calculate_size();
        this.generate_clocks();
        this.draw_box();
    }

    /**
     * Sizes the box from the available screen space. Needs to be recalled on any window
     * resizing event, followed by generate_clocks so the clocks land in the new slots.
     */
    calculate_size(){
        this.box_width = this.output_canvas.screen_width * 0.18;
        var top_margin = this.output_canvas.screen_height * 0.42;
        var bottom_margin = this.output_canvas.screen_height * 0.02;
        this.box_height = this.output_canvas.screen_height - top_margin - bottom_margin;
        this.box_x_offset = this.output_canvas.screen_width * 0.78;
        this.box_y_offset = top_margin;

        this.title_height = this.box_height * 0.16;
        this.slot_height = (this.box_height * 0.95 - this.title_height) / this.n_slots;
        // Left-anchored like the WordGrid's clock: everything right of the clock is the
        // word text, and the box is narrow.
        this.clock_radius = Math.min(this.slot_height * 0.32, this.box_width * 0.09);
    }

    /**
     * Centre of slot i, in output-canvas pixels.
     */
    slot_center(i){
        var top = this.box_y_offset + this.box_height * 0.025 + this.title_height;
        return {
            x: this.box_x_offset + this.box_width * 0.06 + this.clock_radius * 1.15,
            y: top + (i + 0.5) * this.slot_height
        };
    }

    generate_clocks(){
        this.clocks = [];
        for (var i = 0; i < this.n_slots; i++){
            var pos = this.slot_center(i);
            var clock = new Clock(this.face_canvas, this.hand_canvas,
                                  pos.x, pos.y, this.clock_radius, "", true);
            // Enter-selectable clocks render green, matching the inline word clocks.
            clock.highlighted = true;
            clock.winner = false;
            clock.angle = 0;
            clock.filler = true;
            clock.text_max_width = this.box_x_offset + this.box_width
                - this.box_width * 0.06 - (pos.x + this.clock_radius * 1.25);
            this.clocks.push(clock);
        }
    }

    /**
     * Draws the box background and its "End of Word" title.
     */
    draw_box(){
        var ctx = this.output_canvas.ctx;
        ctx.clearRect(this.box_x_offset, this.box_y_offset, this.box_width, this.box_height);

        ctx.beginPath();
        ctx.fillStyle = "#eeeeee";
        ctx.rect(this.box_x_offset, this.box_y_offset, this.box_width, this.box_height);
        ctx.fill();

        var pad = this.box_height * 0.025;
        ctx.beginPath();
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#000000";
        ctx.rect(this.box_x_offset + pad, this.box_y_offset + pad,
            this.box_width - 2 * pad, this.box_height - 2 * pad);
        ctx.fill();
        ctx.stroke();

        // Title, centred in the band above the first slot.
        var title = "End of Word";
        var font_size = Math.min(this.title_height * 0.55, this.box_width * 0.13);
        ctx.fillStyle = "#000000";
        ctx.font = font_size.toString() + "px " + getFontFamily();
        var tw = ctx.measureText(title).width;
        ctx.fillText(title,
            this.box_x_offset + (this.box_width - tw) / 2,
            this.box_y_offset + pad + this.title_height * 0.7);
    }

    /**
     * Repopulates the candidate slots after a Language Model update.
     * @param {Array} best_words - BEST (error-corrected, exact-length) LM options.
     * @param {Object|null} argmax_word - the literal argmax decode, or null before a click.
     */
    update(best_words, argmax_word){
        best_words = best_words || [];
        this.words = [];
        for (var i = 0; i < this.n_slots; i++){
            var is_argmax = (i === this.n_slots - 1);
            var word = is_argmax ? argmax_word : best_words[i];
            this.words.push(word && word.text ? word.text : "");
        }
        // Wipe only this box's band on the shared word canvases — the UNDO WordGrid owns
        // the band above and clears its own.
        this.clear_canvases();
        this.draw_box();
        this.draw_clocks();
    }

    clear_canvases(){
        this.face_canvas.ctx.clearRect(this.box_x_offset, this.box_y_offset,
            this.box_width, this.box_height);
        this.hand_canvas.ctx.clearRect(this.box_x_offset, this.box_y_offset,
            this.box_width, this.box_height);
    }

    draw_clocks(){
        for (var i = 0; i < this.clocks.length; i++){
            var clock = this.clocks[i];
            var text = this.words[i] || "";
            if (text === ""){
                // An empty slot draws nothing, and filler also stops the animator from
                // drawing its hand.
                clock.filler = true;
                clock.text = "";
                continue;
            }
            clock.filler = false;
            clock.text = text;
            clock.draw_face();
            clock.draw_hand();
        }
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
        this.undo_hint = null;
        this.n_words = n_words;
        this.calculate_size();
        this.draw_box();
    }

    /**
     * Calculates the size of the word grid from the available screen space. Needs to be recalled on any window resizing event.
     */
    calculate_size(){
        if (this.n_words === 1) {
            // Upper-right box for the single undo clock; the End of Word box sits below it.
            // Pulled in from the right edge so the right column appears more centered
            // relative to the textbox on the left.
            this.box_width = this.output_canvas.screen_width * 0.18;
            this.box_height = this.output_canvas.screen_height * 0.32;
            this.box_x_offset = this.output_canvas.screen_width * 0.78;
            this.box_y_offset = this.output_canvas.screen_height * 0.04;
            // Kept small deliberately: the clock is left-anchored and everything right of
            // it ("UNDO" plus the hint) has to fit inside a narrow box.
            this.clock_radius = Math.min(this.box_height * 0.18, this.box_width * 0.11);
        } else if (this.n_words === 2) {
            // Right-column box, stacked: argmax-actual-typed on top, UNDO on bottom.
            // The End of Word box starts at 0.42*screen_height; we end at 0.40 for a gap.
            this.box_width = this.output_canvas.screen_width * 0.18;
            this.box_height = this.output_canvas.screen_height * 0.36;
            this.box_x_offset = this.output_canvas.screen_width * 0.78;
            this.box_y_offset = this.output_canvas.screen_height * 0.04;
            this.clock_radius = Math.min(this.box_height * 0.16, this.box_width * 0.18);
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
     * @param {Object|null} undo_hint - What selecting UNDO would discard, drawn beside the
     *   "UNDO" label: {text: String, style: "bold"|"italic"}. Null draws "UNDO" bare.
     */
    update(word_options, undo_hint = null){
        // Wipe stale clock drawings (e.g., from a prior layout pass at a different
        // position) — but only inside this grid's own band. The End of Word box shares
        // these canvases and owns the band below.
        var wipe_y = this.box_y_offset || 0;
        this.face_canvas.ctx.clearRect(0, wipe_y, this.face_canvas.canvas.width, this.box_height);
        this.hand_canvas.ctx.clearRect(0, wipe_y, this.hand_canvas.canvas.width, this.box_height);
        this.word_options = word_options.map(x => x.text) || [];
        this.undo_hint = undo_hint;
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
            // right has more room before the right edge. Measured from the inner white
            // rect drawn by draw_box, so the clock sits inside the box, not on its border.
            const clock_x = this.box_x_offset + this.box_height * 0.02 + this.clock_radius * 1.3;
            const clock_y = y_center;

            let clock = new Clock(this.face_canvas, this.hand_canvas,
                                clock_x, clock_y, this.clock_radius, "", true);

            // Enter-selectable clocks render green; this matches the inline word clocks
            // (the argmax-actual-typed and UNDO clocks live here in the WordGrid).
            clock.highlighted = true;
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
        // For the narrow right-column layouts (1 or 2 slots), cap the font by box
        // width too — option_height alone would overflow the narrow corner box.
        const font_size = (this.n_words === 1 || this.n_words === 2)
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

            // Skip drawing a non-UNDO slot when its word is empty (e.g. the argmax slot
            // before the user has clicked anything). Marking the clock filler prevents
            // the animator from drawing its hand too.
            var is_undo_slot = (i === this.n_words - 1);
            if (!is_undo_slot && (option === undefined || option === "")) {
                clock.filler = true;
                continue;
            }
            clock.filler = false;

            // Draw clock face and hand
            clock.draw_face();
            clock.draw_hand();

            // Draw option text to the right of the clock
            const text_x = clock.x_pos + this.clock_radius * 2;
            // Right edge of the inner white rect drawn by draw_box, less a small pad.
            // Italic glyphs overhang their advance width, so the pad is not optional.
            const right_wall = this.box_x_offset + this.box_width
                - this.box_height * 0.03 - this.clock_radius * 0.25;
            const avail = right_wall - text_x;

            const hint = (is_undo_slot && this.undo_hint && this.undo_hint.text)
                ? this.undo_hint.text : "";
            const style = (this.undo_hint && this.undo_hint.style === "italic")
                ? "italic" : "bold";
            const family = getFontFamily();
            // The hint rides a step below "UNDO" so the label stays dominant and the
            // longer word (an undone word, or "to cursor") has room to finish.
            const HINT_SCALE = 0.8;

            // "UNDO" plus its hint have to share one narrow line, so size the pair as a
            // unit: measure both at a candidate size and step down until they fit. Sizing
            // only the hint would still leave "UNDO" itself clipped in the narrow box.
            const line_width = (size) => {
                ctx.font = size.toString() + "px " + family;
                var w = ctx.measureText(hint ? option + " " : option).width;
                if (hint) {
                    ctx.font = style + " " + (size * HINT_SCALE).toString() + "px " + family;
                    w += ctx.measureText(hint).width;
                }
                return w;
            };
            var line_size = font_size;
            while (line_size > 8 && line_width(line_size) > avail) {
                line_size -= 1;
            }
            const baseline = y_center + line_size / 3;

            ctx.fillStyle = "#000000";
            ctx.font = line_size.toString() + "px " + family;
            ctx.fillText(option, text_x, baseline);

            // Beside "UNDO", spell out what an Enter here would actually discard.
            if (hint) {
                const hint_x = text_x + ctx.measureText(option + " ").width;
                ctx.font = style + " " + (line_size * HINT_SCALE).toString() + "px " + family;
                ctx.fillText(hint, hint_x, baseline);
            }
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

    format_text() {
        const cursor = this.cursor_on ? "|" : " ";
        // The cursor stays at the end of the committed text; letter presses only extend the
        // grey prediction, so it advances only when a word is committed with Enter.
        const prefix = this.text.trim() + cursor;
        if (this.num_selected == 0) {
            return prefix + '<span style="color: grey; font-style: italic;">' + this.grey_text + '</span>';
        } else {
            return prefix + '<span style="color: grey; font-style: italic; text-decoration: underline;">' + this.grey_text.slice(0, this.num_selected) + '</span>' +
                '<span style="color: grey; font-style: italic;">' + this.grey_text.slice(this.num_selected) + '</span>';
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



