/**
 * Tests of probing on demand, over the providers' recorded playlists and init segments served by
 * a fake stream host: a variant's codecs and real picture size, its separate audio, the
 * variants and renditions already known, and the failures.
 * @module
 */
import { describe, expect, it } from 'vitest';
import {
	PLAYBACK_HEADERS,
	probeAudioRendition,
	probeVariant,
	type AudioRendition,
	type Variant
} from '../src/index.ts';
import { unknownVariant } from '../src/playlist.ts';
import { fakeStreamHost, fixtureBytes, fixtureText } from './helpers.ts';

const NEBULA = 'https://nebula.bright67.online/hls/inception/';
const SQUID_GAME = 'https://nebula.bright67.online/hls/squid-game/';

const HOSTS = {
	// Nebula's 720p playlist has the 1080p one's layout.
	[`${NEBULA}720p/playlist.jpg`]: fixtureText('nebula-1080p.m3u8'),
	[`${NEBULA}720p/init.mp4`]: fixtureBytes('nebula-720p-init.mp4'),
	[`${SQUID_GAME}1080p/playlist.jpg`]: fixtureText('nebula-squid-game-1080p.m3u8'),
	[`${SQUID_GAME}1080p/init.mp4`]: fixtureBytes('nebula-squid-game-1080p-init.mp4'),
	[`${SQUID_GAME}audio/1/playlist.jpg`]: fixtureText('nebula-squid-game-audio.m3u8'),
	[`${SQUID_GAME}audio/1/init.mp4`]: fixtureBytes('nebula-squid-game-audio-init.mp4'),
	'https://html.example/playlist.m3u8': '<html></html>'
};

const NEBULA_720P: Variant = {
	...unknownVariant(`${NEBULA}720p/playlist.jpg`),
	width: 1280,
	height: 720,
	bandwidth: 2628000
};
const SQUID_GAME_1080P: Variant = {
	...unknownVariant(`${SQUID_GAME}1080p/playlist.jpg`),
	width: 1920,
	height: 1080,
	bandwidth: 5692000,
	audioGroup: 'audio'
};
const ENGLISH: AudioRendition = {
	url: `${SQUID_GAME}audio/1/playlist.jpg`,
	name: 'English (5.1)',
	language: 'en',
	group: 'audio',
	isDefault: true,
	channels: undefined,
	codec: undefined
};
const KOREAN: AudioRendition = {
	...ENGLISH,
	url: `${SQUID_GAME}audio/0/playlist.jpg`,
	name: 'KOR (5.1)',
	language: 'kor',
	isDefault: false
};

