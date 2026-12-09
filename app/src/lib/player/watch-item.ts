/**
 * What the player's page plays and shows: a movie, or an episode with its season's episodes and
 * the next episode, built from the catalog's data by the page's `load` function. Everything the
 * player needs besides the streams: the TMDB ids telescope looks up, the runtime that tells a
 * placeholder apart, the names and artwork the controls and the Media Session show.
 * @module
 */

import type { CalendarDate } from '#lib/catalog/calendar-date.ts';
import {
	shownWhileBrowsing,
	type CatalogRules,
	type ContentFlags
} from '#lib/catalog/content-rules.ts';
import type { EpisodeNumber, SeasonNumber, TitleKind, TmdbId } from '#lib/catalog/ids.ts';
import type { ImagePath } from '#lib/catalog/images.ts';
import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import { episodeBrowsable, type Episode, type Season } from '#lib/catalog/season.ts';
import type { SeriesDetails } from '#lib/catalog/series-details.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { nextEpisode, type SeasonEpisodes } from './next-episode.ts';

/** A movie or an episode, ready to play. */
export interface WatchItem {
	readonly media: StreamMedia;
	/**
	 * The movie or series it belongs to, with what tells whether its page shows to the user
	 * browsing on their own ({@link titleBrowsable}): a room's may not.
	 */
	readonly title: WatchTitle;
	/** The episode, for a series. */
	readonly episode?: Episode | undefined;
	/** Its runtime on TMDB. */
	readonly runtime: Seconds | undefined;
	readonly overview?: string | undefined;
	readonly backdropPath?: ImagePath | undefined;
	readonly posterPath?: ImagePath | undefined;
	/**
	 * The episodes of the episode's season the user could open on their own, and the episode
	 * itself (none for a movie): the player's episode list. A room's episode may be one they
	 * couldn't: it shows, the room's other ones they couldn't don't. Like every page's lists, as
	 * the rules stood when it loaded.
	 */
	readonly seasonEpisodes: readonly Episode[];
	/** The episode after this one that the user could open on their own, if any. */
	readonly next?: Episode | undefined;
}

/** The movie or series a {@link WatchItem} belongs to. */
export interface WatchTitle extends ContentFlags {
	readonly kind: TitleKind;
	readonly id: TmdbId;
	readonly name: string;
	/** The movie's release date, or the series' first air date. */
	readonly releaseDate?: CalendarDate | undefined;
}

/**
 * Whether `title`'s page shows to the user browsing on their own under `rules` (the content
 * filters and the day as they are now, which may have changed since it loaded).
 */
export function titleBrowsable(title: WatchTitle, rules: CatalogRules): boolean {
	return shownWhileBrowsing(title.releaseDate, title, rules);
}

/**
 * Whether `item`'s player's page shows to the user browsing on their own under `rules`: its
 * title's page does, and for an episode, the episode (a room's may not).
 */
export function watchItemBrowsable(item: WatchItem, rules: CatalogRules): boolean {
	if (!titleBrowsable(item.title, rules)) return false;
	return item.episode === undefined || episodeBrowsable(item.episode, rules);
}

/** `minutes` in seconds, `undefined` when unknown. */
function runtimeOf(minutes: number | undefined): Seconds | undefined {
	return minutes === undefined ? undefined : seconds(minutes * 60);
}

/** The watch item of `movie`. */
export function movieWatchItem(movie: MovieDetails): WatchItem {
	return {
		media: { kind: 'movie', id: movie.id },
		title: {
			kind: 'movie',
			id: movie.id,
			name: movie.name,
			releaseDate: movie.releaseDate,
			adult: movie.adult,
			softcore: movie.softcore
		},
		runtime: runtimeOf(movie.runtimeMinutes),
		overview: movie.overview,
		backdropPath: movie.backdropPath,
		posterPath: movie.posterPath,
		seasonEpisodes: []
	};
}

/**
 * The season whose first episode may follow the last one of `season`: the next numbered season
 * the user could open on their own (a room's series lists the unaired ones too). `undefined`
 * after the specials, which never lead to a numbered season.
 */
export function seasonAfter(series: SeriesDetails, season: SeasonNumber): SeasonNumber | undefined {
	if (season === 0) return undefined;
	return series.seasons.find((each) => each.seasonNumber > season && each.browsable)?.seasonNumber;
}

/**
 * `season` as the next-episode rule takes it: an episode counts as aired when the user could open
 * it on their own (in a room's season, some can't be), which a series they couldn't open forbids.
 */
function seasonEpisodes(series: SeriesDetails, season: Season): SeasonEpisodes {
	return {
		seasonNumber: season.seasonNumber,
		episodes: season.episodes.map((episode) => ({
			episodeNumber: episode.episodeNumber,
			aired: series.browsable && episode.browsable
		}))
	};
}

/**
 * The watch item of episode `episodeNumber` of `season` of `series`, or `undefined` when the
 * season has no such episode (a season the user browses has only aired ones). `following` is the season {@link seasonAfter} names, when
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
		seasons.map((each) => seasonEpisodes(series, each))
	);
	return {
		media: {
			kind: 'episode',
			seriesId: series.id,
			season: season.seasonNumber,
			episode: episodeNumber
		},
		title: {
			kind: 'tv',
			id: series.id,
			name: series.name,
			releaseDate: series.firstAirDate,
			adult: series.adult,
			softcore: series.softcore
		},
		episode,
		runtime: runtimeOf(episode.runtimeMinutes ?? series.episodeRuntimeMinutes),
		overview: episode.overview ?? series.overview,
		backdropPath: series.backdropPath,
		posterPath: series.posterPath,
		// Choosing another episode loads it as the user browses, even in a room.
		seasonEpisodes: season.episodes.filter(
			(each) => each === episode || (series.browsable && each.browsable)
		),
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
