/**
 * Opens a watch-together room's page from an invite, the same way in every shell: the Android
 * app's invite links and the desktop app's `stargazing://` links both end here, with a code
 * already validated.
 * @module
 */

import { goto } from '$app/navigation';
import type { RoomCode } from '@stargazing/room-protocol';

/** Opens the page of the room `code`, `/together/{code}`. */
export function openRoomPage(code: RoomCode): void {
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() takes only routes that exist, and the room route comes with watch together (M10)
	goto(`/together/${code}`).catch(() => {
		// Until the room page exists (M10), SvelteKit refuses to navigate to it: the app stays
		// where it is.
	});
}
