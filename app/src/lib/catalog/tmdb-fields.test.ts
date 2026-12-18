/**
 * Tests of the shared field schemas: how gaps and odd values in TMDB's responses read, and how a
 * list drops an invalid item instead of failing.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	flagField,
	listOf,
	optionalCountField,
	optionalDateField,
	optionalImageField,
	optionalLanguageField,
	optionalTextField,
	pageOf
} from './tmdb-fields.ts';

const schema = v.object({
	text: optionalTextField,
	image: optionalImageField,
	date: optionalDateField,
	count: optionalCountField,
	language: optionalLanguageField,
	flag: flagField
});

describe('optional fields', () => {
	it('read missing keys as absent', () => {
		expect(v.parse(schema, {})).toEqual({ flag: false });
	});

	it('read null, empty and invalid values as absent', () => {
		expect(
			v.parse(schema, {
				text: '  ',
				image: '/../x.jpg',
				date: '',
				count: -1,
				language: 'xx',
				flag: 'yes'
			})
		).toEqual({
			text: undefined,
			image: undefined,
			date: undefined,
			count: undefined,
			language: undefined,
			flag: false
		});
		expect(
			v.parse(schema, { text: null, image: null, date: null, count: null, language: 'eng' })
		).toEqual({
			text: undefined,
			image: undefined,
			date: undefined,
			count: undefined,
			language: undefined,
			flag: false
		});
	});

	it('keep valid values, text trimmed', () => {
		expect(
			v.parse(schema, {
				text: ' A tale ',
				image: '/a.jpg',
				date: '2001-07-20',
				count: 8.5,
				language: 'ko',
				flag: true
			})
		).toEqual({
			text: 'A tale',
			image: '/a.jpg',
			date: '2001-07-20',
			count: 8.5,
			language: 'ko',
			flag: true
		});
	});
});

describe('listOf', () => {
	const numbers = listOf(v.number());

	it('drops the items its schema refuses', () => {
		expect(v.parse(numbers, [1, 'two', 3, null])).toEqual([1, 3]);
	});

	it('reads a missing or non-array list as empty', () => {
		expect(v.parse(v.object({ list: numbers }), {})).toEqual({ list: [] });
		expect(v.parse(numbers, { not: 'a list' })).toEqual([]);
	});
});

describe('pageOf', () => {
	const page = pageOf(v.number());

	it('reads the page, the number of pages and the valid results', () => {
		expect(v.parse(page, { page: 2, total_pages: 7, results: [1, 'x'] })).toEqual({
			page: 2,
			total_pages: 7,
			results: [1]
		});
	});

	it('refuses a page without its numbers', () => {
		expect(v.is(page, { results: [] })).toBe(false);
	});
});
