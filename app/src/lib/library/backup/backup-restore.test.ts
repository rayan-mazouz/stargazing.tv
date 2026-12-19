/**
 * Tests of restore: the backups listed, reading a backup from the folder or a picked file, and
 * applying another device's backup by merge or replace, which keeps every device-local setting
 * (AGENTS.md, Device-local settings) and backs up the current library before a replace.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { failure, success } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { at, episode, listed, movie, progress, title } from '../fixtures/entries.ts';
import { LibraryState } from '../library-state.svelte.ts';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { SettingsState } from '../settings-state.svelte.ts';
import { backupOf } from './backup-format.ts';
import {
	listedBackups,
	readFolderBackup,
	readPickedBackup,
	restoreBackup,
	type RestoreRequest
} from './backup-restore.ts';
import { BackupSettingsState } from './backup-settings-state.svelte.ts';
import type { BackupOutcome } from './backups.svelte.ts';
import { backupMade, backupText, LIBRARY, OTHER_DEVICE, THIS_DEVICE } from './fixtures/backups.ts';
import { MemoryDatabase } from './fixtures/memory-database.ts';
import { MemoryFolder } from './fixtures/memory-folder.ts';

const OTHER_BACKUP = backupOf(
	{
		settings: { ...DEFAULT_SETTINGS, showAdult: true, seekStep: 5 },
		progress: [
			progress(movie(550), { position: 2000, changedAt: '2026-12-07T09:00:00.000Z' }),
			progress(movie(603), { position: 100, changedAt: '2026-12-01T09:00:00.000Z' })
		],
		watchlist: [listed(title('tv', 1396), '2026-10-01T08:00:00.000Z')]
	},
	OTHER_DEVICE,
	at('2026-12-07T10:00:00.000Z')
);

/** This device's library ({@link LIBRARY}), with device-local settings set away from defaults. */
async function thisDevice() {
	const database = new MemoryDatabase();
	const [library, settings, backupSettings] = await Promise.all([
		LibraryState.open(success(database)),
		SettingsState.open(success(database), []),
		BackupSettingsState.open(success(database))
	]);
	library.replace(LIBRARY);
	settings.update(LIBRARY.settings);
	settings.setScreenBorder('top', 4);
	settings.setScreenBorder('left', 2);
	settings.checkScreenBorder();
	settings.welcome();
	settings.rememberVolume(0.3, true);
	settings.rememberReducedVisualEffects();
	backupSettings.update({ automatic: true, frequency: 'weekly', keep: 3 });
	// Lets the writes queued above reach the database.
	await new Promise((resolve) => setTimeout(resolve, 0));
	const safetyBackups: string[] = [];
	const context = {
		library,
		settings,
		backUpNow: (): Promise<BackupOutcome> => {
			safetyBackups.push('made');
			return Promise.resolve(failure('folderMissing'));
		}
	};
	return { database, library, settings, backupSettings, context, safetyBackups };
}

/** The device-local settings of `device`, which a restore must keep. */
function deviceLocal({ settings, backupSettings }: Awaited<ReturnType<typeof thisDevice>>) {
	return {
		screenBorder: settings.screenBorder,
		screenBorderChecked: settings.screenBorderChecked,
		welcomed: settings.welcomed,
		volume: settings.volume,
		muted: settings.muted,
		visualEffectsReducedByWatch: settings.visualEffectsReducedByWatch,
		backups: backupSettings.current
	};
}

const DEVICE_LOCAL = {
	screenBorder: { top: 4, bottom: 0, left: 2, right: 0 },
	screenBorderChecked: true,
	welcomed: true,
	volume: 0.3,
	muted: true,
	visualEffectsReducedByWatch: true
};

describe('listedBackups', () => {
	it('lists every device’s backups newest first, without partial files or other names', () => {
		const names = [
			'stargazing-backup-2026-12-05T12-00-00Z-0a1b2c3d.json',
			'stargazing-backup-2026-12-07T12-00-00Z-zzzzzzzz.json',
			'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json',
			'stargazing-backup-2026-12-08T12-00-00Z-0a1b2c3d.json.partial',
			'notes.txt'
		];
		expect(listedBackups(names)).toEqual([
			{ name: names[1], madeAt: at('2026-12-07T12:00:00.000Z'), deviceId: OTHER_DEVICE },
			{ name: names[2], madeAt: at('2026-12-07T12:00:00.000Z'), deviceId: THIS_DEVICE },
			{ name: names[0], madeAt: at('2026-12-05T12:00:00.000Z'), deviceId: THIS_DEVICE }
		]);
	});
});

describe('reading a backup', () => {
	it('reads and validates a backup of the folder', async () => {
		const name = 'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json';
		const folder = new MemoryFolder({ [name]: backupText('2026-12-07T12:00:00.000Z') });
		expect(await readFolderBackup(folder, name)).toEqual(
			success(backupMade('2026-12-07T12:00:00.000Z'))
		);
		expect(await readFolderBackup(folder, 'missing')).toEqual(failure({ kind: 'notFound' }));
	});

	it('reads a picked file, refusing one past the size cap unread', async () => {
		const text = backupText('2026-12-07T12:00:00.000Z');
		expect(await readPickedBackup(new Blob([text]))).toEqual(
			success(backupMade('2026-12-07T12:00:00.000Z'))
		);
		const huge = new Blob([new Uint8Array(8 * 1024 * 1024 + 1)]);
		expect(await readPickedBackup(huge)).toEqual(failure({ kind: 'tooLarge' }));
		expect(
			await readPickedBackup(new Blob(['{"format":"stargazing.backup","version":1}']))
		).toEqual(failure({ kind: 'otherVersion', found: 1, expected: 0 }));
	});
});

