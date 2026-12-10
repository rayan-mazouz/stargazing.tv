/**
 * Where a player's page goes instead, before its `load` function loads anything (AGENTS.md, Watch
 * together: everyone always plays the room's movie or episode): in a room, a page the user didn't
 * choose (history, or one a switch left behind) of a movie or episode other than the room's
 * redirects to the room's (or to the one the user asked the room for, on its way). Deciding from
 * the route keeps the page the room has left from loading at all: it would load as the user
 * browses, which their content filters, or a failing network, could turn into the error page.
 * @module
 */

import type { ResolvedPathname } from '$app/types';
import type { AppServices } from '#lib/shell/app-services.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';
import { watchHref } from './watch-links.ts';

/**
 * The player's page that takes the place of the one at `url`, of `media`, or `undefined` when
 * that one loads.
 */
export function watchRedirect(
	url: URL,
	media: StreamMedia,
	services: Pick<AppServices, 'watchChoices' | 'roomAudience'>
): ResolvedPathname | undefined {
	if (services.watchChoices.chosen(url)) return undefined;
	const replacement = services.roomAudience.replacement(media);
	return replacement === undefined ? undefined : watchHref(replacement);
}
