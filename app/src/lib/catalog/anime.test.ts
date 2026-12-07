/**
 * Tests of the anime rule: the Animation genre and the "anime" keyword together.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isAnime } from './anime.ts';
import { genreId } from './fixtures/values.ts';

describe('isAnime', () => {
	it('needs the Animation genre and the anime keyword', () => {
		expect(isAnime([genreId(10759), genreId(16)], [12190, 210024])).toBe(true);
		expect(isAnime([genreId(16)], [12190])).toBe(false);
		expect(isAnime([genreId(18)], [210024])).toBe(false);
		expect(isAnime([], [])).toBe(false);
	});
});
