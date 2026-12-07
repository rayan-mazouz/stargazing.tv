/**
 * Tests of the trailer choice and the YouTube id check.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { chooseTrailer, videosSchema } from './trailer.ts';

function video(change: Record<string, unknown>): Record<string, unknown> {
	return {
		iso_639_1: 'en',
		name: 'Trailer',
		key: 'dQw4w9WgXcQ',
		site: 'YouTube',
		type: 'Trailer',
		official: true,
		...change
	};
}

function choose(...videos: Record<string, unknown>[]): ReturnType<typeof chooseTrailer> {
	return chooseTrailer(v.parse(videosSchema, { results: videos }));
}

describe('chooseTrailer', () => {
	it('takes the first official English YouTube trailer', () => {
		expect(
			choose(
				video({ type: 'Teaser', key: 'aaaaaaaaaaa' }),
				video({ official: false, key: 'bbbbbbbbbbb', name: 'Fan trailer' }),
				video({ key: 'ccccccccccc', name: 'Official Trailer' }),
				video({ key: 'ddddddddddd', name: 'Official Trailer 2' })
			)
		).toEqual({ youTubeId: 'ccccccccccc', name: 'Official Trailer' });
	});

	it('takes an unofficial trailer when no official one qualifies', () => {
		expect(choose(video({ official: false, key: 'bbbbbbbbbbb', name: undefined }))).toEqual({
			youTubeId: 'bbbbbbbbbbb',
			name: undefined
		});
	});

	it.each([
		['on another site', { site: 'Vimeo' }],
		['in another language', { iso_639_1: 'fr' }],
		['without a language', { iso_639_1: null }],
		['of another type', { type: 'Featurette' }],
		['with an id YouTube never makes', { key: 'not/an/id' }],
		['with a short id', { key: 'abc' }],
		['with an id carrying a query', { key: 'dQw4w9WgXcQ?autoplay=1' }]
	])('skips a video %s', (_case, change) => {
		expect(choose(video(change))).toBeUndefined();
	});

	it('has no trailer without videos', () => {
		expect(chooseTrailer(undefined)).toBeUndefined();
		expect(choose()).toBeUndefined();
	});
});
