/**
 * Loads the home page's recommendation lists: every source's details through the catalog (which
 * shares identical requests and caches them, so the lists share the work), then the list from
 * their recommendations. A source the catalog hides (not found, or filtered out) is skipped; any
 * other failure fails the list, so trying again loads it whole, as the library's lists do.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleKey, TitleKind } from '#lib/catalog/ids.ts';
import type { Page } from '#lib/catalog/list-cursor.ts';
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

/**
 * The `sources` loaded, in their order, without those the catalog hides; any other failure fails
 * them all.
 */
async function loadedSources(
	catalog: RecommendationCatalog,
	sources: readonly RecommendationSource[],
	context: CatalogContext
): Promise<CatalogResult<readonly LoadedSource[]>> {
	const results = await Promise.all(
		sources.map(async (source) => {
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
		})
	);
	const loaded: LoadedSource[] = [];
	for (const result of results) {
		if (!result.ok) return failure(result.error);
		if (result.value !== undefined) loaded.push(result.value);
	}
	return success(loaded);
}

/** Loads the top picks of `kind` from `sources`, without the `excluded` keys. */
export function topPicksPage(
	catalog: RecommendationCatalog,
	sources: readonly RecommendationSource[],
	excluded: ReadonlySet<string>,
	kind: TitleKind
): RecommendationPage {
	return async (context) => {
		const loaded = await loadedSources(catalog, sources, context);
		if (!loaded.ok) return loaded;
		return success({ items: topPicks(loaded.value, excluded, kind) });
	};
}

/**
 * Loads the "Because you watched" list at `index` (from 0) among those `sources` give (see
 * `becauseSources`), without the `excluded` keys: empty when there are fewer; `named` receives
 * its source's name.
 */
export function becausePage(
	catalog: RecommendationCatalog,
	sources: readonly RecommendationSource[],
	index: number,
	excluded: ReadonlySet<string>,
	named: (name: string) => void
): RecommendationPage {
	return async (context) => {
		const loaded = await loadedSources(catalog, sources, context);
		if (!loaded.ok) return loaded;
		const source = becauseSources(loaded.value, excluded)[index];
		if (source === undefined) return success({ items: [] });
		named(source.name);
		return success({ items: becauseYouWatched(source.recommendations, excluded) });
	};
}
