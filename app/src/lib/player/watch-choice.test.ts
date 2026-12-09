/**
 * Tests of which navigations to a player's page are the user's choice: links and the app's
 * start are, a navigation the app makes is only when it says so, and history never is.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { chosenNavigation } from './watch-choice.ts';

describe('chosenNavigation', () => {
	it('takes links and the start of the app as the user’s choice', () => {
		expect(chosenNavigation('link', {})).toBe(true);
		expect(chosenNavigation('enter', {})).toBe(true);
	});

	it('takes a navigation the app makes as the user’s choice only when it says so', () => {
		expect(chosenNavigation('goto', { watchChosen: true })).toBe(true);
		expect(chosenNavigation('goto', {})).toBe(false);
	});

	it('never takes history as the user’s choice, whatever its state', () => {
		expect(chosenNavigation('popstate', { watchChosen: true })).toBe(false);
		expect(chosenNavigation('popstate', {})).toBe(false);
		expect(chosenNavigation('form', {})).toBe(false);
	});
});
