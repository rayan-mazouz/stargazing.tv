/**
 * A stream the player can play here: one provider's stream reduced to the variants this device
 * decodes, with the one to start with. The app's domain type for telescope's `Stream`; nothing
 * outside the streams module sees telescope's own types.
 * @module
 */

import type { Stream, Variant } from '@stargazing/telescope';
import { seconds, type Seconds } from '#lib/seconds.ts';
import type { Decodability } from './decoding.ts';

/** A quality of a stream that this device decodes. */
export interface PlayableVariant {
	/** Its media playlist, as the master playlist names it (resolved): the key hls.js matches. */
	readonly url: string;
	readonly width: number | undefined;
	/** `undefined` when the playlist doesn't say (Polaris's single quality). */
	readonly height: number | undefined;
	readonly bandwidth: number | undefined;
	readonly hdr: boolean;
	readonly frameRate: number | undefined;
	/** Whether it decodes smoothly here (see `Decodability`). */
	readonly smooth: boolean;
}

/** A caption file the provider serves with its stream, timed to its cut. */
export interface ProviderCaption {
	/** On the stream host: fetched through the stream proxy. */
	readonly url: string;
	/** ISO 639-1, when known. */
	readonly language: string | undefined;
	/** The provider's name for the file (`sub-en-sdh`). */
	readonly label: string;
	readonly format: 'srt' | 'vtt';
	readonly hearingImpaired: boolean;
}

/** A provider's stream, as this device can play it. */
export interface PlayableStream {
	/** The provider's name ("Light", "Nebula", "Polaris"). */
	readonly provider: string;
	/** The HLS playlist (master or media), on the stream host. */
	readonly playlistUrl: string;
	/** The variants this device decodes, best first; never empty. */
	readonly variants: readonly PlayableVariant[];
	/** The variant to start with: the best smooth one, or the best one if none is smooth. */
	readonly startVariant: PlayableVariant;
	readonly duration: Seconds;
	/** Every segment is a PNG image to unwrap first (Polaris). */
	readonly segmentsWrappedInPng: boolean;
	readonly captions: readonly ProviderCaption[];
	/** The seek-preview thumbnail index, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
}

/** `variant` as a playable variant. */
function playableVariant(variant: Variant, smooth: boolean): PlayableVariant {
	const { url, width, height, bandwidth, hdr, frameRate } = variant;
	return { url, width, height, bandwidth, hdr, frameRate, smooth };
}

/**
 * `stream` as a playable stream, given how each of its variants decodes here (in the same
 * order), or `undefined` when this device decodes none of them.
 */
export function playableStream(
	stream: Stream,
	decodabilities: readonly Decodability[]
): PlayableStream | undefined {
	const variants: PlayableVariant[] = [];
	for (const [index, variant] of stream.variants.entries()) {
		const decodability = decodabilities[index] ?? 'unsupported';
		if (decodability !== 'unsupported') {
			variants.push(playableVariant(variant, decodability === 'smooth'));
		}
	}
	const [best] = variants;
	if (best === undefined) return undefined;
	return {
		provider: stream.provider,
		playlistUrl: stream.url,
		variants,
		startVariant: variants.find((variant) => variant.smooth) ?? best,
		duration: seconds(stream.duration),
		segmentsWrappedInPng: stream.segmentsWrappedInPng,
		captions: stream.captions,
		thumbnailsUrl: stream.thumbnailsUrl
	};
}

/**
 * Orders playable streams best first, by the variant each starts with: higher resolution, then
 * higher bandwidth; an unknown resolution ranks last.
 */
export function comparePlayableStreams(first: PlayableStream, second: PlayableStream): number {
	const a = first.startVariant;
	const b = second.startVariant;
	return (b.height ?? 0) - (a.height ?? 0) || (b.bandwidth ?? 0) - (a.bandwidth ?? 0);
}
