/**
 * Tests of reading every segment of a media playlist: the providers' recorded playlists, byte
 * ranges with and without offsets, AES-128 keys with declared IVs and with the media sequence
 * number's, and the playlists a downloader can't use.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { Result } from '../src/result.ts';
import { parseSegmentList, sequenceNumberIv, type SegmentList } from '../src/segment-list.ts';
import { fixtureText } from './helpers.ts';

const BASE = 'https://cdn.example.com/hls/video/playlist.m3u8';

function valueOf(result: Result<SegmentList>): SegmentList {
	if (!result.ok) expect.unreachable(`${result.error.kind}: ${result.error.message}`);
	return result.value;
}

function errorOf(result: Result<SegmentList>): string | undefined {
	return result.ok ? undefined : result.error.kind;
}

/** A media playlist of `lines`, after the usual header. */
function playlist(...lines: string[]): string {
	return ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:4', ...lines].join('\n');
}

describe('parseSegmentList', () => {
	it("reads Nebula's fMP4 audio playlist: its init segment and four segments", () => {
		const url = 'https://nebula.example.com/hls/audio/1/playlist.jpg';
		const list = valueOf(parseSegmentList(fixtureText('nebula-squid-game-audio.m3u8'), url));
		expect(list.initSegment).toStrictEqual({
			url: 'https://nebula.example.com/hls/audio/1/init.mp4',
			byteRange: undefined,
			key: undefined
		});
		expect(
			list.segments.map((segment) => [segment.url.split('/').at(-1), segment.duration])
		).toStrictEqual([
			['playlist_000.jpg', 4.010667],
			['playlist_001.png', 3.989333],
			['playlist_002.jpeg', 4.010667],
			['playlist_003.jpg', 3.989333]
		]);
	});

	it("reads Polaris's MPEG-TS playlist, absolute URLs and no init segment", () => {
		const list = valueOf(parseSegmentList(fixtureText('polaris.m3u8'), BASE));
		expect(list.initSegment).toBeUndefined();
		expect(list.segments[0]).toStrictEqual({
			url: 'https://p16-oec-general-useast5.ttcdn-us.com/obj/tos-useast5-i-omjb5zjo8w-tx/7fafad340db845c39b0811c12d90748f',
			byteRange: undefined,
			key: undefined,
			duration: 8
		});
	});

	it('follows byte ranges, with and without offsets, per file', () => {
		const list = valueOf(
			parseSegmentList(
				playlist(
					'#EXT-X-MAP:URI="main.mp4",BYTERANGE="700@0"',
					'#EXTINF:4,',
					'#EXT-X-BYTERANGE:1000@700',
					'main.mp4',
					'#EXTINF:4,',
					'#EXT-X-BYTERANGE:1500',
					'main.mp4',
					'#EXTINF:4,',
					'#EXT-X-BYTERANGE:200@0',
					'other.mp4',
					'#EXTINF:4,',
					'#EXT-X-BYTERANGE:300',
					'main.mp4'
				),
				BASE
			)
		);
		expect(list.initSegment?.byteRange).toStrictEqual({ offset: 0, length: 700 });
		expect(list.segments.map((segment) => segment.byteRange)).toStrictEqual([
			{ offset: 700, length: 1000 },
			{ offset: 1700, length: 1500 },
			{ offset: 0, length: 200 },
			{ offset: 3200, length: 300 }
		]);
	});

	it('decrypts with the declared IV, or with each media sequence number', () => {
		const list = valueOf(
			parseSegmentList(
				playlist(
					'#EXT-X-MEDIA-SEQUENCE:7',
					'#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
					'#EXTINF:4,',
					'a.ts',
					'#EXTINF:4,',
					'b.ts',
					'#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example.com/2",IV=0x000102030405060708090A0B0C0D0E0F',
					'#EXTINF:4,',
					'c.ts',
					'#EXT-X-KEY:METHOD=NONE',
					'#EXTINF:4,',
					'd.ts'
				),
				BASE
			)
		);
		const [first, second, third, fourth] = list.segments;
		expect(first?.key?.url).toBe('https://cdn.example.com/hls/video/key.bin');
		expect([...(first?.key?.iv ?? [])]).toStrictEqual([
			0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7
		]);
		expect([...(second?.key?.iv ?? [])]).toStrictEqual([
			0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8
		]);
		expect(third?.key?.url).toBe('https://keys.example.com/2');
		expect([...(third?.key?.iv ?? [])]).toStrictEqual([
			0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15
		]);
		expect(fourth?.key).toBeUndefined();
	});

	it('pads a short IV on the left', () => {
		const list = valueOf(
			parseSegmentList(
				playlist('#EXT-X-KEY:METHOD=AES-128,URI="k",IV=0x1ff', '#EXTINF:4,', 'a.ts'),
				BASE
			)
		);
		expect([...(list.segments[0]?.key?.iv ?? [])]).toStrictEqual([
			0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 255
		]);
	});

	it('writes a media sequence number above 32 bits in full', () => {
		expect([...sequenceNumberIv(2 ** 40 + 5)]).toStrictEqual([
			0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 5
		]);
	});

	it('decrypts an init segment only with its declared IV', () => {
		const declared = valueOf(
			parseSegmentList(
				playlist(
					'#EXT-X-KEY:METHOD=AES-128,URI="k",IV=0x01',
					'#EXT-X-MAP:URI="init.mp4"',
					'#EXTINF:4,',
					'a.m4s'
				),
				BASE
			)
		);
		expect(declared.initSegment?.key?.iv[15]).toBe(1);
		const missing = parseSegmentList(
			playlist(
				'#EXT-X-KEY:METHOD=AES-128,URI="k"',
				'#EXT-X-MAP:URI="init.mp4"',
				'#EXTINF:4,',
				'a.m4s'
			),
			BASE
		);
		expect(errorOf(missing)).toBe('invalidResponse');
	});

	it('refuses what a downloader cannot use', () => {
		const refused = [
			playlist('#EXT-X-ENDLIST'),
			playlist('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"', '#EXTINF:4,', 'a.ts'),
			playlist(
				'#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="com.apple.streamingkeydelivery"',
				'#EXTINF:4,',
				'a.ts'
			),
			playlist('#EXT-X-KEY:METHOD=AES-128,URI="k",IV=0xZZ', '#EXTINF:4,', 'a.ts'),
			playlist('#EXTINF:4,', 'http://cdn.example.com/a.ts'),
			playlist('#EXTINF:4,', '#EXT-X-BYTERANGE:100', 'a.ts'),
			playlist('#EXT-X-MEDIA-SEQUENCE:-1', '#EXTINF:4,', 'a.ts'),
			playlist(
				'#EXT-X-MAP:URI="a.mp4"',
				'#EXTINF:4,',
				'a.m4s',
				'#EXT-X-MAP:URI="b.mp4"',
				'#EXTINF:4,',
				'b.m4s'
			)
		];
		for (const text of refused)
			expect(errorOf(parseSegmentList(text, BASE)), text).toBe('invalidResponse');
	});
});
