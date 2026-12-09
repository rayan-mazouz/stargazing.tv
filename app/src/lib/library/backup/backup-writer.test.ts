/**
 * Tests of writing a backup, with a failure injected at each step: the library is never changed,
 * an earlier backup is never lost, a backup that fails its check is deleted, and rotation runs
 * only after a backup that checked out.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { fixedClock } from '#lib/clock.ts';
import { at } from '../fixtures/entries.ts';
import { directChecker } from './backup-checker.ts';
import type { BackupFolderError } from './backup-folder.ts';
import { writeBackup } from './backup-writer.ts';
import { backupText, LIBRARY, OTHER_DEVICE, THIS_DEVICE } from './fixtures/backups.ts';
import { MemoryFolder, type FolderOperation } from './fixtures/memory-folder.ts';

const NAME = 'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json';
const EARLIER = 'stargazing-backup-2026-12-06T12-00-00Z-0a1b2c3d.json';
const OLDEST = 'stargazing-backup-2026-12-05T12-00-00Z-0a1b2c3d.json';
const OTHERS = 'stargazing-backup-2026-12-01T12-00-00Z-zzzzzzzz.json';

/** A folder with two earlier backups of this device and one of another device. */
function folderWithEarlierBackups(): MemoryFolder {
	return new MemoryFolder({
		[OLDEST]: backupText('2026-12-05T12:00:00.000Z'),
		[EARLIER]: backupText('2026-12-06T12:00:00.000Z'),
		[OTHERS]: backupText('2026-12-01T12:00:00.000Z', OTHER_DEVICE)
	});
}

async function write(folder: MemoryFolder, keep = 2) {
	const library = structuredClone(LIBRARY);
	const result = await writeBackup(
		{ library, deviceId: THIS_DEVICE, keep },
		{
			folder,
			checker: directChecker,
			clock: fixedClock('2026-12-07T12:00:00.250Z'),
			yieldNow: () => Promise.resolve()
		}
	);
	// Writing a backup never changes the library.
	expect(library).toEqual(LIBRARY);
	return result;
}

/** Fails `operation`, for the file `name` if given, with `error`. */
function failing(
	operation: FolderOperation,
	error: BackupFolderError,
	name?: string
): (asked: FolderOperation, askedName: string | undefined) => BackupFolderError | undefined {
	return (asked, askedName) =>
		asked === operation && (name === undefined || askedName === name) ? error : undefined;
}

describe('writeBackup', () => {
	it('writes the backup, checks it, then rotates', async () => {
		const folder = folderWithEarlierBackups();
		const result = await write(folder);
		expect(result).toEqual({
			ok: true,
			value: {
				name: NAME,
				madeAt: at('2026-12-07T12:00:00.250Z'),
				summary: {
					madeAt: at('2026-12-07T12:00:00.250Z'),
					deviceId: THIS_DEVICE,
					progressCount: 2,
					watchlistCount: 1
				},
				rotationFailed: false
			}
		});
		expect(folder.files.get(NAME)).toBe(backupText('2026-12-07T12:00:00.250Z'));
		expect(folder.names()).toEqual([OTHERS, EARLIER, NAME]);
		expect(folder.operations.map((entry) => entry.operation)).toEqual([
			'write',
			'read',
			'list',
			'delete'
		]);
	});

	it.each<BackupFolderError>([
		{ kind: 'folderMissing' },
		{ kind: 'permissionDenied' },
		{ kind: 'full' },
		{ kind: 'noFolder' },
		{ kind: 'failed' }
	])('reports a write that fails ($kind), and changes nothing', async (error) => {
		const folder = folderWithEarlierBackups();
		folder.fail = failing('write', error);
		expect(await write(folder)).toEqual({ ok: false, error });
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER]);
		expect(folder.deleted()).toEqual([]);
	});

	it('deletes a backup that can’t be read back, and keeps the earlier ones', async () => {
		const folder = folderWithEarlierBackups();
		folder.fail = failing('read', { kind: 'permissionDenied' }, NAME);
		expect(await write(folder)).toEqual({ ok: false, error: { kind: 'permissionDenied' } });
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER]);
		expect(folder.deleted()).toEqual([NAME]);
	});

	it('deletes a backup read back missing or too large, as a failed check', async () => {
		for (const kind of ['notFound', 'tooLarge'] as const) {
			const folder = folderWithEarlierBackups();
			folder.fail = failing('read', { kind }, NAME);
			expect(await write(folder)).toEqual({ ok: false, error: { kind: 'verificationFailed' } });
			expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER]);
		}
	});

	it('deletes a backup the storage changed, and keeps the earlier ones', async () => {
		const folder = folderWithEarlierBackups();
		folder.corrupt = (text) => text.slice(0, -10);
		expect(await write(folder)).toEqual({ ok: false, error: { kind: 'verificationFailed' } });
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER]);
	});

	it('deletes a backup read back unchanged that fails validation', async () => {
		const folder = folderWithEarlierBackups();
		const result = await writeBackup(
			{ library: LIBRARY, deviceId: THIS_DEVICE, keep: 2 },
			{
				folder,
				checker: {
					summarize: () => Promise.resolve({ ok: false, error: { kind: 'invalid' } }),
					close: () => undefined
				},
				clock: fixedClock('2026-12-07T12:00:00.000Z'),
				yieldNow: () => Promise.resolve()
			}
		);
		expect(result).toEqual({ ok: false, error: { kind: 'verificationFailed' } });
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER]);
	});

	it('reports a failed check even when deleting the backup fails too, and rotates nothing', async () => {
		const folder = folderWithEarlierBackups();
		folder.corrupt = (text) => `${text} `;
		folder.fail = failing('delete', { kind: 'permissionDenied' });
		expect(await write(folder)).toEqual({ ok: false, error: { kind: 'verificationFailed' } });
		expect(folder.deleted()).toEqual([NAME]);
		expect(folder.operations.some((entry) => entry.operation === 'list')).toBe(false);
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER, NAME].toSorted());
	});

	it('keeps a backup that checked out when rotation can’t list the folder', async () => {
		const folder = folderWithEarlierBackups();
		folder.fail = failing('list', { kind: 'failed' });
		const result = await write(folder);
		expect(result.ok && result.value.rotationFailed).toBe(true);
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER, NAME].toSorted());
	});

	it('keeps a backup that checked out when rotation can’t delete', async () => {
		const folder = folderWithEarlierBackups();
		folder.fail = failing('delete', { kind: 'permissionDenied' });
		const result = await write(folder, 1);
		expect(result.ok && result.value.rotationFailed).toBe(true);
		expect(folder.names()).toEqual([OTHERS, OLDEST, EARLIER, NAME].toSorted());
	});
});
