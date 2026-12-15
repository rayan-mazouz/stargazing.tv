/**
 * Tests which anime genres the content filters offer.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { animeGenreShown } from './anime-genres.ts';

describe('animeGenreShown', () => {
	const filters = { showAdult: false, showSoftcore: false, showSpecials: true };

	it('offers ecchi only with adult or sexually suggestive titles shown', () => {
		expect(animeGenreShown('ecchi', filters)).toBe(false);
		expect(animeGenreShown('ecchi', { ...filters, showSoftcore: true })).toBe(true);
		expect(animeGenreShown('ecchi', { ...filters, showAdult: true })).toBe(true);
		expect(animeGenreShown('isekai', filters)).toBe(true);
	});
});
