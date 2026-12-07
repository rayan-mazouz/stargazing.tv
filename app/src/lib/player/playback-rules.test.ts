/**
 * Tests of the player's small rules: seeking within the video, playback speeds, and where a
 * video resumes.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { fasterSpeed, PLAYBACK_SPEEDS, playbackSpeedOf, slowerSpeed } from './playback-speed.ts';
import { resumePosition, RESUME_REWIND } from './resume-position.ts';
import { clampPosition, DEFAULT_SEEK_STEP, SEEK_STEPS } from './seeking.ts';

describe('seeking', () => {
	it('offers 5, 10, 15 and 30 s, 10 by default', () => {
		expect(SEEK_STEPS).toEqual([5, 10, 15, 30]);
		expect(DEFAULT_SEEK_STEP).toBe(10);
	});

	it('keeps a position within the video', () => {
		expect(clampPosition(-4, seconds(100))).toBe(0);
		expect(clampPosition(140, seconds(100))).toBe(100);
		expect(clampPosition(140, undefined)).toBe(140);
	});
});

describe('playback speed', () => {
	it('offers 0.25 to 2 in steps of 0.25', () => {
		expect(PLAYBACK_SPEEDS).toEqual([0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
		expect(playbackSpeedOf(1.5)).toBe(1.5);
		expect(playbackSpeedOf(1.1)).toBeUndefined();
	});

	it('steps up and down, stopping at either end', () => {
		expect(fasterSpeed(1)).toBe(1.25);
		expect(fasterSpeed(2)).toBe(2);
		expect(slowerSpeed(1)).toBe(0.75);
		expect(slowerSpeed(0.25)).toBe(0.25);
	});
});

describe('resumePosition', () => {
	it('resumes a few seconds before the saved position, within the video', () => {
		expect(RESUME_REWIND).toBe(5);
		expect(resumePosition(seconds(600), seconds(3000))).toBe(595);
		expect(resumePosition(seconds(3), seconds(3000))).toBe(0);
		expect(resumePosition(seconds(3100), seconds(3000))).toBe(3000);
		expect(resumePosition(undefined, seconds(3000))).toBe(0);
	});
});
