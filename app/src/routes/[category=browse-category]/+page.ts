/**
 * A browse page's data (All, Movies, Series, Anime): the genres its filter offers, the current year
 * (the user's, from the catalog's clock), up to which its year filter goes, and the first page of
 * titles for the filters and sort in the page's URL.
 * @module
 */

import { discoverQuery, readBrowseFilters } from '#lib/browse/browse-query.ts';
import { calendarYear } from '#lib/catalog/calendar-date.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params, url }) => {
	const { category } = params;
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const currentYear = calendarYear(services.catalog.today());
	const filters = readBrowseFilters(category, url.searchParams, currentYear);
	const [genres, titles] = await Promise.all([
		services.catalog.genres(filters.kind, context),
		services.catalog.discover(discoverQuery(category, filters), context)
	]);
	return {
		category,
		currentYear,
		filters,
		genres: genres.ok ? genres.value : [],
		titles: pageValue(titles)
	};
};
