/**
 * The names of downloaded files, as the app builds them and both shells check them again before
 * writing (the Android shell holds its Kotlin to the same rules, `DownloadNames.kt`): a base name
 * the app makes from the title, which the shell completes with an extension from a fixed list.
 * A name that passes is one file name on Windows, macOS, Linux and Android alike: never a path,
 * never hidden, never a device name, never a broken character, and never disguised by
 * right-to-left overrides.
 * @module
 */

/** The longest base name, in UTF-16 code units: room for an extension and a numbered copy. */
export const MAXIMUM_BASE_NAME_LENGTH = 120;

/** The extensions of a downloaded video: fragmented MP4, or MPEG-TS. */
export const VIDEO_EXTENSIONS = ['mp4', 'ts'] as const;

/** The extension of a downloaded video. */
export type VideoExtension = (typeof VIDEO_EXTENSIONS)[number];

/** A subtitle file's language in its name (`<base name>.<language>.srt`): ISO 639-1 or 639-2. */
export const SUBTITLE_LANGUAGE_PATTERN = /^[a-z]{2,3}$/;

/**
 * Characters no file name may hold: Windows' reserved ones, control characters, and the
 * invisible direction marks and overrides that can make a name read as another.
 */
// eslint-disable-next-line no-control-regex -- control characters are exactly what it finds
export const FORBIDDEN_NAME_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g;

/** Windows' device names, which no file may be named, whatever its extension. */
const RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** Whether `name` is a base name the app may build and a shell may write. */
export function isDownloadBaseName(name: string): boolean {
	return (
		name.length > 0 &&
		name.length <= MAXIMUM_BASE_NAME_LENGTH &&
		name.isWellFormed() &&
		name.trim() === name &&
		!name.startsWith('.') &&
		!name.endsWith('.') &&
		name.search(FORBIDDEN_NAME_CHARACTERS) === -1 &&
		!RESERVED_NAMES.test(name)
	);
}
