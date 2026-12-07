/**
 * The home page's data: the trending movies, the featured title (the first of them with a
 * backdrop whose page the rules let the user open, with its details for its logo, runtime and
 * trailer), and the genre lists that name the rows by genre. The other rows load their first page
 * as they near the screen.
 * @module
 */

import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { CatalogContext } from '#lib/catalog/tmdb-endpoint.ts';
import { genreRows, TRENDING_MOVIES } from '#lib/home/home-rows.ts';
import type { AppServices } from '#lib/shell/app-services.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

/**
 * How many trending movies the featured title is looked for among. A list's movie passes the
 * rules on its page but for TMDB's status, which may lag behind its release: a few are tried
 * before the page goes without a featured title.
 */
const FEATURED_CANDIDATES = 3;

/** The featured title: the first of `titles` with a backdrop whose page opens. */
async function featuredTitle(
	services: AppServices,
	titles: readonly TitleSummary[],
	context: CatalogContext
): Promise<{ title: TitleSummary; details: MovieDetails | undefined } | undefined> {
	const candidates = titles
		.filter((title) => title.kind === 'movie' && title.backdropPath !== undefined)
		.slice(0, FEATURED_CANDIDATES);
	for (const title of candidates) {
		const details = await services.catalog.movie(title.id, context);
		if (details.ok) return { title, details: details.value };
		// A movie its page doesn't show isn't featured; any other failure leaves out its details.
		if (details.error.kind !== 'notFound') return { title, details: undefined };
	}
	return undefined;
}

export const load: PageLoad = async ({ parent, fetch }) => {
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const [trending, movieGenres, seriesGenres] = await Promise.all([
		services.catalog.discover(TRENDING_MOVIES, context),
		services.catalog.genres('movie', context),
		services.catalog.genres('tv', context)
	]);
	const trendingMovies = pageValue(trending);
	return {
		trendingMovies,
		featured: await featuredTitle(services, trendingMovies.items, context),
		genreRows:
			movieGenres.ok && seriesGenres.ok ? genreRows(movieGenres.value, seriesGenres.value) : []
	};
};
