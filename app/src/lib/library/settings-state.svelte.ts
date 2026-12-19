/**
 * The settings as the interface sees them: a state class read from the library database when the
 * app starts, saving every change. Storage failures never stop the app: the settings then live in
 * memory, and {@link SettingsState.storage} tells the shell which notice to show (AGENTS.md,
 * Library). Settings that storage failed to read are never overwritten: nothing is written until
 * they are read again ({@link SettingsState.readAgain}), so a passing storage failure never loses
 * the user's settings. A stored record that can't be read (damaged, or written by another version
 * of the app) is replaced by the defaults at once, without asking the user.
 * @module
 */

import type { DisplayName } from '@stargazing/room-protocol';
import { createContext } from 'svelte';
import type { ContentFilters } from '#lib/catalog/content-rules.ts';
import { defaultLanguage } from '#lib/i18n/language.ts';
import { playerSettingsOf, type PlayerSettings } from '#lib/player/player-settings.ts';
import { subtitleSettingsOf, type SubtitleSettings } from '#lib/player/subtitles/subtitle-style.ts';
import type { Result } from '#lib/result.ts';
import type { SettingsRecord, SettingsRecordKey, StorageError } from './library-database.ts';
import {
	DEFAULT_DEVICE_SETTINGS,
	DEFAULT_SETTINGS,
	DEVICE_SETTINGS_FORMAT,
	MAXIMUM_SCREEN_BORDER,
	SETTINGS_FORMAT,
	type DeviceSettings,
	type ScreenBorderInsets,
	type ScreenEdge,
	type Settings
} from './settings.ts';
import { mayWrite, type SettingsStorageStatus } from './storage-status.ts';
import { readStoredRecord, storedRecord, type RecordFormat } from './stored-record.ts';

/** The storage the settings are kept in: the library database, or a fake one in tests. */
export interface SettingsStore {
	readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>>;
	writeSettings(records: readonly SettingsRecord[]): Promise<Result<undefined, StorageError>>;
}

/** What reading one stored record gave. */
type Loaded<Value> =
	| { readonly kind: 'value'; readonly value: Value }
	| { readonly kind: 'storageError' }
	| { readonly kind: 'unreadable' };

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
	return record.ok ? { kind: 'value', value: record.value } : { kind: 'unreadable' };
}

/** What reading both stored records gave. */
interface StoredRecords {
	readonly settings: Loaded<Settings>;
	readonly device: Loaded<DeviceSettings>;
}

async function readRecords(database: SettingsStore, defaults: Settings): Promise<StoredRecords> {
	const [settings, device] = await Promise.all([
		load(database, 'settings', SETTINGS_FORMAT, defaults),
		load(database, 'device', DEVICE_SETTINGS_FORMAT, DEFAULT_DEVICE_SETTINGS)
	]);
	return { settings, device };
}

/** The app's settings. Create one with {@link SettingsState.open} and share it by context. */
export class SettingsState {
	showAdult = $state(DEFAULT_SETTINGS.showAdult);
	showSoftcore = $state(DEFAULT_SETTINGS.showSoftcore);
	showSpecials = $state(DEFAULT_SETTINGS.showSpecials);
	/** The interface's language, which every message follows (`i18n/app-language.ts`). */
	language = $state(DEFAULT_SETTINGS.language);
	visualEffects = $state(DEFAULT_SETTINGS.visualEffects);
	colourTheme = $state(DEFAULT_SETTINGS.colourTheme);
	/** The name for watch-together rooms, once picked: change it with {@link SettingsState.update}. */
	displayName = $state<DisplayName | undefined>();
	/** The player's settings: change them with {@link SettingsState.update}. */
	player: PlayerSettings = $state.raw(playerSettingsOf(DEFAULT_SETTINGS));
	/** The subtitle settings: change them with {@link SettingsState.update}. */
	subtitles: SubtitleSettings = $state.raw(subtitleSettingsOf(DEFAULT_SETTINGS));
	installUpdatesAutomatically = $state(DEFAULT_SETTINGS.installUpdatesAutomatically);
	visualEffectsReducedByWatch = $state(DEFAULT_DEVICE_SETTINGS.visualEffectsReducedByWatch);
	/** The screen border of each edge: change it with {@link SettingsState.setScreenBorder}. */
	screenBorder: ScreenBorderInsets = $state.raw(DEFAULT_DEVICE_SETTINGS.screenBorder);
	screenBorderChecked = $state(DEFAULT_DEVICE_SETTINGS.screenBorderChecked);
	welcomed = $state(DEFAULT_DEVICE_SETTINGS.welcomed);
	/** The player's volume on this device: change it with {@link SettingsState.rememberVolume}. */
	volume = $state(DEFAULT_DEVICE_SETTINGS.volume);
	muted = $state(DEFAULT_DEVICE_SETTINGS.muted);
	storage: SettingsStorageStatus = $state({ kind: 'saving' });

	readonly #database: SettingsStore | undefined;
	/** The settings of a new installation on this device. */
	readonly #defaults: Settings;
	#listeners: readonly (() => void)[] = [];

	private constructor(database: SettingsStore | undefined, defaults: Settings) {
		this.#database = database;
		this.#defaults = defaults;
		this.language = defaults.language;
	}

