/**
 * Tests of the development mode's dev server origin.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { developmentServerOrigin } from './development.ts';

/** The environment with the dev server variable set to `value`. */
const withServer = (value: string): Record<string, string> => ({
	STARGAZING_DEVELOPMENT_SERVER: value
});

describe('developmentServerOrigin', () => {
	it('is the loopback dev server of an unpackaged run', () => {
		expect(developmentServerOrigin(false, withServer('http://localhost:5173'))).toBe(
			'http://localhost:5173'
		);
		expect(developmentServerOrigin(false, withServer('http://127.0.0.1:5173'))).toBe(
			'http://127.0.0.1:5173'
		);
	});

	it('is ignored by a packaged app', () => {
		expect(developmentServerOrigin(true, withServer('http://localhost:5173'))).toBeUndefined();
	});

	it.each([
		'https://example.com',
		'http://example.com:5173',
		'http://localhost:5173/',
		'file:///tmp',
		'nonsense'
	])('refuses %s', (value) => {
		expect(developmentServerOrigin(false, withServer(value))).toBeUndefined();
	});

	it('is absent without the variable', () => {
		expect(developmentServerOrigin(false, {})).toBeUndefined();
	});
});
