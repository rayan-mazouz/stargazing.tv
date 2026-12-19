/**
 * Tests of backups as the app runs them: "Back up now", one backup at a time, automatic backups
 * (debounced after changes, at once when hidden, waiting after a failure), the status kept in the
 * backup settings, the banner after several failures, and no backup of a library that couldn't be
 * read.
 * @module
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '#lib/clock.ts';
import { failure, success, type Result } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { at, movie, title } from '../fixtures/entries.ts';
import { LibraryState } from '../library-state.svelte.ts';
import { SettingsState } from '../settings-state.svelte.ts';
import { BACKUP_DEBOUNCE_MS, RETRY_AFTER_FAILURE_MS } from './backup-schedule.ts';
import { BackupSettingsState } from './backup-settings-state.svelte.ts';
import type { BackupError, BackupMade, BackupRequest } from './backup-writer.ts';
import { Backups } from './backups.svelte.ts';
import type { ListedBackup } from './backup-restore.ts';
import { OTHER_DEVICE, THIS_DEVICE } from './fixtures/backups.ts';
import { MemoryDatabase } from './fixtures/memory-database.ts';

/** Draws the device id `0a1b2c3d`. */
function thisDeviceRandom(bytes: Uint8Array): void {
	bytes.set([0, 10, 1, 11, 2, 12, 3, 13]);
}

/** A runner recording each request, answering with `answer`. */
class FakeRunner {
	readonly requests: BackupRequest[] = [];
	answer: () => Promise<Result<BackupMade, BackupError>> = () =>
		Promise.resolve(
			success({
				name: 'stargazing-backup-2026-12-07T12-00-00Z-0a1b2c3d.json',
				madeAt: at(new Date(Date.now()).toISOString()),
				summary: {
					madeAt: at('2026-12-07T12:00:00.000Z'),
					deviceId: THIS_DEVICE,
					progressCount: 0,
					watchlistCount: 0
				},
				rotationFailed: false
			})
		);

	readonly run = (request: BackupRequest): Promise<Result<BackupMade, BackupError>> => {
		this.requests.push(request);
		return this.answer();
	};
}

const EARLIER_BACKUP: ListedBackup = {
	name: 'stargazing-backup-2026-12-01T12-00-00Z-zzzzzzzz.json',
	madeAt: at('2026-12-01T12:00:00.000Z'),
	deviceId: OTHER_DEVICE
};

async function setUp(database = new MemoryDatabase(), libraryDatabase = database) {
	const [library, settings, backupSettings] = await Promise.all([
		LibraryState.open(success(libraryDatabase)),
		SettingsState.open(success(database), []),
		BackupSettingsState.open(success(database), thisDeviceRandom)
	]);
	const runner = new FakeRunner();
	const backups = new Backups({
		backupSettings,
		library,
		settings,
		clock: systemClock,
		timeZone: 'UTC',
		loadRunBackup: () => Promise.resolve(runner.run),
		findEarlierBackup: (thisDevice) =>
			Promise.resolve(thisDevice === THIS_DEVICE ? EARLIER_BACKUP : undefined)
	});
	const detach = backups.attach();
	return { database, library, settings, backupSettings, runner, backups, detach };
}

/** Lets pending promises settle. */
async function settle(): Promise<void> {
	await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
	vi.useFakeTimers({ now: Date.parse('2026-12-07T12:00:00.000Z') });
});

afterEach(() => {
	vi.useRealTimers();
});

