/**
 *  * Specifies the ideal time in seconds between frame updates.
 * @type {number}
 */
export var ideal_wait_s = 0.04;

/**
 * Array specifying the length of time in seconds for the available clock rot
ation periods.
 * @type {Array<number>}
 */
export var period_li = [];
for (var i=0; i < 21; i++){
     var n_frames = Math.ceil(6*Math.exp((-i)/10) / ideal_wait_s);
    // Round the product back to a clean value: 
    period_li.push(Math.round(n_frames * ideal_wait_s * 1e6) / 1e6);;
}

// Preserve the single speed used by the original replay traces.
export var default_rotate_ind = 5;

// Retired layout names are fixed Likely presets for old links and engine clients.
export function legacyLikelyCounts(layout) {
    if (layout === 'top5') return {likelyCount: 5, likelyStartCount: 5};
    if (layout === 'top6') return {likelyCount: 6, likelyStartCount: 3};
    return null;
}

// Shared settings from the December development screen. Preserve the
// five-prediction preset's original speed even when Likely defaults change.
export const defaultUniformWeight = 0.01;
export function defaultSpeeds(layout) {
    switch (layout) {
        case 'eow':
        case 'spin': return {letterSpeed: 2, wordSpeed: 5};
        case 'top5':
        case 'spinx': return {letterSpeed: 2, wordSpeed: 3};
        default: return {letterSpeed: 1, wordSpeed: 3};
    }
}

/**
 * Specifies the number of histogram bins to use in the Kernel Density Estimation of the user's click-time-distribution estimate.
 * @type {number}
 */
export var num_divs_click = 80;

export var frac_period = 4.0 / 8.0;
export var theta0 = frac_period * 2.0 * Math.PI;

/**
 * Specifies the difference in probability that an option needs to be selected.
 * @type {number}
 */
export var win_diff_base = Math.log(99);
/**
 * Specifies difference in probability that the undo option needs to be selected.
 * @type {number}
 */
export var win_diff_high = Math.log(999);
export var max_init_diff = win_diff_base - Math.log(4);

/**
 * Whether the user's click-time-distribution should be learned.
 * @type {boolean}
 */
export var is_learning = true;

/**
 * The number of selections to wait before adding prior clicks to the KDE.
 * @type {number}
 */
export var learn_delay = 1;

export var mu0 = 0.05 ;
export var sigma0 = 0.12;
export var sigma0_sq = sigma0 * sigma0;
export var range0 = 2;
