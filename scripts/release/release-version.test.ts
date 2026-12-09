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
		expect(checkReleaseVersion('1.4.3', version('1.4.2'))).toEqual({ ok: true, value: '1.4.3' });
		expect(checkReleaseVersion('1.10.0', version('1.9.12'))).toEqual({ ok: true, value: '1.10.0' });
	});

	it('accepts any version but the development one before the first release', () => {
		expect(checkReleaseVersion('0.0.1', undefined)).toEqual({ ok: true, value: '0.0.1' });
		expect(checkReleaseVersion('0.0.0', undefined)).toEqual({
			ok: false,
			error: '0.0.0 is not greater than the development version, 0.0.0'
		});
	});

	it('refuses the published version, and an older one', () => {
		expect(checkReleaseVersion('1.4.2', version('1.4.2'))).toEqual({
			ok: false,
			error: '1.4.2 is not greater than the published version, 1.4.2'
		});
		expect(checkReleaseVersion('1.3.9', version('1.4.2')).ok).toBe(false);
	});

	it('refuses what is not a version', () => {
		expect(checkReleaseVersion('v1.4.3', version('1.4.2'))).toEqual({
			ok: false,
			error: '"v1.4.3" is not a version: major.minor.patch, each part from 0 to 999'
		});
	});
});
