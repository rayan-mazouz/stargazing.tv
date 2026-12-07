/**
 * The app's side of the desktop shell. In the desktop app, `stargazing://together/{code}` links
 * (from the website's invite page) reach the app through the bridge, already validated by the
 * shell and again by `desktopShell`, and open their room page as Android's invite links do.
 * Outside the desktop app this does nothing.
 * @module
 */

import { desktopShell } from './desktop-bridge.ts';
import { openRoomPage } from './open-room-page.ts';

/**
 * Connects the app to the desktop shell for as long as the element it is attached to lives (the
 * root layout's): a Svelte attachment, which returns the function that disconnects it.
 */
export function attachDesktopShell(): (() => void) | undefined {
	return desktopShell(globalThis)?.listenToDeepLinks((link) => {
		openRoomPage(link.code);
	});
}