	/**
	 * The settings stored on the device, or the defaults when there are none or no storage.
	 *
	 * @param opened The storage, as opening it went: the library database, or a fake one in tests.
	 * @param deviceLanguages The device's languages, in its order of preference
	 *   (`navigator.languages`), which choose a new installation's language.
	 */
	static async open(
		opened: Result<SettingsStore, StorageError>,
		deviceLanguages: readonly string[]
	): Promise<SettingsState> {
		const defaults: Settings = { ...DEFAULT_SETTINGS, language: defaultLanguage(deviceLanguages) };
		if (!opened.ok) {
			const state = new SettingsState(undefined, defaults);
			state.storage = { kind: 'unavailable' };
			return state;
		}
		const state = new SettingsState(opened.value, defaults);
		state.#receive(await readRecords(opened.value, defaults));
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

	/** The settings of the library, as a backup holds them (the device settings aren't). */
	librarySettings(): Settings {
		return this.#settings();
	}

	/**
	 * Calls `listener` after each change of the library's settings (not the device settings).
	 * Returns the function that stops calling it.
	 */
	listen(listener: () => void): () => void {
		this.#listeners = [...this.#listeners, listener];
		return () => {
			this.#listeners = this.#listeners.filter((each) => each !== listener);
		};
	}

	/** Changes some settings, and saves them. */
	update(change: Partial<Settings>): void {
		this.#apply({ ...this.#settings(), ...change });
		this.#changed();
		this.#save();
	}

	/** Remembers on this device that its frame rate needs reduced visual effects. */
	rememberReducedVisualEffects(): void {
		this.visualEffectsReducedByWatch = true;
		this.#save();
	}

	/** Sets the screen border of `edge`, in whole percents from 0 to {@link MAXIMUM_SCREEN_BORDER}. */
	setScreenBorder(edge: ScreenEdge, percent: number): void {
		const inset = Math.min(MAXIMUM_SCREEN_BORDER, Math.max(0, Math.round(percent)));
		this.screenBorder = { ...this.screenBorder, [edge]: inset };
		this.#save();
	}

	/** Remembers that the first start's screen-border check is done. */
	checkScreenBorder(): void {
		if (this.screenBorderChecked) return;
		this.screenBorderChecked = true;
		this.#save();
	}

	/** Remembers that the first start's welcome screen is done. */
	welcome(): void {
		if (this.welcomed) return;
		this.welcomed = true;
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
		const records = await readRecords(database, this.#defaults);
		// A reset meanwhile has replaced the stored settings: they are no longer what was read.
		if (this.storage === storage) this.#receive(records);
	}

	#changed(): void {
		for (const listener of this.#listeners) listener();
	}

	/**
	 * Applies each stored record read, and the defaults in place of one that can't be read, which
	 * are saved at once; a record storage failed to read stops saving.
	 */
	#receive({ settings, device }: StoredRecords): void {
		if (settings.kind !== 'storageError') {
			this.#apply(settings.kind === 'value' ? settings.value : this.#defaults);
		}
		if (device.kind !== 'storageError') {
			this.#applyDevice(device.kind === 'value' ? device.value : DEFAULT_DEVICE_SETTINGS);
		}
		if (settings.kind === 'storageError' || device.kind === 'storageError') {
			this.storage = { kind: 'unread' };
			return;
		}
		this.storage = { kind: 'saving' };
		if (settings.kind === 'unreadable' || device.kind === 'unreadable') this.#save();
	}

	#settings(): Settings {
		return {
			...this.contentFilters,
			...this.player,
			...this.subtitles,
			language: this.language,
			visualEffects: this.visualEffects,
			colourTheme: this.colourTheme,
			displayName: this.displayName,
			installUpdatesAutomatically: this.installUpdatesAutomatically
		};
	}

	#apply(settings: Settings): void {
		this.showAdult = settings.showAdult;
		this.showSoftcore = settings.showSoftcore;
		this.showSpecials = settings.showSpecials;
		this.language = settings.language;
		this.visualEffects = settings.visualEffects;
		this.colourTheme = settings.colourTheme;
		this.displayName = settings.displayName;
		this.player = playerSettingsOf(settings);
		this.subtitles = subtitleSettingsOf(settings);
		this.installUpdatesAutomatically = settings.installUpdatesAutomatically;
	}

	#applyDevice(device: DeviceSettings): void {
		this.visualEffectsReducedByWatch = device.visualEffectsReducedByWatch;
		this.screenBorder = device.screenBorder;
		this.screenBorderChecked = device.screenBorderChecked;
		this.welcomed = device.welcomed;
		this.volume = device.volume;
		this.muted = device.muted;
	}

	#deviceSettings(): DeviceSettings {
		return {
			visualEffectsReducedByWatch: this.visualEffectsReducedByWatch,
			screenBorder: this.screenBorder,
			screenBorderChecked: this.screenBorderChecked,
			welcomed: this.welcomed,
			volume: this.volume,
			muted: this.muted
		};
	}

	#save(): void {
		const database = this.#database;
		if (database === undefined || !mayWrite(this.storage)) return;
		const settings = storedRecord(SETTINGS_FORMAT, this.#settings());
		const device = storedRecord(DEVICE_SETTINGS_FORMAT, this.#deviceSettings());
		// Started at once, never queued: IndexedDB runs writes in the order they start, so the last
		// change is the one stored, and its outcome arrives last.
		void database
			.writeSettings([
				{ key: 'settings', record: settings },
				{ key: 'device', record: device }
			])
			.then((written) => {
				if (!mayWrite(this.storage)) return;
				this.storage = written.ok ? { kind: 'saving' } : { kind: 'failing', error: written.error };
			});
	}
}

/** Reads and provides the app's {@link SettingsState} through context. */
export const [getSettings, setSettings] = createContext<SettingsState>();
