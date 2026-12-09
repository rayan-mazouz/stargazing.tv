/**
 * Tests of the WebVTT reader.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isWebVtt, parseWebVtt } from './parse-webvtt.ts';

describe('parseWebVtt', () => {
	it('reads cues with and without identifiers, ignoring settings, notes and styles', () => {
		const file = [
			'WEBVTT - Some title',
			'X-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000',
			'',
			'NOTE a comment',
			'spanning lines',
			'',
			'STYLE',
			'::cue { font-weight: bold }',
			'',
			'intro',
			'00:01.000 --> 00:02.500 align:start line:10%',
			'<v Alex>Hello</v> <c.yellow>world</c>',
			'',
			'00:00:03.000 --> 00:00:04.000',
			'Fish &lt;3 chips',
			'&lrm;Done'
		].join('\n');
		expect(parseWebVtt(file)).toEqual([
			{ start: 1, end: 2.5, lines: ['Hello world'] },
			{ start: 3, end: 4, lines: ['Fish <3 chips', '\u200eDone'] }
		]);
	});

	it('refuses a file without the WebVTT header', () => {
		expect(isWebVtt('WEBVTTX')).toBe(false);
		expect(isWebVtt('\uFEFFWEBVTT\n')).toBe(true);
		expect(parseWebVtt('00:01.000 --> 00:02.000\nHello')).toEqual([]);
	});
});
