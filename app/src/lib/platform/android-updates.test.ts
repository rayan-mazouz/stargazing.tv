/**
 * Tests of the Android updater's answers reaching the app: valid ones passed on, anything else
 * treated as no updates, progress validated, listeners removed.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { AndroidShellPlugin } from './android-plugin.ts';
import { androidUpdateShell } from './android-updates.ts';

/** A fake plugin answering each update method with what `answers` holds. */
function fakePlugin(answers: {
	check?: unknown;
	download?: unknown;
	install?: unknown;
	progress?: unknown;
}): {
	readonly plugin: AndroidShellPlugin;
	readonly listening: () => number;
	readonly emit: (event: string, data: unknown) => void;
} {
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	const emit = (event: string, data: unknown): void => {
		for (const listener of listeners.get(event) ?? []) listener(data);
	};
	const plugin: AndroidShellPlugin = {
		clearTrailerData: () => Promise.resolve(),
		openDownload: () => Promise.resolve(),
		writeDownload: () => Promise.resolve(),
		finishDownload: () => Promise.resolve(),
		discardDownload: () => Promise.resolve(),
		describeBackupFolder: () => Promise.resolve(),
		pickBackupFolder: () => Promise.resolve(),
		requestBackupFolderAccess: () => Promise.resolve(),
		listBackups: () => Promise.resolve(),
		writeBackup: () => Promise.resolve(),
		readBackup: () => Promise.resolve(),
		deleteBackup: () => Promise.resolve(),
		checkForUpdate: () => Promise.resolve(answers.check),
		downloadUpdate: () => {
			emit('updateProgress', answers.progress);
			return Promise.resolve(answers.download);
		},
		installUpdate: () =>
			answers.install instanceof Error
				? Promise.reject(answers.install)
				: Promise.resolve(answers.install),
		addListener: (event, listener) => {
			const set = listeners.get(event) ?? new Set();
			set.add(listener);
			listeners.set(event, set);
			return Promise.resolve({
				remove: () => {
					set.delete(listener);
					return Promise.resolve();
				}
			});
		}
	};
	return {
		plugin,
		emit,
		listening: () => [...listeners.values()].reduce((count, set) => count + set.size, 0)
	};
}

describe('androidUpdateShell', () => {
	it('passes on valid answers and progress, then stops listening to progress', async () => {
		const fake = fakePlugin({
			check: { kind: 'available', release: '1.4.2' },
			download: { kind: 'downloaded' },
			install: { kind: 'installing' },
			progress: { fraction: 0.75 }
		});
		const shell = androidUpdateShell(fake.plugin);
		expect(await shell.check()).toEqual({ kind: 'available', release: '1.4.2' });
		const progress: number[] = [];
		expect(await shell.download((fraction) => progress.push(fraction))).toEqual({
			kind: 'downloaded'
		});
		expect(progress).toEqual([0.75]);
		await Promise.resolve();
		expect(fake.listening()).toBe(0);
		expect(await shell.install()).toEqual({ kind: 'installing' });
	});

	it.each([
		['nothing', undefined],
		['a release that is not a version', { kind: 'available', release: '1.4' }],
		['an unknown kind', { kind: 'later' }],
		['an unknown error', { kind: 'failed', error: 'disk' }]
	])('treats %s as no updates', async (_case, check) => {
		expect(await androidUpdateShell(fakePlugin({ check }).plugin).check()).toEqual({
			kind: 'failed',
			error: 'unavailable'
		});
	});

	it('passes on failures, and never rejects', async () => {
		const failing = fakePlugin({
			download: { kind: 'failed', error: 'download' },
			install: new Error('plugin gone')
		});
		const shell = androidUpdateShell(failing.plugin);
		expect(await shell.download(() => undefined)).toEqual({ kind: 'failed', error: 'download' });
		expect(await shell.install()).toEqual({ kind: 'failed', error: 'unavailable' });
	});

	it('reports installations Android failed later or waits to confirm, until stopped', async () => {
		const fake = fakePlugin({});
		const events: string[] = [];
		const stop = androidUpdateShell(fake.plugin).listenToInstallation({
			failed: () => {
				events.push('failed');
			},
			waitingForConfirmation: () => {
				events.push('waiting');
			}
		});
		await Promise.resolve();
		fake.emit('updateConfirmationWaiting', {});
		fake.emit('updateInstallFailed', {});
		stop();
		await Promise.resolve();
		await Promise.resolve();
		fake.emit('updateConfirmationWaiting', {});
		fake.emit('updateInstallFailed', {});
		expect(events).toEqual(['waiting', 'failed']);
	});
});
