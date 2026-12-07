/**
 * A season of a series' page: its aired episodes, or the not-found page when it doesn't exist,
 * none has aired, or it holds the specials while they are hidden.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services, series } = await parent();
	const season = await services.catalog.season(
		series.id,
		params.season,
		loadContext(services, fetch)
	);
	return { season: pageValue(season) };
};
