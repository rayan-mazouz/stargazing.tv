/**
 * Streams and variants for the streams module's tests, built from a few numbers.
 * @module
 */

import type { Stream, Variant } from '@stargazing/telescope';
import { seconds } from '#lib/seconds.ts';
import type { PlayableStream, PlayableVariant } from '../playable-stream.ts';

/** A telescope variant of `height` (undefined: unknown), H.264 unless `codecs` says otherwise. */
export function telescopeVariant(
	height: number | undefined,
	overrides: Partial<Variant> = {}
): Variant {
	return {
		url: `https://cdn.example.com/${String(height ?? 'unknown')}.m3u8`,
		width: height === undefined ? undefined : Math.round((height * 16) / 9),
		height,
		bandwidth: height === undefined ? undefined : height * 5000,
		codecs: undefined,
		hdr: false,
		frameRate: undefined,
		audioGroup: undefined,
		...overrides
	};
}

/** A telescope stream of `provider` with `variants`, best first. */
export function telescopeStream(provider: string, variants: readonly Variant[]): Stream {
	return {
		provider,
		url: `https://${provider.toLowerCase()}.example.com/master.m3u8`,
		headerSet: 'cinejoy',
		variants,
		probedVariantUrl: undefined,
		audioRenditions: [],
		duration: 3600,
		container: 'fragmentedMp4',
		segmentsWrappedInPng: false,
		encryption: undefined,
		byteRangeSegments: false,
		captions: [],
		thumbnailsUrl: undefined,
		chaptersUrl: undefined,
		audio: undefined,
		skipTimes: undefined
	};
}

/** A playable variant of `height`, 16:9. */
export function playableVariant(height: number | undefined): PlayableVariant {
	return {
		url: `https://cdn.example.com/${String(height ?? 'unknown')}.m3u8`,
		width: undefined,
		height,
		nominalHeight: height,
		bandwidth: height === undefined ? undefined : height * 5000,
		hdr: false,
		frameRate: undefined,
		audioPlaylistUrl: undefined
	};
}

/** A playable stream of `provider` that starts at `height`, 16:9 unless `overrides` say otherwise. */
export function playable(
	provider: string,
	height: number | undefined,
	overrides: Partial<PlayableVariant> = {}
): PlayableStream {
	const variant = { ...playableVariant(height), ...overrides };
	return {
		provider,
		preferred: false,
		playlistUrl: `https://${provider.toLowerCase()}.example.com/master.m3u8`,
		headerSet: 'cinejoy',
		variants: [variant],
		startVariant: variant,
		duration: seconds(3600),
		segmentsWrappedInPng: false,
		captions: [],
		thumbnailsUrl: undefined,
		audio: undefined,
		englishAudio: true,
		skipSegments: undefined
	};
}
