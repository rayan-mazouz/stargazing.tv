/**
 * Which stream to play, while providers are still answering (AGENTS.md, Streams): the best
 * playable stream so far starts as soon as no provider still pending could beat it, Vega first
 * whenever it has a stream (the owner's decision), its version in the audio the user picked before
 * the other, a stream in the audio language before one that isn't, a tier-one provider's before a
 * tier-two one's, then judged by the resolution a provider can offer (`comparePlayableStreams`). A
 * tier-two provider (slow to answer: Rigel, Capella, the French-dubbed ones) holds the start back
 * only for a language it is known to play, never for its quality: it keeps coming in the
 * background (the owner's decision). A provider whose last lookups failed doesn't hold the start
 * back, though its answer still counts if it comes first. The same rule picks the next stream when
 * one fails to play. Pure, so it is tested alone; `stream-lookup.ts` feeds it.
 * @module
 */

import {
	audioRank,
	comparePlayableStreams,
	qualityHeight,
	type PlayableStream,
	type ProviderTier
} from './playable-stream.ts';
import { shownProvider } from './provider-versions.ts';
import { DEFAULT_AUDIO_LANGUAGE, type StreamAudio } from './stream-audio.ts';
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
	readonly tier: ProviderTier;
	/** The language of its streams' audio, when known before it answers (French-dubbed providers). */
	readonly language: string | undefined;
}

/** What to do now: start a stream, wait for more answers, or give up (nothing left to try). */
export type StreamDecision =
	| { readonly kind: 'start'; readonly stream: PlayableStream }
	| { readonly kind: 'wait' }
	| { readonly kind: 'exhausted' };

/**
 * Whether `provider` could still answer with a stream better than `best`, in
 * `comparePlayableStreams`' order: with a language picked, one known to play it beats one that
 * doesn't, and loses to one; a preferred provider beats any other's, and loses to one; one whose
 * audio ranks before `best`'s (see `audioRank`: Vega's version in the audio picked) beats it, and
 * loses to one ranking after; one known to play the audio language (`usual`) beats one that
 * doesn't, and one known to play another loses to one that does; a tier-one provider beats a
 * tier-two one's, and loses to one; then by quality, the snapped height the quality menu names it
 * by, since a picture's exact size varies with its framing, which a tier-two provider is never
 * waited for.
 */
function couldBeat(
	provider: PendingProvider,
	best: PlayableStream,
	preferred: StreamAudio,
	language: string | undefined,
	usual: string,
	languageProvider: string | undefined
): boolean {
	if (language !== undefined) {
		// Only a provider known to play the language picked is worth waiting for it: one that
		// declares it, or the one whose stream played it when it was picked.
		const plays = provider.language === language || provider.name === languageProvider;
		if (plays !== best.audioLanguages.includes(language)) return plays;
	}
	if (provider.preferred !== best.preferred) return provider.preferred;
	const audio = audioRank(provider.audio, preferred) - audioRank(best.audio, preferred);
	if (audio !== 0) return audio < 0;
	if (provider.language !== undefined && provider.language === usual) {
		if (!best.inAudioLanguage) return true;
	} else if (provider.language !== undefined && best.inAudioLanguage) {
		return false;
	}
	if (provider.tier !== best.tier) return provider.tier < best.tier;
	// A provider of unknown language may play the audio language (English: most do).
	if (provider.language === undefined && !best.inAudioLanguage) return true;
	if (provider.tier === 2) return false;
	const height = qualityHeight(best.startVariant);
	if (height === undefined) return true;
	return (provider.supports4k ? HEIGHT_WITH_4K : HEIGHT_WITHOUT_4K) > height;
}

/**
 * The decision, from the playable streams received so far, the providers still pending, the
 * providers to leave out (those whose stream already failed to play), the audio the user picked
 * for Vega, the audio language the user picked in the player, if any (see
 * `comparePlayableStreams`), and the "Audio language" setting's (`usual`), which the streams were
 * made for; `languageProvider` is the provider whose stream played `language` when it was
 * picked, known to play it even when it declares no language (Rigel's tracks).
 */
export function decideStream(
	streams: readonly PlayableStream[],
	pending: readonly PendingProvider[],
	excluded: ReadonlySet<string>,
	preferred: StreamAudio,
	language?: string,
	usual: string = DEFAULT_AUDIO_LANGUAGE,
	languageProvider?: string
): StreamDecision {
	const [best] = streams
		.filter((stream) => !excluded.has(stream.provider))
		.toSorted((first, second) => comparePlayableStreams(first, second, preferred, language));
	const waiting = pending.filter((provider) => !excluded.has(provider.name));
	if (best === undefined) return waiting.length > 0 ? { kind: 'wait' } : { kind: 'exhausted' };
	const holding = waiting.filter((provider) => !provider.unreliable);
	return holding.some((provider) =>
		couldBeat(provider, best, preferred, language, usual, languageProvider)
	)
		? { kind: 'wait' }
		: { kind: 'start', stream: best };
}
