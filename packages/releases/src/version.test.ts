/**
 * Tests of version numbers: what is one, their order, Android's version codes and the next
 * patch version.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	androidVersionCode,
	compareVersions,
	nextPatchVersion,
	nextReleaseVersion,
	parseVersion,
	type Version
} from './version.ts';

/** `text` as a version, failing the test when it isn't one. */
function version(text: string): Version {
	const parsed = parseVersion(text);
	if (parsed === undefined) throw new Error(`not a version: ${text}`);
	return parsed;
}

describe('parseVersion', () => {
	it.each(['0.0.0', '1.4.2', '999.999.999', '10.0.1'])('accepts %s', (text) => {
		expect(parseVersion(text)).toBe(text);
	});

	it.each([
		'1.4',
		'1.4.2.0',
		'01.4.2',
		'1.04.2',
		'1.4.02',
		'1.4.2-beta',
		'v1.4.2',
		'1000.0.0',
		' 1.4.2',
		''
	])('refuses %j', (text) => {
		expect(parseVersion(text)).toBeUndefined();
	});
});

describe('androidVersionCode', () => {
	it('places each part in its own three digits', () => {
		expect(androidVersionCode(version('0.0.0'))).toBe(0);
		expect(androidVersionCode(version('0.0.1'))).toBe(1);
		expect(androidVersionCode(version('1.4.2'))).toBe(1_004_002);
		expect(androidVersionCode(version('999.999.999'))).toBe(999_999_999);
	});
});

describe('compareVersions', () => {
	it('orders by major, then minor, then patch, as numbers', () => {
		expect(compareVersions(version('1.10.0'), version('1.9.999'))).toBeGreaterThan(0);
		expect(compareVersions(version('2.0.0'), version('1.999.999'))).toBeGreaterThan(0);
		expect(compareVersions(version('1.4.2'), version('1.4.10'))).toBeLessThan(0);
		expect(compareVersions(version('1.4.2'), version('1.4.2'))).toBe(0);
	});
});

describe('nextPatchVersion', () => {
	it('bumps the patch number', () => {
		expect(nextPatchVersion(version('1.4.2'))).toBe('1.4.3');
		expect(nextPatchVersion(version('1.4.9'))).toBe('1.4.10');
	});

	it('has none past the largest patch number', () => {
		expect(nextPatchVersion(version('1.4.999'))).toBeUndefined();
	});
});

describe('nextReleaseVersion', () => {
	it('is the day with the release digit 0, past every version of earlier days', () => {
		expect(nextReleaseVersion({ year: 2026, month: 12, day: 13 }, undefined)).toBe('26.12.130');
		expect(nextReleaseVersion({ year: 2026, month: 12, day: 13 }, version('26.12.14'))).toBe(
			'26.12.130'
		);
		expect(nextReleaseVersion({ year: 2026, month: 12, day: 14 }, version('26.12.139'))).toBe(
			'26.12.140'
		);
		// The year in the major part keeps January's versions greater than December's.
		expect(nextReleaseVersion({ year: 2027, month: 1, day: 5 }, version('26.12.319'))).toBe(
			'27.1.50'
		);
	});

	it('bumps the release digit through the day', () => {
		expect(nextReleaseVersion({ year: 2026, month: 12, day: 13 }, version('26.12.130'))).toBe(
			'26.12.131'
		);
	});

	it('has none past the last release digit of the day', () => {
		expect(
			nextReleaseVersion({ year: 2026, month: 12, day: 13 }, version('26.12.139'))
		).toBeUndefined();
	});
});
