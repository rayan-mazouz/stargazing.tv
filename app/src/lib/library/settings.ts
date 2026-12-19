/**
 * The settings: their values, defaults and stored formats. The settings belong to the library
 * and go into backups; the device settings belong to this installation only and never leave it
 * (AGENTS.md, Device-local settings). The light or dark theme isn't here: `horizon-design`'s theme
 * controller keeps it on the device, where the pre-paint script can read it before the first
 * frame. The colour theme is, and the page keeps a copy of it for that script (`colour-themes/`).
 * @module
 */

import { displayNameSchema, type DisplayName } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { COLOUR_THEMES, type ColourTheme } from '#lib/colour-themes/colour-themes.ts';
import { DEFAULT_CONTENT_FILTERS, type ContentFilters } from '#lib/catalog/content-rules.ts';
import { LANGUAGES, type Language } from '#lib/i18n/language.ts';
import {
	DEFAULT_PLAYER_SETTINGS,
	PLAYER_SETTINGS_ENTRIES,
	type PlayerSettings
} from '#lib/player/player-settings.ts';
import {
	DEFAULT_SUBTITLE_SETTINGS,
	SUBTITLE_SETTINGS_ENTRIES,
	type SubtitleSettings
} from '#lib/player/subtitles/subtitle-style.ts';
import type { RecordFormat } from './stored-record.ts';

/** The "Visual effects" setting: decided by the frame-rate watch, or chosen by the user. */
export type VisualEffectsChoice = 'automatic' | 'full' | 'reduced';

/** The settings of the library. */
export interface Settings extends ContentFilters, PlayerSettings, SubtitleSettings {
	/**
	 * The interface's language. A new installation starts in the device's language when the
	 * interface has it (`defaultLanguage`), so the default below is only the fallback.
	 */
	readonly language: Language;
	readonly visualEffects: VisualEffectsChoice;
	/** The palette over horizon-design's colours, for the dark and the light theme alike. */
	readonly colourTheme: ColourTheme;
	/** What the user is called in watch-together rooms, once they picked a name. */
	readonly displayName?: DisplayName | undefined;
	/** Whether updates are downloaded and installed on their own, or only announced. */
	readonly installUpdatesAutomatically: boolean;
}

/** The settings of this installation only, never backed up nor restored. */
export interface DeviceSettings {
	/** Whether the frame-rate watch found this device too slow for full visual effects. */
	readonly visualEffectsReducedByWatch: boolean;
	/** How far the interface keeps from each edge of the screen. */
	readonly screenBorder: ScreenBorderInsets;
	/**
	 * Whether the first start's screen-border check is done: the setup was shown, or the first
	 * input showed it wasn't needed.
	 */
	readonly screenBorderChecked: boolean;
	/** Whether the first start's welcome screen (choosing the app's look) is done. */
	readonly welcomed: boolean;
	/** The player's last volume, from 0 to 1: each device keeps its own, as its speakers differ. */
	readonly volume: number;
	readonly muted: boolean;
}

/** The edges of the screen, each with its own screen border. */
export const SCREEN_EDGES = ['top', 'bottom', 'left', 'right'] as const;
export type ScreenEdge = (typeof SCREEN_EDGES)[number];

/**
 * The screen border of each edge, in whole percents of the screen's size across that edge (its
 * height for the top and bottom, its width for the sides).
 */
export type ScreenBorderInsets = Readonly<Record<ScreenEdge, number>>;

/** The largest screen border of an edge, in percent. */
export const MAXIMUM_SCREEN_BORDER = 10;

const screenBorderPercent = v.pipe(
	v.number(),
	v.integer(),
	v.minValue(0),
	v.maxValue(MAXIMUM_SCREEN_BORDER)
);

/** The settings of a new installation (AGENTS.md, Settled about how we work). */
export const DEFAULT_SETTINGS: Settings = {
	...DEFAULT_CONTENT_FILTERS,
	...DEFAULT_PLAYER_SETTINGS,
	...DEFAULT_SUBTITLE_SETTINGS,
	language: 'en',
	visualEffects: 'automatic',
	colourTheme: 'cobalt',
	installUpdatesAutomatically: true
};

/** The device settings of a new installation. */
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
	visualEffectsReducedByWatch: false,
	screenBorder: { top: 0, right: 0, bottom: 0, left: 0 },
	screenBorderChecked: false,
	welcomed: false,
	volume: 1,
	muted: false
};

/** Validates the settings: in their stored record, and in a backup. */
export const settingsSchema = v.object({
	showAdult: v.boolean(),
	showSoftcore: v.boolean(),
	showSpecials: v.boolean(),
	language: v.picklist(LANGUAGES),
	visualEffects: v.picklist(['automatic', 'full', 'reduced']),
	colourTheme: v.picklist(COLOUR_THEMES),
	displayName: v.optional(displayNameSchema),
	...PLAYER_SETTINGS_ENTRIES,
	...SUBTITLE_SETTINGS_ENTRIES,
	installUpdatesAutomatically: v.boolean()
});

/** The stored format of the settings. */
export const SETTINGS_FORMAT: RecordFormat<Settings> = {
	name: 'stargazing.settings',
	version: 0,
	schema: settingsSchema
};

/** The stored format of the device settings. */
export const DEVICE_SETTINGS_FORMAT: RecordFormat<DeviceSettings> = {
	name: 'stargazing.device-settings',
	version: 0,
	schema: v.object({
		visualEffectsReducedByWatch: v.boolean(),
		screenBorder: v.object({
			top: screenBorderPercent,
			right: screenBorderPercent,
			bottom: screenBorderPercent,
			left: screenBorderPercent
		}),
		screenBorderChecked: v.boolean(),
		welcomed: v.boolean(),
		volume: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
		muted: v.boolean()
	})
};
