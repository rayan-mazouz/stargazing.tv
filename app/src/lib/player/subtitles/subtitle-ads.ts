/**
 * The lines subtitle sites add to the files they serve, never part of the video: their own
 * advertising and credits ("Advertise your product or brand here", "Support us and become VIP
 * member", "Subtitles by …", "Synced and corrected by …", a web address). A cue holding one is
 * dropped before the file shows, wherever it is in the file (sites put them at the start, the end,
 * or both).
 * @module
 */

import type { SubtitleCue } from './subtitle-cues.ts';

/** What gives such a line away; each is rare in a video's own dialogue. */
const AD_PATTERNS: readonly RegExp[] = [
	/opensubtitles/i,
	/\bosdb\.link\b/i,
	/advertise your (?:product|brand)/i,
	/become (?:a )?vip member/i,
	/\bsubtitles? (?:by|ripped by|downloaded from|provided by|brought to you by)\b/i,
	/\b(?:synced|synchronized|sync|resynced|corrected|corrections)(?: (?:and|&) (?:corrected|corrections|synced))? by\b/i,
	/\b(?:addic7ed|podnapisi|subscene|yifysubtitles|subdl|tvsubtitles)\b/i,
	/(?:https?:\/\/|\bwww\.)\S+/i
];

/** Whether `cue` is one of the sites' lines. */
function isAd(cue: SubtitleCue): boolean {
	return cue.lines.some((line) => AD_PATTERNS.some((pattern) => pattern.test(line)));
}

/** `cues` without the subtitle sites' advertising and credits. */
export function withoutAds(cues: readonly SubtitleCue[]): readonly SubtitleCue[] {
	return cues.filter((cue) => !isAd(cue));
}
