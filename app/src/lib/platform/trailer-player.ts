/**
 * Forgets YouTube's player once the trailer dialog closes (`AGENTS.md`, Privacy): the shell the
 * app runs in clears the cookies and the storage the player left, the desktop shell through its
 * bridge, the Android shell through our plugin. Outside a shell this does nothing.
 * @module
 */

import { androidShellPlugin } from './android-plugin.ts';
import { desktopShell } from './desktop-bridge.ts';

/** Asks the shell to clear what the trailer player left. Call it once the player's frame is gone. */
export function forgetTrailerPlayer(): void {
	const desktop = desktopShell(globalThis);
	if (desktop !== undefined) {
		desktop.trailerClosed();
		return;
	}
	void androidShellPlugin().then(async (plugin) => {
		// Nothing to show the user if it fails: the shell clears the same data at its next start.
		await plugin?.clearTrailerData().catch(() => undefined);
	});
}
