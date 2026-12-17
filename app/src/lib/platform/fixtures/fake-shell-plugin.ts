/**
 * A fake of our Android plugin, for the tests of what the app makes of it: every method resolves
 * with nothing unless the test gives it an answer, and the plugin's events reach the listeners
 * added, as Capacitor's do.
 * @module
 */

import type { AndroidShellPlugin, ShellPluginEvent } from '../android-plugin.ts';

/** The fake plugin, its events, and how many listeners are added. */
export interface FakeShellPlugin {
	readonly plugin: AndroidShellPlugin;
	/** Sends `event` with `data` to its listeners. */
	readonly emit: (event: ShellPluginEvent, data: unknown) => void;
	/** How many listeners are added, all events together. */
	readonly listening: () => number;
}

/** The fake plugin, with the methods `answers` gives replacing the ones that answer nothing. */
export function fakeShellPlugin(
	answers: (emit: FakeShellPlugin['emit']) => Partial<AndroidShellPlugin> = () => ({})
): FakeShellPlugin {
	const listeners = new Map<ShellPluginEvent, Set<(data: unknown) => void>>();
	const emit = (event: ShellPluginEvent, data: unknown): void => {
		for (const listener of listeners.get(event) ?? []) listener(data);
	};
	const nothing = (): Promise<undefined> => Promise.resolve(undefined);
	const plugin: AndroidShellPlugin = {
		clearTrailerData: () => Promise.resolve(),
		openDownload: nothing,
		writeDownload: nothing,
		finishDownload: nothing,
		discardDownload: nothing,
		checkDownload: nothing,
		describeBackupFolder: nothing,
		pickBackupFolder: nothing,
		requestBackupFolderAccess: nothing,
		listBackups: nothing,
		writeBackup: nothing,
		readBackup: nothing,
		deleteBackup: nothing,
		checkForUpdate: nothing,
		downloadUpdate: nothing,
		installUpdate: nothing,
		describePictureInPicture: nothing,
		setImmersive: nothing,
		setOrientation: nothing,
		setPictureInPicture: nothing,
		enterPictureInPicture: nothing,
		leavePictureInPicture: nothing,
		postStream: nothing,
		addListener: (event, listener) => {
			const set = listeners.get(event) ?? new Set();
			set.add(listener);
			listeners.set(event, set);
			return Promise.resolve({
				remove: () => {
					set.delete(listener);
					return Promise.resolve();
				}
			});
		},
		...answers(emit)
	};
	return {
		plugin,
		emit,
		listening: () => [...listeners.values()].reduce((count, set) => count + set.size, 0)
	};
}
