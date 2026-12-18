/**
 * Tests of progressive MP4 files played as fMP4 HLS: the index read from FFmpeg's fast start
 * fixture (fragments at keyframes, their byte ranges), the playlist read back as any media
 * playlist, the init segment and the media segments rebuilt from the file's bytes, small files
 * built here for the tables FFmpeg doesn't write (64-bit chunk offsets, one sample size, no
 * sync table, an empty edit), refused files, and reading the index from a stream host.
 *
 * Expected values come from `ffprobe -show_packets` on the fixture (positions, sizes, times)
 * and from the box layout, never from the code under test.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseInitSegment } from '../src/mp4-init.ts';
import {
	parseProgressiveMp4,
	PROGRESSIVE_MP4_MAX_INDEX_BYTES,
	progressiveMp4Fragment,
	progressiveMp4InitSegment,
	progressiveMp4Playlist,
	readProgressiveMp4,
	type ProgressiveMp4
} from '../src/progressive-mp4.ts';
import type { Result } from '../src/result.ts';
import { parseSegmentList } from '../src/segment-list.ts';
import { PLAYBACK_HEADERS, type StreamHostFetch } from '../src/stream-hosts.ts';
import { fixtureBytes } from './helpers.ts';

const URL_OF_FILE = 'https://cdn.example/files/movie.mp4?token=abc';
/** The fixture: `ftyp` (32 bytes), `moov` (6194), `free` (8), then `mdat` from byte 6234. */
const FIXTURE = fixtureBytes('progressive.mp4');
const FIXTURE_INDEX_LENGTH = 6226;
/** The fixture's `avc1` and `mp4a` sample entries: where its `stsd` boxes hold them. */
const AVC1_ENTRY = FIXTURE.slice(457, 457 + 175);
const MP4A_ENTRY = FIXTURE.slice(5081, 5081 + 110);

const SYNC = 0x02000000;
const NON_SYNC = 0x01010000;

/** The value of a successful result; fails the test on a failure. */
function valueOf<Value>(result: Result<Value>): Value {
	if (!result.ok) expect.unreachable(result.error.message);
	return result.value;
}

/** The message of a failed result, which must be an `invalidResponse`. */
function invalidMessage(result: Result<unknown>): string {
	if (result.ok) expect.unreachable('expected a failure');
	expect(result.error.kind).toBe('invalidResponse');
	return result.error.message;
}

function parsedFixture(): ProgressiveMp4 {
	return valueOf(parseProgressiveMp4(FIXTURE, URL_OF_FILE));
}

/** Big-endian 32-bit numbers. */
function uint32(...values: readonly number[]): number[] {
	return values.flatMap((value) => [
		value >>> 24,
		(value >>> 16) & 255,
		(value >>> 8) & 255,
		value & 255
	]);
}

function ascii(text: string): number[] {
	return Array.from(text, (character) => character.charCodeAt(0));
}

/** A box, built here independently of the code under test. */
function box(type: string, ...parts: readonly (readonly number[] | Uint8Array)[]): number[] {
	const content = parts.flatMap((part) => Array.from(part));
	return [...uint32(8 + content.length), ...ascii(type), ...content];
}

function fullBox(
	type: string,
	flags: number,
	...parts: readonly (readonly number[] | Uint8Array)[]
): number[] {
	return box(type, uint32(flags), ...parts);
}

/** A 64-bit chunk offset. */
function uint64(value: number): number[] {
	return uint32(Math.floor(value / 2 ** 32), value % 2 ** 32);
}

/** The content of the first box of each type along `path`, from `bytes` down. */
function findBox(bytes: Uint8Array, ...path: readonly string[]): Uint8Array {
	let content = bytes;
	for (const type of path) {
		const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
		let offset = 0;
		let found: Uint8Array | undefined;
		while (offset + 8 <= content.length && found === undefined) {
			const size = view.getUint32(offset);
			if (String.fromCharCode(...content.subarray(offset + 4, offset + 8)) === type) {
				found = content.subarray(offset + 8, offset + size);
			}
			offset += size;
		}
		if (found === undefined) expect.unreachable(`no ${type} box`);
		content = found;
	}
	return content;
}

/** The types of the boxes directly in `bytes`. */
function boxTypes(bytes: Uint8Array): string[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const types: string[] = [];
	for (let offset = 0; offset + 8 <= bytes.length; offset += view.getUint32(offset)) {
		types.push(String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)));
	}
	return types;
}

