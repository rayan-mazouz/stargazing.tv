/**
 * The stream lookup of one movie or episode: asks every verified provider at once (telescope's
 * `findStreams`), keeps each provider's state as its report arrives, checks which of its variants
 * this device decodes (probing, with telescope's `probeVariant`, the codecs, picture size and
 * frame rate a playlist leaves out, without holding back a stream already known to play), and
 * hands the player a stream as soon as the early-start rule allows (`stream-choice.ts`). Placeholders are never played: a provider that served one is
 * `unreleased`. After a stream fails to play, the next one comes from the same lookup.
 * @module
 */

import {
	findStreams,
	probeVariant,
	type FailureStatus,
	type Provider,
	type ProviderReport,
	type StreamLookup as TelescopeLookup,
	type Variant
} from '@stargazing/telescope';
import type { EpisodePlace } from '#lib/catalog/episode-place.ts';
import type { StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import { decodes, type MediaSupport } from './decoding.ts';
import { playableStream, type PlayableStream, type ProviderTier } from './playable-stream.ts';
import type { ProviderHistory } from './provider-history.ts';
import type { StreamAudio } from './stream-audio.ts';
import { decideStream, isPreferredProvider, type PendingProvider } from './stream-choice.ts';
import { telescopeMedia, type StreamMedia, type TitleNames } from './stream-media.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';

/**
 * Where a provider stands: still `pending` (asked, or its variants being checked), `playable`
 * with its stream, `undecodable` (it has the title, in no format this device decodes), or why it
 * has nothing (telescope's statuses; `unreleased` for a placeholder).
 */
export type ProviderStatus =
	| { readonly status: 'pending' }
	| { readonly status: 'playable'; readonly stream: PlayableStream }
	| { readonly status: 'undecodable' | FailureStatus };

/** Which provider it is: its name, and for Vega's, its audio and what it is a version of. */
export interface ProviderIdentity {
	readonly name: string;
	/** The audio its streams carry, when its provider says (Vega's versions). */
	readonly audio: StreamAudio | undefined;
	/**
	 * The provider it is another version of, in another audio (Vega's dub: Vega), which the
	 * player shows it as; `undefined` for the others.
	 */
	readonly versionOf: string | undefined;
	/** Its tier: a tier-two provider's stream plays only when no tier-one one has one. */
	readonly tier: ProviderTier;
	/** The language of its streams' audio, when known before it answers (French-dubbed providers). */
	readonly language: string | undefined;
}

/** A provider asked, and where it stands. */
export type ProviderState = ProviderIdentity & ProviderStatus;

/** What a lookup knows of the movie or episode besides its ids. */
export interface StreamHints {
	/** Its runtime on TMDB, which tells a placeholder from short content. */
	readonly runtime: Seconds | undefined;
	/** For an episode, its place among the series' numbered seasons, by which Vega finds anime. */
	readonly episodePlace: EpisodePlace | undefined;
	/** Its title's names, year and countries, by which Rigel and Capella find it. */
	readonly title: TitleNames | undefined;
}

/** What a lookup needs besides the media. */
export interface StreamLookupOptions {
	readonly hints: StreamHints;
	/** Ends the lookup: pending requests are aborted, and waiting picks fail with `aborted`. */
	readonly signal: AbortSignal;
	/** The device's media checks. */
	readonly support: MediaSupport;
	/** Recent outcomes of each provider, which this lookup also records. */
	readonly history: ProviderHistory;
	/** Fetches stream hosts' files: through the stream proxy in the app. */
	readonly fetch: StreamHostFetch;
	/**
	 * The "Audio language" setting's language (ISO 639-1): streams start on their audio in it when
	 * they have it, and one that does ranks first (see `comparePlayableStreams`).
	 */
	readonly audioLanguage: string;
}

/**
 * How long a provider's start waits on probing its variants, when none of those already described
 * decodes here: past it, a variant not probed yet is checked as its playlist describes it. A few
 * seconds, so a lookup still ends soon after its slowest provider answers (telescope's 15 s,
 * 60 s for a tier-two one).
 */
export const PROBE_DEADLINE_MS = 3000;

/** telescope's `findStreams`, replaced in tests. */
export type FindStreams = typeof findStreams;

/** telescope's `probeVariant`, replaced in tests. */
export type ProbeVariant = typeof probeVariant;

/**
 * The error once nothing is left to try, from every provider's final state, and whether the stream
 * API's providers couldn't be listed (only Vega's were asked): like a provider that failed.
 */
function exhaustedError(
	states: readonly ProviderState[],
	providerListFailed: boolean
): StreamsError {
	const has = (status: ProviderState['status']): boolean =>
		states.some((state) => state.status === status);
	if (has('playable')) return { kind: 'playbackFailed' };
	if (has('undecodable')) return { kind: 'unsupported' };
	if (has('unreleased')) return { kind: 'notAired' };
	if (providerListFailed || has('failed') || has('blocked') || has('outdated') || has('pending')) {
		return { kind: 'unavailable' };
	}
	return { kind: 'notFound' };
}

/** One lookup's providers and their states, and the streams it hands out. */
export class StreamLookup {
	readonly #providers: readonly Provider[];
	readonly #providerListFailed: boolean;
	readonly #options: StreamLookupOptions;
	readonly #probe: ProbeVariant;
	readonly #states = new Map<string, ProviderState>();
	readonly #listeners = new Set<() => void>();
	/** Each waiting pick, which resolves itself and returns `true` once it is decided. */
	readonly #waiting = new Set<() => boolean>();
	/**
	 * A lookup of `providers`; `providerListFailed` when the stream API's couldn't be listed (see
	 * telescope's `StreamLookup.providerListFailure`).
	 */
	constructor(
		providers: readonly Provider[],
		options: StreamLookupOptions,
		probe: ProbeVariant = probeVariant,
		providerListFailed = false
	) {
		this.#providers = providers;
		this.#providerListFailed = providerListFailed;
		this.#options = options;
		this.#probe = probe;
		for (const { name, audio, versionOf, tier, language } of providers) {
			this.#states.set(name, { name, audio, versionOf, tier, language, status: 'pending' });
		}
		options.signal.addEventListener(
			'abort',
			() => {
				this.#changed();
			},
			{ once: true }
		);
	}

	/** Every provider asked, in the stream API's order, with its state. */
	get providers(): readonly ProviderState[] {
		return [...this.#states.values()];
	}

	/** Calls `listener` after each change of a provider's state. Returns the function that stops. */
	subscribe(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/**
	 * The stream to play, leaving out the providers in `excluded` (those whose stream failed to
	 * play), Vega's version in `audio` first, and one playing `language` (the audio language the
	 * user picked in the player, from `languageProvider`'s stream) before any other when given: as
	 * soon as the early-start rule allows, or the reason none is left.
	 */
	pick(
		excluded: ReadonlySet<string>,
		audio: StreamAudio,
		language?: string,
		languageProvider?: string
	): Promise<Result<PlayableStream, StreamsError>> {
		return new Promise((resolve) => {
			const decide = (): boolean => {
				if (this.#options.signal.aborted) {
					resolve(failure({ kind: 'aborted' }));
					return true;
				}
				const decision = decideStream(
					this.#playable(),
					this.#pending(),
					excluded,
					audio,
					language,
					this.#options.audioLanguage,
					languageProvider
				);
				switch (decision.kind) {
					case 'start':
						resolve(success(decision.stream));
						return true;
					case 'exhausted':
						resolve(failure(exhaustedError(this.providers, this.#providerListFailed)));
						return true;
					case 'wait':
						return false;
					default: {
						const unhandled: never = decision;
						throw new Error(`Unhandled stream decision: ${String(unhandled)}`);
					}
				}
			};
			if (!decide()) this.#waiting.add(decide);
		});
	}

	/**
	 * Reads `reports` until they end, marks any provider that never reported as failed, then
	 * waits for the variants still being probed.
	 */
	async consume(reports: AsyncIterable<ProviderReport>): Promise<void> {
		const reported = new Set<string>();
		const checks: Promise<void>[] = [];
		try {
			for await (const report of reports) {
				reported.add(report.provider);
				checks.push(this.#receive(report));
			}
		} catch {
			// The reports stopped early; the providers left are marked below.
		}
		for (const { name } of this.#providers) {
			if (!reported.has(name)) this.#set(name, { status: 'failed' });
		}
		await Promise.all(checks);
	}

	/**
	 * Takes in one provider's report. Its stream is checked and ranked at once with the variants
	 * already described (their codecs declared, or probed by telescope), and becomes playable as
	 * soon as one of them decodes here. The others are probed in the background, each added once
	 * checked (the quality menu follows). While none decodes, the start waits on those probes,
	 * for `PROBE_DEADLINE_MS` at most: past it, a variant not probed yet is checked as its
	 * playlist describes it.
	 */
	async #receive(report: ProviderReport): Promise<void> {
		const name = report.provider;
		this.#options.history.record(name, report.status);
		if (report.status !== 'available') {
			this.#set(name, { status: report.status });
			return;
		}
		const { stream } = report;
		const identity = this.#states.get(name);
		const preferred = identity !== undefined && isPreferredProvider(identity);
		/** Each variant checked so far, as described when this device decodes it. */
		const checked = new Map<Variant, Variant | undefined>();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const update = (): void => {
			if (this.#options.signal.aborted) return;
			const decodable = stream.variants.flatMap((variant) => checked.get(variant) ?? []);
			const playable = playableStream(
				stream,
				decodable,
				preferred,
				identity?.tier,
				this.#options.audioLanguage
			);
			if (playable !== undefined) {
				clearTimeout(timer);
				this.#set(name, { status: 'playable', stream: playable });
			} else if (checked.size === stream.variants.length) {
				this.#set(name, { status: 'undecodable' });
			}
		};
		const described = (variant: Variant): boolean =>
			variant.codecs !== undefined || variant.url === stream.probedVariantUrl;
		await Promise.all(
			stream.variants.filter(described).map(async (variant) => {
				checked.set(variant, await this.#checked(variant));
			})
		);
		update();
		const unprobed = stream.variants.filter((variant) => !described(variant));
		if (unprobed.length === 0 || this.#options.signal.aborted) return;
		// By hand: `AbortSignal.any` needs Chromium 116, and the app supports Chromium 111.
		const probing = new AbortController();
		const stop = (): void => {
			probing.abort();
		};
		this.#options.signal.addEventListener('abort', stop, { once: true });
		if (this.#states.get(name)?.status === 'pending') timer = setTimeout(stop, PROBE_DEADLINE_MS);
		const options = { fetch: this.#options.fetch, signal: probing.signal };
		try {
			await Promise.all(
				unprobed.map(async (variant) => {
					const probed = await this.#probe(stream, variant, options)
						// A bug in the probe leaves the variant as its playlist describes it.
						.catch(() => undefined);
					const found = probed?.ok === true ? probed.value : variant;
					checked.set(variant, await this.#checked(found));
					update();
				})
			);
		} finally {
			clearTimeout(timer);
			this.#options.signal.removeEventListener('abort', stop);
		}
	}

	/** `variant`, when this device decodes it as described. */
	async #checked(variant: Variant): Promise<Variant | undefined> {
		return (await decodes(variant, this.#options.support)) ? variant : undefined;
	}

	#set(name: string, status: ProviderStatus): void {
		const current = this.#states.get(name);
		if (current === undefined) return;
		const { audio, versionOf, tier, language } = current;
		this.#states.set(name, { name, audio, versionOf, tier, language, ...status });
		this.#changed();
	}

	#playable(): PlayableStream[] {
		return this.providers.flatMap((state) => (state.status === 'playable' ? [state.stream] : []));
	}

	#pending(): PendingProvider[] {
		return this.#providers
			.filter(({ name }) => this.#states.get(name)?.status === 'pending')
			.map((provider) => ({
				name: provider.name,
				supports4k: provider.supports4k,
				unreliable: this.#options.history.isUnreliable(provider.name),
				audio: provider.audio,
				preferred: isPreferredProvider(provider),
				tier: provider.tier,
				language: provider.language
			}));
	}

	#changed(): void {
		for (const decide of this.#waiting) {
			if (decide()) this.#waiting.delete(decide);
		}
		for (const listener of this.#listeners) listener();
	}
}

/**
 * Starts the lookup of `media`: fetches the provider list (its failure is the only error here),
 * then asks every verified provider at once, in the background, until they all answered or
 * `options.signal` aborts.
 */
export async function lookUpStreams(
	media: StreamMedia,
	options: StreamLookupOptions,
	find: FindStreams = findStreams,
	probe: ProbeVariant = probeVariant
): Promise<Result<StreamLookup, StreamsError>> {
	const { runtime, episodePlace, title } = options.hints;
	const found: Awaited<ReturnType<FindStreams>> = await find(telescopeMedia(media), {
		fetch: options.fetch,
		signal: options.signal,
		...(runtime === undefined ? {} : { runtimeSeconds: runtime }),
		...(episodePlace === undefined ? {} : { episodePlace }),
		...(title === undefined ? {} : { title })
	});
	if (!found.ok) return failure(streamsErrorOf(found.error));
	const reports: TelescopeLookup = found.value;
	const listFailed = reports.providerListFailure !== undefined;
	const lookup = new StreamLookup(reports.providers, options, probe, listFailed);
	void lookup.consume(reports);
	return success(lookup);
}
