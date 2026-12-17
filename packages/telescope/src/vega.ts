/**
 * Vega and Vega Dub, telescope's anime providers: the library's own, beside the stream API's.
 * Both are MegaPlay (`megaplay.buzz`, the library HiAnime served, which anisuge.tv and others
 * play): Vega its original version, the anime's own audio with subtitles, Vega Dub its English
 * dub, a version of Vega (`Provider.versionOf`): the two are separate streams, whose cuts differ
 * by a few seconds, and an interface shows them as one provider with a choice of audio. MegaPlay knows titles by their MyAnimeList id, which the bundled anime mapping gives
 * (`anime-mapping.ts`); a title it doesn't know isn't asked of them.
 *
 * Each answers like the stream API's providers (`ProviderReply`): a playlist the lookup then reads
 * the same way, with captions, a thumbnail index, and the intro and outro of its cut.
 *
 * A lookup imports this module on first use (`findStreams`), so a bundler makes it, with the
 * mapping, a chunk of its own: the library's own chunk stays small.
 *
 * @module
 */
import * as v from 'valibot';
import mappingRows from './anime-mapping.json' with { type: 'json' };
import {
	animeEpisode,
	createAnimeMapping,
	isMappedAnime,
	type AnimeMapping
} from './anime-mapping.ts';
import { HEARING_IMPAIRED_WORDS, languageFromWords, type Caption } from './captions.ts';
import type { EpisodePlace, Media } from './media.ts';
import {
	embedPageUrl,
	fetchFileId,
	fetchSources,
	type MegaplayLanguage,
	type MegaplayPart
} from './megaplay.ts';
import type { OwnProviderContext, OwnProviders } from './own-providers.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply, StreamAudio } from './provider-reply.ts';
import { HttpsUrlSchema } from './schemas.ts';
import type { SkipTimes, TimeRange } from './skip-times.ts';
import type { Provider } from './stream-api.ts';
import type { StreamHostFetch } from './stream-hosts.ts';

/** The original version's provider, which Vega Dub is a version of. */
const VEGA = 'Vega';

/**
 * Vega's providers by name, each with the MegaPlay version it serves. The stream API names its
 * providers after stars too: one it lists under either name is never asked, being unverified, and
 * the live check fails on it as a new provider, so the clash is seen.
 */
const VEGA_LANGUAGES: ReadonlyMap<string, MegaplayLanguage> = new Map([
	[VEGA, 'sub'],
	['Vega Dub', 'dub']
]);

/**
 * Vega's providers, in the order a lookup lists them: the original version first, then the dub,
 * a version of it (`Provider.versionOf`). MegaPlay serves 1080p at most.
 */
export const VEGA_PROVIDERS: readonly Provider[] = Object.freeze(
	[...VEGA_LANGUAGES].map(([name, language]): Provider => ({
		name,
		supports4k: false,
		siteStatus: 'ok',
		audio: audioOf(language),
		versionOf: name === VEGA ? undefined : VEGA,
		language: undefined,
		tier: 1
	}))
);

let bundled: AnimeMapping | undefined;

/** The bundled anime mapping (`anime-mapping.json`), read on first use, then kept. */
export function bundledAnimeMapping(): AnimeMapping {
	bundled ??= createAnimeMapping(mappingRows);
	return bundled;
}

/** Vega's providers, when the anime `mapping` knows `media`'s title; none otherwise. */
export function vegaProviders(
	media: Media,
	mapping: AnimeMapping,
	context: OwnProviderContext
): OwnProviders {
	if (!isMappedAnime(media, mapping)) {
		return {
			providers: [],
			request: (provider) => Promise.resolve(providerFailure('failed', `${provider} is not Vega's`))
		};
	}
	const options = { mapping, fetch: context.fetch, episodePlace: context.episodePlace };
	return {
		providers: VEGA_PROVIDERS,
		request: (provider, requested, signal) => requestVegaReply(provider, requested, options, signal)
	};
}

/** What Vega's requests need beside the provider and the media. */
export interface VegaRequestOptions {
	/** The anime mapping (`bundledAnimeMapping`). */
	readonly mapping: AnimeMapping;
	/** Requests MegaPlay's pages and files, which need headers a page can't send. */
	readonly fetch: StreamHostFetch;
	/** Where the episode stands among the series' numbered seasons (see `LookupOptions`). */
	readonly episodePlace: EpisodePlace | undefined;
}

