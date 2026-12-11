/**
 * Tests of HLS playlist parsing on the providers' recorded playlists: variants, separate audio,
 * durations, init segments, encryption, byte ranges, the playlists it refuses as outdated, and
 * the order of variants.
 * @module
 */
import { describe, expect, it } from 'vitest';
import {
	compareVariants,
	groupRendition,
	isMasterPlaylist,
	nominalHeight,
	parseMasterPlaylist,
	parseMediaPlaylist,
	unknownVariant
} from '../src/playlist.ts';
import type { ProviderResult } from '../src/provider-failure.ts';
import { fixtureText } from './helpers.ts';

const LIGHT = 'https://lightspeed.st/hls/8e7e7dad-ed31-47d4-8243-925232bdeae3/1/';
const NEBULA = 'https://nebula.bright67.online/hls/1daa855b-5c23-436b-92a3-d9d273dd13d6/';

/** The value of a successful result; fails the test on a failure. */
function valueOf<Value>(result: ProviderResult<Value>): Value {
	if (!result.ok) expect.unreachable(`${result.status}: ${result.reason}`);
	return result.value;
}

/** The status of a failed result, or `undefined` when it succeeded. */
function statusOf(result: ProviderResult<unknown>): string | undefined {
	return result.ok ? undefined : result.status;
}

describe('parseMasterPlaylist', () => {
	it("reads Light's variants best first, with codecs, HDR and its separate audio", () => {
		const master = valueOf(
			parseMasterPlaylist(fixtureText('light-master.m3u8'), `${LIGHT}master.m3u8`)
		);
		expect(
			master.variants.map((variant) => [
				variant.height,
				variant.width,
				variant.bandwidth,
				variant.codecs,
				variant.hdr
			])
		).toStrictEqual([
			[2160, 3840, 23328000, 'hvc1.2.4.L153.B0,mp4a.40.2', true],
			[1080, 1920, 8128000, 'avc1.640028,mp4a.40.2', false],
			[720, 1280, 3028000, 'avc1.64001F,mp4a.40.2', false],
			[360, 640, 853000, 'avc1.4D001E,mp4a.40.2', false]
		]);
		expect(master.variants[0]?.url).toBe(`${LIGHT}2160p/playlist.m3u8`);
		expect(master.variants[0]?.frameRate).toBe(23.976);
		expect(master.variants[0]?.audioGroup).toBe('audio');
		expect(master.audioRenditions).toStrictEqual([
			{
				url: `${LIGHT}audio-en/playlist.m3u8`,
				name: 'ENGLISH 5.1',
				language: 'en',
				group: 'audio',
				isDefault: true,
				channels: 2,
				codec: undefined
			}
		]);
	});

	it("reads Nebula's separate audio tracks, whose names aren't channel counts", () => {
		const master = valueOf(
			parseMasterPlaylist(fixtureText('nebula-squid-game-master.m3u8'), `${NEBULA}master.m3u8`)
		);
		expect(master.variants.map((variant) => variant.audioGroup)).toStrictEqual(['audio', 'audio']);
		expect(master.audioRenditions).toStrictEqual([
			{
				url: `${NEBULA}audio/0/playlist.jpg`,
				name: 'KOR (5.1)',
				language: 'kor',
				group: 'audio',
				isDefault: false,
				channels: undefined,
				codec: undefined
			},
			{
				url: `${NEBULA}audio/1/playlist.jpg`,
				name: 'English (5.1)',
				language: 'en',
				group: 'audio',
				isDefault: true,
				channels: undefined,
				codec: undefined
			}
		]);
	});

	it('reads the channel count that starts CHANNELS', () => {
		const channelsOf = (value: string): number | undefined => {
			const text = `#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="A",CHANNELS="${value}",URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n`;
			return valueOf(parseMasterPlaylist(text, 'https://host/m.m3u8')).audioRenditions[0]?.channels;
		};
		expect(channelsOf('6')).toBe(6);
		expect(channelsOf('16/JOC')).toBe(16);
		expect(channelsOf('many')).toBeUndefined();
	});

	it("reads Nebula's variants, which declare no codecs, and finds no separate audio", () => {
		const master = valueOf(
			parseMasterPlaylist(fixtureText('nebula-master.m3u8'), `${NEBULA}master.m3u8`)
		);
		expect(
			master.variants.map((variant) => [variant.url, variant.height, variant.codecs])
		).toStrictEqual([
			[`${NEBULA}1080p/playlist.jpg`, 1080, undefined],
			[`${NEBULA}720p/playlist.jpg`, 720, undefined]
		]);
		expect(master.audioRenditions).toStrictEqual([]);
	});

	it('leaves out audio entries without a URI, which describe muxed audio', () => {
		const text =
			'#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Main"\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n';
		expect(
			valueOf(parseMasterPlaylist(text, 'https://host/master.m3u8')).audioRenditions
		).toStrictEqual([]);
	});

	it("refuses a master playlist without variants or with a URL that isn't https", () => {
		expect(
			statusOf(parseMasterPlaylist('#EXTM3U\n#EXT-X-VERSION:3\n', 'https://host/master.m3u8'))
		).toBe('outdated');
		expect(
			statusOf(
				parseMasterPlaylist(
					'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttp://host/v.m3u8\n',
					'https://host/m.m3u8'
				)
			)
		).toBe('outdated');
	});
});

