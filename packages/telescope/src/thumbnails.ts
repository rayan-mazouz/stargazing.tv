/**
 * Seek-preview thumbnails some providers serve with their stream: a WebVTT
 * index whose cues each point at a rectangle of a sprite image (a grid of
 * small frames), so a player can show a frame for any moment without
 * decoding the video.
 *
 * @module
 */
import { toHttpsUrl } from './schemas.ts';
import { describeUrl } from './http.ts';
import { failure, success, type Result } from './result.ts';
import { getStreamHostText, type StreamHostOptions } from './stream-hosts.ts';
import { parseWebVttCues } from './webvtt.ts';

/**
 * Largest index accepted. Light's index for a three-hour movie (one cue
 * every 11 s) is about 64 KiB.
 */
const MAX_INDEX_BYTES = 2 * 1024 * 1024;

/** A rectangle of an image, in pixels from its top left corner. */
export interface Rectangle {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/** The thumbnail of one stretch of the video. */
export interface Thumbnail {
	/** Start of the stretch it shows, in seconds. */
	readonly start: number;
	/** End of that stretch, in seconds. */
	readonly end: number;
	/**
	 * The sprite image (JPEG for Light and Nebula). Fetch it like a segment,
	 * with the stream's `headers`. Many thumbnails share one image.
	 */
	readonly imageUrl: string;
	/**
	 * The part of the image to show (a `#xywh` media fragment), or `undefined`
	 * to show the whole image.
	 */
	readonly rectangle: Rectangle | undefined;
}

/**
 * Fetches and reads a thumbnail index (`Stream.thumbnailsUrl`), with the
 * playback headers. Returns the thumbnails in time order; see `thumbnailAt`.
 *
 * Fails with `invalidResponse` when the index can't be read whole (see
 * `parseThumbnails`), and like any request otherwise (`notFound` or
 * `upstream` when the host refused it: the playback headers didn't reach it).
 *
 * @example
 * const thumbnails = await getThumbnails(stream.thumbnailsUrl, {
 *   headerSet: stream.headerSet,
 *   fetch: proxyFetch,
 *   signal
 * });
 * const thumbnail = thumbnails.ok ? thumbnailAt(thumbnails.value, 754.2) : undefined;
 * // Draw thumbnail.rectangle of thumbnail.imageUrl.
 */
export async function getThumbnails(
	url: string,
	options: StreamHostOptions
): Promise<Result<readonly Thumbnail[]>> {
	const text = await getStreamHostText(url, MAX_INDEX_BYTES, options);
	if (!text.ok) return text;
	const thumbnails = parseThumbnails(text.value, url);
	if (!thumbnails.ok)
		return failure('invalidResponse', `${describeUrl(url)}: ${thumbnails.error.message}`);
	return thumbnails;
}

/**
 * Reads a WebVTT thumbnail index: each cue's payload is the URL of an image,
 * relative to the index, with an optional `#xywh=x,y,width,height` fragment
 * (pixels; the `pixel:` unit may be written, `percent:` isn't supported).
 *
 * Fails with `invalidResponse` when the file isn't WebVTT, or when a cue
 * isn't an `https:` image URL with an optional pixel rectangle.
 */
export function parseThumbnails(text: string, indexUrl: string): Result<readonly Thumbnail[]> {
	const cues = parseWebVttCues(text);
	if (!cues.ok) return cues;

	const thumbnails: Thumbnail[] = [];
	for (const cue of cues.value) {
		const target = parseTarget(cue.text.trim(), indexUrl);
		if (target === undefined)
			return failure('invalidResponse', `thumbnail cue is not an image: ${cue.text.slice(0, 100)}`);
		thumbnails.push({ start: cue.start, end: cue.end, ...target });
	}
	return success(thumbnails.sort((first, second) => first.start - second.start));
}

/**
 * The thumbnail showing the moment `seconds`, or `undefined` when none
 * covers it. `thumbnails` must be in time order, as `getThumbnails` returns
 * them; found by binary search.
 */
export function thumbnailAt(
	thumbnails: readonly Thumbnail[],
	seconds: number
): Thumbnail | undefined {
	let low = 0;
	let high = thumbnails.length - 1;
	let found: Thumbnail | undefined;
	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const thumbnail = thumbnails[middle];
		if (thumbnail === undefined) break;
		if (thumbnail.start <= seconds) {
			found = thumbnail;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	return found !== undefined && seconds < found.end ? found : undefined;
}

/** The image URL and rectangle of a cue's payload, or `undefined` when it is something else. */
function parseTarget(
	payload: string,
	indexUrl: string
): Pick<Thumbnail, 'imageUrl' | 'rectangle'> | undefined {
	if (payload === '' || /\s/.test(payload)) return undefined;
	const hashIndex = payload.indexOf('#');
	const imageUrl = toHttpsUrl(hashIndex === -1 ? payload : payload.slice(0, hashIndex), indexUrl);
	if (imageUrl === undefined) return undefined;
	if (hashIndex === -1) return { imageUrl, rectangle: undefined };

	const match = /^xywh=(?:pixel:)?(\d+),(\d+),(\d+),(\d+)$/.exec(payload.slice(hashIndex + 1));
	if (match === null) return undefined;
	const [x, y, width, height] = match.slice(1).map(Number);
	if (
		x === undefined ||
		y === undefined ||
		width === undefined ||
		height === undefined ||
		width === 0 ||
		height === 0
	) {
		return undefined;
	}
	return { imageUrl, rectangle: { x, y, width, height } };
}
