/**
 * Tests of the base names the shells accept for downloaded files.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isDownloadBaseName } from './download-names.ts';

describe('isDownloadBaseName', () => {
	it('accepts the names the app builds', () => {
		for (const name of [
			'Inception (2010)',
			"Breaking Bad - S01E02 - Cat's in the Bag",
			'Amélie (2001)',
			'千と千尋の神隠し (2001)',
			'a'.repeat(120)
		]) {
			expect(isDownloadBaseName(name), name).toBe(true);
		}
	});

	it('refuses paths, hidden files, device names and disguised names', () => {
		for (const name of [
			'',
			'a'.repeat(121),
			'../escape',
			'folder/name',
			'folder\\name',
			'C:name',
			'.hidden',
			'name.',
			' name',
			'name ',
			'CON',
			'nul.txt',
			'com1',
			'bell\u0007',
			'line\nbreak',
			'movie‮gpj.exe',
			'broken\ud800'
		]) {
			expect(isDownloadBaseName(name), JSON.stringify(name)).toBe(false);
		}
	});
});
