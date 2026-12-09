/**
 * Tests of the watch progress rules: when a video counts as watched and as started, where it
 * resumes, and what its stored format accepts.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import { episode, movie, progress } from './fixtures/entries.ts';
import { readStoredRecord, storedRecord } from './stored-record.ts';
import {
	PROGRESS_FORMAT,
	progressFraction,
	progressKey,
	reachesWatched,
	savedPosition
} from './watch-progress.ts';

function point(position: number, duration?: number, creditsStart?: number) {
	return {
		position: seconds(position),
		duration: duration === undefined ? undefined : seconds(duration),
		creditsStart: creditsStart === undefined ? undefined : seconds(creditsStart)
	};
}

describe('reachesWatched', () => {
	it.each([
		['before 90 % of the duration', point(2699, 3000), false],
		['at 90 % of the duration', point(2700, 3000), true],
		['at the credits, before 90 %', point(2500, 3000, 2500), true],
		['just before the credits', point(2499, 3000, 2500), false],
		['without a duration, before the credits', point(2400, undefined, 2500), false],
		['without a duration nor credits', point(9000), false],
		['with credits starting at 0 (no credits known)', point(5, 3000, 0), false]
	])('%s: %s', (_case, at, expected) => {
		expect(reachesWatched(at)).toBe(expected);
	});
});

describe('savedPosition and progressFraction', () => {
	it('resume a started video', () => {
		const entry = progress(movie(1), { position: 600, duration: 2400 });
		expect(savedPosition(entry)).toBe(600);
		expect(progressFraction(entry)).toBe(0.25);
	});

	it('start a video under 10 s from the start, without progress shown', () => {
		const entry = progress(movie(1), { position: 9.9 });
		expect(savedPosition(entry)).toBeUndefined();
		expect(progressFraction(entry)).toBeUndefined();
		expect(savedPosition(progress(movie(1), { position: 10 }))).toBe(10);
	});

	it('start a watched video over, and resume one played again partway', () => {
		const entry = progress(movie(1), { watched: true });
		expect(savedPosition(entry)).toBeUndefined();
		expect(progressFraction(entry)).toBeUndefined();
		const rewatched = progress(movie(1), { position: 1500, watched: true });
		expect(savedPosition(rewatched)).toBe(1500);
		expect(progressFraction(rewatched)).toBe(0.5);
	});

	it('start a video without progress from the start', () => {
		expect(savedPosition(undefined)).toBeUndefined();
	});
});

describe('progressKey', () => {
	it('gives each movie and episode its own key', () => {
		expect(progressKey(movie(27205))).toBe('movie:27205');
		expect(progressKey(episode(1396, 2, 13))).toBe('episode:1396:2:13');
	});
});

describe('PROGRESS_FORMAT', () => {
	const stored = {
		format: 'stargazing.progress',
		version: 0,
		value: {
			media: { kind: 'episode', seriesId: 1396, season: 2, episode: 13 },
			position: 120.5,
			duration: 2820,
			watched: false,
			changedAt: '2026-12-07T12:00:00.000Z',
			removedFromContinueWatching: false
		}
	};

	it('reads back what was stored', () => {
		const entry = progress(episode(1396, 2, 13), { position: 120.5, duration: 2820 });
		expect(storedRecord(PROGRESS_FORMAT, entry)).toEqual(stored);
		expect(readStoredRecord(PROGRESS_FORMAT, stored)).toEqual({ ok: true, value: entry });
	});

	it('reads an entry whose duration is unknown', () => {
		const value = Object.fromEntries(
			Object.entries(stored.value).filter(([field]) => field !== 'duration')
		);
		expect(readStoredRecord(PROGRESS_FORMAT, { ...stored, value }).ok).toBe(true);
	});

	it('names both versions for an entry of another version', () => {
		expect(readStoredRecord(PROGRESS_FORMAT, { ...stored, version: 1 })).toEqual({
			ok: false,
			error: { kind: 'unsupportedVersion', found: 1, expected: 0 }
		});
	});

	it.each([
		['a negative position', { position: -1 }],
		['an infinite position', { position: Number.POSITIVE_INFINITY }],
		['a duration of 0', { duration: 0 }],
		['a time with an offset', { changedAt: '2026-12-07T13:00:00.000+01:00' }],
		['a time without milliseconds', { changedAt: '2026-12-07T12:00:00Z' }],
		['an impossible date', { changedAt: '2026-02-30T12:00:00.000Z' }],
		['a series id of 0', { media: { kind: 'episode', seriesId: 0, season: 1, episode: 1 } }],
		['a fractional episode', { media: { kind: 'episode', seriesId: 1, season: 1, episode: 1.5 } }],
		['an unknown kind', { media: { kind: 'trailer', id: 1 } }],
		['a missing flag', { removedFromContinueWatching: undefined }]
	])('refuses %s', (_case, change) => {
		expect(
			readStoredRecord(PROGRESS_FORMAT, { ...stored, value: { ...stored.value, ...change } })
		).toEqual({ ok: false, error: { kind: 'invalid' } });
	});
});
