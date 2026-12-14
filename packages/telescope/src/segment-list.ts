/**
 * Every segment of a media playlist, as a downloader fetches them one after the other: where
 * each one is (a file, or a byte range of one), how long it lasts, and the key and IV that
 * decrypt it when the playlist encrypts its segments (RFC 8216, 4.3.2.4 and 5.2). Pure over
 * the playlist's text, apart from `getSegmentList`, which fetches it.
 *
 * @module
 */
import {
	parseAttributes,
	parseByteRange,
	resolveUrl,
	splitLines,
	type ByteRange
} from './playlist.ts';
import { failure, success, type Result } from './result.ts';
import { getStreamHostText, MAX_PLAYLIST_BYTES, type StreamHostOptions } from './stream-hosts.ts';

/** How a segment is decrypted (`#EXT-X-KEY` with `METHOD=AES-128`). */
export interface SegmentKey {
	/** Where the 16-byte key is: fetch it like a segment (same host, same headers). */
	readonly url: string;
	/**
	 * The 16-byte initialisation vector: the key's `IV` when it has one, otherwise the segment's
	 * media sequence number as a big-endian 128-bit number (RFC 8216, 5.2).
	 */
	readonly iv: Uint8Array<ArrayBuffer>;
}

/** A file a downloader fetches: a whole file, or a byte range of it. */
export interface SegmentFile {
	readonly url: string;
	/** The part of the file to fetch (with a `Range`), or `undefined` for the whole file. */
	readonly byteRange: ByteRange | undefined;
	/** The key that decrypts it, or `undefined` when it isn't encrypted. */
	readonly key: SegmentKey | undefined;
}

/** One media segment. */
export interface Segment extends SegmentFile {
	/** Its duration in seconds, as `#EXTINF` declares it. */
	readonly duration: number;
}

/** Every segment of a media playlist, in order, and the init segment they follow. */
export interface SegmentList {
	/** The init segment to write before the segments (`#EXT-X-MAP`), when there is one. */
	readonly initSegment: SegmentFile | undefined;
	/** Never empty. */
	readonly segments: readonly Segment[];
}

/** The key in effect while reading a playlist, before a segment's IV is known. */
interface KeyInEffect {
	readonly url: string;
	/** The declared IV, or `undefined` to use each segment's media sequence number. */
	readonly iv: Uint8Array<ArrayBuffer> | undefined;
}

/** The longest hexadecimal IV: 128 bits. */
const IV_PATTERN = /^0[xX]([0-9a-fA-F]{1,32})$/;
const IV_LENGTH = 16;

/** The 16 bytes of an IV written as `0x` and up to 32 hex digits, or `undefined` when it isn't one. */
function parseIv(text: string): Uint8Array<ArrayBuffer> | undefined {
	const digits = IV_PATTERN.exec(text)?.[1];
	if (digits === undefined) return undefined;
	const padded = digits.padStart(IV_LENGTH * 2, '0');
	return Uint8Array.from({ length: IV_LENGTH }, (_, index) =>
		Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16)
	);
}

/** A media sequence number as a big-endian 128-bit IV. */
export function sequenceNumberIv(sequenceNumber: number): Uint8Array<ArrayBuffer> {
	const iv = new Uint8Array(IV_LENGTH);
	new DataView(iv.buffer).setBigUint64(8, BigInt(sequenceNumber));
	return iv;
}

/**
 * The key a `#EXT-X-KEY` line puts in effect: `undefined` for `METHOD=NONE`, or the reason it
 * can't be used (SAMPLE-AES, which encrypts inside the media, a key format other than the
 * plain one, which is DRM, an unknown method, or an invalid URL or IV).
 */
function parseKey(line: string, playlistUrl: string): Result<KeyInEffect | undefined> {
	const attributes = parseAttributes(line);
	const method = attributes.get('METHOD');
	if (method === 'NONE') return success(undefined);
	if (method !== 'AES-128') {
		return failure(
			'invalidResponse',
			`segments use an encryption it can't decrypt (${String(method)})`
		);
	}
	const format = attributes.get('KEYFORMAT');
	if (format !== undefined && format !== 'identity') {
		return failure('invalidResponse', `segments use a key format it can't read (${format})`);
	}
	const url = resolveUrl(attributes.get('URI'), playlistUrl);
	if (!url.ok) return failure('invalidResponse', url.reason);
	const declaredIv = attributes.get('IV');
	if (declaredIv === undefined) return success({ url: url.value, iv: undefined });
	const iv = parseIv(declaredIv);
	if (iv === undefined) {
		return failure('invalidResponse', `key has an invalid IV: ${declaredIv.slice(0, 40)}`);
	}
	return success({ url: url.value, iv });
}

/** The key of the segment `sequenceNumber` under `key`. */
function segmentKey(key: KeyInEffect | undefined, sequenceNumber: number): SegmentKey | undefined {
	if (key === undefined) return undefined;
	return { url: key.url, iv: key.iv ?? sequenceNumberIv(sequenceNumber) };
}

/**
 * Reads every segment of a media playlist, resolving their URLs against `playlistUrl`.
 *
 * A byte range without an offset follows the previous range of the same file (RFC 8216,
 * 4.3.2.2). An encrypted init segment needs its key's `IV` (RFC 8216, 4.3.2.5).
 *
 * Fails with `invalidResponse` when the playlist lists no segment, a URL that isn't `https:`,
 * an invalid byte range, IV or media sequence number, an encryption other than AES-128 (see
 * `parseKey`), or more than one init segment (a stream that changes its tracks midway can't be
 * written as one file).
 */
