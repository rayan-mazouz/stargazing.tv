/**
 * The animation between pages: SvelteKit's `onNavigate` hands the navigation to the View
 * Transitions API, with the page's content (`<main>`) named `page` meanwhile (`data-page-change` on
 * `<html>`): the old page fades out and the new one fades in, rising into place (`app.css`),
 * while the frame around it (the header and the bottom navigation) stays still. It is skipped
 * where it would only get in the way: a change of the address's query alone (a search as the user
 * types, a filter), reduced visual effects (slow devices), and a browser without the API.
 * @module
 */

import type { OnNavigate } from '$app/navigation';
import { prefersReducedMotion } from 'horizon-design';

/** How long a transition waits for its navigation before it ends anyway (see `fadeBetweenPages`). */
const TRANSITION_BOUND_MS = 3_000;

/** Whether to crossfade into the page `navigation` leads to. */
function fades(navigation: OnNavigate): boolean {
	if (navigation.to === null) return false;
	// The same page with another query (a search as the user types, a filter) changes in place.
	if (navigation.from?.url.pathname === navigation.to.url.pathname) return false;
	if (document.documentElement.dataset['effects'] === 'reduced') return false;
	return !prefersReducedMotion() && 'startViewTransition' in document;
}

/**
 * `onNavigate`'s callback: fades into the next page, or lets the navigation go on at once.
 * The returned promise lets SvelteKit change the page inside the transition.
 */
export function fadeBetweenPages(navigation: OnNavigate): Promise<void> | undefined {
	if (!fades(navigation)) return undefined;
	const root = document.documentElement;
	root.dataset['pageChange'] = '';
	return new Promise((resolve) => {
		const transition = document.startViewTransition(async () => {
			resolve();
			// A failed or cancelled navigation is SvelteKit's to report; the fade just ends. A
			// navigation that can't settle (the network went away) must not hold the interface in
			// a transition: the fade ends anyway, and the page changes without it when the
			// navigation does settle.
			await Promise.race([
				navigation.complete.catch(() => undefined),
				new Promise<void>((settle) => setTimeout(settle, TRANSITION_BOUND_MS))
			]);
		});
		// A navigation started while this one ran skips this transition and rejects `ready`; being
		// skipped is normal (the newer navigation wins), so its rejection is silenced. `finished`
		// resolves when a transition is skipped.
		transition.ready.catch(() => undefined);
		void transition.finished.finally(() => {
			delete root.dataset['pageChange'];
		});
	});
}
