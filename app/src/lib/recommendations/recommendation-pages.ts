/**
 * Loads the home page's recommendation lists: every source's details through the catalog, once for
 * all the lists of one basis (`SharedSources`, in `recommendation-lists`), then each list from
 * their recommendations. A source the catalog hides (not found, or filtered out) is skipped; any
 * other failure fails the lists, so trying again loads them whole, as the library's lists do.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleKey, TitleKind } from '#lib/catalog/ids.ts';
import type { ListCursor, Page } from '#lib/catalog/list-cursor.ts';
import type { TitleDetails } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { failure, success } from '#lib/result.ts';
import type { RecommendationSource } from './recommendation-sources.ts';
import {
	becauseSources,
	becauseYouWatched,
	tasteOf,
	topPicks,
	type LoadedSource
} from './recommended-titles.ts';

/** The catalog calls the recommendation lists make. */
export type RecommendationCatalog = Pick<CatalogClient, 'movie' | 'series'>;

/** Loads a recommendation list's one page. */
export type RecommendationPage = (
	context: CatalogContext
) => Promise<CatalogResult<Page<TitleSummary>>>;

/** `title`'s details, or `undefined` when the catalog hides it. */
async function sourceDetails(
	catalog: RecommendationCatalog,
	title: TitleKey,
	context: CatalogContext
): Promise<CatalogResult<TitleDetails | undefined>> {
	const details =
		title.kind === 'movie'
			? await catalog.movie(title.id, context)
			: await catalog.series(title.id, context);
	if (details.ok) return success(details.value);
	return details.error.kind === 'notFound' ? success(undefined) : failure(details.error);
}

/** Loads the sources of one basis, shared by its lists. */
export type SourcesLoad = (
	context: CatalogContext
) => Promise<CatalogResult<readonly LoadedSource[]>>;

/**
 * How many sources' details load at once: the rest wait their turn, so 50 sources never burst
 * past TMDB's rate limit alongside the home page's other rows.
 */
const SOURCE_REQUESTS_AT_ONCE = 8;

/** `task` of each of `items`, at most {@link SOURCE_REQUESTS_AT_ONCE} at once, in their order. */
async function inTurns<Item, Value>(
	items: readonly Item[],
	task: (item: Item) => Promise<Value>
): Promise<readonly Value[]> {
	const values: Value[] = [];
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < items.length) {
			const index = next;
			next += 1;
			const item = items[index];
			if (item !== undefined) values[index] = await task(item);
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(SOURCE_REQUESTS_AT_ONCE, items.length) }, worker)
	);
	return values;
}

/**
 * The `sources` loaded, in their order, without those the catalog hides; any other failure fails
 * them all.
 */
export async function loadedSources(
	catalog: RecommendationCatalog,
	sources: readonly RecommendationSource[],
	context: CatalogContext
): Promise<CatalogResult<readonly LoadedSource[]>> {
	const results = await inTurns(sources, async (source) => {
		const details = await sourceDetails(catalog, source.title, context);
		if (!details.ok) return details;
		if (details.value === undefined) return success(undefined);
		const genreIds = details.value.genres.map((genre) => genre.id);
		const loaded: LoadedSource = {
			name: details.value.name,
			weight: source.weight,
			viewed: source.viewed,
			taste: tasteOf({
				kind: details.value.kind,
				isAnime: details.value.isAnime,
				originalLanguage: details.value.originalLanguage,
				genreIds
			}),
			genreIds,
			recommendations: details.value.recommendations
		};
		return success(loaded);
	});
	const loaded: LoadedSource[] = [];
	for (const result of results) {
		if (!result.ok) return failure(result.error);
		if (result.value !== undefined) loaded.push(result.value);
	}
	return success(loaded);
}

/**
 * How many top picks a page holds: a row shows them a page at a time, as the user reaches its
 * end, so a long list never draws all its cards at once.
 */
export const TOP_PICKS_PAGE_SIZE = 40;

/** A page of `items` already ranked, from `start`, with the cursor to the next. */
function pageAt(items: readonly TitleSummary[], start: number): Page<TitleSummary> {
	const end = start + TOP_PICKS_PAGE_SIZE;
	const next: ListCursor<TitleSummary> | undefined =
		end < items.length ? { load: () => Promise.resolve(success(pageAt(items, end))) } : undefined;
	return { items: items.slice(start, end), next };
}

/**
 * Loads the top picks of `kind` from the sources `load` gives, without the `excluded` keys: their
 * first page, then the next ones from the same ranking, with no request.
 */
export function topPicksPage(
	load: SourcesLoad,
	excluded: ReadonlySet<string>,
	kind: TitleKind
): RecommendationPage {
	return async (context) => {
		const loaded = await load(context);
		if (!loaded.ok) return loaded;
		return success(pageAt(topPicks(loaded.value, excluded, kind), 0));
	};
}

/**
 * Loads the "Because you watched" list at `index` (from 0) among those the sources `load` gives
 * make (see `becauseSources`), without the `excluded` keys: empty when there are fewer; `named`
 * receives its source's name. Every list of a basis reads the same loaded sources, so no two
 * follow the same title.
 */
export function becausePage(
	load: SourcesLoad,
	index: number,
	excluded: ReadonlySet<string>,
	named: (name: string) => void
): RecommendationPage {
	return async (context) => {
		const loaded = await load(context);
		if (!loaded.ok) return loaded;
		const source = becauseSources(loaded.value, excluded)[index];
		if (source === undefined) return success({ items: [] });
		named(source.name);
		return success({ items: becauseYouWatched(source.recommendations, excluded) });
	};
}
