/**
 * Loads the home page's recommendation lists: each source's details through the catalog (which
 * shares identical requests and caches them, so the lists share the work), then the list from
 * their recommendations. A source the catalog hides (not found, or filtered out) is skipped; any
 * other failure fails the list, so trying again loads it whole, as the library's lists do.
 * @module
 */

import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleKey } from '#lib/catalog/ids.ts';
import type { Page } from '#lib/catalog/list-cursor.ts';
import type { TitleDetails } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { failure, success } from '#lib/result.ts';
import type { RecommendationSource } from './recommendation-sources.ts';
import { becauseYouWatched, topPicks, type LoadedSource } from './recommended-titles.ts';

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

/** Loads "Top picks for you" from `sources`, without the `excluded` keys. */
export function topPicksPage(
	catalog: RecommendationCatalog,
	sources: readonly RecommendationSource[],
	excluded: ReadonlySet<string>
): RecommendationPage {
	return async (context) => {
		const results = await Promise.all(
			sources.map(async (source) => {
				const details = await sourceDetails(catalog, source.title, context);
				if (!details.ok) return details;
				if (details.value === undefined) return success(undefined);
				const loaded: LoadedSource = {
					weight: source.weight,
					genreIds: details.value.genres.map((genre) => genre.id),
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
		return success({ items: topPicks(loaded, excluded) });
	};
}

/**
 * Loads "Because you watched" `source`, without the `excluded` keys; `named` receives the
 * source's name once its details have loaded.
 */
export function becausePage(
	catalog: RecommendationCatalog,
	source: TitleKey,
	excluded: ReadonlySet<string>,
	named: (name: string) => void
): RecommendationPage {
	return async (context) => {
		const details = await sourceDetails(catalog, source, context);
		if (!details.ok) return details;
		if (details.value === undefined) return success({ items: [] });
		named(details.value.name);
		return success({ items: becauseYouWatched(details.value.recommendations, excluded) });
	};
}
