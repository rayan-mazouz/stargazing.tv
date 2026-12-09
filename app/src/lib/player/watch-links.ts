/**
 * The links to the player's page: a movie's, or an episode's, resolved against the app's base
 * path. Every link to the player is built here, from validated ids.
 * @module
 */

import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import type { EpisodeNumber, SeasonNumber, TmdbId } from '#lib/catalog/ids.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';

/** The player's page of the movie `id`. */
export function movieWatchHref(id: TmdbId): ResolvedPathname {
	return resolve('/watch/movie/[id=tmdb-id]', { id });
}

/** The player's page of episode `episode` of season `season` of the series `seriesId`. */
export function episodeWatchHref(
	seriesId: TmdbId,
	season: SeasonNumber,
	episode: EpisodeNumber
): ResolvedPathname {
	return resolve('/watch/series/[id=tmdb-id]/[season=season-number]/[episode=episode-number]', {
		id: seriesId,
		season,
		episode
	});
}

/** The start of the series `seriesId`: its first aired episode's player's page. */
export function seriesWatchHref(seriesId: TmdbId): ResolvedPathname {
	return resolve('/watch/series/[id=tmdb-id]', { id: seriesId });
}

/** The player's page of `media`. */
export function watchHref(media: StreamMedia): ResolvedPathname {
	return media.kind === 'movie'
		? movieWatchHref(media.id)
		: episodeWatchHref(media.seriesId, media.season, media.episode);
}
