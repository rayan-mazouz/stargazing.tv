/**
 * Parsing of HLS playlists: the qualities and audio tracks a master playlist
 * offers, and what a media playlist says about its segments. Pure functions
 * over the playlist text; fetching is in `stream-hosts.ts`.
 *
 * @module
 */
import { toHttpsUrl } from './schemas.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';

/**
 * One quality level of a stream (an `#EXT-X-STREAM-INF` entry, or a media playlist alone).
 *
 * When the playlist declares `CODECS` (Light), every field is as declared. When it doesn't
 * (Nebula, Polaris), `codecs`, `width`, `height`, `frameRate` and `hdr` are read from the media
 * itself once probed (see `probeVariant`): the lookup probes the best variant; `codecs` stays
 * `undefined` on the others until then, and their `width` and `height` are the playlist's
 * (Nebula declares a nominal 1920×1080 for pictures from 1920×802 to 2592×1080).
 */
export interface Variant {
	/** Media playlist of this quality. */
	readonly url: string;
	/** Picture width in pixels. */
	readonly width: number | undefined;
	/** Picture height in pixels; see `nominalHeight` to rank or name a quality. */
	readonly height: number | undefined;
	/** Peak bits per second, as declared by the playlist. */
	readonly bandwidth: number | undefined;
	/**
	 * RFC 6381 codecs of everything the variant plays, its separate audio included, e.g.
	 * "hvc1.2.4.L153.B0,mp4a.40.2" (HEVC and AAC), for `MediaSource.isTypeSupported`.
	 * `undefined` when neither declared nor probed yet.
	 */
	readonly codecs: string | undefined;
	/** True for HDR video (`VIDEO-RANGE` PQ or HLG, or a PQ or HLG transfer function). */
	readonly hdr: boolean;
	/** Frames per second, when declared, or when the video declares a fixed rate (see `VideoFormat.frameRate`). */
	readonly frameRate: number | undefined;
	/** `GROUP-ID` of the audio renditions this variant plays with, when its audio is separate. */
	readonly audioGroup: string | undefined;
}

/**
 * An audio track served separately from the video (an `#EXT-X-MEDIA` entry
 * of type `AUDIO` with a `URI`). Its segments use the same container as the
 * video's (see `Stream.container`), each with its own init segment for fMP4.
 */
export interface AudioRendition {
	/** Media playlist of this track. */
	readonly url: string;
	/**
	 * The provider's name for it, e.g. "English (5.1)" or a commentary's title. Not a channel
	 * count: the stereo tracks of Light and Nebula are named "5.1" too.
	 */
	readonly name: string;
	/** Language as declared: an RFC 5646 tag ("en") or an ISO 639-2 code (Nebula's "kor"). */
	readonly language: string | undefined;
	/** The variants whose `audioGroup` equals this play with it. */
	readonly group: string;
	/** True for the track a player picks by default. */
	readonly isDefault: boolean;
	/**
	 * Channel count: from the media once probed (see `probeAudioRendition`), otherwise as
	 * declared (`CHANNELS`), `undefined` when neither says.
	 */
	readonly channels: number | undefined;
	/** RFC 6381 codec, e.g. "mp4a.40.2", once probed; playlists declare it only on the variants. */
	readonly codec: string | undefined;
}

/** Part of a file, as a `BYTERANGE` attribute gives it. */
export interface ByteRange {
	/** Where it starts in the file, in bytes. */
	readonly offset: number;
	/** How many bytes long it is. */
	readonly length: number;
}

/** How a stream's segments are encrypted (`#EXT-X-KEY`). No provider encrypts today. */
export interface Encryption {
	/** "AES-128" (whole segments, AES-128-CBC) or "SAMPLE-AES". */
	readonly method: 'AES-128' | 'SAMPLE-AES';
	/** Where the 16-byte key is; fetch it like a segment (same host, same headers). */
	readonly keyUrl: string;
	/** Initialisation vector as declared (hex), or `undefined` to use the segment's media sequence number. */
	readonly iv: string | undefined;
}

