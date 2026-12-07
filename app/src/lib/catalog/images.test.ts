/**
 * Tests of TMDB's image paths, URLs and `srcset`.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { imagePathSchema, imageSourceSet, imageUrl } from './images.ts';

const path = v.parse(imagePathSchema, '/kqjL17yufvn9OVLyXYpvtyrFfak.jpg');

describe('imagePathSchema', () => {
	it.each(['/kqjL17yufvn9OVLyXYpvtyrFfak.jpg', '/rcPtxYkZ2mXmKdD0NKLzjsHxL3V.png', '/a_b-c.svg'])(
		'allows %s',
		(text) => {
			expect(v.is(imagePathSchema, text)).toBe(true);
		}
	);

	it.each([
		['no leading slash', 'kqjL17yufvn9OVLyXYpvtyrFfak.jpg'],
		['a parent directory', '/../secret.jpg'],
		['a second segment', '/a/b.jpg'],
		['a full URL', 'https://evil.example/a.jpg'],
		['a query', '/a.jpg?x=1'],
		['an encoded character', '/a%2F.jpg'],
		['another extension', '/a.html'],
		['no extension', '/abc'],
		['an empty string', '']
	])('refuses %s', (_reason, text) => {
		expect(v.is(imagePathSchema, text)).toBe(false);
	});
});

describe('imageUrl', () => {
	it('builds the URL on TMDB image origin', () => {
		expect(imageUrl(path, 'poster', 'w342')).toBe(
			'https://image.tmdb.org/t/p/w342/kqjL17yufvn9OVLyXYpvtyrFfak.jpg'
		);
		expect(imageUrl(path, 'profile', 'h632')).toBe(
			'https://image.tmdb.org/t/p/h632/kqjL17yufvn9OVLyXYpvtyrFfak.jpg'
		);
	});
});

describe('imageSourceSet', () => {
	it('lists every width of the kind, without heights or the original', () => {
		expect(imageSourceSet(path, 'profile')).toBe(
			'https://image.tmdb.org/t/p/w45/kqjL17yufvn9OVLyXYpvtyrFfak.jpg 45w, ' +
				'https://image.tmdb.org/t/p/w185/kqjL17yufvn9OVLyXYpvtyrFfak.jpg 185w'
		);
		expect(imageSourceSet(path, 'backdrop')).toBe(
			'https://image.tmdb.org/t/p/w300/kqjL17yufvn9OVLyXYpvtyrFfak.jpg 300w, ' +
				'https://image.tmdb.org/t/p/w780/kqjL17yufvn9OVLyXYpvtyrFfak.jpg 780w, ' +
				'https://image.tmdb.org/t/p/w1280/kqjL17yufvn9OVLyXYpvtyrFfak.jpg 1280w'
		);
	});
});
