/**
 * Tests of the release recipe's version rule.
 * @module
 */

import { parseVersion, type Version } from '@stargazing/releases/version';
import { describe, expect, it } from 'vitest';
import { checkReleaseVersion } from './release-version.ts';

function version(text: string): Version {
	const parsed = parseVersion(text);
	if (parsed === undefined) throw new Error(`not a version: ${text}`);
	return parsed;
}

describe('checkReleaseVersion', () => {
	it('accepts a version greater than the published one', () => {
		expect(checkReleaseVersion('26.12.130', version('26.12.14'))).toEqual({
			ok: true,
			value: '26.12.130'
		});
		expect(checkReleaseVersion('27.1.50', version('26.12.319'))).toEqual({
			ok: true,
			value: '27.1.50'
		});
	});

	it('accepts any version but the development one before the first release', () => {
		expect(checkReleaseVersion('26.12.130', undefined)).toEqual({
			ok: true,
			value: '26.12.130'
		});
		expect(checkReleaseVersion('0.0.0', undefined)).toEqual({
			ok: false,
			error: '0.0.0 is not greater than the development version, 0.0.0'
		});
	});

	it('refuses the published version, and an older one', () => {
		expect(checkReleaseVersion('26.12.14', version('26.12.130'))).toEqual({
			ok: false,
			error: '26.12.14 is not greater than the published version, 26.12.130'
		});
		expect(checkReleaseVersion('26.11.190', version('26.12.130')).ok).toBe(false);
	});

	it('refuses what is not a version', () => {
		expect(checkReleaseVersion('v26.12.130', version('26.12.14'))).toEqual({
			ok: false,
			error: '"v26.12.130" is not a version: major.minor.patch, each part from 0 to 999'
		});
	});

	it('refuses a version that does not read as its date', () => {
		expect(checkReleaseVersion('26.13.140', undefined).ok).toBe(false);
		expect(checkReleaseVersion('26.12.999', undefined).ok).toBe(false);
		expect(checkReleaseVersion('26.12.9', undefined).ok).toBe(false);
	});
});
