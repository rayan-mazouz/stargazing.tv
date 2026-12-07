/**
 * The player's keyboard shortcuts (AGENTS.md, Player) beyond the actions every input has
 * (`actions.ts`: the arrows, Enter, Escape and the media keys, which the player takes as actions):
 * Space and K play or pause, F fullscreen, M mute, C subtitles, N and the next-track media key the
 * next episode, P picture-in-picture, T cinema mode, `<` and `>` the playback speed. Matched by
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
