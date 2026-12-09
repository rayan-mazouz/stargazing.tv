/**
 * Tests of the backup folder's operations over a temporary folder: the folder remembered, the
 * names listed, atomic writes, reading with its cap, deleting, and that nothing outside the folder,
 * nothing but a backup's file, and no folder or link target is ever touched.
 * @module
 */

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAXIMUM_BACKUP_BYTES } from '@stargazing/bridge/backup-names';
import { backupMessageSchema, type BackupMessage } from '@stargazing/bridge/backups';
import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackupFolderHandler, readFolderPath } from './backup-folder.ts';

const NAME = 'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json';
const OTHER = 'stargazing-backup-2026-12-06T12-00-00Z-zzzzzzzz.json';

let root: string;
let data: string;
let folder: string;
let picked: string | undefined;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'stargazing-backups-'));
	data = join(root, 'data');
	folder = join(root, 'Backups');
	mkdirSync(data);
	mkdirSync(folder);
	picked = folder;
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const handle = createBackupFolderHandler({
	get dataFolder() {
		return data;
	},
	pickFolder: () => Promise.resolve(picked)
});

/** Sends `message` (with the bridge's version) as the page would, validated as the main process does. */
function send(message: Record<string, unknown>) {
	const parsed: BackupMessage = v.parse(backupMessageSchema, { ...message, version: 0 });
	return handle(parsed);
}

async function pickFolder(): Promise<void> {
	expect(await send({ type: 'pickBackupFolder' })).toEqual({
		ok: true,
		value: { kind: 'picked', name: folder }
	});
}

describe('the backup folder', () => {
	it('has none until the user picks one, and remembers it', async () => {
		expect(await send({ type: 'describeBackupFolder' })).toEqual({
			ok: true,
			value: { kind: 'none' }
		});
		expect(await send({ type: 'listBackups' })).toEqual({
			ok: false,
			error: { kind: 'noFolder' }
		});
		await pickFolder();
		expect(await readFolderPath(data)).toBe(folder);
		expect(JSON.parse(readFileSync(join(data, 'backup-folder.json'), 'utf8'))).toEqual({
			format: 'stargazing-backup-folder',
			version: 0,
			path: folder
		});
	});

	it('keeps the folder when the user cancels the picker', async () => {
		await pickFolder();
		picked = undefined;
		expect(await send({ type: 'pickBackupFolder' })).toEqual({ ok: true, value: undefined });
		expect(await readFolderPath(data)).toBe(folder);
	});

	it('reports a folder that disappeared, and never creates it again', async () => {
		await pickFolder();
		rmSync(folder, { recursive: true });
		expect(await send({ type: 'describeBackupFolder' })).toEqual({
			ok: true,
			value: { kind: 'picked', name: folder, problem: 'folderMissing' }
		});
		expect(await send({ type: 'writeBackupPartial', name: NAME, text: '{}' })).toEqual({
			ok: false,
			error: { kind: 'folderMissing' }
		});
		expect(existsSync(folder)).toBe(false);
	});

	it('ignores a remembered folder file that is invalid', async () => {
		writeFileSync(
			join(data, 'backup-folder.json'),
			'{"format":"stargazing-backup-folder","version":1,"path":"/"}'
		);
		expect(await readFolderPath(data)).toBeUndefined();
	});
});

