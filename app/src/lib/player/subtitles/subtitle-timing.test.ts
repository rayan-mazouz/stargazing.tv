/**
 * Tests of the cues showing at a moment, and of the timing offset.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { shiftSubtitleOffset, SubtitleTimeline } from './subtitle-timing.ts';

const cues = [
	{ start: 0, end: 100, lines: ['Long sign'] },
	{ start: 10, end: 12, lines: ['A'] },
	{ start: 11, end: 13, lines: ['B'] },
	{ start: 20, end: 22, lines: ['C'] }
];

describe('SubtitleTimeline', () => {
	const timeline = new SubtitleTimeline(cues);
	const at = (position: number, offset = 0): string[] =>
		timeline.cuesAt(seconds(position), seconds(offset)).map((cue) => cue.lines.join());

	it('finds every cue showing, overlapping ones and a long one included', () => {
		expect(at(5)).toEqual(['Long sign']);
		expect(at(11.5)).toEqual(['Long sign', 'A', 'B']);
		expect(at(12)).toEqual(['Long sign', 'B']);
		expect(at(100)).toEqual([]);
		expect(at(-1)).toEqual([]);
	});

	it('shows cues later with a positive offset, earlier with a negative one', () => {
		expect(at(21, 1.5)).toEqual(['Long sign']);
		expect(at(21.5, 1.5)).toEqual(['Long sign', 'C']);
		expect(at(19, -1)).toEqual(['Long sign', 'C']);
	});

	it('finds nothing in an empty file', () => {
		expect(new SubtitleTimeline([]).cuesAt(seconds(1), seconds(0))).toEqual([]);
	});
});

describe('shiftSubtitleOffset', () => {
	it('moves by steps of 0.1 s without drifting, within ten minutes either way', () => {
		let offset = seconds(0);
		for (let step = 0; step < 3; step++) offset = shiftSubtitleOffset(offset, 1);
		expect(offset).toBe(0.3);
		expect(shiftSubtitleOffset(seconds(0.3), -5)).toBe(-0.2);
		expect(shiftSubtitleOffset(seconds(599.95), 10)).toBe(600);
		expect(shiftSubtitleOffset(seconds(-600), -1)).toBe(-600);
	});
});
