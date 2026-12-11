/**
 * electron-updater, set up for the app (`updates.ts` drives it): our feed provider on the app
 * path's folder of the download bucket (`download-origin.ts`, `feed-provider.ts`), nothing
 * downloaded until the app asks, a downloaded release installed when the app quits, no
 * downgrades, no pre-releases, and no differential downloads (the bucket keeps only the latest
 * release, so the previous one's block maps are never there). Its log goes to the shell's own,
 * without its informational chatter and with the app path, a secret, masked.
 *
 * electron-updater picks its updater from the package the app runs from: the `.deb` and `.rpm`
 * name their kind in `package-type`, and install through the system's administrator prompt; an
 * AppImage has none, and its updater replaces the AppImage file in its folder under the same
 * name (ours has no version), which needs no administrator.
 * @module
 */

import type { App } from 'electron';
import { AppImageUpdater, autoUpdater, type ProgressInfo } from 'electron-updater';
import { feedProviderAt, maskedText } from './feed-provider.ts';
import { logError, logWarning } from './log.ts';
import type { UpdaterEngine } from './updates.ts';

/**
 * A failure of electron-updater with the app path masked out of its message, keeping its `code`
 * (`ERR_UPDATER_…`), by which `updates.ts` tells an invalid feed from a network failure.
 */
class MaskedUpdaterError extends Error {
	readonly code: string | undefined;

	constructor(message: string, code: string | undefined) {
		super(message);
		this.name = 'MaskedUpdaterError';
		this.code = code;
	}
}

/** `operation`'s result, or its failure with the app path masked, for whoever logs it. */
export async function masked<T>(operation: Promise<T>, feedBase: string): Promise<T> {
	try {
		return await operation;
	} catch (error) {
		const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
		// No `cause`: it quotes the app path, which this error exists to leave out.
		throw new MaskedUpdaterError(
			maskedText(error, feedBase),
			typeof code === 'string' ? code : undefined
		);
	}
}

/**
 * Replaces the running AppImage with the downloaded release, quits, and starts the new AppImage
 * once this app has exited. electron-updater would start it at once, while this app is still
 * running (its window may hold its close a while, `close-hold.ts`): the new one would find this
 * one running, hand itself over and quit, leaving no app once this one has closed. Whether the
 * new AppImage was installed, and will start.
 */
function quitAndInstallAppImage(app: App, updater: AppImageUpdater): boolean {
	// Set by the listeners: where the new AppImage is, and whether installing it failed.
	const outcome = { installed: process.env['APPIMAGE'], failed: false };
	const onRenamed = (path: string): void => {
		outcome.installed = path;
	};
	const onError = (): void => {
		outcome.failed = true;
	};
	// Both are emitted while the installation runs, before `quitAndInstall` returns.
	updater.on('appimage-filename-updated', onRenamed);
	updater.on('error', onError);
	try {
		updater.quitAndInstall(true, false);
	} finally {
		updater.off('appimage-filename-updated', onRenamed);
		updater.off('error', onError);
	}
	if (outcome.failed || outcome.installed === undefined) return false;
	app.relaunch({ execPath: outcome.installed, args: [] });
	return true;
}

/**
 * The updater of a packaged app reading its feeds at `feedBase` (the app path's folder);
 * `undefined` in a development build, which has no updates.
 */
export function electronUpdaterEngine(app: App, feedBase: string): UpdaterEngine | undefined {
	if (!app.isPackaged) return undefined;
	const updater = autoUpdater;
	updater.autoDownload = false;
	updater.autoInstallOnAppQuit = true;
	updater.allowDowngrade = false;
	updater.allowPrerelease = false;
	updater.disableDifferentialDownload = true;
	updater.logger = {
		info: () => undefined,
		warn: (message: unknown) => {
			logWarning(`updater: ${maskedText(message, feedBase)}`);
		},
		error: (message: unknown) => {
			logError(`updater: ${maskedText(message, feedBase)}`);
		}
	};
	updater.setFeedURL({ provider: 'custom', updateProvider: feedProviderAt(feedBase) });
	// Every failure also rejects the call that caused it, which `updates.ts` handles; without a
	// listener, the event itself would throw.
	updater.on('error', () => undefined);
	let appImageRelaunching = false;
	return {
		async check() {
			const result = await masked(updater.checkForUpdates(), feedBase);
			if (result === null) return undefined;
			return { version: result.updateInfo.version, files: result.updateInfo.files };
		},
		async download() {
			await masked(updater.downloadUpdate(), feedBase);
		},
		quitAndInstall() {
			if (!(updater instanceof AppImageUpdater)) {
				updater.quitAndInstall(true, true);
				return;
			}
			// Once installed, the app is quitting: a second request would start the new one twice.
			if (!appImageRelaunching) appImageRelaunching = quitAndInstallAppImage(app, updater);
		},
		onProgress(listener) {
			const onProgress = (progress: ProgressInfo): void => {
				listener(progress.percent);
			};
			updater.on('download-progress', onProgress);
			return () => {
				updater.off('download-progress', onProgress);
			};
		}
	};
}
