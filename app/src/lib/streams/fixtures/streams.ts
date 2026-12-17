/**
 * Streams and variants for the streams module's tests, built from a few numbers, and the media
 * files telescope's tests record (a Rigel segment's start, a small MP4 file), read from its
 * fixtures.
 * @module
 */

import { readFileSync } from 'node:fs';
import { readProgressiveMp4, type Stream, type Variant } from '@stargazing/telescope';
import { seconds } from '#lib/seconds.ts';
import type { PlayableStream, PlayableVariant } from '../playable-stream.ts';
import type { ProgressiveFile } from '../segments.ts';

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
		progressiveMp4: undefined,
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
		thumbnails: [],
		chaptersUrl: undefined,
		audio: undefined,
		language: undefined,
		muxedAudio: [],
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
		tier: 1,
		playlistUrl: `https://${provider.toLowerCase()}.example.com/master.m3u8`,
		progressiveFile: undefined,
		headerSet: 'cinejoy',
		variants: [variant],
		startVariant: variant,
		duration: seconds(3600),
		segmentsWrappedInPng: false,
		captions: [],
		thumbnailsUrl: undefined,
		thumbnails: undefined,
		audio: undefined,
		muxedAudio: [],
		startMuxedAudio: undefined,
		inAudioLanguage: true,
		startLanguage: undefined,
		audioLanguages: ['en'],
		skipSegments: undefined
	};
}

/** A file of telescope's test fixtures (`packages/telescope/tests/fixtures`). */
export function telescopeFixture(name: string): Uint8Array<ArrayBuffer> {
	const folder = new URL('../../../../../packages/telescope/tests/fixtures/', import.meta.url);
	return new Uint8Array(readFileSync(new URL(name, folder)));
}

/** The URL `progressiveFixture` reads the MP4 file at. */
export const PROGRESSIVE_URL = 'https://storage.example.com/episode.mp4';

/**
 * The index of telescope's 13-second MP4 file (`progressive.mp4`: H.264 at 64×48 and AAC, its
 * `moov` first), as a lookup reads it.
 */
export async function progressiveFixture(): Promise<ProgressiveFile> {
	const bytes = telescopeFixture('progressive.mp4');
	const file = await readProgressiveMp4(PROGRESSIVE_URL, {
		headerSet: 'kisskh',
		fetch: () => Promise.resolve(new Response(bytes))
	});
	if (!file.ok) throw new Error(file.error.message);
	return file.value;
}
