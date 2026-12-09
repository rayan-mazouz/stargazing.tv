/**
 * electron-updater, set up for the app (`updates.ts` drives it): our feed provider on the app
 * path's folder of the download bucket (`download-origin.ts`, `feed-provider.ts`), nothing
 * downloaded until the app asks, a downloaded release installed when the app quits, no
 * downgrades, no pre-releases, and no differential downloads (the bucket keeps only the latest
 * release, so the previous one's block maps are never there). Its log goes to the shell's own,
 * without its informational chatter and with the app path, a secret, masked.
 * @module
 */

import type { App } from 'electron';
import { autoUpdater, type ProgressInfo } from 'electron-updater';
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
