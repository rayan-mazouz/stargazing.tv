/**
 * Tests of the desktop app's updates: the feed's validation (a file outside the download origin,
 * a version not newer, a malformed feed), the steps' outcomes against a fake electron-updater, and
 * the download origin kept equal to the app's production configuration.
 * @module
 */

import { readFileSync } from 'node:fs';
import { parseVersion, type Version } from '@stargazing/releases/version';
import { describe, expect, it } from 'vitest';
import { DOWNLOAD_ORIGIN, updateFeedBase } from './download-origin.ts';
import { masked } from './updater-engine.ts';
import {
	DesktopUpdates,
	isReleaseFile,
	judgeFeed,
	type FeedInfo,
	type UpdaterEngine
} from './updates.ts';

const BASE = 'https://download.stargazing.tv/0123456789abcdef0123456789abcdef';

function version(text: string): Version {
	const parsed = parseVersion(text);
	if (parsed === undefined) throw new Error(`not a version: ${text}`);
	return parsed;
}

const FEED: FeedInfo = {
	version: '1.4.2',
	files: [{ url: '1.4.2/stargazing-1.4.2-windows-setup.exe' }]
};

describe('isReleaseFile', () => {
	it("accepts a file of the release's folder, relative or absolute", () => {
		expect(isReleaseFile('1.4.2/stargazing-1.4.2.zip', BASE, version('1.4.2'))).toBe(true);
		expect(isReleaseFile(`${BASE}/1.4.2/stargazing-1.4.2.zip`, BASE, version('1.4.2'))).toBe(true);
	});

	it.each([
		['another origin', 'https://example.com/1.4.2/stargazing.zip'],
		['outside the app path', 'https://download.stargazing.tv/1.4.2/stargazing.zip'],
		[
			'another app path',
			'https://download.stargazing.tv/fedcba9876543210fedcba9876543210/1.4.2/x.zip'
		],
		['a path leaving the app path', '../1.4.2/stargazing.zip'],
		['an absolute path', '/1.4.2/stargazing.zip'],
		['plain HTTP', 'http://download.stargazing.tv/1.4.2/stargazing.zip'],
		['a look-alike host', 'https://download.stargazing.tv.example.com/1.4.2/stargazing.zip'],
		['a protocol-relative URL', '//example.com/1.4.2/stargazing.zip'],
		["another release's folder", '1.4.1/stargazing.zip'],
		['the root', 'stargazing.zip'],
		['a subfolder', '1.4.2/old/stargazing.zip'],
		['a path leaving the folder', '1.4.2/../1.4.1/stargazing.zip'],
		['a query', '1.4.2/stargazing.zip?x=1'],
		['a fragment', '1.4.2/stargazing.zip#x'],
		['another scheme', 'file:///1.4.2/stargazing.zip']
	])('refuses %s', (_case, url) => {
		expect(isReleaseFile(url, BASE, version('1.4.2'))).toBe(false);
	});
});

describe('judgeFeed', () => {
	it('finds a newer release', () => {
		expect(judgeFeed(FEED, version('1.4.1'), BASE)).toEqual({
			kind: 'available',
			release: '1.4.2'
		});
	});

	it('finds nothing newer in the same or an older release', () => {
		expect(judgeFeed(FEED, version('1.4.2'), BASE)).toEqual({ kind: 'upToDate' });
		expect(judgeFeed(FEED, version('1.10.0'), BASE)).toEqual({ kind: 'upToDate' });
	});

	it('refuses a feed whose version is not one, or that lists no file', () => {
		expect(judgeFeed({ ...FEED, version: '1.4.2-beta' }, version('1.4.1'), BASE).kind).toBe(
			'invalid'
		);
		expect(judgeFeed({ ...FEED, files: [] }, version('1.4.1'), BASE).kind).toBe('invalid');
	});

	it('refuses the whole feed when one of its files is outside the download origin', () => {
		const files = [...FEED.files, { url: 'https://example.com/1.4.2/stargazing.zip' }];
		expect(judgeFeed({ ...FEED, files }, version('1.4.1'), BASE)).toEqual({
			kind: 'invalid',
			reason: 'it names a file outside the folder of 1.4.2'
		});
	});
});

/** A fake electron-updater: `feed` is what checks read, `fail` makes the next step reject. */
interface FakeEngine {
	readonly engine: UpdaterEngine;
	readonly calls: string[];
	fail: Error | undefined;
}

function fakeEngine(feed: FeedInfo | undefined): FakeEngine {
	const calls: string[] = [];
	const progressListeners = new Set<(percent: number) => void>();
	const fake: FakeEngine = {
		calls,
		fail: undefined,
		engine: {
			check: () => {
				calls.push('check');
				return fake.fail === undefined ? Promise.resolve(feed) : Promise.reject(fake.fail);
			},
			download: () => {
				calls.push('download');
				for (const listener of progressListeners) listener(50);
				return fake.fail === undefined ? Promise.resolve() : Promise.reject(fake.fail);
			},
			quitAndInstall: () => {
				calls.push('quitAndInstall');
			},
			onProgress: (listener: (percent: number) => void) => {
				progressListeners.add(listener);
				return () => progressListeners.delete(listener);
			}
		}
	};
	return fake;
}

