/**
 * The page background of a colour theme, for what takes a colour outside CSS (the `theme-color`
 * meta tag, the desktop window's background): read from the stylesheet's own custom property, on a
 * hidden probe carrying the theme's attributes, so the palettes stay in `colour-themes.css` alone
 * and none of them ships in the page's scripts.
 * @module
 */

import type { Theme } from 'horizon-design';
import { tokenValues } from 'horizon-design/tokens';
import type { ColourTheme } from './colour-themes.ts';

/** The page background (`#rrggbb`) of `colourTheme` in the dark or the light theme. */
export function pageBackground(colourTheme: ColourTheme, mode: Theme): string {
	const fallback = tokenValues[mode].background.hex;
	if (colourTheme === 'cobalt' || typeof document === 'undefined') return fallback;
	const probe = document.createElement('span');
	probe.hidden = true;
	probe.dataset['colourTheme'] = colourTheme;
	probe.dataset['theme'] = mode;
	document.body.append(probe);
	const value = getComputedStyle(probe).getPropertyValue('--background');
	probe.remove();
	return value.trim() === '' ? fallback : (asHex(value) ?? fallback);
}

/**
 * `colour` (any CSS colour) as `#rrggbb`, through a canvas, which converts every colour space the
 * engine knows to sRGB, with no colour maths in the page's scripts.
 */
function asHex(colour: string): string | undefined {
	const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	if (context === null) return undefined;
	context.fillStyle = colour;
	context.fillRect(0, 0, 1, 1);
	const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
	return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
