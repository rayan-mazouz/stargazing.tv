/**
 * A list that loads page by page as the user reaches its end (AGENTS.md, Data): the items so
 * far, whether the next page is loading or failed, and the action that loads it. The page's
 * `load` function gives it its first page, or, for a row below the fold, it loads the first page
 * itself once the row comes near the screen. Its requests stop when its component goes away.
 * @module
 */

import { canRetry, type CatalogError, type CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { ListCursor, ListItem, Page } from '#lib/catalog/list-cursor.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';

/** Where a paged list stands. */
export type PagedListStatus =
	| { readonly kind: 'idle' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'failed'; readonly error: CatalogError; readonly canRetry: boolean }
	| { readonly kind: 'complete' };

/** Loads one page of a list. */
type PageLoader<Item extends ListItem> = (
	context: CatalogContext
) => Promise<CatalogResult<Page<Item>>>;

/** A list of `Item`s, loaded page by page. */
export class PagedList<Item extends ListItem> {
	items: readonly Item[] = $state.raw([]);
	status: PagedListStatus = $state.raw({ kind: 'idle' });

	#next: PageLoader<Item> | undefined;
	readonly #controller = new AbortController();

	/**
	 * @param first The list's first page, or how to load it when the list is first shown.
	 */
	constructor(first: Page<Item> | PageLoader<Item>) {
		if (typeof first === 'function') {
			this.#next = first;
			return;
		}
		this.#receive(first);
	}

	/** Whether nothing has been loaded yet. */
	get isEmpty(): boolean {
		return this.items.length === 0;
	}

	/** Loads the next page, unless one is loading, the list failed or is complete. */
	loadMore = async (): Promise<void> => {
		const next = this.#next;
		if (next === undefined || this.status.kind !== 'idle') return;
		this.status = { kind: 'loading' };
		const result = await next({ fetch, signal: this.#controller.signal });
		if (result.ok) {
			this.#receive(result.value);
			return;
		}
		if (result.error.kind === 'aborted') return;
		this.status = { kind: 'failed', error: result.error, canRetry: canRetry(result.error) };
	};

	/** Tries the failed page again. */
	retry = async (): Promise<void> => {
		if (this.status.kind !== 'failed') return;
		this.status = { kind: 'idle' };
		await this.loadMore();
	};

	/** Attaches to the list's element: its requests stop when the element goes away. */
	attach = (): (() => void) => () => {
		this.#controller.abort();
	};

	#receive(page: Page<Item>): void {
		this.items = [...this.items, ...page.items];
		const cursor: ListCursor<Item> | undefined = page.next;
		this.#next = cursor === undefined ? undefined : (context) => cursor.load(context);
		this.status = cursor === undefined ? { kind: 'complete' } : { kind: 'idle' };
	}
}
