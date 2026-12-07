/**
 * The bytes of a stream's segments, as the player's loader receives them: Polaris hides each
 * MPEG-TS segment inside a PNG image, which must be unwrapped before it reaches the demuxer.
 * @module
 */

import { unwrapSegment } from '@stargazing/telescope';

/**
 * The playable data of a segment of a stream whose segments are wrapped in PNG images
 * (`PlayableStream.segmentsWrappedInPng`), as a buffer of its own; any other segment comes back
 * as it is. `undefined` when a PNG holds no complete video data: the segment is unusable.
 */
export function unwrappedSegment(data: ArrayBuffer): ArrayBuffer | undefined {
	const unwrapped = unwrapSegment(new Uint8Array(data));
	if (!unwrapped.ok) return undefined;
	const bytes = unwrapped.value;
	if (bytes.byteOffset === 0 && bytes.byteLength === data.byteLength) return data;
	return bytes.slice().buffer;
}
