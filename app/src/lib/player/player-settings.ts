/**
 * The player's settings, kept with the library's (AGENTS.md, Player): the playback settings the
 * settings page offers ("Autoplay next episode", "Skip intros automatically", "Skip outros", the
 * seek step, "Anime audio": the version of Vega that plays first, also picked in the player's
 * audio menu), and what the player remembers from one video to the next (the time display's mode).
 * Their stored form is part of the settings' format. The volume and mute are the device's own
 * (`DeviceSettings`): each device keeps its own.
 * @module
 */

import * as v from 'valibot';
import { STREAM_AUDIOS, type StreamAudio } from '#lib/streams/stream-audio.ts';
import { DEFAULT_SEEK_STEP, SEEK_STEPS, type SeekStep } from './seeking.ts';
import { TIME_DISPLAY_MODES, type TimeDisplayMode } from './time-display.ts';

/** The player's settings. */
export interface PlayerSettings {
	/** Plays the next episode when the next-episode card's countdown ends. */
	readonly autoplayNextEpisode: boolean;
	/** Skips intros and recaps without a press. */
	readonly skipIntros: boolean;
	/** Plays the next episode as soon as the credits start. */
	readonly skipOutros: boolean;
	/** How far seeking backward or forward moves. */
	readonly seekStep: SeekStep;
	/** The audio of Vega's version that plays first: its original (Japanese) or its English dub. */
	readonly animeAudio: StreamAudio;
	/** The time display's last mode. */
	readonly timeDisplay: TimeDisplayMode;
}

/** The player's settings on a new installation (AGENTS.md, Settled about how we work). */
export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
	autoplayNextEpisode: true,
	skipIntros: false,
	skipOutros: false,
	seekStep: DEFAULT_SEEK_STEP,
	animeAudio: 'original',
	timeDisplay: 'elapsed'
};

/** The player's settings among `settings` (which may hold others). */
export function playerSettingsOf(settings: PlayerSettings): PlayerSettings {
	const { autoplayNextEpisode, skipIntros, skipOutros, seekStep, animeAudio, timeDisplay } =
		settings;
	return { autoplayNextEpisode, skipIntros, skipOutros, seekStep, animeAudio, timeDisplay };
}

/** The schemas of the player's settings, within the settings' stored format. */
export const PLAYER_SETTINGS_ENTRIES = {
	autoplayNextEpisode: v.boolean(),
	skipIntros: v.boolean(),
	skipOutros: v.boolean(),
	seekStep: v.picklist(SEEK_STEPS),
	animeAudio: v.picklist(STREAM_AUDIOS),
	timeDisplay: v.picklist(TIME_DISPLAY_MODES)
} as const;
