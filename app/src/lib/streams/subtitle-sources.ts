/**
 * The subtitle files the player offers: the captions the provider serves with its stream (timed
 * to its cut, so they come first) and the files telescope's subtitle service lists, grouped by
 * language. The list is fetched alongside the stream lookup; a failure leaves only the provider's
 * captions, never blocks playback.
 * @module
 */

import { getSubtitles, type Subtitle } from '@stargazing/telescope';
import { failure, success, type Result } from '#lib/result.ts';
import type { ProviderCaption } from './playable-stream.ts';
import { telescopeMedia, type StreamMedia } from './stream-media.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';
import { SUBTITLE_SERVICE_ORIGIN } from './telescope-origins.ts';

/** A file of the subtitle service. */
export interface ListedSubtitle {
	readonly url: string;
	/** ISO 639-1. */
	readonly language: string;
	/** The original file name, which tells the release it was synced to. */
	readonly name: string;
	readonly format: 'srt' | 'vtt';
}

/**
 * A subtitle file the player offers: from the `provider` (fetched through the stream proxy) or
 * the subtitle `service` (fetched directly).
 */
export interface SubtitleSource {
	/** Unique in a list: the key of `{#each}`. */
	readonly id: string;
	readonly origin: 'provider' | 'service';
	readonly url: string;
	readonly language: string | undefined;
	/** The file's name, as its source gives it. */
	readonly name: string;
	readonly format: 'srt' | 'vtt';
	readonly hearingImpaired: boolean;
}

/** The subtitle sources of one language (`undefined`: unknown), provider captions first. */
export interface SubtitleLanguage {
	readonly language: string | undefined;
	readonly sources: readonly SubtitleSource[];
}

/**
 * The service's files, keeping only those on its own origin: they are fetched directly, and the
 * content security policy allows no other.
 */
export function listedSubtitlesOf(subtitles: readonly Subtitle[]): readonly ListedSubtitle[] {
	return subtitles
		.filter((subtitle) => new URL(subtitle.url).origin === SUBTITLE_SERVICE_ORIGIN)
		.map(({ url, language, name, format }) => ({ url, language, name, format }));
}

/** Every file offered: the provider's captions first, then the service's, without duplicates. */
export function subtitleSources(
	captions: readonly ProviderCaption[],
	listed: readonly ListedSubtitle[]
): readonly SubtitleSource[] {
	const sources = new Map<string, SubtitleSource>();
	for (const caption of captions) {
		const id = `provider:${caption.url}`;
		sources.set(id, {
			id,
			origin: 'provider',
			url: caption.url,
			language: caption.language,
			name: caption.label,
			format: caption.format,
			hearingImpaired: caption.hearingImpaired
		});
	}
	for (const subtitle of listed) {
		const id = `service:${subtitle.url}`;
		sources.set(id, { id, origin: 'service', ...subtitle, hearingImpaired: false });
	}
	return [...sources.values()];
}

/** `sources` grouped by language, each language where its first file came in the list. */
export function groupByLanguage(sources: readonly SubtitleSource[]): readonly SubtitleLanguage[] {
	const groups = new Map<string | undefined, SubtitleSource[]>();
	for (const source of sources) {
		const group = groups.get(source.language);
		if (group === undefined) groups.set(source.language, [source]);
		else group.push(source);
	}
	return [...groups].map(([language, grouped]) => ({ language, sources: grouped }));
}

/** Fetches the subtitle service's list for `media`. */
export async function fetchListedSubtitles(
	media: StreamMedia,
	signal: AbortSignal
): Promise<Result<readonly ListedSubtitle[], StreamsError>> {
	const subtitles = await getSubtitles(telescopeMedia(media), { signal });
	return subtitles.ok
		? success(listedSubtitlesOf(subtitles.value))
		: failure(streamsErrorOf(subtitles.error));
}