describe('parseMediaPlaylist', () => {
	it("sums the durations and resolves the first segment of Light's fMP4 playlist", () => {
		const media = valueOf(
			parseMediaPlaylist(fixtureText('light-1080p.m3u8'), `${LIGHT}1080p/playlist.m3u8`)
		);
		// 28 segments of 4.004 s and 2 of 3.962292 s.
		expect(media.duration).toBeCloseTo(120.036584, 9);
		expect(media.firstSegmentUrl).toBe(`${LIGHT}1080p/seg-v0.png`);
		expect(media.initSegmentUrl).toBe(`${LIGHT}1080p/init.png`);
		expect(media.encryption).toBeUndefined();
		expect(media.byteRangeSegments).toBe(false);
	});

	it("keeps Polaris's absolute segment URLs on another host", () => {
		const media = valueOf(
			parseMediaPlaylist(
				fixtureText('polaris.m3u8'),
				'https://erebus.cursed.st/playlists/show/1396/s1e1/1080p.m3u8?token=TOKEN'
			)
		);
		expect(media.duration).toBe(120);
		expect(media.initSegmentUrl).toBeUndefined();
		expect(media.firstSegmentUrl).toBe(
			'https://p16-oec-general-useast5.ttcdn-us.com/obj/tos-useast5-i-omjb5zjo8w-tx/7fafad340db845c39b0811c12d90748f'
		);
	});

	it("reads the init segment's byte range, and refuses an invalid one", () => {
		const rangeOf = (attribute: string) => {
			const text = `#EXTM3U\n#EXT-X-MAP:URI="main.mp4"${attribute}\n#EXTINF:4,\nmain.mp4\n`;
			const media = parseMediaPlaylist(text, 'https://host/v/index.m3u8');
			return media.ok ? media.value.initSegmentRange : media.status;
		};
		expect(rangeOf('')).toBeUndefined();
		// RFC 8216: `<length>[@<offset>]`.
		expect(rangeOf(',BYTERANGE="720@0"')).toStrictEqual({ offset: 0, length: 720 });
		expect(rangeOf(',BYTERANGE="720@4096"')).toStrictEqual({ offset: 4096, length: 720 });
		expect(rangeOf(',BYTERANGE="720"')).toStrictEqual({ offset: 0, length: 720 });
		for (const invalid of ['"0@0"', '"-1@0"', '"720@"', '"abc"', '""']) {
			expect(rangeOf(`,BYTERANGE=${invalid}`)).toBe('outdated');
		}
	});

	it('reports AES-128 encryption with its key URL and IV, and ignores METHOD=NONE', () => {
		const text = [
			'#EXTM3U',
			'#EXT-X-KEY:METHOD=NONE',
			'#EXT-X-KEY:METHOD=AES-128,URI="keys/1.key",IV=0x0000000000000000000000000000000A',
			'#EXTINF:10,',
			's0.ts'
		].join('\n');
		expect(
			valueOf(parseMediaPlaylist(text, 'https://host/video/index.m3u8')).encryption
		).toStrictEqual({
			method: 'AES-128',
			keyUrl: 'https://host/video/keys/1.key',
			iv: '0x0000000000000000000000000000000A'
		});
	});

	it("refuses unknown encryption methods and keys that aren't https", () => {
		expect(
			statusOf(
				parseMediaPlaylist(
					'#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="k"\n#EXTINF:1,\ns.ts\n',
					'https://host/i.m3u8'
				)
			)
		).toBe('outdated');
		expect(
			statusOf(
				parseMediaPlaylist(
					'#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://k"\n#EXTINF:1,\ns.ts\n',
					'https://host/i.m3u8'
				)
			)
		).toBe('outdated');
	});

	it('notices byte-range segments, in segments or in the init segment', () => {
		expect(
			valueOf(
				parseMediaPlaylist(
					'#EXTM3U\n#EXTINF:1,\n#EXT-X-BYTERANGE:1000@0\nall.ts\n',
					'https://host/i.m3u8'
				)
			).byteRangeSegments
		).toBe(true);
		expect(
			valueOf(
				parseMediaPlaylist(
					'#EXTM3U\n#EXT-X-MAP:URI="all.mp4",BYTERANGE="800@0"\n#EXTINF:1,\nall.mp4\n',
					'https://host/i.m3u8'
				)
			).byteRangeSegments
		).toBe(true);
	});

	it('refuses a media playlist without segments', () => {
		expect(statusOf(parseMediaPlaylist('#EXTM3U\n#EXT-X-ENDLIST\n', 'https://host/i.m3u8'))).toBe(
			'outdated'
		);
	});

	it("refuses an init segment that isn't https", () => {
		expect(
			statusOf(
				parseMediaPlaylist(
					'#EXTM3U\n#EXT-X-MAP:URI="http://host/init.mp4"\n#EXTINF:1,\ns.mp4\n',
					'https://host/i.m3u8'
				)
			)
		).toBe('outdated');
	});
});

