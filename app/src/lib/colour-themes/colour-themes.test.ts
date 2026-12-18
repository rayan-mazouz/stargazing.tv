/**
 * Tests the colour themes' palettes: every theme defines every token it replaces, in sRGB, for
 * the dark and the light theme, with WCAG 2.2 AA contrast for text (4.5:1) and for the focus ring
 * and other non-text marks drawn in the primary colour (3:1), except light Sakura's pale primary
 * colour (see {@link PALE_PRIMARY_CONTRAST}), and the colours the shells take.
 * @module
 */

import { tokenValues } from 'horizon-design/tokens';
import { describe, expect, it } from 'vitest';
import { paletteOf } from './colour-palettes.ts';
import { COLOUR_THEMES } from './colour-themes.ts';
import { contrastRatio, isInSrgb, parseOklch, toHex, type Oklch } from './oklch.ts';

const MODES = ['dark', 'light'] as const;
const REPLACED_TOKENS = [
	'background',
	'sunken',
	'surface',
	'raised',
	'hover',
	'active',
	'border',
	'border-strong',
	'fg',
	'fg-2',
	'muted',
	'faint',
	'primary',
	'primary-hover',
	'on-primary',
	'primary-subtle',
	'primary-border',
	'scrim'
];
const TEXT_TOKENS = ['fg', 'fg-2', 'muted', 'faint'];
const PAGE_TOKENS = ['background', 'sunken', 'surface', 'raised'];
const TEXT_CONTRAST = 4.5;
const NON_TEXT_CONTRAST = 3;
/**
 * Sakura's light primary colour is its dark theme's pale blossom pink, by the owner's decision: text
 * on it keeps 4.5:1, while the pink itself, as text and as the focus ring, keeps only this.
 */
const PALE_PRIMARY_CONTRAST = 1.5;

const THEMED = COLOUR_THEMES.filter((colourTheme) => colourTheme !== 'cobalt');

function primaryContrast(
	colourTheme: (typeof THEMED)[number],
	mode: 'dark' | 'light',
	required: number
): number {
	return colourTheme === 'sakura' && mode === 'light' ? PALE_PRIMARY_CONTRAST : required;
}

function colour(
	colourTheme: (typeof THEMED)[number],
	mode: 'dark' | 'light',
	token: string
): Oklch {
	const value = paletteOf(colourTheme, mode)?.get(token);
	if (value === undefined) throw new Error(`${colourTheme} ${mode} has no --${token}`);
	return value;
}

describe('the colour themes', () => {
	it('leave Cobalt to the kit', () => {
		expect(paletteOf('cobalt', 'dark')).toBeUndefined();
		expect(paletteOf('cobalt', 'light')).toBeUndefined();
		expect(THEMED).toHaveLength(11);
	});

	for (const colourTheme of THEMED) {
		for (const mode of MODES) {
			describe(`${colourTheme}, ${mode}`, () => {
				it('replaces exactly the colour tokens, each inside sRGB', () => {
					const palette = paletteOf(colourTheme, mode);
					expect([...(palette?.keys() ?? [])].sort()).toEqual([...REPLACED_TOKENS].sort());
					for (const value of palette?.values() ?? []) expect(isInSrgb(value)).toBe(true);
				});

				it('keeps text readable on every surface', () => {
					for (const text of TEXT_TOKENS) {
						for (const page of PAGE_TOKENS) {
							expect(
								contrastRatio(colour(colourTheme, mode, text), colour(colourTheme, mode, page)),
								`--${text} on --${page}`
							).toBeGreaterThanOrEqual(TEXT_CONTRAST);
						}
					}
				});

				it('keeps text on the primary colour, and the primary colour as text, readable', () => {
					const onPrimary = colour(colourTheme, mode, 'on-primary');
					expect(
						contrastRatio(onPrimary, colour(colourTheme, mode, 'primary'))
					).toBeGreaterThanOrEqual(TEXT_CONTRAST);
					expect(
						contrastRatio(onPrimary, colour(colourTheme, mode, 'primary-hover'))
					).toBeGreaterThanOrEqual(TEXT_CONTRAST);
					for (const page of PAGE_TOKENS) {
						expect(
							contrastRatio(colour(colourTheme, mode, 'primary'), colour(colourTheme, mode, page)),
							`--primary on --${page}`
						).toBeGreaterThanOrEqual(primaryContrast(colourTheme, mode, TEXT_CONTRAST));
					}
				});

				it('keeps the focus ring visible on every surface', () => {
					for (const page of [...PAGE_TOKENS, 'hover', 'active']) {
						expect(
							contrastRatio(colour(colourTheme, mode, 'primary'), colour(colourTheme, mode, page)),
							`--primary on --${page}`
						).toBeGreaterThanOrEqual(primaryContrast(colourTheme, mode, NON_TEXT_CONTRAST));
					}
				});
			});
		}
	}
});

describe('oklch', () => {
	const white = { lightness: 1, chroma: 0, hue: 0, alpha: 1 };
	const black = { lightness: 0, chroma: 0, hue: 0, alpha: 1 };

	it('reads a colour with its opacity, and refuses what is not one', () => {
		expect(parseOklch(tokenValues.dark['primary-subtle'].oklch)).toEqual({
			lightness: 0.663,
			chroma: 0.178,
			hue: 263.8,
			alpha: 0.13
		});
		expect(parseOklch(tokenValues.dark.background.hex)).toBeUndefined();
		expect(parseOklch('not a colour')).toBeUndefined();
	});

	it("converts to sRGB as horizon-design's own token values do", () => {
		expect(toHex(white)).toBe(tokenValues.dark.paper.hex);
		const background = parseOklch(tokenValues.dark.background.oklch);
		expect(background === undefined ? undefined : toHex(background)).toBe(
			tokenValues.dark.background.hex
		);
	});

	it("gives WCAG's contrast ratios", () => {
		expect(contrastRatio(white, black)).toBeCloseTo(21, 5);
		expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
		expect(contrastRatio(white, white)).toBe(1);
	});

	it('tells colours outside sRGB', () => {
		expect(isInSrgb({ lightness: 0.7, chroma: 0.3, hue: 200, alpha: 1 })).toBe(false);
	});
});
