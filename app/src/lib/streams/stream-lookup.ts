/**
 * The stream lookup of one movie or episode: asks every verified provider at once (telescope's
 * `findStreams`), keeps each provider's state as its report arrives, checks which of its variants
 * this device decodes (probing first the codecs, picture size and frame rate a playlist leaves
 * out, with telescope's `probeVariant`), and hands the player a stream as soon as the early-start rule allows
 * (`stream-choice.ts`). Placeholders are never played: a provider that served one is
 * `unreleased`. After a stream fails to play, the next one comes from the same lookup.
 * @module
 */

import {
	findStreams,
	probeVariant,
	type FailureStatus,
	type Provider,
	type ProviderReport,
	type Stream,
	type StreamLookup as TelescopeLookup,
	type Variant
} from '@stargazing/telescope';
import type { StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import { decodes, type MediaSupport } from './decoding.ts';
import { playableStream, type PlayableStream } from './playable-stream.ts';
import type { ProviderHistory } from './provider-history.ts';
import { decideStream, type PendingProvider } from './stream-choice.ts';
import { telescopeMedia, type StreamMedia } from './stream-media.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';

/**
 * Where a provider stands: still `pending` (asked, or its variants being checked), `playable`
 * with its stream, `undecodable` (it has the title, in no format this device decodes), or why it
 * has nothing (telescope's statuses; `unreleased` for a placeholder).
 */
export type ProviderState =
	| { readonly name: string; readonly status: 'pending' }
	| { readonly name: string; readonly status: 'playable'; readonly stream: PlayableStream }
	| { readonly name: string; readonly status: 'undecodable' | FailureStatus };

/** What a lookup needs besides the media. */
export interface StreamLookupOptions {
	/** The movie's or episode's runtime on TMDB, which tells a placeholder from short content. */
	readonly runtime: Seconds | undefined;
	/** Ends the lookup: pending requests are aborted, and waiting picks fail with `aborted`. */
	readonly signal: AbortSignal;
	/** The device's media checks. */
	readonly support: MediaSupport;
	/** Recent outcomes of each provider, which this lookup also records. */
	readonly history: ProviderHistory;
	/** Fetches stream hosts' files: through the stream proxy in the app. */
	readonly fetch: StreamHostFetch;
}

/** telescope's `findStreams`, replaced in tests. */
export type FindStreams = typeof findStreams;

/** telescope's `probeVariant`, replaced in tests. */
export type ProbeVariant = typeof probeVariant;

/** The error once nothing is left to try, from every provider's final state. */
function exhaustedError(states: readonly ProviderState[]): StreamsError {
	const has = (status: ProviderState['status']): boolean =>
		states.some((state) => state.status === status);
	if (has('playable')) return { kind: 'playbackFailed' };
	if (has('undecodable')) return { kind: 'unsupported' };
	if (has('unreleased')) return { kind: 'notAired' };
	if (has('failed') || has('blocked') || has('outdated') || has('pending')) {
		return { kind: 'unavailable' };
	}
	return { kind: 'notFound' };
}

/** One lookup's providers and their states, and the streams it hands out. */
export class StreamLookup {
	readonly #providers: readonly Provider[];
	readonly #options: StreamLookupOptions;
	readonly #probe: ProbeVariant;
	readonly #states = new Map<string, ProviderState>();
	readonly #listeners = new Set<() => void>();
	/** Each waiting pick, which resolves itself and returns `true` once it is decided. */
	readonly #waiting = new Set<() => boolean>();
	constructor(
		providers: readonly Provider[],
		options: StreamLookupOptions,
		probe: ProbeVariant = probeVariant
	) {
		this.#providers = providers;
		this.#options = options;
		this.#probe = probe;
		for (const { name } of providers) this.#states.set(name, { name, status: 'pending' });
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
	 * play): as soon as the early-start rule allows, or the reason none is left.
	 */
	pick(excluded: ReadonlySet<string>): Promise<Result<PlayableStream, StreamsError>> {
		return new Promise((resolve) => {
			const decide = (): boolean => {
				if (this.#options.signal.aborted) {
					resolve(failure({ kind: 'aborted' }));
					return true;
				}
				const decision = decideStream(this.#playable(), this.#pending(), excluded);
				switch (decision.kind) {
					case 'start':
						resolve(success(decision.stream));
						return true;
					case 'exhausted':
						resolve(failure(exhaustedError(this.providers)));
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

	/** Reads `reports` until they end, then marks any provider that never reported as failed. */
	async consume(reports: AsyncIterable<ProviderReport>): Promise<void> {
		const checks: Promise<void>[] = [];
		try {
			for await (const report of reports) {
				checks.push(this.#receive(report));
			}
		} catch {
			// The reports stopped early; the providers left are marked below.
		}
		await Promise.all(checks);
		for (const state of this.#states.values()) {
			if (state.status === 'pending') this.#set({ name: state.name, status: 'failed' });
		}
		this.#changed();
	}

	/** Takes in one provider's report, checking its variants' decoding first. */
	async #receive(report: ProviderReport): Promise<void> {
		this.#options.history.record(report.provider, report.status);
		if (report.status !== 'available') {
			this.#set({ name: report.provider, status: report.status });
			return;
		}
		const { stream } = report;
		const decodable = await Promise.all(
			stream.variants.map((variant) => this.#decodable(stream, variant))
		).catch(() => []);
		const playable = playableStream(
			stream,
			decodable.flatMap((variant) => variant ?? [])
		);
		this.#set(
			playable === undefined
				? { name: report.provider, status: 'undecodable' }
				: { name: report.provider, status: 'playable', stream: playable }
		);
	}

	/**
	 * `variant` as its media describes it, when this device decodes it: probed first when its
	 * playlist leaves its codecs out, unless telescope probed it already during the lookup (the
	 * best one). A variant whose media can't be read is checked as its playlist describes it,
	 * with the codecs the providers serve assumed (`decoding.ts`).
	 */
	async #decodable(stream: Stream, variant: Variant): Promise<Variant | undefined> {
		if (variant.url === stream.probedVariantUrl) return this.#checked(variant);
		const probed = await this.#probe(stream, variant, {
			fetch: this.#options.fetch,
			signal: this.#options.signal
		});
		return this.#checked(probed.ok ? probed.value : variant);
	}

	/** `variant`, when this device decodes it as described. */
	async #checked(variant: Variant): Promise<Variant | undefined> {
		return (await decodes(variant, this.#options.support)) ? variant : undefined;
	}

	#set(state: ProviderState): void {
		if (!this.#states.has(state.name)) return;
		this.#states.set(state.name, state);
		this.#changed();
	}

	#playable(): PlayableStream[] {
		return this.providers.flatMap((state) => (state.status === 'playable' ? [state.stream] : []));
	}

	#pending(): PendingProvider[] {
		return this.#providers
			.filter(({ name }) => this.#states.get(name)?.status === 'pending')
			.map(({ name, supports4k }) => ({
				name,
				supports4k,
				unreliable: this.#options.history.isUnreliable(name)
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
	const found: Awaited<ReturnType<FindStreams>> = await find(telescopeMedia(media), {
		fetch: options.fetch,
		signal: options.signal,
		...(options.runtime === undefined ? {} : { runtimeSeconds: options.runtime })
	});
	if (!found.ok) return failure(streamsErrorOf(found.error));
	const reports: TelescopeLookup = found.value;
	const lookup = new StreamLookup(reports.providers, options, probe);
	void lookup.consume(reports);
	return success(lookup);
}
