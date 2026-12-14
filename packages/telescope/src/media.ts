/**
 * What a lookup is for: a movie, or one episode of a series. Shared by the
 * stream, subtitle and skip-time lookups.
 *
 * @module
 */

/**
 * A movie, or one episode of a series (anime included: TMDB lists anime as
 * series or movies like any other). Ids and numbers are TMDB's: seasons and
 * episodes are numbered as on TMDB, season 0 holding the specials.
 *
 * @example
 * const inception: Media = { kind: "movie", tmdbId: 27205 };
 * const pilot: Media = { kind: "episode", tmdbId: 1396, season: 1, episode: 1 };
 */
export type Media =
	| { readonly kind: 'movie'; readonly tmdbId: number }
	| {
			readonly kind: 'episode';
			readonly tmdbId: number;
			readonly season: number;
			readonly episode: number;
	  };

/**
 * Where an episode stands among its series' numbered seasons on TMDB, by place rather than by
 * TMDB's numbers, which some series keep across seasons (One Piece's season 15 runs from episode
 * 581 to 642): anime lists count by place.
 *
 * @example
 * // One Piece's season 15, episode 593: the 13th of its season, the 593rd of the series.
 * const place: EpisodePlace = { inSeason: 13, acrossSeasons: 593 };
 */
export interface EpisodePlace {
	/** Its place in its season, from 1. */
	readonly inSeason: number;
	/**
	 * Its place across the numbered seasons (season 0 left out), from 1: the episodes of the
	 * seasons before its own, then `inSeason`; `undefined` when unknown.
	 */
	readonly acrossSeasons: number | undefined;
}

/**
 * Checks an `EpisodePlace`: each place a positive safe integer.
 *
 * @throws RangeError when one isn't, since that is a bug in the caller.
 */
export function assertValidEpisodePlace(place: EpisodePlace): void {
	for (const [name, value] of [
		['inSeason', place.inSeason],
		['acrossSeasons', place.acrossSeasons ?? 1]
	] as const) {
		if (!Number.isSafeInteger(value) || value < 1) {
			throw new RangeError(`episodePlace.${name} must be a positive integer, got ${String(value)}`);
		}
	}
}

/**
 * Checks a `Media` before it is sent anywhere: the TMDB id must be a positive
 * safe integer, season and episode numbers non-negative safe integers.
 *
 * @throws RangeError when one isn't, since that is a bug in the caller.
 */
export function assertValidMedia(media: Media): void {
	if (!Number.isSafeInteger(media.tmdbId) || media.tmdbId <= 0) {
		throw new RangeError(`TMDB id must be a positive integer, got ${String(media.tmdbId)}`);
	}
	if (media.kind === 'movie') return;
	for (const [name, value] of [
		['season', media.season],
		['episode', media.episode]
	] as const) {
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new RangeError(`${name} must be a non-negative integer, got ${String(value)}`);
		}
	}
}