/** What a master playlist offers. */
export interface MasterPlaylist {
	/** Every quality, best first (see `compareVariants`). */
	readonly variants: readonly Variant[];
	readonly audioRenditions: readonly AudioRendition[];
}

/** What a media playlist says about its segments. */
export interface MediaPlaylist {
	/** Total duration in seconds (the sum of `#EXTINF`). */
	readonly duration: number;
	readonly firstSegmentUrl: string;
	/**
	 * Up to `SAMPLE_SEGMENT_COUNT` segments after the first, spread evenly to the last, as written
	 * (unresolved: they are only read to check a host still has its files).
	 */
	readonly sampleSegments: readonly string[];
	/** The init segment to put before fMP4 fragments (`#EXT-X-MAP`), when there is one. */
	readonly initSegmentUrl: string | undefined;
	/** The part of `initSegmentUrl`'s file that is the init segment, when not the whole file. */
	readonly initSegmentRange: ByteRange | undefined;
	/** True when segments are byte ranges of larger files (`#EXT-X-BYTERANGE`). */
	readonly byteRangeSegments: boolean;
	readonly encryption: Encryption | undefined;
}

/**
 * How many segments besides the first a lookup reads the start of, when their host answers a lost
 * file without an error (Polaris's: about half of its segments were lost in December 2026, so
 * five spread over the stream leave about one chance in thirty to miss a damaged one).
 */
export const SAMPLE_SEGMENT_COUNT = 5;

/** True when the text is a master playlist (it lists variants) rather than a media playlist. */
export function isMasterPlaylist(text: string): boolean {
	return text.includes('#EXT-X-STREAM-INF:');
}

/**
 * Reads the variants and the separate audio tracks of a master playlist.
 *
 * Fails with "outdated" when it lists no variant, or a URL that isn't `https:`.
 */
export function parseMasterPlaylist(
	text: string,
	playlistUrl: string
): ProviderResult<MasterPlaylist> {
	const lines = splitLines(text);
	const variants: Variant[] = [];
	const audioRenditions: AudioRendition[] = [];

	for (const [index, line] of lines.entries()) {
		if (line.startsWith('#EXT-X-STREAM-INF:')) {
			const uri = lines.slice(index + 1).find((next) => next !== '' && !next.startsWith('#'));
			const url = resolveUrl(uri, playlistUrl);
			if (!url.ok) return url;
			variants.push(parseVariant(parseAttributes(line), url.value));
		} else if (line.startsWith('#EXT-X-MEDIA:')) {
			const attributes = parseAttributes(line);
			const uri = attributes.get('URI');
			// An audio entry without a URI describes audio muxed into the video.
			if (attributes.get('TYPE') !== 'AUDIO' || uri === undefined) continue;
			const url = resolveUrl(uri, playlistUrl);
			if (!url.ok) return url;
			audioRenditions.push({
				url: url.value,
				name: attributes.get('NAME') ?? attributes.get('LANGUAGE') ?? 'Audio',
				language: attributes.get('LANGUAGE'),
				group: attributes.get('GROUP-ID') ?? '',
				isDefault: attributes.get('DEFAULT') === 'YES',
				// "2", "6", or "16/JOC" (Dolby Atmos): the count comes first.
				channels: toPositiveNumber(attributes.get('CHANNELS')?.split('/')[0]),
				codec: undefined
			});
		}
	}

	if (variants.length === 0)
		return providerFailure('outdated', 'master playlist lists no variants');
	return { ok: true, value: { variants: variants.sort(compareVariants), audioRenditions } };
}

/**
 * Reads what a media playlist says about its segments.
 *
 * Fails with "outdated" when it lists no segment, uses an encryption method
 * the library doesn't know, a URL that isn't `https:`, or an invalid `BYTERANGE`.
 */
