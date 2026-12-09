/**
 * The backup settings and status of this installation as the interface and the scheduler see them
 * (`backup-settings.ts`): read from the settings store when the app starts, saved on each change.
 * A new installation draws its device id and saves it at once. As with the rest of the library,
 * storage failures never stop the app, and a stored record that couldn't be read is never
 * overwritten until it is read again or the user resets it: until then, no backup is made, since
 * this device's id, and so its backups, would be unknown.
 * @module
 */

import type { Result } from '#lib/result.ts';
import type { StorageError } from '../library-database.ts';
import type { SettingsStore } from '../settings-state.svelte.ts';
import { mayWrite, type StorageStatus } from '../storage-status.ts';
import { readStoredRecord, storedRecord } from '../stored-record.ts';
import {
	BACKUP_SETTINGS_FORMAT,
	defaultBackupSettings,
	type BackupSettings
} from './backup-settings.ts';
import type { RandomBytes } from './device-id.ts';

/** The record's key in the settings store. */
const KEY = 'backups';

/** The backup settings of this installation. Create one with {@link BackupSettingsState.open}. */
export class BackupSettingsState {
	/** The settings and status: change them with {@link BackupSettingsState.update}. */
	current: BackupSettings = $state.raw(defaultBackupSettings());
	storage: StorageStatus = $state({ kind: 'saving' });

	readonly #store: SettingsStore | undefined;
	readonly #random: RandomBytes | undefined;
	/** Writes run one after another, so the last change is always the one stored. */
	#writes: Promise<void> = Promise.resolve();

	private constructor(store: SettingsStore | undefined, random: RandomBytes | undefined) {
		this.#store = store;
		this.#random = random;
		this.current = defaultBackupSettings(random);
	}

	/**
	 * The backup settings stored on the device; new ones (saved at once) when there are none, or
	 * kept in memory when there is no storage.
	 *
	 * @param opened The storage, as opening it went: the library database, or a fake one in tests.
	 * @param random The randomness a new device id is drawn from.
	 */
	static async open(
		opened: Result<SettingsStore, StorageError>,
		random?: RandomBytes
	): Promise<BackupSettingsState> {
		if (!opened.ok) {
			const state = new BackupSettingsState(undefined, random);
			state.storage = { kind: 'unavailable' };
			return state;
		}
		const state = new BackupSettingsState(opened.value, random);
		await state.#read(opened.value);
		return state;
	}

	/** Whether backups may be made: this device's id is the one stored. */
	get usable(): boolean {
		return mayWrite(this.storage);
	}

	/** Changes some settings, and saves them. */
	update(change: Partial<BackupSettings>): void {
		this.current = { ...this.current, ...change };
		this.#save();
	}

	/**
	 * Reads the stored record again after storage failed reading it, and saves again once it
	 * succeeds.
	 */
	async readAgain(): Promise<void> {
		const store = this.#store;
		if (store === undefined || this.storage.kind !== 'unread') return;
		await this.#read(store);
	}

	/**
	 * Replaces the stored record, which couldn't be read, with new settings and a new device id:
	 * this device's earlier backups then count as another device's, and rotation never deletes
	 * them.
	 */
	reset(): void {
		this.current = defaultBackupSettings(this.#random);
		if (!mayWrite(this.storage)) this.storage = { kind: 'saving' };
		this.#save();
	}

	async #read(store: SettingsStore): Promise<void> {
		const read = await store.readSettings(KEY);
		if (!read.ok) {
			this.storage = { kind: 'unread' };
			return;
		}
		if (read.value === undefined) {
			this.storage = { kind: 'saving' };
			this.#save();
			return;
		}
		const record = readStoredRecord(BACKUP_SETTINGS_FORMAT, read.value);
		if (!record.ok) {
			this.storage = { kind: 'unreadable', error: record.error };
			return;
		}
		this.current = record.value;
		this.storage = { kind: 'saving' };
	}

	#save(): void {
		const store = this.#store;
		if (store === undefined || !mayWrite(this.storage)) return;
		const record = storedRecord(BACKUP_SETTINGS_FORMAT, this.current);
		this.#writes = this.#writes.then(async () => {
			const written = await store.writeSettings(KEY, record);
			if (!mayWrite(this.storage)) return;
			this.storage = written.ok ? { kind: 'saving' } : { kind: 'failing', error: written.error };
		});
	}
}
