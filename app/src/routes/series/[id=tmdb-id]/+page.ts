/**
 * The season a series' page opens on: its first numbered season whose episodes can be shown,
 * then its specials (when shown), or none. A season TMDB lists as aired can still have no
 * episode with an air date, which the catalog refuses as `notFound`: the page then tries the next
 * one, a few at most, and otherwise opens on the list of seasons alone.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

/** How many seasons the page tries before it opens on the list of seasons alone. */
const MAXIMUM_SEASON_ATTEMPTS = 3;

export const load: PageLoad = async ({ parent, fetch }) => {
	const { services, series } = await parent();
	const context = loadContext(services, fetch);
	const candidates =
		series.specials === undefined ? series.seasons : [...series.seasons, series.specials];
	for (const candidate of candidates.slice(0, MAXIMUM_SEASON_ATTEMPTS)) {
		const season = await services.catalog.season(series.id, candidate.seasonNumber, context);
		if (season.ok || season.error.kind !== 'notFound') return { season: pageValue(season) };
	}
	return { season: undefined };
};