export function parseMediaPlaylist(
	text: string,
	playlistUrl: string
): ProviderResult<MediaPlaylist> {
	const lines = splitLines(text);
	const segments = lines.filter((line) => line !== '' && !line.startsWith('#'));
	const [firstSegment] = segments;
	if (firstSegment === undefined) {
		return providerFailure('outdated', 'media playlist lists no segments');
	}
	const sampleSegments = [
		...new Set(
			Array.from(
				{ length: SAMPLE_SEGMENT_COUNT },
				(_, index) =>
					segments[Math.round(((index + 1) * (segments.length - 1)) / SAMPLE_SEGMENT_COUNT)]
			)
		)
	].filter((segment): segment is string => segment !== undefined && segment !== firstSegment);

	let duration = 0;
	let encryption: Encryption | undefined;
	let initSegment: ReadonlyMap<string, string> | undefined;
	for (const line of lines) {
		if (line.startsWith('#EXT-X-MAP:')) initSegment ??= parseAttributes(line);
		if (line.startsWith('#EXTINF:')) {
			duration += Number.parseFloat(line.slice('#EXTINF:'.length)) || 0;
		}
		if (line.startsWith('#EXT-X-KEY:') && encryption === undefined) {
			const key = parseKey(parseAttributes(line), playlistUrl);
			if (!key.ok) return key;
			encryption = key.value;
		}
	}
	const firstSegmentUrl = resolveUrl(firstSegment, playlistUrl);
	if (!firstSegmentUrl.ok) return firstSegmentUrl;
	const initSegmentUri = initSegment?.get('URI');
	const initSegmentUrl =
		initSegmentUri === undefined ? undefined : resolveUrl(initSegmentUri, playlistUrl);
	if (initSegmentUrl?.ok === false) return initSegmentUrl;
	const initSegmentRange = parseByteRange(initSegment?.get('BYTERANGE'));
	if (!initSegmentRange.ok) return initSegmentRange;
	return {
		ok: true,
		value: {
			duration,
			firstSegmentUrl: firstSegmentUrl.value,
			sampleSegments,
			initSegmentUrl: initSegmentUrl?.value,
			initSegmentRange: initSegmentRange.value,
			byteRangeSegments: lines.some(
				(line) =>
					line.startsWith('#EXT-X-BYTERANGE:') ||
					(line.startsWith('#EXT-X-MAP:') && line.includes('BYTERANGE='))
			),
			encryption
		}
	};
}

/**
 * The variant to describe a media playlist that has no master playlist
 * above it: only its URL is known.
 */
export function unknownVariant(url: string): Variant {
	return {
		url,
		width: undefined,
		height: undefined,
		bandwidth: undefined,
		codecs: undefined,
		hdr: false,
		frameRate: undefined,
		audioGroup: undefined
	};
}

/** Whether `language` (an RFC 5646 tag, "en-US", or an ISO 639-2 code, "eng") is English. */
function isEnglish(language: string | undefined): boolean {
	const primary = language?.toLowerCase().split('-')[0];
	return primary === 'en' || primary === 'eng';
}

/**
 * The audio rendition a variant of `group` plays by default: its English one, whatever the
 * playlist marks as default (a foreign title's original audio, Nebula's Korean on Squid Game),
 * else the group's `isDefault` one, else its first; `undefined` when the variant has no separate
 * audio (`group` is `undefined`, or names no rendition).
 */
export function groupRendition(
	renditions: readonly AudioRendition[],
	group: string | undefined
): AudioRendition | undefined {
	if (group === undefined) return undefined;
	const members = renditions.filter((rendition) => rendition.group === group);
	return (
		members.find((member) => isEnglish(member.language)) ??
		members.find((member) => member.isDefault) ??
		members[0]
	);
}

/**
 * Orders variants best first: higher `nominalHeight`, then higher bandwidth. Unknown values
 * rank last.
 */
export function compareVariants(first: Variant, second: Variant): number {
	return (
		(nominalHeight(second) ?? 0) - (nominalHeight(first) ?? 0) ||
		(second.bandwidth ?? 0) - (first.bandwidth ?? 0)
	);
}

