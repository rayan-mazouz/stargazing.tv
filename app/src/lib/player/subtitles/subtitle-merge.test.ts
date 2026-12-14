/**
 * Unit tests of merging and ordering the subtitle files of one language: the same-cues ones
 * become one, and the rest keep their rank order.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import type { SubtitleCue } from './subtitle-cues.ts';
import { mergeSubtitleFiles } from './subtitle-merge.ts';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';

function source(id: string): SubtitleSource {
	const file = {
		id,
		url: `https://subs.example.com/${id}.vtt`,
		language: 'en',
		format: 'vtt',
		hearingImpaired: false
	} as const;
	return id.startsWith('provider')
		? { ...file, origin: 'provider', headerSet: 'cinejoy' }
		: { ...file, origin: 'service' };
}

function cue(start: number, end: number, text: string): SubtitleCue {
	return { start, end, lines: [text] };
}

describe('mergeSubtitleFiles', () => {
	it('merges files whose cues are exactly the same into the first of them', () => {
		const cues = [cue(seconds(1), seconds(30), 'The same line.')];
		const merged = mergeSubtitleFiles([
			{ source: source('provider'), cues },
			{ source: source('service-a'), cues: [cue(seconds(1), seconds(30), 'The same line.')] },
			{ source: source('service-b'), cues: [cue(seconds(1), seconds(31), 'The same line.')] }
		]);
		expect(merged.map((file) => file.source.id)).toEqual(['provider', 'service-b']);
	});

	it('keeps the rank order of the files that differ', () => {
		const merged = mergeSubtitleFiles([
			{ source: source('provider'), cues: [cue(seconds(0), seconds(10), 'a')] },
			{ source: source('service-a'), cues: [cue(seconds(0), seconds(60), 'b')] },
			{ source: source('service-b'), cues: [cue(seconds(0), seconds(30), 'c')] }
		]);
		expect(merged.map((file) => file.source.id)).toEqual(['provider', 'service-a', 'service-b']);
	});
});
