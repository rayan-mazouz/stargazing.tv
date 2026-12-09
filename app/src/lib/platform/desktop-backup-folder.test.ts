/**
 * Tests of the desktop app's backup folder as the app sees it: every answer of the shell validated,
 * a write made of its partial file then its rename, and a partial file left by a failure deleted.
 * @module
 */

import type { BackupOperation } from '@stargazing/bridge/contract';
import { describe, expect, it } from 'vitest';
import { failure, success } from '#lib/result.ts';
import { desktopBackupFolder } from './desktop-backup-folder.ts';

const NAME = 'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json';

/** A shell answering each operation with `answer`, recording them. */
function shellAnswering(answer: (operation: BackupOperation) => unknown) {
	const operations: BackupOperation[] = [];
	const folder = desktopBackupFolder({
		backups: (operation) => {
			operations.push(operation);
			return Promise.resolve(answer(operation));
		}
	});
	return { folder, operations };
}

describe('desktopBackupFolder', () => {
	it('hands back what the shell answers, validated', async () => {
		const { folder } = shellAnswering(() => ({ ok: true, value: [NAME, `${NAME}.partial`] }));
		expect(await folder.list()).toEqual(success([NAME, `${NAME}.partial`]));
	});

	it.each([
		['nothing', undefined],
		['a name that isn’t a backup’s', { ok: true, value: ['../secret'] }],
		['an unknown error', { ok: false, error: { kind: 'exploded' } }],
		['an extra field', { ok: true, value: [], extra: 1 }]
	])('takes %s for a failure', async (_, answer) => {
		const { folder } = shellAnswering(() => answer);
		expect(await folder.list()).toEqual(failure({ kind: 'failed' }));
	});

	it('passes the shell’s errors on', async () => {
		const { folder } = shellAnswering(() => ({ ok: false, error: { kind: 'folderMissing' } }));
		expect(await folder.read(NAME)).toEqual(failure({ kind: 'folderMissing' }));
	});

	it('describes the folder, or none picked', async () => {
		const { folder } = shellAnswering(() => ({
			ok: true,
			value: { kind: 'picked', name: '/home/me/Backups', problem: 'permissionDenied' }
		}));
		expect(await folder.describe()).toEqual(
			success({ kind: 'picked', name: '/home/me/Backups', problem: 'permissionDenied' })
		);
		const cancelled = shellAnswering(() => ({ ok: true }));
		expect(await cancelled.folder.pick()).toEqual(success(undefined));
	});

	it('writes the partial file, then commits it', async () => {
		const { folder, operations } = shellAnswering(() => ({ ok: true }));
		expect(await folder.write(NAME, '{}')).toEqual(success(undefined));
		expect(operations).toEqual([
			{ type: 'writeBackupPartial', name: NAME, text: '{}' },
			{ type: 'commitBackup', name: NAME }
		]);
	});

	it('deletes the partial file when writing or committing fails', async () => {
		for (const failing of ['writeBackupPartial', 'commitBackup']) {
			const { folder, operations } = shellAnswering((operation) =>
				operation.type === failing ? { ok: false, error: { kind: 'full' } } : { ok: true }
			);
			expect(await folder.write(NAME, '{}')).toEqual(failure({ kind: 'full' }));
			expect(operations.at(-1)).toEqual({ type: 'deleteBackup', name: `${NAME}.partial` });
		}
	});
});
