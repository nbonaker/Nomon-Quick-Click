// Module imports have independent cache keys, even when the entry URL is versioned.
import {Keyboard} from './keyboard.js?v=42bdfa1';
import {setFont} from './widgets.js';
import {theme, theme_ready} from './theme.js';
import {ideal_wait_s} from './engine/config.mjs';

const font = new URLSearchParams(document.location.search).get('font') || 'regular';
setFont(font);
// Canvas text doesn't wait for web fonts. Without this, Chrome draws the letters once in a
// fallback font and again on top in OpenDyslexic when the clocks are redrawn.
if (font === 'dyslexic') await document.fonts.load("20px 'OpenDyslexic'");
// The same applies to a theme's own font (?theme=bloom).
else if (theme.name !== 'classic') await theme_ready;
export const keyboard = new Keyboard(null, false, null);
export const animationTimer = setInterval(() => keyboard.animate(), ideal_wait_s * 1000);
