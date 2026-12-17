/**
 * Stream lookup: asks every provider at once and reports each one's answer as
 * soon as it is known, with what a player and a downloader need to know about
 * its stream, and the captions, thumbnails and chapters that come with it.
 *
 * @module
 */
import type { Caption } from './captions.ts';
import { startDeadline } from './deadline.ts';
import { errorMessage, readUpTo } from './http.ts';
import { betelgeuseProviders } from './betelgeuse.ts';
import { capellaProviders } from './capella.ts';
import {
	assertValidEpisodePlace,
	assertValidMedia,
	assertValidTitleHints,
	type EpisodePlace,
	type Media,
	type TitleHints
} from './media.ts';
import { readMediaFormat } from './media-format.ts';
import { miawProviders } from './miaw-providers.ts';
import { readMuxedAudio, type MuxedAudioTrack } from './muxed-audio.ts';
import { withOwnProviders, type OwnProviderContext, type OwnProviders } from './own-providers.ts';
import {
	compareVariants,
	isMasterPlaylist,
	parseMasterPlaylist,
	parseMediaPlaylist,
	resolveUrl,
	unknownVariant,
	type MediaPlaylist,
	type AudioRendition,
	type Encryption,
	type Variant
} from './playlist.ts';
import { probeGroupRendition, withProbedMedia } from './probe.ts';
import {
	providerFailure,
	type FailureStatus,
	type ProviderFailure,
	type ProviderResult
} from './provider-failure.ts';
import { readProgressiveMp4, type ProgressiveMp4 } from './progressive-mp4.ts';
import type { ProviderReply, RequestReply, StreamAudio } from './provider-reply.ts';
import { failure, success, type Result, type TelescopeError } from './result.ts';
import { rigelProviders } from './rigel.ts';
import type { SkipTimes } from './skip-times.ts';
import {
	detectSegmentFormat,
	isLostFile,
	LOST_FILE_HEAD_LENGTH,
	LOST_SEGMENTS,
	mediaHeadOf,
	type Container,
	type MediaHead,
	type SegmentFormat
} from './segments.ts';
import { fetchProviders, requestProviderReply, type Provider } from './stream-api.ts';
import {
	fetchFromStreamHost,
	fetchPlaylist,
	globalStreamHostFetch,
	type PlaybackHeaderSet,
	type StreamHostFetch
} from './stream-hosts.ts';
import type { Thumbnail } from './thumbnails.ts';
import { runtimesAgree } from './title-match.ts';
import type * as Vega from './vega.ts';
import { verifiedProviders } from './verified-providers.ts';

/**
 * How long one provider gets for all its requests (the stream API, the
 * playlists and the start of a segment). Measured in December 2026: every
 * successful answer took under 1.2 s one title at a time, and under 6.7 s
 * with 80 lookups at once, while Sirius took up to 30 s to fail. Some
 * networks reach the stream API in 7-11 s a request (measured on a French
 * home connection that evening), so 15 s keeps them working without waiting
 * long on a provider that is down.
 */
export const PROVIDER_TIMEOUT_MS = 15_000;

/**
 * How long a tier-two provider (`Provider.tier`) gets for all its requests: Rigel's and Capella's
 * lookups take several requests in a row, and Capella's and Deneb's MP4 files a few megabytes of
 * index (2.9 MiB for a 54-minute episode, 8.3 MiB for a 2 h 25 movie) before their stream is
 * known. A player keeps them coming in the
 * background while another provider's stream plays, so they can take this long on a slow
 * connection without holding anything back.
 */
export const TIER_TWO_PROVIDER_TIMEOUT_MS = 60_000;

/**
 * Longest placeholder, in seconds, when the title's runtime is known. Some providers answer a
 * title that isn't out with a short video instead: Nebula with 60 s of white text on black
 * ("Avengers Doomsday is not out until December 18, 2026", TMDB 1003596, December 2026), others
 * with a trailer. Five minutes covers both, and stays far below any feature or episode.
 */
export const PLACEHOLDER_MAX_DURATION = 300;

