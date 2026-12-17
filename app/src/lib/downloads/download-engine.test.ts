/**
 * Tests of the download engine's resume points (a run that starts over saves a point of its own
 * before writing anything, so a pause never resumes another run's point onto its bytes; a run
 * that resumes writes on from the saved point), of an MP4 file written as fragmented MP4, and of
 * segments carrying several audio tracks written with the player's first.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { failure, success } from '#lib/result.ts';
import {
	playable,
	progressiveFixture,
	PROGRESSIVE_URL,
	telescopeFixture
} from '#lib/streams/fixtures/streams.ts';
import type { MediaSegments } from '#lib/streams/media-segments.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import {
	DownloadRun,
	type DownloadJob,
	type DownloadLookup,
	type DownloadOutput,
	type DownloadServices
} from './download-engine.ts';
import type { ResumePoint } from './download-order.ts';

/** Two MPEG-TS segments of a variant: no init segment, audio in the video. */
const SEGMENTS: MediaSegments = {
	initSegment: undefined,
	segments: [
		{
			url: 'https://cdn.example.com/0.ts',
			headerSet: 'cinejoy',
			byteRange: undefined,
			key: undefined,
			duration: 6
		},
		{
			url: 'https://cdn.example.com/1.ts',
			headerSet: 'cinejoy',
			byteRange: undefined,
			key: undefined,
			duration: 6
		}
	]
};

/** Each segment's bytes: three of them, the segment's index plus one. */
function segmentBytes(url: string): Uint8Array<ArrayBuffer> {
	const index = url.endsWith('1.ts') ? 2 : 1;
	return Uint8Array.of(index, index, index);
}

/** Services whose lookup offers `streams` in order, skipping the providers excluded. */
function services(streams: readonly PlayableStream[]): DownloadServices {
	const lookup: DownloadLookup = {
		providers: streams.map(({ provider }) => ({ name: provider })),
		pick: (excluded) => {
			const stream = streams.find(({ provider }) => !excluded.has(provider));
			return Promise.resolve(
				stream === undefined ? failure({ kind: 'playbackFailed' }) : success(stream)
			);
		}
	};
	return {
		lookUp: () => Promise.resolve(success(lookup)),
		fetchMediaSegments: () => Promise.resolve(success(SEGMENTS)),
		fetchMediaFile: (file) => Promise.resolve(success(segmentBytes(file.url))),
		fetchListedSubtitles: () => Promise.resolve(success([])),
		fetchSubtitleFile: () => Promise.resolve(success([]))
	};
}

/** What the engine asked of the page, in order. */
type Step =
	| { readonly kind: 'open' }
	| { readonly kind: 'write'; readonly offset: number }
	| { readonly kind: 'progress'; readonly point: ResumePoint };

function recordingOutput(steps: Step[]): DownloadOutput {
	return {
		open: () => {
			steps.push({ kind: 'open' });
			return Promise.resolve(success(undefined));
		},
		write: (offset) => {
			steps.push({ kind: 'write', offset });
			return Promise.resolve(success(undefined));
		},
		writeSubtitles: () => Promise.resolve(success(undefined)),
		progress: (point) => {
			steps.push({ kind: 'progress', point });
		}
	};
}

const light = playable('Light', 1080);

/** Light's point after `written` segments of three bytes. */
function lightPoint(written: number): ResumePoint {
	return {
		provider: 'Light',
		variant: { width: undefined, height: 1080, bandwidth: 1080 * 5000 },
		extension: 'ts',
		videoSegments: 2,
		audioSegments: 0,
		written,
		offset: written * 3,
		fragments: 0
	};
}

/** A download of Inception, from `resume` if set. */
function job(resume: ResumePoint | undefined): DownloadJob {
	return {
		media: { kind: 'movie', id: tmdbId(27205) },
		hints: { runtime: undefined, episodePlace: undefined, title: undefined },
		subtitles: { subtitleLanguage: undefined, animeSubtitleLanguage: undefined },
		audio: 'original',
		audioLanguage: 'en',
		resume
	};
}

async function run(resume: ResumePoint | undefined): Promise<Step[]> {
	const steps: Step[] = [];
	const result = await new DownloadRun(
		job(resume),
		recordingOutput(steps),
		services([light]),
		new AbortController().signal
	).run();
	expect(result).toStrictEqual(success(undefined));
	return steps;
}

