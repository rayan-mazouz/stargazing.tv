/**
 * Tests of merged lists: items in rank order across lists, ties, a list's next page loaded only
 * once its items are taken, lists ending, failures, a cursor loading the same page again, an item
 * two lists share given once, and lists interleaved by position.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { failure, success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import type { PageSource, SourcePage } from './list-cursor.ts';
import type { Page, PageLoader } from './list-cursor.ts';
import {
	mergedFirstPage,
	mergedFirstPageOf,
	positionRanked,
	ranked,
	type Ranked
} from './merged-list.ts';

interface Item {
	readonly kind: 'movie' | 'tv';
	readonly id: number;
}

const context = { fetch, signal: new AbortController().signal };

function movie(id: number, rank: number): Ranked<Item> {
	return ranked({ kind: 'movie', id }, rank);
}

function series(id: number, rank: number): Ranked<Item> {
	return ranked({ kind: 'tv', id }, rank);
}

/** The items of `entries`, as a merged page lists them. */
function items(...entries: Ranked<Item>[]): Item[] {
	return entries.map((entry) => entry.item);
}

/**
 * A source serving `pages` (page 1 first), failing the pages in `failing` while it holds them,
 * and the pages it was asked for.
 */
function source(pages: readonly (readonly Ranked<Item>[])[]): {
	source: PageSource<Ranked<Item>>;
	asked: number[];
	failing: Set<number>;
} {
	const asked: number[] = [];
	const failing = new Set<number>();
	return {
		asked,
		failing,
		source: (page) => {
			asked.push(page);
			const result: CatalogResult<SourcePage<Ranked<Item>>> = failing.has(page)
				? failure({ kind: 'network' })
				: success({ items: pages[page - 1] ?? [], totalPages: pages.length });
			return Promise.resolve(result);
		}
	};
}

