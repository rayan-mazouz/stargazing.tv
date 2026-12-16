/**
 * The search page's data: the first page of results for the query in its URL, among its scope
 * (see `search-titles`). Each change of the
 * query is a navigation, so the previous one's request is aborted (see `NavigationSignal`); the
 * page's retry action invalidates {@link SEARCH_DEPENDENCY}, which runs it again for the same query.
 * @module
 */

import { readQuery, readScope, SEARCH_DEPENDENCY } from '#lib/search/search-query.ts';
import { searchTitles } from '#lib/search/search-titles.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, url, depends }) => {
	depends(SEARCH_DEPENDENCY);
	const { services } = await parent();
	const query = readQuery(url.searchParams);
	const scope = readScope(url.searchParams);
	return {
		query,
		scope,
		results: await searchTitles(
			services.catalog,
			services.searchUnderstanding,
			query,
			scope,
			loadContext(services, fetch)
		)
	};
};
