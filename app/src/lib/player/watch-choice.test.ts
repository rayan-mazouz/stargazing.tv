/**
 * Tests of which navigations to a player's page are the user's choice, known as they start:
 * links and the app's start are, a navigation the app makes is only when it chooses, and history
 * never is, even when SvelteKit starts it without telling (another navigation under way); loading
 * a page again repeats its navigation's choice, a link SvelteKit started without telling included,
 * and the app's own navigations never are, even ones SvelteKit starts without telling; and
 * whether the user's navigation is under way, from its start until it ends or is cancelled, or
 * history to a fragment drops it (SvelteKit going idle without ending it).
 * @module
 */

import { describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { settle } from './fixtures/fake-player.ts';
import { WatchChoices } from './watch-choice.ts';

// SvelteKit's `goto` settles once its navigation ended, which the tests tell themselves.
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => new Promise<void>(() => undefined)) }));

const page = new URL('https://localhost/watch/movie/550');
const otherPage = new URL('https://localhost/watch/movie/551');
/** A navigation's `complete`, while it is under way. */
const underWay = new Promise<void>(() => undefined);

/** A navigation's `complete`, which `cancel` rejects as SvelteKit does a cancelled one's. */
function cancellable() {
	let cancel: () => void = () => undefined;
	const complete = new Promise<void>((_resolve, reject) => {
		cancel = () => {
			reject(new Error('navigation cancelled'));
		};
	});
	return { complete, cancel };
}

