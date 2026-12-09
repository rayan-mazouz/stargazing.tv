/**
 * Whether this device can decode a stream's variant, from its codecs (as its playlist declares
 * them, or as telescope probed them from its media): `MediaSource.isTypeSupported` for each
 * codec, then `navigator.mediaCapabilities` for the video at its real picture size, frame rate,
 * bitrate and dynamic range. A variant that decodes counts,
 * smoothly or not (software decoding of a large picture still plays): the player starts on the
 * best one and never lowers the quality on its own. The checks run through {@link MediaSupport},
 * so tests replace the browser.
 * @module
 */

import type { Variant } from '@stargazing/telescope';

/** The browser's media checks, as the decoding rules use them. */
export interface MediaSupport {
	/** `MediaSource.isTypeSupported`. */
	readonly isTypeSupported: (type: string) => boolean;
	/**
	 * `navigator.mediaCapabilities.decodingInfo`; rejects on a configuration the browser refuses.
	 * `undefined` where the API is missing: `isTypeSupported` alone decides.
	 */
	readonly decodingInfo:
		| ((
				configuration: MediaDecodingConfiguration
		  ) => Promise<Pick<MediaCapabilitiesDecodingInfo, 'supported'>>)
		| undefined;
}

/**
 * The codecs assumed, as a last resort, for a variant whose playlist declares none and whose
 * media couldn't be probed (Nebula and Polaris declare none, in December 2026): H.264 High
 * profile at level 4.0 (1080p) and AAC-LC, what both serve.
 */
const UNDECLARED_CODECS: readonly string[] = ['avc1.640028', 'mp4a.40.2'];

/** RFC 6381 prefixes of video codecs; every other codec is audio. */
const VIDEO_CODEC_PREFIXES: readonly string[] = [
	'avc1',
	'avc3',
	'hvc1',
	'hev1',
	'dvh1',
	'dvhe',
	'av01',
	'vp09',
	'vp8'
];

/**
 * What the decoding check assumes of a variant when neither its playlist nor its media gives a
 * value: 1080p (only when probing failed) at 5 Mbit/s, a typical stream of the providers, and 60
 * frames per second. The frame rate stays unknown when a stream doesn't keep a fixed one (every
 * Polaris stream so far, whose real rates were 23.976 and 60, and whose playlists declare none);
 * 60 is the highest rate a survey of the providers' streams found, so a variant that decodes at
 * 60 also decodes at any lower rate.
 */
const ASSUMED_VIDEO = { width: 1920, height: 1080, bitrate: 5_000_000, framerate: 60 } as const;

/**
 * How an HDR variant is checked: every HDR stream the providers serve is HDR10 (HEVC Main 10, PQ,
 * BT.2020, SMPTE ST 2086 metadata; a survey of 95 streams in December 2026). Without the colour
 * gamut and the metadata type, Chromium may call HDR supported on a screen that can't show it.
 */
const HDR10 = {
	transferFunction: 'pq',
	colorGamut: 'rec2020',
	hdrMetadataType: 'smpteSt2086'
} as const;

/** Whether `codec` (an RFC 6381 codec) is a video codec. */
function isVideoCodec(codec: string): boolean {
	return VIDEO_CODEC_PREFIXES.some((prefix) => codec.startsWith(`${prefix}.`) || codec === prefix);
}

/** The MIME type `isTypeSupported` checks `codec` with, in fragmented MP4 (what hls.js feeds MSE). */
function mimeTypeOf(codec: string): string {
	return `${isVideoCodec(codec) ? 'video' : 'audio'}/mp4; codecs="${codec}"`;
}

/** The codecs of `variant`, as declared or probed, or else as assumed. */
export function codecsOf(variant: Pick<Variant, 'codecs'>): readonly string[] {
	const declared = (variant.codecs ?? '')
		.split(',')
		.map((codec) => codec.trim())
		.filter((codec) => codec !== '');
	return declared.length > 0 ? declared : UNDECLARED_CODECS;
}

/** Whether the device `support` describes decodes `variant`, smoothly or not. */
export async function decodes(variant: Variant, support: MediaSupport): Promise<boolean> {
	const codecs = codecsOf(variant);
	if (!codecs.every((codec) => support.isTypeSupported(mimeTypeOf(codec)))) return false;
	const video = codecs.find(isVideoCodec);
	if (video === undefined || support.decodingInfo === undefined) return true;
	try {
		const info = await support.decodingInfo({
			type: 'media-source',
			video: {
				contentType: mimeTypeOf(video),
				width: variant.width ?? ASSUMED_VIDEO.width,
				height: variant.height ?? ASSUMED_VIDEO.height,
				bitrate: variant.bandwidth ?? ASSUMED_VIDEO.bitrate,
				framerate: variant.frameRate ?? ASSUMED_VIDEO.framerate,
				...(variant.hdr ? HDR10 : {})
			}
		});
		return info.supported;
	} catch {
		// A configuration the browser can't judge: `isTypeSupported` already accepted each codec.
		return true;
	}
}

/**
 * The page's own media checks, or `undefined` without Media Source Extensions, where nothing can
 * play.
 */
export function pageMediaSupport(): MediaSupport | undefined {
	if (typeof MediaSource === 'undefined') return undefined;
	const capabilities = 'mediaCapabilities' in navigator ? navigator.mediaCapabilities : undefined;
	return {
		isTypeSupported: (type) => MediaSource.isTypeSupported(type),
		decodingInfo:
			capabilities === undefined
				? undefined
				: (configuration) => capabilities.decodingInfo(configuration)
	};
}

/**
 * A worker's media checks (the downloads'): Media Source Extensions where the worker has them;
 * otherwise `navigator.mediaCapabilities` alone, which checks the video's codec with its picture,
 * the audio being AAC on every provider. `undefined` with neither.
 */
export function workerMediaSupport(): MediaSupport | undefined {
	const support = pageMediaSupport();
	if (support !== undefined) return support;
	if (!('mediaCapabilities' in navigator)) return undefined;
	const capabilities = navigator.mediaCapabilities;
	return {
		isTypeSupported: () => true,
		decodingInfo: (configuration) => capabilities.decodingInfo(configuration)
	};
}
