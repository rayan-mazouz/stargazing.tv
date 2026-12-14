/**
 * Tests of telescope's skip times mapped to the player's segments, and of the ones that play.
 * @module
 */

import { expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { NO_SKIP_SEGMENTS, playingSkipSegments, skipSegmentsOf } from './skip-times.ts';

it('keeps the intro, recap and outro in time order, and leaves the preview out', () => {
	expect(
		skipSegmentsOf({
			intro: [
				{ start: 300, end: 330 },
				{ start: 12.5, end: 60 }
			],
			recap: [{ start: 0, end: 12.5 }],
			outro: [{ start: 2700, end: undefined }],
			preview: [{ start: 2800, end: 2830 }]
		})
	).toEqual({
		intro: [
			{ start: 12.5, end: 60 },
			{ start: 300, end: 330 }
		],
		recap: [{ start: 0, end: 12.5 }],
		outro: [{ start: 2700, end: undefined }]
	});
});

it("uses TheIntroDB's segments, else those of the playing stream's provider", () => {
	const theIntroDb = { intro: [], recap: [], outro: [{ start: seconds(2700), end: undefined }] };
	const vega = {
		skipSegments: { intro: [{ start: seconds(0), end: seconds(163) }], recap: [], outro: [] }
	};
	expect(playingSkipSegments(theIntroDb, vega)).toBe(theIntroDb);
	expect(playingSkipSegments(NO_SKIP_SEGMENTS, vega)).toBe(vega.skipSegments);
	expect(playingSkipSegments(NO_SKIP_SEGMENTS, { skipSegments: undefined })).toBe(NO_SKIP_SEGMENTS);
	expect(playingSkipSegments(NO_SKIP_SEGMENTS, undefined)).toBe(NO_SKIP_SEGMENTS);
});
