/**
 * The player's page of an episode: the episode to play, with its season's episodes and the next
 * one (from the next season when it is the season's last), or the not-found page when the
 * series, the season or the episode hasn't aired or is hidden by the user's filters (unless it is
 * the episode the user's watch-together room plays). The root layout's player opens it once the
 * navigation ends.
 * @module
 */

import { loadEpisodeWatchItem } from '#lib/player/load-episode.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const context = loadContext(services, fetch);
	const media = {
		kind: 'episode',
		seriesId: params.id,
		season: params.season,
		episode: params.episode
	} as const;
	const result = await loadEpisodeWatchItem(
		services.catalog,
		params.id,
		params.season,
		params.episode,
		context,
		services.roomAudience.of(media)
	);
	return { watch: pageValue(result) };
};
