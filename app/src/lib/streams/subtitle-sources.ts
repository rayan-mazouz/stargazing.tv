/**
 * The subtitle files the player offers: the captions the provider serves with its stream (timed
 * to its cut, so they come first) and the files telescope's subtitle service lists, grouped by
 * language. The player shows one choice per language, its best file first, and falls back to the
 * next files of that language when one can't be read. The service's list is fetched alongside the stream lookup (`fetch-subtitle-list.ts`);
 * a failure leaves only the provider's captions, never blocks playback.
 * @module
 */

import type { Subtitle } from '@stargazing/telescope';
import type { PlaybackHeaderSet } from '#lib/platform/stream-proxy.ts';
import type { ProviderCaption } from './playable-stream.ts';
import { SUBTITLE_SERVICE_ORIGIN } from './telescope-origins.ts';

/** A file of the subtitle service. */
export interface ListedSubtitle {
	readonly url: string;
	/** ISO 639-1. */
	readonly language: string;
	readonly format: 'srt' | 'vtt';
	/** The file's own name, which usually tells which release it was synced to. */
	readonly name: string;
}

/** What every subtitle file the player offers has. */
interface SubtitleSourceFile {
	/** Unique in a list: the key of `{#each}`. */
	readonly id: string;
	readonly url: string;
	/** ISO 639-1: a file in an unknown language isn't offered. */
	readonly language: string;
	readonly format: 'srt' | 'vtt';
	readonly hearingImpaired: boolean;
	/**
	 * The file's own name, when it has one (the service's files do, and it usually tells which
	 * release the file was synced to); the provider's captions haven't.
	 */
	readonly name?: string;
}

/**
 * A subtitle file the player offers: from the `provider` (fetched through the stream proxy, with
 * its stream's headers) or the subtitle `service` (fetched directly).
 */
export type SubtitleSource =
	| (SubtitleSourceFile & { readonly origin: 'provider'; readonly headerSet: PlaybackHeaderSet })
	| (SubtitleSourceFile & { readonly origin: 'service' });

/**
 * The subtitle sources of one language, best first: the provider's captions
 * (those for the hearing impaired after the others), then the service's files in its order.
 */
export interface SubtitleLanguage {
	readonly language: string;
	readonly sources: readonly SubtitleSource[];
}

/** How many files of one language are tried, best first, before that language gives up. */
export const MAXIMUM_SUBTITLE_TRIES = 3;

/**
 * How many files of one language the player reads to merge and order them: the list is the
 * service's and the providers', small enough that reading these is quick.
 */
export const MAXIMUM_SUBTITLE_READS = 8;

/**
 * The service's files, keeping only those on its own origin: they are fetched directly, and the
 * content security policy allows no other.
 */
export function listedSubtitlesOf(subtitles: readonly Subtitle[]): readonly ListedSubtitle[] {
	return subtitles
		.filter((subtitle) => new URL(subtitle.url).origin === SUBTITLE_SERVICE_ORIGIN)
		.map(({ url, language, format, name }) => ({ url, language, format, name }));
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
			headerSet: caption.headerSet,
			url: caption.url,
			language: caption.language,
			format: caption.format,
			hearingImpaired: caption.hearingImpaired
		});
	}
	for (const subtitle of listed) {
		const id = `service:${subtitle.url}`;
		// The service's files are for the hearing impaired only when their name says so: the list
		// says nothing of it.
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

/** The rank of a source in its language: the lower, the better. The provider's own captions come
   first: they are timed to the provider's cut, which the service's files for another release may
   not be. */
function rank(source: SubtitleSource): number {
	if (source.origin === 'service') return 2;
	return source.hearingImpaired ? 1 : 0;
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
