/**
 * The Backups section of the settings as a state class (AGENTS.md, Backups and What the interface
 * shows): the backup folder and what keeps it from being used, picking it, asking for the access
 * it lacks, the backups found in it (every device's, newest first, a page at a time, each with
 * its counts once read), deleting one, and reading one (or a picked file) to restore. Created by
 * the section when it shows; {@link BackupSection.close} stops its worker.
 * @module
 */

import { SvelteMap } from 'svelte/reactivity';
import { shellBackupFolder } from '#lib/platform/shell-backup-folder.ts';
import { failure, type Result } from '#lib/result.ts';
import { workerChecker } from './backup-checker.ts';
import type { BackupFolderError, FolderDescription, ShellBackupFolder } from './backup-folder.ts';
import type { Backup } from './backup-format.ts';
import {
	listedBackups,
	readFolderBackup,
	readPickedBackup,
	type ListedBackup,
	type RestoreReadError
} from './backup-restore.ts';
import type { BackupSummary } from './backup-summary.ts';
import type { Backups } from './backups.svelte.ts';

/** How many backups the list shows at first, and adds each time more are asked for. */
export const BACKUPS_PER_PAGE = 10;

/** The backup folder, as far as the section knows it. */
export type FolderState =
	| { readonly kind: 'loading' }
	/** Outside the shells: there is no backup folder. */
	| { readonly kind: 'unsupported' }
	| { readonly kind: 'described'; readonly description: FolderDescription }
	| { readonly kind: 'failed'; readonly error: BackupFolderError };

/** The backups found in the folder. */
export type ListingState =
	/** No folder to list. */
	| { readonly kind: 'none' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'listed'; readonly backups: readonly ListedBackup[] }
	| { readonly kind: 'failed'; readonly error: BackupFolderError };

/** What a listed backup holds, once read. */
export type SummaryState =
	| { readonly kind: 'loading' }
	| { readonly kind: 'read'; readonly summary: BackupSummary }
	| { readonly kind: 'unreadable'; readonly error: RestoreReadError };

/** Whether the folder `description` can be written. */
export function isWritable(description: FolderDescription): boolean {
	switch (description.kind) {
		case 'none':
			return false;
		case 'picked':
			return description.problem === undefined;
		case 'documents':
			return description.writeAccess === 'granted';
		default: {
			const unknownKind: never = description;
			return unknownKind;
		}
	}
}

/**
 * Whether a backup folder is set up, usable or not: unless it is known that there is none. A replace
 * then backs up the current library first, and a folder that can't be written makes that backup
 * fail where the user sees it, rather than skipping it.
 */
export function isFolderSetUp(folder: FolderState): boolean {
	switch (folder.kind) {
		case 'unsupported':
			return false;
		case 'described':
			return folder.description.kind !== 'none';
		case 'loading':
		case 'failed':
			return true;
		default: {
			const unknownKind: never = folder;
			return unknownKind;
		}
	}
}

/**
 * Whether automatic backups may be turned on (`on`) or off: on only while backups can be made
 * (`usable`: the folder can be written and this device's backup settings were read), off always, so
 * a folder that became unusable never keeps them on.
 */
export function mayTurnAutomatic(on: boolean, usable: boolean): boolean {
	return !on || usable;
}

/** The Backups section's state. */
export class BackupSection {
	folder: FolderState = $state({ kind: 'loading' });
	listing: ListingState = $state({ kind: 'none' });
	/** How many of the listed backups show. */
	shown = $state(BACKUPS_PER_PAGE);
	/** The listed backups read so far, by name. */
	readonly summaries = new SvelteMap<string, SummaryState>();

	/** Whether a backup folder is set up (see {@link isFolderSetUp}). */
	readonly hasFolder: boolean = $derived(isFolderSetUp(this.folder));
	/** Whether backups can be written into the folder as it is. */
	readonly writable: boolean = $derived(
		this.folder.kind === 'described' && isWritable(this.folder.description)
	);

