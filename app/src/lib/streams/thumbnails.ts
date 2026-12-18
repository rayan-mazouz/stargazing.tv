/**
 * Seek-preview thumbnails, from the sprites some providers serve with their stream (Light's, some
 * of Nebula's, through a WebVTT index; Rigel's, listed in its reply). The index and the sprite
 * images are on the stream host, so both go through the stream proxy: an image's URL is the
 * proxy's, ready for an `<img>`.
 * @module
 */

import { getThumbnails, thumbnailAt, type Thumbnail } from '@stargazing/telescope';
import {
	streamProxyUrl,
	type PlaybackHeaderSet,
	type StreamHostFetch
} from '#lib/platform/stream-proxy.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import { streamsErrorOf, type StreamsError } from './streams-error.ts';

/** A rectangle of a sprite image, in its pixels. */
export interface SpriteRectangle {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/** The thumbnail of one stretch of the video. */
export interface SeekThumbnail {
	readonly start: number;
	readonly end: number;
	/** The sprite image, through the stream proxy (same-origin). */
	readonly imageUrl: string;
	/** The part of the image to show; `undefined`: the whole image. */
	readonly rectangle: SpriteRectangle | undefined;
}

/** A stream's thumbnails, in time order, and the one for any moment. */
export class SeekThumbnails {
	readonly #thumbnails: readonly Thumbnail[];
	readonly #headerSet: PlaybackHeaderSet;

	/** `thumbnails` of a stream whose files need the headers of `headerSet`. */
	constructor(thumbnails: readonly Thumbnail[], headerSet: PlaybackHeaderSet) {
		this.#thumbnails = thumbnails;
		this.#headerSet = headerSet;
	}

	/**
	 * The thumbnail of the moment `position`, or `undefined` when none covers it or the proxy
	 * would refuse its image's URL.
	 */
	at(position: Seconds): SeekThumbnail | undefined {
		const thumbnail = thumbnailAt(this.#thumbnails, position);
		if (thumbnail === undefined) return undefined;
		const imageUrl = streamProxyUrl(thumbnail.imageUrl, this.#headerSet);
		return imageUrl.ok ? { ...thumbnail, imageUrl: imageUrl.value } : undefined;
	}
}

/**
 * Fetches and reads a thumbnail index (`PlayableStream.thumbnailsUrl`) through the proxy, with the
 * headers of its stream's set.
 */
export async function fetchSeekThumbnails(
	indexUrl: string,
	headerSet: PlaybackHeaderSet,
	fetch: StreamHostFetch,
	signal: AbortSignal
): Promise<Result<SeekThumbnails, StreamsError>> {
	const thumbnails = await getThumbnails(indexUrl, { headerSet, fetch, signal });
	return thumbnails.ok
		? success(new SeekThumbnails(thumbnails.value, headerSet))
		: failure(streamsErrorOf(thumbnails.error));
}
