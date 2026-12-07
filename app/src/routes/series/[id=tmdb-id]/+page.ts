/**
 * The season a series' page opens on: its first numbered season, or its specials when it has no
 * other (and they are shown), or none.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch }) => {
	const { services, series } = await parent();
	const first = series.seasons[0] ?? series.specials;
	if (first === undefined) return { season: undefined };
	const season = await services.catalog.season(
		series.id,
		first.seasonNumber,
		loadContext(services, fetch)
	);
	return { season: pageValue(season) };
};
