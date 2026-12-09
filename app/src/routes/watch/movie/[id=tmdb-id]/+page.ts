/**
 * The player's page of a movie: the movie to play, or the not-found page when it doesn't exist,
 * isn't released for the user, or their content filters hide it (unless it is the movie the
 * user's watch-together room plays). The root layout's player opens it once the navigation ends.
 * @module
 */

import { loadWatchItem } from '#lib/player/load-watch-item.ts';
import { loadContext } from '#lib/shell/load-context.ts';
import { pageValue } from '#lib/shell/page-errors.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent, fetch, params }) => {
	const { services } = await parent();
	const media = { kind: 'movie', id: params.id } as const;
	const result = await loadWatchItem(
		services.catalog,
		media,
		loadContext(services, fetch),
		services.roomAudience.of(media)
	);
	return { watch: pageValue(result) };
};
