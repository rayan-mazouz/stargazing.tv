/**
 * Tests of paged lists: cursors, extra loads when the rules empty a page (bounded), duplicates
 * across pages, the end of a list and TMDB's last page.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { failure, success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import {
	firstPage,
	LAST_TMDB_PAGE,
	MAXIMUM_EXTRA_PAGE_LOADS,
	type PageSource,
	type SourcePage
} from './list-cursor.ts';

interface Item {
	readonly kind: 'movie';
	readonly id: number;
}

const context = { fetch, signal: new AbortController().signal };

function items(...ids: number[]): Item[] {
	return ids.map((id) => ({ kind: 'movie', id }));
}

/** A source serving `pages` (page 1 first), and the pages it was asked for. */
function source(
	pages: readonly (readonly Item[])[],
	totalPages = pages.length
): { source: PageSource<Item>; asked: number[] } {
	const asked: number[] = [];
	return {
		asked,
		source: (page) => {
			asked.push(page);
			const result: CatalogResult<SourcePage<Item>> = success({
				items: pages[page - 1] ?? [],
				totalPages
			});
			return Promise.resolve(result);
		}
	};
}

describe('firstPage and ListCursor', () => {
	it('loads a list page by page until its end', async () => {
		const { source: pages, asked } = source([items(1, 2), items(3)]);
		const first = await firstPage(pages, context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual(items(1, 2));
		const second = await first.value.next?.load(context);
		expect(second).toEqual({ ok: true, value: { items: items(3), next: undefined } });
		expect(asked).toEqual([1, 2]);
	});

	it('loads the next pages in place of pages the rules emptied', async () => {
		const { source: pages, asked } = source([[], [], items(7), items(8)]);
		const first = await firstPage(pages, context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual(items(7));
		expect(asked).toEqual([1, 2, 3]);
		const second = await first.value.next?.load(context);
		expect(second?.ok === true ? second.value.items : undefined).toEqual(items(8));
	});

	it(`loads at most ${String(MAXIMUM_EXTRA_PAGE_LOADS)} extra pages, then returns an empty page with a cursor`, async () => {
		const { source: pages, asked } = source([[], [], [], [], [], items(6)]);
		const first = await firstPage(pages, context);
		if (!first.ok) throw new Error('expected a page');
		expect(first.value.items).toEqual([]);
		expect(asked).toEqual([1, 2, 3, 4]);
		const next = await first.value.next?.load(context);
		expect(next?.ok === true ? next.value.items : undefined).toEqual(items(6));
		expect(asked).toEqual([1, 2, 3, 4, 5, 6]);
	});

	it('drops items an earlier page of the list already had', async () => {
		const { source: pages } = source([items(1, 2), items(2, 3)]);
		const first = await firstPage(pages, context);
		if (!first.ok) throw new Error('expected a page');
		const second = await first.value.next?.load(context);
		expect(second?.ok === true ? second.value.items : undefined).toEqual(items(3));
	});

	it('loads the same page again from the same cursor', async () => {
		const { source: pages } = source([items(1), items(2)]);
		const first = await firstPage(pages, context);
		if (!first.ok) throw new Error('expected a page');
		const once = await first.value.next?.load(context);
		const twice = await first.value.next?.load(context);
		expect(once?.ok === true ? once.value.items : undefined).toEqual(items(2));
		expect(twice?.ok === true ? twice.value.items : undefined).toEqual(items(2));
	});

	it(`ends at TMDB's page ${String(LAST_TMDB_PAGE)}, whatever the total`, async () => {
		const pages: PageSource<Item> = (page) =>
			Promise.resolve(success({ items: items(page), totalPages: 1000 }));
		const asked: number[] = [];
		const counting: PageSource<Item> = (page, pageContext) => {
			asked.push(page);
			return pages(page, pageContext);
		};
		let result = await firstPage(counting, context);
		for (let page = 1; page < LAST_TMDB_PAGE; page += 1) {
			if (!result.ok || result.value.next === undefined) throw new Error('expected more');
			result = await result.value.next.load(context);
		}
		expect(result.ok && result.value.next).toBeUndefined();
		expect(asked.at(-1)).toBe(LAST_TMDB_PAGE);
	});

	it('returns the error of a page that fails', async () => {
		const failing: PageSource<Item> = () => Promise.resolve(failure({ kind: 'timeout' }));
		expect(await firstPage(failing, context)).toEqual({ ok: false, error: { kind: 'timeout' } });
	});
});
