/**
 * The search page's data: the first page of results for the query in its URL (see
 * `search-titles`). Each change of the
 * query is a navigation, so the previous one's request is aborted (see `NavigationSignal`); the
 * page's retry action invalidates {@link SEARCH_DEPENDENCY}, which runs it again for the same query.
 * @module
 */

import { readQuery, SEARCH_DEPENDENCY } from '#lib/search/search-query.ts';
import { searchTitles } from '#lib/search/search-titles.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, url, depends }) => {
	depends(SEARCH_DEPENDENCY);
	const { services } = await parent();
	const query = readQuery(url.searchParams);
	return {
		query,
		results: await searchTitles(
			services.catalog,
			services.searchUnderstanding,
			query,
			loadContext(services, fetch)
		)
	};
};
