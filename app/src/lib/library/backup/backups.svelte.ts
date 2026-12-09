/**
 * Backups as the app runs them (AGENTS.md, Backups): "Back up now", and automatic backups, which
 * run while the app is open, when one is due and the library changed since the last backup, a few
 * minutes after the last change, and at once when the app is hidden or closed. At most one backup
 * is written at a time; a request while one runs waits for it, and requests that wait together
 * make one backup. Each outcome is kept in the backup settings: the last success, or the failure
 * and how many came in a row, for the status and the banner.
 *
 * On a first launch with an empty library (one read from the device), it looks for a backup an earlier install left in the
 * backup folder (Android without a folder picker), and offers to restore it.
 *
 * This is the small part, loaded with the app: the scheduler, the queue and the offer. Writing a
 * backup (`backup-run.ts`: the folder, serializing, checking, rotating) and looking for an earlier
 * backup (`restore-offer.ts`) are loaded on demand.
 * @module
 */

import { createContext } from 'svelte';
import type { Clock } from '#lib/clock.ts';
import { failure, type Result } from '#lib/result.ts';
import type { LibraryState } from '../library-state.svelte.ts';
import type { SettingsState } from '../settings-state.svelte.ts';
import { mayWrite } from '../storage-status.ts';
import { now } from '../timestamp.ts';
import {
	BACKUP_DEBOUNCE_MS,
	FAILURES_BEFORE_BANNER,
	isBackupDue,
	RETRY_AFTER_FAILURE_MS
} from './backup-schedule.ts';
import type { ListedBackup } from './backup-restore.ts';
import type { BackupProblem } from './backup-settings.ts';
import type { BackupSettingsState } from './backup-settings-state.svelte.ts';
import type { BackupError, BackupMade, BackupRequest } from './backup-writer.ts';
import type { DeviceId } from './device-id.ts';

/** Writes one backup: `backup-run.ts`'s `runBackup`, loaded on demand. */
export type RunBackup = (request: BackupRequest) => Promise<Result<BackupMade, BackupError>>;

/** What backups need from the rest of the app. */
export interface BackupsContext {
	readonly backupSettings: BackupSettingsState;
	readonly library: LibraryState;
	readonly settings: SettingsState;
	readonly clock: Clock;
	/** The user's time zone, in which "every day" and "every week" are counted. */
	readonly timeZone: string;
	/** Loads the code that writes a backup, the first time one runs. */
	readonly loadRunBackup: () => Promise<RunBackup>;
	/** The newest backup an earlier install left (not `thisDevice`), if this app can see one. */
	readonly findEarlierBackup: (thisDevice: DeviceId) => Promise<ListedBackup | undefined>;
}

/**
 * Whether a backup an earlier install left may be offered, and restored: the library on the device
 * was read, and holds nothing. A library that only failed to load is never offered one.
 */
export function isFreshLibrary(library: LibraryState): boolean {
	return mayWrite(library.storage) && library.isEmpty;
}

/** How a backup the user asked for went. */
export type BackupOutcome = Result<BackupMade, BackupProblem>;

/** The app's backups. Create one, then {@link Backups.attach} it for the app's lifetime. */
export class Backups {
	/** Whether a backup is being written. */
	running = $state(false);
	/** A backup an earlier install left, offered for restore while the library is empty. */
	offer: ListedBackup | undefined = $state();
	/** Whether an offer was made in this session: its dialog, once loaded, stays mounted. */
	offered = $state(false);

	readonly #context: BackupsContext;
	/** The backup being written. */
	#current: Promise<BackupOutcome> | undefined;
	/** The backup that runs once the current one is done, shared by every request meanwhile. */
	#next: Promise<BackupOutcome> | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Whether the library changed since the running backup took its copy. */
	#changedDuringRun = false;
	/** When the last automatic backup failed, in this session. */
	#lastAutomaticFailure: number | undefined;
	/** The second, since the epoch, the last backup of this session was named after. */
	#lastNamedSecond: number | undefined;

	constructor(context: BackupsContext) {
		this.#context = context;
	}

	/** This device's backup settings and status. */
	get backupSettings(): BackupSettingsState {
		return this.#context.backupSettings;
	}

	/** Why automatic backups keep failing, once they failed several times in a row. */
	get failing(): BackupProblem | undefined {
		const { current } = this.#context.backupSettings;
		if (!current.automatic || current.failuresInARow < FAILURES_BEFORE_BANNER) return undefined;
		return current.lastFailure?.problem;
	}

