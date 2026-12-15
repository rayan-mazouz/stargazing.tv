/**
 * The order in which a series' page tries its seasons to open on: from the first numbered season
 * the user hasn't watched every aired episode of, then the seasons after it, then those before,
 * then the specials (when shown). A series never watched, or watched to its end, opens on its
 * first season. Watched episodes are counted, never looked up by number: TMDB numbers some
 * series' episodes across seasons (One Piece's season 15 starts at 581).
 * @module
 */

import type { SeasonNumber } from '#lib/catalog/ids.ts';
import type { SeasonSummary } from '#lib/catalog/series-details.ts';

/** `seasons` (numbered, in order) and `specials`, in the order the page tries to open them. */
export function openingSeasons(
	seasons: readonly SeasonSummary[],
	specials: SeasonSummary | undefined,
	watchedIn: (season: SeasonNumber) => number
): readonly SeasonSummary[] {
	const first = seasons.findIndex((season) => watchedIn(season.seasonNumber) < season.episodeCount);
	const start = first === -1 ? 0 : first;
	const ordered = [...seasons.slice(start), ...seasons.slice(0, start)];
	return specials === undefined ? ordered : [...ordered, specials];
}