/** The fields of a `trun` (version 1, every per-sample field): its data offset and samples. */
function readTrackRun(content: Uint8Array): {
	dataOffset: number;
	samples: [number, number, number, number][];
} {
	const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
	expect(view.getUint32(0)).toBe(0x01000f01);
	const count = view.getUint32(4);
	const samples: [number, number, number, number][] = [];
	for (let index = 0; index < count; index++) {
		const entry = 12 + index * 16;
		samples.push([
			view.getUint32(entry),
			view.getUint32(entry + 4),
			view.getUint32(entry + 8),
			view.getInt32(entry + 12)
		]);
	}
	return { dataOffset: view.getUint32(8), samples };
}

/** `tfdt`'s base media decode time (version 1). */
function readDecodeTime(content: Uint8Array): number {
	const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
	expect(content[0]).toBe(1);
	return view.getUint32(4) * 2 ** 32 + view.getUint32(8);
}

/** `tfhd`'s flags and track. */
function readTrackFragmentHeader(content: Uint8Array): [number, number] {
	const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
	return [view.getUint32(0), view.getUint32(4)];
}

/** The traf boxes of a moof, in order. */
function trackFragments(movieFragment: Uint8Array): Uint8Array[] {
	const view = new DataView(
		movieFragment.buffer,
		movieFragment.byteOffset,
		movieFragment.byteLength
	);
	const fragments: Uint8Array[] = [];
	for (let offset = 0; offset < movieFragment.length; offset += view.getUint32(offset)) {
		if (String.fromCharCode(...movieFragment.subarray(offset + 4, offset + 8)) === 'traf') {
			fragments.push(movieFragment.subarray(offset + 8, offset + view.getUint32(offset)));
		}
	}
	return fragments;
}

describe('parseProgressiveMp4', () => {
	it("reads FFmpeg's fast start file: formats, duration, index length", () => {
		const mp4 = parsedFixture();
		expect(mp4.url).toBe(URL_OF_FILE);
		expect(mp4.duration).toBe(13);
		expect(mp4.indexLength).toBe(FIXTURE_INDEX_LENGTH);
		expect(mp4.video).toStrictEqual({
			codec: 'avc1.64000a',
			width: 64,
			height: 48,
			frameRate: 25,
			hdr: false
		});
		expect(mp4.audio).toStrictEqual({ codec: 'mp4a.40.2', channels: 1 });
	});

	it('splits it at the first keyframes at least 6 s apart, audio by decode time', () => {
		// Keyframes every 2 s (50 frames of 512 ticks at 12,800 a second), so fragments start at
		// 0, 6 and 12 s. Audio frames last 1024 ticks at 8,000 a second (0.128 s): frames 0 to
		// 46 start before 6 s (46 × 0.128 = 5.888), 47 to 93 before 12 s, 94 to 102 after.
		// Byte ranges: the lowest position and highest end of ffprobe's packets of each.
		expect(parsedFixture().fragments).toStrictEqual([
			{
				start: 0,
				duration: 6,
				byteRange: { offset: 6242, length: 9050 },
				videoSamples: { first: 0, end: 150 },
				audioSamples: { first: 0, end: 47 }
			},
			{
				start: 6,
				duration: 6,
				byteRange: { offset: 15292, length: 8899 },
				videoSamples: { first: 150, end: 300 },
				audioSamples: { first: 47, end: 94 }
			},
			{
				start: 12,
				duration: 1,
				byteRange: { offset: 24191, length: 1831 },
				videoSamples: { first: 300, end: 325 },
				audioSamples: { first: 94, end: 103 }
			}
		]);
	});

	it('reads the index followed by part of mdat, cut anywhere', () => {
		for (const length of [FIXTURE_INDEX_LENGTH, FIXTURE_INDEX_LENGTH + 3, 10_000]) {
			expect(
				valueOf(parseProgressiveMp4(FIXTURE.subarray(0, length), URL_OF_FILE)).fragments
			).toHaveLength(3);
		}
	});

	it('normalizes the URL and refuses one that is not https:', () => {
		const mp4 = valueOf(parseProgressiveMp4(FIXTURE, 'https://cdn.example/a file.mp4?x="y"'));
		expect(mp4.url).toBe('https://cdn.example/a%20file.mp4?x=%22y%22');
		expect(invalidMessage(parseProgressiveMp4(FIXTURE, 'http://cdn.example/movie.mp4'))).toBe(
			'MP4: URL is not https:'
		);
	});

	it('refuses a file whose moov comes after mdat, or is cut short', () => {
		const movedIndex = new Uint8Array([
			...FIXTURE.subarray(0, 32),
			...FIXTURE.subarray(6234),
			...FIXTURE.subarray(32, 6226)
		]);
		expect(invalidMessage(parseProgressiveMp4(movedIndex, URL_OF_FILE))).toBe(
			'MP4: mdat comes before moov (not a fast start file)'
		);
		for (const length of [0, 20, 32, 6000, FIXTURE_INDEX_LENGTH - 1]) {
			expect(invalidMessage(parseProgressiveMp4(FIXTURE.subarray(0, length), URL_OF_FILE))).toBe(
				'MP4: the file ends before moov does'
			);
		}
	});
});