	readonly #backups: Backups;
	readonly #checker = workerChecker();
	#shell: Promise<ShellBackupFolder | undefined> | undefined;
	#closed = false;

	constructor(backups: Backups) {
		this.#backups = backups;
		void this.refresh();
	}

	/** Describes the folder again, and lists it. */
	async refresh(): Promise<void> {
		const shell = await this.#folder();
		if (shell === undefined) {
			this.folder = { kind: 'unsupported' };
			return;
		}
		const described = await shell.describe();
		this.#describe(described);
		await this.#list(shell);
	}

	/** Lets the user pick the folder (or another one). */
	async pick(): Promise<void> {
		const shell = await this.#folder();
		if (shell === undefined) return;
		const picked = await shell.pick();
		if (!picked.ok) {
			this.folder = { kind: 'failed', error: picked.error };
			return;
		}
		// Cancelled: the folder stays as it was.
		if (picked.value === undefined) return;
		this.folder = { kind: 'described', description: picked.value };
		await this.#list(shell);
	}

	/**
	 * Asks for the access the `Documents/stargazing.tv/` folder lacks, then looks again for an
	 * earlier install's backup, which the app may now see.
	 */
	async requestAccess(): Promise<void> {
		const shell = await this.#folder();
		if (shell === undefined) return;
		this.#describe(await shell.requestAccess());
		await this.#list(shell);
		await this.#backups.lookForEarlierBackups();
	}

	/** Shows the next page of backups. */
	showMore(): void {
		this.shown += BACKUPS_PER_PAGE;
		void this.#summarizeShown();
	}

	/** Deletes the backup `name` (any device's: the user confirmed), then lists the folder again. */
	async delete(name: string): Promise<Result<undefined, BackupFolderError>> {
		const shell = await this.#folder();
		if (shell === undefined) return failure({ kind: 'noFolder' });
		const deleted = await shell.delete(name);
		await this.#list(shell);
		return deleted;
	}

	/** The backup `name` of the folder, validated in full. */
	async readBackup(name: string): Promise<Result<Backup, RestoreReadError>> {
		const shell = await this.#folder();
		if (shell === undefined) return failure({ kind: 'noFolder' });
		return readFolderBackup(shell, name);
	}

	/** The backup in a file the user picked, validated in full. */
	readFile(file: Blob): Promise<Result<Backup, RestoreReadError>> {
		return readPickedBackup(file);
	}

	/** Stops the worker that reads backups; nothing more is read. */
	close(): void {
		this.#closed = true;
		this.#checker.close();
	}

	#folder(): Promise<ShellBackupFolder | undefined> {
		this.#shell ??= shellBackupFolder();
		return this.#shell;
	}

	#describe(described: Result<FolderDescription, BackupFolderError>): void {
		this.folder = described.ok
			? { kind: 'described', description: described.value }
			: { kind: 'failed', error: described.error };
	}

	async #list(shell: ShellBackupFolder): Promise<void> {
		if (this.folder.kind !== 'described' || this.folder.description.kind === 'none') {
			this.listing = { kind: 'none' };
			return;
		}
		this.listing = { kind: 'loading' };
		const listed = await shell.list();
		this.listing = listed.ok
			? { kind: 'listed', backups: listedBackups(listed.value) }
			: { kind: 'failed', error: listed.error };
		await this.#summarizeShown();
	}

	/** Reads the backups shown that weren't read yet, one at a time. */
	async #summarizeShown(): Promise<void> {
		const shell = await this.#folder();
		if (shell === undefined || this.listing.kind !== 'listed') return;
		for (const backup of this.listing.backups.slice(0, this.shown)) {
			if (this.#closed) return;
			if (this.summaries.has(backup.name)) continue;
			this.summaries.set(backup.name, { kind: 'loading' });
			const read = await shell.read(backup.name);
			const summary = read.ok ? await this.#checker.summarize(read.value) : read;
			this.summaries.set(
				backup.name,
				summary.ok
					? { kind: 'read', summary: summary.value }
					: { kind: 'unreadable', error: summary.error }
			);
		}
	}
}
