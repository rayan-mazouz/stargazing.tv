/**
 * A person's page data: the person and their aired titles, or the not-found page.
 * @module
 */

import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const { id } = params;
	return { person: pageValue(await services.catalog.person(id, loadContext(services, fetch))) };
};
