/**
 * Tests of the desktop bridge's detection, of deep links reaching the app, of the download
 * writer's answers, of the closing listener and of the updater's replies, with the bridge faked as
 * the preload exposes it.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { desktopShell } from './desktop-bridge.ts';

/** What the fake bridge answers the update steps with. */
interface UpdateReplies {
	check: unknown;
	download: unknown;
	/** The progress it reports while downloading. */
	progress: unknown;
}

/**
 * A fake desktop bridge whose `send` delivers a link as the preload would, which counts the
 * trailer clearings it was asked for and answers them with `clearing`, answers every download
 * call with `answer` (recording the calls), and answers the update steps with `updates`.
 */
function fakeDesktop(
	version: unknown = 0,
	clearing: () => unknown = () => Promise.resolve(),
	answer: () => unknown = () => Promise.resolve({ type: 'downloadDone', version: 0 }),
	calls: unknown[][] = [],
	updates: UpdateReplies = { check: undefined, download: undefined, progress: undefined }
): {
	host: object;
	send: (link: unknown) => void;
	listening: () => number;
	trailerClearings: () => number;
	installs: () => number;
} {
	const listeners = new Set<(link: unknown) => void>();
	const progressListeners = new Set<(fraction: unknown) => void>();
	let trailerClearings = 0;
	let installs = 0;
	const bridge = {
		version,
		listenToDeepLinks(listener: (link: unknown) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		clearTrailerData() {
			trailerClearings += 1;
			return clearing();
		},
		...Object.fromEntries(
			[
				'chooseDownloadTarget',
				'openDownloadFile',
				'writeDownloadFile',
				'finishDownloadFile',
				'discardDownloadFile',
				'checkDownloadFile'
			].map((name) => [
				name,
				(...args: unknown[]) => {
					calls.push([name, ...args]);
					return answer();
				}
			])
		),
		backups: () => Promise.resolve({ ok: true, value: { kind: 'none' } }),
		listenToAppClosing: () => () => undefined,
		checkForUpdate: () => Promise.resolve(updates.check),
		downloadUpdate() {
			for (const listener of progressListeners) listener(updates.progress);
			return Promise.resolve(updates.download);
		},
		listenToUpdateProgress(listener: (fraction: unknown) => void) {
			progressListeners.add(listener);
			return () => progressListeners.delete(listener);
		},
		installUpdate() {
			installs += 1;
		},
		setWindowBackground: () => undefined
	};
	return {
		host: { stargazingDesktop: bridge },
		send: (link) => {
			for (const listener of listeners) listener(link);
		},
		listening: () => listeners.size,
		trailerClearings: () => trailerClearings,
		installs: () => installs
	};
}

describe('desktopShell', () => {
	it('finds no shell outside the desktop app', () => {
		expect(desktopShell({})).toBeUndefined();
	});

	it('finds the desktop shell from its bridge', () => {
		expect(desktopShell(fakeDesktop().host)).toBeDefined();
	});

	it('refuses a bridge of another version, or of the wrong shape', () => {
		expect(desktopShell(fakeDesktop(1).host)).toBeUndefined();
		expect(desktopShell({ stargazingDesktop: { version: 0 } })).toBeUndefined();
		expect(
			desktopShell({ stargazingDesktop: { version: 0, listenToDeepLinks: () => undefined } })
		).toBeUndefined();
		expect(desktopShell({ stargazingDesktop: 'desktop' })).toBeUndefined();
	});
});

describe('listenToDeepLinks', () => {
	/** Listens to the desktop shell of `host` and collects the links it hands over. */
	function listen(host: object): { links: unknown[]; stop: () => void } {
		const shell = desktopShell(host);
		if (shell === undefined) throw new Error('expected the desktop shell');
		const links: unknown[] = [];
		return { links, stop: shell.listenToDeepLinks((link) => links.push(link)) };
	}

	it('hands over the links the shell receives', () => {
		const desktop = fakeDesktop();
		const { links } = listen(desktop.host);
		desktop.send({ destination: 'together', code: '7KQ2M9XD' });
		expect(links).toEqual([{ destination: 'together', code: '7KQ2M9XD' }]);
	});

	it('drops invalid links', () => {
		const desktop = fakeDesktop();
		const { links } = listen(desktop.host);
		desktop.send({ destination: 'together', code: '../../settings' });
		desktop.send({ destination: 'together', code: '7kq2-m9xd' });
		desktop.send({ destination: 'elsewhere' });
		desktop.send('stargazing://together/7KQ2M9XD');
		expect(links).toEqual([]);
	});

	it('stops listening when asked', () => {
		const desktop = fakeDesktop();
		const { stop } = listen(desktop.host);
		expect(desktop.listening()).toBe(1);
		stop();
		expect(desktop.listening()).toBe(0);
	});
});

describe('clearTrailerData', () => {
	it('asks the shell to clear the trailer data, and settles once it is done', async () => {
		const shellClearing = Promise.withResolvers<undefined>();
		const desktop = fakeDesktop(0, () => shellClearing.promise);
		let settled = false;
		const clearing = desktopShell(desktop.host)
			?.clearTrailerData()
			.then(() => {
				settled = true;
			});
		await Promise.resolve();
		expect(desktop.trailerClearings()).toBe(1);
		expect(settled).toBe(false);
		shellClearing.resolve(undefined);
		await clearing;
		expect(settled).toBe(true);
	});

	it('settles when the shell fails or hands back something else', async () => {
		const failing = fakeDesktop(0, () => Promise.reject(new Error('gone')));
		await expect(desktopShell(failing.host)?.clearTrailerData()).resolves.toBeUndefined();
		const odd = fakeDesktop(0, () => 'done');
		await expect(desktopShell(odd.host)?.clearTrailerData()).resolves.toBeUndefined();
	});
});

describe('downloadFiles', () => {
	const TARGET = '0f8fad5b-d9cb-469f-a165-70867728950e';

	/** The download writer of a fake bridge answering `answer`, and the calls it received. */
	function writerAnswering(answer: unknown): {
		files: NonNullable<ReturnType<typeof desktopShell>>['downloadFiles'];
		calls: unknown[][];
	} {
		const calls: unknown[][] = [];
		const shell = desktopShell(
			fakeDesktop(0, undefined, () => Promise.resolve(answer), calls).host
		);
		if (shell === undefined) throw new Error('expected the desktop shell');
		return { files: shell.downloadFiles, calls };
	}

	it('passes the target the save dialog gave, or the cancel', async () => {
		const chosen = writerAnswering({ type: 'downloadDone', version: 0, value: TARGET });
		expect(await chosen.files.choose('Inception (2010)')).toEqual({ ok: true, value: TARGET });
		expect(chosen.calls).toEqual([['chooseDownloadTarget', 'Inception (2010)']]);
		const cancelled = writerAnswering({ type: 'downloadCancelled', version: 0 });
		expect(await cancelled.files.choose('Inception (2010)')).toEqual({
			ok: true,
			value: undefined
		});
	});

	it('writes bytes to the target, and refuses base64 text', async () => {
		const { files, calls } = writerAnswering({ type: 'downloadDone', version: 0 });
		const bytes = Uint8Array.of(1, 2);
		expect(await files.write(TARGET, 10, { encoding: 'bytes', bytes })).toEqual({
			ok: true,
			value: undefined
		});
		expect(calls).toEqual([['writeDownloadFile', TARGET, 10, bytes]]);
		expect(await files.write(TARGET, 0, { encoding: 'base64', text: 'AQI=' })).toEqual({
			ok: false,
			error: { kind: 'failed' }
		});
		expect(await files.open(TARGET, 'mp4', undefined)).toEqual({ ok: true, value: TARGET });
	});

	it('forgets a target without a file by discarding it', async () => {
		const { files, calls } = writerAnswering({ type: 'downloadDone', version: 0 });
		expect(await files.forget(TARGET)).toEqual({ ok: true, value: undefined });
		expect(calls).toEqual([['discardDownloadFile', TARGET]]);
	});

	it('asks the shell about the target of a finished file, and reads its answer', async () => {
		const finished = { target: TARGET, file: TARGET, name: 'Movie.mp4' };
		const there = writerAnswering({ type: 'downloadChecked', version: 0, exists: true });
		expect(await there.files.exists(finished)).toEqual({ ok: true, value: true });
		expect(there.calls).toEqual([['checkDownloadFile', TARGET]]);
		const gone = writerAnswering({ type: 'downloadChecked', version: 0, exists: false });
		expect(await gone.files.exists(finished)).toEqual({ ok: true, value: false });
		const denied = writerAnswering({ type: 'downloadFailed', version: 0, error: 'denied' });
		expect(await denied.files.exists(finished)).toEqual({ ok: false, error: { kind: 'denied' } });
		for (const answer of [
			{ type: 'downloadChecked', version: 0 },
			{ type: 'downloadChecked', version: 1, exists: false },
			{ type: 'downloadDone', version: 0 },
			undefined
		]) {
			const { files } = writerAnswering(answer);
			expect(await files.exists(finished)).toEqual({ ok: false, error: { kind: 'failed' } });
		}
	});

	it("passes the shell's failures, and turns invalid answers into failures", async () => {
		const full = writerAnswering({ type: 'downloadFailed', version: 0, error: 'full' });
		expect(
			await full.files.write(TARGET, 0, { encoding: 'bytes', bytes: Uint8Array.of(1) })
		).toEqual({
			ok: false,
			error: { kind: 'full' }
		});
		for (const answer of [
			{ type: 'downloadDone', version: 1 },
			{ type: 'downloadFailed', version: 0, error: 'exploded' },
			'done',
			undefined
		]) {
			const { files } = writerAnswering(answer);
			expect(await files.discard(TARGET)).toEqual({ ok: false, error: { kind: 'failed' } });
		}
		// A finished file must come with its name.
		const nameless = writerAnswering({ type: 'downloadDone', version: 0 });
		expect(await nameless.files.finish(TARGET, undefined)).toEqual({
			ok: false,
			error: { kind: 'failed' }
		});
	});
});

describe('listenToAppClosing', () => {
	it('hands the listener to the shell, and stops when asked', () => {
		const listeners = new Set<() => Promise<void>>();
		const host = {
			stargazingDesktop: {
				version: 0,
				listenToDeepLinks: () => () => undefined,
				clearTrailerData: () => Promise.resolve(),
				backups: () => Promise.resolve(undefined),
				chooseDownloadTarget: () => Promise.resolve(undefined),
				openDownloadFile: () => Promise.resolve(undefined),
				writeDownloadFile: () => Promise.resolve(undefined),
				finishDownloadFile: () => Promise.resolve(undefined),
				discardDownloadFile: () => Promise.resolve(undefined),
				checkDownloadFile: () => Promise.resolve(undefined),
				listenToAppClosing(listener: () => Promise<void>) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				checkForUpdate: () => Promise.resolve(undefined),
				downloadUpdate: () => Promise.resolve(undefined),
				listenToUpdateProgress: () => () => undefined,
				installUpdate: () => undefined,
				setWindowBackground: () => undefined
			}
		};
		const stop = desktopShell(host)?.listenToAppClosing(() => Promise.resolve());
		expect(listeners.size).toBe(1);
		stop?.();
		expect(listeners.size).toBe(0);
	});
});

describe('updates', () => {
	const AVAILABLE = {
		type: 'updateCheckResult',
		version: 0,
		result: { kind: 'available', release: '1.4.2' }
	};
	const DOWNLOADED = { type: 'updateDownloadResult', version: 0, result: { kind: 'downloaded' } };

	function updatesOf(replies: UpdateReplies): {
		readonly shell: NonNullable<ReturnType<typeof desktopShell>>['updates'];
		readonly installs: () => number;
	} {
		const desktop = fakeDesktop(0, undefined, undefined, [], replies);
		const shell = desktopShell(desktop.host);
		if (shell === undefined) throw new Error('expected the desktop shell');
		return { shell: shell.updates, installs: desktop.installs };
	}

	it("passes on the shell's valid replies, and the download's progress", async () => {
		const { shell, installs } = updatesOf({
			check: AVAILABLE,
			download: DOWNLOADED,
			progress: 0.25
		});
		expect(await shell.check()).toEqual({ kind: 'available', release: '1.4.2' });
		const progress: number[] = [];
		expect(await shell.download((fraction) => progress.push(fraction))).toEqual({
			kind: 'downloaded'
		});
		expect(progress).toEqual([0.25]);
		expect(await shell.install()).toEqual({ kind: 'installing' });
		expect(installs()).toBe(1);
	});

	it.each([
		['nothing', undefined],
		['another version of the bridge', { ...AVAILABLE, version: 1 }],
		[
			'a release that is not a version',
			{ ...AVAILABLE, result: { kind: 'available', release: '../x' } }
		],
		['an unknown error', { ...AVAILABLE, result: { kind: 'failed', error: 'other' } }]
	])('treats %s as no updates', async (_case, check) => {
		const { shell } = updatesOf({ check, download: undefined, progress: undefined });
		expect(await shell.check()).toEqual({ kind: 'failed', error: 'unavailable' });
	});

	it('drops progress that is not a share', async () => {
		const { shell } = updatesOf({ check: AVAILABLE, download: DOWNLOADED, progress: 2 });
		const progress: number[] = [];
		await shell.download((fraction) => progress.push(fraction));
		expect(progress).toEqual([]);
	});
});
