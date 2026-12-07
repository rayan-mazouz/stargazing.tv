/**
 * The settings as the interface sees them: a state class read from the library database when the
 * app starts, saving every change. Storage failures never stop the app: the settings then live in
 * memory, and {@link SettingsState.storage} tells the shell which notice to show (AGENTS.md,
 * Library). Settings stored by another version of the app aren't overwritten until the user
 * resets them, so a backup can still be restored over them.
 * @module
 */

import { createContext } from 'svelte';
import type { ContentFilters } from '#lib/catalog/content-rules.ts';
import { LibraryDatabase, type SettingsRecordKey, type StorageError } from './library-database.ts';
import {
	DEFAULT_DEVICE_SETTINGS,
	DEFAULT_SETTINGS,
	DEVICE_SETTINGS_FORMAT,
	SETTINGS_FORMAT,
	type DeviceSettings,
	type Settings
} from './settings.ts';
import {
	readStoredRecord,
	storedRecord,
	type RecordFormat,
	type StoredDataError
} from './stored-record.ts';

/** Whether the settings are saved, and why not when they aren't. */
export type SettingsStorage =
	| { readonly kind: 'saving' }
	/** No storage: changes last until the app closes. */
	| { readonly kind: 'unavailable' }
	/** The last write failed; the next change tries again. */
	| { readonly kind: 'failing'; readonly error: StorageError }
	/** The stored settings can't be read; nothing is saved until the user resets them. */
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

/** What reading one stored record gave. */
type Loaded<Value> =
	| { readonly kind: 'value'; readonly value: Value }
	| { readonly kind: 'storageError' }
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

async function load<Value>(
	database: LibraryDatabase,
	key: SettingsRecordKey,
	format: RecordFormat<Value>,
	defaults: Value
): Promise<Loaded<Value>> {
	const read = await database.readSettings(key);
	if (!read.ok) return { kind: 'storageError' };
	if (read.value === undefined) return { kind: 'value', value: defaults };
	const record = readStoredRecord(format, read.value);
	return record.ok
		? { kind: 'value', value: record.value }
		: { kind: 'unreadable', error: record.error };
}

/** The app's settings. Create one with {@link SettingsState.open} and share it by context. */
export class SettingsState {
	showAdult = $state(DEFAULT_SETTINGS.showAdult);
	showSoftcore = $state(DEFAULT_SETTINGS.showSoftcore);
	showSpecials = $state(DEFAULT_SETTINGS.showSpecials);
	visualEffects = $state(DEFAULT_SETTINGS.visualEffects);
	visualEffectsReducedByWatch = $state(DEFAULT_DEVICE_SETTINGS.visualEffectsReducedByWatch);
	storage: SettingsStorage = $state({ kind: 'saving' });

	readonly #database: LibraryDatabase | undefined;
	/** Writes run one after another, so the last change is always the one stored. */
	#writes: Promise<void> = Promise.resolve();

	private constructor(database: LibraryDatabase | undefined) {
		this.#database = database;
	}

	/** The settings stored on the device, or the defaults when there are none or no storage. */
	static async open(): Promise<SettingsState> {
		const opened = await LibraryDatabase.open();
		if (!opened.ok) {
			const state = new SettingsState(undefined);
			state.storage = { kind: 'unavailable' };
			return state;
		}
		const state = new SettingsState(opened.value);
		const [settings, device] = await Promise.all([
			load(opened.value, 'settings', SETTINGS_FORMAT, DEFAULT_SETTINGS),
			load(opened.value, 'device', DEVICE_SETTINGS_FORMAT, DEFAULT_DEVICE_SETTINGS)
		]);
		if (settings.kind === 'value') state.#apply(settings.value);
		if (device.kind === 'value') state.#applyDevice(device.value);
		if (settings.kind === 'unreadable') state.storage = settings;
		else if (device.kind === 'unreadable') state.storage = device;
		else if (settings.kind === 'storageError' || device.kind === 'storageError') {
			state.storage = { kind: 'failing', error: { kind: 'failed' } };
		}
		return state;
	}

	/** The content filters the catalog applies. */
	get contentFilters(): ContentFilters {
		return {
			showAdult: this.showAdult,
			showSoftcore: this.showSoftcore,
			showSpecials: this.showSpecials
		};
	}

	/** Changes some settings, and saves them. */
	update(change: Partial<Settings>): void {
		this.#apply({ ...this.#settings(), ...change });
		this.#save();
	}

	/** Remembers on this device that its frame rate needs reduced visual effects. */
	rememberReducedVisualEffects(): void {
		this.visualEffectsReducedByWatch = true;
		this.#save();
	}

	/**
	 * Puts every setting back to its default and saves them, replacing settings that couldn't be
	 * read.
	 */
	reset(): void {
		this.#apply(DEFAULT_SETTINGS);
		this.#applyDevice(DEFAULT_DEVICE_SETTINGS);
		if (this.storage.kind === 'unreadable') this.storage = { kind: 'saving' };
		this.#save();
	}

	#settings(): Settings {
		return { ...this.contentFilters, visualEffects: this.visualEffects };
	}

	#apply(settings: Settings): void {
		this.showAdult = settings.showAdult;
		this.showSoftcore = settings.showSoftcore;
		this.showSpecials = settings.showSpecials;
		this.visualEffects = settings.visualEffects;
	}

	#applyDevice(device: DeviceSettings): void {
		this.visualEffectsReducedByWatch = device.visualEffectsReducedByWatch;
	}

	#save(): void {
		const database = this.#database;
		if (database === undefined || this.storage.kind === 'unreadable') return;
		const settings = storedRecord(SETTINGS_FORMAT, this.#settings());
		const device = storedRecord(DEVICE_SETTINGS_FORMAT, {
			visualEffectsReducedByWatch: this.visualEffectsReducedByWatch
		});
		this.#writes = this.#writes.then(async () => {
			const written = await database.writeSettings('settings', settings);
			const deviceWritten = written.ok ? await database.writeSettings('device', device) : written;
			if (this.storage.kind === 'unreadable') return;
			this.storage = deviceWritten.ok
				? { kind: 'saving' }
				: { kind: 'failing', error: deviceWritten.error };
		});
	}
}

/** Reads and provides the app's {@link SettingsState} through context. */
export const [getSettings, setSettings] = createContext<SettingsState>();
