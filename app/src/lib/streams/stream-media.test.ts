/**
 * Tests of the title names a lookup takes: what a title's page gives, and names telescope would
 * refuse, which leave them out.
 * @module
 */

import { expect, it } from 'vitest';
import { titleNames } from './stream-media.ts';

it('takes the names, the year of the date and the countries', () => {
	expect(
		titleNames({
			name: 'Squid Game',
			originalName: '오징어 게임',
			date: '2021-09-17',
			countries: ['KR']
		})
	).toEqual({ name: 'Squid Game', originalName: '오징어 게임', year: 2021, countries: ['KR'] });
	expect(titleNames({ name: 'Untitled', countries: [] })).toEqual({
		name: 'Untitled',
		originalName: undefined,
		year: undefined,
		countries: []
	});
});

it('leaves the names out when telescope would refuse them', () => {
	expect(titleNames({ name: '   ', countries: [] })).toBeUndefined();
	expect(titleNames({ name: 'A'.repeat(501), countries: [] })).toBeUndefined();
	expect(titleNames({ name: 'Title', countries: ['usa'] })).toBeUndefined();
});
