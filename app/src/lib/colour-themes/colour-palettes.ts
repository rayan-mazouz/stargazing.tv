/**
 * The colour themes' palettes, read from `colour-themes.css` itself, so the stylesheet is their
 * one source, for the contrast test (the app reads only a page background, see `page-background`).
 * @module
 */

import type { Theme } from 'horizon-design';
import stylesheet from './colour-themes.css?raw';
import type { ColourTheme } from './colour-themes.ts';
import { parseOklch, type Oklch } from './oklch.ts';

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

/** The palette of `colourTheme` for `mode`; `undefined` for Cobalt, the kit's own colours. */
export function paletteOf(colourTheme: ColourTheme, mode: Theme): Palette | undefined {
	return palettes.get(paletteKey(colourTheme, mode));
}
