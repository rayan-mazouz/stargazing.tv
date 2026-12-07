/**
 * A browse page's data (Movies, Series, Anime): the genres its filter offers, and the first page
 * of titles for the filters and sort in the page's URL.
 * @module
 */

import { discoverQuery, readBrowseFilters } from '#lib/browse/browse-query.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params, url }) => {
	const { category } = params;
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const filters = readBrowseFilters(category, url.searchParams, new Date().getFullYear());
	const [genres, titles] = await Promise.all([
		services.catalog.genres(filters.kind, context),
		services.catalog.discover(discoverQuery(category, filters), context)
	]);
	return {
		category,
		filters,
		genres: genres.ok ? genres.value : [],
		titles: pageValue(titles)
	};
};
