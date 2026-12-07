/**
 * Whether this device can decode a stream's variant, from the codecs its playlist declares:
 * `MediaSource.isTypeSupported` for each codec, then `navigator.mediaCapabilities` for the
 * video at its resolution, frame rate, bitrate and dynamic range, which also says whether it
 * decodes smoothly. The checks run through {@link MediaSupport}, so tests replace the browser.
 * @module
 */

import type { Variant } from '@stargazing/telescope';

/**
 * How well a variant decodes here: `smooth` (supported and smooth, as `mediaCapabilities` judges
 * it), `supported` (decodes, maybe not smoothly: software decoding of a large picture) or
 * `unsupported`.
 */
export type Decodability = 'smooth' | 'supported' | 'unsupported';

/** The browser's media checks, as the decoding rules use them. */
export interface MediaSupport {
	/** `MediaSource.isTypeSupported`. */
	readonly isTypeSupported: (type: string) => boolean;
	/**
	 * `navigator.mediaCapabilities.decodingInfo`; rejects on a configuration the browser refuses.
	 * `undefined` where the API is missing: `isTypeSupported` alone decides, and every supported
	 * variant counts as smooth.
	 */
	readonly decodingInfo:
		| ((
				configuration: MediaDecodingConfiguration
		  ) => Promise<Pick<MediaCapabilitiesDecodingInfo, 'supported' | 'smooth'>>)
		| undefined;
}

/**
 * The codecs assumed for a variant whose playlist declares none (Nebula's and Polaris's, in
 * December 2026): H.264 High profile at level 4.0 (1080p) and AAC-LC, what both serve.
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
 * What the decoding check assumes of a variant whose playlist leaves a value out: 1080p at
 * 30 frames per second and 5 Mbit/s, a typical stream of the providers.
 */
const ASSUMED_VIDEO = { width: 1920, height: 1080, bitrate: 5_000_000, framerate: 30 } as const;

/** Whether `codec` (an RFC 6381 codec) is a video codec. */
function isVideoCodec(codec: string): boolean {
	return VIDEO_CODEC_PREFIXES.some((prefix) => codec.startsWith(`${prefix}.`) || codec === prefix);
}

/** The MIME type `isTypeSupported` checks `codec` with, in fragmented MP4 (what hls.js feeds MSE). */
function mimeTypeOf(codec: string): string {
	return `${isVideoCodec(codec) ? 'video' : 'audio'}/mp4; codecs="${codec}"`;
}

/** The codecs of `variant`, as declared or as assumed. */
export function codecsOf(variant: Pick<Variant, 'codecs'>): readonly string[] {
	const declared = (variant.codecs ?? '')
		.split(',')
		.map((codec) => codec.trim())
		.filter((codec) => codec !== '');
	return declared.length > 0 ? declared : UNDECLARED_CODECS;
}

/** How well `variant` decodes on the device `support` describes. */
export async function decodabilityOf(
	variant: Variant,
	support: MediaSupport
): Promise<Decodability> {
	const codecs = codecsOf(variant);
	if (!codecs.every((codec) => support.isTypeSupported(mimeTypeOf(codec)))) return 'unsupported';
	const video = codecs.find(isVideoCodec);
	if (video === undefined || support.decodingInfo === undefined) return 'smooth';
	try {
		const info = await support.decodingInfo({
			type: 'media-source',
			video: {
				contentType: mimeTypeOf(video),
				width: variant.width ?? ASSUMED_VIDEO.width,
				height: variant.height ?? ASSUMED_VIDEO.height,
				bitrate: variant.bandwidth ?? ASSUMED_VIDEO.bitrate,
				framerate: variant.frameRate ?? ASSUMED_VIDEO.framerate,
				...(variant.hdr ? { transferFunction: 'pq' } : {})
			}
		});
		if (!info.supported) return 'unsupported';
		return info.smooth ? 'smooth' : 'supported';
	} catch {
		// A configuration the browser can't judge: `isTypeSupported` already accepted each codec.
		return 'supported';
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
