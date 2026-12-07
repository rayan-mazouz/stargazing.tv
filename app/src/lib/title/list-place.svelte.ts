/**
 * Keeps the user's place on a page of paged lists (AGENTS.md, SvelteKit: navigation keeps the
 * user's place): leaving the page keeps its lists, with every page they loaded and each row's
 * sideways position, and going back to that history entry shows them again, scrolled where the
 * user was. SvelteKit's `snapshot` holds, in the history entry, the id the lists are kept under
 * (lists can't be serialized) and the page's scroll position: it gives them back after SvelteKit
 * has restored the scroll position over the page's first page alone, so the page scrolls again
 * once the lists are back.
 * @module
 */

import { tick } from 'svelte';
import * as v from 'valibot';
import { snapshot } from '$app/navigation';
import type { ContentFilters } from '#lib/catalog/content-rules.ts';
import type { ListItem } from '#lib/catalog/list-cursor.ts';
import type { KeptPlaces } from './kept-places.ts';
import type { PagedList } from './paged-list.svelte.ts';

/** A page's paged lists, by a name of the page's choosing. */
export type PageLists<Item extends ListItem> = ReadonlyMap<string, PagedList<Item>>;

/** What a history entry holds: read back from session storage, so validated. */
const placeSchema = v.object({
	id: v.string(),
	scrollX: v.pipe(v.number(), v.finite()),
	scrollY: v.pipe(v.number(), v.finite())
});

/** What a page tells its {@link ListPlace}. */
export interface ListPlaceOptions<Item extends ListItem> {
	/** The page's snapshot id: one per page. */
	readonly id: string;
	/** The page's kept lists, which outlive the page (a `<script module>` value). */
	readonly kept: KeptPlaces<PageLists<Item>>;
	/** The page's data: restored lists belong to the data they were restored with. */
	readonly owner: () => unknown;
	/** The lists the page shows now. */
	readonly lists: () => PageLists<Item>;
	/** The content filters in effect, which kept lists must have been made under. */
	readonly filters: () => ContentFilters;
}

/** The place of one page of paged lists. Create it while the page's component initializes. */
export class ListPlace<Item extends ListItem> {
	#restored: { readonly owner: unknown; readonly lists: PageLists<Item> } | undefined =
		$state.raw();
	readonly #owner: () => unknown;

	constructor(options: ListPlaceOptions<Item>) {
		this.#owner = options.owner;
		snapshot<unknown>({
			id: options.id,
			capture: () => ({
				id: options.kept.keep(options.lists(), options.filters()),
				scrollX,
				scrollY
			}),
			restore: (value) => {
				const place = v.safeParse(placeSchema, value);
				if (!place.success) return;
				const lists = options.kept.find(place.output.id, options.filters());
				if (lists === undefined) return;
				this.#restored = { owner: options.owner(), lists };
				const { scrollX: x, scrollY: y } = place.output;
				void tick().then(() => {
					scrollTo(x, y);
				});
			}
		});
	}

	/** The list `name` going back restored for the page's current data, if any. */
	restored(name: string): PagedList<Item> | undefined {
		const restored = this.#restored;
		return restored !== undefined && restored.owner === this.#owner()
			? restored.lists.get(name)
			: undefined;
	}
}