describe('Backups', () => {
	it('backs up the library, its settings, this device and the count to keep', async () => {
		const { library, settings, backupSettings, runner, backups } = await setUp();
		library.setInWatchlist(title('movie', 550), true);
		settings.update({ showSpecials: false });
		backupSettings.update({ keep: 4 });
		const outcome = await backups.backUpNow();
		expect(outcome.ok).toBe(true);
		expect(runner.requests).toEqual([
			{
				library: {
					progress: [],
					watchlist: [{ title: title('movie', 550), addedAt: at('2026-12-07T12:00:00.000Z') }],
					settings: settings.librarySettings()
				},
				deviceId: THIS_DEVICE,
				keep: 4
			}
		]);
		expect(backupSettings.current).toMatchObject({
			lastSuccessAt: at('2026-12-07T12:00:00.000Z'),
			pendingChanges: false,
			failuresInARow: 0
		});
	});

	it('writes one backup at a time; requests meanwhile share the next one', async () => {
		const { runner, backups } = await setUp();
		let finish: (() => void) | undefined;
		const original = runner.answer;
		runner.answer = () =>
			new Promise((resolve) => {
				finish = () => {
					resolve(original());
				};
			});
		const first = backups.backUpNow();
		await settle();
		expect(backups.running).toBe(true);
		const second = backups.backUpNow();
		const third = backups.backUpNow();
		expect(second).toBe(third);
		expect(runner.requests).toHaveLength(1);
		finish?.();
		await first;
		// The next backup waits for the next second, so its name differs from the first's.
		await vi.advanceTimersByTimeAsync(1000);
		expect(runner.requests).toHaveLength(2);
		finish?.();
		expect((await second).ok).toBe(true);
		expect(backups.running).toBe(false);
	});

	it('adds a request made as a backup ends to the one waiting, never starting another', async () => {
		const { runner, backups } = await setUp();
		let finish: (() => void) | undefined;
		const original = runner.answer;
		runner.answer = () =>
			new Promise((resolve) => {
				finish = () => {
					resolve(original());
				};
			});
		const first = backups.backUpNow();
		await settle();
		const second = backups.backUpNow();
		finish?.();
		await first;
		// The first backup is over and the waiting one not started yet.
		const third = backups.backUpNow();
		expect(third).toBe(second);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runner.requests).toHaveLength(2);
		finish?.();
		expect((await second).ok).toBe(true);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runner.requests).toHaveLength(2);
		expect(backups.running).toBe(false);
	});

	it('records a backup that throws as failed, and goes on with the next one', async () => {
		const { backupSettings, runner, backups } = await setUp();
		const original = runner.answer;
		let reject: ((error: Error) => void) | undefined;
		runner.answer = () =>
			new Promise((_, rejectWith) => {
				reject = rejectWith;
			});
		const first = backups.backUpNow();
		await settle();
		const second = backups.backUpNow();
		runner.answer = original;
		reject?.(new Error('a bug'));
		expect(await first).toEqual(failure('failed'));
		expect(backupSettings.current).toMatchObject({
			lastFailure: { problem: 'failed' },
			failuresInARow: 1
		});
		await vi.advanceTimersByTimeAsync(1000);
		expect((await second).ok).toBe(true);
		expect(runner.requests).toHaveLength(2);
		expect(backups.running).toBe(false);
		const third = backups.backUpNow();
		await vi.advanceTimersByTimeAsync(1000);
		expect((await third).ok).toBe(true);
	});

	it('records a backup whose code couldn’t load as failed', async () => {
		const database = new MemoryDatabase();
		const [library, settings, backupSettings] = await Promise.all([
			LibraryState.open(success(database)),
			SettingsState.open(success(database), []),
			BackupSettingsState.open(success(database), thisDeviceRandom)
		]);
		const backups = new Backups({
			backupSettings,
			library,
			settings,
			clock: systemClock,
			timeZone: 'UTC',
			loadRunBackup: () => Promise.reject(new Error('the chunk couldn’t load')),
			findEarlierBackup: () => Promise.reject(new Error('the chunk couldn’t load'))
		});
		expect(await backups.backUpNow()).toEqual(failure('failed'));
		expect(backups.running).toBe(false);
		await backups.lookForEarlierBackups();
		expect(backups.offer).toBeUndefined();
	});

	it('backs up automatically a few minutes after the last change', async () => {
		const { library, backupSettings, runner, backups } = await setUp();
		backups.setAutomatic(true);
		backupSettings.update({ pendingChanges: false, lastSuccessAt: at('2026-12-06T12:00:00.000Z') });
		library.record(movie(550), { position: seconds(600), duration: undefined, watched: false });
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS - 1000);
		library.setInWatchlist(title('tv', 1396), true);
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS - 1000);
		expect(runner.requests).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runner.requests).toHaveLength(1);
		expect(backupSettings.current.pendingChanges).toBe(false);
	});

	it('makes no automatic backup before it is due', async () => {
		const { library, backupSettings, runner, backups } = await setUp();
		backups.setAutomatic(true);
		backupSettings.update({ lastSuccessAt: at('2026-12-07T08:00:00.000Z') });
		library.setInWatchlist(title('tv', 1396), true);
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS * 10);
		backups.pageHidden();
		await settle();
		expect(runner.requests).toHaveLength(0);
		expect(backupSettings.current.pendingChanges).toBe(true);
	});

	it('makes a backup that is due at once when the app is hidden or closed', async () => {
		const { library, runner, backups } = await setUp();
		backups.setAutomatic(true);
		library.setInWatchlist(title('tv', 1396), true);
		backups.pageHidden();
		await settle();
		expect(runner.requests).toHaveLength(1);
		library.setInWatchlist(title('tv', 1399), true);
		vi.setSystemTime(Date.parse('2026-12-08T09:00:00.000Z'));
		await backups.appClosing();
		expect(runner.requests).toHaveLength(2);
	});

	it('keeps the change made while a backup runs pending', async () => {
		const { library, backupSettings, runner, backups } = await setUp();
		const original = runner.answer;
		runner.answer = () => {
			library.setInWatchlist(title('tv', 1396), true);
			return original();
		};
		await backups.backUpNow();
		expect(backupSettings.current.pendingChanges).toBe(true);
	});

	it('shows the banner after several automatic failures, waiting between them', async () => {
		const { library, backupSettings, runner, backups } = await setUp();
		runner.answer = () => Promise.resolve(failure({ kind: 'folderMissing' }));
		backups.setAutomatic(true);
		library.setInWatchlist(title('tv', 1396), true);
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS);
		expect(runner.requests).toHaveLength(1);
		library.setInWatchlist(title('tv', 1399), true);
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS);
		// Within the wait after a failure: tried again once it is over.
		expect(runner.requests).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(RETRY_AFTER_FAILURE_MS);
		expect(runner.requests).toHaveLength(2);
		expect(backups.failing).toBeUndefined();
		await backups.backUpNow();
		expect(backupSettings.current.failuresInARow).toBe(3);
		expect(backupSettings.current.lastFailure).toEqual({
			at: at(new Date(Date.now()).toISOString()),
			problem: 'folderMissing'
		});
		expect(backups.failing).toBe('folderMissing');
		runner.answer = new FakeRunner().answer;
		await vi.advanceTimersByTimeAsync(1000);
		await backups.backUpNow();
		expect(backups.failing).toBeUndefined();
		expect(backupSettings.current.lastFailure).toBeUndefined();
	});

	it('never backs up a library that couldn’t be read', async () => {
		const database = new MemoryDatabase();
		database.entries.progress.set('movie:550', { format: 'stargazing.progress', version: 9 });
		const { runner, backups } = await setUp(database);
		expect(await backups.backUpNow()).toEqual({ ok: false, error: 'libraryUnread' });
		expect(runner.requests).toHaveLength(0);
	});

	it('stops scheduling once detached', async () => {
		const { library, runner, backups, detach } = await setUp();
		backups.setAutomatic(true);
		library.setInWatchlist(title('tv', 1396), true);
		detach();
		await vi.advanceTimersByTimeAsync(BACKUP_DEBOUNCE_MS * 2);
		expect(runner.requests).toHaveLength(0);
	});

	it('offers an earlier install’s backup on a launch with an empty library, once', async () => {
		const { library, backupSettings, backups } = await setUp();
		await backups.lookForEarlierBackups();
		expect(backups.offer).toEqual(EARLIER_BACKUP);
		backups.answerOffer();
		expect(backups.offer).toBeUndefined();
		expect(backupSettings.current.restoreOfferAnswered).toBe(true);
		await backups.lookForEarlierBackups();
		expect(backups.offer).toBeUndefined();
		backupSettings.update({ restoreOfferAnswered: false });
		library.setInWatchlist(title('tv', 1396), true);
		await backups.lookForEarlierBackups();
		expect(backups.offer).toBeUndefined();
	});

	it('offers no backup when the library only failed to load', async () => {
		const failing = new MemoryDatabase();
		failing.failReads = true;
		const { library, backups } = await setUp(new MemoryDatabase(), failing);
		expect(library.storage).toEqual({ kind: 'unread' });
		expect(library.isEmpty).toBe(true);
		await backups.lookForEarlierBackups();
		expect(backups.offer).toBeUndefined();
		expect(backups.offered).toBe(false);
	});
});
