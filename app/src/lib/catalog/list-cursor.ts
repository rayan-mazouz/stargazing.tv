/**
 * Paged lists behind opaque cursors. TMDB's lists are numbered pages; the catalog hides the
 * numbers: a list's first call returns a {@link Page} whose `next` cursor loads the page after.
 * The rules drop items TMDB returns (unaired, adult), so a page can come back empty: then the
 * next TMDB page is loaded in its place, up to {@link MAXIMUM_EXTRA_PAGE_LOADS} times. An item a
 * later page repeats (TMDB's rankings shift between requests) is dropped, so every key in a
 * list is unique.
 * @module
 */

import { success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import type { CatalogContext } from './tmdb-endpoint.ts';

/** How many more TMDB pages one call loads when the rules empty the pages it loaded. */
export const MAXIMUM_EXTRA_PAGE_LOADS = 3;

/** The last page TMDB serves of any list: it refuses pages past 500. */
export const LAST_TMDB_PAGE = 500;

/** One page of a list. */
export interface Page<Item extends ListItem> {
	/** The page's items, in TMDB's order, each once in the whole list. */
	readonly items: readonly Item[];
	/** The cursor to the next page, or `undefined` at the end of the list. */
	readonly next?: ListCursor<Item> | undefined;
}

/** What identifies an item in a list: its kind and id. */
export interface ListItem {
	readonly kind: string;
	readonly id: number;
}

/** One TMDB page of a list, its items already through the rules. */
export interface SourcePage<Item> {
	readonly items: readonly Item[];
	/** How many pages TMDB has for the list. */
	readonly totalPages: number;
}

/** Loads TMDB page `page` (from 1) of a list. */
export type PageSource<Item> = (
	page: number,
	context: CatalogContext
) => Promise<CatalogResult<SourcePage<Item>>>;

/** Loads one page of a list: its first, or the one a cursor points to. */
export type PageLoader<Item extends ListItem> = (
	context: CatalogContext
) => Promise<CatalogResult<Page<Item>>>;

/** An opaque position in a list: where its next page starts. */
export interface ListCursor<Item extends ListItem> {
	/** Loads the page this cursor points to. Loading the same cursor again loads the same page. */
	load(context: CatalogContext): Promise<CatalogResult<Page<Item>>>;
}

/** A position in a list of TMDB pages: the page its next page starts at, and the items seen. */
class TmdbPageCursor<Item extends ListItem> implements ListCursor<Item> {
	readonly #source: PageSource<Item>;
	readonly #page: number;
	readonly #seen: ReadonlySet<string>;

	constructor(source: PageSource<Item>, page: number, seen: ReadonlySet<string>) {
		this.#source = source;
		this.#page = page;
		this.#seen = seen;
	}

	load(context: CatalogContext): Promise<CatalogResult<Page<Item>>> {
		return loadPage(this.#source, this.#page, this.#seen, context);
	}
}

/** Loads the first page of the list `source` gives. */
export function firstPage<Item extends ListItem>(
	source: PageSource<Item>,
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	return loadPage(source, 1, new Set(), context);
}

function itemKey(item: ListItem): string {
	return `${item.kind}:${String(item.id)}`;
}

async function loadPage<Item extends ListItem>(
	source: PageSource<Item>,
	firstTmdbPage: number,
	previouslySeen: ReadonlySet<string>,
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	const seen = new Set(previouslySeen);
	let page = firstTmdbPage;
	for (let extraLoads = 0; ; extraLoads += 1) {
		const result = await source(page, context);
		if (!result.ok) return result;
		const items = result.value.items.filter((item) => {
			const key = itemKey(item);
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		const hasMore = page < Math.min(result.value.totalPages, LAST_TMDB_PAGE);
		if (items.length > 0 || !hasMore || extraLoads === MAXIMUM_EXTRA_PAGE_LOADS) {
			return success({
				items,
				next: hasMore ? new TmdbPageCursor(source, page + 1, seen) : undefined
			});
		}
		page += 1;
	}
}
