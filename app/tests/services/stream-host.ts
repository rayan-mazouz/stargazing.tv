/**
 * The fake stream host: what the providers' hosts serve, from the media of `media.ts`. Like
 * the real hosts, it refuses any request without the playback headers (the stream proxy adds
 * them) and sends no CORS headers. A request is answered from its host name and path:
 *
 * - `media.stream.test` serves every file; `failing.stream.test` serves each file once (to the
 *   lookup), then answers 500: its stream is found, then fails to play, as a provider's expired
 *   link does.
 * - `/light/master.m3u8`: a master playlist declaring its codecs, best first: 2160p in HEVC and
 *   HDR (no Chromium on Linux decodes it), 1080p and 720p in H.264, all MPEG-TS.
 * - `/nebula/master.m3u8`: 1080p and 720p, fragmented MP4, without codecs (telescope probes them).
 * - `/polaris/index.m3u8`: a single media playlist of PNG-wrapped MPEG-TS segments.
 * - `/placeholder/index.m3u8`: about a minute of MPEG-TS, which the placeholder rule hides.
 * - `/episode/index.m3u8`: 14 minutes of PNG-wrapped MPEG-TS, as long as a short episode and
 *   quick to download whole.
 * - `/captions/en.vtt`: the provider's English captions.
 * - `megaplay.buzz`, asked with MegaPlay's headers (Vega's embed pages): MegaPlay's page for an
 *   episode it doesn't have, so Vega and Vega Dub find nothing, and no test reaches MegaPlay.
 * - `kisskh.co`, asked with KissKH's headers (Capella's API): an empty search, so Capella finds
 *   nothing, and no test reaches KissKH.
 * - `api.moviez.ac`, asked with Moviez's headers (Betelgeuse's API, its stream request the stream
 *   proxy's one `POST`): nothing found, so Betelgeuse finds nothing, and no test reaches Moviez.
 * - `miaw.tv`, asked with miaw.tv's headers (Deneb's and Spica's API): nothing found, so they find
 *   nothing, and no test reaches miaw.tv.
 *
 * `createStreamHost` makes the host, as a function; the Chromium suite reaches it through a
 * route that plays the stream proxy (`stream-proxy-route.ts`), the desktop suite through a real
 * HTTPS server (`stream-host-server.ts`).
 * @module
 */

import { crc32, deflateSync } from 'node:zlib';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import {
	fragmentedMp4Init,
	fragmentedMp4Segment,
	mediaPlaylist,
	mpegTsSegment,
	SEGMENT_DURATION
} from './media.ts';

/** The fake host's names. */
export type StreamHostName = 'media.stream.test' | 'failing.stream.test';

/** What the fake host answers. */
export interface HostAnswer {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Buffer;
}

/**
 * How long a full stream lasts, in seconds: past Spirited Away's 125 minutes, so that no
 * fixture's runtime makes it look like a placeholder.
 */
const STREAM_DURATION = 130 * 60;

/** How long the placeholder lasts, in seconds: well under the 5 minutes of the rule. */
const PLACEHOLDER_DURATION = 64;

/** How long the episode-length stream lasts, in seconds. */
export const EPISODE_DURATION = 14 * 60;

const LIGHT_MASTER = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-STREAM-INF:BANDWIDTH=16000000,RESOLUTION=3840x2160,FRAME-RATE=24,VIDEO-RANGE=PQ,CODECS="hvc1.2.4.L153.B0,mp4a.40.2"
2160p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,FRAME-RATE=24,VIDEO-RANGE=SDR,CODECS="avc1.42C01E,mp4a.40.2"
1080p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,FRAME-RATE=24,VIDEO-RANGE=SDR,CODECS="avc1.42C01E,mp4a.40.2"
720p/index.m3u8
`;

const NEBULA_MASTER = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=4692000,RESOLUTION=1920x1080
1080p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2628000,RESOLUTION=1280x720
720p/index.m3u8
`;

const CAPTIONS = `WEBVTT

00:00:01.000 --> 00:00:30.000
The provider's own caption.
`;

