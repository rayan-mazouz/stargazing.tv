/**
 * The app's updates as the interface sees them (`AGENTS.md`, Distribution and updates): a state
 * class that checks at start and every 6 hours, and, with "Install updates automatically" on,
 * downloads a newer release in the background and installs it (on desktop when the app quits or
 * the user restarts it, on Android at once). With the setting off, it only announces the release,
 * and the user starts the update. The shell does each step (`update-shell.ts`); outside the
 * desktop and Android apps, or in a development build, there are no updates.
 * @module
 */

import { createContext } from 'svelte';
import { scheduleUpdateChecks } from './update-schedule.ts';
import type { UpdateError, UpdateShell } from './update-shell.ts';

/** Where the update stands. */
export type UpdateStatus =
	/** Not known yet: the shell is being looked for, or the first check hasn't run. */
	| { readonly kind: 'idle' }
	/** This build has no updates (outside the shells, or a development build). */
	| { readonly kind: 'unsupported' }
	| { readonly kind: 'checking' }
	| { readonly kind: 'upToDate' }
	/** A newer release, waiting for the user to start the update. */
	| { readonly kind: 'available'; readonly release: string }
	| {
			readonly kind: 'downloading';
			readonly release: string;
			/** The share downloaded, from 0 to 1. */
			readonly progress: number;
			/** Whether the user started it (it is shown), or the app did in the background. */
			readonly requested: boolean;
	  }
	/** Downloaded: installed when the app quits, or at once with "Restart now" (desktop). */
	| { readonly kind: 'ready'; readonly release: string }
	/** Handed to the system's installer (Android). */
	| { readonly kind: 'installing'; readonly release: string }
	/** Android's confirmation of the installation waits for the app to be in front. */
	| { readonly kind: 'confirming'; readonly release: string }
	/** The last step failed; `release` is set when one was found, so the update can be retried. */
	| { readonly kind: 'failed'; readonly error: UpdateError; readonly release?: string };

/** Statuses during which the next scheduled check would change nothing. */
const SETTLED_KINDS: ReadonlySet<UpdateStatus['kind']> = new Set([
	'unsupported',
	'checking',
	'downloading',
	'ready',
	'installing',
	'confirming'
]);

/** The app's updates. Create one per app and share it by context. */
export class UpdateState {
	status: UpdateStatus = $state.raw({ kind: 'idle' });

	readonly #findShell: () => Promise<UpdateShell | undefined>;
	readonly #installAutomatically: () => boolean;
	#shell: UpdateShell | undefined;

	/**
	 * @param findShell Finds the shell's updater (`undefined` outside the shells).
	 * @param installAutomatically Reads the "Install updates automatically" setting.
	 */
	constructor(
		findShell: () => Promise<UpdateShell | undefined>,
		installAutomatically: () => boolean
	) {
		this.#findShell = findShell;
		this.#installAutomatically = installAutomatically;
	}

	/**
	 * Starts the checks for as long as the element it is attached to lives (the root layout's): a
	 * Svelte attachment, which returns the function that stops them.
	 */
	readonly attach = (): (() => void) => {
		let stop: (() => void) | undefined;
		let detached = false;
		void this.#findShell().then((shell) => {
			if (detached) return;
			if (shell === undefined) {
				this.status = { kind: 'unsupported' };
				return;
			}
			this.#shell = shell;
			const stopListening = shell.listenToInstallation({
				failed: () => {
					const status = this.status;
					if (status.kind === 'installing' || status.kind === 'confirming') {
						this.status = { kind: 'failed', error: 'install', release: status.release };
					}
				},
				waitingForConfirmation: () => {
					const status = this.status;
					if (status.kind === 'installing') {
						this.status = { kind: 'confirming', release: status.release };
					}
				}
			});
			const stopChecking = scheduleUpdateChecks(() => this.#check());
			stop = () => {
				stopListening();
				stopChecking();
			};
		});
		return () => {
			detached = true;
			stop?.();
		};
	};

	/** Checks now, as "Check for updates" asks. */
	async checkNow(): Promise<void> {
		await this.#check();
	}

	/** Downloads and installs the release found, as the update banner's action asks. */
	async update(): Promise<void> {
		const status = this.status;
		const release =
			status.kind === 'available' || status.kind === 'failed' ? status.release : undefined;
		if (release !== undefined) await this.#downloadAndInstall(release, true);
	}

	/** Restarts into the downloaded release ("Restart now", desktop). */
	async restart(): Promise<void> {
		const shell = this.#shell;
		const status = this.status;
		if (shell === undefined || status.kind !== 'ready') return;
		const result = await shell.install();
		if (result.kind === 'failed') {
			this.status = { kind: 'failed', error: result.error, release: status.release };
		}
	}

	async #check(): Promise<void> {
		const shell = this.#shell;
		if (shell === undefined || SETTLED_KINDS.has(this.status.kind)) return;
		this.status = { kind: 'checking' };
		const result = await shell.check();
		switch (result.kind) {
			case 'upToDate':
				this.status = { kind: 'upToDate' };
				return;
			case 'available':
				if (this.#installAutomatically()) await this.#downloadAndInstall(result.release, false);
				else this.status = { kind: 'available', release: result.release };
				return;
			case 'failed':
				this.status =
					result.error === 'unavailable'
						? { kind: 'unsupported' }
						: { kind: 'failed', error: result.error };
				return;
			default: {
				const unknown: never = result;
				throw new Error(`Unhandled update check: ${String(unknown)}`);
			}
		}
	}

	async #downloadAndInstall(release: string, requested: boolean): Promise<void> {
		const shell = this.#shell;
		if (shell === undefined) return;
		this.status = { kind: 'downloading', release, progress: 0, requested };
		const downloaded = await shell.download((progress) => {
			if (this.status.kind === 'downloading') this.status = { ...this.status, progress };
		});
		if (downloaded.kind === 'failed') {
			this.status = { kind: 'failed', error: downloaded.error, release };
			return;
		}
		if (shell.installs === 'onRestart') {
			this.status = { kind: 'ready', release };
			return;
		}
		this.status = { kind: 'installing', release };
		const installed = await shell.install();
		if (installed.kind === 'failed') {
			this.status = { kind: 'failed', error: installed.error, release };
		}
	}
}

/** Reads and provides the app's {@link UpdateState} through context. */
export const [getUpdates, setUpdates] = createContext<UpdateState>();
