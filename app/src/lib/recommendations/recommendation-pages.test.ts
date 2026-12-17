/**
 * Tests of the top picks' pages: a long list shows a page at a time, from one ranking.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, tmdbId } from '#lib/catalog/fixtures/values.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { success } from '#lib/result.ts';
import { TOP_PICKS_PAGE_SIZE, topPicksPage } from './recommendation-pages.ts';
import type { LoadedSource } from './recommended-titles.ts';

/** The movie `id`. */
function movie(id: number): TitleSummary {
	return {
		kind: 'movie',
		id: tmdbId(id),
		name: `Title ${String(id)}`,
		releaseDate: date('2020-01-01'),
		rating: undefined,
		genreIds: []
	};
}

const context = { fetch, signal: new AbortController().signal };

describe('topPicksPage', () => {
	it('gives the picks forty at a time, the next pages without loading again', async () => {
		const source: LoadedSource = {
			name: 'Source',
			weight: 1,
			viewed: true,
			taste: 'taste',
			genreIds: [],
			recommendations: Array.from({ length: 50 }, (_, index) => movie(index + 1))
		};
		let loads = 0;
		const page = topPicksPage(
			() => {
				loads += 1;
				return Promise.resolve(success([source]));
			},
			new Set(),
			'movie'
		);
		const first = await page(context);
		expect(TOP_PICKS_PAGE_SIZE).toBe(40);
		if (!first.ok) throw new Error('the first page failed');
		expect(first.value.items.map((item) => item.id)).toEqual(
			Array.from({ length: 40 }, (_, index) => index + 1)
		);
		const second = await first.value.next?.load(context);
		if (second?.ok !== true) throw new Error('the second page failed');
		expect(second.value.items.map((item) => item.id)).toEqual([
			41, 42, 43, 44, 45, 46, 47, 48, 49, 50
		]);
		expect(second.value.next).toBeUndefined();
		expect(loads).toBe(1);
	});
});