describe('writing and reading', () => {
	it('writes the partial file, then renames it to the backup', async () => {
		await pickFolder();
		expect(await send({ type: 'writeBackupPartial', name: NAME, text: '{"é":1}' })).toEqual({
			ok: true,
			value: undefined
		});
		expect(readdirSync(folder)).toEqual([`${NAME}.partial`]);
		expect(await send({ type: 'commitBackup', name: NAME })).toEqual({
			ok: true,
			value: undefined
		});
		expect(readdirSync(folder)).toEqual([NAME]);
		expect(await send({ type: 'readBackup', name: NAME })).toEqual({ ok: true, value: '{"é":1}' });
	});

	it('replaces a leftover partial file, and never writes through a link', async () => {
		await pickFolder();
		const outside = join(root, 'outside.txt');
		writeFileSync(outside, 'untouched');
		symlinkSync(outside, join(folder, `${NAME}.partial`));
		expect((await send({ type: 'writeBackupPartial', name: NAME, text: 'new' })).ok).toBe(true);
		expect(readFileSync(outside, 'utf8')).toBe('untouched');
		expect(readFileSync(join(folder, `${NAME}.partial`), 'utf8')).toBe('new');
	});

	it('never reads through a link, nor a folder named like a backup', async () => {
		await pickFolder();
		const outside = join(root, 'outside.json');
		writeFileSync(outside, '{"secret":true}');
		symlinkSync(outside, join(folder, NAME));
		mkdirSync(join(folder, OTHER));
		expect(await send({ type: 'readBackup', name: NAME })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
		expect(await send({ type: 'readBackup', name: OTHER })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});

	it('refuses to read a file past the largest backup', async () => {
		await pickFolder();
		writeFileSync(join(folder, NAME), Buffer.alloc(MAXIMUM_BACKUP_BYTES + 1, 32));
		expect(await send({ type: 'readBackup', name: NAME })).toEqual({
			ok: false,
			error: { kind: 'tooLarge' }
		});
	});

	it('refuses to write more than the largest backup, in bytes', async () => {
		await pickFolder();
		// Two bytes each in UTF-8: within the limit in characters, over it in bytes.
		const text = 'é'.repeat(MAXIMUM_BACKUP_BYTES / 2 + 1);
		expect(await send({ type: 'writeBackupPartial', name: NAME, text })).toEqual({
			ok: false,
			error: { kind: 'tooLarge' }
		});
		expect(readdirSync(folder)).toEqual([]);
	});

	it('reports a missing backup', async () => {
		await pickFolder();
		expect(await send({ type: 'readBackup', name: NAME })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
		expect(await send({ type: 'commitBackup', name: NAME })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
	});

	it('reports a file that isn’t UTF-8 as a failure', async () => {
		await pickFolder();
		writeFileSync(join(folder, NAME), Buffer.from([0xff, 0xfe, 0x00]));
		expect(await send({ type: 'readBackup', name: NAME })).toEqual({
			ok: false,
			error: { kind: 'failed' }
		});
	});
});

describe('listing and deleting', () => {
	it('lists only the backups and partial files, newest first, no folders or links', async () => {
		await pickFolder();
		for (const name of [NAME, OTHER, `${NAME}.partial`, 'notes.txt', `${NAME}.bak`]) {
			writeFileSync(join(folder, name), '{}');
		}
		mkdirSync(join(folder, 'stargazing-backup-2026-12-08T12-00-00Z-0a1b2c3d.json'));
		symlinkSync(
			join(root, 'nowhere'),
			join(folder, 'stargazing-backup-2026-12-09T12-00-00Z-0a1b2c3d.json')
		);
		expect(await send({ type: 'listBackups' })).toEqual({
			ok: true,
			value: [`${NAME}.partial`, NAME, OTHER]
		});
	});

	it('deletes a backup or a partial file, and nothing else', async () => {
		await pickFolder();
		writeFileSync(join(folder, NAME), '{}');
		writeFileSync(join(folder, `${NAME}.partial`), '{}');
		mkdirSync(join(folder, OTHER));
		expect(await send({ type: 'deleteBackup', name: `${NAME}.partial` })).toEqual({
			ok: true,
			value: undefined
		});
		expect(await send({ type: 'deleteBackup', name: NAME })).toEqual({
			ok: true,
			value: undefined
		});
		expect(await send({ type: 'deleteBackup', name: OTHER })).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});
		expect(readdirSync(folder)).toEqual([OTHER]);
	});

	it('deletes a link named like a backup, never what it points to', async () => {
		await pickFolder();
		const outside = join(root, 'outside.json');
		writeFileSync(outside, 'untouched');
		symlinkSync(outside, join(folder, NAME));
		expect((await send({ type: 'deleteBackup', name: NAME })).ok).toBe(true);
		expect(readFileSync(outside, 'utf8')).toBe('untouched');
	});
});

describe('the messages', () => {
	it.each([
		'../stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json',
		'notes.txt',
		'/etc/passwd',
		`${NAME}.partial`,
		`sub/${NAME}`
	])('refuse to read %j', (name) => {
		expect(v.safeParse(backupMessageSchema, { type: 'readBackup', version: 0, name }).success).toBe(
			false
		);
	});

	it('refuse another version, or a path in place of a name', () => {
		expect(
			v.safeParse(backupMessageSchema, { type: 'readBackup', version: 1, name: NAME }).success
		).toBe(false);
		expect(
			v.safeParse(backupMessageSchema, {
				type: 'readBackup',
				version: 0,
				name: NAME,
				path: '/tmp'
			}).success
		).toBe(false);
	});
});
