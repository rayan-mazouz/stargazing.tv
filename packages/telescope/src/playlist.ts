/**
 * Parsing of HLS playlists: the qualities and audio tracks a master playlist
 * offers, and what a media playlist says about its segments. Pure functions
 * over the playlist text; fetching is in `stream-hosts.ts`.
 *
 * @module
 */
import { toHttpsUrl } from './schemas.ts';
import { providerFailure, type ProviderResult } from './provider-failure.ts';

/** One quality level of a stream (an `#EXT-X-STREAM-INF` entry). */
export interface Variant {
	/** Media playlist of this quality. */
	readonly url: string;
	readonly width: number | undefined;
	readonly height: number | undefined;
	/** Peak bits per second, as declared by the playlist. */
	readonly bandwidth: number | undefined;
	/**
	 * RFC 6381 codecs, e.g. "hvc1.2.4.L153.B0,mp4a.40.2" (HEVC and AAC), for
	 * `MediaSource.isTypeSupported`. `undefined` when the playlist doesn't
	 * declare them (Nebula, Polaris).
	 */
	readonly codecs: string | undefined;
	/** True for HDR video (`VIDEO-RANGE` PQ or HLG). */
	readonly hdr: boolean;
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
	/** Name to show, e.g. "ENGLISH 5.1" or a commentary's title. */
	readonly name: string;
	/** RFC 5646 language tag, e.g. "en". */
	readonly language: string | undefined;
	/** The variants whose `audioGroup` equals this play with it. */
	readonly group: string;
	/** True for the track a player picks by default. */
	readonly isDefault: boolean;
	/** Channel count as declared (`CHANNELS`, e.g. "2" or "6"). */
	readonly channels: string | undefined;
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
	/** True when segments are byte ranges of larger files (`#EXT-X-BYTERANGE`). */
	readonly byteRangeSegments: boolean;
	readonly encryption: Encryption | undefined;
}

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
				channels: attributes.get('CHANNELS')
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
 * the library doesn't know, or a URL that isn't `https:`.
 */
export function parseMediaPlaylist(
	text: string,
	playlistUrl: string
): ProviderResult<MediaPlaylist> {
	const lines = splitLines(text);
	const firstSegment = lines.find((line) => line !== '' && !line.startsWith('#'));
	if (firstSegment === undefined) {
		return providerFailure('outdated', 'media playlist lists no segments');
	}

	let duration = 0;
	let encryption: Encryption | undefined;
	for (const line of lines) {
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
	return {
		ok: true,
		value: {
			duration,
			firstSegmentUrl: firstSegmentUrl.value,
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

/** Orders variants best first: higher resolution, then higher bandwidth. Unknown values rank last. */
export function compareVariants(first: Variant, second: Variant): number {
	return (
		(second.height ?? 0) - (first.height ?? 0) || (second.bandwidth ?? 0) - (first.bandwidth ?? 0)
	);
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

/** Resolves a playlist's URI; fails with "outdated" when it is missing or isn't `https:`. */
function resolveUrl(uri: string | undefined, playlistUrl: string): ProviderResult<string> {
	const url = toHttpsUrl(uri, playlistUrl);
	if (url === undefined) {
		const reason = `playlist lists a URL that isn't https: ${String(uri).slice(0, 100)}`;
		return providerFailure('outdated', reason);
	}
	return { ok: true, value: url };
}

function splitLines(text: string): string[] {
	return text.split(/\r?\n/).map((line) => line.trim());
}

/** Parses an HLS attribute list (`KEY=value,KEY="quoted, value"`) after the tag's colon. */
function parseAttributes(line: string): Map<string, string> {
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