/**
 * A variant's quality as the height of a 16:9 picture: its height, or what its width gives at
 * 16:9 when larger. A letterboxed 1920×802 and a pillarboxed 1440×1080 are both 1080; a
 * 2592×1080 is 1458, above a 1920×1080. `undefined` when the size is unknown.
 */
export function nominalHeight(variant: Pick<Variant, 'width' | 'height'>): number | undefined {
	if (variant.width === undefined && variant.height === undefined) return undefined;
	return Math.max(variant.height ?? 0, Math.round(((variant.width ?? 0) * 9) / 16));
}

function parseVariant(attributes: ReadonlyMap<string, string>, url: string): Variant {
	const [width, height] = (attributes.get('RESOLUTION') ?? '').split('x').map(toPositiveNumber);
	const videoRange = attributes.get('VIDEO-RANGE');
	return {
		url,
		width,
		height,
		bandwidth: toPositiveNumber(attributes.get('BANDWIDTH')),
		codecs: attributes.get('CODECS'),
		hdr: videoRange === 'PQ' || videoRange === 'HLG',
		frameRate: toPositiveNumber(attributes.get('FRAME-RATE')),
		audioGroup: attributes.get('AUDIO')
	};
}

/** The encryption a `#EXT-X-KEY` declares (`undefined` for `METHOD=NONE`). */
function parseKey(
	attributes: ReadonlyMap<string, string>,
	playlistUrl: string
): ProviderResult<Encryption | undefined> {
	const method = attributes.get('METHOD');
	if (method === 'NONE') return { ok: true, value: undefined };
	if (method !== 'AES-128' && method !== 'SAMPLE-AES') {
		const reason = `segments use an unknown encryption method (${String(method)})`;
		return providerFailure('outdated', reason);
	}
	const keyUrl = resolveUrl(attributes.get('URI'), playlistUrl);
	if (!keyUrl.ok) return keyUrl;
	return { ok: true, value: { method, keyUrl: keyUrl.value, iv: attributes.get('IV') } };
}

/**
 * Reads a `BYTERANGE` attribute, `<length>[@<offset>]` (RFC 8216, 4.3.2.2 and 4.3.2.5); an
 * `#EXT-X-MAP`'s range without an offset starts the file. `undefined` when there is none.
 */
export function parseByteRange(value: string | undefined): ProviderResult<ByteRange | undefined> {
	if (value === undefined) return { ok: true, value: undefined };
	const [, length, offset] = /^(\d+)(?:@(\d+))?$/.exec(value) ?? [];
	const range = { offset: Number(offset ?? 0), length: Number(length) };
	if (
		!Number.isSafeInteger(range.offset) ||
		!Number.isSafeInteger(range.length) ||
		range.length === 0
	) {
		return providerFailure('outdated', `playlist has an invalid BYTERANGE: ${value.slice(0, 100)}`);
	}
	return { ok: true, value: range };
}

/** Resolves a playlist's URI; fails with "outdated" when it is missing or isn't `https:`. */
export function resolveUrl(uri: string | undefined, playlistUrl: string): ProviderResult<string> {
	const url = toHttpsUrl(uri, playlistUrl);
	if (url === undefined) {
		const reason = `playlist lists a URL that isn't https: ${String(uri).slice(0, 100)}`;
		return providerFailure('outdated', reason);
	}
	return { ok: true, value: url };
}

export function splitLines(text: string): string[] {
	return text.split(/\r?\n/).map((line) => line.trim());
}

/** Parses an HLS attribute list (`KEY=value,KEY="quoted, value"`) after the tag's colon. */
export function parseAttributes(line: string): Map<string, string> {
	const attributes = new Map<string, string>();
	for (const [, key, value] of line
		.slice(line.indexOf(':') + 1)
		.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
		if (key !== undefined && value !== undefined) attributes.set(key, value.replace(/^"|"$/g, ''));
	}
	return attributes;
}

function toPositiveNumber(value: string | undefined): number | undefined {
	const number = Number(value);
	return value !== undefined && Number.isFinite(number) && number > 0 ? number : undefined;
}
