/**
 * Tests of the kept places: found by id, bounded, and refused under other content filters.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT_FILTERS } from '#lib/catalog/content-rules.ts';
import { KeptPlaces, MAXIMUM_KEPT_PLACES } from './kept-places.ts';

describe('KeptPlaces', () => {
	it('gives back a place by its id', () => {
		const places = new KeptPlaces<string>();
		const first = places.keep('first', DEFAULT_CONTENT_FILTERS);
		const second = places.keep('second', DEFAULT_CONTENT_FILTERS);
		expect(places.find(first, DEFAULT_CONTENT_FILTERS)).toBe('first');
		expect(places.find(second, DEFAULT_CONTENT_FILTERS)).toBe('second');
		expect(places.find('unknown', DEFAULT_CONTENT_FILTERS)).toBeUndefined();
	});

	it('finds a place as often as asked', () => {
		const places = new KeptPlaces<string>();
		const id = places.keep('place', DEFAULT_CONTENT_FILTERS);
		expect(places.find(id, DEFAULT_CONTENT_FILTERS)).toBe('place');
		expect(places.find(id, DEFAULT_CONTENT_FILTERS)).toBe('place');
	});

	it('drops the oldest places beyond its maximum', () => {
		expect(MAXIMUM_KEPT_PLACES).toBe(20);
		const places = new KeptPlaces<number>();
		const ids = Array.from({ length: 21 }, (_, index) =>
			places.keep(index, DEFAULT_CONTENT_FILTERS)
		);
		expect(places.find(ids[0] ?? '', DEFAULT_CONTENT_FILTERS)).toBeUndefined();
		expect(places.find(ids[1] ?? '', DEFAULT_CONTENT_FILTERS)).toBe(1);
		expect(places.find(ids[20] ?? '', DEFAULT_CONTENT_FILTERS)).toBe(20);
	});

	it('gives nothing back once the content filters changed', () => {
		const places = new KeptPlaces<string>();
		const shown = { ...DEFAULT_CONTENT_FILTERS, showAdult: true };
		const id = places.keep('place', shown);
		expect(places.find(id, DEFAULT_CONTENT_FILTERS)).toBeUndefined();
		expect(places.find(id, shown)).toBe('place');
	});
});