describe('isMasterPlaylist', () => {
	it('tells master playlists from media playlists', () => {
		expect(isMasterPlaylist(fixtureText('light-master.m3u8'))).toBe(true);
		expect(isMasterPlaylist(fixtureText('polaris.m3u8'))).toBe(false);
	});
});

describe('nominalHeight and compareVariants', () => {
	const sized = (width: number | undefined, height: number | undefined, bandwidth = 1) => ({
		...unknownVariant(`https://host/${String(width)}x${String(height)}.m3u8`),
		width,
		height,
		bandwidth
	});

	it('ranks a picture by the height of the 16:9 frame it fills', () => {
		expect(nominalHeight(sized(1920, 1080))).toBe(1080);
		expect(nominalHeight(sized(1920, 802))).toBe(1080);
		expect(nominalHeight(sized(1440, 1080))).toBe(1080);
		expect(nominalHeight(sized(2592, 1080))).toBe(1458);
		expect(nominalHeight(sized(968, 720))).toBe(720);
		expect(nominalHeight(sized(undefined, undefined))).toBeUndefined();
	});

	it('orders by nominal height, then bandwidth, unknown sizes last', () => {
		const variants = [
			sized(undefined, undefined, 9),
			sized(1280, 720, 5),
			sized(1920, 802, 2),
			sized(1920, 1080, 3),
			sized(2592, 1080, 1)
		];
		expect(
			[...variants].sort(compareVariants).map((variant) => [variant.width, variant.height])
		).toStrictEqual([
			[2592, 1080],
			[1920, 1080],
			[1920, 802],
			[1280, 720],
			[undefined, undefined]
		]);
	});
});

describe('groupRendition', () => {
	function rendition(name: string, language: string | undefined, isDefault: boolean) {
		return {
			url: `https://host.example/${name}.m3u8`,
			name,
			language,
			group: 'audio',
			isDefault,
			channels: undefined,
			codec: undefined
		};
	}

	it('plays English by default, whatever the playlist marks as default', () => {
		const korean = rendition('korean', 'kor', true);
		const english = rendition('english', 'eng', false);
		expect(groupRendition([korean, english], 'audio')).toBe(english);
		const american = rendition('american', 'en-US', false);
		expect(groupRendition([korean, american], 'audio')).toBe(american);
	});

	it('plays the default, else the first, without English', () => {
		const korean = rendition('korean', 'kor', false);
		const japanese = rendition('japanese', 'ja', true);
		expect(groupRendition([korean, japanese], 'audio')).toBe(japanese);
		expect(groupRendition([korean, rendition('none', undefined, false)], 'audio')).toBe(korean);
		expect(groupRendition([korean], undefined)).toBeUndefined();
	});
});
