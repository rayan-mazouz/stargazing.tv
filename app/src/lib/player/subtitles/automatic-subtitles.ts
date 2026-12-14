/**
 * Which language's subtitles show on their own when a video starts (AGENTS.md, Player,
 * Subtitles): the preferred language from the settings; without one, English when the audio
 * isn't (the owner's decision: an anime's own audio, or a film's track in another language, plays
 * with English subtitles); otherwise none.
 * @module
 */

/** The ISO 639-1 language shown when the audio isn't English and no language is preferred. */
export const UNDERSTOOD_LANGUAGE = 'en';

/**
 * The language to pick automatically: `preferred` (the settings'), else English when the stream
 * says its audio isn't (`englishAudio` false), else none.
 */
export function automaticSubtitleLanguage(
	preferred: string | undefined,
	stream: { readonly englishAudio: boolean | undefined } | undefined
): string | undefined {
	if (preferred !== undefined) return preferred;
	return stream?.englishAudio === false ? UNDERSTOOD_LANGUAGE : undefined;
}
