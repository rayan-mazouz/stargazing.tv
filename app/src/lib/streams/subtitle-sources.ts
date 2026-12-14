/**
 * The subtitle files the player offers: the captions the provider serves with its stream (timed
 * to its cut, so they come first) and the files telescope's subtitle service lists, grouped by
 * language. The player shows one choice per language, its best file first, and falls back to the
 * next files of that language when one can't be read. The service's list is fetched alongside the stream lookup (`fetch-subtitle-list.ts`);
 * a failure leaves only the provider's captions, never blocks playback.
 * @module
 */

import type { Subtitle } from '@stargazing/telescope';
import type { ProviderCaption } from './playable-stream.ts';
import { SUBTITLE_SERVICE_ORIGIN } from './telescope-origins.ts';

/** A file of the subtitle service. */
export interface ListedSubtitle {
	readonly url: string;
	/** ISO 639-1. */
	readonly language: string;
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
	/** ISO 639-1: a file in an unknown language isn't offered. */
	readonly language: string;
	readonly format: 'srt' | 'vtt';
	readonly hearingImpaired: boolean;
}

/**
 * The subtitle sources of one language, best first: the service's files (the plain ones before
 * those for the hearing impaired), then the provider's captions in the same order.
 */
export interface SubtitleLanguage {
	readonly language: string;
	readonly sources: readonly SubtitleSource[];
}

/** How many files of one language are tried, best first, before that language gives up. */
export const MAXIMUM_SUBTITLE_TRIES = 3;

/**
 * The service's files, keeping only those on its own origin: they are fetched directly, and the
 * content security policy allows no other.
 */
export function listedSubtitlesOf(subtitles: readonly Subtitle[]): readonly ListedSubtitle[] {
	return subtitles
		.filter((subtitle) => new URL(subtitle.url).origin === SUBTITLE_SERVICE_ORIGIN)
		.map(({ url, language, format }) => ({ url, language, format }));
}

/**
 * Every file offered: the provider's captions first, then the service's, without duplicates, nor
 * any in an unknown language.
 */
export function subtitleSources(
	captions: readonly ProviderCaption[],
	listed: readonly ListedSubtitle[]
): readonly SubtitleSource[] {
	const sources = new Map<string, SubtitleSource>();
	for (const caption of captions) {
		// A file in an unknown language is no use to choose by language: it isn't offered.
		if (caption.language === undefined) continue;
		const id = `provider:${caption.url}`;
		sources.set(id, {
			id,
			origin: 'provider',
			url: caption.url,
			language: caption.language,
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

/**
 * The files of the preferred language (the settings'), best first; none without a preferred
 * language or without its files.
 */
export function preferredSources(
	sources: readonly SubtitleSource[],
	language: string | undefined
): readonly SubtitleSource[] {
	if (language === undefined) return [];
	return groupByLanguage(sources).find((group) => group.language === language)?.sources ?? [];
}

/** The rank of a source in its language: the lower, the better. The service's files (the
   OpenSubtitles-family list) come first — the providers' own captions are often poor or mistimed,
   and the timing offset fixes a file that lags — hearing-impaired files after the plain ones. */
function rank(source: SubtitleSource): number {
	return source.origin === 'service' ? (source.hearingImpaired ? 1 : 0) : source.hearingImpaired ? 3 : 2;
}

/** The language listed first, whatever order the files came in. */
export const FIRST_LANGUAGE = 'en';

/**
 * `sources` grouped by language, English first, then each language where its first file came in
 * the list, its files best first (see {@link SubtitleLanguage}).
 */
export function groupByLanguage(sources: readonly SubtitleSource[]): readonly SubtitleLanguage[] {
	const groups = new Map<string, SubtitleSource[]>();
	for (const source of sources) {
		const group = groups.get(source.language);
		if (group === undefined) groups.set(source.language, [source]);
		else group.push(source);
	}
	return [...groups]
		.toSorted(
			([first], [second]) => Number(second === FIRST_LANGUAGE) - Number(first === FIRST_LANGUAGE)
		)
		.map(([language, grouped]) => ({
			language,
			sources: grouped.toSorted((first, second) => rank(first) - rank(second))
		}));
}
