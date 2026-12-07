/**
 * Tests of the logo choice.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { chooseLogo, imagesSchema } from './logo.ts';

function choose(...logos: Record<string, unknown>[]): ReturnType<typeof chooseLogo> {
	return chooseLogo(v.parse(imagesSchema, { logos }));
}

describe('chooseLogo', () => {
	it('prefers the first English logo, over a textless one listed earlier', () => {
		expect(
			choose(
				{ iso_639_1: null, file_path: '/textless.png' },
				{ iso_639_1: 'en', file_path: '/english.png' },
				{ iso_639_1: 'en', file_path: '/english-2.png' }
			)
		).toBe('/english.png');
	});

	it('falls back to a textless logo', () => {
		expect(
			choose(
				{ iso_639_1: 'ja', file_path: '/japanese.png' },
				{ iso_639_1: null, file_path: '/textless.svg' }
			)
		).toBe('/textless.svg');
	});

	it('skips logos with an invalid path, and has none without logos', () => {
		expect(choose({ iso_639_1: 'en', file_path: 'https://evil.example/a.png' })).toBeUndefined();
		expect(choose()).toBeUndefined();
		expect(chooseLogo(undefined)).toBeUndefined();
	});
});
