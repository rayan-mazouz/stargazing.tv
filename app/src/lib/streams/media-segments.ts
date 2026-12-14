/**
 * Every segment of one of a stream's media playlists (a variant's, or its separate audio's), as
 * a download fetches them one after the other: telescope's `getSegmentList`, through the stream
 * proxy, in the app's own types.
 * @module
 */

import { getSegmentList, type SegmentFile } from '@stargazing/telescope';
import type { PlaybackHeaderSet, StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';

/** A file to fetch: a whole file, or the byte range of it. */
export interface MediaFile {
	readonly url: string;
	/** The headers its host needs: its stream's. */
	readonly headerSet: PlaybackHeaderSet;
	readonly byteRange: { readonly offset: number; readonly length: number } | undefined;
	/** The AES-128 key's URL and the 16-byte IV, when the file is encrypted. */
	readonly key: { readonly url: string; readonly iv: Uint8Array<ArrayBuffer> } | undefined;
}

/** One media segment. */
export interface MediaSegment extends MediaFile {
	/** Its duration in seconds, as its playlist declares it. */
	readonly duration: number;
}

/** A media playlist's segments, in order, and the init segment before them (fragmented MP4). */
export interface MediaSegments {
	readonly initSegment: MediaFile | undefined;
	/** Never empty. */
	readonly segments: readonly MediaSegment[];
}

/**
 * Fetches the media playlist at `url` (on a stream host whose files need the headers of
 * `headerSet`) and reads its segments.
 */
export async function fetchMediaSegments(
	url: string,
	headerSet: PlaybackHeaderSet,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<Result<MediaSegments, StreamsError>> {
	const list = await getSegmentList(url, { headerSet, fetch, signal });
	if (!list.ok) return failure(streamsErrorOf(list.error));
	const { initSegment, segments } = list.value;
	const mediaFile = (file: SegmentFile): MediaFile => ({
		url: file.url,
		headerSet,
		byteRange: file.byteRange,
		key: file.key
	});
	return success({
		initSegment: initSegment === undefined ? undefined : mediaFile(initSegment),
		segments: segments.map((segment) => ({ ...mediaFile(segment), duration: segment.duration }))
	});
}
