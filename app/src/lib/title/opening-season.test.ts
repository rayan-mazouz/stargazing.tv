/**
 * Tests the season a series' page opens on.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { SeasonSummary } from '#lib/catalog/series-details.ts';
import { openingSeasons } from './opening-season.ts';

function season(number: number, episodeCount: number): SeasonSummary {
	return {
		seasonNumber: v.parse(seasonNumberSchema, number),
		name: `Season ${String(number)}`,
		episodeCount,
		browsable: true
	};
}

const SEASONS = [season(1, 2), season(2, 3), season(3, 2)];
const SPECIALS = season(0, 1);

function numbers(list: readonly SeasonSummary[]): number[] {
	return list.map((entry) => entry.seasonNumber);
}

describe('openingSeasons', () => {
	it('starts at the first season for a series never watched', () => {
		expect(numbers(openingSeasons(SEASONS, SPECIALS, () => 0))).toEqual([1, 2, 3, 0]);
	});

	it('starts at the first season not watched to its end', () => {
		const watched = new Map([
			[1, 2],
			[2, 1]
		]);
		const order = openingSeasons(SEASONS, undefined, (number) => watched.get(number) ?? 0);
		expect(numbers(order)).toEqual([2, 3, 1]);
	});

	it('starts at the first season once every season is watched', () => {
		const counts = new Map([
			[1, 2],
			[2, 3],
			[3, 2]
		]);
		const order = openingSeasons(SEASONS, SPECIALS, (number) => counts.get(number) ?? 0);
		expect(numbers(order)).toEqual([1, 2, 3, 0]);
	});
});
