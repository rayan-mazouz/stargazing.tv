/**
 * Tests of skipping: the part playing, and when it is skipped without a press.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import type { SkipSegments } from '#lib/streams/skip-times.ts';
import { activeSkip, skipKey, skipsAutomatically } from './skip-segments.ts';

const segments: SkipSegments = {
	recap: [{ start: seconds(0), end: seconds(40) }],
	intro: [{ start: seconds(40), end: seconds(95) }],
	outro: [{ start: seconds(2700), end: undefined }]
};

describe('activeSkip', () => {
	it('finds the part playing, and where skipping it lands', () => {
		expect(activeSkip(segments, seconds(10), seconds(2800))).toEqual({
			kind: 'recap',
			start: 0,
			end: 40
		});
		expect(activeSkip(segments, seconds(40), seconds(2800))).toEqual({
			kind: 'intro',
			start: 40,
			end: 95
		});
		expect(activeSkip(segments, seconds(95), seconds(2800))).toBeUndefined();
		expect(activeSkip(segments, seconds(2750), seconds(2800))).toEqual({
			kind: 'outro',
			start: 2700,
			end: 2800
		});
	});

	it('can’t place credits that run to the end before the duration is known', () => {
		expect(activeSkip(segments, seconds(2750), undefined)).toBeUndefined();
	});
});

describe('skipsAutomatically', () => {
	const intro = { kind: 'intro', start: seconds(40), end: seconds(95) } as const;
	const rules = { skipIntros: true, inRoom: false, skipped: new Set<string>() };

	it('skips intros and recaps once each, with the setting on, outside a room', () => {
		expect(skipsAutomatically(intro, rules)).toBe(true);
		expect(skipsAutomatically({ ...intro, kind: 'recap' }, rules)).toBe(true);
		expect(skipsAutomatically(intro, { ...rules, skipped: new Set([skipKey(intro)]) })).toBe(false);
		expect(skipsAutomatically(intro, { ...rules, skipIntros: false })).toBe(false);
		expect(skipsAutomatically(intro, { ...rules, inRoom: true })).toBe(false);
	});

	it('never skips the credits here: they lead to the next episode', () => {
		expect(skipsAutomatically({ ...intro, kind: 'outro' }, rules)).toBe(false);
	});
});
