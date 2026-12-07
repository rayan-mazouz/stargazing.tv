/**
 * Tests of ids read from route parameters.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseEpisodeNumber, parseSeasonNumber, parseTmdbId } from './route-parameters.ts';

describe('parseTmdbId', () => {
	it('reads plain digits', () => {
		expect(parseTmdbId('129')).toBe(129);
	});

	it.each(['0', '-1', '+1', '01', '1e3', '1.5', ' 1', '', 'abc', '9007199254740993'])(
		'refuses %j',
		(text) => {
			expect(parseTmdbId(text)).toBeUndefined();
		}
	);
});

describe('parseSeasonNumber', () => {
	it('reads 0, the specials, and other seasons', () => {
		expect(parseSeasonNumber('0')).toBe(0);
		expect(parseSeasonNumber('12')).toBe(12);
	});

	it.each(['-1', '00', '2a'])('refuses %j', (text) => {
		expect(parseSeasonNumber(text)).toBeUndefined();
	});
});

describe('parseEpisodeNumber', () => {
	it('reads episode numbers, 0 included', () => {
		expect(parseEpisodeNumber('0')).toBe(0);
		expect(parseEpisodeNumber('7')).toBe(7);
	});

	it.each(['-1', '07', '1.0'])('refuses %j', (text) => {
		expect(parseEpisodeNumber(text)).toBeUndefined();
	});
});
