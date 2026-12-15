/**
 * A browse page's data (All, Movies, Series, Anime): the TMDB genres its filter offers (none for
 * Anime, whose genres are its own), the current year
 * (the user's, from the catalog's clock), up to which its year filter goes, and the first page of
 * titles for the filters and sort in the page's URL.
 * @module
 */

import { discoverQuery, readBrowseFilters } from '#lib/browse/browse-query.ts';
import { animeGenreShown } from '#lib/catalog/anime-genres.ts';
import { calendarYear } from '#lib/catalog/calendar-date.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params, url }) => {
	const { category } = params;
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const currentYear = calendarYear(services.catalog.today());
	const read = readBrowseFilters(category, url.searchParams, currentYear);
	// A genre the content filters hide (a link from before they changed) lists every anime.
	const filters =
		read.animeGenre === undefined ||
		animeGenreShown(read.animeGenre, services.settings.contentFilters)
			? read
			: { ...read, animeGenre: undefined };
	const [genres, titles] = await Promise.all([
		// The Anime page lists its own genres rather than TMDB's.
		category === 'anime' ? undefined : services.catalog.genres(filters.kind, context),
		services.catalog.discover(discoverQuery(category, filters), context)
	]);
	return {
		category,
		currentYear,
		filters,
		genres: genres?.ok === true ? genres.value : [],
		titles: pageValue(titles)
	};
};
