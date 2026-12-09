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
