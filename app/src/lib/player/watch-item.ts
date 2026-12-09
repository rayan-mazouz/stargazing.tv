/**
 * What the player's page plays and shows: a movie, or an episode with its season's episodes and
 * the next episode, built from the catalog's data by the page's `load` function. Everything the
 * player needs besides the streams: the TMDB ids telescope looks up, the runtime that tells a
 * placeholder apart, the names and artwork the controls and the Media Session show.
 * @module
 */

import type { EpisodeNumber, SeasonNumber, TitleKind, TmdbId } from '#lib/catalog/ids.ts';
import type { ImagePath } from '#lib/catalog/images.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { Episode, Season } from '#lib/catalog/season.ts';
import type { SeriesDetails } from '#lib/catalog/series-details.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { nextEpisode, type SeasonEpisodes } from './next-episode.ts';

/** A movie or an episode, ready to play. */
export interface WatchItem {
	readonly media: StreamMedia;
	/**
	 * The movie or series it belongs to, and whether its page shows to the user browsing on their
	 * own (a room's may not: see `TitleDetailsBase.browsable`).
	 */
	readonly title: {
		readonly kind: TitleKind;
		readonly id: TmdbId;
		readonly name: string;
		readonly browsable: boolean;
	};
	/**
	 * Whether its player's page shows to the user browsing on their own: its title's page does, and
	 * for an episode, the episode (see `Episode.browsable`). A room's may not.
	 */
	readonly browsable: boolean;
	/** The episode, for a series. */
	readonly episode?: Episode | undefined;
	/** Its runtime on TMDB. */
	readonly runtime: Seconds | undefined;
	readonly overview?: string | undefined;
	readonly backdropPath?: ImagePath | undefined;
	readonly posterPath?: ImagePath | undefined;
	/** The aired episodes of the episode's season (none for a movie): the player's episode list. */
	readonly seasonEpisodes: readonly Episode[];
	/** The episode after this one, when one has aired. */
	readonly next?: Episode | undefined;
}

/** `minutes` in seconds, `undefined` when unknown. */
function runtimeOf(minutes: number | undefined): Seconds | undefined {
	return minutes === undefined ? undefined : seconds(minutes * 60);
}

/** The watch item of `movie`. */
export function movieWatchItem(movie: MovieDetails): WatchItem {
	return {
		media: { kind: 'movie', id: movie.id },
		title: { kind: 'movie', id: movie.id, name: movie.name, browsable: movie.browsable },
		browsable: movie.browsable,
		runtime: runtimeOf(movie.runtimeMinutes),
		overview: movie.overview,
		backdropPath: movie.backdropPath,
		posterPath: movie.posterPath,
		seasonEpisodes: []
	};
}

/**
 * The season whose first episode may follow the last one of `season`: the next numbered season
 * that has aired. `undefined` after the specials, which never lead to a numbered season.
 */
export function seasonAfter(series: SeriesDetails, season: SeasonNumber): SeasonNumber | undefined {
	if (season === 0) return undefined;
	return series.seasons.find((each) => each.seasonNumber > season)?.seasonNumber;
}

/** `season` as the next-episode rule takes it: every episode the catalog gives has aired. */
function seasonEpisodes(season: Season): SeasonEpisodes {
	return {
		seasonNumber: season.seasonNumber,
		episodes: season.episodes.map((episode) => ({
			episodeNumber: episode.episodeNumber,
			aired: true
		}))
	};
}

/**
 * The watch item of episode `episodeNumber` of `season` of `series`, or `undefined` when the
 * season has no such aired episode. `following` is the season {@link seasonAfter} names, when
 * it was loaded, for the next episode after the season's last.
 */
export function episodeWatchItem(
	series: SeriesDetails,
	season: Season,
	episodeNumber: EpisodeNumber,
	following: Season | undefined
): WatchItem | undefined {
	const episode = season.episodes.find((each) => each.episodeNumber === episodeNumber);
	if (episode === undefined) return undefined;
	const seasons = following === undefined ? [season] : [season, following];
	const next = nextEpisode(
		{ season: season.seasonNumber, episode: episodeNumber },
		seasons.map(seasonEpisodes)
	);
	return {
		media: {
			kind: 'episode',
			seriesId: series.id,
			season: season.seasonNumber,
			episode: episodeNumber
		},
		title: { kind: 'tv', id: series.id, name: series.name, browsable: series.browsable },
		browsable: series.browsable && episode.browsable,
		episode,
		runtime: runtimeOf(episode.runtimeMinutes ?? series.episodeRuntimeMinutes),
		overview: episode.overview ?? series.overview,
		backdropPath: series.backdropPath,
		posterPath: series.posterPath,
		seasonEpisodes: season.episodes,
		next:
			next === undefined
				? undefined
				: seasons
						.find((each) => each.seasonNumber === next.season)
						?.episodes.find((each) => each.episodeNumber === next.episode)
	};
}

/** Whether two medias are the same movie or episode. */
export function sameMedia(first: StreamMedia, second: StreamMedia): boolean {
	if (first.kind === 'movie') return second.kind === 'movie' && first.id === second.id;
	if (second.kind === 'movie') return false;
	return (
		first.seriesId === second.seriesId &&
		first.season === second.season &&
		first.episode === second.episode
	);
}
