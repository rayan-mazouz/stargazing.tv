/**
 * Tests of which navigations to a player's page are the user's choice, known as they start:
 * links and the app's start are, a navigation the app makes is only when it chooses, and history
 * never is, even when SvelteKit starts it without telling (another navigation under way); loading
 * a page again repeats its navigation's choice, a link SvelteKit started without telling included,
 * and the app's own navigations never are, even ones SvelteKit starts without telling.
 * @module
 */

import { describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { WatchChoices } from './watch-choice.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }));

const page = new URL('https://localhost/watch/movie/550');
const otherPage = new URL('https://localhost/watch/movie/551');

describe('WatchChoices', () => {
	it('takes links and the start of the app as the user’s choice', () => {
		const choices = new WatchChoices();
		expect(choices.chosen(page)).toBe(true);
		choices.navigationStarts('link', page);
		expect(choices.chosen(page)).toBe(true);
	});

	it('takes a navigation the app makes as the user’s choice only when it chooses', async () => {
		const choices = new WatchChoices();
		await choices.choose('/watch/movie/550', { replace: true });
		expect(goto).toHaveBeenLastCalledWith('/watch/movie/550', {
			replace: true
		});
		choices.navigationStarts('goto', page);
		expect(choices.chosen(page)).toBe(true);
		choices.navigationEnded('goto');
		// The next one, to the same page, chooses nothing.
		choices.navigationStarts('goto', page);
		expect(choices.chosen(page)).toBe(false);
	});

	it('never takes history as the user’s choice, until the navigation ends', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('popstate', page);
		expect(choices.chosen(page)).toBe(false);
		// The page it redirects to loads as it is.
		expect(choices.chosen(otherPage)).toBe(true);
		choices.navigationEnded('popstate');
		expect(choices.chosen(page)).toBe(true);
		choices.navigationStarts('form', page);
		expect(choices.chosen(page)).toBe(false);
	});

	it('knows history from its traversal, when SvelteKit starts it without telling', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', otherPage);
		choices.historyTraversed(page);
		expect(choices.chosen(page)).toBe(false);
		// The link still under way loads as the user's choice.
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('loads a page again as the navigation that reached it was: a choice, or not', async () => {
		const choices = new WatchChoices();
		const options = { replace: true, reset: false };
		// The app's start is a choice.
		choices.navigationEnded('enter');
		await choices.retry(page);
		expect(goto).toHaveBeenLastCalledWith('https://localhost/watch/movie/550', options);
		choices.navigationStarts('goto', page);
		expect(choices.chosen(page)).toBe(true);
		choices.navigationEnded('goto');
		// History never is, even to a page once chosen, nor the page it redirected to.
		choices.navigationStarts('popstate', page);
		choices.navigationEnded('popstate');
		await choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage);
		expect(choices.chosen(otherPage)).toBe(false);
		choices.navigationEnded('goto');
		// A link is, and a choice the app made.
		choices.navigationStarts('link', page);
		choices.navigationEnded('link');
		void choices.retry(page);
		choices.navigationStarts('goto', page);
		expect(choices.chosen(page)).toBe(true);
		choices.historyTraversed(otherPage);
		void choices.choose('/watch/movie/551');
		choices.navigationEnded('goto');
		void choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage);
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('takes a link clicked while history loads as a choice, loaded again as one', async () => {
		const choices = new WatchChoices();
		// Back starts, then the user plays another movie while its page loads: SvelteKit starts
		// that link's navigation without telling, and it replaces the one of history.
		choices.navigationStarts('popstate', page);
		expect(choices.chosen(otherPage)).toBe(true);
		choices.navigationEnded('link');
		// Its page failed to load: "Try again" chooses it again.
		await choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage);
		expect(choices.chosen(otherPage)).toBe(true);
	});

	it('forgets a choice whose navigation SvelteKit started without telling, once it ended', () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', otherPage);
		// The choice starts while the link loads: no `beforeNavigate` takes its address.
		void choices.choose('/watch/movie/550');
		choices.navigationEnded('goto');
		// The app's own navigation to the same page, later, is no choice.
		choices.navigationStarts('goto', page);
		expect(choices.chosen(page)).toBe(false);
	});

	it('never takes the app’s own navigation as a choice, even one started without telling', async () => {
		const choices = new WatchChoices();
		choices.navigationStarts('link', page);
		// The app follows the room while the link loads: no `beforeNavigate` tells of it.
		await choices.follow('/watch/movie/551', { replace: true });
		expect(goto).toHaveBeenLastCalledWith('/watch/movie/551', { replace: true });
		expect(choices.chosen(otherPage)).toBe(false);
		choices.navigationEnded('goto');
		// Its page failed to load: "Try again" chooses nothing.
		await choices.retry(otherPage);
		choices.navigationStarts('goto', otherPage);
		expect(choices.chosen(otherPage)).toBe(false);
	});

	it('takes the user choosing the page history is on its way to as a choice', () => {
		const choices = new WatchChoices();
		choices.historyTraversed(page);
		void choices.choose('/watch/movie/550');
		expect(choices.chosen(page)).toBe(true);
	});
});
