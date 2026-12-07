/**
 * A series' page data, shared by its default page and each season's: the series, or the
 * not-found page when it doesn't exist, hasn't aired, or the user's content filters hide it.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const { id } = params;
	return { series: pageValue(await services.catalog.series(id, loadContext(services, fetch))) };
};