/**
 * A stream of at most `PLACEHOLDER_MAX_DURATION` is a placeholder only when it is also shorter
 * than this share of the runtime. Real streams run close to their listed runtime: TMDB rounds it
 * to the minute, and a provider's cut may lack a few minutes (credits, another edition), but
 * never half of it. A 2.5-minute trailer is under half of any feature's runtime, while a
 * three-minute short listed at three minutes stays `available`.
 */
export const PLACEHOLDER_MAX_SHARE_OF_RUNTIME = 0.5;

/**
 * Longest placeholder, in seconds, when the runtime is unknown (missing on TMDB, or 0). Nothing
 * tells a trailer from a short film then, so only streams as short as the "not out until …"
 * videos seen count: real content this short is rare, and a real stream is never hidden for
 * being a few minutes long.
 */
export const PLACEHOLDER_MAX_DURATION_WITHOUT_RUNTIME = 90;

/**
 * What one provider said about the requested movie or episode.
 *
 * - `available`: it has it, and this library can read its stream.
 * - `notFound`: it doesn't have it.
 * - `unreleased`: it answered with a placeholder video (a "not out until …"
 *   clip, or a trailer) instead of the title (see `isPlaceholder`).
 * - `failed`: the provider or its host failed (an error status, a network
 *   error, no answer within `PROVIDER_TIMEOUT_MS`, marked offline by the
 *   site). Usually temporary.
 * - `blocked`: the host refused to serve the playlist or a segment. Usually
 *   the playback headers didn't reach it (see `StreamHostFetch`); otherwise
 *   the host changed its rules.
 * - `outdated`: the provider answered something this library doesn't
 *   understand (the reply didn't decrypt, unexpected JSON, an unknown
 *   playlist, segment format or encryption). The site changed, and the
 *   library needs updating.
 *
 * Camera recordings can't be told apart: their replies, playlists and files
 * look exactly like a proper release's (checked in December 2026 on titles
 * still in cinemas), so they come back `available`.
 */
export type ProviderReport =
	| { readonly provider: string; readonly status: 'available'; readonly stream: Stream }
	| { readonly provider: string; readonly status: FailureStatus; readonly reason: string };

