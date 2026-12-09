/**
 * Tests of the app's update steps against a fake shell: automatic and announced updates, on
 * desktop (installed on restart) and Android (installed once downloaded and nothing would be interrupted, the
 * confirmation Android makes wait), failures, and builds without updates.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	InstallationListeners,
	UpdateCheckResult,
	UpdateDownloadResult,
	UpdateInstallResult,
	UpdateShell
} from './update-shell.ts';
import { INSTALL_RETRY_MS, UpdateState } from './update-state.svelte.ts';

interface FakeShell {
	readonly shell: UpdateShell;
	readonly calls: string[];
	check: UpdateCheckResult;
	download: UpdateDownloadResult;
	install: UpdateInstallResult;
	failInstallLater: () => void;
	waitForConfirmation: () => void;
}

function fakeShell(installs: UpdateShell['installs']): FakeShell {
	const calls: string[] = [];
	const installationListeners = new Set<InstallationListeners>();
	const fake: FakeShell = {
		calls,
		check: { kind: 'available', release: '1.4.2' },
		download: { kind: 'downloaded' },
		install: { kind: 'installing' },
		failInstallLater: () => {
			for (const listeners of installationListeners) listeners.failed();
		},
		waitForConfirmation: () => {
			for (const listeners of installationListeners) listeners.waitingForConfirmation();
		},
		shell: {
			installs,
			check: () => {
				calls.push('check');
				return Promise.resolve(fake.check);
			},
			download: (onProgress) => {
				calls.push('download');
				onProgress(0.5);
				return Promise.resolve(fake.download);
			},
			install: () => {
				calls.push('install');
				return Promise.resolve(fake.install);
			},
			listenToInstallation: (listeners) => {
				installationListeners.add(listeners);
				return () => installationListeners.delete(listeners);
			}
		}
	};
	return fake;
}

/**
 * An update state on `shell`, started, with the setting `automatic`; installing interrupts
 * nothing unless `mayInstall` says otherwise.
 */
async function started(
	shell: UpdateShell | undefined,
	automatic: boolean,
	mayInstall: () => boolean = () => true
): Promise<{ readonly updates: UpdateState; readonly stop: () => void }> {
	const updates = new UpdateState(
		() => Promise.resolve(shell),
		() => automatic
	);
	const stop = updates.attach(mayInstall)();
	await vi.advanceTimersByTimeAsync(0);
	return { updates, stop };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('UpdateState', () => {
	it('downloads a newer release at start, then waits for a restart (desktop)', async () => {
		const fake = fakeShell('onRestart');
		const { updates, stop } = await started(fake.shell, true);
		expect(updates.status).toEqual({ kind: 'ready', release: '1.4.2' });
		expect(fake.calls).toEqual(['check', 'download']);
		await updates.restart();
		expect(fake.calls).toEqual(['check', 'download', 'install']);
		stop();
	});

	it('installs a downloaded release at once (Android)', async () => {
		const fake = fakeShell('whenDownloaded');
		const { updates, stop } = await started(fake.shell, true);
		expect(updates.status).toEqual({ kind: 'installing', release: '1.4.2' });
		fake.failInstallLater();
		expect(updates.status).toEqual({ kind: 'failed', error: 'install', release: '1.4.2' });
		await updates.update();
		expect(fake.calls).toEqual(['check', 'download', 'install', 'download', 'install']);
		stop();
	});

	it('waits to install until nothing would be interrupted, looking again every few seconds (Android)', async () => {
		const fake = fakeShell('whenDownloaded');
		let playing = true;
		const { updates, stop } = await started(fake.shell, true, () => !playing);
		expect(updates.status).toEqual({ kind: 'waiting', release: '1.4.2' });
		await vi.advanceTimersByTimeAsync(INSTALL_RETRY_MS);
		expect(fake.calls).toEqual(['check', 'download']);
		playing = false;
		await vi.advanceTimersByTimeAsync(INSTALL_RETRY_MS);
		expect(updates.status).toEqual({ kind: 'installing', release: '1.4.2' });
		await vi.advanceTimersByTimeAsync(INSTALL_RETRY_MS * 4);
		expect(fake.calls).toEqual(['check', 'download', 'install']);
		stop();
	});

	it('stops waiting to install once detached', async () => {
		const fake = fakeShell('whenDownloaded');
		let playing = true;
		const { updates, stop } = await started(fake.shell, true, () => !playing);
		stop();
		playing = false;
		await vi.advanceTimersByTimeAsync(INSTALL_RETRY_MS * 2);
		expect(updates.status).toEqual({ kind: 'waiting', release: '1.4.2' });
		expect(fake.calls).toEqual(['check', 'download']);
	});

	it("says when Android's confirmation waits, and when it is declined (Android)", async () => {
		const fake = fakeShell('whenDownloaded');
		const { updates, stop } = await started(fake.shell, true);
		fake.waitForConfirmation();
		expect(updates.status).toEqual({ kind: 'confirming', release: '1.4.2' });
		fake.failInstallLater();
		expect(updates.status).toEqual({ kind: 'failed', error: 'install', release: '1.4.2' });
		stop();
	});

	it('only announces a release when updates are not installed automatically', async () => {
		const fake = fakeShell('onRestart');
		const { updates, stop } = await started(fake.shell, false);
		expect(updates.status).toEqual({ kind: 'available', release: '1.4.2' });
		expect(fake.calls).toEqual(['check']);
		await updates.update();
		expect(updates.status).toEqual({ kind: 'ready', release: '1.4.2' });
		stop();
	});

	it('checks again 6 hours later, and not while an update is ready', async () => {
		const fake = fakeShell('onRestart');
		fake.check = { kind: 'upToDate' };
		const { updates, stop } = await started(fake.shell, true);
		expect(updates.status).toEqual({ kind: 'upToDate' });
		fake.check = { kind: 'available', release: '1.4.3' };
		await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
		expect(updates.status).toEqual({ kind: 'ready', release: '1.4.3' });
		await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
		await updates.checkNow();
		expect(fake.calls).toEqual(['check', 'check', 'download']);
		stop();
	});

	it('keeps the release found when its download fails, so it can be retried', async () => {
		const fake = fakeShell('onRestart');
		fake.download = { kind: 'failed', error: 'download' };
		const { updates, stop } = await started(fake.shell, true);
		expect(updates.status).toEqual({ kind: 'failed', error: 'download', release: '1.4.2' });
		fake.download = { kind: 'downloaded' };
		await updates.update();
		expect(updates.status).toEqual({ kind: 'ready', release: '1.4.2' });
		stop();
	});

	it('reports a failed check, and has no updates outside the shells or in development', async () => {
		const fake = fakeShell('onRestart');
		fake.check = { kind: 'failed', error: 'network' };
		const failing = await started(fake.shell, true);
		expect(failing.updates.status).toEqual({ kind: 'failed', error: 'network' });
		failing.stop();

		fake.check = { kind: 'failed', error: 'unavailable' };
		const development = await started(fake.shell, true);
		expect(development.updates.status).toEqual({ kind: 'unsupported' });
		development.stop();

		const outside = await started(undefined, true);
		expect(outside.updates.status).toEqual({ kind: 'unsupported' });
		outside.stop();
	});
});
