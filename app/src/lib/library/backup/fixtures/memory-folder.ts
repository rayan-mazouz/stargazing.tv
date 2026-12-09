/**
 * An in-memory backup folder for tests: its files by name, its subfolders, every operation
 * recorded, and failures injected at any operation. Unlike the shells, it lists every entry, other
 * files and subfolders included, so tests check the backup module never relies on the shell's
 * filtering. Writing is atomic, as the shells' are: a failed write leaves the folder as it was.
 * @module
 */

import { failure, success, type Result } from '#lib/result.ts';
import type { BackupFolder, BackupFolderError } from '../backup-folder.ts';

/** An operation of the folder. */
export type FolderOperation = 'list' | 'write' | 'read' | 'delete';

/** Decides whether an operation fails, and how; `undefined` lets it succeed. */
export type FailureRule = (
	operation: FolderOperation,
	name: string | undefined
) => BackupFolderError | undefined;

/** A backup folder in memory. */
export class MemoryFolder implements BackupFolder {
	readonly files = new Map<string, string>();
	readonly subfolders = new Set<string>();
	readonly operations: { readonly operation: FolderOperation; readonly name?: string }[] = [];
	/** Whether an operation fails. */
	fail: FailureRule = () => undefined;
	/** Changes the text a write stores, to simulate storage that corrupts what it is given. */
	corrupt: (text: string) => string = (text) => text;

	constructor(files: Readonly<Record<string, string>> = {}, subfolders: readonly string[] = []) {
		for (const [name, text] of Object.entries(files)) this.files.set(name, text);
		for (const name of subfolders) this.subfolders.add(name);
	}

	/** The names of the files, sorted. */
	names(): readonly string[] {
		return [...this.files.keys()].toSorted();
	}

	/** The names deleted, in order. */
	deleted(): readonly string[] {
		return this.operations.flatMap((entry) =>
			entry.operation === 'delete' && entry.name !== undefined ? [entry.name] : []
		);
	}

	list(): Promise<Result<readonly string[], BackupFolderError>> {
		this.operations.push({ operation: 'list' });
		const error = this.fail('list', undefined);
		if (error !== undefined) return Promise.resolve(failure(error));
		return Promise.resolve(success([...this.files.keys(), ...this.subfolders]));
	}

	write(name: string, text: string): Promise<Result<undefined, BackupFolderError>> {
		this.operations.push({ operation: 'write', name });
		const error = this.fail('write', name);
		if (error !== undefined) return Promise.resolve(failure(error));
		this.files.set(name, this.corrupt(text));
		return Promise.resolve(success(undefined));
	}

	read(name: string): Promise<Result<string, BackupFolderError>> {
		this.operations.push({ operation: 'read', name });
		const error = this.fail('read', name);
		if (error !== undefined) return Promise.resolve(failure(error));
		const text = this.files.get(name);
		return Promise.resolve(text === undefined ? failure({ kind: 'notFound' }) : success(text));
	}

	delete(name: string): Promise<Result<undefined, BackupFolderError>> {
		this.operations.push({ operation: 'delete', name });
		const error = this.fail('delete', name);
		if (error !== undefined) return Promise.resolve(failure(error));
		if (this.subfolders.has(name)) return Promise.resolve(failure({ kind: 'failed' }));
		if (!this.files.delete(name)) return Promise.resolve(failure({ kind: 'notFound' }));
		return Promise.resolve(success(undefined));
	}
}
