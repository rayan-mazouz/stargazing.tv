/**
 * Prefetches the main navigation's destinations: a few seconds after the app starts (later than
 * the first page's own requests, its backdrop above all), and again when it
 * comes back to the front once their data can have expired, each destination's code and data are
 * fetched while the app is idle, so tapping it changes the page at once. Without the prefetch, a
 * destination's load (its list from TMDB, and its code on the first visit) runs before anything
 * shows the tap's effect, which takes the better part of a second on a phone's network —
 * touch has no hover, so SvelteKit's own hover prefetch never covers a phone's taps.
 * @module
 */
import { preloadData } from '$app/navigation';
import { DESTINATION_HREFS } from './destinations.ts';

/**
 * A prefetch older than this is redone when the app comes back to the front: the destinations'
 * lists live 15 minutes in the catalog's cache, and the prefetch should leave a margin below it.
 */
const FRESH_MS = 10 * 60_000;

/**
 * How long after the start the first prefetch waits: earlier, its code and TMDB lists compete with
 * the first page's backdrop, the largest thing the first screen paints (measured on the reference
 * throttling: the title page's largest paint 1.2 s later).
 */
const START_DELAY_MS = 4_000;

/** How long the app is given to go idle before the prefetch runs anyway. */
const IDLE_TIMEOUT_MS = 5_000;

/** When the last prefetch ran (or the first one will), so a fresh one isn't repeated. */
let lastPrefetchAt = 0;
/** The handle of the scheduled idle callback, so a prefetch is never scheduled twice. */
let scheduled: number | undefined;

function schedule(): void {
	if (scheduled !== undefined) return;
	scheduled = requestIdleCallback(
		() => {
			scheduled = undefined;
			lastPrefetchAt = Date.now();
			for (const href of Object.values(DESTINATION_HREFS)) {
				// The page the app is on is already loaded; the others are prefetchable. A failed
				// prefetch (the network is down) is the next navigation's ordinary load.
				if (href !== location.pathname) void preloadData(href).catch(() => undefined);
			}
		},
		{ timeout: IDLE_TIMEOUT_MS }
	);
}

/**
 * Starts the prefetching: once the app is idle after {@link START_DELAY_MS}, and when it returns to
 * the front stale.
 */
export function startDestinationPrefetch(): void {
	// Counted as fresh until then: the app coming back to the front meanwhile doesn't start it early.
	lastPrefetchAt = Date.now() + START_DELAY_MS;
	setTimeout(schedule, START_DELAY_MS);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState !== 'visible') return;
		if (Date.now() - lastPrefetchAt < FRESH_MS) return;
		schedule();
	});
}
