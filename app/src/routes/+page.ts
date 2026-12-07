/**
 * The home page's data: the week's trending movies, the featured title (the first of them with a
 * backdrop, with its details for its logo, runtime and trailer), and the genre lists that name
 * the rows by genre. The other rows load their first page as they near the screen.
 * @module
 */

import { pageValue } from '#lib/shell/page-errors.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { genreRows } from '#lib/home/home-rows.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch }) => {
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const [trending, movieGenres, seriesGenres] = await Promise.all([
		services.catalog.trending('movie', context),
		services.catalog.genres('movie', context),
		services.catalog.genres('tv', context)
	]);
	const trendingMovies = pageValue(trending);
	const featuredTitle = trendingMovies.items.find((title) => title.backdropPath !== undefined);
	const featuredDetails =
		featuredTitle === undefined
			? undefined
			: await services.catalog.movie(featuredTitle.id, context);
	return {
		trendingMovies,
		featured:
			featuredTitle === undefined
				? undefined
				: {
						title: featuredTitle,
						details: featuredDetails?.ok === true ? featuredDetails.value : undefined
					},
		genreRows:
			movieGenres.ok && seriesGenres.ok ? genreRows(movieGenres.value, seriesGenres.value) : []
	};
};
