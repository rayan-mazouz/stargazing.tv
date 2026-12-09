/**
 * electron-updater, set up for the app (`updates.ts` drives it): the generic provider on the app
 * path's folder of the download bucket (`download-origin.ts`), nothing downloaded until the app asks, a downloaded release installed when the
 * app quits, no downgrades, no pre-releases, and no differential downloads (the bucket keeps only
 * the latest release, so the previous one's block maps are never there). Its log goes to the
 * shell's own, without its informational chatter.
 * @module
 */

import type { App } from 'electron';
import { autoUpdater, type ProgressInfo } from 'electron-updater';
import { logError, logWarning } from './log.ts';
import type { UpdaterEngine } from './updates.ts';

/** electron-updater's messages, as text. */
function text(message: unknown): string {
	return message instanceof Error ? message.message : String(message);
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
			logWarning(`updater: ${text(message)}`);
		},
		error: (message: unknown) => {
			logError(`updater: ${text(message)}`);
		}
	};
	updater.setFeedURL({ provider: 'generic', url: feedBase });
	// Every failure also rejects the call that caused it, which `updates.ts` handles; without a
	// listener, the event itself would throw.
	updater.on('error', () => undefined);
	return {
		async check() {
			const result = await updater.checkForUpdates();
			if (result === null) return undefined;
			return { version: result.updateInfo.version, files: result.updateInfo.files };
		},
		async download() {
			await updater.downloadUpdate();
		},
		quitAndInstall() {
			updater.quitAndInstall(true, true);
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
