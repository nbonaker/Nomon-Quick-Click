import {Keyboard} from './keyboard.js';
import {setFont} from './widgets.js';
import {ideal_wait_s} from './engine/config.mjs';

setFont(new URLSearchParams(document.location.search).get('font') || 'regular');
export const keyboard = new Keyboard(null, false, null);
export const animationTimer = setInterval(() => keyboard.animate(), ideal_wait_s * 1000);
