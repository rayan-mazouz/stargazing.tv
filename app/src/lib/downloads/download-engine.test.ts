/**
 * Tests of the download engine's resume points: a run that starts over saves a point of its own
 * before writing anything, so a pause never resumes another run's point onto its bytes; a run
 * that resumes writes on from the saved point.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { failure, success } from '#lib/result.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import type { MediaSegments } from '#lib/streams/media-segments.ts';
import type { PlayableStream } from '#lib/streams/playable-stream.ts';
import {
	DownloadRun,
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

async function run(resume: ResumePoint | undefined): Promise<Step[]> {
	const steps: Step[] = [];
	const job = {
		media: { kind: 'movie', id: tmdbId(27205) },
		hints: { runtime: undefined, episodePlace: undefined },
		subtitleLanguage: undefined,
		audio: 'original',
		resume
	} as const;
	const result = await new DownloadRun(
		job,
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
