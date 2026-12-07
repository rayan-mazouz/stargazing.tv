/**
 * The address of YouTube's embedded player for a trailer (AGENTS.md, Trailers): always
 * `www.youtube-nocookie.com`, the one origin the content security policy lets the app frame, with
 * a validated video id. It starts playing at once, shows no related videos from other channels,
 * and plays inline on phones.
 * @module
 */

import type { YouTubeVideoId } from '#lib/catalog/trailer.ts';

/** The origin of YouTube's privacy-enhanced embedded player. */
export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

/** The URL of the embedded player playing `videoId`. */
export function youTubeEmbedUrl(videoId: YouTubeVideoId): string {
	const url = new URL(`/embed/${videoId}`, YOUTUBE_EMBED_ORIGIN);
	url.search = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1' }).toString();
	return url.href;
}
