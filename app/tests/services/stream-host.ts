/**
 * The fake stream host: what the providers' hosts serve, from the media `media.ts` makes. Like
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
 * - `/placeholder/index.m3u8`: one minute of MPEG-TS, which the placeholder rule hides.
 * - `/episode/index.m3u8`: 14 minutes of PNG-wrapped MPEG-TS, as long as a short episode and
 *   quick to download whole.
 * - `/captions/en.vtt`: the provider's English captions.
 *
 * `createStreamHost` makes the host, as a function; the Chromium suite reaches it through a
 * route that plays the stream proxy (`stream-proxy-route.ts`), the desktop suite through a real
 * HTTPS server (`stream-host-server.ts`).
 * @module
 */

import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { MEDIA_FOLDER, SEGMENT_DURATION } from './media.ts';

/** The fake host's names. */
export type StreamHostName = 'media.stream.test' | 'failing.stream.test';

/** What the fake host answers. */
export interface HostAnswer {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Buffer;
}

/** How long the placeholder lasts, in seconds: well under the 5 minutes of the rule. */
const PLACEHOLDER_DURATION = 60;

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

/** A file of the media folder. */
function mediaFile(path: string): Buffer {
	return readFileSync(`${MEDIA_FOLDER}${path}`);
}

/** The looped stream's media playlist, in `folder` (`ts` or `fmp4`), as ffmpeg wrote it. */
function mediaPlaylist(folder: 'ts' | 'fmp4'): string {
	return mediaFile(`${folder}/index.m3u8`).toString('utf8');
}

/** The first `seconds` of `playlist`, ended there. */
function shortened(playlist: string, seconds: number): string {
	const lines = playlist.split('\n');
	const firstSegment = lines.findIndex((line) => line.startsWith('#EXTINF'));
	const segments = (seconds / SEGMENT_DURATION) * 2;
	return [...lines.slice(0, firstSegment + segments), '#EXT-X-ENDLIST', ''].join('\n');
}

/** The MPEG-TS playlist with each segment renamed to the PNG that wraps it. */
function wrappedPlaylist(): string {
	return mediaPlaylist('ts').replace(/^segment-(\d+)\.ts$/gm, 'segment-$1.png');
}

/** The segments of the episode-length stream, in order, unwrapped: what a download must hold. */
export function episodeSegments(): Buffer[] {
	const count = EPISODE_DURATION / SEGMENT_DURATION;
	return Array.from({ length: count }, (_, index) =>
		mediaFile(`ts/segment-${String(index).padStart(5, '0')}.ts`)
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
	if (path === '/polaris/index.m3u8') return playlist(wrappedPlaylist());
	if (path === '/placeholder/index.m3u8') {
		return playlist(shortened(mediaPlaylist('ts'), PLACEHOLDER_DURATION));
	}
	if (path === '/episode/index.m3u8')
		return playlist(shortened(wrappedPlaylist(), EPISODE_DURATION));
	if (path === '/captions/en.vtt') return { body: Buffer.from(CAPTIONS), type: 'text/vtt' };
	if (/^\/light\/\d+p\/index\.m3u8$/.test(path)) return playlist(mediaPlaylist('ts'));
	if (/^\/nebula\/\d+p\/index\.m3u8$/.test(path)) return playlist(mediaPlaylist('fmp4'));

	const segment = /^\/(?:light\/\d+p|placeholder)\/(segment-\d+\.ts)$/.exec(path)?.[1];
	if (segment !== undefined) return { body: mediaFile(`ts/${segment}`), type: 'video/mp2t' };
	const fragment = /^\/nebula\/\d+p\/(init\.mp4|segment-\d+\.m4s)$/.exec(path)?.[1];
	if (fragment !== undefined) return { body: mediaFile(`fmp4/${fragment}`), type: 'video/mp4' };
	const wrapped = /^\/(?:polaris|episode)\/segment-(\d+)\.png$/.exec(path)?.[1];
	if (wrapped !== undefined) {
		return { body: wrapInPng(mediaFile(`ts/segment-${wrapped}.ts`)), type: 'image/png' };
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

/** The fake host, answering a `GET` of a URL with its headers (lower-case names). */
export type StreamHost = (
	url: URL,
	headers: Readonly<Record<string, string | undefined>>
) => HostAnswer;

/**
 * A new fake host. It refuses (403) any request without the playback headers, as the real hosts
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
		const playbackHeaders = Object.entries(PLAYBACK_HEADERS).every(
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
