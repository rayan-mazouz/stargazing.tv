/**
 * Tests of the frame-drop detector: which windows are janky, and when drops are persistent.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { FrameDropDetector, isJanky } from './frame-drop-detector.ts';

const smooth = { durationMs: 1000, longFramesMs: 0 };
const janky = { durationMs: 1000, longFramesMs: 300 };

describe('isJanky', () => {
	it.each([
		[{ durationMs: 1000, longFramesMs: 249 }, false],
		[{ durationMs: 1000, longFramesMs: 250 }, true],
		[{ durationMs: 800, longFramesMs: 200 }, true],
		[{ durationMs: 1000, longFramesMs: 0 }, false]
	])('%j: %s', (window, expected) => {
		expect(isJanky(window)).toBe(expected);
	});
});

describe('FrameDropDetector', () => {
	it('reduces after three janky windows among the last five', () => {
		const detector = new FrameDropDetector();
		expect(detector.record(janky)).toBe(false);
		expect(detector.record(smooth)).toBe(false);
		expect(detector.record(janky)).toBe(false);
		expect(detector.record(smooth)).toBe(false);
		expect(detector.record(janky)).toBe(true);
	});

	it('forgets janky windows older than the last five', () => {
		const detector = new FrameDropDetector();
		for (const window of [janky, janky, smooth, smooth, smooth, smooth]) {
			expect(detector.record(window)).toBe(false);
		}
		expect(detector.record(janky)).toBe(false);
	});

	it('ignores windows too short to judge', () => {
		const detector = new FrameDropDetector();
		const short = { durationMs: 499, longFramesMs: 499 };
		for (let count = 0; count < 5; count += 1) expect(detector.record(short)).toBe(false);
	});
});
