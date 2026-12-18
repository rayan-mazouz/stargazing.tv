/**
 * Tests of where Back goes: past player's pages and repeats of the page shown, to the latest
 * other page, and nowhere when none lies behind.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { backIndex } from './history-back.ts';

const app = 'app://stargazing';

describe('backIndex', () => {
	it('goes to the page before, as plain Back does', () => {
		expect(backIndex([`${app}/`, `${app}/movie/27205`], 1)).toBe(0);
	});

	it('goes past player pages to the page before them', () => {
		const entries = [
			`${app}/series/1396`,
			`${app}/watch/series/1396/1/1`,
			`${app}/watch/series/1396/1/2`,
			`${app}/person/17419`
		];
		expect(backIndex(entries, 3)).toBe(0);
		// Back from a player's page leads past the episodes played before it, too.
		expect(backIndex(entries, 2)).toBe(0);
	});

	it('goes past the page shown again, its fragment aside, but not past another query', () => {
		const entries = [
			`${app}/search?query=dune`,
			`${app}/movie/438631`,
			`${app}/watch/movie/438631`,
			`${app}/movie/438631#main`
		];
		expect(backIndex(entries, 3)).toBe(0);
		expect(backIndex([`${app}/search?query=k`, `${app}/search?query=kd`], 1)).toBe(0);
	});

	it('goes past entries whose address is unknown', () => {
		expect(backIndex([`${app}/`, null, `${app}/movie/1`], 2)).toBe(0);
	});

	it('finds no page when only the page shown and player pages lie behind', () => {
		expect(backIndex([`${app}/watch/movie/1`, `${app}/movie/1`], 1)).toBeUndefined();
		expect(backIndex([`${app}/movie/1`], 0)).toBeUndefined();
	});
});