/** A playable stream, read as HLS, with what a player and a downloader need to know about it. */
export interface Stream {
	/** Name of the provider, e.g. "Nebula", "Light", "Polaris", "Vega", "Rigel", "Betelgeuse". */
	readonly provider: string;
	/**
	 * An HLS playlist (a master playlist when the provider offers several qualities, otherwise a
	 * single media playlist), or one MP4 file (`progressiveMp4`). Polaris's, Rigel's,
	 * Betelgeuse's and Deneb's URLs carry a signed token that expires after an hour or a few (look
	 * the stream up again after that). The others have no token, but their host domains may
	 * change.
	 */
	readonly url: string;
	/**
	 * When `url` is one MP4 file with its index first (Deneb's, Capella's on some episodes), that
	 * index: play it as HLS with `progressiveMp4Playlist`, `progressiveMp4InitSegment` and
	 * `progressiveMp4Fragment`. `undefined` for an HLS playlist.
	 */
	readonly progressiveMp4: ProgressiveMp4 | undefined;
	/**
	 * The headers every playlist, key, segment, caption and thumbnail request needs: those of this
	 * set (`PLAYBACK_HEADERS`).
	 */
	readonly headerSet: PlaybackHeaderSet;
	/**
	 * Qualities, best first (see `compareVariants`). A provider without a
	 * master playlist (Polaris) has a single variant. The best one is probed
	 * when its playlist declares no codecs (see `Variant`).
	 */
	readonly variants: readonly Variant[];
	/**
	 * URL of the variant the lookup probed (the best, when its playlist declares no codecs),
	 * whether its media could be read or not: probing it again with `probeVariant` costs the same
	 * requests for the same answer, so a variant of this URL whose `codecs` are still `undefined`
	 * can't be probed. `undefined` when the lookup probed none (every codec declared).
	 */
	readonly probedVariantUrl: string | undefined;
	/**
	 * Audio tracks served separately from the video, which a player plays
	 * with the variants of their group and a downloader fetches and muxes
	 * itself: Light's always, Nebula's on a few titles (Squid Game, Money
	 * Heist). Empty when the audio is in the video's segments (most of
	 * Nebula's, Polaris's). When the best variant is probed, so is the
	 * rendition it plays by default.
	 */
	readonly audioRenditions: readonly AudioRendition[];
	/** Duration in seconds, from the best variant's media playlist. */
	readonly duration: number;
	/**
	 * Container of the segments: `mpegTs`, or `fragmentedMp4`, whose media
	 * playlists start with an init segment (`#EXT-X-MAP`) to put before the
	 * fragments. Read from the best variant's init segment when it has one,
	 * otherwise from its first segment, after unwrapping.
	 */
	readonly container: Container;
	/**
	 * True when each segment is a PNG image with the real data hidden inside
	 * (Polaris). Players and downloaders must pass every segment through
	 * `unwrapSegment` first. Read from the same file as `container`.
	 */
	readonly segmentsWrappedInPng: boolean;
	/** How segments are encrypted, from the best variant's playlist; `undefined` when they aren't. */
	readonly encryption: Encryption | undefined;
	/** True when segments are byte ranges of larger files (`#EXT-X-BYTERANGE`). */
	readonly byteRangeSegments: boolean;
	/**
	 * Captions the provider serves with this stream, in its order, timed to
	 * its cut: prefer them to `getSubtitles`' files, which may be synced to
	 * another release. Empty when it has none.
	 */
	readonly captions: readonly Caption[];
	/**
	 * WebVTT index of seek-preview thumbnail sprites (read it with
	 * `getThumbnails`), or `undefined` when the provider has none. Fetching it
	 * costs a request, so the lookup leaves it to the player.
	 */
	readonly thumbnailsUrl: string | undefined;
	/**
	 * Seek-preview thumbnails the provider lists in its reply (Rigel's, from Castle's sprites), in
	 * time order, without an index to fetch; empty otherwise. Fetch their images like segments.
	 */
	readonly thumbnails: readonly Thumbnail[];
	/** WebVTT chapter list (read it with `getChapters`), or `undefined` when the provider has none. */
	readonly chaptersUrl: string | undefined;
	/**
	 * The audio in the segments, when the provider says (Vega, Vega Dub); `undefined`
	 * otherwise. A separate rendition names its own language.
	 */
	readonly audio: StreamAudio | undefined;
	/**
	 * The language of the audio in the segments (ISO 639-1), when the provider says (French for
	 * the French-dubbed providers); `undefined` otherwise. A separate rendition (`audioRenditions`)
	 * or a muxed track (`muxedAudio`) names its own.
	 */
	readonly language: string | undefined;
	/**
	 * The audio tracks of MPEG-TS segments that carry several (Rigel's, one per language), read
	 * from the best variant's first segment; empty for one. The first plays unless every
	 * segment goes through `selectMuxedAudio` first.
	 */
	readonly muxedAudio: readonly MuxedAudioTrack[];
	/**
	 * The intro and outro of this provider's cut, when it gives them (Vega, Vega Dub): use
	 * them for this stream when TheIntroDB (`getSkipTimes`) has none.
	 */
	readonly skipTimes: SkipTimes | undefined;
}

/** Options of `findStreams`. */
export interface LookupOptions {
	/** Used for every request to a stream host. Defaults to the global `fetch`. */
	readonly fetch?: StreamHostFetch;
	/** Stops the lookup: pending requests are aborted and no more reports come. */
	readonly signal?: AbortSignal;
	/**
	 * The movie's or episode's runtime on TMDB, in seconds (for an episode, its
	 * own, not the series' usual one). Tells a placeholder from short content
	 * (see `isPlaceholder`). Leave it out, or pass TMDB's 0, when unknown.
	 */
	readonly runtimeSeconds?: number;
	/**
	 * For an episode, where it stands among the series' numbered seasons on TMDB, by place: Vega
	 * finds episodes by it, since anime lists count by place where TMDB keeps numbers across seasons
	 * (One Piece's season 15 runs from 581), and number some long series across seasons (Naruto,
	 * Detective Conan, Gintama, recent seasons of One Piece). Leave it out for a special, or when
	 * unknown: Vega then looks an episode up by its number in its season, and those numbered
	 * across seasons are `notFound` on it.
	 */
	readonly episodePlace?: EpisodePlace;
	/**
	 * The title's names, year and countries on TMDB. Rigel and Capella know titles by name: they
	 * are asked only with these (see `TitleHints`).
	 */
	readonly title?: TitleHints;
}

