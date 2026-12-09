/**
 * The backup folder on desktop (`AGENTS.md`, Backups): the folder the user picks with the system's
 * folder picker, remembered in `backup-folder.json` in the app's data folder, and the operations
 * the app asks on it. Every operation takes a file name, never a path, and only a backup's name
 * (`@stargazing/bridge/backup-names`), so nothing outside the folder, and nothing in it but
 * backups and their partial files, is ever read, written or deleted. A folder that disappeared or
 * became unwritable is reported, never created again or replaced.
 *
 * A backup is written atomically: to its partial file (created anew, never through an existing
 * link, and flushed to the disk), then renamed to its final name. Reading refuses anything but a
 * regular file, never follows a link where the system allows it, and stops past the largest
 * backup.
 * @module
 */

import { constants } from 'node:fs';
import {
	access,
	lstat,
	open,
	readdir,
	readFile,
	rename,
	stat,
	unlink,
	writeFile
} from 'node:fs/promises';
import { join } from 'node:path';
import {
	isBackupName,
	isPartialBackupName,
	MAXIMUM_BACKUP_BYTES,
	partialNameOf
} from '@stargazing/bridge/backup-names';
import {
	MAXIMUM_LISTED_BACKUPS,
	type BackupFolderError,
	type BackupMessage,
	type BackupReply,
	type FolderDescription
} from '@stargazing/bridge/backups';
import * as v from 'valibot';

/** The file the folder's path is remembered in, in the app's data folder. */
const FOLDER_FILE = 'backup-folder.json';

/** The file's format name and version (`AGENTS.md`, Formats). */
const FOLDER_FORMAT = 'stargazing-backup-folder';
const FOLDER_VERSION = 0;

const folderFileSchema = v.strictObject({
	format: v.literal(FOLDER_FORMAT),
	version: v.literal(FOLDER_VERSION),
	path: v.pipe(v.string(), v.minLength(1), v.maxLength(4096))
});

/** Opens a file without following a final symbolic link, where the system supports it. */
const NO_FOLLOW = 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;

/** What the folder's operations need from the shell. */
export interface BackupFolderOptions {
	/** The app's data folder, where the picked folder's path is remembered. */
	readonly dataFolder: string;
	/** Shows the system's folder picker; the picked folder's path, `undefined` if cancelled. */
	readonly pickFolder: () => Promise<string | undefined>;
}

function ok<Value>(value: Value): BackupReply<Value> {
	return { ok: true, value };
}

function failed(kind: BackupFolderError['kind']): BackupReply<never> {
	return { ok: false, error: { kind } };
}

/** The error code of a Node file system error, if `error` is one. */
function codeOf(error: unknown): string | undefined {
	if (!(error instanceof Error)) return undefined;
	const code: unknown = Reflect.get(error, 'code');
	return typeof code === 'string' ? code : undefined;
}

/** The remembered folder's path, or `undefined` when none was picked (or the file is invalid). */
export async function readFolderPath(dataFolder: string): Promise<string | undefined> {
	let text: string;
	try {
		text = await readFile(join(dataFolder, FOLDER_FILE), 'utf8');
	} catch {
		return undefined;
	}
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return undefined;
	}
	const parsed = v.safeParse(folderFileSchema, json);
	return parsed.success ? parsed.output.path : undefined;
}

/** Remembers `path` as the backup folder, atomically. */
export async function writeFolderPath(dataFolder: string, path: string): Promise<void> {
	const file = join(dataFolder, FOLDER_FILE);
	const temporary = `${file}.partial`;
	await writeFile(
		temporary,
		JSON.stringify({ format: FOLDER_FORMAT, version: FOLDER_VERSION, path })
	);
	await rename(temporary, file);
}

/** Why the folder at `path` can't be used, if it can't. */
async function folderProblem(
	path: string
): Promise<'folderMissing' | 'permissionDenied' | undefined> {
	try {
		const folder = await stat(path);
		if (!folder.isDirectory()) return 'folderMissing';
	} catch (error) {
		return codeOf(error) === 'EACCES' || codeOf(error) === 'EPERM'
			? 'permissionDenied'
			: 'folderMissing';
	}
	try {
		await access(path, constants.R_OK | constants.W_OK);
		return undefined;
	} catch {
		return 'permissionDenied';
	}
}

/** The answer for an error an operation on the folder at `path` met. */
async function errorReply(path: string, error: unknown): Promise<BackupReply<never>> {
	switch (codeOf(error)) {
		case 'ENOSPC':
		case 'EDQUOT':
			return failed('full');
		case 'EACCES':
		case 'EPERM':
		case 'EROFS':
			return failed('permissionDenied');
		case 'ENOENT':
		case 'ENOTDIR':
			return failed((await folderProblem(path)) ?? 'notFound');
		case undefined:
		default:
			return failed('failed');
	}
}

/** The description of the folder at `path`. */
async function describe(path: string | undefined): Promise<FolderDescription> {
	if (path === undefined) return { kind: 'none' };
	const problem = await folderProblem(path);
	return problem === undefined
		? { kind: 'picked', name: path }
		: { kind: 'picked', name: path, problem };
}

