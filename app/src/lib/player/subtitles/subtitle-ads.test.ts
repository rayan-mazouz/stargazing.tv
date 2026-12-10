/**
 * Tests of the removal of the subtitle sites' advertising and credits.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { SubtitleCue } from './subtitle-cues.ts';
import { withoutAds } from './subtitle-ads.ts';

function cue(start: number, ...lines: string[]): SubtitleCue {
	return { start, end: start + 2, lines };
}

describe('withoutAds', () => {
	it("drops the sites' advertising and credits, at the start and the end", () => {
		const cues = [
			cue(0, 'Advertise your product or brand here', 'contact www.OpenSubtitles.org today'),
			cue(1, 'Support us and become VIP member', 'to remove all ads from OpenSubtitles.org'),
			cue(2, 'Subtitles by explosiveskull'),
			cue(10, 'Where are we going?'),
			cue(12, "To my grandmother's house."),
			cue(3600, 'Synced and corrected by VitoSilans'),
			cue(3602, 'Please rate this subtitle at osdb.link/abc12')
		];
		expect(withoutAds(cues)).toEqual([
			cue(10, 'Where are we going?'),
			cue(12, "To my grandmother's house.")
		]);
	});

	it('keeps dialogue that only looks like a credit in part', () => {
		const cues = [
			cue(5, 'Written by my brother.'),
			cue(6, 'The subtitles were wrong.'),
			cue(7, 'I corrected him.')
		];
		expect(withoutAds(cues)).toEqual(cues);
	});
});
