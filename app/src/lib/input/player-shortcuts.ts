/**
 * The player's keyboard shortcuts (AGENTS.md, Player) beyond the actions every input has
 * (`actions.ts`: the arrows, Enter, Escape and the media keys, which the player takes as actions):
 * Space and K play or pause, F the document's fullscreen where the platform has one, M mute,
 * C subtitles, N and the next-track media key the next episode, P picture-in-picture, `<` and `>`
 * the playback speed. Matched by `KeyboardEvent.key`, letters in either case; a press with Ctrl,
 * Alt or Meta is the system's. A key held down runs its shortcut once: the system's repeats are
 * the player's, and do nothing.
 * @module
 */

/** The parts of a key press a shortcut depends on. */
export interface ShortcutPress {
	readonly key: string;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	/** Whether it is the system's repeat of a key held down. */
	readonly repeat: boolean;
}

/** What a shortcut asks the player for. */
export type PlayerShortcut =
	| 'togglePlay'
	| 'fullscreen'
	| 'mute'
	| 'subtitles'
	| 'nextEpisode'
	| 'pictureInPicture'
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
	// Typed with Shift on most layouts: the shift is part of the key.
	['<', 'slower'],
	['>', 'faster']
]);

/** A key press of a shortcut. */
export interface ShortcutMatch {
	readonly shortcut: PlayerShortcut;
	/**
	 * Whether the press runs it: never a held key's repeat, so a held Space doesn't toggle playback
	 * on and off, nor a held `>` send a room speed after speed. The repeat is the player's all the
	 * same: nothing else acts on its key.
	 */
	readonly runs: boolean;
}

/** The shortcut of a key press, or `undefined`. */
export function playerShortcut(press: ShortcutPress): ShortcutMatch | undefined {
	if (press.altKey || press.ctrlKey || press.metaKey) return undefined;
	const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
	const shortcut = SHORTCUTS.get(key);
	return shortcut === undefined ? undefined : { shortcut, runs: !press.repeat };
}