/** The names of the backups and partial files in the folder at `path`, newest first. */
async function list(path: string): Promise<BackupReply<readonly string[]>> {
	try {
		const entries = await readdir(path, { withFileTypes: true });
		const names = entries
			.filter((entry) => entry.isFile())
			.map((entry) => entry.name)
			.filter((name) => isBackupName(name) || isPartialBackupName(name))
			.toSorted()
			.toReversed()
			.slice(0, MAXIMUM_LISTED_BACKUPS);
		return ok(names);
	} catch (error) {
		return errorReply(path, error);
	}
}

/** Writes `text` as the partial file of the backup `name`: created anew, and flushed. */
async function writePartial(
	path: string,
	name: string,
	text: string
): Promise<BackupReply<undefined>> {
	const bytes = Buffer.from(text, 'utf8');
	if (bytes.byteLength > MAXIMUM_BACKUP_BYTES) return failed('tooLarge');
	const file = join(path, partialNameOf(name));
	try {
		// A leftover partial file (or a link in its place) goes first: the new one is created
		// exclusively, so it is never written through a link to somewhere else.
		if (!(await removeEntry(file))) return failed('failed');
		const handle = await open(
			file,
			constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW
		);
		try {
			await handle.writeFile(bytes);
			await handle.sync();
		} finally {
			await handle.close();
		}
		return ok(undefined);
	} catch (error) {
		return errorReply(path, error);
	}
}

/**
 * Removes the file or link at `file`, if there is one. `false` when something else (a folder) is
 * there, which is left alone. Rejects with the file system's error.
 */
async function removeEntry(file: string): Promise<boolean> {
	let entry;
	try {
		entry = await lstat(file);
	} catch (error) {
		if (codeOf(error) === 'ENOENT') return true;
		throw error;
	}
	if (!entry.isFile() && !entry.isSymbolicLink()) return false;
	await unlink(file);
	return true;
}

/** Renames the backup `name`'s partial file to its final name. */
async function commit(path: string, name: string): Promise<BackupReply<undefined>> {
	try {
		await rename(join(path, partialNameOf(name)), join(path, name));
		return ok(undefined);
	} catch (error) {
		return errorReply(path, error);
	}
}

/** The text of the backup `name`: a regular file, at most {@link MAXIMUM_BACKUP_BYTES}. */
async function read(path: string, name: string): Promise<BackupReply<string>> {
	const file = join(path, name);
	try {
		const entry = await lstat(file);
		if (!entry.isFile()) return failed('notFound');
		if (entry.size > MAXIMUM_BACKUP_BYTES) return failed('tooLarge');
		const handle = await open(file, constants.O_RDONLY | NO_FOLLOW);
		let bytes: Buffer;
		try {
			// One byte more than allowed tells a file that grew since it was measured.
			const buffer = Buffer.alloc(MAXIMUM_BACKUP_BYTES + 1);
			let length = 0;
			for (;;) {
				const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
				if (bytesRead === 0) break;
				length += bytesRead;
				if (length > MAXIMUM_BACKUP_BYTES) return failed('tooLarge');
			}
			bytes = buffer.subarray(0, length);
		} finally {
			await handle.close();
		}
		return decode(bytes);
	} catch (error) {
		return errorReply(path, error);
	}
}

/** `bytes` as UTF-8 text; a file that isn't UTF-8 isn't a backup. */
function decode(bytes: Uint8Array): BackupReply<string> {
	try {
		return ok(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
	} catch {
		return failed('failed');
	}
}

/** Deletes the backup or partial file `name`, or the link in its place; never a folder. */
async function remove(path: string, name: string): Promise<BackupReply<undefined>> {
	const file = join(path, name);
	try {
		const entry = await lstat(file);
		if (!entry.isFile() && !entry.isSymbolicLink()) return failed('notFound');
		await unlink(file);
		return ok(undefined);
	} catch (error) {
		return errorReply(path, error);
	}
}

/**
 * The handler of the backup folder's messages: each message, already validated, gets its answer.
 * Never rejects: a failure is an answer.
 */
export function createBackupFolderHandler(
	options: BackupFolderOptions
): (message: BackupMessage) => Promise<BackupReply<unknown>> {
	return async (message) => {
		if (message.type === 'pickBackupFolder') return pick(options);
		const path = await readFolderPath(options.dataFolder);
		if (message.type === 'describeBackupFolder') return ok(await describe(path));
		if (path === undefined) return failed('noFolder');
		switch (message.type) {
			case 'listBackups':
				return list(path);
			case 'writeBackupPartial':
				return writePartial(path, message.name, message.text);
			case 'commitBackup':
				return commit(path, message.name);
			case 'readBackup':
				return read(path, message.name);
			case 'deleteBackup':
				return remove(path, message.name);
			default: {
				const unhandled: never = message;
				return unhandled;
			}
		}
	};
}

/** Shows the folder picker and remembers the folder picked. */
async function pick(
	options: BackupFolderOptions
): Promise<BackupReply<FolderDescription | undefined>> {
	let path: string | undefined;
	try {
		path = await options.pickFolder();
	} catch {
		return failed('failed');
	}
	if (path === undefined) return ok(undefined);
	try {
		await writeFolderPath(options.dataFolder, path);
	} catch {
		return failed('failed');
	}
	return ok(await describe(path));
}