/** The `trak` of a video track of four 3-second samples of 100 bytes, in two chunks. */
function videoTrack(
	chunkOffsets: readonly number[],
	options: { readonly wide: boolean; readonly edits?: readonly number[] }
): number[] {
	const chunkTable = options.wide
		? fullBox('co64', 0, uint32(chunkOffsets.length), ...chunkOffsets.map(uint64))
		: fullBox('stco', 0, uint32(chunkOffsets.length, ...chunkOffsets));
	return box(
		'trak',
		// tkhd: times, track 1, reserved, duration, reserved, layer…volume, matrix, 64 × 48.
		fullBox(
			'tkhd',
			3,
			uint32(0, 0, 1, 0, 12000, 0, 0, 0, 0),
			new Uint8Array(36),
			uint32(64 << 16, 48 << 16)
		),
		...(options.edits === undefined
			? []
			: [box('edts', fullBox('elst', 0, uint32(options.edits.length / 3, ...options.edits)))]),
		box(
			'mdia',
			// mdhd: times, timescale 1000, duration 12000, language "und", pre_defined.
			fullBox('mdhd', 0, uint32(0, 0, 1000, 12000), [0x55, 0xc4, 0, 0]),
			fullBox('hdlr', 0, uint32(0), ascii('vide'), new Uint8Array(12), [0]),
			box(
				'minf',
				box(
					'stbl',
					fullBox('stsd', 0, uint32(1), AVC1_ENTRY),
					fullBox('stts', 0, uint32(1, 4, 3000)),
					fullBox('stsc', 0, uint32(1, 1, 2, 1)),
					// One size for every sample: 100 bytes, 4 samples.
					fullBox('stsz', 0, uint32(100, 4)),
					chunkTable
				)
			)
		)
	);
}

/** A fast start file: `ftyp`, `moov` (movie timescale 1000, 12 s) with `tracks`, then `mdat`. */
function smallFile(tracks: readonly number[][], media: readonly number[]): Uint8Array {
	return new Uint8Array([
		...box('ftyp', ascii('isom'), uint32(512), ascii('isommp41')),
		...box('moov', fullBox('mvhd', 0, uint32(0, 0, 1000, 12000), new Uint8Array(80)), ...tracks),
		...box('mdat', media)
	]);
}

/** Where a small file's `mdat` content starts: `ftyp` (24 bytes) and `moov` before it. */
function mediaStart(tracks: readonly number[][]): number {
	return smallFile(tracks, []).length;
}

