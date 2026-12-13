/**
 * The animation between pages: SvelteKit's `onNavigate` hands the navigation to the View
 * Transitions API, with the page's content (`<main>`) named meanwhile (`data-page-change` on
 * `<html>`: `out` while the old page is captured, then `in`, so the browser never moves the old
 * page to the new one's place): the old page fades out and the new one fades in, rising into place (`app.css`),
 * while the frame around it (the header and the bottom navigation) stays still. It is skipped
 * where it would only get in the way: a change of the address's query alone (a search as the user
 * types, a filter), reduced visual effects (slow devices), and a browser without the API.
 * @module
 */

import type { OnNavigate } from '$app/navigation';
import { prefersReducedMotion } from 'horizon-design';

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
	root.dataset['pageChange'] = 'out';
	return new Promise((resolve) => {
		const transition = document.startViewTransition(async () => {
			root.dataset['pageChange'] = 'in';
			resolve();
			// A failed or cancelled navigation is SvelteKit's to report; the fade just ends.
			await navigation.complete.catch(() => undefined);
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
