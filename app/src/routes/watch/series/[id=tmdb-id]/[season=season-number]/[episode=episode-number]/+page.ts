/**
 * The player's page of an episode: the episode to play, with its season's episodes and the next
 * one (from the next season when it is the season's last), or the not-found page when the
 * series, the season or the episode hasn't aired or is hidden by the user's filters. The root
 * layout's player opens it once the navigation ends.
 * @module
 */

import { error } from '@sveltejs/kit';
import { episodeWatchItem, seasonAfter } from '#lib/player/watch-item.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const [seriesResult, seasonResult] = await Promise.all([
		services.catalog.series(params.id, context),
		services.catalog.season(params.id, params.season, context)
	]);
	const series = pageValue(seriesResult);
	const season = pageValue(seasonResult);
	const last = season.episodes.at(-1)?.episodeNumber === params.episode;
	const followingNumber = last ? seasonAfter(series, season.seasonNumber) : undefined;
	// The next season only names the next episode: without it, the player offers none.
	const following =
		followingNumber === undefined
			? undefined
			: await services.catalog.season(params.id, followingNumber, context);
	const watch = episodeWatchItem(
		series,
		season,
		params.episode,
		following?.ok === true ? following.value : undefined
	);
	if (watch === undefined) error(404, 'notFound', { catalogError: { kind: 'notFound' } });
	return { watch };
};
