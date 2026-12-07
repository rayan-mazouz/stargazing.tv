/**
 * Tests of the title preview's placement: over its card for the pointer, beside it (and never
 * over it) for focus.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { previewPlacement, type Box } from './preview-placement.ts';

const WIDE = { width: 1920, height: 1080 };

/** A card 160 pixels wide and 280 tall, its top left corner at `left`, `top`. */
function card(left: number, top: number): Box {
	return { left, top, right: left + 160, bottom: top + 280, width: 160 };
}

describe('previewPlacement', () => {
	it('grows a pointer preview out of its card', () => {
		// 320 wide (twice the card), centred on the card's middle (580), 24 above its top.
		expect(previewPlacement(card(500, 300), 'pointer', 400, WIDE)).toEqual({
			width: 320,
			left: 420,
			top: 276
		});
	});

	it('keeps a pointer preview inside the window', () => {
		expect(previewPlacement(card(0, 900), 'pointer', 400, WIDE)).toEqual({
			width: 320,
			left: 12,
			// 1080 - 400 - 12
			top: 668
		});
	});

	it('puts a focus preview to the right of its card', () => {
		// 500 + 160 + 12
		expect(previewPlacement(card(500, 300), 'focus', 400, WIDE)).toEqual({
			width: 320,
			left: 672,
			top: 300
		});
	});

	it('puts a focus preview to the left of a card near the right edge', () => {
		// 1700 - 12 - 320
		expect(previewPlacement(card(1700, 300), 'focus', 400, WIDE)).toEqual({
			width: 320,
			left: 1368,
			top: 300
		});
	});

	it('puts a focus preview below its card when neither side has room', () => {
		const narrow = { width: 400, height: 1000 };
		// Centred on the card's middle (120 + 80 = 200): 200 - 160 = 40. Top: 100 + 280 + 12.
		expect(previewPlacement(card(120, 100), 'focus', 400, narrow)).toEqual({
			width: 320,
			left: 40,
			top: 392
		});
	});

	it('puts a focus preview above its card when only the top has room', () => {
		const narrow = { width: 400, height: 1000 };
		// 600 - 12 - 300
		expect(previewPlacement(card(120, 600), 'focus', 300, narrow)).toEqual({
			width: 320,
			left: 40,
			top: 288
		});
	});

	it('shows no focus preview when it would cover its card', () => {
		const small = { width: 400, height: 600 };
		expect(previewPlacement(card(120, 150), 'focus', 400, small)).toBeUndefined();
	});
});
