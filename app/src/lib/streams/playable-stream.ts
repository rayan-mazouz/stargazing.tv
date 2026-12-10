/**
 * A stream the player can play here: one provider's stream reduced to the variants this device
 * decodes, with the one to start with. The app's domain type for telescope's `Stream`; nothing
 * outside the streams module sees telescope's own types.
 * @module
 */

import { groupRendition, nominalHeight, type Stream, type Variant } from '@stargazing/telescope';
import { seconds, type Seconds } from '#lib/seconds.ts';

/** A quality of a stream that this device decodes. */
export interface PlayableVariant {
	/** Its media playlist, as the master playlist names it (resolved): the key hls.js matches. */
	readonly url: string;
	/** Its picture's real width, once probed; as the playlist declares it otherwise. */
	readonly width: number | undefined;
	/** `undefined` when neither the playlist nor the media says. */
	readonly height: number | undefined;
	/**
	 * Its quality as the height of a 16:9 picture of the same width or height (telescope's
	 * `nominalHeight`: 1080 for a letterboxed 1920×802), which ranks and names it; `undefined`
	 * when its size is unknown.
	 */
	readonly nominalHeight: number | undefined;
	readonly bandwidth: number | undefined;
	readonly hdr: boolean;
	readonly frameRate: number | undefined;
	/**
	 * The media playlist of the audio it plays by default (English when the stream has it), when
	 * its audio is separate (Light's always, Nebula's on a few titles); `undefined` when the audio
	 * is in its own segments.
	 */
	readonly audioPlaylistUrl: string | undefined;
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
	/**
	 * The variant to start with: the best one this device decodes, smoothly or not (the player
	 * never lowers the quality on its own; the user can pick a lower one).
	 */
	readonly startVariant: PlayableVariant;
	readonly duration: Seconds;
	/** Every segment is a PNG image to unwrap first (Polaris). */
	readonly segmentsWrappedInPng: boolean;
	readonly captions: readonly ProviderCaption[];
	/** The seek-preview thumbnail index, when the provider has one. */
	readonly thumbnailsUrl: string | undefined;
}

/** The usual resolutions, by picture height, which a quality's name rounds to. */
const USUAL_HEIGHTS: readonly number[] = [4320, 2160, 1440, 1080, 720, 576, 480, 360, 240, 144];

/**
 * The height a quality is named by: the usual resolution nearest its nominal height (the higher
 * on a tie), or `undefined` when its size is unknown.
 */
export function qualityHeight(variant: Pick<PlayableVariant, 'nominalHeight'>): number | undefined {
	const nominal = variant.nominalHeight;
	if (nominal === undefined) return undefined;
	return USUAL_HEIGHTS.reduce((nearest, height) =>
		Math.abs(height - nominal) < Math.abs(nearest - nominal) ? height : nearest
	);
}

/** `variant` of `stream` as a playable variant. */
function playableVariant(stream: Stream, variant: Variant): PlayableVariant {
	const { url, width, height, bandwidth, hdr, frameRate } = variant;
	return {
		url,
		width,
		height,
		nominalHeight: nominalHeight(variant),
		bandwidth,
		hdr,
		frameRate,
		audioPlaylistUrl: groupRendition(stream.audioRenditions, variant.audioGroup)?.url
	};
}

/**
 * Orders variants best first: higher nominal height, then higher bandwidth; an unknown size ranks
 * last.
 */
function compareVariants(first: PlayableVariant, second: PlayableVariant): number {
	return (
		(second.nominalHeight ?? 0) - (first.nominalHeight ?? 0) ||
		(second.bandwidth ?? 0) - (first.bandwidth ?? 0)
	);
}

/**
 * `stream` as a playable stream, from its variants this device decodes (as probed: a probed
 * picture can rank a variant differently from its playlist's order), or `undefined` when there
 * are none.
 */
export function playableStream(
	stream: Stream,
	decodable: readonly Variant[]
): PlayableStream | undefined {
	const variants = decodable
		.map((variant) => playableVariant(stream, variant))
		.toSorted(compareVariants);
	const [best] = variants;
	if (best === undefined) return undefined;
	return {
		provider: stream.provider,
		playlistUrl: stream.url,
		variants,
		startVariant: best,
		duration: seconds(stream.duration),
		segmentsWrappedInPng: stream.segmentsWrappedInPng,
		captions: stream.captions,
		thumbnailsUrl: stream.thumbnailsUrl
	};
}

/**
 * Orders playable streams best first, by the variant each starts with: higher nominal height,
 * then higher bandwidth; an unknown size ranks last.
 */
export function comparePlayableStreams(first: PlayableStream, second: PlayableStream): number {
	return compareVariants(first.startVariant, second.startVariant);
}
