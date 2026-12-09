/**
 * Whether a player's page is reached by the user's choice of its movie or episode: a link (Play,
 * Resume, an episode, a card), the app's start, or a navigation the app makes for a choice (the
 * next episode, an episode of the player's list, the player opened as a room starts), which goes
 * through {@link WatchChoices.choose}. History (Back, Forward) and the app's own navigations (a
 * watch-together room's movie or episode, leaving picture-in-picture), which go through
 * {@link WatchChoices.follow}, are no choice: in a room, only a choice asks the room for another
 * movie or episode, and a page the user didn't choose gives way to the room's before it loads
 * (see `watch-redirect.ts`). So it is known as the navigation starts, before the page's `load`
 * function runs.
 * @module
 */

import { createContext } from 'svelte';
import { goto, type AfterNavigate, type BeforeNavigate } from '$app/navigation';

/** How a navigation to a page goes: in place of the page shown, and keeping scroll and focus. */
interface NavigationOptions {
	readonly replace?: boolean;
	readonly reset?: boolean;
}

/** The navigations to the player's pages, as they start: the user's choices, or not. */
export class WatchChoices {
	/** The address {@link WatchChoices.choose} goes to, until its navigation starts. */
	#choosing: string | undefined;
	/** The address of the navigation under way, when it isn't the user's choice. */
	#unchosen: string | undefined;
	/** Whether the navigation under way is the user's choice. */
	#navigationChosen = true;
	/** Whether the last navigation that ended was the user's choice (the app's start is). */
	#lastChosen = true;

	/**
	 * Goes to the player's page `href` (resolved, from `watch-links.ts`), as the user's choice of
	 * its movie or episode.
	 */
	choose(href: string, options: NavigationOptions = {}): Promise<void> {
		return this.#choose(href, href, options);
	}

	/**
	 * Goes to `href` (resolved, a path without query), the app's own navigation: no choice, even
	 * when SvelteKit starts it without `beforeNavigate` (another navigation under way), which would
	 * leave the flags of the one it replaces.
	 */
	follow(href: string, options: NavigationOptions = {}): Promise<void> {
		this.#choosing = undefined;
		this.#navigationChosen = false;
		this.#unchosen = href;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the callers
		return goto(href, options);
	}

	/** A navigation of `type` to `to` starts (the root layout's `beforeNavigate`). */
	navigationStarts(type: BeforeNavigate['type'], to: URL | undefined): void {
		const path = to?.pathname;
		const chosen = type === 'link' || (type === 'goto' && path === this.#choosing);
		this.#choosing = undefined;
		this.#navigationChosen = chosen;
		this.#unchosen = chosen ? undefined : path;
	}

	/**
	 * History moved to `url` (Back or Forward), before SvelteKit loads its page: SvelteKit calls no
	 * `beforeNavigate` for a navigation that starts while another is under way, as a Back pressed
	 * twice quickly does.
	 */
	historyTraversed(url: URL): void {
		this.#navigationChosen = false;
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

	/**
	 * A navigation of `type` ended (the root layout's `afterNavigate`). A link is always the user's
	 * choice, even one SvelteKit started without `beforeNavigate` (clicked while another
	 * navigation loaded), which left the flags of the one it replaced. The type, unlike the
	 * address, holds through a redirect, so the page history gave way to stays no choice.
	 */
	navigationEnded(type: AfterNavigate['type']): void {
		this.#lastChosen = type === 'link' || this.#navigationChosen;
		this.#choosing = undefined;
		this.#unchosen = undefined;
	}

	/**
	 * Loads `url`, the page shown (which SvelteKit resolved), again in its place: as the user's
	 * choice when the navigation that reached it was one (a player's page that failed to load then
	 * still asks the room for its movie or episode, and history still gives way to the room's).
	 */
	retry(url: Pick<URL, 'href' | 'pathname'>): Promise<void> {
		const options = { replace: true, reset: false };
		if (this.#lastChosen) return this.#choose(url.href, url.pathname, options);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- see above
		return goto(url.href, options);
	}

	/** Goes to `href`, whose path is `path`, as the user's choice. */
	#choose(href: string, path: string, options: NavigationOptions): Promise<void> {
		this.#choosing = path;
		this.#navigationChosen = true;
		if (this.#unchosen === path) this.#unchosen = undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the callers (see `choose`, `retry`)
		return goto(href, options);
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
