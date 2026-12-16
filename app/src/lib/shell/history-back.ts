/**
 * Back through the app's history, as every Back goes (the header's Back button, a key, a remote's
 * or a controller's Back, Android's): to the latest page before the one shown that is neither that
 * page again nor a player's page, so Back never brings a stream back. A player's page is left
 * behind as the user goes on: the player closed with it (or plays on in picture-in-picture,
 * which "Back to tab" leads back to). With no such page in the history (an invite link, the app's
 * start), Back goes home. The history's entries come from the Navigation API, which Chromium has
 * had since 102, and Back goes to the entry it chose by its key, not by a count of steps: a second
 * Back pressed before the first one's page arrives goes to the same entry, never past it to a
 * player's page.
 * @module
 */

import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';

/** The start of the address of every player's page (`/watch/movie/…`, `/watch/series/…`). */
const PLAYER_PAGE_PREFIX = '/watch/';

/** What identifies a page of the history: its path and query (a fragment is the same page). */
function pageKey(url: URL): string {
	return `${url.pathname}${url.search}`;
}

function parsed(address: string | null | undefined): URL | undefined {
	if (address === null || address === undefined) return undefined;
	try {
		return new URL(address);
	} catch {
		return undefined;
	}
}

/**
 * The index in `addresses` (the history's entries, oldest first; `null` for one whose address
 * isn't known) of the latest page before the one at `current` that is neither the current page
 * nor a player's page; `undefined` when there is none.
 */
export function backIndex(
	addresses: readonly (string | null)[],
	current: number
): number | undefined {
	const shown = parsed(addresses[current]);
	for (let index = current - 1; index >= 0; index -= 1) {
		const url = parsed(addresses[index]);
		if (url === undefined || url.pathname.startsWith(PLAYER_PAGE_PREFIX)) continue;
		if (shown !== undefined && pageKey(url) === pageKey(shown)) continue;
		return index;
	}
	return undefined;
}

/** The history entry Back goes to now, or `undefined` when no page lies behind. */
function backEntry(): NavigationHistoryEntry | undefined {
	const current = navigation.currentEntry;
	if (current === null) return undefined;
	const entries = navigation.entries();
	const index = backIndex(
		entries.map((entry) => entry.url),
		current.index
	);
	return index === undefined ? undefined : entries[index];
}

/** Whether a page Back leads to lies behind the one shown. */
export function hasPageBehind(): boolean {
	return backEntry() !== undefined;
}

/** Goes back to the page Back leads to, or home when there is none (and nothing on the home page). */
export function goBackInHistory(): void {
	const entry = backEntry();
	if (entry !== undefined) {
		const { committed, finished } = navigation.traverseTo(entry.key);
		// A traversal another navigation interrupts (SvelteKit's own, or the next Back) rejects:
		// the newer navigation decides where the user goes.
		committed?.catch(() => undefined);
		finished?.catch(() => undefined);
		return;
	}
	if (page.route.id !== '/') void goto(resolve('/'), { replace: true });
}
