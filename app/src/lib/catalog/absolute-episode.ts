/**
 * An episode's number across a series' numbered seasons, as some anime lists number long series
 * (Naruto, Detective Conan, One Piece's latest seasons): the episodes of the seasons before its
 * own, then its number in its own. The streams module passes it to telescope, whose Vega finds
 * those series' episodes by it.
 * @module
 */

import type { EpisodeNumber, SeasonNumber } from './ids.ts';
import type { SeriesDetails } from './series-details.ts';

/**
 * The number of episode `episode` of season `season` across `series`' numbered seasons, or
 * `undefined` for a special (season 0), an episode 0, or when a season before it is missing from
 * the series' list (its episodes can't be counted).
 *
 * @example
 * // One Piece's season 15 follows 580 episodes: its 13th is the 593rd.
 * absoluteEpisodeNumber(onePiece, fifteen, thirteen); // 593
 */
export function absoluteEpisodeNumber(
	series: Pick<SeriesDetails, 'seasons'>,
	season: SeasonNumber,
	episode: EpisodeNumber
): number | undefined {
	if (season < 1 || episode < 1) return undefined;
	let before = 0;
	for (let number = 1; number < season; number++) {
		const earlier = series.seasons.find((each) => each.seasonNumber === number);
		if (earlier === undefined) return undefined;
		before += earlier.episodeCount;
	}
	return before + episode;
}