/**
 * The providers being asked, and their reports as they arrive. Iterate it
 * once: each report comes as soon as that provider's answer is known, in
 * whatever order they finish, so playback can start before the slowest
 * provider answers. Every provider in `providers` gets exactly one report,
 * unless the lookup is stopped: by the caller's signal, or by leaving the
 * loop early, which aborts the pending requests.
 */
export interface StreamLookup extends AsyncIterable<ProviderReport> {
	/**
	 * Every provider asked: the verified ones the site lists, in the site's order, then
	 * telescope's own (see `OwnProviders`): Vega's when the anime mapping knows the title, Rigel
	 * and Capella when the title's names are given, Betelgeuse, Deneb and Spica for anything but
	 * a special.
	 */
	readonly providers: readonly Provider[];
	/**
	 * Why none of the stream API's providers was asked, when telescope's own were asked alone:
	 * its list couldn't be fetched, or names none of the verified providers (`invalidResponse`);
	 * `undefined` otherwise. When none of the own providers has the title either, that, not their
	 * answer, is why nothing plays.
	 */
	readonly providerListFailure: TelescopeError | undefined;
}

/**
 * Looks up a movie or episode on every verified provider of the stream API
 * at once (see `VERIFIED_PROVIDERS`; the others the site lists are never
 * asked), and on telescope's own: Vega's (`VEGA_PROVIDERS`) when the anime
 * mapping knows the title, Rigel and Capella when `options.title` is given,
 * Betelgeuse, Deneb and Spica (French dubs) for anything but a special.
 *
 * Fetches the stream API's provider list first: its failure is the only one
 * returned here (see `TelescopeError`), `invalidResponse` included when the
 * list names none of the verified providers, unless own providers are asked,
 * which then are alone. Then each provider costs four requests (the stream API,
 * the master and media playlists, and the first `MEDIA_HEAD_LENGTH` bytes of
 * the init segment or first segment; Vega one more, its embed page; Rigel and
 * Capella a search and a title's details or two more, Rigel's security key
 * once in a while; Betelgeuse its player page; Spica a player page and its
 * playlist once more, and with Deneb, one `/api/watch` for both; Deneb its
 * index instead of the playlists and segment), two more when the best variant's audio is separate and
 * must be probed, and at most `PROVIDER_TIMEOUT_MS` (`TIER_TWO_PROVIDER_TIMEOUT_MS` for a
 * tier-two provider, see `Provider.tier`).
 *
 * @throws RangeError when `media` holds an invalid id or number,
 *   `runtimeSeconds` isn't a non-negative finite number, `episodePlace`
 *   holds a place that isn't a positive whole number, or `title` holds an
 *   empty or overlong name, an impossible year or a country that isn't an
 *   ISO 3166-1 code.
 * @example
 * const lookup = await findStreams({ kind: "movie", tmdbId: 27205 }, { fetch: proxyFetch, runtimeSeconds: 148 * 60 });
 * if (lookup.ok) {
 *   for await (const report of lookup.value) {
 *     if (report.status === "available") console.log(report.provider, report.stream.variants[0]?.height);
 *     else console.log(report.provider, report.status, report.reason);
 *   }
 * }
 */
