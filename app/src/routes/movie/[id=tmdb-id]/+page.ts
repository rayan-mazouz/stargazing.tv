/**
 * A movie's page data: the movie, or the not-found page when it doesn't exist, isn't released for
 * the user, or their content filters hide it.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const { id } = params;
	return { movie: pageValue(await services.catalog.movie(id, loadContext(services, fetch))) };
};
