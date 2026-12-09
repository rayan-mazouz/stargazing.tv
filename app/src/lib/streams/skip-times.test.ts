/**
 * Tests of telescope's skip times mapped to the player's segments.
 * @module
 */

import { expect, it } from 'vitest';
import { skipSegmentsOf } from './skip-times.ts';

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