describe('WatchChoices', () => {
	it('takes links and the start of the app as the user’s choice', () => {
		const choices = new WatchChoices();
		expect(choices.chosen(page)).toBe(true);
		choices.navigationStarts('link', page, underWay);
		expect(choices.chosen(page)).toBe(true);
	});

	it('takes a navigation the app makes as the user’s choice only when it chooses', () => {
		const choices = new WatchChoices();
		void choices.choose('/watch/movie/550', { replace: true });
		expect(goto).toHaveBeenLastCalledWith('/watch/movie/550', {
			replace: true
		});
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(true);
		choices.navigationEnded('goto', page);
		// The next one, to the same page, chooses nothing.
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(false);
	});

	it('never takes history as the user’s choice, until the navigation ends', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('popstate', page, underWay);
		expect(choices.chosen(page)).toBe(false);
		// The page it redirects to loads as it is.
		expect(choices.chosen(otherPage)).toBe(true);
		choices.navigationEnded('popstate', page);
		expect(choices.chosen(page)).toBe(true);
		choices.navigationStarts('form', page, underWay);
		expect(choices.chosen(page)).toBe(false);
	});

	it('knows history from its traversal, when SvelteKit starts it without telling', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', otherPage, underWay);
		choices.historyTraversed(page);
		expect(choices.chosen(page)).toBe(false);
		// The link still under way loads as the user's choice.
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('loads a page again as the navigation that reached it was: a choice, or not', () => {
		const choices = new WatchChoices();
		const options = { replace: true, reset: false };
		// The app's start is a choice.
		choices.navigationEnded('enter', page);
		void choices.retry(page);
		expect(goto).toHaveBeenLastCalledWith('https://localhost/watch/movie/550', options);
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(true);
		choices.navigationEnded('goto', page);
		// History never is, even to a page once chosen, nor the page it redirected to.
		choices.navigationStarts('popstate', page, underWay);
		choices.navigationEnded('popstate', otherPage);
		void choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage, underWay);
		expect(choices.chosen(otherPage)).toBe(false);
		choices.navigationEnded('goto', otherPage);
		// A link is, and a choice the app made.
		choices.navigationStarts('link', page, underWay);
		choices.navigationEnded('link', page);
		void choices.retry(page);
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(true);
		choices.historyTraversed(otherPage);
		void choices.choose('/watch/movie/551');
		choices.navigationEnded('goto', otherPage);
		void choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage, underWay);
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('takes a link clicked while history loads as a choice, loaded again as one', () => {
		const choices = new WatchChoices();
		// Back starts, then the user plays another movie while its page loads: SvelteKit starts
		// that link's navigation without telling, and it replaces the one of history.
		choices.navigationStarts('popstate', page, underWay);
		expect(choices.chosen(otherPage)).toBe(true);
		choices.navigationEnded('link', otherPage);
		// Its page failed to load: "Try again" chooses it again.
		void choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage, underWay);
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('forgets a choice whose navigation SvelteKit started without telling, once it ended', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', otherPage, underWay);
		// The choice starts while the link loads: no `beforeNavigate` takes its address.
		void choices.choose('/watch/movie/550');
		choices.navigationEnded('goto', page);
		// The app's own navigation to the same page, later, is no choice.
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(false);
	});

	it('never takes the app’s own navigation as a choice, even one started without telling', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', page, underWay);
		// The app goes back to the player's page, leaving picture-in-picture, while the link loads:
		// no `beforeNavigate` tells of it.
		void choices.follow('/watch/movie/551', { replace: true });
		expect(goto).toHaveBeenLastCalledWith('/watch/movie/551', { replace: true });
		expect(choices.chosen(otherPage)).toBe(false);
		choices.navigationEnded('goto', otherPage);
		// Its page failed to load: "Try again" chooses nothing.
		void choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage, underWay);
		expect(choices.chosen(otherPage)).toBe(false);
	});

	it('takes the user choosing the page history is on its way to as a choice', () => {
		const choices = new WatchChoices();
		choices.historyTraversed(page);
		void choices.choose('/watch/movie/550');
		expect(choices.chosen(page)).toBe(true);
	});

	it('takes a choice made as the app’s own navigation starts as a choice, once it ended', () => {
		const choices = new WatchChoices();
		void choices.follow('/watch/movie/551');
		void choices.choose('/watch/movie/550');
		// The follow's `beforeNavigate`, then the choice's navigation replaces it without telling.
		choices.navigationStarts('goto', otherPage, underWay);
		expect([choices.chosen(page), choices.navigating]).toEqual([true, true]);
		choices.navigationEnded('goto', page);
		// Its page failed to load: "Try again" chooses it again.
		void choices.retry(page);
		choices.navigationStarts('goto', page, underWay);
		expect(choices.chosen(page)).toBe(true);
	});

	it('knows the user’s navigation under way, never the app’s own, until it ends', () => {
		const choices = new WatchChoices(() => false);
		expect(choices.navigating).toBe(false);
		choices.navigationStarts('link', page, underWay);
		expect(choices.navigating).toBe(true);
		choices.navigationEnded('link', page);
		expect(choices.navigating).toBe(false);
		void choices.choose('/watch/movie/551');
		expect(choices.navigating).toBe(true);
		choices.navigationStarts('goto', otherPage, underWay);
		choices.navigationEnded('goto', otherPage);
		expect(choices.navigating).toBe(false);
		void choices.follow('/watch/movie/550');
		choices.navigationStarts('goto', page, underWay);
		expect(choices.navigating).toBe(false);
		choices.navigationEnded('goto', page);
		// The app's own navigation takes the place of the user's under way.
		choices.navigationStarts('popstate', otherPage, underWay);
		void choices.follow('/watch/movie/550');
		expect(choices.navigating).toBe(false);
		choices.navigationEnded('goto', page);
		// Leaving the app is no navigation to wait for.
		choices.navigationStarts('leave', undefined, underWay);
		expect(choices.navigating).toBe(false);
	});

	it('knows history traversed while another navigation is under way, not otherwise', () => {
		let sveltekitNavigating = false;
		const choices = new WatchChoices(() => sveltekitNavigating);
		// Nothing under way: SvelteKit tells of it as it starts, unless it loads no page (a
		// fragment's, as the skip link's).
		choices.historyTraversed(page);
		expect(choices.navigating).toBe(false);
		// The app's own navigation loads: SvelteKit starts history's without telling.
		void choices.follow('/watch/movie/551');
		sveltekitNavigating = true;
		choices.historyTraversed(page);
		expect(choices.navigating).toBe(true);
		choices.navigationEnded('popstate', page);
		expect(choices.navigating).toBe(false);
	});

	it('ends the user’s navigation history to a fragment aborted, once SvelteKit is idle', () => {
		let sveltekitNavigating = false;
		const choices = new WatchChoices(() => sveltekitNavigating);
		const cancelled = vi.fn();
		choices.onCancelled(cancelled);
		void choices.choose('/watch/movie/551');
		choices.navigationStarts('goto', otherPage, underWay);
		sveltekitNavigating = true;
		// The skip link's entry: SvelteKit drops the choice's navigation without `afterNavigate`.
		choices.historyTraversed(new URL('https://localhost/watch/movie/550#content'));
		choices.navigationIdle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([0, true]);
		sveltekitNavigating = false;
		choices.navigationIdle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([1, false]);
		choices.navigationIdle();
		expect(cancelled).toHaveBeenCalledOnce();
	});

	it('takes SvelteKit idle as nothing after a navigation that ended, or one about to start', () => {
		const choices = new WatchChoices(() => false);
		const cancelled = vi.fn();
		choices.onCancelled(cancelled);
		choices.navigationStarts('link', page, underWay);
		choices.navigationEnded('link', page);
		choices.navigationIdle();
		// A choice whose navigation SvelteKit hasn't started yet.
		void choices.choose('/watch/movie/551');
		choices.navigationIdle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([0, true]);
	});

	it('tells of the user’s navigation cancelled, unless another is under way or it ended', async () => {
		let sveltekitNavigating = false;
		const choices = new WatchChoices(() => sveltekitNavigating);
		const cancelled = vi.fn();
		choices.onCancelled(cancelled);
		const link = cancellable();
		choices.navigationStarts('link', page, link.complete);
		link.cancel();
		await settle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([1, false]);
		// Aborted by a link SvelteKit started without telling, still under way.
		const aborted = cancellable();
		choices.navigationStarts('link', page, aborted.complete);
		sveltekitNavigating = true;
		aborted.cancel();
		await settle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([1, true]);
		choices.navigationEnded('link', otherPage);
		sveltekitNavigating = false;
		// Overtaken by history.
		const overtaken = cancellable();
		choices.navigationStarts('link', page, overtaken.complete);
		choices.navigationStarts('popstate', otherPage, underWay);
		overtaken.cancel();
		await settle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([1, true]);
		choices.navigationEnded('popstate', otherPage);
		// Ended before its outcome settles.
		const ended = cancellable();
		choices.navigationStarts('link', page, ended.complete);
		choices.navigationEnded('link', page);
		ended.cancel();
		await settle();
		expect([cancelled.mock.calls.length, choices.navigating]).toEqual([1, false]);
	});
});