/** The segments of the episode-length stream, in order, unwrapped: what a download must hold. */
export function episodeSegments(): Buffer[] {
	return Array.from({ length: EPISODE_DURATION / SEGMENT_DURATION }, (_, index) =>
		mpegTsSegment(index)
	);
}

/** A PNG chunk: its length, type, data and checksum. */
function pngChunk(type: string, data: Buffer): Buffer {
	const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const checksum = Buffer.alloc(4);
	checksum.writeUInt32BE(crc32(typeAndData));
	return Buffer.concat([length, typeAndData, checksum]);
}

/** `data` hidden in a 1×1 PNG's `tsDa` chunk, as Polaris serves its segments. */
export function wrapInPng(data: Buffer): Buffer {
	const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		pngChunk('IHDR', header),
		pngChunk('tsDa', data),
		pngChunk('IDAT', deflateSync(Buffer.from([0, 0]))),
		pngChunk('IEND', Buffer.alloc(0))
	]);
}

/** A file and its type, or `undefined` for a path the host doesn't serve. */
function file(path: string): { readonly body: Buffer; readonly type: string } | undefined {
	const playlist = (text: string): { body: Buffer; type: string } => ({
		body: Buffer.from(text),
		type: 'application/vnd.apple.mpegurl'
	});
	if (path === '/light/master.m3u8') return playlist(LIGHT_MASTER);
	if (path === '/nebula/master.m3u8') return playlist(NEBULA_MASTER);
	if (path === '/polaris/index.m3u8') return playlist(mediaPlaylist(STREAM_DURATION, 'png'));
	if (path === '/placeholder/index.m3u8') {
		return playlist(mediaPlaylist(PLACEHOLDER_DURATION, 'ts'));
	}
	if (path === '/episode/index.m3u8') return playlist(mediaPlaylist(EPISODE_DURATION, 'png'));
	if (path === '/captions/en.vtt') return { body: Buffer.from(CAPTIONS), type: 'text/vtt' };
	if (/^\/light\/\d+p\/index\.m3u8$/.test(path)) {
		return playlist(mediaPlaylist(STREAM_DURATION, 'ts'));
	}
	if (/^\/nebula\/\d+p\/index\.m3u8$/.test(path)) {
		return playlist(mediaPlaylist(STREAM_DURATION, 'm4s'));
	}
	if (/^\/nebula\/\d+p\/init\.mp4$/.test(path)) {
		return { body: fragmentedMp4Init(), type: 'video/mp4' };
	}

	const segment = /^\/(?:light\/\d+p|placeholder)\/segment-(\d+)\.ts$/.exec(path)?.[1];
	if (segment !== undefined) {
		return { body: mpegTsSegment(Number(segment)), type: 'video/mp2t' };
	}
	const fragment = /^\/nebula\/\d+p\/segment-(\d+)\.m4s$/.exec(path)?.[1];
	if (fragment !== undefined) {
		return { body: fragmentedMp4Segment(Number(fragment)), type: 'video/mp4' };
	}
	const wrapped = /^\/(?:polaris|episode)\/segment-(\d+)\.png$/.exec(path)?.[1];
	if (wrapped !== undefined) {
		return { body: wrapInPng(mpegTsSegment(Number(wrapped))), type: 'image/png' };
	}
	return undefined;
}

/** The body's part a `Range` header asks for, with its status and headers. */
function ranged(
	body: Buffer,
	type: string,
	range: string | undefined
): Pick<HostAnswer, 'status' | 'body'> & { readonly headers: Record<string, string> } {
	const headers: Record<string, string> = { 'content-type': type, 'accept-ranges': 'bytes' };
	const match = range === undefined ? undefined : /^bytes=(\d+)-(\d*)$/.exec(range);
	if (match === null || match === undefined) {
		return { status: 200, headers: { ...headers, 'content-length': String(body.length) }, body };
	}
	const start = Number(match[1]);
	const end = match[2] === '' ? body.length - 1 : Math.min(Number(match[2]), body.length - 1);
	if (start > end) {
		return {
			status: 416,
			headers: { 'content-range': `bytes */${String(body.length)}` },
			body: Buffer.alloc(0)
		};
	}
	const part = body.subarray(start, end + 1);
	return {
		status: 206,
		headers: {
			...headers,
			'content-length': String(part.length),
			'content-range': `bytes ${String(start)}-${String(end)}/${String(body.length)}`
		},
		body: part
	};
}

