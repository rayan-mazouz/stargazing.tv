/**
 * Our own Capacitor plugin in the Android shell (`Shell`, in `app/android`), as the app calls it.
 * Capacitor is loaded on demand, and outside the Android app there is no plugin.
 * @module
 */

import type { PluginListenerHandle } from '@capacitor/core';

/**
 * The plugin's methods. Their answers come from native code, and the app validates them
 * (`android-download-files.ts`, `android-backup-folder.ts`, `android-updates.ts`). A download
 * method's rejection carries one of `DOWNLOAD_FILE_ERRORS` as its `code`; the backup folder's
 * methods always resolve, with `{ ok: true, value }` or `{ ok: false, error: { kind } }`.
 */
export interface AndroidShellPlugin {
	/** Clears the WebView's cookies and the storage of YouTube's and Google's sites. */
	readonly clearTrailerData: () => Promise<void>;
	/**
	 * Gets a partial download named `name` (a base name) ready in `Download/stargazing.tv/` for
	 * `extension`: `file` (the one being written, if any) when it has that extension, otherwise a
	 * new one, asking for the storage permission first on Android 9 and earlier.
	 */
	readonly openDownload: (options: {
		readonly name: string;
		readonly extension: string;
		readonly file?: string;
	}) => Promise<unknown>;
	/** Cuts the partial download `file` at `offset`, then writes `data` (base64) there. */
	readonly writeDownload: (options: {
		readonly file: string;
		readonly offset: number;
		readonly data: string;
	}) => Promise<unknown>;
	/** Publishes the whole download `file`, with `subtitles` beside it; answers its name. */
	readonly finishDownload: (options: {
		readonly file: string;
		readonly subtitles?: { readonly language: string; readonly text: string };
	}) => Promise<unknown>;
	/** Deletes the partial download `file`. */
	readonly discardDownload: (options: { readonly file: string }) => Promise<unknown>;
	readonly describeBackupFolder: () => Promise<unknown>;
	readonly pickBackupFolder: () => Promise<unknown>;
	readonly requestBackupFolderAccess: () => Promise<unknown>;
	readonly listBackups: () => Promise<unknown>;
	readonly writeBackup: (options: { name: string; text: string }) => Promise<unknown>;
	readonly readBackup: (options: { name: string }) => Promise<unknown>;
	readonly deleteBackup: (options: { name: string }) => Promise<unknown>;
	/** Reads the Android feed and compares it with the installed version. */
	readonly checkForUpdate: () => Promise<unknown>;
	/** Downloads the APK the last check found, and verifies its size and SHA-256. */
	readonly downloadUpdate: () => Promise<unknown>;
	/** Hands the downloaded APK to Android's installer. */
	readonly installUpdate: () => Promise<unknown>;
	/**
	 * Listens to the plugin's update events: the download's progress (`updateProgress`), Android's
	 * confirmation of an installation waiting for the app to be in front
	 * (`updateConfirmationWaiting`), and an installation Android reported as failed or declined
	 * (`updateInstallFailed`).
	 */
	readonly addListener: (
		event: 'updateProgress' | 'updateConfirmationWaiting' | 'updateInstallFailed',
		listener: (data: unknown) => void
	) => Promise<PluginListenerHandle>;
}

/**
 * The plugin, wrapped: Capacitor's plugin is a proxy that answers every property, `then`
 * included, with a native call, so a promise resolved with it would call `Shell.then()`, which
 * fails. It never settles a promise on its own.
 */
export interface LoadedShellPlugin {
	readonly shell: AndroidShellPlugin;
}

let plugin: Promise<LoadedShellPlugin | undefined> | undefined;

/** The plugin in the Android app, or `undefined` anywhere else (or if Capacitor can't load). */
export function androidShellPlugin(): Promise<LoadedShellPlugin | undefined> {
	plugin ??= loadPlugin();
	return plugin;
}

async function loadPlugin(): Promise<LoadedShellPlugin | undefined> {
	try {
		const { Capacitor, registerPlugin } = await import('@capacitor/core');
		if (Capacitor.getPlatform() !== 'android') return undefined;
		return { shell: registerPlugin<AndroidShellPlugin>('Shell') };
	} catch {
		return undefined;
	}
}
