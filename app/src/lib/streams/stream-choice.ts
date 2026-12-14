/**
 * Which stream to play, while providers are still answering (AGENTS.md, Streams): the best
 * playable stream so far starts as soon as no provider still pending could beat it, Vega first
 * whenever it has a stream (the owner's decision), then judged by the resolution a provider can
 * offer, Vega's version in the audio the user picked ranking before
 * the other at the same quality (`comparePlayableStreams`); a provider whose last lookups failed doesn't hold the
 * start back, though its answer still counts if it comes first. The same rule picks the next
 * stream when one fails to play. Pure, so it is tested alone; `stream-lookup.ts` feeds it.
 * @module
 */

import {
	audioRank,
	comparePlayableStreams,
	qualityHeight,
	type PlayableStream
} from './playable-stream.ts';
import { shownProvider } from './provider-versions.ts';
import type { StreamAudio } from './stream-audio.ts';
import type { ProviderIdentity } from './stream-lookup.ts';

/**
 * The provider that plays first whenever it has a stream this device plays, whatever quality the
 * others offer (the owner's decision): Vega, whose versions are the anime's own (MegaPlay's).
 */
const PREFERRED_PROVIDER = 'Vega';

/** Whether `provider` (or what it is a version of) plays first whenever it has a stream. */
export function isPreferredProvider(
	provider: Pick<ProviderIdentity, 'name' | 'versionOf'>
): boolean {
	return shownProvider(provider) === PREFERRED_PROVIDER;
}

/** The tallest quality (as a `qualityHeight`) a provider whose site says it has 4K can offer. */
const HEIGHT_WITH_4K = 2160;

/**
 * The tallest quality any other provider offers, as its "1080p": a wider 1080p (Nebula's 2592×1080,
 * a nominal 1458) is no reason to hold back a 1920×1080 stream, nor a letterboxed one (1916×800, a
 * nominal 1078).
 */
const HEIGHT_WITHOUT_4K = 1080;

/** A provider that hasn't answered yet. */
export interface PendingProvider {
	readonly name: string;
	/** Whether the stream API's provider list says it serves 4K. */
	readonly supports4k: boolean;
	/** Whether its last lookups failed (see `ProviderHistory`). */
	readonly unreliable: boolean;
	/** The audio its streams carry, when known before it answers (Vega's versions). */
	readonly audio: StreamAudio | undefined;
	/** Whether it plays first whenever it has a stream (`isPreferredProvider`). */
	readonly preferred: boolean;
}

/** What to do now: start a stream, wait for more answers, or give up (nothing left to try). */
export type StreamDecision =
	| { readonly kind: 'start'; readonly stream: PlayableStream }
	| { readonly kind: 'wait' }
	| { readonly kind: 'exhausted' };

/**
 * Whether `provider` could still answer with a stream better than `best`: a preferred provider
 * beats any other's, and loses to one; then by quality, the snapped height the quality menu names
 * it by, since a picture's exact size varies with its framing. At the same quality, a provider
 * whose audio ranks before `best`'s (see `audioRank`) beats it.
 */
function couldBeat(
	provider: PendingProvider,
	best: PlayableStream,
	preferred: StreamAudio
): boolean {
	if (provider.preferred !== best.preferred) return provider.preferred;
	const height = qualityHeight(best.startVariant);
	if (height === undefined) return true;
	const offered = provider.supports4k ? HEIGHT_WITH_4K : HEIGHT_WITHOUT_4K;
	if (offered > height) return true;
	return (
		offered === height && audioRank(provider.audio, preferred) < audioRank(best.audio, preferred)
	);
}

/**
 * The decision, from the playable streams received so far, the providers still pending, the
 * providers to leave out (those whose stream already failed to play), and the audio the user
 * picked for Vega.
 */
export function decideStream(
	streams: readonly PlayableStream[],
	pending: readonly PendingProvider[],
	excluded: ReadonlySet<string>,
	preferred: StreamAudio
): StreamDecision {
	const [best] = streams
		.filter((stream) => !excluded.has(stream.provider))
		.toSorted((first, second) => comparePlayableStreams(first, second, preferred));
	const waiting = pending.filter((provider) => !excluded.has(provider.name));
	if (best === undefined) return waiting.length > 0 ? { kind: 'wait' } : { kind: 'exhausted' };
	const holding = waiting.filter((provider) => !provider.unreliable);
	return holding.some((provider) => couldBeat(provider, best, preferred))
		? { kind: 'wait' }
		: { kind: 'start', stream: best };
}
