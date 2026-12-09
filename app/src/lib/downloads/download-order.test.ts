/**
 * Tests of the order a download writes its file in, and of when a saved point resumes it.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { downloadOrder, resumes, type DownloadLayout, type ResumePoint } from './download-order.ts';

/** The order as short labels: "i" for the init segment, "v2" and "a0" for segments. */
function labels(layout: DownloadLayout): string[] {
	return downloadOrder(layout).map((piece) =>
		piece.kind === 'init' ? 'i' : `${piece.kind[0] ?? ''}${String(piece.index)}`
	);
}

describe('downloadOrder', () => {
	it('writes MPEG-TS segments one after the other', () => {
		expect(labels({ init: false, video: [8, 8, 4], audio: undefined })).toEqual(['v0', 'v1', 'v2']);
	});

	it('writes the init segment first', () => {
		expect(labels({ init: true, video: [4, 4], audio: undefined })).toEqual(['i', 'v0', 'v1']);
	});

	it('interleaves separate audio by start time, the video first on a tie', () => {
		// Video starts at 0, 4, 8, 12; audio at 0, 6, 12.
		expect(labels({ init: true, video: [4, 4, 4, 4], audio: [6, 6, 6] })).toEqual([
			'i',
			'v0',
			'a0',
			'v1',
			'a1',
			'v2',
			'v3',
			'a2'
		]);
	});

	it('finishes the longer track once the other is done', () => {
		expect(labels({ init: true, video: [2], audio: [1, 1, 1] })).toEqual([
			'i',
			'v0',
			'a0',
			'a1',
			'a2'
		]);
	});
});

describe('resumes', () => {
	const layout: DownloadLayout = { init: true, video: [4, 4, 4], audio: [6, 6] };
	const point: ResumePoint = {
		provider: 'Light',
		variant: { width: 1920, height: 1080, bandwidth: 8_000_000 },
		extension: 'mp4',
		videoSegments: 3,
		audioSegments: 2,
		written: 4,
		offset: 123_456,
		fragments: 3
	};

	it('resumes the same provider, quality and layout', () => {
		expect(
			resumes(point, 'Light', { width: 1920, height: 1080, bandwidth: 8_000_000 }, layout)
		).toBe(true);
	});

	it('starts over on anything else', () => {
		const variant = point.variant;
		expect(resumes(point, 'Nebula', variant, layout)).toBe(false);
		expect(resumes(point, 'Light', { ...variant, bandwidth: 5_000_000 }, layout)).toBe(false);
		expect(resumes(point, 'Light', variant, { ...layout, video: [4, 4, 4, 4] })).toBe(false);
		expect(resumes(point, 'Light', variant, { ...layout, audio: undefined })).toBe(false);
		expect(resumes(point, 'Light', variant, { ...layout, init: false })).toBe(false);
		expect(resumes({ ...point, written: 7 }, 'Light', variant, layout)).toBe(false);
	});
});