export async function findStreams(
	media: Media,
	options: LookupOptions = {}
): Promise<Result<StreamLookup>> {
	assertValidMedia(media);
	const runtime = options.runtimeSeconds;
	if (runtime !== undefined && !(Number.isFinite(runtime) && runtime >= 0)) {
		throw new RangeError(`runtimeSeconds must be a non-negative number, got ${String(runtime)}`);
	}
	const place = options.episodePlace;
	if (place !== undefined) assertValidEpisodePlace(place);
	if (options.title !== undefined) assertValidTitleHints(options.title);
	const [vegaModule, listed] = await Promise.all([loadVega(), fetchProviders(options.signal)]);
	const families = ownProviderFamilies(media, options, vegaModule);
	const own = families.flatMap((family) => family.providers);
	if (!listed.ok && own.length === 0) return listed;
	const verified = listed.ok ? verifiedProviders(listed.value) : [];
	if (verified.length === 0 && own.length === 0) {
		return failure('invalidResponse', 'provider list names none of the verified providers');
	}
	const listFailure: TelescopeError | undefined = !listed.ok
		? listed.error
		: verified.length === 0
			? { kind: 'invalidResponse', message: 'provider list names none of the verified providers' }
			: undefined;
	const request = withOwnProviders(requestProviderReply, families);
	return {
		ok: true,
		value: createStreamLookup([...verified, ...own], media, options, request, listFailure)
	};
}

/**
 * The families of telescope's own providers for `media`: Vega's (when its module could be
 * loaded), Rigel, Capella, Betelgeuse, and miaw.tv's (Deneb and Spica), each with those of its
 * providers that may have it.
 */
export function ownProviderFamilies(
	media: Media,
	options: LookupOptions,
	vega: typeof Vega | undefined
): readonly OwnProviders[] {
	const context: OwnProviderContext = {
		fetch: options.fetch ?? globalStreamHostFetch,
		episodePlace: options.episodePlace,
		title: options.title,
		runtime: options.runtimeSeconds
	};
	return [
		...(vega === undefined ? [] : [vega.vegaProviders(media, vega.bundledAnimeMapping(), context)]),
		rigelProviders(media, context),
		capellaProviders(media, context),
		betelgeuseProviders(media, context),
		miawProviders(media, context)
	];
}

let vegaModule: Promise<typeof Vega | undefined> | undefined;

/**
 * Vega's module, with the anime mapping, imported on first use: a bundler makes them a chunk of
 * their own. `undefined` when that chunk can't be loaded (an app offline, or updated since it
 * started): the lookup then asks the stream API's providers alone, and the next one tries again.
 */
function loadVega(): Promise<typeof Vega | undefined> {
	vegaModule ??= import('./vega.ts').catch(() => {
		vegaModule = undefined;
		return undefined;
	});
	return vegaModule;
}

/**
 * Orders streams best first, by their best variant (see `compareVariants`):
 * higher nominal height, then higher bandwidth; an unknown resolution ranks
 * last. Codecs and HDR aren't considered: check what the device can play
 * first.
 */
export function compareStreams(first: Stream, second: Stream): number {
	const unknown = unknownVariant('');
	return compareVariants(first.variants[0] ?? unknown, second.variants[0] ?? unknown);
}

/**
 * Builds the lookup over a known provider list. Separate from `findStreams`
 * so tests can replace the providers' services with `requestReply`.
 */
export function createStreamLookup(
	providers: readonly Provider[],
	media: Media,
	options: LookupOptions,
	requestReply: RequestReply,
	providerListFailure?: TelescopeError
): StreamLookup {
	async function* reports(): AsyncGenerator<ProviderReport, void, undefined> {
		const controller = new AbortController();
		const abort = (): void => {
			controller.abort(options.signal?.reason);
		};
		if (options.signal?.aborted) return;
		options.signal?.addEventListener('abort', abort, { once: true });
		try {
			const streamHostFetch = options.fetch ?? globalStreamHostFetch;
			const pending = new Map(
				providers.map((provider, index) => [
					index,
					checkProvider(
						provider,
						media,
						options.runtimeSeconds,
						streamHostFetch,
						controller.signal,
						requestReply
					).then((report) => ({ index, report }))
				])
			);
			while (pending.size > 0) {
				const { index, report } = await Promise.race(pending.values());
				pending.delete(index);
				if (controller.signal.aborted) return;
				yield report;
			}
		} finally {
			options.signal?.removeEventListener('abort', abort);
			controller.abort();
		}
	}
	return Object.assign(reports(), { providers, providerListFailure });
}

