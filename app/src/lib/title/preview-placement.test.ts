/**
 * Tests of the title preview's placement: beside its card, or above or below it, and never over
 * it.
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
	it('puts a preview to the right of its card', () => {
		// 500 + 160 + 12
		expect(previewPlacement(card(500, 300), 400, WIDE)).toEqual({
			width: 320,
			left: 672,
			top: 300
		});
	});

	it('puts a preview to the left of a card near the right edge', () => {
		// 1700 - 12 - 320
		expect(previewPlacement(card(1700, 300), 400, WIDE)).toEqual({
			width: 320,
			left: 1368,
			top: 300
		});
	});

	it('puts a preview below its card when neither side has room', () => {
		const narrow = { width: 400, height: 1000 };
		// Centred on the card's middle (120 + 80 = 200): 200 - 160 = 40. Top: 100 + 280 + 12.
		expect(previewPlacement(card(120, 100), 400, narrow)).toEqual({
			width: 320,
			left: 40,
			top: 392
		});
	});

	it('puts a preview above its card when only the top has room', () => {
		const narrow = { width: 400, height: 1000 };
		// 600 - 12 - 300
		expect(previewPlacement(card(120, 600), 300, narrow)).toEqual({
			width: 320,
			left: 40,
			top: 288
		});
	});

	it('shows no focus preview when it would cover its card', () => {
		const small = { width: 400, height: 600 };
		expect(previewPlacement(card(120, 150), 400, small)).toBeUndefined();
	});
});