describe('restoreBackup', () => {
	it('merges another device’s backup by the merge rule, keeping device-local settings', async () => {
		const device = await thisDevice();
		const before = deviceLocal(device);
		const request: RestoreRequest = { backup: OTHER_BACKUP, mode: 'merge', backUpFirst: true };
		expect(await restoreBackup(request, device.context)).toEqual(success(undefined));
		const entries = device.library.entries();
		expect(entries.progress).toHaveLength(3);
		// The backup's movie 550 changed later than this device's, so it wins.
		expect(device.library.progressOf(movie(550))?.position).toBe(seconds(2000));
		expect(device.library.progressOf(episode(1399, 1, 2))?.watched).toBe(true);
		expect(device.library.progressOf(movie(603))?.position).toBe(seconds(100));
		// The title on both watchlists keeps the earlier date.
		expect(entries.watchlist).toEqual([listed(title('tv', 1396), '2026-10-01T08:00:00.000Z')]);
		expect(device.settings.librarySettings()).toEqual(OTHER_BACKUP.library.settings);
		expect(deviceLocal(device)).toEqual(before);
		expect(deviceLocal(device)).toMatchObject(DEVICE_LOCAL);
		// No backup first for a merge.
		expect(device.safetyBackups).toEqual([]);
	});

	it('replaces the library with another device’s backup, keeping device-local settings', async () => {
		const device = await thisDevice();
		const before = deviceLocal(device);
		const request: RestoreRequest = { backup: OTHER_BACKUP, mode: 'replace', backUpFirst: false };
		expect(await restoreBackup(request, device.context)).toEqual(success(undefined));
		expect(device.library.entries()).toEqual({
			progress: OTHER_BACKUP.library.progress,
			watchlist: OTHER_BACKUP.library.watchlist
		});
		expect(device.library.progressOf(episode(1399, 1, 2))).toBeUndefined();
		expect(device.settings.librarySettings()).toEqual(OTHER_BACKUP.library.settings);
		expect(deviceLocal(device)).toEqual(before);
		expect(device.backupSettings.current.deviceId).not.toBe(OTHER_DEVICE);
	});

	it('stores what it restored on the device, and leaves the device records alone', async () => {
		const device = await thisDevice();
		const deviceRecord = device.database.records.get('device');
		const backupsRecord = device.database.records.get('backups');
		await restoreBackup(
			{ backup: OTHER_BACKUP, mode: 'replace', backUpFirst: false },
			device.context
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect([...device.database.entries.progress.keys()].toSorted()).toEqual([
			'movie:550',
			'movie:603'
		]);
		expect(device.database.records.get('device')).toEqual(deviceRecord);
		expect(device.database.records.get('backups')).toEqual(backupsRecord);
	});

	it('backs up the current library before a replace, and stops if that fails', async () => {
		const device = await thisDevice();
		const request: RestoreRequest = { backup: OTHER_BACKUP, mode: 'replace', backUpFirst: true };
		expect(await restoreBackup(request, device.context)).toEqual(
			failure({ kind: 'safetyBackupFailed', problem: 'folderMissing' })
		);
		expect(device.safetyBackups).toEqual(['made']);
		expect(device.library.entries().progress).toEqual(LIBRARY.progress);
	});

	it('refuses to merge into a library that couldn’t be read, but replaces it', async () => {
		const database = new MemoryDatabase();
		database.entries.progress.set('movie:550', { format: 'stargazing.progress', version: 9 });
		const [library, settings] = await Promise.all([
			LibraryState.open(success(database)),
			SettingsState.open(success(database), [])
		]);
		const context = {
			library,
			settings,
			backUpNow: () => Promise.resolve(failure('noFolder' as const))
		};
		expect(
			await restoreBackup({ backup: OTHER_BACKUP, mode: 'merge', backUpFirst: false }, context)
		).toEqual(failure({ kind: 'libraryUnread' }));
		expect(database.entries.progress.get('movie:550')).toEqual({
			format: 'stargazing.progress',
			version: 9
		});
		expect(
			await restoreBackup({ backup: OTHER_BACKUP, mode: 'replace', backUpFirst: false }, context)
		).toEqual(success(undefined));
		expect(library.storage).toEqual({ kind: 'saving' });
	});

	it('refuses while the settings couldn’t be read', async () => {
		const database = new MemoryDatabase();
		const library = await LibraryState.open(success(database));
		database.failReads = true;
		const settings = await SettingsState.open(success(database), []);
		const context = {
			library,
			settings,
			backUpNow: () => Promise.resolve(failure('noFolder' as const))
		};
		expect(
			await restoreBackup({ backup: OTHER_BACKUP, mode: 'replace', backUpFirst: false }, context)
		).toEqual(failure({ kind: 'settingsUnread' }));
	});
});
