/**
 * What the app needs from its shell to update itself (`AGENTS.md`, Distribution and updates): check
 * the feed, download the release, install it. The desktop shell (electron-updater) and the
 * Android shell (our plugin) each provide one, validated where it crosses into the app
 * (`#lib/platform/`); the app decides when each step runs (`update-state.svelte.ts`).
 * @module
 */

import type { UpdateError } from '@stargazing/bridge/updates';

export type { UpdateError };

/** What a check found. */
export type UpdateCheckResult =
	| { readonly kind: 'upToDate' }
	| { readonly kind: 'available'; readonly release: string }
	| { readonly kind: 'failed'; readonly error: UpdateError };

/** How a download ended. */
export type UpdateDownloadResult =
	{ readonly kind: 'downloaded' } | { readonly kind: 'failed'; readonly error: UpdateError };

/** How the shell took the request to install. */
export type UpdateInstallResult =
	{ readonly kind: 'installing' } | { readonly kind: 'failed'; readonly error: UpdateError };

/** What happens to an installation after the shell started it. */
export interface InstallationListeners {
	readonly failed: () => void;
	readonly waitingForConfirmation: () => void;
}

/** A shell that updates the app. */
export interface UpdateShell {
	/**
	 * When a downloaded release is installed: when the app quits or the user restarts it (desktop),
	 * or as soon as it is downloaded, the system asking the user to confirm where it must (Android).
	 */
	readonly installs: 'onRestart' | 'whenDownloaded';
	/** Checks the feed for a newer release. Never rejects. */
	readonly check: () => Promise<UpdateCheckResult>;
	/** Downloads the release the last check found, and verifies it. Never rejects. */
	readonly download: (onProgress: (fraction: number) => void) => Promise<UpdateDownloadResult>;
	/** Installs the downloaded release (on desktop, restarting the app). Never rejects. */
	readonly install: () => Promise<UpdateInstallResult>;
	/**
	 * Calls `listeners.failed` when an installation the shell started fails later (the user
	 * declined Android's confirmation), and `listeners.waitingForConfirmation` when Android's
	 * confirmation waits for the app to be in front. Returns the function that stops listening.
	 */
	readonly listenToInstallation: (listeners: InstallationListeners) => () => void;
}
