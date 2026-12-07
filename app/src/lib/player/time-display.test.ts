/**
 * Tests of the time display: its modes in order, and what each shows.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { nextTimeDisplayMode, timeDisplay } from './time-display.ts';

const now = Date.UTC(2026, 11, 7, 20, 0, 0);
const input = {
	position: seconds(600),
	duration: seconds(3000),
	speed: 1,
	now,
	outroStart: seconds(2800)
};

describe('nextTimeDisplayMode', () => {
	it('cycles through every mode, leaving out the one without credits when no outro is known', () => {
		expect(nextTimeDisplayMode('elapsed', true)).toBe('remaining');
		expect(nextTimeDisplayMode('remaining', true)).toBe('endsAt');
		expect(nextTimeDisplayMode('endsAt', true)).toBe('endsAtWithoutCredits');
		expect(nextTimeDisplayMode('endsAtWithoutCredits', true)).toBe('elapsed');
		expect(nextTimeDisplayMode('endsAt', false)).toBe('elapsed');
		expect(nextTimeDisplayMode('endsAtWithoutCredits', false)).toBe('elapsed');
	});
});

describe('timeDisplay', () => {
	it('shows the elapsed and total time, or the time remaining', () => {
		expect(timeDisplay('elapsed', input)).toEqual({
			kind: 'elapsed',
			position: 600,
			duration: 3000
		});
		expect(timeDisplay('remaining', input)).toEqual({ kind: 'remaining', remaining: 2400 });
	});

	it('shows when the video ends, with and without the credits, at the current speed', () => {
		expect(timeDisplay('endsAt', input)).toEqual({
			kind: 'endsAt',
			time: now + 2400_000,
			withoutCredits: false
		});
		expect(timeDisplay('endsAtWithoutCredits', input)).toEqual({
			kind: 'endsAt',
			time: now + 2200_000,
			withoutCredits: true
		});
		expect(timeDisplay('endsAt', { ...input, speed: 2 })).toMatchObject({ time: now + 1200_000 });
	});

	it('shows the plain end when no outro is known, and never a time in the past', () => {
		expect(timeDisplay('endsAtWithoutCredits', { ...input, outroStart: undefined })).toEqual({
			kind: 'endsAt',
			time: now + 2400_000,
			withoutCredits: false
		});
		expect(
			timeDisplay('endsAtWithoutCredits', { ...input, position: seconds(2900) })
		).toMatchObject({
			time: now
		});
	});
});