export function parseSegmentList(text: string, playlistUrl: string): Result<SegmentList> {
	let key: KeyInEffect | undefined;
	let initSegment: SegmentFile | undefined;
	let sequenceNumber = 0;
	let duration: number | undefined;
	let byteRange: string | undefined;
	const rangeEnds = new Map<string, number>();
	const segments: Segment[] = [];

	for (const line of splitLines(text)) {
		if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
			const first = Number(line.slice('#EXT-X-MEDIA-SEQUENCE:'.length));
			if (!Number.isSafeInteger(first) || first < 0) {
				return failure('invalidResponse', 'playlist has an invalid media sequence number');
			}
			sequenceNumber = first;
		} else if (line.startsWith('#EXT-X-KEY:')) {
			const parsed = parseKey(line, playlistUrl);
			if (!parsed.ok) return parsed;
			key = parsed.value;
		} else if (line.startsWith('#EXT-X-MAP:')) {
			const map = parseMap(line, playlistUrl, key);
			if (!map.ok) return map;
			if (initSegment !== undefined && !sameFile(initSegment, map.value)) {
				return failure('invalidResponse', 'playlist changes its init segment midway');
			}
			initSegment = map.value;
		} else if (line.startsWith('#EXTINF:')) {
			duration = Number.parseFloat(line.slice('#EXTINF:'.length)) || 0;
		} else if (line.startsWith('#EXT-X-BYTERANGE:')) {
			byteRange = line.slice('#EXT-X-BYTERANGE:'.length);
		} else if (line !== '' && !line.startsWith('#')) {
			const url = resolveUrl(line, playlistUrl);
			if (!url.ok) return failure('invalidResponse', url.reason);
			const range = segmentRange(byteRange, url.value, rangeEnds);
			if (!range.ok) return range;
			segments.push({
				url: url.value,
				byteRange: range.value,
				key: segmentKey(key, sequenceNumber),
				duration: duration ?? 0
			});
			sequenceNumber += 1;
			duration = undefined;
			byteRange = undefined;
		}
	}
	if (segments.length === 0) return failure('invalidResponse', 'media playlist lists no segments');
	return success({ initSegment, segments });
}

/** The init segment of a `#EXT-X-MAP` line, under the key in effect. */
function parseMap(
	line: string,
	playlistUrl: string,
	key: KeyInEffect | undefined
): Result<SegmentFile> {
	const attributes = parseAttributes(line);
	const url = resolveUrl(attributes.get('URI'), playlistUrl);
	if (!url.ok) return failure('invalidResponse', url.reason);
	const range = parseByteRange(attributes.get('BYTERANGE'));
	if (!range.ok) return failure('invalidResponse', range.reason);
	if (key !== undefined && key.iv === undefined) {
		return failure('invalidResponse', 'encrypted init segment has no IV');
	}
	return success({
		url: url.value,
		byteRange: range.value,
		key: key?.iv === undefined ? undefined : { url: key.url, iv: key.iv }
	});
}

/**
 * The byte range of a segment of `url` from its `#EXT-X-BYTERANGE` value, `<length>[@<offset>]`:
 * without an offset, it starts where the previous range of `url` ended (`rangeEnds`, updated).
 */
function segmentRange(
	value: string | undefined,
	url: string,
	rangeEnds: Map<string, number>
): Result<ByteRange | undefined> {
	if (value === undefined) return success(undefined);
	const hasOffset = value.includes('@');
	const parsed = parseByteRange(value);
	if (!parsed.ok) return failure('invalidResponse', parsed.reason);
	if (parsed.value === undefined) return success(undefined);
	const previousEnd = rangeEnds.get(url);
	if (!hasOffset && previousEnd === undefined) {
		return failure('invalidResponse', 'byte range has no offset and follows no other range');
	}
	const range = {
		offset: hasOffset ? parsed.value.offset : (previousEnd ?? 0),
		length: parsed.value.length
	};
	rangeEnds.set(url, range.offset + range.length);
	return success(range);
}

function sameFile(first: SegmentFile, second: SegmentFile): boolean {
	return (
		first.url === second.url &&
		first.byteRange?.offset === second.byteRange?.offset &&
		first.byteRange?.length === second.byteRange?.length
	);
}

/**
 * Fetches a media playlist from its stream host (with its set's headers, a timeout and a size
 * limit) and reads every segment (see `parseSegmentList`).
 *
 * @example
 * const list = await getSegmentList(variant.url, {
 *   headerSet: stream.headerSet,
 *   fetch: proxyFetch,
 *   signal
 * });
 * if (list.ok) console.log(list.value.segments.length, list.value.initSegment?.url);
 */
export async function getSegmentList(
	url: string,
	options: StreamHostOptions
): Promise<Result<SegmentList>> {
	const text = await getStreamHostText(url, MAX_PLAYLIST_BYTES, options);
	if (!text.ok) return text;
	if (!text.value.startsWith('#EXTM3U')) {
		return failure('invalidResponse', 'not an HLS playlist');
	}
	return parseSegmentList(text.value, url);
}
