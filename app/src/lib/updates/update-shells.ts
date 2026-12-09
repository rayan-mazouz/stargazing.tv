/**
 * Finds the updater of the shell the app runs in: the desktop shell's (through its bridge) or the
 * Android shell's (through our plugin, loaded on demand); none anywhere else.
 * @module
 */

import { androidShellPlugin } from '#lib/platform/android-plugin.ts';
import { androidUpdateShell } from '#lib/platform/android-updates.ts';
import { desktopShell } from '#lib/platform/desktop-bridge.ts';
import type { UpdateShell } from './update-shell.ts';

/** The shell's updater, or `undefined` outside the desktop and Android apps. */
export async function findUpdateShell(): Promise<UpdateShell | undefined> {
	const desktop = desktopShell(globalThis);
	if (desktop !== undefined) return desktop.updates;
	const plugin = await androidShellPlugin();
	return plugin === undefined ? undefined : androidUpdateShell(plugin.shell);
}
