/**
 * Tests of `parseWebVttCues`: cue timings with and without hours, skipped blocks, and the files
 * it refuses.
 * @module
 */
import { describe, expect, it } from 'vitest';
import { parseWebVttCues } from '../src/webvtt.ts';

describe('parseWebVttCues', () => {
	it('reads cues with or without hours and identifiers, and skips comments, styles and settings', () => {
		const text = [
			'﻿WEBVTT - a title',
			'Kind: chapters',
			'',
			'NOTE made by hand',
			'',
			'STYLE',
			'::cue { font-weight: bold }',
			'',
			'1',
			'00:00:00.000 --> 00:11:41.743',
			'Washed Ashore',
			'',
			'01:33.468 --> 01:36.471 align:start line:0',
			'ATTENDANT :',
			'second line',
			'',
			'100:00:00.000 --> 100:00:01.500',
			'late',
			''
		].join('\r\n');
		expect(parseWebVttCues(text)).toStrictEqual({
			ok: true,
			value: [
				{ start: 0, end: 701.743, text: 'Washed Ashore' },
				{ start: 93.468, end: 96.471, text: 'ATTENDANT :\nsecond line' },
				{ start: 360_000, end: 360_001.5, text: 'late' }
			]
		});
	});

	it('reads a file without cues', () => {
		expect(parseWebVttCues('WEBVTT\n')).toStrictEqual({ ok: true, value: [] });
	});

	it("refuses a file that isn't WebVTT, or a cue it can't time", () => {
		const kindOf = (text: string): string | undefined => {
			const cues = parseWebVttCues(text);
			return cues.ok ? undefined : cues.error.kind;
		};
		expect(kindOf('<html></html>')).toBe('invalidResponse');
		expect(kindOf('WEBVTTX\n\n00:00.000 --> 00:01.000\nx')).toBe('invalidResponse');
		expect(kindOf('WEBVTT\n\n00:00 --> 00:01.000\nx')).toBe('invalidResponse');
		expect(kindOf('WEBVTT\n\n00:61.000 --> 01:01.000\nx')).toBe('invalidResponse');
		expect(kindOf('WEBVTT\n\n00:02.000 --> 00:01.000\nx')).toBe('invalidResponse');
	});
});
