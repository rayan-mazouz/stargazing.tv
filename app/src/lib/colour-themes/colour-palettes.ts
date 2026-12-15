/**
 * The colour themes' palettes, read from `colour-themes.css` itself, so the stylesheet is their
 * one source: the contrast test checks them, and the page background of each theme reaches what
 * takes a colour outside CSS (the `theme-color` meta tag, the desktop window's background).
 * @module
 */

import type { Theme } from 'horizon-design';
import { tokenValues } from 'horizon-design/tokens';
import stylesheet from './colour-themes.css?raw';
import type { ColourTheme } from './colour-themes.ts';
import { parseOklch, toHex, type Oklch } from './oklch.ts';

/** One theme's colour tokens for the dark or the light theme, by token name (without `--`). */
export type Palette = ReadonlyMap<string, Oklch>;

const BLOCK_PATTERN =
	/\[data-colour-theme='([a-z]+)'\]\[data-theme='(dark|light)'\]\s*\{([^}]*)\}/g;
const DECLARATION_PATTERN = /--([a-z0-9-]+):\s*([^;]+);/g;

function paletteKey(colourTheme: string, mode: Theme): string {
	return `${colourTheme} ${mode}`;
}

/** Every palette `css` defines, by {@link paletteKey}. */
export function readPalettes(css: string): ReadonlyMap<string, Palette> {
	const palettes = new Map<string, Palette>();
	for (const [, colourTheme, mode, body] of css.matchAll(BLOCK_PATTERN)) {
		if (colourTheme === undefined || (mode !== 'dark' && mode !== 'light') || body === undefined)
			continue;
		const palette = new Map<string, Oklch>();
		for (const [, token, value] of body.matchAll(DECLARATION_PATTERN)) {
			const colour = value === undefined ? undefined : parseOklch(value);
			if (token !== undefined && colour !== undefined) palette.set(token, colour);
		}
		palettes.set(paletteKey(colourTheme, mode), palette);
	}
	return palettes;
}

const palettes = readPalettes(stylesheet);

/** The palette of `colourTheme` for `mode`; `undefined` for the default theme, the kit's own. */
export function paletteOf(colourTheme: ColourTheme, mode: Theme): Palette | undefined {
	return palettes.get(paletteKey(colourTheme, mode));
}

/** The page background (`#rrggbb`) of `colourTheme` in the dark or the light theme. */
export function pageBackground(colourTheme: ColourTheme, mode: Theme): string {
	const background = paletteOf(colourTheme, mode)?.get('background');
	return background === undefined ? tokenValues[mode].background.hex : toHex(background);
}