/**
 * Asks Vega's provider `provider` for `media`: its MyAnimeList entry and episode from the
 * mapping, the file of that episode's version from its embed page, then the file's sources.
 *
 * Fails with `notFound` when the mapping or MegaPlay doesn't have it; see `fetchFileId` and
 * `fetchSources` for the rest. Rejects like `fetch` when a request itself fails.
 */
export async function requestVegaReply(
	provider: string,
	media: Media,
	options: VegaRequestOptions,
	signal: AbortSignal
): Promise<ProviderResult<ProviderReply>> {
	const language = VEGA_LANGUAGES.get(provider);
	if (language === undefined) return providerFailure('failed', `${provider} is not Vega's`);
	const episode = animeEpisode(media, options.episodePlace, options.mapping);
	if (episode === undefined) {
		return providerFailure('notFound', 'the anime mapping has no MyAnimeList episode for it');
	}
	const pageUrl = embedPageUrl(episode.malId, episode.episode, language);
	const fileId = await fetchFileId(options.fetch, pageUrl, language, signal);
	if (!fileId.ok) return fileId;
	const sources = await fetchSources(options.fetch, fileId.value, signal);
	if (!sources.ok) return sources;
	const { playlistUrl, tracks, intro, outro } = sources.value;
	return {
		ok: true,
		value: {
			url: playlistUrl,
			format: 'hls',
			headerSet: 'megaplay',
			captions: parseLabelledCaptions(tracks),
			thumbnailsUrl: thumbnailsUrlOf(tracks),
			thumbnails: [],
			chaptersUrl: undefined,
			audio: audioOf(language),
			language: undefined,
			skipTimes: intro === undefined && outro === undefined ? undefined : skipTimesOf(intro, outro),
			matchedByName: false
		}
	};
}

/** The audio of a MegaPlay version's streams. */
function audioOf(language: MegaplayLanguage): StreamAudio {
	return language === 'dub' ? 'englishDub' : 'original';
}

/** An entry of `tracks` that is a thumbnail index. */
const ThumbnailsTrackSchema = v.object({ kind: v.literal('thumbnails'), file: HttpsUrlSchema });

/** The thumbnail index among `tracks`, `{ kind: "thumbnails", file }`, if any. */
function thumbnailsUrlOf(tracks: unknown): string | undefined {
	if (!Array.isArray(tracks)) return undefined;
	const entries: readonly unknown[] = tracks;
	for (const entry of entries) {
		const track = v.safeParse(ThumbnailsTrackSchema, entry);
		if (track.success) return track.output.file;
	}
	return undefined;
}

/** MegaPlay's parts as skip times. */
function skipTimesOf(intro: MegaplayPart | undefined, outro: MegaplayPart | undefined): SkipTimes {
	const ranges = (part: MegaplayPart | undefined): readonly TimeRange[] =>
		// An unknown part is reported as 0/0: no part at all.
		part === undefined || part.end <= part.start ? [] : [{ start: part.start, end: part.end }];
	return { intro: ranges(intro), recap: [], outro: ranges(outro), preview: [] };
}

/** One entry of Vega's `tracks`, a caption file: its thumbnail index is another kind. */
const LabelledCaptionSchema = v.object({
	kind: v.literal('captions'),
	file: HttpsUrlSchema,
	label: v.pipe(v.string(), v.nonEmpty(), v.maxLength(100))
});

/**
 * Reads the caption files of Vega's `tracks`,
 * `[{ kind: "captions", file: "https://…/eng-2.vtt", label: "English", default: true }]`, the
 * language from the label ("Portuguese (Portuguese - (Brazilian))" is `pt`). Best effort like
 * `parseCaptions`: an entry of another kind, without an `https:` URL, or whose file isn't WebVTT
 * or SRT (by its extension) is left out.
 */
export function parseLabelledCaptions(entries: unknown): readonly Caption[] {
	if (!Array.isArray(entries)) return [];
	const captions: Caption[] = [];
	for (const value of entries) {
		const entry = v.safeParse(LabelledCaptionSchema, value);
		if (!entry.success) continue;
		const { file: url } = entry.output;
		const label = entry.output.label.trim();
		if (label === '') continue;
		const extension = /\.(vtt|srt)$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase();
		const format = extension === 'vtt' || extension === 'srt' ? extension : undefined;
		if (format === undefined) continue;
		const words = label.toLowerCase().split(/[^a-z]+/);
		captions.push({
			url,
			language: languageFromWords(words),
			label,
			format,
			hearingImpaired: words.some((word) => HEARING_IMPAIRED_WORDS.has(word))
		});
	}
	return captions;
}
