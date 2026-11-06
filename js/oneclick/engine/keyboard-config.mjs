// TEXT KEYBOARD PARAMETERS
/**
 * A list of all characters and options available for selection on the text keyboard.
 * @type {Array<string>}
 */
export var key_chars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't',
                   'u', 'v', 'w', 'x', 'y', 'z', '\''];
/**
 * A 2D Array denoting where each character and option should appear on the keygrid for the text keyboard.
 * @type {string[][]}
 */
// export var alpha_target_layout = [['a', 'b', 'c', 'd', 'e'],
//                                     ['f', 'g', 'h', 'i', 'j'],
//                                     ['k', 'l', 'm', 'n', 'o'],
//                                     ['p', 'q', 'r', 's', 't'],
//                                     ['u', 'v', 'w', 'x', 'y'],
//                                     ['z', "\'", '', '', '']];

/**
 * Marker for the end-of-word (EOW) cell. This is the 28th grid cell — it is NOT a
 * letter: it never enters key_chars or the per-click character distributions. It is an
 * inert container that hosts the BEST (error-corrected, exact-length) word decodings as
 * selectable word clocks.
 * @type {string}
 */
export var eow_cell = "EOW";

/**
 * A 2D Array denoting where each character and option should appear on the keygrid for
 * the text keyboard. 4 rows x 7 cols = 28 cells: the 27 letters plus the EOW cell.
 * @type {Array<Array<string>>}
 */
export var alpha_target_layout = [['a', 'b', 'c', 'd', 'e', 'f', 'g'],
                                    ['h', 'i', 'j', 'k', 'l', 'm', 'n'],
                                    ['o', 'p', 'q', 'r', 's', 't', 'u'],
                                    ['v', 'w', 'x', 'y', 'z', '\'', eow_cell]];

/**
 * The length of time to highlight the winning clock and screen after a selection.
 * @type {number}
 */
export var pause_length = 2000;

export var num_words = 6;

/**
 * Number of prefix word-prediction clocks per starting-letter cell.
 * @type {number}
 */
export var n_pred = 3;

/**
 * Number of BEST (error-corrected, exact-length) word clocks shown under the EOW cell.
 * Kept as its own constant — separate from n_pred — so the prefix and best counts can
 * evolve independently.
 * @type {number}
 */
export var n_best = 3;

/**
 * Number of prefix completions actually shown across the grid. The API is queried for a
 * larger pool (num_prefix_fetch) because completions no longer than the click prefix
 * can't be filed under a next-letter cell and are skipped — so a pool is needed to find
 * num_prefix_words that are long enough.
 * @type {number}
 */
export var num_prefix_words = 3;

/**
 * Size of the prefix-completion candidate pool requested from the word-prediction API.
 * @type {number}
 */
export var num_prefix_fetch = 25;

/**
 * Size of the BEST-decoding candidate pool requested from the word-prediction API. The
 * EOW cell shows up to n_best of these (filtered to exact click-length).
 * @type {number}
 */
export var num_best_fetch = 10;

/**
 * Whether word-clock selection compensates for the learned click delay (the Gaussian
 * delay model's offset). The model applies its mean after three committed-word samples.
 * @type {boolean}
 */
export var use_click_offset = true;
