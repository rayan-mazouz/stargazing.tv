/**
 * The backup folder of the shell the app runs in: the desktop app's, or the Android app's.
 * Anywhere else (a browser during development) there is none, and backups are unavailable.
 * @module
 */

import type { ShellBackupFolder } from '#lib/library/backup/backup-folder.ts';
import { androidBackupFolder } from './android-backup-folder.ts';
import { androidShellPlugin } from './android-plugin.ts';
import { desktopBackupFolder } from './desktop-backup-folder.ts';
import { desktopShell } from './desktop-bridge.ts';

/** The shell's backup folder, or `undefined` outside the shells. */
export async function shellBackupFolder(): Promise<ShellBackupFolder | undefined> {
	const desktop = desktopShell(globalThis);
	if (desktop !== undefined) return desktopBackupFolder(desktop);
	const plugin = await androidShellPlugin();
	return plugin === undefined ? undefined : androidBackupFolder(plugin.shell);
}
