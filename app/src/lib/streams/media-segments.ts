/**
 * Every segment of one of a stream's media playlists (a variant's, or its separate audio's), as
 * a download fetches them one after the other: telescope's `getSegmentList`, through the stream
 * proxy, in the app's own types; or an MP4 file's, from its index.
 * @module
 */

import { getSegmentList, type SegmentFile } from '@stargazing/telescope';
import type { PlaybackHeaderSet, StreamHostFetch } from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { ProgressiveFile } from './segments.ts';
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

/**
 * The segments of an MP4 file, from its index (`progressiveFilePlaylist` lists the same): its
 * index as the init segment, which `progressiveFileInitSegment` makes, and each fragment's byte
 * range, which `progressiveFileFragment` rebuilds.
 */
export function progressiveMediaSegments(
	file: ProgressiveFile,
	headerSet: PlaybackHeaderSet
): MediaSegments {
	const mediaFile = (byteRange: MediaFile['byteRange']): MediaFile => ({
		url: file.url,
		headerSet,
		byteRange,
		key: undefined
	});
	return {
		initSegment: mediaFile({ offset: 0, length: file.indexLength }),
		segments: file.fragments.map(({ byteRange, duration }) => ({
			...mediaFile(byteRange),
			duration
		}))
	};
}
