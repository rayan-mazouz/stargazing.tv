/**
 * One list merged from several lists sorted the same way, behind one opaque cursor: the All
 * page's movies and series, each from its own TMDB list. Every item carries its rank, the value
 * its list is sorted by (highest first), and the merged list takes the highest-ranked item of the
 * lists next, a list earlier in the order first on a tie. The next item of a list whose loaded
 * items have all been taken is unknown until its next page loads, so a merged page stops there, and
 * its cursor loads that page first. The lists hold titles of different kinds, so they never share
 * an item and the merged list's keys stay unique.
 * @module
 */

import { success } from '#lib/result.ts';
import type { CatalogResult } from './catalog-error.ts';
import {
	firstPage,
	type ListCursor,
	type ListItem,
	type Page,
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

/** Loads one page of a merged list's source list. */
type PageLoader<Item extends ListItem> = (
	context: CatalogContext
) => Promise<CatalogResult<Page<Ranked<Item>>>>;

/** One of the merged lists: its items loaded but not taken yet, and how to load its next page. */
interface Lane<Item extends ListItem> {
	readonly loaded: readonly Ranked<Item>[];
	/** `undefined` once the list has ended. */
	readonly next: PageLoader<Item> | undefined;
}

/** A position in a merged list. */
class MergedCursor<Item extends ListItem> implements ListCursor<Item> {
	readonly #lanes: readonly Lane<Item>[];

	constructor(lanes: readonly Lane<Item>[]) {
		this.#lanes = lanes;
	}

	load(context: CatalogContext): Promise<CatalogResult<Page<Item>>> {
		return loadMerged(this.#lanes, context);
	}
}

/** Loads the first page of the list merged from the lists `sources` give, in their order. */
export function mergedFirstPage<Item extends ListItem>(
	sources: readonly PageSource<Ranked<Item>>[],
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	return loadMerged(
		sources.map((source) => ({
			loaded: [],
			next: (pageContext: CatalogContext) => firstPage(source, pageContext)
		})),
		context
	);
}

async function loadMerged<Item extends ListItem>(
	lanes: readonly Lane<Item>[],
	context: CatalogContext
): Promise<CatalogResult<Page<Item>>> {
	const results = await Promise.all(lanes.map((lane) => refill(lane, context)));
	const refilled: Lane<Item>[] = [];
	for (const result of results) {
		if (!result.ok) return result;
		refilled.push(result.value);
	}
	const { items, rest } = takeInOrder(refilled);
	const more = rest.some((lane) => lane.loaded.length > 0 || lane.next !== undefined);
	return success({ items, next: more ? new MergedCursor(rest) : undefined });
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
 * the items taken, and the lanes left.
 */
function takeInOrder<Item extends ListItem>(
	lanes: readonly Lane<Item>[]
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
		items.push(best.head.item);
		taken[best.lane] = (taken[best.lane] ?? 0) + 1;
	}
	return {
		items,
		rest: lanes.map((lane, index) => ({ ...lane, loaded: lane.loaded.slice(taken[index] ?? 0) }))
	};
}