describe('parseProgressiveMp4 on HEVC files', () => {
	/** FFmpeg's HEVC fast start fixture: its `hvc1` sample entry's type sits at byte 457. */
	const HEVC = fixtureBytes('progressive-hevc.mp4');

	it("reads FFmpeg's HEVC file: its codec from hvcC, size from the sample entry", () => {
		const mp4 = valueOf(parseProgressiveMp4(HEVC, URL_OF_FILE));
		// trace_headers: Main profile (1), compatible with Main and Main 10 (flags 1 and 2, so 6
		// reversed), Main tier, level 30, progressive and frame only (0x90), the rest zero.
		expect(mp4.video).toStrictEqual({
			codec: 'hvc1.1.6.L30.90',
			width: 64,
			height: 48,
			frameRate: undefined,
			hdr: false
		});
		expect(mp4.audio).toStrictEqual({ codec: 'mp4a.40.2', channels: 1 });
		expect(mp4.duration).toBe(13);
		// x265 put keyframes at samples 0, 49, 98, 150, 198, 248 and 298 (ffprobe's K flags), whose
		// decode times are 512 ticks of 12,800 apiece: only 150 (6 s) is 6 s after a fragment's start
		// before the end at 325 samples (13 s).
		expect(
			mp4.fragments.map(({ start, duration, videoSamples }) => [start, duration, videoSamples])
		).toStrictEqual([
			[0, 6, { first: 0, end: 150 }],
			[6, 7, { first: 150, end: 325 }]
		]);
		expect(parseInitSegment(progressiveMp4InitSegment(mp4))).toStrictEqual({
			ok: true,
			value: { video: mp4.video, audio: mp4.audio }
		});
	});

	it('names the codec after an hev1 sample entry', () => {
		const hev1 = HEVC.slice();
		hev1.set(ascii('hev1'), 457);
		expect(valueOf(parseProgressiveMp4(hev1, URL_OF_FILE)).video.codec).toBe('hev1.1.6.L30.90');
	});

	it('reads HDR from the colour box, a Main 10 profile, and a file without audio', () => {
		const mp4 = valueOf(parseProgressiveMp4(fixtureBytes('progressive-hevc-hdr.mp4'), URL_OF_FILE));
		// trace_headers: Main 10 (2), compatible with Main 10 alone (flag 2, so 4 reversed); colr
		// nclx: BT.2020 primaries, PQ transfer (16).
		expect(mp4.video).toStrictEqual({
			codec: 'hvc1.2.4.L30.90',
			width: 64,
			height: 48,
			frameRate: undefined,
			hdr: true
		});
		expect(mp4.audio).toBeUndefined();
	});
});

