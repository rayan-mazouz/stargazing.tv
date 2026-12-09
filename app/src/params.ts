/**
 * The route parameter matchers: a TMDB id (`/movie/129`), a season number
 * (`/series/1399/season/2`) and an episode number (`/watch/series/1399/2/5`), each plain digits turned into its branded id, and a browse page's
 * category. A parameter that doesn't match makes the route not match, which shows the not-found
 * page; one that matches reaches the `load` function already validated and typed.
 * @module
 */

import { defineParams } from '@sveltejs/kit/params';
import { isBrowseCategory } from '#lib/browse/browse-query.ts';
import {
	parseEpisodeNumber,
	parseSeasonNumber,
	parseTmdbId
} from '#lib/catalog/route-parameters.ts';

export const params = defineParams({
	'tmdb-id': parseTmdbId,
	'season-number': parseSeasonNumber,
	'episode-number': parseEpisodeNumber,
	'browse-category': (parameter) => (isBrowseCategory(parameter) ? parameter : undefined)
});
