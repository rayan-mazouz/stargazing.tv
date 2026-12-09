/**
 * Tests of the download page's address fragment: reading a code and a platform from it, and
 * writing a link's.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { downloadFragment, parseDownloadFragment } from './download-fragment.ts';

describe('parseDownloadFragment', () => {
	it('reads the code and the platform', () => {
		expect(parseDownloadFragment('#code=night-sky&platform=android')).toEqual({
			code: 'night-sky',
			platform: 'android'
		});
		expect(parseDownloadFragment('platform=macos')).toEqual({
			code: undefined,
			platform: 'macos'
		});
	});

	it('decodes a code as a form does', () => {
		expect(parseDownloadFragment('#code=night+sky%2042%26%C3%A9t%C3%A9').code).toBe(
			'night sky 42&été'
		);
	});

	it.each(['', '#', '#code=', '#code=%20%20', '#linux', '#platform=ios', '#platform=Android'])(
		'reads nothing it knows from %j',
		(hash) => {
			expect(parseDownloadFragment(hash)).toEqual({ code: undefined, platform: undefined });
		}
	);
});

describe('downloadFragment', () => {
	it('writes the code, and the platform when given', () => {
		expect(downloadFragment('night sky&42')).toBe('#code=night+sky%2642');
		expect(downloadFragment('stargazing', 'windows')).toBe('#code=stargazing&platform=windows');
	});

	it('reads back what it writes', () => {
		const code = 'Été #1 = 100%?';
		expect(parseDownloadFragment(downloadFragment(code, 'linux'))).toEqual({
			code,
			platform: 'linux'
		});
	});
});