describe('parseProgressiveMp4 on files built here', () => {
	it('reads 64-bit chunk offsets, one size for all samples, and no sync table', () => {
		// No stss: every sample is a sync sample, so fragments split at 6 s exactly.
		const trak = videoTrack([5_000_000_000, 5_000_000_200], { wide: true });
		const mp4 = valueOf(parseProgressiveMp4(smallFile([trak], []), URL_OF_FILE));
		expect(mp4.duration).toBe(12);
		expect(mp4.audio).toBeUndefined();
		expect(mp4.fragments).toStrictEqual([
			{
				start: 0,
				duration: 6,
				byteRange: { offset: 5_000_000_000, length: 200 },
				videoSamples: { first: 0, end: 2 },
				audioSamples: { first: 0, end: 0 }
			},
			{
				start: 6,
				duration: 6,
				byteRange: { offset: 5_000_000_200, length: 200 },
				videoSamples: { first: 2, end: 4 },
				audioSamples: { first: 0, end: 0 }
			}
		]);
	});

	it('reads 32-bit chunk offsets, and rebuilds a fragment from its bytes', () => {
		const layout = videoTrack([0, 0], { wide: false });
		const start = mediaStart([layout]);
		const trak = videoTrack([start, start + 200], { wide: false });
		const media = Array.from({ length: 400 }, (_, index) => index % 251);
		const file = smallFile([trak], media);
		const mp4 = valueOf(parseProgressiveMp4(file, URL_OF_FILE));
		expect(mp4.fragments.map((fragment) => fragment.byteRange)).toStrictEqual([
			{ offset: start, length: 200 },
			{ offset: start + 200, length: 200 }
		]);

		const segment = valueOf(
			progressiveMp4Fragment(mp4, start + 200, file.subarray(start + 200, start + 400))
		);
		expect(boxTypes(segment)).toStrictEqual(['moof', 'mdat']);
		const movieFragment = findBox(segment, 'moof');
		const [video, audio] = trackFragments(movieFragment);
		expect(audio).toBeUndefined();
		if (video === undefined) expect.unreachable('no traf');
		expect(readTrackFragmentHeader(findBox(video, 'tfhd'))).toStrictEqual([0x00020000, 1]);
		expect(readDecodeTime(findBox(video, 'tfdt'))).toBe(6000);
		// moof: header 8, mfhd 16, traf 8 + tfhd 16 + tfdt 20 + trun 20 + 2 × 16 = 96; then mdat's 8.
		expect(readTrackRun(findBox(video, 'trun'))).toStrictEqual({
			dataOffset: 120 + 8,
			samples: [
				[3000, 100, SYNC, 0],
				[3000, 100, SYNC, 0]
			]
		});
		expect(Array.from(findBox(segment, 'mdat'))).toStrictEqual(media.slice(200, 400));
	});

	it('delays a track by its empty edit', () => {
		// elst: an empty edit of 0.5 s (500 at the movie's 1000), then the media from 0.
		const trak = videoTrack([5000, 5200], {
			wide: false,
			edits: [500, 0xffffffff, 0x00010000, 12000, 0, 0x00010000]
		});
		const mp4 = valueOf(parseProgressiveMp4(smallFile([trak], []), URL_OF_FILE));
		const segment = valueOf(progressiveMp4Fragment(mp4, 5000, new Uint8Array(200)));
		const [video] = trackFragments(findBox(segment, 'moof'));
		if (video === undefined) expect.unreachable('no traf');
		expect(readTrackRun(findBox(video, 'trun')).samples.map((sample) => sample[3])).toStrictEqual([
			500, 500
		]);
	});

	it('refuses a file with no H.264 or HEVC video track', () => {
		const audioOnly = box(
			'trak',
			fullBox('tkhd', 3, uint32(0, 0, 1, 0, 12000, 0, 0, 0, 0), new Uint8Array(36), uint32(0, 0)),
			box(
				'mdia',
				fullBox('mdhd', 0, uint32(0, 0, 8000, 0), [0x55, 0xc4, 0, 0]),
				fullBox('hdlr', 0, uint32(0), ascii('soun'), new Uint8Array(12), [0]),
				box(
					'minf',
					box(
						'stbl',
						fullBox('stsd', 0, uint32(1), MP4A_ENTRY),
						fullBox('stts', 0, uint32(0)),
						fullBox('stsc', 0, uint32(0)),
						fullBox('stsz', 0, uint32(0, 0)),
						fullBox('stco', 0, uint32(0))
					)
				)
			)
		);
		expect(invalidMessage(parseProgressiveMp4(smallFile([audioOnly], []), URL_OF_FILE))).toBe(
			'MP4: no H.264 or HEVC video track'
		);
	});

	it('refuses tables that list fewer samples than stsz', () => {
		const trak = videoTrack([5000, 5200], { wide: false });
		const file = smallFile([trak], []);
		// stts's run of 4 samples, rewritten as 3: find "stts", skip size, type, version, count.
		const stts = file.findIndex(
			(_, index) => String.fromCharCode(...file.subarray(index, index + 4)) === 'stts'
		);
		const patched = file.slice();
		patched.set(uint32(3), stts + 12);
		expect(invalidMessage(parseProgressiveMp4(patched, URL_OF_FILE))).toBe(
			'MP4: stts lists fewer samples than stsz'
		);
	});

	it('refuses a track claiming more samples than any real file has', () => {
		const file = smallFile([videoTrack([5000, 5200], { wide: false })], []);
		// A fixed-size stsz lets a tiny index claim any count: 2^20 + 1 samples of 100 bytes.
		const stsz = file.findIndex(
			(_, index) => String.fromCharCode(...file.subarray(index, index + 4)) === 'stsz'
		);
		const patched = file.slice();
		patched.set(uint32(1_048_577), stsz + 12);
		expect(invalidMessage(parseProgressiveMp4(patched, URL_OF_FILE))).toBe(
			'MP4: track has too many samples'
		);
	});
});

