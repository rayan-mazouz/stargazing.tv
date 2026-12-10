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

/**
 * Whom a movie or episode loads for: the user browsing on their own (every rule applies), their
 * watch-together room, for the movie or episode it plays (no rule applies), or the room's series,
 * for another of its episodes (its series and season load for the room, but the episode must
 * have aired: see `RoomAudience`).
 */
export type WatchAudience = 'browsing' | 'room' | 'roomSeries';

/** Whom the catalog loads a title and its seasons for, when a movie or episode loads for `audience`. */
export function catalogAudience(audience: WatchAudience): TitleAudience {
	return audience === 'browsing' ? 'browsing' : 'room';
}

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
	audience: WatchAudience = 'browsing'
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
	const movie = await catalog.movie(media.id, context, catalogAudience(audience));
	return movie.ok ? success(movieWatchItem(movie.value)) : movie;
}

/**
 * The watch item of episode `episode` of season `season` of the series `seriesId`; `notFound`
 * when any of them hasn't aired or is hidden by the user's filters, unless it loads for a room
 * (`audience`: for the room's series, only the episode the room plays may be unaired).
 */
export async function loadEpisodeWatchItem(
	catalog: EpisodeCatalog,
	seriesId: TmdbId,
	season: SeasonNumber,
	episode: EpisodeNumber,
	context: CatalogContext,
	audience: WatchAudience = 'browsing'
): Promise<CatalogResult<WatchItem>> {
	const titleAudience = catalogAudience(audience);
	const [seriesResult, seasonResult] = await Promise.all([
		catalog.series(seriesId, context, titleAudience),
		catalog.season(seriesId, season, context, titleAudience)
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
			: await catalog.season(seriesId, followingNumber, context, titleAudience);
	const watch = episodeWatchItem(
		series,
		episodes,
		episode,
		following?.ok === true ? following.value : undefined
	);
	if (watch === undefined) return failure({ kind: 'notFound' });
	// Another episode of the room's series than the room's own: a participant's library, or a
	// time zone ahead of theirs, could otherwise make an unaired one play for everyone.
	if (audience === 'roomSeries' && watch.episode?.aired !== true) {
		return failure({ kind: 'notFound' });
	}
	return success(watch);
}
