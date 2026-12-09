/**
 * Tests of the SRT reader, on well-formed and on messy real-world files.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseSrt } from './parse-srt.ts';

describe('parseSrt', () => {
	it('reads numbered cues with their timing and lines', () => {
		const file = [
			'1',
			'00:00:01,500 --> 00:00:03,000',
			'Hello there.',
			'',
			'2',
			'01:02:03,004 --> 01:02:05,100',
			'Two',
			'lines',
			''
		].join('\r\n');
		expect(parseSrt(file)).toEqual([
			{ start: 1.5, end: 3, lines: ['Hello there.'] },
			{ start: 3723.004, end: 3725.1, lines: ['Two', 'lines'] }
		]);
	});

	it('strips markup and overrides, and decodes entities, keeping text only', () => {
		const file = [
			'1',
			'00:00:01,000 --> 00:00:02,000',
			'{\\an8}<i>Up</i> <font face="serif">top</font> &amp; <script>x</script>',
			'<b></b>'
		].join('\n');
		expect(parseSrt(file)).toEqual([{ start: 1, end: 2, lines: ['Up top & x'] }]);
	});

	it('accepts missing numbers, dots, a byte order mark and extra blank lines, in any order', () => {
		const file = [
			'\uFEFF',
			'00:00:05.000 --> 00:00:06.000',
			'Second',
			'',
			'',
			'00:00:01.000 --> 00:00:02.000',
			'First'
		].join('\n');
		expect(parseSrt(file).map((cue) => cue.lines[0])).toEqual(['First', 'Second']);
	});

	it('skips blocks that aren’t cues, and cues that show nothing or for no time', () => {
		const file = [
			'Some header text',
			'',
			'1',
			'00:00:03,000 --> 00:00:02,000',
			'Backwards',
			'',
			'2',
			'00:00:04,000 --> 00:00:05,000',
			'<i></i>',
			'',
			'3',
			'00:00:61,000 --> 00:00:62,000',
			'Bad seconds',
			'',
			'4',
			'00:00:07,000 --> 00:00:08,000',
			'Kept'
		].join('\n');
		expect(parseSrt(file)).toEqual([{ start: 7, end: 8, lines: ['Kept'] }]);
	});

	it('finds no cue in a file that isn’t SRT', () => {
		expect(parseSrt('<html><body>Not found</body></html>')).toEqual([]);
		expect(parseSrt('')).toEqual([]);
	});
});
