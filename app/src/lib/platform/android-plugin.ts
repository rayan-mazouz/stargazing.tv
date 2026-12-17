/**
 * Our own Capacitor plugin in the Android shell (`Shell`, in `app/android`), as the app calls it.
 * Capacitor is loaded on demand, and outside the Android app there is no plugin.
 * @module
 */

import type { PluginListenerHandle } from '@capacitor/core';

/**
 * The plugin's methods. Their answers come from native code, and the app validates them
 * (`android-download-files.ts`, `android-backup-folder.ts`, `android-updates.ts`,
 * `android-picture-in-picture.ts`, `stream-post.ts`). A download method's rejection carries one of
 * `DOWNLOAD_FILE_ERRORS` as its `code`; the backup folder's methods always resolve, with
 * `{ ok: true, value }` or `{ ok: false, error: { kind } }`.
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
	/**
	 * Whether the finished download `file`, published as `name`, is still in
	 * `Download/stargazing.tv/`; answers `{ exists }`. Only looks, and never asks for a permission.
	 */
	readonly checkDownload: (options: {
		readonly file: string;
		readonly name: string;
	}) => Promise<unknown>;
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
	 * Sends the stream proxy's one `POST` (`stream-post.ts`), which the WebView's own requests
	 * can't carry: `{ status, contentType?, body }`, the body in base64. Never rejects.
	 */
	readonly postStream: (request: {
		readonly url: string;
		readonly headerSet: string;
		readonly body: string;
	}) => Promise<unknown>;
	/** Whether the device has picture-in-picture: `{ supported }`. */
	readonly describePictureInPicture: () => Promise<unknown>;
	/**
	 * Hides the navigation bar while the player covers the app's whole window (`on`), and shows
	 * it otherwise; hidden, it comes back with a swipe from the screen's edge. The status bar is
	 * the activity's to hide, always.
	 */
	readonly setImmersive: (options: { readonly on: boolean }) => Promise<unknown>;
	/**
	 * Holds the screen sideways (`landscape`) while the player's page shows — a phone's fullscreen,
	 * the WebView having none — or lets it follow how the phone is held (`unspecified`).
	 */
	readonly setOrientation: (options: {
		readonly orientation: 'landscape' | 'unspecified';
	}) => Promise<unknown>;
	/** Tells the picture-in-picture window how the video plays (`android-picture-in-picture.ts`). */
	readonly setPictureInPicture: (playback: AndroidWindowPlayback) => Promise<unknown>;
	/** Puts the activity into the picture-in-picture window: `{ entered }`. */
	readonly enterPictureInPicture: () => Promise<unknown>;
	/** Closes the picture-in-picture window, if the activity is in it. */
	readonly leavePictureInPicture: () => Promise<unknown>;
	/** Listens to one of the plugin's events (`ShellPluginEvent`), whose data is unchecked. */
	readonly addListener: (
		event: ShellPluginEvent,
		listener: (data: unknown) => void
	) => Promise<PluginListenerHandle>;
}

/**
 * The plugin's events: the update's download progress (`updateProgress`), Android's confirmation
 * of an installation waiting for the app to be in front (`updateConfirmationWaiting`), an
 * installation Android reported as failed or declined (`updateInstallFailed`), the activity
 * entering or leaving picture-in-picture (`pictureInPictureChanged`), stopping while in it
 * (`pictureInPictureStopped`), and a button of its window pressed (`pictureInPictureControl`).
 */
export type ShellPluginEvent =
	| 'updateProgress'
	| 'updateConfirmationWaiting'
	| 'updateInstallFailed'
	| 'pictureInPictureChanged'
	| 'pictureInPictureStopped'
	| 'pictureInPictureControl';

/** How the video plays, as the plugin reads it (`WindowPlayback.kt`). */
export interface AndroidWindowPlayback {
	readonly playing: boolean;
	/** The picture's size in pixels, once known. */
	readonly width?: number;
	readonly height?: number;
	/** Where the picture shows in the page, in fractions of the page's width and height. */
	readonly picture?: {
		readonly left: number;
		readonly top: number;
		readonly width: number;
		readonly height: number;
	};
	/** The window's buttons and their names; `nextEpisode` while there is a next episode. */
	readonly controls?: {
		readonly seekStep: number;
		readonly play: string;
		readonly pause: string;
		readonly seekBackward: string;
		readonly seekForward: string;
		readonly nextEpisode?: string;
	};
}

/**
 * Listens to the plugin's `event`; returns the function that stops. The listener's handle arrives
 * later, so a stop before it arrives removes it as soon as it does.
 */
export function listenToPlugin(
	plugin: AndroidShellPlugin,
	event: ShellPluginEvent,
	listener: (data: unknown) => void
): () => void {
	let stopped = false;
	const handle = plugin.addListener(event, listener).catch(() => undefined);
	return () => {
		if (stopped) return;
		stopped = true;
		void handle.then((listening) => listening?.remove());
	};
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
