/**
 * The Android app's navigation rules, pure so they are tested alone: what the system's Back
 * button (or a remote's Back key) does, and which app page an invite link opens. The Android
 * shell (`android-shell.ts`) applies them.
 * @module
 */

import { parseRoomCode } from '@stargazing/room-protocol';

/** What Back does: close the open dialog or menu, go back, go to the home page, or leave the app. */
export type BackAction = 'closeLayer' | 'historyBack' | 'goHome' | 'exit';

/** What Back depends on. */
export interface BackState {
	/** Whether a dialog, menu or other dismissable layer is open. */
	readonly layerOpen: boolean;
	/** Whether the current page is the home page. */
	readonly atHome: boolean;
	/** Whether the WebView has an earlier entry in its history. */
	readonly canGoBack: boolean;
}

/**
 * What Back does in `state`, in order: close the open layer; leave the app from the home page (as
 * TV and phone apps do); go back in history; and, on a page opened with no history before it (an
 * invite link), go to the home page rather than leave.
 */
export function backAction(state: BackState): BackAction {
	if (state.layerOpen) return 'closeLayer';
	if (state.atHome) return 'exit';
	return state.canGoBack ? 'historyBack' : 'goHome';
}

/**
 * The app path an invite link opens: `https://stargazing.tv/together/{code}` (on the website's
 * origin, `websiteOrigin`) opens `/together/{code}`, the code in its canonical form. Any other
 * URL, or a code that isn't a room code, opens nothing and returns `undefined`: a link is input
 * from outside, validated like any other.
 */
export function inviteLinkPath(url: string, websiteOrigin: string): string | undefined {
	const link = parseUrl(url);
	if (link?.origin !== websiteOrigin || link.username !== '' || link.password !== '') {
		return undefined;
	}
	const [, section, code, ...rest] = link.pathname.split('/');
	if (section !== 'together' || code === undefined || rest.length > 0) return undefined;
	const roomCode = parseRoomCode(code);
	return roomCode.ok ? `/together/${roomCode.value}` : undefined;
}

/** `value` parsed as an absolute URL, or `undefined` (`URL.canParse` is newer than Chromium 111). */
function parseUrl(value: string): URL | undefined {
	try {
		return new URL(value);
	} catch {
		return undefined;
	}
}