describe('probeVariant', () => {
	it('reads the codecs, real picture size and frame rate of a variant that declares none', async () => {
		const host = fakeStreamHost(HOSTS);
		const probed = await probeVariant({ headerSet: 'cinejoy', audioRenditions: [] }, NEBULA_720P, {
			fetch: host.fetch
		});
		expect(probed).toStrictEqual({
			ok: true,
			value: {
				...NEBULA_720P,
				codecs: 'avc1.4d4020,mp4a.40.2',
				width: 1728,
				height: 720,
				frameRate: 23.976
			}
		});
		expect(host.requests).toStrictEqual([
			{
				url: `${NEBULA}720p/playlist.jpg`,
				headers: PLAYBACK_HEADERS.cinejoy,
				headerSet: 'cinejoy'
			},
			{ url: `${NEBULA}720p/init.mp4`, headers: PLAYBACK_HEADERS.cinejoy, headerSet: 'cinejoy' }
		]);
	});

	it("reads an init segment given as a byte range from the file's start, up to its end", async () => {
		// One file, the init segment (1532 bytes) then a segment (cut at 1024 bytes here), from a
		// host still sending the rest of the file: only the range is read, then the rest cancelled.
		const file = new Uint8Array([
			...fixtureBytes('nebula-720p-init.mp4'),
			...fixtureBytes('nebula-segment-head.bin')
		]);
		const playlist = fixtureText('nebula-1080p.m3u8').replace(
			'#EXT-X-MAP:URI="init.mp4"',
			'#EXT-X-MAP:URI="init.mp4",BYTERANGE="1532@0"'
		);
		const host = fakeStreamHost({ [`${NEBULA}720p/playlist.jpg`]: playlist });
		let cancelled = false;
		const wholeFile = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(file);
			},
			pull: () => new Promise<void>(() => undefined),
			cancel() {
				cancelled = true;
			}
		});
		const fetch: typeof host.fetch = (url, init) =>
			url === `${NEBULA}720p/init.mp4`
				? host.fetch(url, init).then(() => new Response(wholeFile))
				: host.fetch(url, init);
		const probed = await probeVariant({ headerSet: 'cinejoy', audioRenditions: [] }, NEBULA_720P, {
			fetch
		});
		expect(probed.ok && probed.value.codecs).toBe('avc1.4d4020,mp4a.40.2');
		expect(host.requests[1]).toStrictEqual({
			url: `${NEBULA}720p/init.mp4`,
			headers: PLAYBACK_HEADERS.cinejoy,
			headerSet: 'cinejoy'
		});
		expect(cancelled).toBe(true);

		const further = fakeStreamHost({
			[`${NEBULA}720p/playlist.jpg`]: playlist.replace('1532@0', '1532@4096'),
			[`${NEBULA}720p/init.mp4`]: file
		});
		const unread = await probeVariant({ headerSet: 'cinejoy', audioRenditions: [] }, NEBULA_720P, {
			fetch: further.fetch
		});
		expect(unread.ok || unread.error).toStrictEqual({
			kind: 'invalidResponse',
			message:
				'nebula.bright67.online/hls/inception/720p/init.mp4: its init segment is a byte range further in the file, which is not read'
		});
		expect(further.requests).toHaveLength(1);
	});

	it("adds the codec of the group's default rendition when the audio is separate", async () => {
		const host = fakeStreamHost(HOSTS);
		const stream = { headerSet: 'cinejoy', audioRenditions: [KOREAN, ENGLISH] } as const;
		const probed = await probeVariant(stream, SQUID_GAME_1080P, { fetch: host.fetch });
		expect(probed.ok && probed.value.codecs).toBe('avc1.640028,mp4a.40.2');
		expect(host.requests.map((request) => request.url)).toStrictEqual([
			`${SQUID_GAME}1080p/playlist.jpg`,
			`${SQUID_GAME}1080p/init.mp4`,
			`${SQUID_GAME}audio/1/playlist.jpg`,
			`${SQUID_GAME}audio/1/init.mp4`
		]);
	});

	it('uses a rendition probed already, and returns a variant with codecs as it is', async () => {
		const host = fakeStreamHost(HOSTS);
		const probedEnglish = { ...ENGLISH, codec: 'mp4a.40.5', channels: 2 };
		const probed = await probeVariant(
			{ headerSet: 'cinejoy', audioRenditions: [probedEnglish] },
			SQUID_GAME_1080P,
			{
				fetch: host.fetch
			}
		);
		expect(probed.ok && probed.value.codecs).toBe('avc1.640028,mp4a.40.5');
		expect(host.requests).toHaveLength(2);

		const declared = { ...NEBULA_720P, codecs: 'avc1.64001F,mp4a.40.2' };
		expect(
			await probeVariant({ headerSet: 'cinejoy', audioRenditions: [] }, declared, {
				fetch: host.fetch
			})
		).toStrictEqual({ ok: true, value: declared });
		expect(host.requests).toHaveLength(2);
	});

	it('fails when a request fails, the playlist or media is unreadable, or there is no video', async () => {
		const host = fakeStreamHost({
			...HOSTS,
			[`${SQUID_GAME}audio/1/playlist.jpg`]: 403,
			[`${NEBULA}720p/init.mp4`]: new TextEncoder().encode('<html>blocked</html>')
		});
		const errorOf = async (
			stream: { headerSet: 'cinejoy'; audioRenditions: AudioRendition[] },
			variant: Variant
		) => {
			const result = await probeVariant(stream, variant, { fetch: host.fetch });
			return result.ok ? undefined : result.error;
		};
		expect(
			await errorOf({ headerSet: 'cinejoy', audioRenditions: [ENGLISH] }, SQUID_GAME_1080P)
		).toStrictEqual({
			kind: 'upstream',
			message: 'nebula.bright67.online/hls/squid-game/audio/1/playlist.jpg: HTTP 403',
			status: 403
		});
		expect(await errorOf({ headerSet: 'cinejoy', audioRenditions: [] }, NEBULA_720P)).toStrictEqual(
			{
				kind: 'invalidResponse',
				message:
					'nebula.bright67.online/hls/inception/720p/init.mp4: segments are in an unknown format'
			}
		);
		expect(
			await errorOf(
				{ headerSet: 'cinejoy', audioRenditions: [] },
				unknownVariant('https://html.example/playlist.m3u8')
			)
		).toStrictEqual({
			kind: 'invalidResponse',
			message: 'html.example/playlist.m3u8: not an HLS playlist'
		});
		const audioOnly = unknownVariant(ENGLISH.url);
		const probed = await probeVariant({ headerSet: 'cinejoy', audioRenditions: [] }, audioOnly, {
			fetch: fakeStreamHost(HOSTS).fetch
		});
		expect(probed.ok || probed.error).toStrictEqual({
			kind: 'invalidResponse',
			message: 'nebula.bright67.online/hls/squid-game/audio/1/playlist.jpg: no video track'
		});
	});
});

describe('probeAudioRendition', () => {
	it("reads a rendition's codec and channels, whatever its name says", async () => {
		const host = fakeStreamHost({
			...HOSTS,
			[`${SQUID_GAME}audio/0/playlist.jpg`]: fixtureText('nebula-squid-game-audio.m3u8'),
			[`${SQUID_GAME}audio/0/init.mp4`]: fixtureBytes('nebula-squid-game-audio-init.mp4')
		});
		expect(
			await probeAudioRendition(KOREAN, { headerSet: 'cinejoy', fetch: host.fetch })
		).toStrictEqual({
			ok: true,
			value: { ...KOREAN, codec: 'mp4a.40.2', channels: 2 }
		});
		const known = { ...KOREAN, codec: 'mp4a.40.2', channels: 2 };
		expect(
			await probeAudioRendition(known, { headerSet: 'cinejoy', fetch: host.fetch })
		).toStrictEqual({
			ok: true,
			value: known
		});
		expect(host.requests).toHaveLength(2);
	});

	it('fails on media without audio', async () => {
		const videoOnly = { ...ENGLISH, url: `${SQUID_GAME}1080p/playlist.jpg` };
		const probed = await probeAudioRendition(videoOnly, {
			headerSet: 'cinejoy',
			fetch: fakeStreamHost(HOSTS).fetch
		});
		expect(probed.ok || probed.error).toStrictEqual({
			kind: 'invalidResponse',
			message: 'nebula.bright67.online/hls/squid-game/1080p/playlist.jpg: no audio track'
		});
	});
});
