/**
 * Tests of the signing folder's passwords file: what it accepts, what it refuses without quoting
 * a value, and the variables each platform's signing step gets.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseSigning, signingFiles, signingPasswords, signingVariables } from './signing.ts';

const FILE = {
	format: 'stargazing-signing',
	version: 0,
	android: {
		keystore: 'stargazing-release.keystore',
		keyAlias: 'stargazing',
		keystorePassword: 'store-secret',
		keyPassword: 'key-secret'
	},
	windows: { certificate: 'windows.p12', password: 'windows-secret' },
	macos: { certificate: 'macos.p12', password: 'macos-secret' }
};

/** The file, parsed, or the test fails. */
function parsed(): Exclude<ReturnType<typeof parseSigning>, { ok: false }>['value'] {
	const result = parseSigning(FILE);
	if (!result.ok) throw new Error(result.error);
	return result.value;
}

describe('parseSigning', () => {
	it('reads a valid file', () => {
		expect(parseSigning(FILE)).toEqual({ ok: true, value: FILE });
	});

	it.each([
		['another format', { ...FILE, format: 'other' }],
		['another version', { ...FILE, version: 1 }],
		['a missing password', { ...FILE, windows: { certificate: 'windows.p12' } }],
		['an empty password', { ...FILE, macos: { certificate: 'macos.p12', password: '' } }],
		['a path for a file', { ...FILE, windows: { certificate: '../windows.p12', password: 'x' } }],
		['an unknown field', { ...FILE, extra: true }]
	])('refuses %s, without quoting a value', (_case, value) => {
		const result = parseSigning(value);
		expect(result.ok).toBe(false);
		for (const secret of ['store-secret', 'key-secret', 'windows-secret', 'macos-secret']) {
			expect(JSON.stringify(result)).not.toContain(secret);
		}
	});
});

describe('signingVariables', () => {
	it("gives each platform's step its file, in the folder, and its passwords", () => {
		const signing = parsed();
		expect(signingVariables(signing, 'android', '/repo/signing')).toEqual({
			STARGAZING_ANDROID_KEYSTORE: '/repo/signing/stargazing-release.keystore',
			STARGAZING_ANDROID_KEYSTORE_PASSWORD: 'store-secret',
			STARGAZING_ANDROID_KEY_ALIAS: 'stargazing',
			STARGAZING_ANDROID_KEY_PASSWORD: 'key-secret'
		});
		expect(signingVariables(signing, 'windows', '/repo/signing')).toEqual({
			WIN_CSC_LINK: '/repo/signing/windows.p12',
			WIN_CSC_KEY_PASSWORD: 'windows-secret'
		});
	});

	it('names every password to mask, and every file', () => {
		const signing = parsed();
		expect(signingPasswords(signing, 'android')).toEqual(['store-secret', 'key-secret']);
		expect(signingPasswords(signing, 'windows')).toEqual(['windows-secret']);
		expect(signingPasswords(signing, 'macos')).toEqual(['macos-secret']);
		expect(signingFiles(signing)).toEqual({
			android: 'stargazing-release.keystore',
			windows: 'windows.p12',
			macos: 'macos.p12'
		});
	});
});