/** Runs every check for one provider and turns the outcome into its report. Never rejects. */
async function checkProvider(
	provider: Provider,
	media: Media,
	runtime: number | undefined,
	fetch: StreamHostFetch,
	signal: AbortSignal,
	requestReply: RequestReply
): Promise<ProviderReport> {
	const name = provider.name;
	if (provider.siteStatus !== 'ok') {
		return {
			provider: name,
			status: 'failed',
			reason: `marked "${provider.siteStatus.slice(0, 50)}" by the site`
		};
	}
	const timeout = provider.tier === 2 ? TIER_TWO_PROVIDER_TIMEOUT_MS : PROVIDER_TIMEOUT_MS;
	const deadline = startDeadline(signal, timeout);
	const timedOut: ProviderReport = {
		provider: name,
		status: 'failed',
		reason: `no answer within ${String(timeout / 1000)} s`
	};
	try {
		const reply = await requestReply(name, media, deadline.signal);
		const stream = reply.ok
			? await inspectStream(name, reply.value, runtime, fetch, deadline.signal)
			: reply;
		if (deadline.timedOut()) return timedOut;
		if (!stream.ok) return { provider: name, status: stream.status, reason: stream.reason };
		return { provider: name, status: 'available', stream: stream.value };
	} catch (error) {
		if (deadline.timedOut()) return timedOut;
		return { provider: name, status: 'failed', reason: errorMessage(error) };
	} finally {
		deadline.dispose();
	}
}

/**
 * Reads a stream's playlists to learn its qualities, audio tracks and
 * duration, then the start of the best quality's init segment (or first
 * segment) to learn its format and, when its playlist doesn't declare them,
 * its codecs. Captions, thumbnails and chapters come from the reply as they
 * are.
 *
 * Fails with "unreleased" for a placeholder video; see `fetchPlaylist`,
 * `parseMasterPlaylist`, `parseMediaPlaylist` and `detectSegmentFormat` for
 * the rest. Media that can't be probed only leaves the best variant's codecs
 * unknown. Rejects like `fetch` when a request itself fails.
 */
