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
import {
	assertValidEpisodePlace,
	assertValidMedia,
	type EpisodePlace,
	type Media
} from './media.ts';
import { readMediaFormat } from './media-format.ts';
import {
	compareVariants,
	isMasterPlaylist,
	parseMasterPlaylist,
	parseMediaPlaylist,
	unknownVariant,
	type AudioRendition,
	type Encryption,
	type Variant
} from './playlist.ts';
import { probeGroupRendition, withProbedMedia } from './probe.ts';
import { providerFailure, type FailureStatus, type ProviderResult } from './provider-failure.ts';
import type { ProviderReply, RequestReply, StreamAudio } from './provider-reply.ts';
import { failure, success, type Result, type TelescopeError } from './result.ts';
import type { SkipTimes } from './skip-times.ts';
import {
	detectSegmentFormat,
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

/** A playable HLS stream, with what a player and a downloader need to know about it. */
export interface Stream {
	/** Name of the provider, e.g. "Nebula", "Light", "Polaris", "Vega". */
	readonly provider: string;
	/**
	 * HLS playlist: a master playlist when the provider offers several
	 * qualities, otherwise a single media playlist. Polaris URLs carry a signed
	 * token that expires after about an hour (look the stream up again after
	 * that). The others have no token, but their host domains may change.
	 */
	readonly url: string;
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
	/** WebVTT chapter list (read it with `getChapters`), or `undefined` when the provider has none. */
	readonly chaptersUrl: string | undefined;
	/**
	 * The audio in the segments, when the provider says (Vega, Vega Dub); `undefined`
	 * otherwise. A separate rendition names its own language.
	 */
	readonly audio: StreamAudio | undefined;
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
	 * Every provider asked: the verified ones the site lists, in the site's order, then Vega's when
	 * the anime mapping knows the title.
	 */
	readonly providers: readonly Provider[];
	/**
	 * Why none of the stream API's providers was asked, when Vega's were asked alone: its list
	 * couldn't be fetched, or names none of the verified providers (`invalidResponse`); `undefined`
	 * otherwise. When none of Vega's has the title either, that, not their answer, is why nothing
	 * plays.
	 */
	readonly providerListFailure: TelescopeError | undefined;
}

/**
 * Looks up a movie or episode on every verified provider of the stream API
 * at once (see `VERIFIED_PROVIDERS`; the others the site lists are never
 * asked), and on Vega's (`VEGA_PROVIDERS`) when the anime mapping knows
 * the title.
 *
 * Fetches the stream API's provider list first: its failure is the only one
 * returned here (see `TelescopeError`), `invalidResponse` included when the
 * list names none of the verified providers, unless Vega's are asked, which
 * then are alone. Then each provider costs four requests (the stream API,
 * the master and media playlists, and the first `MEDIA_HEAD_LENGTH` bytes of
 * the init segment or first segment; Vega one more, its embed page), two
 * more when the best variant's audio is separate and must be probed, and at
 * most `PROVIDER_TIMEOUT_MS`.
 *
 * @throws RangeError when `media` holds an invalid id or number,
 *   `runtimeSeconds` isn't a non-negative finite number, or `episodePlace`
 *   holds a place that isn't a positive whole number.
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
	const [vegaModule, listed] = await Promise.all([loadVega(), fetchProviders(options.signal)]);
	const mapping = vegaModule?.bundledAnimeMapping();
	const vega =
		vegaModule === undefined || mapping === undefined
			? []
			: vegaModule.vegaProvidersFor(media, mapping);
	if (!listed.ok && vega.length === 0) return listed;
	const verified = listed.ok ? verifiedProviders(listed.value) : [];
	if (verified.length === 0 && vega.length === 0) {
		return failure('invalidResponse', 'provider list names none of the verified providers');
	}
	const request =
		vegaModule === undefined || mapping === undefined
			? requestProviderReply
			: vegaModule.withVega(requestProviderReply, {
					mapping,
					fetch: options.fetch ?? globalStreamHostFetch,
					episodePlace: place
				});
	const listFailure: TelescopeError | undefined = !listed.ok
		? listed.error
		: verified.length === 0
			? { kind: 'invalidResponse', message: 'provider list names none of the verified providers' }
			: undefined;
	return {
		ok: true,
		value: createStreamLookup([...verified, ...vega], media, options, request, listFailure)
	};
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
	const deadline = startDeadline(signal, PROVIDER_TIMEOUT_MS);
	const timedOut: ProviderReport = {
		provider: name,
		status: 'failed',
		reason: `no answer within ${String(PROVIDER_TIMEOUT_MS / 1000)} s`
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
	const { playlistUrl: url, headerSet } = reply;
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
	if (isPlaceholder(duration, runtime)) {
		const seconds = String(Math.round(duration));
		return providerFailure('unreleased', `the stream is a ${seconds} s placeholder, not the title`);
	}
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
	const probed = rendition.ok ? rendition.value : undefined;

	return {
		ok: true,
		value: {
			provider,
			url,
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
			chaptersUrl: reply.chaptersUrl,
			audio: reply.audio,
			skipTimes: reply.skipTimes
		}
	};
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
