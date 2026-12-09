/**
 * Clears what YouTube's player left (`AGENTS.md`, Privacy), when the trailer dialog opens (before
 * its frame loads) and once it closes: the shell the app runs in clears the cookies and the
 * storage of YouTube's and Google's sites, the desktop shell through its bridge, the Android shell
 * through our plugin. Outside a shell this does nothing.
 * @module
 */

import { androidShellPlugin } from './android-plugin.ts';
import { desktopShell } from './desktop-bridge.ts';

/**
 * Asks the shell to clear what the trailer player left, and settles once it is done. Never
 * rejects: the page has nothing to show for a failure, and the shell clears again at the next
 * opening, closing or start.
 */
export async function clearTrailerPlayer(): Promise<void> {
	const desktop = desktopShell(globalThis);
	if (desktop !== undefined) {
		await desktop.clearTrailerData();
		return;
	}
	const plugin = await androidShellPlugin();
	await plugin?.shell.clearTrailerData().catch(() => undefined);
}
