/**
 * The player's page of a movie: the movie to play, or the not-found page when it doesn't exist,
 * isn't released for the user, or their content filters hide it (unless it is the movie the
 * user's watch-together room plays). The root layout's player opens it once the navigation ends.
 * In a room, a page the user didn't choose redirects to the room's first (`watch-redirect.ts`).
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
	const media = { kind: 'movie', id: params.id } as const;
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
