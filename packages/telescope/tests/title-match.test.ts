/**
 * Tests of the rules that tell whether a title a provider lists by name is TMDB's: names, years,
 * runtimes and countries.
 * @module
 */
import { describe, expect, it } from 'vitest';
import type { TitleHints } from '../src/index.ts';
import {
	countriesAgree,
	countryCode,
	namesTitle,
	normalizedTitle,
	runtimesAgree,
	yearInName,
	yearOfTime,
	yearsAgree
} from '../src/title-match.ts';

const SQUID_GAME: TitleHints = {
	name: 'Squid Game',
	originalName: '오징어 게임',
	year: 2021,
	countries: ['KR']
};

describe('normalizedTitle', () => {
	it('gives two spellings of a name the same form', () => {
		expect(normalizedTitle('Love, Death & Robots')).toBe('love death and robots');
		expect(normalizedTitle('love death and robots')).toBe('love death and robots');
		expect(normalizedTitle('Amélie')).toBe('amelie');
		expect(normalizedTitle('Train (2024)')).toBe('train');
		expect(normalizedTitle("Frieren: Beyond Journey's End")).toBe('frieren beyond journey s end');
	});

	it('keeps scripts without case as they are', () => {
		expect(normalizedTitle('오징어 게임')).toBe('오징어 게임');
		expect(normalizedTitle('葬送のフリーレン')).toBe('葬送のフリーレン');
		// A voicing mark tells two words apart: ブ isn't フ.
		expect(normalizedTitle('ブリーチ')).not.toBe(normalizedTitle('フリーチ'));
	});
});

describe('namesTitle', () => {
	it('takes the name or the original name, and nothing close to them', () => {
		expect(namesTitle('Squid Game', SQUID_GAME)).toBe(true);
		expect(namesTitle('오징어 게임', SQUID_GAME)).toBe(true);
		expect(namesTitle('Squid Game: The Challenge', SQUID_GAME)).toBe(false);
		expect(namesTitle('Game', SQUID_GAME)).toBe(false);
		expect(namesTitle('!!', SQUID_GAME)).toBe(false);
	});
});

describe('years', () => {
	it('reads a year in brackets ending a name', () => {
		expect(yearInName('Hospital Playlist 2 (2021)')).toBe(2021);
		expect(yearInName('Train')).toBeUndefined();
		expect(yearInName('Reply 1988')).toBeUndefined();
	});

	it('reads a UTC year from milliseconds', () => {
		// 2021-09-17T10:00:00Z, Squid Game's season 1 on Castle.
		expect(yearOfTime(1631872800000)).toBe(2021);
		// 2020-12-31T23:30:00Z: still 2020 in UTC.
		expect(yearOfTime(1609457400000)).toBe(2020);
		expect(yearOfTime('1631872800000')).toBeUndefined();
		expect(yearOfTime(Number.NaN)).toBeUndefined();
	});

	it('lets a year differ by one, and agrees when either is unknown', () => {
		expect(yearsAgree(2022, SQUID_GAME)).toBe(true);
		expect(yearsAgree(2020, SQUID_GAME)).toBe(true);
		expect(yearsAgree(2023, SQUID_GAME)).toBe(false);
		expect(yearsAgree(undefined, SQUID_GAME)).toBe(true);
		expect(yearsAgree(1990, { ...SQUID_GAME, year: undefined })).toBe(true);
	});
});

describe('runtimesAgree', () => {
	it('allows 30 % of the runtime, at least five minutes', () => {
		// A 148-minute movie: 44.4 minutes either way.
		expect(runtimesAgree(148 * 60 + 44 * 60, 148 * 60)).toBe(true);
		expect(runtimesAgree(148 * 60 + 45 * 60, 148 * 60)).toBe(false);
		// A 10-minute episode: five minutes either way, not three.
		expect(runtimesAgree(15 * 60, 10 * 60)).toBe(true);
		expect(runtimesAgree(15 * 60 + 1, 10 * 60)).toBe(false);
	});

	it('agrees when either is unknown, TMDB’s 0 included', () => {
		expect(runtimesAgree(undefined, 3600)).toBe(true);
		expect(runtimesAgree(3600, undefined)).toBe(true);
		expect(runtimesAgree(60, 0)).toBe(true);
	});
});

describe('countries', () => {
	it('knows the English names the services use', () => {
		expect(countryCode('South Korea')).toBe('KR');
		expect(countryCode('united states')).toBe('US');
		expect(countryCode('Hong Kong')).toBe('HK');
		expect(countryCode('Atlantis')).toBeUndefined();
	});

	it('needs one country in common, when both sides name some', () => {
		expect(countriesAgree(['South Korea'], SQUID_GAME)).toBe(true);
		expect(countriesAgree(['Turkey', 'South Korea'], SQUID_GAME)).toBe(true);
		expect(countriesAgree(['Türkiye'], SQUID_GAME)).toBe(false);
		expect(countriesAgree([], SQUID_GAME)).toBe(true);
		expect(countriesAgree(['Atlantis'], SQUID_GAME)).toBe(true);
		expect(countriesAgree(['Türkiye'], { ...SQUID_GAME, countries: [] })).toBe(true);
	});
});
