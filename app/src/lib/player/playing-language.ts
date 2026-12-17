/**
 * The language a stream's audio plays in, for the player's menus to say when another provider's
 * entry would change it: the one playing now, and the one another stream would start on if the
 * player switched to it. Audio that names no language counts as English (the owner's decision).
 * @module
 */

import { languageOf, type PlayableStream } from '#lib/streams/playable-stream.ts';
import type { AudioTrack } from './playback-engine.ts';

/** The language unnamed audio counts as. */
const UNNAMED_AUDIO_LANGUAGE = 'en';

/** The language (ISO 639-1) `stream` plays now, on its track `track` among `tracks`. */
export function playingLanguage(
	stream: PlayableStream,
	tracks: readonly AudioTrack[],
	track: number | undefined
): string {
	const playing = tracks.find(({ id }) => id === track);
	if (playing !== undefined) return languageOf(playing.language) ?? UNNAMED_AUDIO_LANGUAGE;
	return stream.startLanguage ?? UNNAMED_AUDIO_LANGUAGE;
}

/**
 * The language (ISO 639-1) `stream` would start on, were the player to switch to it: the language
 * the user picked in the player (`picked`) when it plays it, else its own start's.
 */
export function startingLanguage(stream: PlayableStream, picked: string | undefined): string {
	if (picked !== undefined && stream.audioLanguages.includes(picked)) return picked;
	return stream.startLanguage ?? UNNAMED_AUDIO_LANGUAGE;
}
