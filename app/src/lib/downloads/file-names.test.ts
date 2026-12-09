/**
 * Tests of the names of downloaded files: movies and episodes, characters no file name may hold,
 * device names, long titles, and titles with nothing usable left.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { downloadBaseName } from './file-names.ts';

describe('downloadBaseName', () => {
	it('names a movie after its title and year', () => {
		expect(downloadBaseName({ kind: 'movie', title: 'Inception', year: 2010 })).toBe(
			'Inception (2010)'
		);
		expect(downloadBaseName({ kind: 'movie', title: 'Untitled', year: undefined })).toBe(
			'Untitled'
		);
	});

	it('names an episode after its series, numbers and name', () => {
		expect(
			downloadBaseName({
				kind: 'episode',
				series: 'Breaking Bad',
				season: 1,
				episode: 2,
				episodeName: "Cat's in the Bag..."
			})
		).toBe("Breaking Bad - S01E02 - Cat's in the Bag");
		expect(
			downloadBaseName({
				kind: 'episode',
				series: 'One Piece',
				season: 21,
				episode: 1015,
				episodeName: undefined
			})
		).toBe('One Piece - S21E1015');
	});

	it('removes what no file name may hold', () => {
		expect(
			downloadBaseName({
				kind: 'movie',
				title: 'Mission: Impossible / "Dead*Reckoning"?',
				year: 2023
			})
		).toBe('Mission Impossible Dead Reckoning (2023)');
		expect(
			downloadBaseName({ kind: 'movie', title: '..hidden\u0007\nname‮gpj.', year: undefined })
		).toBe('hidden name gpj');
	});

	it('keeps away from device names and empty names', () => {
		expect(downloadBaseName({ kind: 'movie', title: 'CON', year: undefined })).toBe(
			'CON stargazing.tv'
		);
		expect(downloadBaseName({ kind: 'movie', title: '???', year: undefined })).toBe(
			'stargazing.tv'
		);
	});

	it('cuts a long name at 120 characters, never inside a character', () => {
		const name = downloadBaseName({
			kind: 'movie',
			title: `${'a'.repeat(119)}😀b`,
			year: undefined
		});
		expect(name).toBe('a'.repeat(119));
		const episode = downloadBaseName({
			kind: 'episode',
			series: 'Series',
			season: 1,
			episode: 1,
			episodeName: 'x'.repeat(200)
		});
		expect(episode).toBe(`Series - S01E01 - ${'x'.repeat(120 - 18)}`);
	});
});
