/**
 * Loads an episode's watch item from the catalog: the series, the season, and the next season
 * when the episode is its season's last (to name the next episode). Used by the episode's
 * player's page, and by the player when it moves to the next episode in picture-in-picture while
 * another page shows.
 * @module
 */

import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleAudience } from '#lib/catalog/content-rules.ts';
import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { EpisodeNumber, SeasonNumber, TmdbId } from '#lib/catalog/ids.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { failure, success } from '#lib/result.ts';
import { episodeWatchItem, seasonAfter, type WatchItem } from './watch-item.ts';

/** The catalog calls the loader makes. */
export type EpisodeCatalog = Pick<CatalogClient, 'series' | 'season'>;

/**
 * The watch item of episode `episode` of season `season` of the series `seriesId`; `notFound`
 * when any of them hasn't aired or is hidden by the user's filters, unless it loads for a room
 * (`audience`).
 */
export async function loadEpisodeWatchItem(
	catalog: EpisodeCatalog,
	seriesId: TmdbId,
	season: SeasonNumber,
	episode: EpisodeNumber,
	context: CatalogContext,
	audience: TitleAudience = 'browsing'
): Promise<CatalogResult<WatchItem>> {
	const [seriesResult, seasonResult] = await Promise.all([
		catalog.series(seriesId, context, audience),
		catalog.season(seriesId, season, context, audience)
	]);
	if (!seriesResult.ok) return seriesResult;
	if (!seasonResult.ok) return seasonResult;
	const series = seriesResult.value;
	const episodes = seasonResult.value;
	const last = episodes.episodes.at(-1)?.episodeNumber === episode;
	const followingNumber = last ? seasonAfter(series, episodes.seasonNumber) : undefined;
	// The next season only names the next episode: without it, the player offers none.
	const following =
		followingNumber === undefined
			? undefined
			: await catalog.season(seriesId, followingNumber, context, audience);
	const watch = episodeWatchItem(
		series,
		episodes,
		episode,
		following?.ok === true ? following.value : undefined
	);
	return watch === undefined ? failure({ kind: 'notFound' }) : success(watch);
}
