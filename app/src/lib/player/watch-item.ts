/**
 * What the player's page plays and shows: a movie, or an episode with its season's episodes and
 * the next episode, built from the catalog's data by the page's `load` function. Everything the
 * player needs besides the streams: the TMDB ids telescope looks up, the runtime that tells a
 * placeholder apart, the names and artwork the controls and the Media Session show.
 * @module
 */

import { episodePlace, type EpisodePlace } from '#lib/catalog/episode-place.ts';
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
import { titleNames, type StreamMedia, type TitleNames } from '#lib/streams/stream-media.ts';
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
	/** For an episode, its place among the series' numbered seasons, by which Vega finds anime. */
	readonly episodePlace?: EpisodePlace | undefined;
	/** Its title's names, year and countries, by which Rigel and Capella find it. */
	readonly titleNames: TitleNames | undefined;
	readonly backdropPath?: ImagePath | undefined;
	readonly posterPath?: ImagePath | undefined;
	/**
	 * The aired episodes of the episode's season, and the episode itself (none for a movie): the
	 * player's episode list. A season the user browses holds only episodes they could open on their
	 * own; a room's series loads whatever their content filters and "Show specials" (another of its
	 * episodes chosen in a room loads for the room, see `RoomAudience`), and only the unaired rule
	 * applies to it: the room's own episode shows even unaired, its other unaired ones don't. Like
	 * every page's lists, as the rules stood when it loaded.
	 */
	readonly seasonEpisodes: readonly Episode[];
	/** The aired episode after this one, if any (see {@link WatchItem.seasonEpisodes}). */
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
		titleNames: titleNames({
			name: movie.name,
			originalName: movie.originalName,
			date: movie.releaseDate,
			countries: movie.originCountries
		}),
		backdropPath: movie.backdropPath,
		posterPath: movie.posterPath,
		seasonEpisodes: []
	};
}

/**
 * The season whose first episode may follow the last one of `season`: the next aired numbered
 * season (a room's series lists the unaired ones too). `undefined` after the specials, which
 * never lead to a numbered season.
 */
export function seasonAfter(series: SeriesDetails, season: SeasonNumber): SeasonNumber | undefined {
	if (season === 0) return undefined;
	return series.seasons.find((each) => each.seasonNumber > season && each.browsable)?.seasonNumber;
}

/** `season` as the next-episode rule takes it (a room's season may hold unaired episodes). */
function seasonEpisodes(season: Season): SeasonEpisodes {
	return {
		seasonNumber: season.seasonNumber,
		episodes: season.episodes.map(({ episodeNumber, aired }) => ({ episodeNumber, aired }))
	};
}

/**
 * The watch item of episode `episodeNumber` of `season` of `series`, or `undefined` when the
 * season has no such episode (a season the user browses has only aired ones). `following` is the
 * season {@link seasonAfter} names, when it was loaded, for the next episode after the season's
 * last.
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
		episodePlace: episodePlace(series, season, episodeNumber),
		titleNames: titleNames({
			name: series.name,
			originalName: series.originalName,
			date: series.firstAirDate,
			countries: series.originCountries
		}),
		backdropPath: series.backdropPath,
		posterPath: series.posterPath,
		seasonEpisodes: season.episodes.filter((each) => each === episode || each.aired),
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
