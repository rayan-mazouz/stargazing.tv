/**
 * Tests of which navigations to a player's page are the user's choice, known as they start:
 * links and the app's start are, a navigation the app makes is only when it chooses, and history
 * never is, even when SvelteKit starts it without telling (another navigation under way).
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
		choices.navigationEnded();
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
		choices.navigationEnded();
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

	it('takes the user choosing the page history is on its way to as a choice', () => {
		const choices = new WatchChoices();
		choices.historyTraversed(page);
		void choices.choose('/watch/movie/550');
		expect(choices.chosen(page)).toBe(true);
	});
});
