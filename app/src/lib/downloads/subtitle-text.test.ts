/**
 * Tests of the SRT file saved next to a download.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { srtText } from './subtitle-text.ts';

describe('srtText', () => {
	it('numbers the cues and writes their times and lines', () => {
		expect(
			srtText([
				{ start: 1.5, end: 3.25, lines: ['Hello.'] },
				{ start: 3725.041, end: 3727, lines: ['Two', 'lines'] }
			])
		).toBe(
			'1\r\n00:00:01,500 --> 00:00:03,250\r\nHello.\r\n\r\n2\r\n01:02:05,041 --> 01:02:07,000\r\nTwo\r\nlines\r\n'
		);
	});

	it('writes hours past 99 in full', () => {
		expect(srtText([{ start: 360000, end: 360001, lines: ['Late'] }])).toBe(
			'1\r\n100:00:00,000 --> 100:00:01,000\r\nLate\r\n'
		);
	});
});
