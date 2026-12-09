/**
 * Whether a player's page was reached by the user's choice of its movie or episode: a link (Play,
 * Resume, an episode, a card), or a navigation the app makes for a choice (the next episode, an
 * episode of the player's list, the player opened as a room starts), which says so in its
 * `page.state`. History (Back, Forward) and the app's own navigations (a watch-together room's
 * movie or episode, leaving picture-in-picture) are no choice: in a room, only a choice asks the
 * room for another movie or episode (see `NowPlayingRoom`).
 * @module
 */

import { goto, type AfterNavigate } from '$app/navigation';

/**
 * Goes to the player's page `href` (resolved, from `watch-links.ts`), as the user's choice of its
 * movie or episode.
 */
export function chooseWatch(
	href: string,
	options: { readonly replace?: boolean; readonly reset?: boolean } = {}
): Promise<void> {
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- `href` is resolved by its caller (see above)
	return goto(href, { ...options, state: { watchChosen: true } });
}

/** Whether the navigation that ended, leaving `state` as `page.state`, was the user's choice. */
export function chosenNavigation(type: AfterNavigate['type'], state: App.PageState): boolean {
	switch (type) {
		case 'enter':
		case 'link':
			return true;
		case 'goto':
			return state.watchChosen === true;
		case 'popstate':
		case 'form':
			return false;
		default: {
			const unhandled: never = type;
			return unhandled;
		}
	}
}