describe('progressiveMp4Playlist', () => {
	it('lists the init segment and each fragment as byte ranges of the file', () => {
		expect(progressiveMp4Playlist(parsedFixture())).toBe(
			[
				'#EXTM3U',
				'#EXT-X-VERSION:7',
				'#EXT-X-TARGETDURATION:6',
				'#EXT-X-PLAYLIST-TYPE:VOD',
				'#EXT-X-MEDIA-SEQUENCE:0',
				`#EXT-X-MAP:URI="${URL_OF_FILE}",BYTERANGE="6226@0"`,
				'#EXTINF:6,',
				'#EXT-X-BYTERANGE:9050@6242',
				URL_OF_FILE,
				'#EXTINF:6,',
				'#EXT-X-BYTERANGE:8899@15292',
				URL_OF_FILE,
				'#EXTINF:1,',
				'#EXT-X-BYTERANGE:1831@24191',
				URL_OF_FILE,
				'#EXT-X-ENDLIST',
				''
			].join('\n')
		);
	});

	it('is read back as any media playlist', () => {
		const list = valueOf(parseSegmentList(progressiveMp4Playlist(parsedFixture()), URL_OF_FILE));
		expect(list).toStrictEqual({
			initSegment: { url: URL_OF_FILE, byteRange: { offset: 0, length: 6226 }, key: undefined },
			segments: [
				{
					url: URL_OF_FILE,
					byteRange: { offset: 6242, length: 9050 },
					key: undefined,
					duration: 6
				},
				{
					url: URL_OF_FILE,
					byteRange: { offset: 15292, length: 8899 },
					key: undefined,
					duration: 6
				},
				{
					url: URL_OF_FILE,
					byteRange: { offset: 24191, length: 1831 },
					key: undefined,
					duration: 1
				}
			]
		});
	});
});

describe('progressiveMp4InitSegment', () => {
	it('writes ftyp and a moov of the two tracks, with no samples', () => {
		const init = progressiveMp4InitSegment(parsedFixture());
		expect(boxTypes(init)).toStrictEqual(['ftyp', 'moov']);
		expect(Array.from(findBox(init, 'ftyp'))).toStrictEqual([
			...ascii('iso6'),
			...uint32(0),
			...ascii('iso6isommp41avc1')
		]);
		const movie = findBox(init, 'moov');
		expect(boxTypes(movie)).toStrictEqual(['mvhd', 'trak', 'trak', 'mvex']);
		expect(boxTypes(findBox(movie, 'mvex'))).toStrictEqual(['trex', 'trex']);
		expect(boxTypes(findBox(movie, 'trak', 'mdia', 'minf', 'stbl'))).toStrictEqual([
			'stsd',
			'stts',
			'stsc',
			'stsz',
			'stco'
		]);
		// The video track's tkhd: track 1, enabled, 64 × 48 as the file's.
		const header = findBox(movie, 'trak', 'tkhd');
		const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
		expect([
			view.getUint32(0),
			view.getUint32(12),
			view.getUint32(76),
			view.getUint32(80)
		]).toStrictEqual([3, 1, 64 << 16, 48 << 16]);
		// The sample entries, copied whole.
		expect(
			Array.from(findBox(movie, 'trak', 'mdia', 'minf', 'stbl', 'stsd').subarray(8))
		).toStrictEqual(Array.from(AVC1_ENTRY));
		expect(parseInitSegment(init)).toStrictEqual({
			ok: true,
			value: {
				video: { codec: 'avc1.64000a', width: 64, height: 48, frameRate: 25, hdr: false },
				audio: { codec: 'mp4a.40.2', channels: 1 }
			}
		});
	});
});

