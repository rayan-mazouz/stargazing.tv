/**
 * Tests of the settings state's storage rule: stored settings that couldn't be read are never
 * overwritten, until they are read again or the user resets them; and of what the device keeps
 * apart from the library's settings.
 * @module
 */

import { displayNameSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { failure, success, type Result } from '#lib/result.ts';
import type { SettingsRecord, SettingsRecordKey, StorageError } from './library-database.ts';
import { SettingsState, type SettingsStore } from './settings-state.svelte.ts';

const STORED_SETTINGS = {
	format: 'stargazing.settings',
	version: 0,
	value: {
		showAdult: true,
		showSoftcore: false,
		showSpecials: false,
		autoplayNextEpisode: false,
		skipIntros: true,
		skipOutros: true,
		seekStep: 30,
		animeAudio: 'englishDub',
		timeDisplay: 'remaining',
		subtitleLanguage: 'fr',
		subtitleStyle: {
			size: 'large',
			textColour: 'yellow',
			backgroundColour: 'white',
			backgroundOpacity: 1,
			edge: 'outline',
			weight: 'bold',
			position: 'top-2'
		},
		visualEffects: 'full',
		installUpdatesAutomatically: false
	}
};

const STORED_DEVICE = {
	format: 'stargazing.device-settings',
	version: 0,
	value: {
		visualEffectsReducedByWatch: false,
		screenBorder: { top: 3, bottom: 2, left: 1, right: 0 },
		screenBorderChecked: true,
		volume: 0.5,
		muted: true
	}
};

/** A store holding `records`, whose reads fail while `failReads` is set; it records writes. */
class FakeStore implements SettingsStore {
	failReads = false;
	readonly records = new Map<SettingsRecordKey, unknown>();
	readonly writes: SettingsRecordKey[] = [];

	constructor(records: Readonly<Partial<Record<SettingsRecordKey, unknown>>>) {
		for (const key of ['settings', 'device'] as const) {
			if (records[key] !== undefined) this.records.set(key, records[key]);
		}
	}

	readSettings(key: SettingsRecordKey): Promise<Result<unknown, StorageError>> {
		return Promise.resolve(
			this.failReads ? failure({ kind: 'failed' }) : success(this.records.get(key))
		);
	}

	writeSettings(records: readonly SettingsRecord[]): Promise<Result<undefined, StorageError>> {
		for (const { key, record } of records) {
			this.writes.push(key);
			this.records.set(key, record);
		}
		return Promise.resolve(success(undefined));
	}
}

async function openWith(store: FakeStore): Promise<SettingsState> {
	return SettingsState.open(success(store));
}

/** Lets the state's writes finish. */
async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SettingsState', () => {
	it('keeps the display name for rooms, normalized, once picked', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		const settings = await openWith(store);
		expect(settings.displayName).toBeUndefined();
		const name = v.parse(displayNameSchema, ' Zoe\u0301 ');
		settings.update({ displayName: name });
		await settle();
		expect(store.records.get('settings')).toEqual({
			...STORED_SETTINGS,
			value: { ...STORED_SETTINGS.value, displayName: 'Zoé' }
		});
		const reopened = await openWith(store);
		expect(reopened.displayName).toBe('Zoé');
	});

	it("refuses stored settings whose display name isn't one", async () => {
		const stored = {
			...STORED_SETTINGS,
			value: { ...STORED_SETTINGS.value, displayName: '\u200B' }
		};
		const settings = await openWith(new FakeStore({ settings: stored, device: STORED_DEVICE }));
		expect(settings.storage.kind).toBe('unreadable');
	});

	it('reads the stored settings and saves changes', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		const settings = await openWith(store);
		expect(settings.storage).toEqual({ kind: 'saving' });
		expect(settings.showAdult).toBe(true);
		expect(settings.visualEffects).toBe('full');
		expect(settings.player.seekStep).toBe(30);
		expect(settings.subtitles.subtitleLanguage).toBe('fr');
		expect(settings.subtitles.subtitleStyle.edge).toBe('outline');
		expect(settings.installUpdatesAutomatically).toBe(false);

		settings.update({ showSpecials: true });
		await settle();
		expect(store.writes).toEqual(['settings', 'device']);
		expect(store.records.get('settings')).toEqual({
			...STORED_SETTINGS,
			value: { ...STORED_SETTINGS.value, showSpecials: true }
		});
	});

	it('writes nothing after a failed read, the frame-rate watch included', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		store.failReads = true;
		const settings = await openWith(store);
		expect(settings.storage).toEqual({ kind: 'unread' });

		settings.update({ showAdult: false });
		settings.rememberReducedVisualEffects();
		await settle();
		expect(store.writes).toEqual([]);
		expect(store.records.get('settings')).toEqual(STORED_SETTINGS);
		// The changes still apply for the session.
		expect(settings.showAdult).toBe(false);
		expect(settings.visualEffectsReducedByWatch).toBe(true);
	});

	it('keeps writing nothing while reading again fails', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS });
		store.failReads = true;
		const settings = await openWith(store);

		await settings.readAgain();
		settings.update({ showAdult: false });
		await settle();
		expect(settings.storage).toEqual({ kind: 'unread' });
		expect(store.writes).toEqual([]);
	});

	it('applies the stored settings, then saves again, once reading again succeeds', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		store.failReads = true;
		const settings = await openWith(store);
		settings.update({ showAdult: false });

		store.failReads = false;
		await settings.readAgain();
		expect(settings.storage).toEqual({ kind: 'saving' });
		expect(settings.showAdult).toBe(true);

		settings.update({ showSpecials: true });
		await settle();
		expect(store.writes).toEqual(['settings', 'device']);
	});

	it('saves the defaults once the user resets the settings after a failed read', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS });
		store.failReads = true;
		const settings = await openWith(store);

		settings.reset();
		await settle();
		expect(settings.storage).toEqual({ kind: 'saving' });
		expect(store.records.get('settings')).toEqual({
			format: 'stargazing.settings',
			version: 0,
			value: {
				showAdult: false,
				showSoftcore: true,
				showSpecials: true,
				autoplayNextEpisode: true,
				skipIntros: false,
				skipOutros: false,
				seekStep: 10,
				animeAudio: 'original',
				timeDisplay: 'elapsed',
				subtitleStyle: {
					size: 'medium',
					textColour: 'white',
					backgroundColour: 'black',
					backgroundOpacity: 0.5,
					edge: 'shadow',
					weight: 'regular',
					position: 'bottom-4'
				},
				visualEffects: 'automatic',
				installUpdatesAutomatically: true
			}
		});
	});

	it('writes nothing over settings of another version until the user resets them', async () => {
		const otherVersion = { ...STORED_SETTINGS, version: 1 };
		const store = new FakeStore({ settings: otherVersion });
		const settings = await openWith(store);
		expect(settings.storage).toEqual({
			kind: 'unreadable',
			error: { kind: 'unsupportedVersion', found: 1, expected: 0 }
		});

		settings.update({ showAdult: true });
		settings.rememberReducedVisualEffects();
		await settle();
		expect(store.writes).toEqual([]);
		expect(store.records.get('settings')).toEqual(otherVersion);
	});

	it('keeps each edge’s screen border on the device, in whole percents from 0 to 10', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		const settings = await openWith(store);
		expect(settings.screenBorder).toEqual({ top: 3, bottom: 2, left: 1, right: 0 });
		expect(settings.screenBorderChecked).toBe(true);

		settings.setScreenBorder('top', 4.6);
		expect(settings.screenBorder).toEqual({ top: 5, bottom: 2, left: 1, right: 0 });
		settings.setScreenBorder('right', 12);
		expect(settings.screenBorder).toEqual({ top: 5, bottom: 2, left: 1, right: 10 });
		settings.setScreenBorder('bottom', -1);
		expect(settings.screenBorder).toEqual({ top: 5, bottom: 0, left: 1, right: 10 });
		settings.setScreenBorder('left', 7);
		await settle();
		expect(store.records.get('device')).toEqual({
			...STORED_DEVICE,
			value: {
				...STORED_DEVICE.value,
				screenBorder: { top: 5, bottom: 0, left: 7, right: 10 }
			}
		});
		expect(store.records.get('settings')).toEqual(STORED_SETTINGS);
	});

	it('remembers once that the screen-border check is done', async () => {
		const store = new FakeStore({});
		const settings = await openWith(store);
		expect(settings.screenBorderChecked).toBe(false);

		settings.checkScreenBorder();
		settings.checkScreenBorder();
		await settle();
		expect(store.writes).toEqual(['settings', 'device']);
		expect(store.records.get('device')).toEqual({
			format: 'stargazing.device-settings',
			version: 0,
			value: {
				visualEffectsReducedByWatch: false,
				screenBorder: { top: 0, right: 0, bottom: 0, left: 0 },
				screenBorderChecked: true,
				volume: 1,
				muted: false
			}
		});
	});

	it('keeps the volume and mute on the device', async () => {
		const store = new FakeStore({ settings: STORED_SETTINGS, device: STORED_DEVICE });
		const settings = await openWith(store);
		expect(settings.volume).toBe(0.5);
		expect(settings.muted).toBe(true);

		settings.rememberVolume(1.2, false);
		expect(settings.volume).toBe(1);
		settings.rememberVolume(0.25, false);
		await settle();
		expect(store.records.get('device')).toEqual({
			...STORED_DEVICE,
			value: { ...STORED_DEVICE.value, volume: 0.25, muted: false }
		});
		expect(store.records.get('settings')).toEqual(STORED_SETTINGS);
	});
});
