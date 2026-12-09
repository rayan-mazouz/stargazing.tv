/**
 * Tests of the backup format: what a backup's text is, and what reading one accepts and refuses,
 * every field and every id included; and of its summary.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { at } from '../fixtures/entries.ts';
import { backupOf, parseBackup, readBackup } from './backup-format.ts';
import { serializeBackup } from './backup-serialization.ts';
import { summarizeBackup } from './backup-summary.ts';
import { backupMade, backupText, fullLibrary, LIBRARY, THIS_DEVICE } from './fixtures/backups.ts';

const MADE_AT = '2026-12-07T12:00:00.000Z';

/** The backup of {@link LIBRARY} as parsed JSON, to break one field at a time. */
function backupJson(): Record<string, unknown> {
	const value: unknown = JSON.parse(backupText(MADE_AT));
	if (typeof value !== 'object' || value === null) throw new Error('not an object');
	return { ...value };
}

/** {@link backupJson} with its library's `key` set to `value`. */
function withLibrary(key: string, value: unknown): Record<string, unknown> {
	const json = backupJson();
	const library: unknown = json['library'];
	if (typeof library !== 'object' || library === null) throw new Error('no library');
	return { ...json, library: { ...library, [key]: value } };
}

describe('serializeBackup', () => {
	it('writes the backup as indented JSON, the same as JSON.stringify', async () => {
		const text = await serializeBackup(backupMade(MADE_AT), () => Promise.resolve());
		expect(text).toBe(backupText(MADE_AT));
		expect(text.startsWith('{\n  "format": "stargazing.backup",\n  "version": 0,\n')).toBe(true);
	});

	it('writes empty lists', async () => {
		const backup = backupOf({ ...LIBRARY, progress: [], watchlist: [] }, THIS_DEVICE, at(MADE_AT));
		const text = await serializeBackup(backup, () => Promise.resolve());
		expect(text).toBe(JSON.stringify(backup, null, 2));
	});

	it('gives the main thread back between chunks of a full library', async () => {
		const backup = backupOf(fullLibrary(), THIS_DEVICE, at(MADE_AT));
		let yields = 0;
		const text = await serializeBackup(backup, () => {
			yields += 1;
			return Promise.resolve();
		});
		// 3000 progress entries in chunks of 200, then 1000 watchlist entries: 14 + 4 yields.
		expect(yields).toBe(18);
		expect(text).toBe(JSON.stringify(backup, null, 2));
	});
});

describe('parseBackup', () => {
	it('reads back what was written', () => {
		expect(parseBackup(backupText(MADE_AT))).toEqual({ ok: true, value: backupMade(MADE_AT) });
	});

	it('reads a full library back', async () => {
		const backup = backupOf(fullLibrary(), THIS_DEVICE, at(MADE_AT));
		const parsed = parseBackup(await serializeBackup(backup, () => Promise.resolve()));
		expect(parsed).toEqual({ ok: true, value: backup });
	});

	it.each(['', 'not json', '[]', 'null', '{"format":"stargazing.settings","version":0}'])(
		'refuses %j as not a backup',
		(text) => {
			expect(parseBackup(text)).toEqual({ ok: false, error: { kind: 'notBackup' } });
		}
	);

	it('refuses another version, naming both', () => {
		expect(readBackup({ ...backupJson(), version: 3 })).toEqual({
			ok: false,
			error: { kind: 'otherVersion', found: 3, expected: 0 }
		});
	});

	it.each([
		['an unknown field', { ...backupJson(), extra: true }],
		['a missing device id', { ...backupJson(), deviceId: undefined }],
		['an invalid device id', { ...backupJson(), deviceId: 'ABCDEFGH' }],
		['a time not in UTC form', { ...backupJson(), madeAt: '2026-12-07T13:00:00+01:00' }],
		['a missing library', { ...backupJson(), library: undefined }],
		['an unknown setting', withLibrary('settings', { ...LIBRARY.settings, volume: 1 })],
		['an invalid setting', withLibrary('settings', { ...LIBRARY.settings, seekStep: 7 })],
		[
			'an invalid TMDB id',
			withLibrary('progress', [{ ...LIBRARY.progress[0], media: { kind: 'movie', id: 0 } }])
		],
		['a negative position', withLibrary('progress', [{ ...LIBRARY.progress[0], position: -1 }])],
		[
			'two entries of one movie',
			withLibrary('progress', [LIBRARY.progress[0], LIBRARY.progress[0]])
		],
		[
			'two entries of one title',
			withLibrary('watchlist', [LIBRARY.watchlist[0], LIBRARY.watchlist[0]])
		],
		['an invalid title kind', withLibrary('watchlist', [{ title: { kind: 'person', id: 1 } }])],
		[
			'more progress entries than the library keeps',
			withLibrary('progress', [...fullLibrary().progress, LIBRARY.progress[0]])
		]
	])('refuses a backup with %s', (_, json) => {
		expect(readBackup(json)).toEqual({ ok: false, error: { kind: 'invalid' } });
	});
});

describe('summarizeBackup', () => {
	it('tells when, by which device, and how many entries', () => {
		expect(summarizeBackup(backupText(MADE_AT))).toEqual({
			ok: true,
			value: { madeAt: at(MADE_AT), deviceId: THIS_DEVICE, progressCount: 2, watchlistCount: 1 }
		});
	});

	it('tells why a file is no backup', () => {
		expect(summarizeBackup('{}')).toEqual({ ok: false, error: { kind: 'notBackup' } });
	});
});
