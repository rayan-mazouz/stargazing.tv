/**
 * Playing a series from its start: leads to the player's page of the first aired episode of its
 * first season (the specials when it has no numbered season shown), or the not-found page.
 * @module
 */

import { error, redirect } from '@sveltejs/kit';
import { episodeWatchHref } from '#lib/player/watch-links.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const series = pageValue(await services.catalog.series(params.id, context));
	const first = series.seasons[0] ?? series.specials;
	if (first === undefined) error(404, 'notFound', { catalogError: { kind: 'notFound' } });
	const season = pageValue(await services.catalog.season(params.id, first.seasonNumber, context));
	const episode = season.episodes[0];
	if (episode === undefined) error(404, 'notFound', { catalogError: { kind: 'notFound' } });
	redirect(307, episodeWatchHref(series.id, season.seasonNumber, episode.episodeNumber));
};
