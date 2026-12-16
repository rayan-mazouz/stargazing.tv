/**
 * One list merged from several lists sorted the same way, behind one opaque cursor: the All
 * page's movies and series, each from its own TMDB list. Every item carries its rank, the value
 * its list is sorted by (highest first), and the merged list takes the highest-ranked item of the
 * lists next, a list earlier in the order first on a tie. The next item of a list whose loaded
 * items have all been taken is unknown until its next page loads, so a merged page stops there, and
 * its cursor loads that page first. An item another list gave first is dropped, so every key in
 * the merged list is unique (the All page's lists hold different kinds and never share one; a
 * search's lists often do). Lists ranked by position ({@link positionRanked}) interleave: a search
 * takes its title matches and its topic's titles in turn.
 * @module
 */

import { success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import {
	firstPage,
	type ListCursor,
	type ListItem,
	type Page,
	type PageLoader,
	type PageSource
} from './list-cursor.ts';
import type { CatalogContext } from './tmdb-endpoint.ts';

/** An item of one of the merged lists, with the value its list is sorted by. */
export interface Ranked<Item extends ListItem> extends ListItem {
	readonly item: Item;
	/** Higher first, as the list is sorted. */
	readonly rank: number;
}

/** `item`, ranked `rank` in its list. */
export function ranked<Item extends ListItem>(item: Item, rank: number): Ranked<Item> {
	return { kind: item.kind, id: item.id, item, rank };
}

/** One of the merged lists: its items loaded but not taken yet, and how to load its next page. */
interface Lane<Item extends ListItem> {
	readonly loaded: readonly Ranked<Item>[];
	/** `undefined` once the list has ended. */
	readonly next: PageLoader<Ranked<Item>> | undefined;
}

/** A position in a merged list: its lanes, and the keys of the items it gave. */
class MergedCursor<Item extends ListItem> implements ListCursor<Item> {
	readonly #lanes: readonly Lane<Item>[];
	readonly #seen: ReadonlySet<string>;

	constructor(lanes: readonly Lane<Item>[], seen: ReadonlySet<string>) {
		this.#lanes = lanes;
		this.#seen = seen;
	}

	load(context: CatalogContext): Promise<CatalogResult<Page<Item>>> {
		return loadMerged(this.#lanes, this.#seen, context);
	}
}

/** Loads the first page of the list merged from the lists `sources` give, in their order. */
export function mergedFirstPage<Item extends ListItem>(
	sources: readonly PageSource<Ranked<Item>>[],
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	return mergedFirstPageOf(
		sources.map((source) => (pageContext: CatalogContext) => firstPage(source, pageContext)),
		context
	);
}

/** Loads the first page of the list merged from the lists whose first pages `loaders` load. */
export function mergedFirstPageOf<Item extends ListItem>(
	loaders: readonly PageLoader<Ranked<Item>>[],
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	return loadMerged(
		loaders.map((next) => ({ loaded: [], next })),
		new Set(),
		context
	);
}

/**
 * The list whose first page `first` loads, each item ranked by its position in it: `-(start +
 * position * step)`. Lists ranked with the same step and starts 0, 1, 2… interleave one item each
 * in turn, the list started at 0 first.
 */
export function positionRanked<Item extends ListItem>(
	first: PageLoader<Item>,
	start: number,
	step: number
): PageLoader<Ranked<Item>> {
	return async (context) => {
		const result = await first(context);
		if (!result.ok) return result;
		const { items, next } = result.value;
		const rankedItems = items.map((item, position) => ranked(item, -(start + position * step)));
		return success({
			items: rankedItems,
			next:
				next === undefined
					? undefined
					: {
							load: positionRanked(
								(pageContext) => next.load(pageContext),
								start + items.length * step,
								step
							)
						}
		});
	};
}

async function loadMerged<Item extends ListItem>(
	lanes: readonly Lane<Item>[],
	previouslySeen: ReadonlySet<string>,
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	const results = await Promise.all(lanes.map((lane) => refill(lane, context)));
	const refilled: Lane<Item>[] = [];
	for (const result of results) {
		if (!result.ok) return result;
		refilled.push(result.value);
	}
	const seen = new Set(previouslySeen);
	const { items, rest } = takeInOrder(refilled, seen);
	const more = rest.some((lane) => lane.loaded.length > 0 || lane.next !== undefined);
	return success({ items, next: more ? new MergedCursor(rest, seen) : undefined });
}

/** `lane` with its next page loaded, when all its loaded items have been taken. */
async function refill<Item extends ListItem>(
	lane: Lane<Item>,
	context: CatalogContext
): Promise<CatalogResult<Lane<Item>>> {
	if (lane.loaded.length > 0 || lane.next === undefined) return success(lane);
	const result = await lane.next(context);
	if (!result.ok) return result;
	const cursor = result.value.next;
	return success({
		loaded: result.value.items,
		next: cursor === undefined ? undefined : (pageContext) => cursor.load(pageContext)
	});
}

/**
 * Takes the lanes' items, highest rank first, until a lane that hasn't ended has none left:
 * the items taken, and the lanes left. An item whose key is in `seen` is passed over; each item
 * taken adds its key.
 */
function takeInOrder<Item extends ListItem>(
	lanes: readonly Lane<Item>[],
	seen: Set<string>
): { items: Item[]; rest: Lane<Item>[] } {
	const taken = lanes.map(() => 0);
	const items: Item[] = [];
	for (;;) {
		let best: { readonly lane: number; readonly head: Ranked<Item> } | undefined;
		let waiting = false;
		for (const [index, lane] of lanes.entries()) {
			const head = lane.loaded[taken[index] ?? 0];
			if (head === undefined) {
				waiting ||= lane.next !== undefined;
				continue;
			}
			if (best === undefined || head.rank > best.head.rank) best = { lane: index, head };
		}
		if (waiting || best === undefined) break;
		const key = `${best.head.kind}:${String(best.head.id)}`;
		if (!seen.has(key)) {
			seen.add(key);
			items.push(best.head.item);
		}
		taken[best.lane] = (taken[best.lane] ?? 0) + 1;
	}
	return {
		items,
		rest: lanes.map((lane, index) => ({ ...lane, loaded: lane.loaded.slice(taken[index] ?? 0) }))
	};
}
