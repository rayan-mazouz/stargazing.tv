/**
 * Where an episode stands among a series' numbered seasons, by place rather than by TMDB's numbers:
 * TMDB keeps some series' numbers across seasons (One Piece's season 15 runs from episode 581 to
 * 642), while anime lists count by place, and number some long series across seasons (Naruto,
 * Detective Conan, One Piece's latest seasons). The streams module passes it to telescope, whose
 * Vega finds anime episodes by it.
 * @module
 */

import type { EpisodeNumber, SeasonNumber } from './ids.ts';
import type { Episode } from './season.ts';
import type { SeriesDetails } from './series-details.ts';

/** Where an episode stands among its series' numbered seasons. */
export interface EpisodePlace {
	/** Its place in its season, from 1. */
	readonly inSeason: number;
	/**
	 * Its place across the numbered seasons, from 1: the episodes of the seasons before its own,
	 * then `inSeason`; `undefined` when a season before it is missing from the series' list (its
	 * episodes can't be counted).
	 */
	readonly acrossSeasons: number | undefined;
}

/**
 * The place of episode `episode` of `season` among `series`' numbered seasons, counted from the
 * season's first episode numbered 1 or more; `undefined` for a special (season 0), an episode 0,
 * or one before its season's first.
 *
 * @example
 * // One Piece's season 15 follows 580 episodes, and TMDB numbers it from 581.
 * episodePlace(onePiece, fifteen, 593); // { inSeason: 13, acrossSeasons: 593 }
 */
export function episodePlace(
	series: Pick<SeriesDetails, 'seasons'>,
	season: {
		readonly seasonNumber: SeasonNumber;
		readonly episodes: readonly Pick<Episode, 'episodeNumber'>[];
	},
	episode: EpisodeNumber
): EpisodePlace | undefined {
	if (season.seasonNumber < 1 || episode < 1) return undefined;
	const first = season.episodes.find(({ episodeNumber }) => episodeNumber >= 1)?.episodeNumber;
	if (first === undefined || episode < first) return undefined;
	const inSeason = episode - first + 1;
	let before = 0;
	for (let number = 1; number < season.seasonNumber; number++) {
		const earlier = series.seasons.find((each) => each.seasonNumber === number);
		if (earlier === undefined) return { inSeason, acrossSeasons: undefined };
		before += earlier.episodeCount;
	}
	return { inSeason, acrossSeasons: before + inSeason };
}
