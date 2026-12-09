/**
 * The player's page of an episode: the episode to play, with its season's episodes and the next
 * one (from the next season when it is the season's last), or the not-found page when the
 * series, the season or the episode hasn't aired or is hidden by the user's filters (unless it is
 * the episode the user's watch-together room plays). The root layout's player opens it once the
 * navigation ends. In a room, a page the user didn't choose redirects to the room's first
 * (`watch-redirect.ts`).
 * @module
 */

import { redirect } from '@sveltejs/kit';
import { loadWatchItem } from '#lib/player/load-watch-item.ts';
import { watchRedirect } from '#lib/player/watch-redirect.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params, url }) => {
	const { services } = await parent();
	const media = {
		kind: 'episode',
		seriesId: params.id,
		season: params.season,
		episode: params.episode
	} as const;
	const target = watchRedirect(url, media, services);
	if (target !== undefined) redirect(307, target);
	const result = await loadWatchItem(
		services.catalog,
		media,
		loadContext(services, fetch),
		services.roomAudience.of(media)
	);
	return { watch: pageValue(result) };
};
