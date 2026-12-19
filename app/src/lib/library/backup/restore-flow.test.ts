/**
 * Tests of a restore as the user goes through it: a replace with a backup folder set up backs up
 * the current library first, so a folder that can't be used makes it fail visibly, and the user
 * may replace anyway; what is restored, merged or in place, is stored on the device; a restore
 * that throws ends in a failure the dialog shows.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { failure, success } from '#lib/result.ts';
import { at, listed, title } from '../fixtures/entries.ts';
import { LibraryState } from '../library-state.svelte.ts';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { SettingsState } from '../settings-state.svelte.ts';
import { backupOf } from './backup-format.ts';
import type { BackupOutcome } from './backups.svelte.ts';
import { OTHER_DEVICE } from './fixtures/backups.ts';
import { MemoryDatabase } from './fixtures/memory-database.ts';
import { RestoreFlow } from './restore-flow.svelte.ts';

const BACKUP = backupOf(
	{
		settings: DEFAULT_SETTINGS,
		progress: [],
		watchlist: [listed(title('tv', 1396), '2026-10-01T08:00:00.000Z')]
	},
	OTHER_DEVICE,
	at('2026-12-07T10:00:00.000Z')
);

async function flowWith(backUpNow: () => Promise<BackupOutcome>, hasFolder: boolean) {
	const database = new MemoryDatabase();
	const [library, settings] = await Promise.all([
		LibraryState.open(success(database)),
		SettingsState.open(success(database), [])
	]);
	const restored: string[] = [];
	const flow = new RestoreFlow({
		library,
		settings,
		backUpNow,
		canBackUpFirst: () => hasFolder,
		restored: () => {
			restored.push('restored');
		}
	});
	await flow.open(() => Promise.resolve(success(BACKUP)));
	return { flow, library, restored, database };
}

describe('RestoreFlow', () => {
	it('backs up first into a folder that can’t be used, fails, then replaces anyway', async () => {
		const attempts: string[] = [];
		const { flow, library, restored } = await flowWith(() => {
			attempts.push('backUpNow');
			return Promise.resolve(failure('permissionDenied'));
		}, true);
		expect(flow.backsUpFirst).toBe(true);
		await flow.restore('replace');
		expect(attempts).toEqual(['backUpNow']);
		expect(flow.step).toEqual({
			kind: 'failed',
			backup: BACKUP,
			error: { kind: 'safetyBackupFailed', problem: 'permissionDenied' }
		});
		expect(library.watchlist).toEqual([]);

		await flow.restore('replace', false);
		expect(attempts).toEqual(['backUpNow']);
		expect(flow.step).toEqual({ kind: 'closed' });
		expect(restored).toEqual(['restored']);
		expect(library.watchlist).toEqual([title('tv', 1396)]);
	});

	it('keeps what it restored on the device', async () => {
		for (const mode of ['merge', 'replace'] as const) {
			const { flow, library, database } = await flowWith(
				() => Promise.resolve(failure('noFolder')),
				false
			);
			await flow.restore(mode);
			// The writes queued after the restore run on the following turns.
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect([...database.entries.watchlist.keys()]).toEqual(['tv:1396']);
			expect(library.storage).toEqual({ kind: 'saving' });
		}
	});

	it('replaces without a backup first when no folder is set up', async () => {
		const attempts: string[] = [];
		const { flow, restored } = await flowWith(() => {
			attempts.push('backUpNow');
			return Promise.resolve(failure('noFolder'));
		}, false);
		await flow.restore('replace');
		expect(attempts).toEqual([]);
		expect(restored).toEqual(['restored']);
	});

	it('says the restore failed when it throws, never sticking on restoring', async () => {
		const { flow, library, restored } = await flowWith(
			() => Promise.reject(new Error('a bug')),
			true
		);
		await flow.restore('replace');
		expect(flow.step).toEqual({ kind: 'failed', backup: BACKUP, error: { kind: 'failed' } });
		expect(library.watchlist).toEqual([]);
		expect(restored).toEqual([]);
		flow.close();
		expect(flow.step).toEqual({ kind: 'closed' });
	});
});
