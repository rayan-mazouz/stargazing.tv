/**
 * The player's keyboard shortcuts (AGENTS.md, Player): Space and K play or pause, the arrows seek
 * and change the volume, F fullscreen, M mute, C subtitles, N next episode, P picture-in-picture,
 * T cinema mode, `<` and `>` the playback speed, and the media keys. Matched by
 * `KeyboardEvent.key`, letters in either case; a press with Ctrl, Alt or Meta is the system's.
 * @module
 */

/** The parts of a key press a shortcut depends on. */
export interface ShortcutPress {
	readonly key: string;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
}

/** What a shortcut asks the player for. */
export type PlayerShortcut =
	| 'togglePlay'
	| 'seekBackward'
	| 'seekForward'
	| 'volumeUp'
	| 'volumeDown'
	| 'fullscreen'
	| 'mute'
	| 'subtitles'
	| 'nextEpisode'
	| 'pictureInPicture'
	| 'cinema'
	| 'slower'
	| 'faster';

const SHORTCUTS: ReadonlyMap<string, PlayerShortcut> = new Map([
	[' ', 'togglePlay'],
	['k', 'togglePlay'],
	['MediaPlayPause', 'togglePlay'],
	['ArrowLeft', 'seekBackward'],
	['MediaRewind', 'seekBackward'],
	['ArrowRight', 'seekForward'],
	['MediaFastForward', 'seekForward'],
	['ArrowUp', 'volumeUp'],
	['ArrowDown', 'volumeDown'],
	['f', 'fullscreen'],
	['m', 'mute'],
	['c', 'subtitles'],
	['n', 'nextEpisode'],
	['MediaTrackNext', 'nextEpisode'],
	['p', 'pictureInPicture'],
	['t', 'cinema'],
	// Typed with Shift on most layouts: the shift is part of the key.
	['<', 'slower'],
	['>', 'faster']
]);

/** The shortcut of a key press, or `undefined`. */
export function playerShortcut(press: ShortcutPress): PlayerShortcut | undefined {
	if (press.altKey || press.ctrlKey || press.metaKey) return undefined;
	const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
	return SHORTCUTS.get(key);
}

/** Whether `shortcut` is an arrow key's, which also moves focus among the controls. */
export function isArrowShortcut(shortcut: PlayerShortcut): boolean {
	return (
		shortcut === 'seekBackward' ||
		shortcut === 'seekForward' ||
		shortcut === 'volumeUp' ||
		shortcut === 'volumeDown'
	);
}