describe('progressiveMp4Fragment', () => {
	/** The bytes of a fixture's fragment. */
	function fragmentBytes(offset: number, length: number): Uint8Array {
		return FIXTURE.subarray(offset, offset + length);
	}

	it('rewrites the first fragment as moof and mdat, video then audio', () => {
		const segment = valueOf(
			progressiveMp4Fragment(parsedFixture(), 6242, fragmentBytes(6242, 9050))
		);
		expect(boxTypes(segment)).toStrictEqual(['moof', 'mdat']);
		const movieFragment = findBox(segment, 'moof');
		// mfhd: version and flags, then the sequence number: the fragment's place, from 1.
		expect(Array.from(findBox(movieFragment, 'mfhd'))).toStrictEqual(uint32(0, 1));
		const [video, audio] = trackFragments(movieFragment);
		if (video === undefined || audio === undefined) expect.unreachable('missing traf');

		// moof: 8 + mfhd 16 + video traf (64 + 150 × 16) + audio traf (64 + 47 × 16) = 3304.
		expect(segment.length).toBe(3304 + 8 + 9050);
		expect(readTrackFragmentHeader(findBox(video, 'tfhd'))).toStrictEqual([0x00020000, 1]);
		expect(readDecodeTime(findBox(video, 'tfdt'))).toBe(0);
		const videoRun = readTrackRun(findBox(video, 'trun'));
		expect(videoRun.dataOffset).toBe(3304 + 8);
		expect(videoRun.samples).toHaveLength(150);
		// ffprobe, edit applied: pts 0, 1536, 512, 1024, 3072 at dts -1024, -512, 0, 512, 1024;
		// the edit's 1024 moves the decode times to 0, 512…, so each offset is pts − dts − 1024.
		expect(videoRun.samples.slice(0, 5)).toStrictEqual([
			[512, 831, SYNC, 0],
			[512, 16, NON_SYNC, 1024],
			[512, 11, NON_SYNC, -512],
			[512, 11, NON_SYNC, -512],
			[512, 19, NON_SYNC, 1024]
		]);
		expect(videoRun.samples.filter((sample) => sample[2] === SYNC)).toHaveLength(3);

		expect(readTrackFragmentHeader(findBox(audio, 'tfhd'))).toStrictEqual([0x00020000, 2]);
		expect(readDecodeTime(findBox(audio, 'tfdt'))).toBe(0);
		const audioRun = readTrackRun(findBox(audio, 'trun'));
		// The video samples of the fragment take 3348 bytes.
		expect(audioRun.dataOffset).toBe(3304 + 8 + 3348);
		expect(audioRun.samples.slice(0, 3)).toStrictEqual([
			[1024, 222, SYNC, 0],
			[1024, 214, SYNC, 0],
			[1024, 121, SYNC, 0]
		]);
		expect(audioRun.samples).toHaveLength(47);

		// The first video sample is at 6464 (831 bytes), the first audio sample at 6242 (222).
		const media = findBox(segment, 'mdat');
		expect(media.subarray(0, 831)).toStrictEqual(FIXTURE.subarray(6464, 6464 + 831));
		expect(media.subarray(3348, 3348 + 222)).toStrictEqual(FIXTURE.subarray(6242, 6242 + 222));
	});

	it('starts the last fragment at its decode times, with the given sequence number', () => {
		const segment = valueOf(
			progressiveMp4Fragment(parsedFixture(), 24191, fragmentBytes(24191, 1831), 42)
		);
		const movieFragment = findBox(segment, 'moof');
		expect(Array.from(findBox(movieFragment, 'mfhd'))).toStrictEqual(uint32(0, 42));
		const [video, audio] = trackFragments(movieFragment);
		if (video === undefined || audio === undefined) expect.unreachable('missing traf');
		// Video frame 300 (12 s at 12,800), audio frame 94 (94 × 1024).
		expect(readDecodeTime(findBox(video, 'tfdt'))).toBe(153_600);
		expect(readDecodeTime(findBox(audio, 'tfdt'))).toBe(96_256);
		expect(readTrackRun(findBox(video, 'trun')).samples).toHaveLength(25);
		const audioSamples = readTrackRun(findBox(audio, 'trun')).samples;
		expect(audioSamples).toHaveLength(9);
		// The last audio frame is the shorter one stts ends with.
		expect(audioSamples.at(-1)?.[0]).toBe(576);
		// 560 bytes of video and 1271 of audio: the whole range, after a moof of 8 + mfhd 16 +
		// video traf (64 + 25 × 16) + audio traf (64 + 9 × 16) = 696, and mdat's header.
		expect(findBox(segment, 'mdat')).toHaveLength(1831);
		expect(segment).toHaveLength(696 + 8 + 1831);
	});

	it('refuses an offset that starts no fragment, or bytes shorter than its range', () => {
		const mp4 = parsedFixture();
		expect(invalidMessage(progressiveMp4Fragment(mp4, 6243, fragmentBytes(6243, 9050)))).toBe(
			'MP4: no fragment starts at byte 6243'
		);
		expect(invalidMessage(progressiveMp4Fragment(mp4, 6242, fragmentBytes(6242, 9049)))).toBe(
			'MP4: the fragment is cut short'
		);
	});
});

/** A response whose body is `bytes` in chunks of `chunkLength`, counting the chunks read. */
function chunkedResponse(
	bytes: Uint8Array,
	chunkLength: number
): { response: Response; pulled: () => number; cancelled: () => boolean } {
	let pulled = 0;
	let cancelled = false;
	const body = new ReadableStream<Uint8Array>(
		{
			pull(controller) {
				const chunk = bytes.subarray(pulled * chunkLength, (pulled + 1) * chunkLength);
				if (chunk.length === 0) {
					controller.close();
					return;
				}
				pulled += 1;
				controller.enqueue(chunk.slice());
			},
			cancel() {
				cancelled = true;
			}
		},
		{ highWaterMark: 0 }
	);
	return { response: new Response(body), pulled: () => pulled, cancelled: () => cancelled };
}

