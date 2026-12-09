/**
 * Loads the watch item of a movie or episode from the catalog: the movie, or the series, the
 * season, and the next season when the episode is its season's last (to name the next episode).
 * The one loader of what the player needs: used by the player's pages, by the player when it
 * moves to the next episode in picture-in-picture while another page shows, and when a
 * watch-together room switches it to the room's movie or episode.
 * @module
 */

import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { TitleAudience } from '#lib/catalog/content-rules.ts';
import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { EpisodeNumber, SeasonNumber, TmdbId } from '#lib/catalog/ids.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { failure, success } from '#lib/result.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { episodeWatchItem, movieWatchItem, seasonAfter, type WatchItem } from './watch-item.ts';

/** The catalog calls an episode's loader makes. */
export type EpisodeCatalog = Pick<CatalogClient, 'series' | 'season'>;

/** The catalog calls the loader makes. */
export type WatchItemCatalog = Pick<CatalogClient, 'movie' | 'series' | 'season'>;

/**
 * The watch item of `media`; `notFound` when it hasn't aired or is hidden by the user's filters,
 * unless it loads for a room (`audience`).
 */
export async function loadWatchItem(
	catalog: WatchItemCatalog,
	media: StreamMedia,
	context: CatalogContext,
	audience: TitleAudience = 'browsing'
): Promise<CatalogResult<WatchItem>> {
	if (media.kind === 'episode') {
		return loadEpisodeWatchItem(
			catalog,
			media.seriesId,
			media.season,
			media.episode,
			context,
			audience
		);
	}
	const movie = await catalog.movie(media.id, context, audience);
	return movie.ok ? success(movieWatchItem(movie.value)) : movie;
}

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
