/**
 * Tests of the release manifest's validation: a valid manifest, other formats and versions, and
 * every field a build is refused for.
 * @module
 */

import { describe, expect, it } from 'vitest';
import releaseFixture from '../../../tests/fixtures/release.json';
import { parseReleaseManifest } from './release-manifest.ts';

/** The fixture with its build number `index` changed by `changes`. */
function withBuild(index: number, changes: Record<string, unknown>): unknown {
	return {
		...releaseFixture,
		builds: releaseFixture.builds.map((build, position) =>
			position === index ? { ...build, ...changes } : build
		)
	};
}

/** The error `value` is refused with, or `'accepted'`. */
function refusal(value: unknown): string {
	const result = parseReleaseManifest(value);
	return result.ok ? 'accepted' : result.error;
}

/** The index of the fixture's Windows installer (`universal`) and its x64 portable build. */
const WINDOWS_INSTALLER = 0;
const WINDOWS_PORTABLE_X64 = 2;
const ANDROID = 7;

describe('parseReleaseManifest', () => {
	it('accepts a valid manifest as it is', () => {
		expect(parseReleaseManifest(releaseFixture)).toEqual({ ok: true, value: releaseFixture });
	});

	it('refuses what is not a manifest', () => {
		expect(refusal('text')).toBe('the release manifest is not an object');
		expect(refusal({ ...releaseFixture, format: 'stargazing-backup' })).toBe(
			'the file is not a stargazing-release manifest'
		);
	});

	it('refuses another version, naming both', () => {
		expect(refusal({ ...releaseFixture, version: 1 })).toBe(
			'release manifest version 1 is not supported: this website reads version 0'
		);
	});

	it.each([
		['a version that is not major.minor.patch', { release: '1.4' }],
		['a version with a leading zero', { release: '1.04.0' }],
		['a version with a suffix', { release: '1.4.0-beta' }],
		['no build', { builds: [] }],
		['an unknown field', { channel: 'stable' }]
	])('refuses %s', (_case, changes) => {
		expect(refusal({ ...releaseFixture, ...changes })).toMatch(/^invalid release manifest:\n/);
	});

	it.each([
		['an unknown platform', { platform: 'ios' }],
		['an unknown architecture', { architecture: 'ia32' }],
		['a kind of another platform', { kind: 'deb' }],
		["an extension that doesn't match its kind", { file: 'stargazing-portable.msi' }],
		['an architecture its kind never comes in', { architecture: 'universal' }],
		['a file name with a path', { file: '../stargazing-portable.exe' }],
		['a file name with a space', { file: 'stargazing portable.exe' }],
		['a size of zero', { size: 0 }],
		['a size over 2 GiB', { size: 2 * 1024 ** 3 + 1 }],
		['a size that is not an integer', { size: 1.5 }],
		['an upper-case hash', { sha256: 'A'.repeat(64) }],
		['a short hash', { sha256: '1'.repeat(63) }],
		['an unknown field', { signature: 'none' }]
	])('refuses a build with %s', (_case, changes) => {
		expect(refusal(withBuild(WINDOWS_PORTABLE_X64, changes))).toMatch(
			/^invalid release manifest:\nbuilds\.2/
		);
	});

	it('refuses a Windows installer or an APK for one architecture only', () => {
		expect(refusal(withBuild(WINDOWS_INSTALLER, { architecture: 'x64' }))).toMatch(
			/^invalid release manifest:\nbuilds\.0/
		);
		expect(refusal(withBuild(ANDROID, { architecture: 'arm64' }))).toMatch(
			/^invalid release manifest:\nbuilds\.7/
		);
	});

	it('refuses two builds of the same platform, architecture and kind', () => {
		expect(
			refusal(withBuild(1, { architecture: 'x64', file: 'stargazing-other-portable.exe' }))
		).toBe(
			'invalid release manifest:\nbuilds: expected one build per platform, architecture and kind'
		);
	});

	it('refuses two builds with the same file', () => {
		expect(refusal(withBuild(1, { file: 'stargazing-1.4.0-windows-x64-portable.exe' }))).toBe(
			'invalid release manifest:\nbuilds: expected a different file for every build'
		);
	});
});
