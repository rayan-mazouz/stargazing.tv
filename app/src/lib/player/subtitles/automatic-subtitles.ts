/**
 * Which language's subtitles show on their own when a video starts (AGENTS.md, Player,
 * Subtitles): the preferred language from the settings; without one, the "Audio language"
 * setting's when the audio isn't in it (the owner's decision, with English by default: Vega's
 * original version, Japanese, or a track in another language plays with English subtitles);
 * otherwise none.
 * @module
 */

/**
 * The language to pick automatically: `preferred` (the settings'), else `audioLanguage` (the
 * "Audio language" setting's) when the stream's audio isn't in it (`inAudioLanguage` false), else
 * none.
 */
export function automaticSubtitleLanguage(
	preferred: string | undefined,
	stream: { readonly inAudioLanguage: boolean } | undefined,
	audioLanguage: string
): string | undefined {
	if (preferred !== undefined) return preferred;
	return stream?.inAudioLanguage === false ? audioLanguage : undefined;
}