describe('readProgressiveMp4', () => {
	it('reads up to the end of moov with the set headers and no Range, then cancels the rest', async () => {
		const { response, pulled, cancelled } = chunkedResponse(FIXTURE, 1000);
		const requests: Parameters<StreamHostFetch>[] = [];
		const fetch: StreamHostFetch = (url, init) => {
			requests.push([url, init]);
			return Promise.resolve(response);
		};
		const mp4 = valueOf(await readProgressiveMp4(URL_OF_FILE, { headerSet: 'cinejoy', fetch }));
		expect(mp4.indexLength).toBe(FIXTURE_INDEX_LENGTH);
		expect(mp4.fragments).toHaveLength(3);
		expect(requests).toHaveLength(1);
		expect(requests[0]?.[0]).toBe(URL_OF_FILE);
		expect(requests[0]?.[1].headers).toStrictEqual(PLAYBACK_HEADERS.cinejoy);
		expect(requests[0]?.[1].headerSet).toBe('cinejoy');
		// 6226 bytes are 7 chunks of 1000.
		expect(pulled()).toBe(7);
		expect(cancelled()).toBe(true);
	});

	it('refuses an index larger than the limit without reading it', async () => {
		const header = new Uint8Array([
			...FIXTURE.subarray(0, 32),
			...uint32(PROGRESSIVE_MP4_MAX_INDEX_BYTES),
			...ascii('moov')
		]);
		const { response, pulled, cancelled } = chunkedResponse(header, 1000);
		const result = await readProgressiveMp4(URL_OF_FILE, {
			headerSet: 'cinejoy',
			fetch: () => Promise.resolve(response)
		});
		expect(invalidMessage(result)).toBe(
			`cdn.example/files/movie.mp4: MP4 index is larger than ${String(PROGRESSIVE_MP4_MAX_INDEX_BYTES)} bytes`
		);
		expect(pulled()).toBe(1);
		expect(cancelled()).toBe(true);
	});

	it('refuses a file that ends before moov, or has mdat first', async () => {
		const cut = await readProgressiveMp4(URL_OF_FILE, {
			headerSet: 'cinejoy',
			fetch: () => Promise.resolve(chunkedResponse(FIXTURE.subarray(0, 5000), 1000).response)
		});
		expect(invalidMessage(cut)).toBe('cdn.example/files/movie.mp4: the file ends before moov does');
		const mediaFirst = new Uint8Array([...FIXTURE.subarray(0, 32), ...FIXTURE.subarray(6234)]);
		const late = await readProgressiveMp4(URL_OF_FILE, {
			headerSet: 'cinejoy',
			fetch: () => Promise.resolve(chunkedResponse(mediaFirst, 1000).response)
		});
		expect(invalidMessage(late)).toBe('MP4: mdat comes before moov (not a fast start file)');
	});

	it('tells error statuses and network failures apart', async () => {
		const answer =
			(status: number): StreamHostFetch =>
			() =>
				Promise.resolve(new Response('no', { status }));
		expect(
			await readProgressiveMp4(URL_OF_FILE, { headerSet: 'cinejoy', fetch: answer(404) })
		).toStrictEqual({
			ok: false,
			error: { kind: 'notFound', message: 'cdn.example/files/movie.mp4: HTTP 404', status: 404 }
		});
		expect(
			await readProgressiveMp4(URL_OF_FILE, { headerSet: 'cinejoy', fetch: answer(503) })
		).toStrictEqual({
			ok: false,
			error: { kind: 'upstream', message: 'cdn.example/files/movie.mp4: HTTP 503', status: 503 }
		});
		const unreachable: StreamHostFetch = () => Promise.reject(new TypeError('fetch failed'));
		expect(
			await readProgressiveMp4(URL_OF_FILE, { headerSet: 'cinejoy', fetch: unreachable })
		).toStrictEqual({
			ok: false,
			error: { kind: 'network', message: 'cdn.example/files/movie.mp4: fetch failed' }
		});
	});
});