describe('DownloadRun', () => {
	it("saves a point of its own before the first write when another provider's can't resume", async () => {
		const nebulaPoint: ResumePoint = {
			...lightPoint(1),
			provider: 'Nebula',
			offset: 500,
			written: 1
		};
		expect(await run(nebulaPoint)).toStrictEqual([
			{ kind: 'open' },
			{ kind: 'progress', point: lightPoint(0) },
			{ kind: 'write', offset: 0 },
			{ kind: 'progress', point: lightPoint(1) },
			{ kind: 'write', offset: 3 },
			{ kind: 'progress', point: lightPoint(2) }
		]);
	});

	it('saves a point of its own before the first write without a saved point', async () => {
		const steps = await run(undefined);
		expect(steps.slice(0, 3)).toStrictEqual([
			{ kind: 'open' },
			{ kind: 'progress', point: lightPoint(0) },
			{ kind: 'write', offset: 0 }
		]);
	});

	it('writes on from the saved point of the same provider and quality', async () => {
		expect(await run(lightPoint(1))).toStrictEqual([
			{ kind: 'open' },
			{ kind: 'write', offset: 3 },
			{ kind: 'progress', point: lightPoint(2) }
		]);
	});
});

/** The type of the box that starts `bytes`. */
function firstBox(bytes: Uint8Array): string {
	return String.fromCharCode(...bytes.subarray(4, 8));
}

describe('DownloadRun of an MP4 file', () => {
	it('writes its index as an init segment, then each of its ranges rebuilt as a fragment', async () => {
		const file = await progressiveFixture();
		const capella = {
			...playable('Capella', 48),
			playlistUrl: PROGRESSIVE_URL,
			progressiveFile: file
		};
		const mp4 = telescopeFixture('progressive.mp4');
		const asked: (string | undefined)[] = [];
		const written: Uint8Array[] = [];
		let extension: string | undefined;
		const output: DownloadOutput = {
			open: (opened) => {
				extension = opened;
				return Promise.resolve(success(undefined));
			},
			write: (_offset, bytes) => {
				written.push(bytes);
				return Promise.resolve(success(undefined));
			},
			writeSubtitles: () => Promise.resolve(success(undefined)),
			progress: () => undefined
		};
		const result = await new DownloadRun(
			{ ...job(undefined), media: { kind: 'movie', id: tmdbId(1) } },
			output,
			{
				...services([capella]),
				fetchMediaSegments: () => Promise.reject(new Error('an MP4 file has no playlist')),
				fetchMediaFile: ({ url, byteRange }) => {
					asked.push(
						byteRange === undefined
							? url
							: `${url} ${String(byteRange.offset)}+${String(byteRange.length)}`
					);
					const range = byteRange ?? { offset: 0, length: mp4.length };
					return Promise.resolve(success(mp4.slice(range.offset, range.offset + range.length)));
				}
			},
			new AbortController().signal
		).run();
		expect(result).toEqual(success(undefined));
		expect(extension).toBe('mp4');
		// The fixture's fragments, from FFmpeg's packet positions: 9050@6242, 8899@15292, 1831@24191.
		expect(asked).toEqual([
			`${PROGRESSIVE_URL} 6242+9050`,
			`${PROGRESSIVE_URL} 15292+8899`,
			`${PROGRESSIVE_URL} 24191+1831`
		]);
		expect(written.map(firstBox)).toEqual(['ftyp', 'moof', 'moof', 'moof']);
	});
});

describe('DownloadRun of segments carrying several audio tracks', () => {
	it('lists the track the player starts on first in every segment', async () => {
		const segment = telescopeFixture('rigel-segment-head.bin');
		const rigel = {
			...playable('Rigel', 720),
			muxedAudio: [
				{ index: 0, language: 'en' },
				{ index: 1, language: 'hi' },
				{ index: 2, language: 'ko' }
			],
			startMuxedAudio: 2
		};
		const written: Uint8Array[] = [];
		const output: DownloadOutput = {
			...recordingOutput([]),
			write: (_offset, bytes) => {
				written.push(bytes);
				return Promise.resolve(success(undefined));
			}
		};
		await new DownloadRun(
			job(undefined),
			output,
			{ ...services([rigel]), fetchMediaFile: () => Promise.resolve(success(segment.slice())) },
			new AbortController().signal
		).run();
		// The program map table is the third packet; its first stream entry follows the pointer
		// field, 12 bytes of table header and its program descriptors.
		const table = written[0]?.subarray(2 * 188 + 5) ?? new Uint8Array();
		const entries = 12 + (((table[10] ?? 0) & 0x0f) << 8) + (table[11] ?? 0);
		// ffprobe: the Korean track is PID 0x103, ADTS AAC (stream type 0x0f).
		expect(table[entries]).toBe(0x0f);
		expect((((table[entries + 1] ?? 0) & 0x1f) << 8) + (table[entries + 2] ?? 0)).toBe(0x103);
		expect(written).toHaveLength(2);
	});
});
