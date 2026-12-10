/**
 * Whether a player's page is reached by the user's choice of its movie or episode: a link (Play,
 * Resume, an episode, a card), the app's start, or a navigation the app makes for a choice (the
 * next episode, an episode of the player's list, the player opened as a room starts), which goes
 * through {@link WatchChoices.choose}. History (Back, Forward) and the app's own navigations (a
 * watch-together room's movie or episode, leaving picture-in-picture), which go through
 * {@link WatchChoices.follow}, are no choice: in a room, only a choice asks the room for another
 * movie or episode, and a page the user didn't choose gives way to the room's before it loads
 * (see `watch-redirect.ts`). So it is known as the navigation starts, before the page's `load`
 * function runs. It also knows whether the user's navigation is under way, which the app's own
 * navigations wait for (`NowPlaying`): one made meanwhile would take the user elsewhere than where
 * they are going.
 * @module
 */

import { createContext } from 'svelte';
import { goto, type AfterNavigate, type BeforeNavigate } from '$app/navigation';
import { navigating } from '$app/state';

/** How a navigation to a page goes: in place of the page shown, and keeping scroll and focus. */
export interface NavigationOptions {
	readonly replace?: boolean;
	readonly reset?: boolean;
}

/** The navigations to the player's pages, as they start: the user's choices, or not. */
export class WatchChoices {
	/**
	 * The address {@link WatchChoices.choose} goes to, until its navigation starts or a navigation
	 * ends: SvelteKit starts it without `beforeNavigate` while another navigation is under way.
	 */
	#choosing: string | undefined;
	/** The address {@link WatchChoices.follow} goes to, until its navigation starts or one ends. */
	#following: string | undefined;
	/** The address of the navigation under way, when it isn't the user's choice. */
	#unchosen: string | undefined;
	/** Whether the navigation under way is the user's choice. */
	#navigationChosen = true;
	/** Whether the last navigation that ended was the user's choice (the app's start is). */
	#lastChosen = true;
	/** Whether the user's navigation is under way (see {@link WatchChoices.navigating}). */
	#userNavigating = false;
	/**
	 * Whether the user's navigation under way is known only from history traversed, with no outcome
	 * to wait for (see {@link WatchChoices.navigationIdle}).
	 */
	#traversing = false;
	/** Counts the navigations that started: an outcome counts only for the latest. */
	#starts = 0;
	/** Whether SvelteKit has a navigation under way, from its start to its end. */
	readonly #underWay: () => boolean;
	#cancelled: (() => void) | undefined;

	/** `underWay` tells whether SvelteKit has a navigation under way: its `navigating` state. */
	constructor(underWay: () => boolean = () => navigating.type !== null) {
		this.#underWay = underWay;
	}

	/**
	 * Whether the user's navigation is under way: a link, history, a choice made for them, any
	 * navigation but the app's own ({@link WatchChoices.follow}), from its start until it ends or is
	 * cancelled. A link clicked while the app's own navigation loads goes unnoticed (SvelteKit tells
	 * nothing of it until it ends).
	 */
	get navigating(): boolean {
		return this.#userNavigating;
	}

	/**
	 * Calls `listener` whenever the user's navigation under way is cancelled with nothing else
	 * under way: the page shown stays. The one listener: `NowPlaying`, for the app's life.
	 */
	onCancelled(listener: () => void): void {
		this.#cancelled = listener;
	}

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
		this.#following = href;
		this.#navigationChosen = false;
		this.#unchosen = href;
		// It takes the place of the user's navigation under way, if any.
		this.#userNavigating = false;
		this.#traversing = false;
		this.#starts += 1;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the callers
		return goto(href, options);
	}

	/**
	 * A navigation of `type` to `to` starts (the root layout's `beforeNavigate`); `complete` settles
	 * once it ended, or was cancelled.
	 */
	navigationStarts(
		type: BeforeNavigate['type'],
		to: URL | undefined,
		complete: Promise<void>
	): void {
		// Leaving the app (closing the window) unloads it: nothing waits for that.
		if (type === 'leave') return;
		const path = to?.pathname;
		const chosen = type === 'link' || (type === 'goto' && path === this.#choosing);
		const followed = type === 'goto' && path === this.#following;
		// A choice whose navigation hasn't started yet stays on its way: SvelteKit starts it
		// without telling, as this one is under way.
		if (path === this.#choosing) this.#choosing = undefined;
		if (followed) this.#following = undefined;
		this.#navigationChosen = chosen;
		this.#unchosen = chosen ? undefined : path;
		if (followed) return;
		this.#userStarts(complete);
	}

	/**
	 * History moved to `url` (Back or Forward), before SvelteKit loads its page: SvelteKit calls no
	 * `beforeNavigate` for a navigation that starts while another is under way, as a Back pressed
	 * twice quickly does. With none under way, SvelteKit calls it if a page loads (not for a
	 * fragment, as the skip link's).
	 */
	historyTraversed(url: URL): void {
		this.#navigationChosen = false;
		this.#unchosen = url.pathname;
		if (!this.#underWay()) return;
		this.#userNavigating = true;
		this.#traversing = true;
		this.#starts += 1;
	}

	/**
	 * SvelteKit has no navigation under way any more (the root layout watches its `navigating`
	 * state). Nothing after a navigation that ended: `afterNavigate` came first. But history
	 * traversed to a fragment of the page shown (the skip link's entries) while a navigation was
	 * under way aborts it without `afterNavigate`, and leaves no outcome to wait for: the user's
	 * navigation is then over, the page shown staying, as if cancelled.
	 */
	navigationIdle(): void {
		if (!this.#traversing || this.#underWay()) return;
		this.#traversing = false;
		this.#userNavigating = false;
		this.#cancelled?.();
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
	navigationEnded(type: AfterNavigate['type'], to: URL | undefined): void {
		this.#lastChosen =
			type === 'link' ||
			this.#navigationChosen ||
			(to !== undefined && to.pathname === this.#choosing);
		this.#choosing = undefined;
		this.#following = undefined;
		this.#unchosen = undefined;
		this.#userNavigating = false;
		this.#traversing = false;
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
		const navigation = goto(href, options);
		this.#userStarts(navigation);
		return navigation;
	}

	/**
	 * The user's navigation starts; `outcome` settles once it ended, or was cancelled (SvelteKit's
	 * `goto` then resolves too). A cancelled one leaves the page shown, unless a newer navigation
	 * is under way, which ends in its turn.
	 */
	#userStarts(outcome: Promise<void>): void {
		this.#userNavigating = true;
		this.#traversing = false;
		this.#starts += 1;
		const start = this.#starts;
		const settled = (): void => {
			if (start !== this.#starts || !this.#userNavigating || this.#underWay()) return;
			this.#userNavigating = false;
			this.#cancelled?.();
		};
		outcome.then(settled, settled);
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
