/**
 * Tests of masking the app path in the release scripts' failures.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { errorText, maskSecret } from './masked-errors.ts';

const APP_PATH = '0123456789abcdef0123456789abcdef';

describe('maskSecret', () => {
	it('masks every occurrence of the app path', () => {
		expect(
			maskSecret(
				`https://download.stargazing.tv/${APP_PATH}/release.json and ${APP_PATH}`,
				APP_PATH
			)
		).toBe('https://download.stargazing.tv/{app path}/release.json and {app path}');
	});

	it('leaves the text as it is without an app path', () => {
		expect(maskSecret('nothing to hide', undefined)).toBe('nothing to hide');
		expect(maskSecret('nothing to hide', '')).toBe('nothing to hide');
	});
});

describe('errorText', () => {
	it("gives an error's message and its causes'", () => {
		const error = new TypeError('fetch failed', {
			cause: new Error(`connect refused for /${APP_PATH}/latest.yml`)
		});
		expect(maskSecret(errorText(error), APP_PATH)).toBe(
			'TypeError: fetch failed\ncaused by Error: connect refused for /{app path}/latest.yml'
		);
	});

	it('gives a thrown value that is not an error', () => {
		expect(errorText('refused')).toBe('refused');
	});
});
