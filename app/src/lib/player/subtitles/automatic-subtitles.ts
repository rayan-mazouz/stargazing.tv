/**
 * Which language's subtitles show on their own when a video starts (AGENTS.md, Player,
 * Subtitles). An anime (a video Vega has a stream of) shows the "Anime subtitles" setting's
 * language (English by default, the owner's decision), or none. Any other video shows the
 * preferred language from the settings; without one, the "Audio language" setting's when the
 * audio isn't in it (the owner's decision: a track in another language plays with subtitles in
 * the user's own); otherwise none.
 * @module
 */

import type { SubtitleLanguages } from './subtitle-style.ts';

/** The language the settings prefer for a video, an anime's (`anime`) or another's. */
export function preferredSubtitleLanguage(
	languages: SubtitleLanguages,
	anime: boolean
): string | undefined {
	return anime ? languages.animeSubtitleLanguage : languages.subtitleLanguage;
}

/**
 * The language to pick automatically: for an anime (`anime`), the "Anime subtitles" setting's;
 * otherwise the preferred one, else `audioLanguage` (the "Audio language" setting's) when the
 * stream's audio isn't in it (`inAudioLanguage` false), else none.
 */
export function automaticSubtitleLanguage(
	languages: SubtitleLanguages,
	anime: boolean,
	stream: { readonly inAudioLanguage: boolean } | undefined,
	audioLanguage: string
): string | undefined {
	if (anime) return languages.animeSubtitleLanguage;
	if (languages.subtitleLanguage !== undefined) return languages.subtitleLanguage;
	return stream?.inAudioLanguage === false ? audioLanguage : undefined;
}