describe('DesktopUpdates', () => {
	it('checks, downloads with progress, then restarts into the release', async () => {
		const fake = fakeEngine(FEED);
		const updates = new DesktopUpdates(fake.engine, '1.4.1', BASE);
		expect(await updates.check()).toEqual({ kind: 'available', release: '1.4.2' });
		const progress: number[] = [];
		expect(await updates.download((fraction) => progress.push(fraction))).toEqual({
			kind: 'downloaded'
		});
		expect(progress).toEqual([0.5]);
		updates.install();
		expect(fake.calls).toEqual(['check', 'download', 'quitAndInstall']);
	});

	it('downloads nothing the last check refused, and installs nothing not downloaded', async () => {
		const fake = fakeEngine({ ...FEED, files: [{ url: 'https://example.com/x.exe' }] });
		const updates = new DesktopUpdates(fake.engine, '1.4.1', BASE);
		expect(await updates.check()).toEqual({ kind: 'failed', error: 'invalidFeed' });
		expect(await updates.download(() => undefined)).toEqual({
			kind: 'failed',
			error: 'invalidFeed'
		});
		updates.install();
		expect(fake.calls).toEqual(['check']);
	});

	it('reports a feed that cannot be read, a malformed one, and a failed download', async () => {
		const fake = fakeEngine(FEED);
		const updates = new DesktopUpdates(fake.engine, '1.4.1', BASE);
		fake.fail = new Error('net::ERR_INTERNET_DISCONNECTED');
		expect(await updates.check()).toEqual({ kind: 'failed', error: 'network' });
		fake.fail = Object.assign(new Error('Cannot parse update info'), {
			code: 'ERR_UPDATER_INVALID_UPDATE_INFO'
		});
		expect(await updates.check()).toEqual({ kind: 'failed', error: 'invalidFeed' });
		fake.fail = undefined;
		await updates.check();
		fake.fail = new Error('sha512 checksum mismatch');
		expect(await updates.download(() => undefined)).toEqual({ kind: 'failed', error: 'download' });
	});

	it.each([
		[
			'an invalid feed',
			Object.assign(new Error(`Cannot parse update info from ${BASE}/latest.yml`), {
				code: 'ERR_UPDATER_INVALID_UPDATE_INFO'
			}),
			'invalidFeed'
		],
		[
			'a network failure',
			new Error(`net::ERR_INTERNET_DISCONNECTED (${BASE}/latest.yml)`),
			'network'
		]
	] as const)(
		'reports %s as such once the engine has masked the app path',
		async (_case, error, kind) => {
			const failure = masked(Promise.reject(error), BASE);
			await expect(failure).rejects.toThrow('{app path}');
			await expect(failure).rejects.not.toThrow('0123456789abcdef0123456789abcdef');
			const engine: UpdaterEngine = { ...fakeEngine(FEED).engine, check: () => failure };
			expect(await new DesktopUpdates(engine, '1.4.1', BASE).check()).toEqual({
				kind: 'failed',
				error: kind
			});
		}
	);

	it('has no updates in a development build', async () => {
		expect(await new DesktopUpdates(undefined, '0.0.0', BASE).check()).toEqual({
			kind: 'failed',
			error: 'unavailable'
		});
		expect(await new DesktopUpdates(fakeEngine(undefined).engine, '1.4.1', BASE).check()).toEqual({
			kind: 'failed',
			error: 'unavailable'
		});
	});
});

describe('DOWNLOAD_ORIGIN', () => {
	it("is the app's download origin in production", () => {
		const configuration = readFileSync(
			new URL('../../../app/.env.production', import.meta.url),
			'utf8'
		);
		expect(configuration).toMatch(new RegExp(`^PUBLIC_DOWNLOAD_ORIGIN=${DOWNLOAD_ORIGIN}$`, 'm'));
	});
});

describe('updateFeedBase', () => {
	it("is the app path's folder the release's build wrote", () => {
		expect(updateFeedBase('{"appPath":"0123456789abcdef0123456789abcdef"}')).toBe(BASE);
	});

	it.each([
		['no file', undefined],
		['text that is not JSON', 'app path'],
		['an app path that is too short', '{"appPath":"abc"}'],
		['an app path with a slash', '{"appPath":"0123456789abcdef0123456789abcdef/x"}'],
		['another field', '{"appPath":"0123456789abcdef0123456789abcdef","origin":"https://x.y"}']
	])('gives no updates for %s', (_case, configuration) => {
		expect(updateFeedBase(configuration)).toBeUndefined();
	});
});