/** MegaPlay's page for an episode it doesn't have, served with a 200 as MegaPlay does. */
const MEGAPLAY_NOT_FOUND =
	'<!DOCTYPE html><html><head><title>Error - MegaPlay</title></head></html>';

/** MegaPlay's answer to an embed page: refused without its headers, as the real one does. */
function megaplayAnswer(headers: Readonly<Record<string, string | undefined>>): HostAnswer {
	const megaplay = PLAYBACK_HEADERS.megaplay;
	if (headers['origin'] !== megaplay.Origin || headers['referer'] !== megaplay.Referer) {
		return { status: 403, headers: {}, body: Buffer.alloc(0) };
	}
	return {
		status: 200,
		headers: { 'content-type': 'text/html; charset=utf-8' },
		body: Buffer.from(MEGAPLAY_NOT_FOUND)
	};
}

/** KissKH's answer: no title for any search, refused without its headers, as the real one does. */
function kisskhAnswer(url: URL, headers: Readonly<Record<string, string | undefined>>): HostAnswer {
	const kisskh = PLAYBACK_HEADERS.kisskh;
	if (headers['origin'] !== kisskh.Origin || headers['referer'] !== kisskh.Referer) {
		return { status: 403, headers: {}, body: Buffer.alloc(0) };
	}
	if (url.pathname !== '/api/DramaList/Search') {
		return { status: 404, headers: {}, body: Buffer.alloc(0) };
	}
	return {
		status: 200,
		headers: { 'content-type': 'application/json; charset=utf-8' },
		body: Buffer.from('[]')
	};
}

/** Moviez's answer to anything: nothing found, refused without its headers, as the real one does. */
function moviezAnswer(headers: Readonly<Record<string, string | undefined>>): HostAnswer {
	const moviez = PLAYBACK_HEADERS.moviez;
	const refused = headers['origin'] !== moviez.Origin || headers['referer'] !== moviez.Referer;
	return { status: refused ? 403 : 404, headers: {}, body: Buffer.alloc(0) };
}

/** miaw.tv's answer to anything: nothing found, refused without its headers, as the real one does. */
function miawAnswer(headers: Readonly<Record<string, string | undefined>>): HostAnswer {
	const miaw = PLAYBACK_HEADERS.miaw;
	const refused = headers['origin'] !== miaw.Origin || headers['referer'] !== miaw.Referer;
	return { status: refused ? 403 : 404, headers: {}, body: Buffer.alloc(0) };
}

/**
 * The fake host, answering a request for a URL with its headers (lower-case names): a `GET`, or
 * the stream proxy's one `POST`, which only Moviez's answer is asked.
 */
export type StreamHost = (
	url: URL,
	headers: Readonly<Record<string, string | undefined>>
) => HostAnswer;

/**
 * A new fake host, serving the stream API's providers' files. It refuses (403) any request without
 * their playback headers (cinejoy's set), as the real hosts
 * do; `failing.stream.test` remembers the files it served.
 */
export function createStreamHost(): StreamHost {
	const served = new Set<string>();
	return (url, headers) => {
		const empty = (status: number): HostAnswer => ({
			status,
			headers: {},
			body: Buffer.alloc(0)
		});
		if (url.hostname === 'megaplay.buzz') return megaplayAnswer(headers);
		if (url.hostname === 'kisskh.co') return kisskhAnswer(url, headers);
		if (url.hostname === 'api.moviez.ac') return moviezAnswer(headers);
		if (url.hostname === 'miaw.tv') return miawAnswer(headers);
		const playbackHeaders = Object.entries(PLAYBACK_HEADERS.cinejoy).every(
			([name, value]) => headers[name.toLowerCase()] === value
		);
		if (!playbackHeaders) return empty(403);
		const found = file(url.pathname);
		if (found === undefined) return empty(404);
		if (url.hostname === 'failing.stream.test') {
			if (served.has(url.pathname)) return empty(500);
			served.add(url.pathname);
		}
		return ranged(found.body, found.type, headers['range']);
	};
}
