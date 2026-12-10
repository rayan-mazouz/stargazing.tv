/**
 * Opens a watch-together room's page from an invite, the same way in every shell: the Android
 * app's invite links and the desktop app's `stargazing://` links both end here, with a code
 * already validated.
 * @module
 */

import type { RoomCode } from '@stargazing/room-protocol';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';

/** Opens the page of the room `code`, `/together/{code}`, where Join joins it. */
export function openRoomPage(code: RoomCode): void {
	void goto(resolve('/together/[code=room-code]', { code }));
}
