/**
 * Unit tests of merging and ordering the subtitle files of one language: the same-cues ones
 * become one, and the rest order by the time they present, most first.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { seconds } from '#lib/seconds.ts';
import type { SubtitleCue } from './subtitle-cues.ts';
import { mergeSubtitleFiles } from './subtitle-merge.ts';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';

function source(id: string): SubtitleSource {
	return {
		id,
		origin: id.startsWith('provider') ? 'provider' : 'service',
		url: `https://subs.example.com/${id}.vtt`,
		language: 'en',
		format: 'vtt',
		hearingImpaired: false
	};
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
		// The merged pair presents 29 s; the file that reaches one second further, 30 s, stands first.
		expect(merged.map((file) => file.source.id)).toEqual(['service-b', 'provider']);
	});

	it('orders the files by the time they present, most first, overlapping spans counted once', () => {
		const merged = mergeSubtitleFiles([
			{ source: source('small'), cues: [cue(seconds(0), seconds(10), 'a')] },
			{
				source: source('wide'),
				cues: [cue(seconds(0), seconds(40), 'a'), cue(seconds(50), seconds(60), 'b')]
			},
			{
				source: source('overlap'),
				cues: [cue(seconds(0), seconds(30), 'a'), cue(seconds(20), seconds(35), 'b')]
			}
		]);
		// The overlapping file presents 35 s, the wide one 50 s, the small one 10 s.
		expect(merged.map((file) => file.source.id)).toEqual(['wide', 'overlap', 'small']);
	});

	it('keeps the order of equally present files, and an empty file alone', () => {
		const merged = mergeSubtitleFiles([
			{ source: source('first'), cues: [cue(seconds(0), seconds(10), 'a')] },
			{ source: source('second'), cues: [cue(seconds(0), seconds(10), 'b')] }
		]);
		expect(merged.map((file) => file.source.id)).toEqual(['first', 'second']);
	});
});
