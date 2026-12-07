/**
 * The settings as the interface sees them: a state class read from the library database when the
 * app starts, saving every change. Storage failures never stop the app: the settings then live in
 * memory, and {@link SettingsState.storage} tells the shell which notice to show (AGENTS.md,
 * Library). Stored settings that couldn't be read are never overwritten: nothing is written until
 * they are read again ({@link SettingsState.readAgain}) or the user resets them, so a passing
 * storage failure, or settings stored by another version of the app, never lose the user's
 * settings.
 * @module
 */

import { createContext } from 'svelte';
import type { ContentFilters } from '#lib/catalog/content-rules.ts';
import { playerSettingsOf, type PlayerSettings } from '#lib/player/player-settings.ts';
import { subtitleSettingsOf, type SubtitleSettings } from '#lib/player/subtitles/subtitle-style.ts';
import type { Result } from '#lib/result.ts';
import { LibraryDatabase, type SettingsRecordKey, type StorageError } from './library-database.ts';
import {
	DEFAULT_DEVICE_SETTINGS,
	DEFAULT_SETTINGS,
	DEVICE_SETTINGS_FORMAT,
	MAXIMUM_SCREEN_BORDER,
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
	/** Storage failed reading the settings; nothing is saved until they are read again or reset. */
	| { readonly kind: 'unread' }
	/** The stored settings are invalid; nothing is saved until the user resets them. */
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

/** The storage the settings are kept in: the library database, or a fake one in tests. */
export interface SettingsStore {
	readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>>;
	writeSettings(key: SettingsRecordKey, record: unknown): Promise<Result<undefined, StorageError>>;
}

/** What reading one stored record gave. */
type Loaded<Value> =
	| { readonly kind: 'value'; readonly value: Value }
	| { readonly kind: 'storageError' }
	| { readonly kind: 'unreadable'; readonly error: StoredDataError };

async function load<Value>(
	database: SettingsStore,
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

/** What reading both stored records gave. */
interface StoredRecords {
	readonly settings: Loaded<Settings>;
	readonly device: Loaded<DeviceSettings>;
}

async function readRecords(database: SettingsStore): Promise<StoredRecords> {
	const [settings, device] = await Promise.all([
		load(database, 'settings', SETTINGS_FORMAT, DEFAULT_SETTINGS),
		load(database, 'device', DEVICE_SETTINGS_FORMAT, DEFAULT_DEVICE_SETTINGS)
	]);
	return { settings, device };
}

/** The app's settings. Create one with {@link SettingsState.open} and share it by context. */
export class SettingsState {
	showAdult = $state(DEFAULT_SETTINGS.showAdult);
	showSoftcore = $state(DEFAULT_SETTINGS.showSoftcore);
	showSpecials = $state(DEFAULT_SETTINGS.showSpecials);
	visualEffects = $state(DEFAULT_SETTINGS.visualEffects);
	/** The player's settings: change them with {@link SettingsState.update}. */
	player: PlayerSettings = $state.raw(playerSettingsOf(DEFAULT_SETTINGS));
	/** The subtitle settings: change them with {@link SettingsState.update}. */
	subtitles: SubtitleSettings = $state.raw(subtitleSettingsOf(DEFAULT_SETTINGS));
	visualEffectsReducedByWatch = $state(DEFAULT_DEVICE_SETTINGS.visualEffectsReducedByWatch);
	screenBorder = $state(DEFAULT_DEVICE_SETTINGS.screenBorder);
	screenBorderChecked = $state(DEFAULT_DEVICE_SETTINGS.screenBorderChecked);
	/** The player's volume on this device: change it with {@link SettingsState.rememberVolume}. */
	volume = $state(DEFAULT_DEVICE_SETTINGS.volume);
	muted = $state(DEFAULT_DEVICE_SETTINGS.muted);
	storage: SettingsStorage = $state({ kind: 'saving' });

	readonly #database: SettingsStore | undefined;
	/** Writes run one after another, so the last change is always the one stored. */
	#writes: Promise<void> = Promise.resolve();

	private constructor(database: SettingsStore | undefined) {
		this.#database = database;
	}

	/**
	 * The settings stored on the device, or the defaults when there are none or no storage.
	 *
	 * @param openStore Opens the storage: the library database, or a fake one in tests.
	 */
	static async open(
		openStore: () => Promise<Result<SettingsStore, StorageError>> = () => LibraryDatabase.open()
	): Promise<SettingsState> {
		const opened = await openStore();
		if (!opened.ok) {
			const state = new SettingsState(undefined);
			state.storage = { kind: 'unavailable' };
			return state;
		}
		const state = new SettingsState(opened.value);
		state.#receive(await readRecords(opened.value));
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

	/** Sets the screen border, in whole percents from 0 to {@link MAXIMUM_SCREEN_BORDER}. */
	setScreenBorder(percent: number): void {
		this.screenBorder = Math.min(MAXIMUM_SCREEN_BORDER, Math.max(0, Math.round(percent)));
		this.#save();
	}

	/** Remembers that the first start's screen-border check is done. */
	checkScreenBorder(): void {
		if (this.screenBorderChecked) return;
		this.screenBorderChecked = true;
		this.#save();
	}

	/** Remembers the player's volume (from 0 to 1) and mute on this device. */
	rememberVolume(volume: number, muted: boolean): void {
		this.volume = Math.min(1, Math.max(0, volume));
		this.muted = muted;
		this.#save();
	}

	/**
	 * Reads the stored settings again after storage failed reading them, and saves again once it
	 * succeeds. Changes made meanwhile give way to the stored settings.
	 */
	async readAgain(): Promise<void> {
		const database = this.#database;
		const storage = this.storage;
		if (database === undefined || storage.kind !== 'unread') return;
		const records = await readRecords(database);
		// A reset meanwhile has replaced the stored settings: they are no longer what was read.
		if (this.storage === storage) this.#receive(records);
	}

	/**
	 * Puts every setting back to its default and saves them, replacing settings that couldn't be
	 * read.
	 */
	reset(): void {
		this.#apply(DEFAULT_SETTINGS);
		this.#applyDevice(DEFAULT_DEVICE_SETTINGS);
		if (this.storage.kind === 'unread' || this.storage.kind === 'unreadable') {
			this.storage = { kind: 'saving' };
		}
		this.#save();
	}

	/** Applies each stored record read; any record not read stops saving. */
	#receive({ settings, device }: StoredRecords): void {
		if (settings.kind === 'value') this.#apply(settings.value);
		if (device.kind === 'value') this.#applyDevice(device.value);
		if (settings.kind === 'unreadable') this.storage = settings;
		else if (device.kind === 'unreadable') this.storage = device;
		else if (settings.kind === 'storageError' || device.kind === 'storageError') {
			this.storage = { kind: 'unread' };
		} else this.storage = { kind: 'saving' };
	}

	#settings(): Settings {
		return {
			...this.contentFilters,
			...this.player,
			...this.subtitles,
			visualEffects: this.visualEffects
		};
	}

	#apply(settings: Settings): void {
		this.showAdult = settings.showAdult;
		this.showSoftcore = settings.showSoftcore;
		this.showSpecials = settings.showSpecials;
		this.visualEffects = settings.visualEffects;
		this.player = playerSettingsOf(settings);
		this.subtitles = subtitleSettingsOf(settings);
	}

	#applyDevice(device: DeviceSettings): void {
		this.visualEffectsReducedByWatch = device.visualEffectsReducedByWatch;
		this.screenBorder = device.screenBorder;
		this.screenBorderChecked = device.screenBorderChecked;
		this.volume = device.volume;
		this.muted = device.muted;
	}

	#deviceSettings(): DeviceSettings {
		return {
			visualEffectsReducedByWatch: this.visualEffectsReducedByWatch,
			screenBorder: this.screenBorder,
			screenBorderChecked: this.screenBorderChecked,
			volume: this.volume,
			muted: this.muted
		};
	}

	/** Whether the stored settings may be overwritten: only once they were read. */
	#mayWrite(): boolean {
		return this.storage.kind !== 'unread' && this.storage.kind !== 'unreadable';
	}

	#save(): void {
		const database = this.#database;
		if (database === undefined || !this.#mayWrite()) return;
		const settings = storedRecord(SETTINGS_FORMAT, this.#settings());
		const device = storedRecord(DEVICE_SETTINGS_FORMAT, this.#deviceSettings());
		this.#writes = this.#writes.then(async () => {
			const written = await database.writeSettings('settings', settings);
			const deviceWritten = written.ok ? await database.writeSettings('device', device) : written;
			if (!this.#mayWrite()) return;
			this.storage = deviceWritten.ok
				? { kind: 'saving' }
				: { kind: 'failing', error: deviceWritten.error };
		});
	}
}

/** Reads and provides the app's {@link SettingsState} through context. */
export const [getSettings, setSettings] = createContext<SettingsState>();
