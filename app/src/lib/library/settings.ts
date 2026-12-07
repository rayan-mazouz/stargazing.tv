/**
 * The settings: their values, defaults and stored formats. The settings belong to the library
 * and go into backups; the device settings belong to this installation only and never leave it
 * (AGENTS.md, Device-local settings). The theme isn't here: `horizon-design`'s theme controller
 * keeps it on the device, where the pre-paint script can read it before the first frame.
 * @module
 */

import * as v from 'valibot';
import { DEFAULT_CONTENT_FILTERS, type ContentFilters } from '#lib/catalog/content-rules.ts';
import type { RecordFormat } from './stored-record.ts';

/** The "Visual effects" setting: decided by the frame-rate watch, or chosen by the user. */
export type VisualEffectsChoice = 'automatic' | 'full' | 'reduced';

/** The settings of the library. */
export interface Settings extends ContentFilters {
	readonly visualEffects: VisualEffectsChoice;
}

/** The settings of this installation only, never backed up nor restored. */
export interface DeviceSettings {
	/** Whether the frame-rate watch found this device too slow for full visual effects. */
	readonly visualEffectsReducedByWatch: boolean;
}

/** The settings of a new installation (AGENTS.md, Settled about how we work). */
export const DEFAULT_SETTINGS: Settings = {
	...DEFAULT_CONTENT_FILTERS,
	visualEffects: 'automatic'
};

/** The device settings of a new installation. */
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = { visualEffectsReducedByWatch: false };

/** The stored format of the settings. */
export const SETTINGS_FORMAT: RecordFormat<Settings> = {
	name: 'stargazing.settings',
	version: 0,
	schema: v.object({
		showAdult: v.boolean(),
		showSoftcore: v.boolean(),
		showSpecials: v.boolean(),
		visualEffects: v.picklist(['automatic', 'full', 'reduced'])
	})
};

/** The stored format of the device settings. */
export const DEVICE_SETTINGS_FORMAT: RecordFormat<DeviceSettings> = {
	name: 'stargazing.device-settings',
	version: 0,
	schema: v.object({ visualEffectsReducedByWatch: v.boolean() })
};