	/**
	 * Follows the library's changes and schedules automatic backups, for as long as the element it
	 * is attached to lives (the root layout's): a Svelte attachment, which returns the function that
	 * stops.
	 */
	readonly attach = (): (() => void) => {
		const { library, settings } = this.#context;
		const stopLibrary = library.listen(this.#libraryChanged);
		const stopSettings = settings.listen(this.#libraryChanged);
		this.#schedule(BACKUP_DEBOUNCE_MS);
		return () => {
			stopLibrary();
			stopSettings();
			clearTimeout(this.#timer);
		};
	};

	/** Writes a backup now, after the one running, if any. */
	backUpNow(): Promise<BackupOutcome> {
		return this.#request();
	}

	/**
	 * Looks for a backup an earlier install left, to offer it, on a launch with an empty library
	 * whose offer wasn't answered yet: at start, and once the app may see earlier installs' files.
	 */
	async lookForEarlierBackups(): Promise<void> {
		const { library, backupSettings } = this.#context;
		const answered = backupSettings.current.restoreOfferAnswered;
		if (!isFreshLibrary(library) || answered || !backupSettings.usable) return;
		let found: ListedBackup | undefined;
		try {
			found = await this.#context.findEarlierBackup(backupSettings.current.deviceId);
		} catch {
			// Its code couldn't load (a lost connection to the app's files): nothing is offered.
			return;
		}
		// The library may have changed while the folder was read.
		if (found === undefined || !isFreshLibrary(library)) return;
		this.offer = found;
		this.offered = true;
	}

	/** The user answered the offer (restored, or declined): it isn't made again. */
	answerOffer(): void {
		this.offer = undefined;
		this.#context.backupSettings.update({ restoreOfferAnswered: true });
	}

	/** Turns automatic backups on or off. */
	setAutomatic(automatic: boolean): void {
		this.#context.backupSettings.update({ automatic });
		this.#lastAutomaticFailure = undefined;
		this.#schedule(BACKUP_DEBOUNCE_MS);
	}

	/** The app is hidden: makes the backup that is due at once, rather than after the delay. */
	pageHidden(): void {
		void this.#automatic(true);
	}

	/**
	 * The app is closing: makes the backup that is due at once, and settles once no backup is
	 * being written.
	 */
	async appClosing(): Promise<void> {
		await this.#automatic(true);
		await this.#current;
	}

	readonly #libraryChanged = (): void => {
		this.#changedDuringRun = true;
		const { backupSettings } = this.#context;
		if (!backupSettings.current.pendingChanges) backupSettings.update({ pendingChanges: true });
		this.#schedule(BACKUP_DEBOUNCE_MS);
	};

	/** (Re)starts the delay before the next automatic backup, when automatic backups are on. */
	#schedule(delay: number): void {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		if (!this.#context.backupSettings.current.automatic) return;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			void this.#automatic(false);
		}, delay);
	}

	/** Makes an automatic backup if one is due; `immediately` skips the wait after a failure. */
	async #automatic(immediately: boolean): Promise<void> {
		const { backupSettings, clock, timeZone } = this.#context;
		if (!isBackupDue(backupSettings.current, clock.now(), timeZone)) return;
		const failedAt = this.#lastAutomaticFailure;
		if (!immediately && failedAt !== undefined) {
			const wait = failedAt + RETRY_AFTER_FAILURE_MS - clock.now();
			if (wait > 0) {
				this.#schedule(wait);
				return;
			}
		}
		const outcome = await this.#request();
		this.#lastAutomaticFailure = outcome.ok ? undefined : clock.now();
	}

	#request(): Promise<BackupOutcome> {
		// The current backup is cleared a moment before the waiting one starts: a request then
		// joins the waiting one, never starting a second backup beside it.
		if (this.#next !== undefined) return this.#next;
		const current = this.#current;
		if (current === undefined) return this.#start();
		// The next backup starts whatever the outcome of the current one, so the queue never sticks.
		const settled = current.then(
			() => undefined,
			() => undefined
		);
		this.#next = settled.then(() => {
			this.#next = undefined;
			return this.#start();
		});
		return this.#next;
	}

	#start(): Promise<BackupOutcome> {
		this.running = true;
		const running = this.#run().finally(() => {
			if (this.#current === running) {
				this.#current = undefined;
				this.running = false;
			}
		});
		this.#current = running;
		return running;
	}

	async #run(): Promise<BackupOutcome> {
		const { backupSettings, library, settings } = this.#context;
		const readable =
			backupSettings.usable && mayWrite(library.storage) && mayWrite(settings.storage);
		if (!readable) return this.#failed('libraryUnread');
		await this.#nextSecond();
		this.#changedDuringRun = false;
		let result: Result<BackupMade, BackupError>;
		try {
			const runBackup = await this.#context.loadRunBackup();
			result = await runBackup({
				library: { ...library.entries(), settings: settings.librarySettings() },
				deviceId: backupSettings.current.deviceId,
				keep: backupSettings.current.keep
			});
		} catch {
			// The code that writes backups couldn't load, or failed: a failed backup, recorded as any.
			result = failure({ kind: 'failed' });
		}
		// A failed backup may have been named too, so its second counts as well.
		const namedAt = result.ok ? Date.parse(result.value.madeAt) : this.#context.clock.now();
		this.#lastNamedSecond = Math.floor(namedAt / 1000);
		if (!result.ok) return this.#failed(result.error.kind);
		backupSettings.update({
			lastSuccessAt: result.value.madeAt,
			lastFailure: undefined,
			failuresInARow: 0,
			rotationFailed: result.value.rotationFailed,
			pendingChanges: this.#changedDuringRun
		});
		return result;
	}

	/**
	 * Waits until the clock has left the second the last backup was named after: two backups named
	 * the same would replace one another.
	 */
	async #nextSecond(): Promise<void> {
		const last = this.#lastNamedSecond;
		if (last === undefined) return;
		const wait = (last + 1) * 1000 - this.#context.clock.now();
		if (wait <= 0) return;
		await new Promise((resolve) => {
			setTimeout(resolve, wait);
		});
	}

	#failed(problem: BackupProblem): BackupOutcome {
		const { backupSettings, clock } = this.#context;
		backupSettings.update({
			lastFailure: { at: now(clock), problem },
			failuresInARow: backupSettings.current.failuresInARow + 1
		});
		return failure(problem);
	}
}

/** Provides the app's {@link Backups} through context. */
export const [getBackups, setBackups] = createContext<Backups>();
