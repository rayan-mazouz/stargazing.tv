/**
 * The app's side of the desktop shell. In the desktop app, `stargazing://together/{code}` links
 * (from the website's invite page) reach the app through the bridge, already validated by the
 * shell and again by `desktopShell`, and open their room page as Android's invite links do. When
 * the window closes, the shell waits for what the app does before closing (a backup that is due).
 * Outside the desktop app this does nothing.
 * @module
 */

import { desktopShell } from './desktop-bridge.ts';
import { openRoomPage } from './open-room-page.ts';

/**
 * Connects the app to the desktop shell for as long as the element it is attached to lives (the
 * root layout's), with `closing` run before the window closes: a Svelte attachment, which returns
 * the function that disconnects it.
 */
export function attachDesktopShell(closing: () => Promise<void>): () => (() => void) | undefined {
	return () => {
		const shell = desktopShell(globalThis);
		if (shell === undefined) return undefined;
		const stopLinks = shell.listenToDeepLinks((link) => {
			openRoomPage(link.code);
		});
		const stopClosing = shell.listenToAppClosing(closing);
		return () => {
			stopLinks();
			stopClosing();
		};
	};
}
