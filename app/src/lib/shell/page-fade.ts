/**
 * The crossfade between pages: SvelteKit's `onNavigate` hands the navigation to the View
 * Transitions API, whose own animation of the whole page is a crossfade (its length set by
 * horizon-design's motion styles, which also turn it off under reduced motion). It is skipped
 * where it would only get in the way: a change within one page (a search as the user types, a
 * filter, a season), reduced visual effects (slow devices), and a browser without the API.
 * @module
 */

import type { OnNavigate } from '$app/navigation';
import { prefersReducedMotion } from 'horizon-design';

/** Whether to crossfade into the page `navigation` leads to. */
function fades(navigation: OnNavigate): boolean {
	if (navigation.to === null) return false;
	if (navigation.from?.route.id === navigation.to.route.id) return false;
	if (document.documentElement.dataset['effects'] === 'reduced') return false;
	return !prefersReducedMotion() && 'startViewTransition' in document;
}

/**
 * `onNavigate`'s callback: crossfades into the next page, or lets the navigation go on at once.
 * The returned promise lets SvelteKit change the page inside the transition.
 */
export function fadeBetweenPages(navigation: OnNavigate): Promise<void> | undefined {
	if (!fades(navigation)) return undefined;
	return new Promise((resolve) => {
		document.startViewTransition(async () => {
			resolve();
			// A failed or cancelled navigation is SvelteKit's to report; the fade just ends.
			await navigation.complete.catch(() => undefined);
		});
	});
}
