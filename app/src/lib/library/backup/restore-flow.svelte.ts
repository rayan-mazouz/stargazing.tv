/**
 * A restore as the user goes through it (AGENTS.md, Backups): the chosen backup read and validated
 * in full, what it holds shown, then merge or replace; a replace first backs up the current library
 * when a folder is set up, and if that fails, the user may replace anyway. A restore that fails
 * unexpectedly says so. The dialog shows each step.
 * @module
 */

import type { Result } from '#lib/result.ts';
import type { Backup } from './backup-format.ts';
import {
	restoreBackup,
	type RestoreContext,
	type RestoreError,
	type RestoreMode,
	type RestoreReadError
} from './backup-restore.ts';

/** Why a restore failed: a {@link RestoreError}, or `failed` when it broke unexpectedly. */
export type RestoreFlowError = RestoreError | { readonly kind: 'failed' };

/** Where a restore stands. */
export type RestoreStep =
	| { readonly kind: 'closed' }
	| { readonly kind: 'reading' }
	| { readonly kind: 'unreadable'; readonly error: RestoreReadError }
	| { readonly kind: 'ready'; readonly backup: Backup }
	| { readonly kind: 'restoring'; readonly backup: Backup }
	| { readonly kind: 'failed'; readonly backup: Backup; readonly error: RestoreFlowError };

/** What a restore needs, beyond the library it changes. */
export interface RestoreFlowContext extends RestoreContext {
	/** Whether a folder is set up, so a replace backs up the current library first. */
	readonly canBackUpFirst: () => boolean;
	/** Called once a backup is restored. */
	readonly restored: () => void;
}

/** A restore, from reading the backup to applying it. */
export class RestoreFlow {
	// Raw: the backup goes on to IndexedDB, which can't store the proxies of a deep state.
	step: RestoreStep = $state.raw({ kind: 'closed' });

	readonly #context: RestoreFlowContext;
	/** Counts the restores started, so a read that ends after another one started is dropped. */
	#generation = 0;

	constructor(context: RestoreFlowContext) {
		this.#context = context;
	}

	/** Whether a replace backs up the current library first. */
	get backsUpFirst(): boolean {
		return this.#context.canBackUpFirst();
	}

	/** Starts restoring the backup `read` gives. */
	async open(read: () => Promise<Result<Backup, RestoreReadError>>): Promise<void> {
		const generation = ++this.#generation;
		this.step = { kind: 'reading' };
		const backup = await read();
		if (generation !== this.#generation) return;
		this.step = backup.ok
			? { kind: 'ready', backup: backup.value }
			: { kind: 'unreadable', error: backup.error };
	}

	/** Restores the backup read with `mode`; `backUpFirst: false` replaces without the backup first. */
	async restore(mode: RestoreMode, backUpFirst = true): Promise<void> {
		const step = this.step;
		if (step.kind !== 'ready' && step.kind !== 'failed') return;
		const { backup } = step;
		this.step = { kind: 'restoring', backup };
		let next: RestoreStep;
		try {
			const restored = await restoreBackup(
				{ backup, mode, backUpFirst: backUpFirst && this.#context.canBackUpFirst() },
				this.#context
			);
			next = restored.ok ? { kind: 'closed' } : { kind: 'failed', backup, error: restored.error };
		} catch {
			// A bug: the library is left as restoring left it, and the dialog says the restore
			// failed rather than sticking on "Restoring…".
			next = { kind: 'failed', backup, error: { kind: 'failed' } };
		}
		this.step = next;
		if (next.kind === 'closed') this.#context.restored();
	}

	/** Closes the dialog; a read still running is dropped. */
	close(): void {
		this.#generation++;
		if (this.step.kind !== 'restoring') this.step = { kind: 'closed' };
	}
}