describe('mergedFirstPage', () => {
	it('takes the highest rank first, and stops where a list must load its next page', async () => {
		const movies = source([[movie(1, 9), movie(2, 7)], [movie(3, 4)]]);
		const tv = source([[series(10, 8), series(11, 5), series(12, 3)]]);
		const first = await mergedFirstPage([movies.source, tv.source], context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual(items(movie(1, 9), series(10, 8), movie(2, 7)));
		const second = await first.value.next?.load(context);
		if (second?.ok !== true) throw new Error('expected a page');
		expect(second.value.items).toEqual(items(series(11, 5), movie(3, 4), series(12, 3)));
		expect(second.value.next).toBeUndefined();
		expect(movies.asked).toEqual([1, 2]);
		expect(tv.asked).toEqual([1]);
	});

	it('takes the earlier list first on a tie', async () => {
		const movies = source([[movie(1, 5), movie(2, 2)]]);
		const tv = source([[series(1, 5), series(2, 2)]]);
		const first = await mergedFirstPage([movies.source, tv.source], context);
		expect(first.ok ? first.value.items : undefined).toEqual(
			items(movie(1, 5), series(1, 5), movie(2, 2), series(2, 2))
		);
	});

	it('goes on with the other list once one has ended', async () => {
		const movies = source([[movie(1, 3)]]);
		const tv = source([[series(1, 9), series(2, 6)], [series(3, 2)]]);
		const first = await mergedFirstPage([movies.source, tv.source], context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual(items(series(1, 9), series(2, 6)));
		const second = await first.value.next?.load(context);
		expect(second?.ok === true ? second.value.items : undefined).toEqual(
			items(movie(1, 3), series(3, 2))
		);
	});

	it('lists one list alone, and nothing without any', async () => {
		const tv = source([[series(1, 9), series(2, 6)]]);
		expect(await mergedFirstPage([tv.source], context)).toEqual(
			success({ items: items(series(1, 9), series(2, 6)), next: undefined })
		);
		expect(await mergedFirstPage([], context)).toEqual(success({ items: [], next: undefined }));
	});

	it('fails with a list that fails, and its cursor loads the same page once it is back', async () => {
		const movies = source([[movie(1, 9)], [movie(2, 1)]]);
		const tv = source([[series(1, 5)]]);
		const first = await mergedFirstPage([movies.source, tv.source], context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual(items(movie(1, 9)));
		movies.failing.add(2);
		expect(await first.value.next?.load(context)).toEqual(failure({ kind: 'network' }));
		movies.failing.clear();
		const second = await first.value.next?.load(context);
		expect(second?.ok === true ? second.value.items : undefined).toEqual(
			items(series(1, 5), movie(2, 1))
		);
	});
});

describe('a merged list of lists sharing items', () => {
	it('gives an item once, where the first list to reach it ranks it', async () => {
		const first = source([[movie(1, 9), movie(2, 6)], [movie(3, 2)]]);
		const second = source([[movie(2, 8), movie(4, 5), movie(3, 4)]]);
		const page = await mergedFirstPage([first.source, second.source], context);
		if (!page.ok) throw new Error('expected a page');
		// The first list's movie 2 is passed over; its next page must load before movie 4 is known.
		expect(page.value.items).toEqual([
			{ kind: 'movie', id: 1 },
			{ kind: 'movie', id: 2 }
		]);
		const next = await page.value.next?.load(context);
		// Movie 3 came from the second list first: the first list's copy is passed over.
		expect(next?.ok === true ? next.value.items : undefined).toEqual([
			{ kind: 'movie', id: 4 },
			{ kind: 'movie', id: 3 }
		]);
	});
});

/** A list of the pages `pages`, as a loader of its first page with cursors to the next ones. */
function pagedList(pages: readonly (readonly Item[])[], page = 0): PageLoader<Item> {
	return () => {
		const result: Page<Item> = {
			items: pages[page] ?? [],
			next: page + 1 < pages.length ? { load: pagedList(pages, page + 1) } : undefined
		};
		return Promise.resolve(success(result));
	};
}

describe('positionRanked', () => {
	it('interleaves lists one item each in turn, across their pages', async () => {
		const names = pagedList([
			[{ kind: 'movie', id: 1 }],
			[
				{ kind: 'movie', id: 2 },
				{ kind: 'movie', id: 3 }
			]
		]);
		const topic = pagedList([
			[
				{ kind: 'tv', id: 10 },
				{ kind: 'tv', id: 11 },
				{ kind: 'tv', id: 12 }
			]
		]);
		const first = await mergedFirstPageOf(
			[positionRanked(names, 0, 2), positionRanked(topic, 1, 2)],
			context
		);
		if (!first.ok) throw new Error('expected a page');
		// The names list must load its second page before its second item is known.
		expect(first.value.items).toEqual([{ kind: 'movie', id: 1 }]);
		const second = await first.value.next?.load(context);
		if (second?.ok !== true) throw new Error('expected a page');
		expect(second.value.items).toEqual([
			{ kind: 'tv', id: 10 },
			{ kind: 'movie', id: 2 },
			{ kind: 'tv', id: 11 },
			{ kind: 'movie', id: 3 },
			{ kind: 'tv', id: 12 }
		]);
		expect(second.value.next).toBeUndefined();
	});

	it('goes on with the longer list once the other ends', async () => {
		const names = pagedList([[{ kind: 'movie', id: 1 }]]);
		const topic = pagedList([
			[
				{ kind: 'tv', id: 10 },
				{ kind: 'tv', id: 11 },
				{ kind: 'tv', id: 12 }
			]
		]);
		const page = await mergedFirstPageOf(
			[positionRanked(names, 0, 2), positionRanked(topic, 1, 2)],
			context
		);
		expect(page.ok ? page.value.items : undefined).toEqual([
			{ kind: 'movie', id: 1 },
			{ kind: 'tv', id: 10 },
			{ kind: 'tv', id: 11 },
			{ kind: 'tv', id: 12 }
		]);
	});
});
