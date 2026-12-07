/**
 * What pages kept of the places the user left, so going back shows each one as it was: a bounded
 * store of values (a page's paged lists) by a random id, which the page's history entry holds
 * (see `list-place`). Each value is kept with the content filters it was made under, and isn't
 * given back once they changed: a list made while adult titles were shown never comes back after
 * they are hidden.
 * @module
 */

import type { ContentFilters } from '#lib/catalog/content-rules.ts';

/** How many places a page keeps: the oldest is dropped beyond. */
export const MAXIMUM_KEPT_PLACES = 20;

interface Kept<Place> {
	readonly place: Place;
	readonly filters: ContentFilters;
}

function sameFilters(first: ContentFilters, second: ContentFilters): boolean {
	return (
		first.showAdult === second.showAdult &&
		first.showSoftcore === second.showSoftcore &&
		first.showSpecials === second.showSpecials
	);
}

/** The places of one page, by id. */
export class KeptPlaces<Place> {
	readonly #places = new Map<string, Kept<Place>>();

	/** Keeps `place`, made under `filters`, and returns its id. */
	keep(place: Place, filters: ContentFilters): string {
		const id = crypto.randomUUID();
		this.#places.set(id, { place, filters });
		for (const oldest of this.#places.keys()) {
			if (this.#places.size <= MAXIMUM_KEPT_PLACES) break;
			this.#places.delete(oldest);
		}
		return id;
	}

	/** The place kept as `id`, unless it was dropped or made under other filters than `filters`. */
	find(id: string, filters: ContentFilters): Place | undefined {
		const kept = this.#places.get(id);
		return kept !== undefined && sameFilters(kept.filters, filters) ? kept.place : undefined;
	}
}
