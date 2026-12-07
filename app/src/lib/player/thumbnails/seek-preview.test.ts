/**
 * Tests of the seek preview's geometry.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { movePreview, previewLeft, seekBarPosition, spriteView } from './seek-preview.ts';

describe('seekBarPosition', () => {
	it('maps the pointer to a moment, within the video', () => {
		expect(seekBarPosition(250, 1000, seconds(3600))).toBe(900);
		expect(seekBarPosition(-20, 1000, seconds(3600))).toBe(0);
		expect(seekBarPosition(1200, 1000, seconds(3600))).toBe(3600);
		expect(seekBarPosition(10, 0, seconds(3600))).toBe(0);
	});
});

describe('movePreview', () => {
	it('moves by seek steps, within the video', () => {
		expect(movePreview(seconds(100), 1, seconds(10), seconds(3600))).toBe(110);
		expect(movePreview(seconds(100), -3, seconds(10), seconds(3600))).toBe(70);
		expect(movePreview(seconds(5), -1, seconds(10), seconds(3600))).toBe(0);
		expect(movePreview(seconds(3595), 1, seconds(10), seconds(3600))).toBe(3600);
	});
});

describe('previewLeft', () => {
	it('centres the preview over the pointer, within the bar', () => {
		expect(previewLeft(500, 1000, 160)).toBe(420);
		expect(previewLeft(30, 1000, 160)).toBe(0);
		expect(previewLeft(990, 1000, 160)).toBe(840);
	});
});

describe('spriteView', () => {
	it('scales the rectangle to the width shown and moves it to the corner', () => {
		expect(spriteView({ x: 320, y: 90, width: 160, height: 90 }, 240)).toEqual({
			width: 240,
			height: 135,
			scale: 1.5,
			translateX: -320,
			translateY: -90
		});
	});
});