async function inspectStream(
	provider: string,
	reply: ProviderReply,
	runtime: number | undefined,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<Stream>> {
	if (reply.format === 'progressiveMp4') {
		return inspectProgressiveMp4(provider, reply, runtime, fetch, signal);
	}
	const { url, headerSet } = reply;
	const playlist = await fetchPlaylist(fetch, url, headerSet, signal);
	if (!playlist.ok) return playlist;
	const master = isMasterPlaylist(playlist.value)
		? parseMasterPlaylist(playlist.value, url)
		: { ok: true as const, value: { variants: [unknownVariant(url)], audioRenditions: [] } };
	if (!master.ok) return master;
	const [best, ...others] = master.value.variants;
	if (best === undefined) return providerFailure('outdated', 'master playlist lists no variants');

	const mediaPlaylist =
		best.url === url ? playlist : await fetchPlaylist(fetch, best.url, headerSet, signal);
	if (!mediaPlaylist.ok) return mediaPlaylist;
	const media = parseMediaPlaylist(mediaPlaylist.value, best.url);
	if (!media.ok) return media;
	const { duration, encryption, byteRangeSegments } = media.value;
	const durationFailure = checkDuration(duration, runtime, reply.matchedByName);
	if (durationFailure !== undefined) return durationFailure;
	const mediaHead = mediaHeadOf(media.value);
	const probing = best.codecs === undefined && mediaHead.holdsTracks;
	const [head, rendition] = await Promise.all([
		readMediaHead(fetch, mediaHead, headerSet, signal),
		probing
			? probeGroupRendition(master.value.audioRenditions, best.audioGroup, {
					fetch,
					signal,
					headerSet
				})
			: success(undefined)
	]);
	if (!head.ok) return head;
	// Polaris's CDN answers a lost file with an image, not an error: a stream that lost segments
	// would break partway, so a few more are checked.
	if (head.value.wrappedInPng) {
		const sampled = await checkSampleSegments(fetch, media.value, best.url, headerSet, signal);
		if (!sampled.ok) return sampled;
	}
	const probed = rendition.ok ? rendition.value : undefined;

	return {
		ok: true,
		value: {
			provider,
			url,
			progressiveMp4: undefined,
			headerSet,
			variants: probing
				? [probeBest(best, head.value, rendition), ...others].sort(compareVariants)
				: master.value.variants,
			probedVariantUrl: best.codecs === undefined ? best.url : undefined,
			audioRenditions: master.value.audioRenditions.map((candidate) =>
				candidate.url === probed?.url ? probed : candidate
			),
			duration,
			container: head.value.container,
			segmentsWrappedInPng: head.value.wrappedInPng,
			encryption,
			byteRangeSegments,
			captions: reply.captions,
			thumbnailsUrl: reply.thumbnailsUrl,
			thumbnails: reply.thumbnails,
			chaptersUrl: reply.chaptersUrl,
			audio: reply.audio,
			language: reply.language,
			muxedAudio: head.value.container === 'mpegTs' ? readMuxedAudio(head.value.data) : [],
			skipTimes: reply.skipTimes
		}
	};
}

/**
 * Why a stream of `duration` seconds isn't the title, if it isn't: a placeholder (see
 * `isPlaceholder`), or, for a provider that found it by name, a runtime too far from TMDB's (see
 * `runtimesAgree`): another title of the same name.
 */
function checkDuration(
	duration: number,
	runtime: number | undefined,
	matchedByName: boolean
): ProviderFailure | undefined {
	if (isPlaceholder(duration, runtime)) {
		const seconds = String(Math.round(duration));
		return providerFailure('unreleased', `the stream is a ${seconds} s placeholder, not the title`);
	}
	if (matchedByName && !runtimesAgree(duration, runtime)) {
		const minutes = String(Math.round(duration / 60));
		return providerFailure('notFound', `its ${minutes}-minute stream is not the title's runtime`);
	}
	return undefined;
}

/**
 * Reads an MP4 file's index (see `readProgressiveMp4`) to describe it as HLS would: one variant,
 * fragmented MP4 in byte ranges of the file. Fails like `inspectStream`.
 */
async function inspectProgressiveMp4(
	provider: string,
	reply: ProviderReply,
	runtime: number | undefined,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<ProviderResult<Stream>> {
	const { url, headerSet } = reply;
	const file = await readProgressiveMp4(url, { headerSet, fetch, signal });
	if (!file.ok) return providerFailureOf(file.error);
	const { duration, video, audio } = file.value;
	const durationFailure = checkDuration(duration, runtime, reply.matchedByName);
	if (durationFailure !== undefined) return durationFailure;
	return {
		ok: true,
		value: {
			provider,
			url,
			progressiveMp4: file.value,
			headerSet,
			variants: [
				{
					url,
					width: video.width,
					height: video.height,
					bandwidth: progressiveMp4Bandwidth(file.value),
					codecs: [video.codec, audio?.codec ?? []].flat().join(','),
					hdr: video.hdr,
					frameRate: video.frameRate,
					audioGroup: undefined
				}
			],
			probedVariantUrl: undefined,
			audioRenditions: [],
			duration,
			container: 'fragmentedMp4',
			segmentsWrappedInPng: false,
			encryption: undefined,
			byteRangeSegments: true,
			captions: reply.captions,
			thumbnailsUrl: reply.thumbnailsUrl,
			thumbnails: reply.thumbnails,
			chaptersUrl: reply.chaptersUrl,
			audio: reply.audio,
			language: reply.language,
			muxedAudio: [],
			skipTimes: reply.skipTimes
		}
	};
}

/**
 * The average bits per second of an MP4 file's fragments, as a playlist would declare its
 * bandwidth; `undefined` for a file without duration.
 */
function progressiveMp4Bandwidth(file: ProgressiveMp4): number | undefined {
	if (file.duration <= 0) return undefined;
	const bytes = file.fragments.reduce((total, fragment) => total + fragment.byteRange.length, 0);
	return Math.round((bytes * 8) / file.duration);
}

/** A provider check's failure for a request's: the host refused, failed, or the file is unread. */
function providerFailureOf(error: TelescopeError): ProviderFailure {
	switch (error.kind) {
		case 'notFound':
			return providerFailure('blocked', error.message);
		case 'invalidResponse':
			return providerFailure('outdated', error.message);
		case 'network':
		case 'timeout':
		case 'aborted':
		case 'upstream':
			return providerFailure('failed', error.message);
		default: {
			const unhandled: never = error.kind;
			throw new Error(`Unhandled error kind: ${String(unhandled)}`);
		}
	}
}

/**
 * Reads the first bytes of the sample segments of a media playlist (at `playlistUrl`, see
 * `MediaPlaylist.sampleSegments`), at once, and fails with "failed" when its host lost one (see
 * `isLostFile`); see `fetchFromStreamHost` for the rest.
 */
async function checkSampleSegments(
	fetch: StreamHostFetch,
	playlist: MediaPlaylist,
	playlistUrl: string,
	headerSet: PlaybackHeaderSet,
	signal: AbortSignal
): Promise<ProviderResult<undefined>> {
	const results = await Promise.all(
		playlist.sampleSegments.map(async (segment): Promise<ProviderResult<undefined>> => {
			const url = resolveUrl(segment, playlistUrl);
			if (!url.ok) return url;
			const response = await fetchFromStreamHost(fetch, url.value, headerSet, signal);
			if (!response.ok) return response;
			const head = await readUpTo(response.value, LOST_FILE_HEAD_LENGTH);
			return isLostFile(head)
				? providerFailure('failed', LOST_SEGMENTS)
				: { ok: true, value: undefined };
		})
	);
	return results.find((result) => !result.ok) ?? { ok: true, value: undefined };
}

/**
 * Fetches the first bytes of a stream's init segment or first segment (see `mediaHeadOf`), and
 * recognises its format (see `fetchFromStreamHost` and `detectSegmentFormat`).
 */
async function readMediaHead(
	fetch: StreamHostFetch,
	head: MediaHead,
	headerSet: PlaybackHeaderSet,
	signal: AbortSignal
): Promise<ProviderResult<SegmentFormat>> {
	// No `Range`: a host that ignores it answers with the whole file, which a stream proxy must
	// refuse (a player would take it for the range); `readUpTo` reads the start and cancels.
	const response = await fetchFromStreamHost(fetch, head.url, headerSet, signal);
	if (!response.ok) return response;
	return detectSegmentFormat(await readUpTo(response.value, head.length));
}

/**
 * The best variant with what its media's start says (see `withProbedMedia`):
 * its own audio, or that of `rendition`, the one it plays by default. Left as
 * declared when its video can't be read.
 */
function probeBest(
	best: Variant,
	head: SegmentFormat,
	rendition: Result<AudioRendition | undefined>
): Variant {
	const format = readMediaFormat(head.data, head.container);
	if (!format.ok || format.value.video === undefined) return best;
	const { video, audio } = format.value;
	if (audio !== undefined) return withProbedMedia(best, video, success(audio.codec));
	return withProbedMedia(best, video, rendition.ok ? success(rendition.value?.codec) : rendition);
}

/**
 * True when a stream of `duration` seconds is a placeholder rather than the title: with a known
 * runtime (in seconds), at most `PLACEHOLDER_MAX_DURATION` and under
 * `PLACEHOLDER_MAX_SHARE_OF_RUNTIME` of it; without one (`undefined` or TMDB's 0), at most
 * `PLACEHOLDER_MAX_DURATION_WITHOUT_RUNTIME`.
 */
export function isPlaceholder(duration: number, runtime: number | undefined): boolean {
	if (runtime === undefined || runtime === 0) {
		return duration <= PLACEHOLDER_MAX_DURATION_WITHOUT_RUNTIME;
	}
	return (
		duration <= PLACEHOLDER_MAX_DURATION && duration < runtime * PLACEHOLDER_MAX_SHARE_OF_RUNTIME
	);
}
