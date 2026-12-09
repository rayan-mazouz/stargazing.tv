/**
 * Whether a player's page is reached by the user's choice of its movie or episode: a link (Play,
 * Resume, an episode, a card), the app's start, or a navigation the app makes for a choice (the
 * next episode, an episode of the player's list, the player opened as a room starts), which goes
 * through {@link WatchChoices.choose}. History (Back, Forward) and the app's own navigations (a
 * watch-together room's movie or episode, leaving picture-in-picture) are no choice: in a room,
 * only a choice asks the room for another movie or episode, and a page the user didn't choose
 * gives way to the room's before it loads (see `watch-redirect.ts`). So it is known as the
 * navigation starts, before the page's `load` function runs.
 * @module
 */

import { createContext } from 'svelte';
import { goto, type BeforeNavigate } from '$app/navigation';

/** The navigations to the player's pages, as they start: the user's choices, or not. */
export class WatchChoices {
	/** The address {@link WatchChoices.choose} goes to, until its navigation starts. */
	#choosing: string | undefined;
	/** The address of the navigation under way, when it isn't the user's choice. */
	#unchosen: string | undefined;

	/**
	 * Goes to the player's page `href` (resolved, from `watch-links.ts`), as the user's choice of
	 * its movie or episode.
	 */
	choose(
		href: string,
		options: { readonly replace?: boolean; readonly reset?: boolean } = {}
	): Promise<void> {
		this.#choosing = href;
		if (this.#unchosen === href) this.#unchosen = undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `href` is resolved by its caller (see above)
		return goto(href, options);
	}

	/** A navigation of `type` to `to` starts (the root layout's `beforeNavigate`). */
	navigationStarts(type: BeforeNavigate['type'], to: URL | undefined): void {
		const path = to?.pathname;
		const chosen = type === 'link' || (type === 'goto' && path === this.#choosing);
		this.#choosing = undefined;
		this.#unchosen = chosen ? undefined : path;
	}

	/**
	 * History moved to `url` (Back or Forward), before SvelteKit loads its page: SvelteKit calls no
	 * `beforeNavigate` for a navigation that starts while another is under way, as a Back pressed
	 * twice quickly does.
	 */
	historyTraversed(url: URL): void {
		this.#unchosen = url.pathname;
	}

	/**
	 * Hears history move, until the returned function is called: the root layout's attachment. Its
	 * listener captures, so it runs before SvelteKit's own, which loads the page.
	 */
	attach = (): (() => void) => {
		const onPopState = (): void => {
			this.historyTraversed(new URL(location.href));
		};
		addEventListener('popstate', onPopState, { capture: true });
		return () => {
			removeEventListener('popstate', onPopState, { capture: true });
		};
	};

	/** The navigation ended (the root layout's `afterNavigate`). */
	navigationEnded(): void {
		this.#unchosen = undefined;
	}

	/**
	 * Whether the navigation under way to `url` is the user's choice. One that started without
	 * telling (see {@link WatchChoices.historyTraversed}) counts as a choice, unless it is history.
	 */
	chosen(url: URL): boolean {
		return this.#unchosen !== url.pathname;
	}
}

/** The app's {@link WatchChoices}, provided by the root layout. */
export const [getWatchChoices, setWatchChoices] = createContext<WatchChoices>();
