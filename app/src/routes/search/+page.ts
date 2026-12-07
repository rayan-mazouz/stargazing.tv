/**
 * The search page's data: the first page of results for the query in its URL. Each change of the
 * query is a navigation, so the previous one's request is aborted (see `NavigationSignal`).
 * @module
 */

import { readQuery } from '#lib/search/search-query.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, url }) => {
	const { services } = await parent();
	const query = readQuery(url.searchParams);
	return {
		query,
		results: await services.catalog.search(query, loadContext(services, fetch))
	};
};
